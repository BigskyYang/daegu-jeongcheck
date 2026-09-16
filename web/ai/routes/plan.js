// docs/AI_HANDOFF.md §4·§5·§10 POST /api/ai/plan.

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runAgent } from '../agent/loop.js'
import { createSseEmitter } from '../agent/sse.js'
import { SYSTEM_PROMPT } from '../agent/systemPrompt.js'
import { PLAN_TOOL_DEFINITIONS, executeTool } from '../tools/definitions.js'

const RECORDINGS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'recordings')
// 실측(2026-09-16, 인수 테스트 1) 165초 + 여유. execute 는 4단계에서 따로 실측 후 정한다.
// 실측(2026-09-16, 인수 테스트 1) 165초 + 여유. execute 는 4단계에서 따로 실측 후 정한다.
const PLAN_TIME_LIMIT_MS = 240_000
const NUDGE_MESSAGE = '아직 계획을 제출하지 않았습니다. submit_plan 도구로 계획을 제출해 주세요.'

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let data = ''
    req.on('data', (chunk) => {
      data += chunk
    })
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {})
      } catch (err) {
        reject(err)
      }
    })
    req.on('error', reject)
  })
}

function makeRunId() {
  return `r_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function saveRecording(phase, query, attachments, events) {
  try {
    mkdirSync(RECORDINGS_DIR, { recursive: true })
    const ts = new Date().toISOString().replace(/[:.]/g, '-')
    const path = join(RECORDINGS_DIR, `${phase}-${ts}.json`)
    const payload = {
      v: 1,
      phase,
      query,
      model: 'claude-opus-5',
      recorded_at: new Date().toISOString(),
      request: { query, attachments },
      events,
    }
    writeFileSync(path, JSON.stringify(payload, null, 1))
  } catch (err) {
    console.error('[jungcheck-ai] 녹화 저장 실패:', err)
  }
}

export async function handlePlan(req, res, env) {
  const apiKey = env.ANTHROPIC_API_KEY
  if (!apiKey) {
    res.writeHead(500, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'upstream', message: 'ANTHROPIC_API_KEY 가 설정되지 않았습니다 (web/.env.local).' }))
    return
  }

  let body
  try {
    body = await readJsonBody(req)
  } catch {
    res.writeHead(400, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'validation', message: '요청 본문(JSON)을 읽을 수 없습니다.' }))
    return
  }

  const { query = '', attachments = [], saved_assets = [], record = false } = body ?? {}
  const runId = makeRunId()
  const { emit, end, recorded } = createSseEmitter(res, { runId, record })

  // 두 가지 중단 사유를 구분해서 추적한다 — 둘 다 같은 signal 을 끊지만(진행 중인 턴도 실제로
  // 끊겨야 하므로) 사용자에게 error 이벤트를 보낼지는 사유에 따라 다르다: 클라이언트가 이미
  // 끊었으면 보낼 곳이 없고, 시간 상한 초과면 보내야 한다(이미 나간 status·message_delta 는
  // 그대로 둔 채 error 로 끝낸다).
  const controller = new AbortController()
  let clientDisconnected = false
  let timedOut = false

  req.on('close', () => {
    clientDisconnected = true
    controller.abort()
  })

  // 턴 시작 전 체크만으로는 상한을 못 지킨다 — 이미 시작된 턴(예: submit_plan 이 큰 Plan JSON 을
  // 쓰는 중)도 실제로 끊어야 한다. 그래서 전체 경과 시간 기준 타이머로 직접 abort() 한다.
  const timeoutTimer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, PLAN_TIME_LIMIT_MS)

  emit({ type: 'run_started', phase: 'plan', query })

  let userContent = query
  if (Array.isArray(attachments) && attachments.length) {
    const names = attachments.map((a) => a.name).join(', ')
    userContent += `\n\n(첨부 파일: ${names} — 이름과 형식만 전달됨. 내용은 전달되지 않았으니 분석에 쓰지 않았다고 밝힐 것)`
  }

  const ctx = { savedAssets: saved_assets, axisValues: new Map(), submitPlanAttempts: 0 }
  const system = [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }]
  const messages = [{ role: 'user', content: userContent }]

  let outcome
  try {
    outcome = await runAgent({
      apiKey,
      system,
      tools: PLAN_TOOL_DEFINITIONS,
      messages,
      executeTool: (name, input) => executeTool(name, input, ctx),
      emit,
      signal: controller.signal,
      nudgeMessage: NUDGE_MESSAGE,
      maxNudges: 1,
    })
  } catch (err) {
    clearTimeout(timeoutTimer)
    if (timedOut) {
      emit({ type: 'error', code: 'upstream', message: `처리 시간이 상한(${PLAN_TIME_LIMIT_MS / 1000}초)을 초과했습니다.`, retryable: true })
    } else if (!clientDisconnected) {
      emit({ type: 'error', code: 'upstream', message: err?.message ?? '알 수 없는 오류가 발생했습니다.', retryable: true })
    }
    if (record) saveRecording('plan', query, attachments, recorded)
    end()
    return
  }
  clearTimeout(timeoutTimer)

  if (clientDisconnected) {
    end()
    return
  }

  if (timedOut) {
    // 이미 나간 status·message_delta 는 그대로 두고, error 로 스트림을 끝낸다.
    emit({ type: 'error', code: 'upstream', message: `처리 시간이 상한(${PLAN_TIME_LIMIT_MS / 1000}초)을 초과했습니다.`, retryable: true })
    if (record) saveRecording('plan', query, attachments, recorded)
    end()
    return
  }

  switch (outcome.stopReason) {
    case 'terminated':
      if (outcome.payload?.ok) {
        emit({ type: 'plan', plan: outcome.payload.plan })
        emit({ type: 'run_completed', phase: 'plan', usage: outcome.usage })
      } else {
        emit({ type: 'error', code: 'validation', message: '계획 검증에 계속 실패했습니다.', retryable: false })
      }
      break
    case 'end_turn_without_tool':
      emit({ type: 'error', code: 'validation', message: '계획을 제출하지 않고 응답이 끝났습니다.', retryable: true })
      break
    case 'refusal':
      emit({ type: 'error', code: 'refusal', message: '요청을 처리할 수 없습니다.', retryable: false })
      break
    case 'aborted':
      // signal 이 끊겼는데 clientDisconnected 도 timedOut 도 아니면(이론상 드묾) 안전하게 알린다.
      emit({ type: 'error', code: 'upstream', message: '요청이 중단됐습니다.', retryable: true })
      break
    default:
      emit({ type: 'error', code: 'upstream', message: `알 수 없는 종료 상태: ${outcome.stopReason}`, retryable: true })
  }

  if (record) saveRecording('plan', query, attachments, recorded)
  end()
}

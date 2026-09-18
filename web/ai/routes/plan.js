// docs/AI_HANDOFF.md §4·§5·§10 POST /api/ai/plan.

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runAgent } from '../agent/loop.js'
import { createSseEmitter } from '../agent/sse.js'
import { SYSTEM_PROMPT } from '../agent/systemPrompt.js'
import { PLAN_TOOL_DEFINITIONS, executeTool } from '../tools/definitions.js'

const RECORDINGS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'recordings')
// 실측(2026-09-17, 인수 테스트 1 재실행): 도구 호출이 7개(중복 포함)로 늘면서 240초 상한에
// 걸려 submit_plan 까지 못 갔다(녹화 web/ai/recordings/plan-2026-09-17T07-37-53-334Z.json).
// systemPrompt 의 도구 중복 호출 억제 + max_tokens 축소로 줄어들 것으로 보이지만, 여유를 넉넉히
// 남기기 위해 360초로 올린다. execute 는 4단계에서 따로 실측 후 정한다.
const PLAN_TIME_LIMIT_MS = 360_000
// §7 미결 ① 실측 확정(2026-09-18, definitions.js 의 logSubmitPlanStructureFailure 로 확인):
// 16000 은 너무 낮다. 재제출 턴(모델이 이전 오류를 고치며 사고 토큰까지 쓰는 턴)에서 두 차례
// 독립 실행 모두 turn.stop_reason==="max_tokens", turn.output_tokens===16000 로 잘렸고, 그 때
// submit_plan 의 tool_use 블록은 사라지지 않고 남아 있었다(아래 참고) — 다만 input 이 텅 비어
// (최상위 키 []) submitPlan() 이 "plan 이 없음"으로 거부했다.
// ⚠️ 아래 옛 가정은 틀렸다: max_tokens 로 잘려도 "도구 호출이 없어 end_turn_without_tool 로
// 드러난다"고 예상했지만, 실제로는 content_block_start 가 이미 나간 tool_use 블록은 잘려도
// content 배열에 남아 toolUses 에 걸린다 — 그래서 loop.js 는 이걸 정상 도구 호출로 착각하고
// executeTool 을 부르고, submit_plan.js 가 빈 input 을 구조 오류로 잡아낸다(로그로만 원인이
// 보임 — SSE 로는 "검증 오류"로만 나가 사용자에게는 end_turn_without_tool 과 구분되지 않는다).
// 재제출 시 사고 토큰(§10.1 Opus 5 adaptive thinking 이 max_tokens 예산을 공유)까지 겹치면
// Plan JSON(7,600자 ≈ 2,000토큰) 을 쓸 자리가 없어진다. 32000 으로 올린다(64000 은 과도하다는
// 원래 판단은 유지 — 정상 산출물은 최대 ~3천 토큰이므로 32000 이면 사고 토큰을 감안해도 충분).
const PLAN_MAX_TOKENS = 32_000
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

// §7 A-1(2026-09-18 후속): extraFieldSightings 는 submit_plan 이 거부한 additionalProperties
// 위반의 경로·이름·값(앞 300자) 기록이다(web/ai/tools/definitions.js 의 submit_plan 케이스가
// ctx.extraFieldSightings 에 쌓는다). SSE `events` 와는 별도의 최상위 키로 넣는다 — FE 는 replay
// 시 `.events` 만 읽으므로(AI_HANDOFF.md §3.1) 이 필드를 추가해도 FE 가 보는 이벤트 형태는
// 그대로다. 순수 서버측 진단 기록.
function saveRecording(phase, query, attachments, events, extraFieldSightings = []) {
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
      ...(extraFieldSightings.length ? { diagnostics: { extra_field_sightings: extraFieldSightings } } : {}),
    }
    writeFileSync(path, JSON.stringify(payload, null, 1))
  } catch (err) {
    console.error('[jungcheck-ai] 녹화 저장 실패:', err)
  }
}

export async function handlePlan(req, res, env) {
  // §7 [C] AI_FAKE_MODEL=1 이면 실제 키 없이도 뜬다(agent/loop.js 가 이 모드에서 Anthropic
  // 클라이언트를 아예 안 만든다 — 진단 전용, fakeClient.js).
  const fakeModel = process.env.AI_FAKE_MODEL === '1'
  const apiKey = env.ANTHROPIC_API_KEY
  if (!apiKey && !fakeModel) {
    res.writeHead(500, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'upstream', message: 'ANTHROPIC_API_KEY 가 설정되지 않았습니다 (web/.env.local).' }))
    return
  }

  const diagStart = Date.now()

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

  // §7 [C] 실측 확정(2026-09-18, AI_FAKE_MODEL 로 재현): `req`(IncomingMessage) 는 Readable
  // 스트림이라 요청 본문을 다 읽으면(=이 함수 위쪽 readJsonBody 가 끝나는 시점) 'close' 가
  // 거의 즉시(t=0ms) 발화한다 — 실제 클라이언트 연결 상태와 무관하게, 딱 한 번만. 그 뒤에
  // req.on('close', ...) 를 붙이면(옛 코드가 그랬다) 이미 지나간 이벤트라 다시는 안 불린다 —
  // 그래서 클라이언트가 몇 분 뒤에 진짜로 끊어도 서버는 절대 알아채지 못했다(360초 상한으로만
  // 끝남, 실측: web/ai/recordings/plan-2026-09-18T03-18-{17,32}Z.json). `res`(ServerResponse) 는
  // 응답을 우리가 계속 쓰는 동안은 안 끝난 상태이므로, 'close' 가 응답 완료 전에 발화하면 그건
  // 진짜 연결 종료다 — `!res.writableEnded` 로 "우리가 먼저 끝낸 정상 종료"와 구분한다.
  res.on('close', () => {
    if (res.writableEnded) return // 정상적으로 end() 를 부른 뒤의 close — 끊긴 게 아니다.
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

  const ctx = { savedAssets: saved_assets, axisValues: new Map(), submitPlanAttempts: 0, runStartedAt: Date.now() }
  const system = [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }]
  const messages = [{ role: 'user', content: userContent }]

  let outcome
  try {
    outcome = await runAgent({
      apiKey,
      system,
      tools: PLAN_TOOL_DEFINITIONS,
      messages,
      executeTool: (name, input, turnMeta) => executeTool(name, input, ctx, turnMeta),
      emit,
      signal: controller.signal,
      maxTokens: PLAN_MAX_TOKENS,
      nudgeMessage: NUDGE_MESSAGE,
      maxNudges: 1,
      finalToolNames: ['submit_plan'],
    })
  } catch (err) {
    clearTimeout(timeoutTimer)
    if (timedOut) {
      emit({ type: 'error', code: 'upstream', message: `처리 시간이 상한(${PLAN_TIME_LIMIT_MS / 1000}초)을 초과했습니다.`, retryable: true })
    } else if (!clientDisconnected) {
      emit({ type: 'error', code: 'upstream', message: err?.message ?? '알 수 없는 오류가 발생했습니다.', retryable: true })
    }
    if (record) saveRecording('plan', query, attachments, recorded, ctx.extraFieldSightings)
    end()
    return
  }
  clearTimeout(timeoutTimer)
  if (fakeModel) console.error(`[jungcheck-ai][FAKE-DIAG] runAgent 반환 stopReason=${outcome.stopReason} t=${Date.now() - diagStart}ms clientDisconnected=${clientDisconnected}`)

  if (clientDisconnected) {
    end()
    return
  }

  if (timedOut) {
    // 이미 나간 status·message_delta 는 그대로 두고, error 로 스트림을 끝낸다.
    emit({ type: 'error', code: 'upstream', message: `처리 시간이 상한(${PLAN_TIME_LIMIT_MS / 1000}초)을 초과했습니다.`, retryable: true })
    if (record) saveRecording('plan', query, attachments, recorded, ctx.extraFieldSightings)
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
    case 'max_tokens':
      // §7 A-2: loop.js 가 max_tokens 로 잘린 턴을 디스패치 전에 가로채 여기로 넘긴다 — 빈/불완전한
      // 도구 입력을 "검증 오류"로 모델에게 돌려보내 재시도(→ 재시도도 같은 이유로 잘림)시키는
      // 악순환 대신, 사용자에게 원인이 분명한 오류로 즉시 알린다.
      emit({ type: 'error', code: 'upstream', message: '모델 응답이 최대 길이에 도달해 계획을 완성하지 못했습니다. 다시 시도해 주세요.', retryable: true })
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

  if (record) saveRecording('plan', query, attachments, recorded, ctx.extraFieldSightings)
  end()
}

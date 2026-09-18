// docs/AI_HANDOFF.md §4·§6·§10.4 POST /api/ai/execute.
//
// §4.1 "서버는 무상태로 둔다. execute 는 FE가 보낸 plan을 다시 스키마 검증한 뒤 실행한다" —
// submit_plan.js 의 submitPlan() 을 그대로 재사용한다(plan 라우트가 제출을 검증할 때 쓰는 바로
// 그 함수). 복사해서 여기 다시 짜지 않는다.

import { runAgent } from '../agent/loop.js'
import { createSseEmitter } from '../agent/sse.js'
import { SYSTEM_PROMPT } from '../agent/systemPrompt.js'
import { EXECUTE_TOOL_DEFINITIONS, executeTool } from '../tools/definitions.js'
import { submitPlan } from '../tools/submit_plan.js'
import { readJsonBody, makeRunId, wireAbortOnDisconnect, saveRecording } from './_shared.js'

// §10.4 "execute 는 4단계 실측 후 정한다" — 이 세션은 라이브 실행을 하지 않아 아직 실측이 없다
// (docs/AI_PART_STATUS.md §7 이번 항목 참고, 계약 모호점으로 보고됨). plan(360초)보다 넉넉히
// 잡는다 — execute 는 deliverables 개수만큼(표·차트·지도·축·보고서) 도구를 더 부르고 artifact 를
// 더 조립해야 해서 턴 수가 plan 보다 많을 가능성이 높다. 실측 후 이 값과 이 주석을 갱신할 것.
export const EXECUTE_TIME_LIMIT_MS = 600_000
// plan 과 같은 근거(routes/plan.js 의 PLAN_MAX_TOKENS 주석 참고) — 실측 전 잠정치로 같은 값을 쓴다.
const EXECUTE_MAX_TOKENS = 32_000
const NUDGE_MESSAGE = '아직 보고서를 제출하지 않았습니다. submit_report 도구로 보고서를 제출해 주세요.'

const DECISION_VALUES = new Set(['accept', 'use_substitute', 'exclude'])

// §10.4 "decisions 는 plan.data_needs 전부가 온다... 키가 빠지면 default_decision 으로 보정하고,
// 모르는 need_id 나 허용되지 않은 값이면 error(code:'validation')".
function resolveDecisions(plan, decisions) {
  const needIds = new Set((plan.data_needs ?? []).map((n) => n.id))
  const errors = []
  for (const key of Object.keys(decisions ?? {})) {
    if (!needIds.has(key)) errors.push(`decisions.${key}: plan.data_needs 에 없는 need_id`)
    else if (!DECISION_VALUES.has(decisions[key])) errors.push(`decisions.${key}: 허용되지 않은 값 "${decisions[key]}" (accept|use_substitute|exclude 만 허용)`)
  }
  if (errors.length) return { ok: false, errors }
  const resolved = {}
  for (const need of plan.data_needs ?? []) {
    resolved[need.id] = decisions?.[need.id] ?? need.default_decision
  }
  return { ok: true, resolved }
}

// §10.4 "선택 때문에 만들 수 있는 산출물이 없으면 모델을 부르기 전에 중단한다. 판정 조건:
// fit==='unavailable' 인 data_need 가 exclude 되었을 때". 차단 대상 need 를 그대로 돌려준다 —
// 메시지에 그 need 의 이름을 넣어야 한다(아래 blockedMessage 참고).
function findBlockingNeed(plan, resolvedDecisions) {
  return (plan.data_needs ?? []).find((need) => need.fit === 'unavailable' && resolvedDecisions[need.id] === 'exclude')
}

// §10.4 "mock 과 같은 문구를 쓴다"는 문서 예시가 유동인구(footfall) 시나리오 문구 하나뿐이라
// (web/src/ai/client.js 의 EXECUTE_BLOCKED_MESSAGE 도 { footfall: "..." } 처럼 시나리오별 맵이다 —
// 범용 상수가 아니다), 다른 data_need 가 차단 사유일 때 "유동인구"를 그대로 말하면 틀린 안내가
// 된다. 같은 톤·구조를 유지하되 실제로 막힌 need.need 를 넣어 일반화한다 — 대표 시나리오
// (fit:"unavailable" need 가 유동인구뿐인 인수 테스트 3)에서는 문서 예시 문구와 사실상 같아진다.
function blockedMessage(need) {
  return `${need.need} 대체 지표를 빼면 분석할 데이터가 남지 않습니다. 대체 지표를 사용하거나 필요한 데이터를 확보한 뒤 다시 요청해 주세요.`
}

export async function handleExecute(req, res, env, { createClient } = {}) {
  // §7 [C] AI_FAKE_MODEL=1 이면 실제 키 없이도 뜬다(agent/loop.js 가 이 모드에서 Anthropic
  // 클라이언트를 아예 안 만든다 — 진단 전용, fakeClient.js). routes/plan.js 와 같은 패턴.
  const fakeModel = process.env.AI_FAKE_MODEL === '1'
  const apiKey = env.ANTHROPIC_API_KEY
  if (!apiKey && !fakeModel) {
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

  const { plan: rawPlan, decisions = {}, record = false } = body ?? {}
  const runId = makeRunId()
  const { emit, end, recorded } = createSseEmitter(res, { runId, record })
  const { controller, isClientDisconnected } = wireAbortOnDisconnect(res)

  // §4.1 "서버는 무상태로 둔다. execute 는 FE가 보낸 plan을 다시 스키마 검증한 뒤 실행한다" —
  // submit_plan.js 를 재사용한다. FE 가 승인한 plan 이 변조·구버전이어도 서버가 또 한 번 막는다.
  // §7 [E](2026-09-19): 이 재검증은 formula_display 도 다시 계산해서 덮어쓴다(submitPlan.js 의
  // injectFormulaDisplay) — 그 뒤로는 원본 rawPlan 이 아니라 이 결과(plan)를 쓴다. FE 가 plan
  // 이벤트를 그대로 되돌려 보냈다면 값이 같겠지만, 혹시 다르더라도 실행에 쓰이는 formula_display
  // 는 항상 서버가 방금 다시 계산한 값이다 — "계획서와 결과물이 같은 함수를 쓴다"를 FE 왕복에
  // 기대지 않고 서버 쪽에서 구조적으로 보장한다.
  const { ok: planOk, errors: planErrors, plan } = submitPlan({ plan: rawPlan })
  if (!planOk) {
    emit({ type: 'run_started', phase: 'execute', query: rawPlan?.query ?? '' })
    emit({ type: 'error', code: 'validation', message: `전달된 계획이 유효하지 않습니다: ${(planErrors ?? []).join('; ')}`, retryable: false })
    if (record) {
      saveRecording({ phase: 'execute', query: rawPlan?.query ?? '', request: { plan: rawPlan, decisions }, events: recorded })
    }
    end()
    return
  }

  // §7 [C](2026-09-19): in_scope:false 인 plan 은 애초에 만들 산출물이 없다(§9 "전부 범위
  // 밖이면 false") — submitPlan() 의 구조·의미 검증은 in_scope 값 자체는 통과시키므로(그 값이
  // 뭐든 스키마상 유효하다) 여기서 따로 막는다. §10.4 blockingNeed 검사와 같은 자리(모델을
  // 부르기 전)에서 하는 게 맞지만, in_scope 는 decisions 와 무관하게 plan 하나로 바로 판정되니
  // decisions 검증보다 먼저 본다.
  if (plan.in_scope === false) {
    emit({ type: 'run_started', phase: 'execute', query: plan.query ?? '' })
    emit({ type: 'error', code: 'validation', message: '범위 밖(in_scope:false)으로 판정된 계획은 실행할 수 없습니다.', retryable: false })
    if (record) saveRecording({ phase: 'execute', query: plan.query ?? '', request: { plan: rawPlan, decisions }, events: recorded })
    end()
    return
  }

  const { ok: decisionsOk, errors: decisionErrors, resolved: resolvedDecisions } = resolveDecisions(plan, decisions)
  if (!decisionsOk) {
    emit({ type: 'run_started', phase: 'execute', query: plan.query })
    emit({ type: 'error', code: 'validation', message: `decisions 가 유효하지 않습니다: ${decisionErrors.join('; ')}`, retryable: false })
    if (record) saveRecording({ phase: 'execute', query: plan.query, request: { plan: rawPlan, decisions }, events: recorded })
    end()
    return
  }

  emit({ type: 'run_started', phase: 'execute', query: plan.query })

  // §10.4 실행 차단 — 모델을 부르기 전에, API 호출 비용·시간을 쓰기 전에 끝낸다.
  const blockingNeed = findBlockingNeed(plan, resolvedDecisions)
  if (blockingNeed) {
    emit({ type: 'error', code: 'validation', message: blockedMessage(blockingNeed), retryable: false })
    if (record) saveRecording({ phase: 'execute', query: plan.query, request: { plan: rawPlan, decisions }, events: recorded })
    end()
    return
  }

  let timedOut = false
  const timeoutTimer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, EXECUTE_TIME_LIMIT_MS)

  // decisions 가 "exclude" 인 data_need 는 이 실행에서 쓰지 않는다(§10.4) — 모델에게 어떤 자료를
  // 빼야 하는지 알려준다. use_substitute 도 명시해 대체 지표를 쓰라고 알려준다(accept 는 계획
  // 그대로이므로 별도 언급 불필요).
  const decisionNotes = (plan.data_needs ?? [])
    .filter((need) => resolvedDecisions[need.id] !== 'accept')
    .map((need) => `- ${need.id}(${need.need}): ${resolvedDecisions[need.id]}`)
    .join('\n')
  let userContent = `다음 승인된 계획을 실행하고 submit_report 로 마무리하세요.\n\n${JSON.stringify(plan)}`
  if (decisionNotes) {
    userContent += `\n\n사용자 선택(이 실행에서 반드시 반영할 것):\n${decisionNotes}`
  }

  const ctx = {
    plan,
    decisions: resolvedDecisions,
    artifacts: [],
    axisValues: new Map(),
    emit,
    extraFieldSightings: [],
  }
  const system = [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }]
  const messages = [{ role: 'user', content: userContent }]

  const doSaveRecording = () =>
    saveRecording({ phase: 'execute', query: plan.query, request: { plan: rawPlan, decisions }, events: recorded, extraFieldSightings: ctx.extraFieldSightings })

  let outcome
  try {
    outcome = await runAgent({
      apiKey,
      system,
      tools: EXECUTE_TOOL_DEFINITIONS,
      messages,
      executeTool: (name, input, turnMeta, toolUseId) => executeTool(name, input, ctx, turnMeta, toolUseId),
      emit,
      signal: controller.signal,
      maxTokens: EXECUTE_MAX_TOKENS,
      nudgeMessage: NUDGE_MESSAGE,
      maxNudges: 1,
      finalToolNames: ['submit_report'],
      ...(createClient ? { createClient } : {}),
    })
  } catch (err) {
    clearTimeout(timeoutTimer)
    if (timedOut) {
      emit({ type: 'error', code: 'upstream', message: `처리 시간이 상한(${EXECUTE_TIME_LIMIT_MS / 1000}초)을 초과했습니다.`, retryable: true })
    } else if (!isClientDisconnected()) {
      emit({ type: 'error', code: 'upstream', message: err?.message ?? '알 수 없는 오류가 발생했습니다.', retryable: true })
    }
    if (record) doSaveRecording()
    end()
    return
  }
  clearTimeout(timeoutTimer)

  if (isClientDisconnected()) {
    end()
    return
  }

  if (timedOut) {
    emit({ type: 'error', code: 'upstream', message: `처리 시간이 상한(${EXECUTE_TIME_LIMIT_MS / 1000}초)을 초과했습니다.`, retryable: true })
    if (record) doSaveRecording()
    end()
    return
  }

  switch (outcome.stopReason) {
    case 'terminated':
      if (outcome.payload?.ok) {
        emit({ type: 'run_completed', phase: 'execute', usage: outcome.usage })
      } else {
        emit({ type: 'error', code: 'validation', message: '보고서 제출에 계속 실패했습니다.', retryable: false })
      }
      break
    case 'end_turn_without_tool':
      emit({ type: 'error', code: 'validation', message: '보고서를 제출하지 않고 응답이 끝났습니다.', retryable: true })
      break
    case 'max_tokens':
      // §7 A-2 와 같은 이유(routes/plan.js 참고) — execute 도 같은 loop.js 를 쓰므로 같은
      // 디스패치 전 차단이 적용된다.
      emit({ type: 'error', code: 'upstream', message: '모델 응답이 최대 길이에 도달해 실행을 완료하지 못했습니다. 다시 시도해 주세요.', retryable: true })
      break
    case 'refusal':
      emit({ type: 'error', code: 'refusal', message: '요청을 처리할 수 없습니다.', retryable: false })
      break
    case 'aborted':
      emit({ type: 'error', code: 'upstream', message: '요청이 중단됐습니다.', retryable: true })
      break
    default:
      emit({ type: 'error', code: 'upstream', message: `알 수 없는 종료 상태: ${outcome.stopReason}`, retryable: true })
  }

  if (record) doSaveRecording()
  end()
}

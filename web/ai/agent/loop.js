// §10.3 수동 스트리밍 도구 루프. plan·execute 공용(phase 에 따라 tools·executeTool·종료
// 조건만 바뀐다 — 이 파일은 어느 phase 인지 모른다).
//
// §4.3 status 묶음 규칙: 기본은 도구 호출 1개 = status 1줄이다. 단, 같은 어시스턴트 턴에서
// 같은 도구를 여러 번 부르면(예: compute_axis ×3) 한 줄로 묶는다 — step.id 는 그 턴의 첫
// tool_use.id, detail 에는 개수. 묶는 단위는 (어시스턴트 턴 × 도구 이름)이라 턴이 다르면 도구가
// 같아도 새 줄이다 — 그래서 이 묶음 로직은 while 루프 한 바퀴(=한 턴) 안에서만 산다, 턴을 넘겨
// 상태를 들고 다니지 않는다.

import Anthropic from '@anthropic-ai/sdk'
import { labelOf, batchedDetail } from '../tools/definitions.js'
import { createFakeMessagesClient } from './fakeClient.js'

// §7 [C] `AI_FAKE_MODEL=1` 이면 실제 Anthropic 클라이언트를 절대 만들지 않는다 — 이 분기
// 자체가 `new Anthropic(...)` 호출을 건너뛰므로, 키가 설정돼 있어도 나갈 길이 없다. dev 서버를
// 이 모드로 띄우고 진행 상태·abort 배선만 실제 HTTP 로 확인할 때 쓴다(진단 전용, fakeClient.js).
const FAKE_MODEL = process.env.AI_FAKE_MODEL === '1'
if (FAKE_MODEL) {
  console.warn('[jungcheck-ai] AI_FAKE_MODEL=1 — 진짜 Anthropic API 를 호출하지 않는다 (진단 전용)')
}

const EMPTY_USAGE = () => ({ input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 })

function addUsage(total, u) {
  if (!u) return
  total.input_tokens += u.input_tokens ?? 0
  total.output_tokens += u.output_tokens ?? 0
  total.cache_creation_input_tokens += u.cache_creation_input_tokens ?? 0
  total.cache_read_input_tokens += u.cache_read_input_tokens ?? 0
}

// 전체 실행 시간 상한은 이 함수가 재지 않는다 — 호출부(routes/plan.js)가 signal 에 타이머로
// abort() 를 걸어서 강제한다. 그래야 진행 중인 턴(예: submit_plan 이 큰 Plan JSON 을 쓰는 중)도
// 실제로 끊긴다 — 턴 시작 전에만 시간을 재면 이미 시작된 턴은 끝까지 못 막는다(2026-09-16 실측:
// 90초 상한인데 마지막 턴 하나가 127초 걸려 총 165초가 나간 사례).
export async function runAgent({
  apiKey,
  system,
  tools,
  messages,
  executeTool,
  emit,
  signal,
  model = 'claude-opus-5',
  maxTokens = 64000,
  nudgeMessage,
  maxNudges = 1,
  finalToolNames = [],
  // §7 [C] 테스트 전용 주입점 — 기본은 실제 Anthropic 클라이언트. 단위 테스트가 네트워크 없이
  // "클라이언트 연결 종료(signal abort) 시 루프가 새 턴을 시작하지 않는다"를 고정하려면 진짜
  // API 콜을 흉내 내는 스텁이 필요한데, 이 파일이 `new Anthropic(...)` 을 직접 만들면 주입할
  // 자리가 없었다. 운영 경로(routes/plan.js)는 이 인자를 넘기지 않으므로 동작은 그대로다.
  createClient = (key) => (FAKE_MODEL ? createFakeMessagesClient() : new Anthropic({ apiKey: key })),
}) {
  const client = createClient(apiKey)
  const usage = EMPTY_USAGE()
  const finalToolNameSet = new Set(finalToolNames)
  let nudges = 0
  // §1(2026-09-19): 제출 도구(submit_plan/submit_report)를 부르는 턴이 여러 번(거부→재제출)
  // 있어도 텍스트는 "첫 번째" 그 턴에서만 emit 한다 — 실측(2026-09-18 라이브)에서 재제출 턴의
  // "계획 제출 형식 오류를 고쳐 다시 제출합니다" 같은 내부 재시도 사정이 그대로 사용자 화면에
  // 노출됐다. 첫 제출이 거부돼도 첫 턴의 설명(요청을 어떻게 이해했는지)은 여전히 유효하므로
  // 유지하고, 재제출 턴은 검증·재시도 로직에는 전혀 영향을 주지 않은 채 텍스트만 버린다.
  let finalToolTextSent = false

  while (true) {
    if (signal.aborted) return { stopReason: 'aborted', usage }

    // §4.3 message_delta 규칙: FE 는 한 phase 의 message_delta 를 구분자 없이 이어 붙여
    // 말풍선 하나로 그린다. 그래서 텍스트는 턴 단위로 모아뒀다가, 이 턴이 "마지막 턴"일 때만
    // 내보낸다 — 아니면 도구 호출 사이의 혼잣말과 최종 설명이 구분 없이 섞여 나온다.
    let turnText = ''
    let message
    try {
      const stream = client.messages.stream({ model, max_tokens: maxTokens, system, tools, messages }, { signal })
      stream.on('text', (delta) => {
        turnText += delta
      })
      message = await stream.finalMessage()
    } catch (err) {
      if (signal.aborted || err?.name === 'AbortError') return { stopReason: 'aborted', usage }
      throw err
    }

    addUsage(usage, message.usage)

    if (message.stop_reason === 'refusal') {
      return { stopReason: 'refusal', usage }
    }

    if (message.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content: message.content })
      continue
    }

    messages.push({ role: 'assistant', content: message.content })
    const toolUses = message.content.filter((b) => b.type === 'tool_use')
    // §7 미결 ① 진단용 — executeTool 에 이 턴의 stop_reason·output_tokens 를 같이 넘긴다
    // (submit_plan 구조 검증 실패 시 max_tokens 절단 여부를 가리는 데 쓴다).
    const turnMeta = { stopReason: message.stop_reason, outputTokens: message.usage?.output_tokens }

    // §7 A-2: 턴별 사고(thinking)·텍스트 글자 수를 남긴다 — 다음에 절단·재시도가 생기면
    // "사고 토큰이 실제로 얼마나 예산을 먹었나"를 지금처럼 output_tokens 총합만으로 추정하지
    // 않고 바로 확정할 수 있게 하기 위해서다(2026-09-18 실측에서는 이 분리가 없어 추정에
    // 그쳤다). 글자 수는 토큰 수와 정확히 비례하지 않지만(한글·영문 혼용 시 특히), 요청한 것은
    // "글자 수"이고 실제 토큰 분해는 API 응답에 없다.
    const thinkingChars = message.content
      .filter((b) => b.type === 'thinking')
      .reduce((sum, b) => sum + (b.thinking?.length ?? 0), 0)
    const textChars = message.content
      .filter((b) => b.type === 'text')
      .reduce((sum, b) => sum + (b.text?.length ?? 0), 0)
    console.log(
      `[jungcheck-ai] 턴 stop_reason=${turnMeta.stopReason} output_tokens=${turnMeta.outputTokens} ` +
      `사고글자수=${thinkingChars} 텍스트글자수=${textChars} tool_use=${toolUses.length}`,
    )

    // §7 A-2: max_tokens 로 잘린 턴은 디스패치하지 않고 여기서 바로 끝낸다. 실측(2026-09-18):
    // content_block_start 가 이미 나간 tool_use 블록은 잘려도 message.content 에 남아 위
    // toolUses 에 걸린다 — 그래서 이 검사 없이 그대로 진행하면 submit_plan 이 정상 호출된 것처럼
    // 실행되고, partial-JSON 파서가 남긴 빈/불완전한 input 이 "(root) must be object" 류의
    // 스키마 오류로 모델에게 재시도 피드백된다. 모델은 진짜 원인(예산 부족)을 스키마 오류에서
    // 유추할 수 없어 사고 토큰을 더 쓰며 재시도하고, 재시도 턴도 같은 이유로 다시 잘린다(실측:
    // 두 독립 실행 모두 재시도 턴에서 output_tokens 가 다시 정확히 maxTokens 만큼 찍힘) — 이
    // 악순환을 끊는다. 잘린 턴은 도구 호출이 있든 없든(텍스트만 잘렸어도) 정상 진행할 방법이
    // 없으므로 무조건 여기서 끝낸다.
    if (turnMeta.stopReason === 'max_tokens') {
      return { stopReason: 'max_tokens', usage }
    }

    // "마지막 턴" = 제출 도구(submit_plan/submit_report)를 부른 턴, 또는 도구 호출이 아예
    // 없는 턴(end_turn — 넛지로 이어지든 진짜 끝이든, 그 시점까지의 설명은 보여줄 가치가 있다).
    // 그 밖의(중간 조사용) 도구 호출 턴에서 모인 텍스트는 버린다.
    const isFinalToolCall = toolUses.some((tu) => finalToolNameSet.has(tu.name))
    const isFinalTurn = toolUses.length === 0 || isFinalToolCall
    if (isFinalTurn && turnText) {
      // §1: 제출 도구를 부른 턴은 "처음 한 번만" 내보낸다. 도구 호출 없이 끝나는 턴(넛지·
      // end_turn)은 이 제한과 무관하다 — 애초에 재제출 시나리오가 아니다.
      if (!isFinalToolCall || !finalToolTextSent) {
        emit({ type: 'message_delta', text: turnText })
        if (isFinalToolCall) finalToolTextSent = true
      }
    }

    if (toolUses.length === 0) {
      if (nudgeMessage && nudges < maxNudges) {
        nudges++
        messages.push({ role: 'user', content: nudgeMessage })
        continue
      }
      return { stopReason: 'end_turn_without_tool', usage }
    }

    // 같은 턴 안에서 도구 이름별로 묶는다(§4.3).
    const groups = new Map()
    for (const tu of toolUses) {
      if (!groups.has(tu.name)) groups.set(tu.name, [])
      groups.get(tu.name).push(tu)
    }

    const results = []
    let stop = null

    for (const [name, group] of groups) {
      const stepId = group[0].id
      emit({ type: 'status', step: { id: stepId, label: labelOf(name, group[0].input), state: 'running', tool: name } })

      const outcomes = []
      for (const tu of group) {
        try {
          const outcome = await executeTool(name, tu.input, turnMeta, tu.id)
          outcomes.push({ tu, outcome })
        } catch (err) {
          outcomes.push({ tu, error: err })
        }
      }

      const anyError = outcomes.some((o) => o.error)
      const anyWarn = outcomes.some((o) => o.outcome?.state === 'warn')
      const state = anyError ? 'error' : anyWarn ? 'warn' : 'done'
      const errorCount = outcomes.filter((o) => o.error).length
      const detail = group.length > 1
        ? batchedDetail(name, group.length, errorCount)
        : (outcomes[0].error ? '도구 실행 실패' : outcomes[0].outcome.detail)

      emit({ type: 'status', step: { id: stepId, label: labelOf(name, group[0].input), state, detail } })

      for (const { tu, outcome, error } of outcomes) {
        if (error) {
          results.push({ type: 'tool_result', tool_use_id: tu.id, content: String(error.message ?? error), is_error: true })
          continue
        }
        results.push({ type: 'tool_result', tool_use_id: tu.id, content: outcome.content })
        // §6 보고서 수치 대조 같은, "도구 자체는 성공했지만 그 위의 내용 검사에서 문제를
        // 찾았다"는 별도 알림을 위한 일반 메커니즘이다 — 어떤 도구든 outcome.extraStatus 를
        // 채우면 그 도구의 메인 status 줄과 별개로 한 줄 더 emit 된다(id 는 `${tu.id}${suffix}`
        // 라 그 tool_use 로 추적된다). 지금은 definitions.js 의 submit_report case 만 쓴다.
        if (outcome.extraStatus) {
          const { suffix, label, state: exState, detail: exDetail } = outcome.extraStatus
          emit({ type: 'status', step: { id: `${tu.id}${suffix}`, label, state: exState, detail: exDetail } })
        }
        if (outcome.terminate && !stop) stop = outcome
      }
    }

    messages.push({ role: 'user', content: results })

    if (stop) return { stopReason: 'terminated', payload: stop.payload, usage }
  }
}

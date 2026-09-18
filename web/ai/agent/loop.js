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
}) {
  const client = new Anthropic({ apiKey })
  const usage = EMPTY_USAGE()
  const finalToolNameSet = new Set(finalToolNames)
  let nudges = 0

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

    // "마지막 턴" = 제출 도구(submit_plan/submit_report)를 부른 턴, 또는 도구 호출이 아예
    // 없는 턴(end_turn — 넛지로 이어지든 진짜 끝이든, 그 시점까지의 설명은 보여줄 가치가 있다).
    // 그 밖의(중간 조사용) 도구 호출 턴에서 모인 텍스트는 버린다.
    const isFinalTurn = toolUses.length === 0 || toolUses.some((tu) => finalToolNameSet.has(tu.name))
    if (isFinalTurn && turnText) {
      emit({ type: 'message_delta', text: turnText })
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
          const outcome = await executeTool(name, tu.input, turnMeta)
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
        if (outcome.terminate && !stop) stop = outcome
      }
    }

    messages.push({ role: 'user', content: results })

    if (stop) return { stopReason: 'terminated', payload: stop.payload, usage }
  }
}

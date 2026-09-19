// §7 [C] req 'close' → AbortController → runAgent 의 실제 계약(신규 턴을 시작하지 않는다)을
// 네트워크 없이 고정한다. Anthropic 클라이언트를 흉내 내는 스텁을 agent/loop.js 의
// createClient 주입점(§7 [C] 를 위해 추가)에 꽂아 검증한다 — 실제 API 콜은 하지 않는다.
//
// 2026-09-18 실측(테스트 1 1회차)에서 curl 클라이언트를 죽였는데도 서버가 360초 상한까지 그대로
// 돌았다. 코드를 읽어보면 req.on('close') → controller.abort() → runAgent(signal) 배선 자체는
// 맞게 되어 있다(routes/plan.js, loop.js) — 이 테스트는 그 "맞게 되어 있다"는 쪽, 즉 signal 이
// 실제로 abort 되면 loop.js 가 더 진행하지 않는다는 것만 고정한다. 실제 왜 그날 안 끊겼는지는
// (Vite 미들웨어 계층에서 close 이벤트 자체가 발화하지 않았을 가능성 등) 라이브 재현 없이는
// 확정할 수 없어 이 테스트의 범위 밖이다 — docs/AI_PART_STATUS.md §7 [C] 참고.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runAgent } from '../agent/loop.js'
import { createScriptedFakeClient } from '../agent/fakeClient.js'

function makeMessage({ stopReason, outputTokens = 10, content = [] }) {
  return {
    stop_reason: stopReason,
    usage: { output_tokens: outputTokens, input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    content,
  }
}

// 실제 Anthropic SDK 의 client.messages.stream(...) 을 흉내 낸다 — .on() 은 텍스트 델타 구독
// 자리만 채우고(이 테스트들은 텍스트를 안 씀), finalMessage() 는 미리 준비한 메시지를 순서대로
// resolve 한다. 준비한 메시지보다 stream() 이 더 불리면(=루프가 멈춰야 하는데 안 멈췄다는 뜻)
// 바로 에러를 던져 테스트가 실패하게 한다.
function stubClient(messages) {
  let call = 0
  return {
    messages: {
      stream() {
        if (call >= messages.length) {
          throw new Error(`stream() 이 예상보다 더 호출됨 (call ${call + 1}) — 루프가 멈췄어야 한다`)
        }
        const message = messages[call]
        call++
        return { on() {}, finalMessage: () => Promise.resolve(message) }
      },
    },
    callCount: () => call,
  }
}

test('signal 이 이미 abort 된 상태로 들어오면 첫 턴도 시작하지 않는다', async () => {
  const controller = new AbortController()
  controller.abort()
  const client = stubClient([])

  const outcome = await runAgent({
    apiKey: 'test',
    system: [],
    tools: [],
    messages: [{ role: 'user', content: 'q' }],
    executeTool: async () => { throw new Error('도구가 불려서는 안 됨') },
    emit: () => {},
    signal: controller.signal,
    createClient: () => client,
  })

  assert.equal(outcome.stopReason, 'aborted')
  assert.equal(client.callCount(), 0)
})

test('§7 [C] 도구 실행 중 클라이언트가 끊겨 signal 이 abort 되면 다음 턴을 시작하지 않고 멈춘다', async () => {
  const controller = new AbortController()
  let toolCalls = 0

  const client = stubClient([
    makeMessage({
      stopReason: 'tool_use',
      content: [{ type: 'tool_use', id: 't1', name: 'get_data_inventory', input: { scope: 'generated', search: null } }],
    }),
    // 이 두 번째 메시지는 정상 동작이라면 절대 소비되지 않는다(stubClient 가 소비되면 통과시킨다
    // — 실패를 보려면 아래 callCount 단언이 이 메시지가 안 쓰였음을 확인한다).
    makeMessage({ stopReason: 'end_turn', content: [] }),
  ])

  const outcome = await runAgent({
    apiKey: 'test',
    system: [],
    tools: [],
    messages: [{ role: 'user', content: 'q' }],
    executeTool: async () => {
      toolCalls++
      // 실제 서버에서 req.on('close') 가 언제 발화할지는 도구 실행(API 왕복)과 동시에 일어날
      // 수 있는 비동기 이벤트다 — 그 타이밍을 여기서 흉내 낸다.
      controller.abort()
      return { content: '{}', detail: 'ok', state: 'done' }
    },
    emit: () => {},
    signal: controller.signal,
    createClient: () => client,
  })

  assert.equal(toolCalls, 1)
  assert.equal(client.callCount(), 1) // stream() 이 두 번째(=다음 턴)로 불리지 않았다
  assert.equal(outcome.stopReason, 'aborted')
})

test('§7 A-2: stop_reason==="max_tokens" 인 턴은 도구를 실행하지 않고 즉시 종료한다', async () => {
  const controller = new AbortController()
  let toolCalls = 0

  // 실측(2026-09-18, docs/AI_PART_STATUS.md §7①) 재현: max_tokens 로 잘려도 이미 열린 tool_use
  // 블록은 message.content 에 남는다. 이 블록을 그대로 실행하면 partial-JSON 파서가 채운 빈/
  // 불완전한 input 이 "(root) must be object" 류 스키마 오류로 모델에게 재시도 피드백되어
  // 같은 이유로 다시 잘리는 악순환에 빠진다 — 그래서 디스패치 자체를 막는다.
  const client = stubClient([
    makeMessage({
      stopReason: 'max_tokens',
      outputTokens: 16000,
      content: [{ type: 'tool_use', id: 't1', name: 'submit_plan', input: {} }],
    }),
  ])

  const outcome = await runAgent({
    apiKey: 'test',
    system: [],
    tools: [],
    messages: [{ role: 'user', content: 'q' }],
    executeTool: async () => { toolCalls++; return { content: '{}', detail: 'ok', state: 'done' } },
    emit: () => {},
    signal: controller.signal,
    createClient: () => client,
    finalToolNames: ['submit_plan'],
  })

  assert.equal(toolCalls, 0)
  assert.equal(client.callCount(), 1)
  assert.equal(outcome.stopReason, 'max_tokens')
})

// §③ message_delta 는 마지막 턴(submit_plan/submit_report 를 부르는 턴)에서만 나간다(§4.3).
// createScriptedFakeClient(agent/fakeClient.js, §7[C] 진단용 스텁의 확장)로 "중간 조사 턴에서
// 텍스트 → 도구 호출" 다음 "제출 턴에서 텍스트 → submit_plan" 순서를 그대로 재생해, 앞선 턴의
// 텍스트는 emit 되지 않고 마지막 턴의 텍스트만 하나로 이어 붙어 emit 되는지 고정한다. 실제
// Anthropic API 는 부르지 않는다.
test('§③ message_delta: 마지막 턴(submit_plan 을 부르는 턴)의 텍스트만 emit 되고, 앞선 도구 턴의 텍스트는 안 나간다', async () => {
  const events = []
  const client = createScriptedFakeClient([
    {
      // 중간 조사 턴 — 이 텍스트는 화면에 나가면 안 된다(§4.3 "그 밖의 도구 호출 턴에서 모인
      // 텍스트는 버린다").
      textChunks: ['먼저 ', '자료를 확인하겠습니다.'],
      message: makeMessage({
        stopReason: 'tool_use',
        content: [{ type: 'tool_use', id: 't1', name: 'get_data_inventory', input: { scope: 'generated', search: null } }],
      }),
    },
    {
      // 제출 턴 — 이 텍스트만 message_delta 로 나가야 한다.
      textChunks: ['요청을 이렇게 ', '이해했습니다. ', '계획을 준비했습니다.'],
      message: makeMessage({
        stopReason: 'tool_use',
        content: [{ type: 'tool_use', id: 't2', name: 'submit_plan', input: { plan: {} } }],
      }),
    },
  ])

  const outcome = await runAgent({
    apiKey: 'test',
    system: [],
    tools: [],
    messages: [{ role: 'user', content: 'q' }],
    executeTool: async (name) => ({
      content: '{}',
      detail: 'ok',
      state: 'done',
      // submit_plan 이 성공하면 루프를 끝낸다 — 실제 definitions.js 의 계약과 같다(terminate).
      ...(name === 'submit_plan' ? { terminate: true, payload: { ok: true, plan: {} } } : {}),
    }),
    emit: (e) => events.push(e),
    signal: new AbortController().signal,
    createClient: () => client,
    finalToolNames: ['submit_plan'],
  })

  assert.equal(outcome.stopReason, 'terminated')
  assert.equal(client.callCount(), 2)

  const deltas = events.filter((e) => e.type === 'message_delta')
  assert.equal(deltas.length, 1, `message_delta 는 정확히 1개여야 한다 (받은 것: ${JSON.stringify(deltas)})`)
  assert.equal(deltas[0].text, '요청을 이렇게 이해했습니다. 계획을 준비했습니다.')

  // 중간 턴의 텍스트가 어떤 이벤트에도 섞여 나오지 않았는지 전체를 훑어 확인한다.
  assert.ok(!JSON.stringify(events).includes('자료를 확인하겠습니다'), '중간 조사 턴의 텍스트가 emit 됐다')
})

// §1(2026-09-19): 첫 제출이 거부되고 재제출이 통과하는 시나리오 — 실측(2026-09-18 라이브)에서
// "계획 제출 형식 오류를 고쳐 다시 제출합니다" 같은 재제출 턴의 내부 사정 문구가 그대로
// message_delta 로 나갔다. 첫 턴의 설명은 유지하고, 재제출 턴의 텍스트는 검증·재시도 로직과
// 무관하게 버려지는지 고정한다.
test('§1 첫 제출이 거부되고 재제출이 통과해도 message_delta 는 첫 턴 텍스트 하나만 나간다', async () => {
  const events = []
  const client = createScriptedFakeClient([
    {
      textChunks: ['요청을 이렇게 이해했습니다. ', '계획을 준비했습니다.'], // 유지돼야 함
      message: makeMessage({
        stopReason: 'tool_use',
        content: [{ type: 'tool_use', id: 't1', name: 'submit_plan', input: { plan: { bad: true } } }],
      }),
    },
    {
      // 실측 재현 문구 — 화면에 나가면 안 된다.
      textChunks: ['계획 제출 형식 오류를 고쳐 ', '다시 제출합니다.'],
      message: makeMessage({
        stopReason: 'tool_use',
        content: [{ type: 'tool_use', id: 't2', name: 'submit_plan', input: { plan: { bad: false } } }],
      }),
    },
  ])

  let submitPlanCalls = 0
  const outcome = await runAgent({
    apiKey: 'test',
    system: [],
    tools: [],
    messages: [{ role: 'user', content: 'q' }],
    executeTool: async (name) => {
      if (name !== 'submit_plan') return { content: '{}', detail: 'ok', state: 'done' }
      submitPlanCalls++
      // 실제 definitions.js 의 submit_plan 계약과 같다 — 검증 실패는 terminate 없이 오류만
      // 낸다(재시도 여지를 남김), 통과하면 terminate 로 루프를 끝낸다.
      if (submitPlanCalls === 1) {
        return { content: JSON.stringify({ ok: false, errors: ['형식 오류'] }), detail: '검증 오류 1건', state: 'error' }
      }
      return { content: JSON.stringify({ ok: true }), detail: '통과', state: 'done', terminate: true, payload: { ok: true, plan: {} } }
    },
    emit: (e) => events.push(e),
    signal: new AbortController().signal,
    createClient: () => client,
    finalToolNames: ['submit_plan'],
  })

  assert.equal(submitPlanCalls, 2)
  assert.equal(outcome.stopReason, 'terminated')
  assert.equal(client.callCount(), 2)

  const deltas = events.filter((e) => e.type === 'message_delta')
  assert.equal(deltas.length, 1, `message_delta 는 정확히 1개여야 한다 (받은 것: ${JSON.stringify(deltas)})`)
  assert.equal(deltas[0].text, '요청을 이렇게 이해했습니다. 계획을 준비했습니다.')
  assert.ok(!JSON.stringify(events).includes('다시 제출합니다'), '재제출 턴의 텍스트가 emit 됐다')
})

// §7 [B](2026-09-19, 라이브 호출 없음): "연결을 닫기 전에 반드시 run_completed 나 error 를
// 보낸다"를 plan·execute 두 라우트의 모든 종료 경로에서 고정한다 — 모델 호출 전 검증 거부,
// end_turn(도구 없음), max_tokens 절단, refusal, 재제출 한도 초과, 도구 예외(복구됨), 시간 상한
// 초과, 정상 종료. 예외는 클라이언트가 먼저 끊은 경우(보낼 대상이 없다)뿐이다. 15초 ping
// 유지도 별도로 확인한다. 전부 fake/scripted 클라이언트 + ai/tests/_http_mocks.js 로만 검증한다
// — 실제 Anthropic API·실 HTTP 서버는 전혀 쓰지 않는다.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handlePlan, PLAN_TIME_LIMIT_MS } from '../routes/plan.js'
import { handleExecute, EXECUTE_TIME_LIMIT_MS } from '../routes/execute.js'
import { createSseEmitter } from '../agent/sse.js'
import { createScriptedFakeClient } from '../agent/fakeClient.js'
import { makeFakeReq, makeFakeRes } from './_http_mocks.js'

const ENV = { ANTHROPIC_API_KEY: 'test-key-not-actually-used' }

const MINIMAL_PLAN = {
  schema_version: 'plan.v1',
  query: 'q',
  in_scope: true,
  understanding: { summary: 's', goal: 'g', region: 'r', spatial_unit: 'u', target_rule: 't', time_basis: 'b' },
  assumptions: [],
  data_needs: [
    { id: 'n1', need: '필요', fit: 'suitable', sources: [], reason: '이유', warnings: [], decision_required: false, default_decision: 'accept' },
  ],
  axes: [{ id: 'axis1', name: '축', status: 'existing', role: 'typology', formula_display: 'a/b', null_rule: 'r' }],
  deliverables: [{ id: 'd1', kind: 'report', title: '보고서', purpose: '목적' }],
  new_assets: [],
  out_of_scope: [],
  execution_steps: [],
  caveat_summary: '요약',
}

function makeMessage({ stopReason, outputTokens = 10, content = [] }) {
  return {
    stop_reason: stopReason,
    usage: { output_tokens: outputTokens, input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
    content,
  }
}

function toolUse(id, name, input) {
  return { type: 'tool_use', id, name, input }
}

// 항상 도구 호출 없이 end_turn 을 낸다 — loop.js 의 넛지(maxNudges:1)까지 소진되면
// end_turn_without_tool 로 끝난다.
function endTurnClient() {
  return createScriptedFakeClient([
    { message: makeMessage({ stopReason: 'end_turn', content: [] }) },
    { message: makeMessage({ stopReason: 'end_turn', content: [] }) },
  ])
}

function assertExactlyOneTerminalEvent(events, { allowPlanEvent = false } = {}) {
  const terminal = events.filter((e) => e.type === 'run_completed' || e.type === 'error')
  assert.equal(terminal.length, 1, `run_completed 또는 error 가 정확히 1개 있어야 한다 (받은 이벤트: ${JSON.stringify(events)})`)
  return terminal[0]
}

// ---------- 공통 시나리오: plan·execute 양쪽에 대해 같은 걸 확인한다 ----------

const ROUTES = [
  {
    phase: 'plan',
    run: (createClient) => {
      const req = makeFakeReq({ query: 'q', record: false })
      const res = makeFakeRes()
      return handlePlan(req, res, ENV, { createClient }).then(() => res)
    },
  },
  {
    phase: 'execute',
    run: (createClient) => {
      const req = makeFakeReq({ plan: MINIMAL_PLAN, decisions: {}, record: false })
      const res = makeFakeRes()
      return handleExecute(req, res, ENV, { createClient }).then(() => res)
    },
  },
]

for (const { phase, run } of ROUTES) {
  test(`§7[B] ${phase}: end_turn_without_tool 이면 error 로 끝난다(run_completed 아님)`, async () => {
    const res = await run(() => endTurnClient())
    const events = res.getEvents()
    const terminal = assertExactlyOneTerminalEvent(events)
    assert.equal(terminal.type, 'error')
    assert.equal(terminal.code, 'validation')
  })

  test(`§7[B] ${phase}: stop_reason=max_tokens 로 잘리면 error(upstream) 로 끝난다`, async () => {
    const client = createScriptedFakeClient([
      { message: makeMessage({ stopReason: 'max_tokens', outputTokens: 16000, content: [toolUse('t1', phase === 'plan' ? 'submit_plan' : 'submit_report', {})] }) },
    ])
    const res = await run(() => client)
    const events = res.getEvents()
    const terminal = assertExactlyOneTerminalEvent(events)
    assert.equal(terminal.type, 'error')
    assert.equal(terminal.code, 'upstream')
  })

  test(`§7[B] ${phase}: stop_reason=refusal 이면 error(refusal) 로 끝난다`, async () => {
    const client = createScriptedFakeClient([{ message: makeMessage({ stopReason: 'refusal', content: [] }) }])
    const res = await run(() => client)
    const events = res.getEvents()
    const terminal = assertExactlyOneTerminalEvent(events)
    assert.equal(terminal.type, 'error')
    assert.equal(terminal.code, 'refusal')
  })

  test(`§7[B] ${phase}: 클라이언트가 먼저 끊으면(abort) error·run_completed 어느 것도 안 보낸다(보낼 대상이 없다)`, async () => {
    // 절대 resolve 되지 않는 스트림 — 모델 응답을 기다리는 동안 클라이언트가 끊긴 상황을 흉내낸다.
    const client = {
      messages: {
        stream(_params, { signal } = {}) {
          return {
            on() {},
            finalMessage: () => new Promise((_resolve, reject) => {
              signal?.addEventListener('abort', () => {
                const e = new Error('aborted')
                e.name = 'AbortError'
                reject(e)
              })
            }),
          }
        },
      },
    }
    const reqBody = phase === 'plan' ? { query: 'q', record: false } : { plan: MINIMAL_PLAN, decisions: {}, record: false }
    const req = makeFakeReq(reqBody)
    const res = makeFakeRes()
    const handler = phase === 'plan' ? handlePlan : handleExecute
    const promise = handler(req, res, ENV, { createClient: () => client })
    // 모델이 아직 응답하기 전에 클라이언트가 끊는다.
    await new Promise((r) => setImmediate(r))
    res.simulateClientDisconnect()
    await promise
    const events = res.getEvents()
    assert.equal(events.some((e) => e.type === 'error' || e.type === 'run_completed'), false, `클라이언트 disconnect 후에는 종료 이벤트를 보내면 안 된다 (받은 이벤트: ${JSON.stringify(events)})`)
  })
}

// ---------- plan 전용: submit_plan 재제출 한도 초과 ----------

test('§7[B] plan: submit_plan 이 3회 연속 실패(재제출 한도 초과)하면 error(validation) 로 끝난다', async () => {
  const badInput = { plan: { ...MINIMAL_PLAN, in_scope: false, out_of_scope: [] } } // 의미 검증 위반, 매번 같은 이유로 실패
  const client = createScriptedFakeClient([
    { message: makeMessage({ stopReason: 'tool_use', content: [toolUse('t1', 'submit_plan', badInput)] }) },
    { message: makeMessage({ stopReason: 'tool_use', content: [toolUse('t2', 'submit_plan', badInput)] }) },
    { message: makeMessage({ stopReason: 'tool_use', content: [toolUse('t3', 'submit_plan', badInput)] }) },
  ])
  const req = makeFakeReq({ query: 'q', record: false })
  const res = makeFakeRes()
  await handlePlan(req, res, ENV, { createClient: () => client })
  const events = res.getEvents()
  const terminal = assertExactlyOneTerminalEvent(events)
  assert.equal(terminal.type, 'error')
  assert.equal(terminal.code, 'validation')
  assert.equal(client.callCount(), 3, '한도(3회)만큼만 불렸어야 한다')
})

// ---------- execute 전용: submit_report 재제출 한도는 없다(§7 A-1 은 submit_plan 전용) ----------
// submit_report 는 구조 검증만 있고 §5 의 "최대 2회 재제출" 규정이 없다 — end_turn_without_tool
// 로 자연히 끝나는 경로(위에서 이미 확인)가 실질적인 상한 역할을 한다. 별도 테스트 불필요.

// ---------- 도구 예외가 발생해도(loop.js 가 잡아 is_error 로 되돌림) 결국 정상 종료한다 ----------

test('§7[B] plan: 중간에 도구가 예외를 던져도(잡혀서 모델에게 되돌아감) 다음 턴에 정상 제출하면 run_completed 로 끝난다', async () => {
  const client = createScriptedFakeClient([
    // aggregate_grids 에 허용 안 된 group_by 필드 — tools/aggregate_grids.js 가 동기 throw.
    { message: makeMessage({ stopReason: 'tool_use', content: [toolUse('t1', 'aggregate_grids', { population: 'analysis_target', filter: null, group_by: ['no_such_field'], measures: [{ op: 'count', field: null, as: 'n' }] })] }) },
    { message: makeMessage({ stopReason: 'tool_use', content: [toolUse('t2', 'submit_plan', { plan: MINIMAL_PLAN })] }) },
  ])
  const req = makeFakeReq({ query: 'q', record: false })
  const res = makeFakeRes()
  await handlePlan(req, res, ENV, { createClient: () => client })
  const events = res.getEvents()
  assert.equal(events.some((e) => e.type === 'error'), false)
  const terminal = assertExactlyOneTerminalEvent(events)
  assert.equal(terminal.type, 'run_completed')
  assert.equal(client.callCount(), 2)
})

test('§7[B] execute: 중간에 도구가 예외를 던져도(잡혀서 모델에게 되돌아감) 다음 턴에 정상 제출하면 run_completed 로 끝난다', async () => {
  const client = createScriptedFakeClient([
    // build_map 의 axis 레이어가 run 메모리에 없는 축을 가리킴 — tools/build_map.js 가 동기 throw.
    { message: makeMessage({ stopReason: 'tool_use', content: [toolUse('t1', 'build_map', { title: 't', layer: { type: 'axis', axis_id: 'ghost' } })] }) },
    { message: makeMessage({ stopReason: 'tool_use', content: [toolUse('t2', 'submit_report', { title: '보고서', markdown: 'md', facts: [] })] }) },
  ])
  const req = makeFakeReq({ plan: MINIMAL_PLAN, decisions: {}, record: false })
  const res = makeFakeRes()
  await handleExecute(req, res, ENV, { createClient: () => client })
  const events = res.getEvents()
  assert.equal(events.some((e) => e.type === 'error'), false)
  const terminal = assertExactlyOneTerminalEvent(events)
  assert.equal(terminal.type, 'run_completed')
  assert.equal(client.callCount(), 2)
})

// ---------- 시간 상한 초과 ----------
// PLAN_TIME_LIMIT_MS/EXECUTE_TIME_LIMIT_MS(수 분)를 실제로 기다리지 않는다 — node:test 의
// mock.timers 로 setTimeout 을 가짜 시계로 바꾸고, 절대 resolve 되지 않는(그러나 signal abort 는
// respect 하는) 스텁 클라이언트로 "모델 응답을 기다리는 중" 상태를 흉내낸 뒤 시계를 상한만큼
// 밀어 타이머가 실제로 발화하게 한다.
function makeForeverPendingClient() {
  return {
    messages: {
      stream(_params, { signal } = {}) {
        return {
          on() {},
          finalMessage: () => new Promise((_resolve, reject) => {
            signal?.addEventListener('abort', () => {
              const e = new Error('aborted')
              e.name = 'AbortError'
              reject(e)
            })
          }),
        }
      },
    },
  }
}

test('§7[B] plan: 시간 상한(PLAN_TIME_LIMIT_MS) 초과 시 error(upstream) 로 끝난다', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const req = makeFakeReq({ query: 'q', record: false })
  const res = makeFakeRes()
  const promise = handlePlan(req, res, ENV, { createClient: () => makeForeverPendingClient() })
  await new Promise((r) => setImmediate(r)) // 스트림 호출이 시작될 시간을 준다
  t.mock.timers.tick(PLAN_TIME_LIMIT_MS)
  await promise
  const events = res.getEvents()
  const terminal = assertExactlyOneTerminalEvent(events)
  assert.equal(terminal.type, 'error')
  assert.equal(terminal.code, 'upstream')
  assert.match(terminal.message, /360초/)
})

test('§7[B] execute: 시간 상한(EXECUTE_TIME_LIMIT_MS) 초과 시 error(upstream) 로 끝난다', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const req = makeFakeReq({ plan: MINIMAL_PLAN, decisions: {}, record: false })
  const res = makeFakeRes()
  const promise = handleExecute(req, res, ENV, { createClient: () => makeForeverPendingClient() })
  await new Promise((r) => setImmediate(r))
  t.mock.timers.tick(EXECUTE_TIME_LIMIT_MS)
  await promise
  const events = res.getEvents()
  const terminal = assertExactlyOneTerminalEvent(events)
  assert.equal(terminal.type, 'error')
  assert.equal(terminal.code, 'upstream')
  assert.match(terminal.message, /600초/)
})

// ---------- 정상 종료(대조군) ----------

test('§7[B] plan: 정상 제출이면 plan → run_completed 순으로 끝난다(대조군)', async () => {
  const client = createScriptedFakeClient([{ message: makeMessage({ stopReason: 'tool_use', content: [toolUse('t1', 'submit_plan', { plan: MINIMAL_PLAN })] }) }])
  const req = makeFakeReq({ query: 'q', record: false })
  const res = makeFakeRes()
  await handlePlan(req, res, ENV, { createClient: () => client })
  const events = res.getEvents()
  assert.deepEqual(events.map((e) => e.type).filter((t) => t === 'plan' || t === 'run_completed'), ['plan', 'run_completed'])
})

test('§7[B] execute: 정상 제출이면 run_completed 로 끝난다(대조군)', async () => {
  const client = createScriptedFakeClient([{ message: makeMessage({ stopReason: 'tool_use', content: [toolUse('t1', 'submit_report', { title: '보고서', markdown: 'md', facts: [] })] }) }])
  const req = makeFakeReq({ plan: MINIMAL_PLAN, decisions: {}, record: false })
  const res = makeFakeRes()
  await handleExecute(req, res, ENV, { createClient: () => client })
  const events = res.getEvents()
  assert.equal(assertExactlyOneTerminalEvent(events).type, 'run_completed')
})

// ---------- 15초 ping 유지 ----------
// createSseEmitter 를 직접 단위 테스트한다 — 전체 라우트를 거치지 않고 ping 메커니즘만 고정.

test('§7[B] createSseEmitter: 15초마다 ": ping" 주석을 보낸다', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const res = makeFakeRes()
  const { end } = createSseEmitter(res, { runId: 'r1', record: false })
  assert.equal(res.getText().includes(': ping'), false, '아직 15초가 안 지났으면 ping 이 없어야 한다')
  t.mock.timers.tick(15000)
  assert.ok(res.getText().includes(': ping\n\n'), 'ping 주석이 나가야 한다')
  t.mock.timers.tick(15000)
  assert.equal((res.getText().match(/: ping\n\n/g) ?? []).length, 2, '15초마다 반복돼야 한다')
  end()
})

test('§7[B] createSseEmitter: end() 를 부르면 ping 타이머가 멈춘다', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const res = makeFakeRes()
  const { end } = createSseEmitter(res, { runId: 'r1', record: false })
  end()
  const before = res.getText()
  t.mock.timers.tick(30000)
  assert.equal(res.getText(), before, 'end() 이후에는 ping 이 더 나가면 안 된다')
})

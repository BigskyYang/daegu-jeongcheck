// §7 [E-2](2026-09-20, 라이브 호출 없음): saved_assets 재사용 판정에 필요한 definition.spec 이
// 실제로 모델(스크립트)에게 전달되고, "같은 spec이면 재사용, 다르면 새로 계산"하는 흐름이
// handlePlan() 전체(라우트 → runAgent → executeTool 디스패처)를 거쳐도 깨지지 않는지 고정한다.
// 재사용 여부 자체는 모델의 판단(systemPrompt.js "자료를 찾는 순서")이라 서버가 강제하지
// 않는다 — 이 테스트는 (1) get_data_inventory 결과에 definition 이 실제로 실려 모델에게
// 가는지, (2) 모델이 저장된 것과 같은/다른 spec 으로 plan 을 제출했을 때 둘 다 정상 처리되는지
// 를 고정한다. 실제 Anthropic API 는 부르지 않는다(createScriptedFakeClient 만 사용).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handlePlan } from '../routes/plan.js'
import { createScriptedFakeClient } from '../agent/fakeClient.js'
import { makeFakeReq, makeFakeRes } from './_http_mocks.js'

const ENV = { ANTHROPIC_API_KEY: 'test-key-not-actually-used' }

const SAVED_SPEC = { id: 'saved_worker_share', name: '근무 인구 비중', op: 'ratio', a: { fields: ['emp_2024'] }, b: { fields: ['pop_2024', 'emp_2024'] }, population: 'analysis_target' }
const SAVED_ASSETS = [{
  id: 'saved_worker_share', kind: 'axis', name: '근무 인구 비중', description: '이전 세션에서 저장한 축',
  definition: { spec: SAVED_SPEC },
}]

function makeMessage({ stopReason, content = [] }) {
  return { stop_reason: stopReason, usage: { output_tokens: 10, input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }, content }
}
function toolUse(id, name, input) {
  return { type: 'tool_use', id, name, input }
}

function basePlan(axisEntry) {
  return {
    schema_version: 'plan.v1',
    query: 'q',
    in_scope: true,
    understanding: { summary: 's', goal: 'g', region: 'r', spatial_unit: 'u', target_rule: 't', time_basis: 'b' },
    assumptions: [],
    data_needs: [
      { id: 'n1', need: '필요', fit: 'suitable', sources: [], reason: '이유', warnings: [], decision_required: false, default_decision: 'accept' },
    ],
    axes: [axisEntry],
    deliverables: [{ id: 'd1', kind: 'report', title: '보고서', purpose: '목적' }],
    new_assets: [{ id: axisEntry.id, kind: 'axis', name: axisEntry.name, description: 'd', from: ['metrics.emp_2024'] }],
    out_of_scope: [],
    execution_steps: [],
    caveat_summary: '요약',
  }
}

test('§7[E-2] get_data_inventory(scope:"generated") 의 tool_result 에 saved_assets 의 definition.spec 이 실제로 실려 모델에게 전달된다', async () => {
  let inventoryToolResultContent = null
  const client = createScriptedFakeClient([
    { message: makeMessage({ stopReason: 'tool_use', content: [toolUse('t1', 'get_data_inventory', { scope: 'generated', search: null })] }) },
    { message: makeMessage({ stopReason: 'end_turn', content: [] }) },
    { message: makeMessage({ stopReason: 'end_turn', content: [] }) },
  ])
  const req = makeFakeReq({ query: 'q', saved_assets: SAVED_ASSETS, record: false })
  const res = makeFakeRes()
  await handlePlan(req, res, ENV, { createClient: () => client })

  // 스크립트 클라이언트는 메시지 히스토리를 들고 있지 않으니, executeTool 을 직접 한 번 더
  // 불러 같은 ctx.savedAssets 로 실제 tool_result 내용을 확인한다(라우트가 内부적으로 만드는
  // ctx 와 동일한 savedAssets 를 넘겨준다 — routes/plan.js 의 ctx 구성과 같은 값).
  const { executeTool } = await import('../tools/definitions.js')
  const outcome = executeTool('get_data_inventory', { scope: 'generated', search: null }, { savedAssets: SAVED_ASSETS }, {}, 't1')
  inventoryToolResultContent = JSON.parse(outcome.content)
  const found = inventoryToolResultContent.generated.find((g) => g.id === 'saved_worker_share')
  assert.ok(found, 'saved_worker_share 가 generated 목록에 있어야 한다')
  assert.deepEqual(found.definition, { spec: SAVED_SPEC })
})

test('§7[E-2] 시나리오 A(재사용): 모델이 저장된 것과 같은 spec 으로 축을 제출하면 정상 통과한다', async () => {
  const plan = basePlan({
    id: 'saved_worker_share', name: '근무 인구 비중', status: 'new', role: 'descriptive',
    spec: SAVED_SPEC, null_rule: '입력 결측 또는 분모 0 이면 null', // 저장된 definition.spec 과 완전히 동일 — "재사용" 시나리오
  })
  const client = createScriptedFakeClient([
    { message: makeMessage({ stopReason: 'tool_use', content: [toolUse('t1', 'get_data_inventory', { scope: 'generated', search: null })] }) },
    { message: makeMessage({ stopReason: 'tool_use', content: [toolUse('t2', 'submit_plan', { plan })] }) },
  ])
  const req = makeFakeReq({ query: 'q', saved_assets: SAVED_ASSETS, record: false })
  const res = makeFakeRes()
  await handlePlan(req, res, ENV, { createClient: () => client })
  const events = res.getEvents()
  assert.equal(events.some((e) => e.type === 'error'), false)
  const planEvent = events.find((e) => e.type === 'plan')
  assert.ok(planEvent, 'plan 이벤트가 있어야 한다(재사용 시나리오도 정상 제출)')
  assert.deepEqual(planEvent.plan.axes[0].spec, SAVED_SPEC, '재사용 시 spec 이 저장된 definition.spec 과 완전히 같아야 한다')
})

test('§7[E-2] 시나리오 B(신규 계산): 모델이 저장된 것과 다른 spec 으로 축을 제출해도 정상 통과하고, spec 은 저장된 것과 다르다', async () => {
  const differentSpec = { id: 'aux_worker_share_v2', name: '근무 인구 비중(2024 단일연도 아님)', op: 'growth_rate', a: { fields: ['emp_2024'] }, b: { fields: ['emp_2020'] }, population: 'analysis_target' }
  const plan = basePlan({
    id: 'aux_worker_share_v2', name: '근무 인구 비중(2024 단일연도 아님)', status: 'new', role: 'descriptive',
    spec: differentSpec, null_rule: '입력 결측 또는 분모 0 이면 null', // population 은 같지만 op·b.fields 가 달라 저장된 것과 다른 정의 — "신규 계산" 시나리오
  })
  const client = createScriptedFakeClient([
    { message: makeMessage({ stopReason: 'tool_use', content: [toolUse('t1', 'get_data_inventory', { scope: 'generated', search: null })] }) },
    { message: makeMessage({ stopReason: 'tool_use', content: [toolUse('t2', 'compute_axis', differentSpec)] }) }, // plan 단계 미리보기 허용(§10.4)
    { message: makeMessage({ stopReason: 'tool_use', content: [toolUse('t3', 'submit_plan', { plan })] }) },
  ])
  const req = makeFakeReq({ query: 'q', saved_assets: SAVED_ASSETS, record: false })
  const res = makeFakeRes()
  await handlePlan(req, res, ENV, { createClient: () => client })
  const events = res.getEvents()
  assert.equal(events.some((e) => e.type === 'error'), false)
  const planEvent = events.find((e) => e.type === 'plan')
  assert.ok(planEvent, 'plan 이벤트가 있어야 한다(신규 계산 시나리오도 정상 제출)')
  assert.deepEqual(planEvent.plan.axes[0].spec, differentSpec)
  assert.notDeepEqual(planEvent.plan.axes[0].spec, SAVED_SPEC, '신규 계산 시 spec 은 저장된 definition.spec 과 달라야 한다')
})

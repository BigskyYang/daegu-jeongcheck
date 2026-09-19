// §7 [C](2026-09-19, 라이브 호출 없음): execute 입력 검증·artifact 연결 조건을 고정한다.
// 지난 execute 녹화(execute-2026-09-18T12-16-24-314Z.json)를 먼저 직접 조회해 확인한 내용:
// - axis artifact 의 save.asset_id === plan.new_assets[].id === spec.id — 이미 맞았다(그
//   녹화의 toolUseId 는 실제로 "toolu_01..." 형태라 asset_id 와 전혀 다른 값이었다).
// - percent 축 값(aux_biz_growth/aux_emp_growth)은 원값 비율 그대로(예: p50 -0.0447) — ×100
//   된 적 없다. 이미 맞았다.
// - 그 녹화에는 type:"axis" 인 map artifact 가 아예 없어서(builtin 레이어만 씀) map↔axis
//   연결은 실측되지 않았다 — 코드를 읽어 실제로 버그를 찾았다: definitions.js 의 compute_axis
//   케이스가 ctx.axisValues 에 values 만 저장하고 format 은 안 저장해서, build_map.js 가
//   axisEntry.format 을 읽을 때 항상 undefined 였다. 이번에 고쳤다(위 정의 참고).
// - plan.in_scope===false 검증은 아예 없었다 — 이번에 추가했다(routes/execute.js).
// 이 테스트들은 그 두 가지 수정을 고정한다.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { executeTool } from '../tools/definitions.js'
import { handleExecute } from '../routes/execute.js'
import { makeFakeReq, makeFakeRes } from './_http_mocks.js'

function makeCtx(overrides = {}) {
  const events = []
  return { artifacts: [], axisValues: new Map(), emit: (e) => events.push(e), events, ...overrides }
}

const WORKER_SHARE_SPEC = { id: 'aux_worker_share', name: '근무 인구 비중', op: 'ratio', a: { fields: ['emp_2024'] }, b: { fields: ['pop_2024', 'emp_2024'] }, population: 'analysis_target' }

// §7 [E](2026-09-19): formula_display 는 이제 서버가 spec 에서 생성한다(axis_formula.js) —
// plan 픽스처가 formula_display 를 직접 안 써도 되고, status:"new" 축은 spec 이 있어야 한다
// (checkSemantics 가 원래도 요구하던 조건 — 이 픽스처들이 그동안 formula_display 를 그냥
// 신뢰하는 경로만 타서 spec 없이도 통과했었다).
const PLAN_WITH_AXIS = {
  axes: [{
    id: 'aux_worker_share', name: '근무 인구 비중', status: 'new', role: 'descriptive',
    spec: WORKER_SHARE_SPEC, null_rule: '입력 결측 또는 분모 0 이면 null',
  }],
  new_assets: [{ id: 'aux_worker_share', kind: 'axis', name: '근무 인구 비중', description: '설명' }],
}

test('§7[C] compute_axis → build_map(type:axis): map artifact 의 layer.format 이 axis artifact 의 format 과 같다', () => {
  const ctx = makeCtx({ plan: PLAN_WITH_AXIS })
  executeTool('compute_axis', WORKER_SHARE_SPEC, ctx, {}, 'toolu_axis1')
  const axisArtifact = ctx.artifacts.find((a) => a.kind === 'axis')
  assert.equal(axisArtifact.format, 'percent') // op:"ratio" → percent(현재 규칙)

  executeTool('build_map', { title: '근무 인구 비중 지도', layer: { type: 'axis', axis_id: 'aux_worker_share' } }, ctx, {}, 'toolu_map1')
  const mapArtifact = ctx.artifacts.find((a) => a.kind === 'map')
  assert.equal(mapArtifact.layer.axis_id, axisArtifact.spec.id, 'map.layer.axis_id 는 axis artifact 의 spec.id 와 같아야 한다')
  assert.equal(mapArtifact.layer.format, axisArtifact.format, 'map.layer.format 은 axis artifact 의 format 과 같아야 한다(수정 전엔 undefined 였다)')
  assert.notEqual(mapArtifact.layer.format, undefined)
})

test('§7[C] compute_axis(op:"difference"): axis·map 양쪽 다 format:"number" 로 일치한다', () => {
  const diffSpec = { id: 'aux_diff', name: '차이 축', op: 'difference', a: { fields: ['emp_2024'] }, b: { fields: ['pop_2024'] }, population: 'analysis_target' }
  const plan = {
    axes: [{ id: 'aux_diff', name: '차이 축', status: 'new', role: 'descriptive', spec: diffSpec, null_rule: 'r' }],
    new_assets: [{ id: 'aux_diff', kind: 'axis', name: '차이 축', description: '설명' }],
  }
  const ctx = makeCtx({ plan })
  executeTool('compute_axis', diffSpec, ctx, {}, 'toolu_axis2')
  executeTool('build_map', { title: 't', layer: { type: 'axis', axis_id: 'aux_diff' } }, ctx, {}, 'toolu_map2')
  const axisArtifact = ctx.artifacts.find((a) => a.kind === 'axis')
  const mapArtifact = ctx.artifacts.find((a) => a.kind === 'map')
  assert.equal(axisArtifact.format, 'number')
  assert.equal(mapArtifact.layer.format, 'number')
})

test('§7[C] compute_axis: percent 축의 values 는 ×100 되지 않은 원값 비율 그대로다(ratio 정의상 자연스러운 범위 확인)', () => {
  const ctx = makeCtx({ plan: PLAN_WITH_AXIS })
  executeTool('compute_axis', WORKER_SHARE_SPEC, ctx, {}, 'toolu_axis1')
  const axisArtifact = ctx.artifacts.find((a) => a.kind === 'axis')
  const vals = Object.values(axisArtifact.values).filter((v) => v != null)
  // emp/(pop+emp) 는 정의상 [0,1] 구간이다 — ×100 됐다면 최대값이 100 근처까지 갔을 것이다.
  assert.ok(vals.every((v) => v >= 0 && v <= 1), `emp/(pop+emp) 는 [0,1] 이어야 하는데 범위를 벗어난 값이 있다: ${Math.max(...vals)}`)
})

// ---------- plan.in_scope === false ----------

const OUT_OF_SCOPE_PLAN = {
  schema_version: 'plan.v1',
  query: '캐시백 주면 매출이 얼마나 늘어?',
  in_scope: false,
  understanding: { summary: 's', goal: 'g', region: 'r', spatial_unit: 'u', target_rule: 't', time_basis: 'b' },
  assumptions: [],
  data_needs: [],
  axes: [],
  deliverables: [],
  new_assets: [],
  out_of_scope: [{ request: '매출 효과 예측', reason: '인과 추정에 필요한 데이터가 없음' }],
  execution_steps: [],
  caveat_summary: '요약',
}

test('§7[C] execute: plan.in_scope===false 면 모델을 부르기 전에 validation 오류로 거부한다', async () => {
  let streamCalled = false
  const client = { messages: { stream() { streamCalled = true; throw new Error('불리면 안 됨') } } }
  const req = makeFakeReq({ plan: OUT_OF_SCOPE_PLAN, decisions: {}, record: false })
  const res = makeFakeRes()
  await handleExecute(req, res, { ANTHROPIC_API_KEY: 'test' }, { createClient: () => client })
  const events = res.getEvents()
  assert.equal(streamCalled, false, '모델을 부르면 안 된다')
  assert.equal(events.some((e) => e.type === 'status'), false, '모델 호출 전에 막혀야 하므로 status 이벤트가 없어야 한다')
  const error = events.find((e) => e.type === 'error')
  assert.ok(error)
  assert.equal(error.code, 'validation')
  assert.equal(error.retryable, false)
  assert.match(error.message, /in_scope/)
})

test('§7[C] execute: plan.in_scope===true 면 (다른 조건이 맞으면) in_scope 검사로는 막히지 않는다', async () => {
  const inScopePlan = { ...OUT_OF_SCOPE_PLAN, in_scope: true, out_of_scope: [] }
  const client = {
    messages: {
      stream() {
        return {
          on() {},
          finalMessage: () => Promise.resolve({
            stop_reason: 'end_turn',
            usage: { output_tokens: 1, input_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
            content: [],
          }),
        }
      },
    },
  }
  const req = makeFakeReq({ plan: inScopePlan, decisions: {}, record: false })
  const res = makeFakeRes()
  await handleExecute(req, res, { ANTHROPIC_API_KEY: 'test' }, { createClient: () => client })
  const events = res.getEvents()
  assert.equal(events.some((e) => e.type === 'error' && /in_scope/.test(e.message ?? '')), false)
})

// ---------- §4(2026-09-20): axis1 의 unit("배")이 map artifact 까지 그대로 전달되는지 ----------

test('§4 compute_axis(axis1) → build_map(type:axis): map artifact 의 layer.unit 이 axis artifact 의 unit 과 같다("배")', () => {
  const spec = { id: 'axis1', name: '수요 구조', op: 'ratio', a: { fields: ['emp_2024'] }, b: { fields: ['pop_2024'] }, population: 'analysis_target' }
  const plan = {
    axes: [{ id: 'axis1', name: '수요 구조', status: 'existing', role: 'typology', null_rule: 'r' }],
    new_assets: [{ id: 'axis1', kind: 'axis', name: '수요 구조', description: '설명' }],
  }
  const ctx = makeCtx({ plan })
  executeTool('compute_axis', spec, ctx, {}, 'toolu_axis1')
  const axisArtifact = ctx.artifacts.find((a) => a.kind === 'axis')
  assert.equal(axisArtifact.format, 'number')
  assert.equal(axisArtifact.unit, '배')

  executeTool('build_map', { title: '수요 구조 지도', layer: { type: 'axis', axis_id: 'axis1' } }, ctx, {}, 'toolu_map1')
  const mapArtifact = ctx.artifacts.find((a) => a.kind === 'map')
  assert.equal(mapArtifact.layer.unit, '배')
})

test('§4 compute_axis(axis3, existing) → build_map: unit 이 없는 축은 map artifact 에도 layer.unit 자체가 없다', () => {
  const spec = { id: 'axis3', name: '경쟁 압력', op: 'ratio', a: { fields: ['store_cnt'] }, b: { fields: ['pop_2024'] }, population: 'analysis_target' }
  const plan = {
    axes: [{ id: 'axis3', name: '경쟁 압력', status: 'existing', role: 'typology', null_rule: 'r' }],
    new_assets: [{ id: 'axis3', kind: 'axis', name: '경쟁 압력', description: '설명' }],
  }
  const ctx = makeCtx({ plan })
  executeTool('compute_axis', spec, ctx, {}, 'toolu_axis3')
  executeTool('build_map', { title: '경쟁 압력 지도', layer: { type: 'axis', axis_id: 'axis3' } }, ctx, {}, 'toolu_map3')
  const mapArtifact = ctx.artifacts.find((a) => a.kind === 'map')
  assert.equal('unit' in mapArtifact.layer, false)
})

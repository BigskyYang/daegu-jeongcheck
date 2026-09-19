// §7 [D](2026-09-19, 라이브 호출 없음): compute_axis 의 format(percent|number) 기계적 판정
// 규칙을 고정한다. ratio 는 분자·분모 필드 그룹의 data_catalog.json unit 이 같으면 percent,
// 다르면 number, growth_rate 는 항상 percent, difference 는 항상 number. 단위 정보가 없으면
// 판정하지 않는다(추정 금지).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { determineAxisFormat, resolveAxisFormat, resolveAxisUnit } from '../tools/axis_format.js'
import { loadCatalog } from '../tools/get_field_catalog.js'
import { executeTool } from '../tools/definitions.js'

const catalog = loadCatalog()

test('§7[D] growth_rate 는 필드 단위와 무관하게 항상 percent', () => {
  const r = determineAxisFormat({ op: 'growth_rate', a: { fields: ['biz_2024'] }, b: { fields: ['biz_2020'] } }, catalog)
  assert.equal(r.format, 'percent')
})

test('§7[D] difference 는 필드 단위와 무관하게 항상 number', () => {
  const r = determineAxisFormat({ op: 'difference', a: { fields: ['pop_2024'] }, b: { fields: ['pop_2018'] } }, catalog)
  assert.equal(r.format, 'number')
})

test('§7[D] ratio: 분자·분모 단위가 같으면(명/명) percent — Axis 1 과 같은 패턴(emp_2024/pop_2024)', () => {
  const r = determineAxisFormat({ op: 'ratio', a: { fields: ['emp_2024'] }, b: { fields: ['pop_2024'] } }, catalog)
  assert.equal(r.format, 'percent')
  assert.match(r.reason, /명/)
})

test('§7[D] ratio: 분자·분모 단위가 다르면(개/명) number — Axis 3 과 같은 패턴(store_cnt/(pop_2024+emp_2024))', () => {
  const r = determineAxisFormat({ op: 'ratio', a: { fields: ['store_cnt'] }, b: { fields: ['pop_2024', 'emp_2024'] } }, catalog)
  assert.equal(r.format, 'number')
})

test('§7[D] ratio: 분모 그룹 안에서 단위가 갈리면(개+명) 판정하지 않는다', () => {
  const r = determineAxisFormat({ op: 'ratio', a: { fields: ['emp_2024'] }, b: { fields: ['store_cnt', 'pop_2024'] } }, catalog)
  assert.equal(r.format, null)
  assert.match(r.reason, /갈림/)
})

test('§7[D] ratio: data_catalog 에 없는 필드가 섞이면 판정하지 않고 그 필드를 보고한다', () => {
  const r = determineAxisFormat({ op: 'ratio', a: { fields: ['permit_open_3y'] }, b: { fields: ['store_cnt_food'] } }, catalog)
  assert.equal(r.format, null)
  assert.deepEqual(r.missingUnitFields, ['store_cnt_food'])
})

// §7[D-2](2026-09-19, FE 피드백 — "format 이 없으면 범례가 소수로 나온다"): 판정 불가 시
// format 을 비우지 않고 number 로 대체한다. 서버 콘솔에만 사유를 남기고 SSE(detail/state)에는
// 아무것도 안 보인다 — 값 자체(number)는 유효해서 사용자에게 경고로 보일 이유가 없다.
test('§7[D-2] definitions.js compute_axis: format 을 판정 못 하면 number 로 대체하고(비우지 않음), SSE 에는 경고를 안 남긴다', () => {
  const spec = { id: 'aux_ambiguous', name: '애매한 축', op: 'ratio', a: { fields: ['emp_2024'] }, b: { fields: ['store_cnt', 'pop_2024'] }, population: 'analysis_target' }
  const plan = {
    axes: [{ id: 'aux_ambiguous', name: '애매한 축', status: 'new', role: 'descriptive', spec, null_rule: 'r' }],
    new_assets: [{ id: 'aux_ambiguous', kind: 'axis', name: '애매한 축', description: '설명' }],
  }
  const ctx = { artifacts: [], axisValues: new Map(), emit: (e) => {}, plan }
  const outcome = executeTool('compute_axis', spec, ctx, {}, 'toolu_ambiguous')
  const artifact = ctx.artifacts.find((a) => a.kind === 'axis')
  assert.equal(artifact.format, 'number', '판정 불가 시 number 로 대체돼야 한다(비우지 않음)')
  // state 는 n_null 여부로만 정해진다(기존 규칙, format 대체와 무관) — 여기서 확인하려는 건
  // "format 판정 불가"라는 문구가 SSE 로 나가는 detail 에 안 섞이는지다.
  assert.ok(!outcome.detail.includes('format'), 'SSE detail 에 format 판정 불가 문구가 없어야 한다')
  const axisEntry = ctx.axisValues.get('aux_ambiguous')
  assert.equal(axisEntry.format, 'number', 'ctx.axisValues 에도 number 로 저장돼야 build_map 의 layer.format 도 비지 않는다')
})

// ---------- §7[D-2]: 기존 축(axis1~4)은 서버 고정값을 쓰고, 단위 비교 로직을 안 탄다 ----------

test('§7[D-2] resolveAxisFormat: status="existing" 이면 EXISTING_AXIS_FORMATS 고정값을 쓴다(단위 비교 안 함)', () => {
  // a/b 필드를 일부러 단위가 안 맞게 줘도(원래는 number 판정) existing 이면 무시하고 고정값을 쓴다.
  const bogusSpec = { id: 'axis3', name: '경쟁 압력', op: 'ratio', a: { fields: ['store_cnt'] }, b: { fields: ['pop_2024'] }, population: 'analysis_target' }
  assert.equal(resolveAxisFormat({ id: 'axis1', status: 'existing' }, bogusSpec, catalog), 'number') // §4(2026-09-20, FE 합의): number + unit "배"
  assert.equal(resolveAxisFormat({ id: 'axis2', status: 'existing' }, bogusSpec, catalog), 'percent')
  assert.equal(resolveAxisFormat({ id: 'axis3', status: 'existing' }, bogusSpec, catalog), 'number')
  assert.equal(resolveAxisFormat({ id: 'axis4', status: 'existing' }, bogusSpec, catalog), 'number')
})

test('§7[D-2] definitions.js compute_axis: axisPlan.status="existing"(axis1~4)이면 단위 비교 없이 고정 format 을 쓴다', () => {
  // compute_axis 자신은 op:"growth_rate" 를 써도(기계적 규칙대로면 항상 percent) status:
  // "existing" 이면 EXISTING_AXIS_FORMATS.axis1(number, §4 2026-09-20 FE 합의)을 그대로
  // 써야 한다 — 판정 로직 자체를 안 탄다.
  const spec = { id: 'axis1', name: '수요 구조', op: 'growth_rate', a: { fields: ['emp_2024'] }, b: { fields: ['pop_2024'] }, population: 'analysis_target' }
  const plan = {
    axes: [{ id: 'axis1', name: '수요 구조', status: 'existing', role: 'typology', null_rule: 'r' }],
    new_assets: [{ id: 'axis1', kind: 'axis', name: '수요 구조', description: '설명' }],
  }
  const ctx = { artifacts: [], axisValues: new Map(), emit: (e) => {}, plan }
  executeTool('compute_axis', spec, ctx, {}, 'toolu_axis1')
  const artifact = ctx.artifacts.find((a) => a.kind === 'axis')
  assert.equal(artifact.format, 'number', 'op 가 growth_rate 라도 existing 축은 고정값(number)을 써야 한다')
  assert.equal(artifact.unit, '배', 'axis1 은 unit "배" 를 가져야 한다(§4)')
})

// ---------- §4(2026-09-20): unit 은 axis1 에만, 나머지는 아예 없어야 한다 ----------

test('§4 resolveAxisUnit: axis1(existing)만 "배", axis2~4(existing)는 undefined', () => {
  assert.equal(resolveAxisUnit({ id: 'axis1', status: 'existing' }), '배')
  assert.equal(resolveAxisUnit({ id: 'axis2', status: 'existing' }), undefined)
  assert.equal(resolveAxisUnit({ id: 'axis3', status: 'existing' }), undefined)
  assert.equal(resolveAxisUnit({ id: 'axis4', status: 'existing' }), undefined)
})

test('§4 resolveAxisUnit: status="new" 축은(id 가 우연히 axis1 이어도) 항상 undefined다', () => {
  assert.equal(resolveAxisUnit({ id: 'axis1', status: 'new' }), undefined)
  assert.equal(resolveAxisUnit(undefined), undefined)
})

test('§4 definitions.js compute_axis: axis2~4(existing)와 새 축은 artifact 에 unit 필드 자체가 없다(undefined 로 안 채움)', () => {
  const spec = { id: 'axis3', name: '경쟁 압력', op: 'ratio', a: { fields: ['store_cnt'] }, b: { fields: ['pop_2024'] }, population: 'analysis_target' }
  const plan = {
    axes: [{ id: 'axis3', name: '경쟁 압력', status: 'existing', role: 'typology', null_rule: 'r' }],
    new_assets: [{ id: 'axis3', kind: 'axis', name: '경쟁 압력', description: '설명' }],
  }
  const ctx = { artifacts: [], axisValues: new Map(), emit: (e) => {}, plan }
  executeTool('compute_axis', spec, ctx, {}, 'toolu_axis3')
  const artifact = ctx.artifacts.find((a) => a.kind === 'axis')
  assert.equal('unit' in artifact, false)
})

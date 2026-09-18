// §7 [D](2026-09-19, 라이브 호출 없음): compute_axis 의 format(percent|number) 기계적 판정
// 규칙을 고정한다. ratio 는 분자·분모 필드 그룹의 data_catalog.json unit 이 같으면 percent,
// 다르면 number, growth_rate 는 항상 percent, difference 는 항상 number. 단위 정보가 없으면
// 판정하지 않는다(추정 금지).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { determineAxisFormat } from '../tools/axis_format.js'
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

test('§7[D] definitions.js compute_axis: format 을 판정 못 하면 artifact 에서 format 필드가 아예 빠지고(추정 금지) state:warn', () => {
  const plan = {
    axes: [{ id: 'aux_ambiguous', name: '애매한 축', status: 'new', role: 'descriptive', formula_display: 'x', null_rule: 'r' }],
    new_assets: [{ id: 'aux_ambiguous', kind: 'axis', name: '애매한 축', description: '설명' }],
  }
  const ctx = { artifacts: [], axisValues: new Map(), emit: (e) => {}, plan }
  const outcome = executeTool(
    'compute_axis',
    { id: 'aux_ambiguous', name: '애매한 축', op: 'ratio', a: { fields: ['emp_2024'] }, b: { fields: ['store_cnt', 'pop_2024'] }, population: 'analysis_target' },
    ctx, {}, 'toolu_ambiguous',
  )
  const artifact = ctx.artifacts.find((a) => a.kind === 'axis')
  assert.equal('format' in artifact, false, 'format 필드 자체가 없어야 한다(undefined 로 채우는 게 아니라 키가 없어야 함)')
  assert.equal(outcome.state, 'warn')
  assert.match(outcome.detail, /format 판정 불가/)
  const axisEntry = ctx.axisValues.get('aux_ambiguous')
  assert.equal(axisEntry.format, undefined, 'ctx.axisValues 에도 format 이 없어야 build_map 이 값을 지어내지 않는다')
})

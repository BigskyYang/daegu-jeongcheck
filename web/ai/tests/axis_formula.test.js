// §7 [E](2026-09-19, 라이브 호출 없음): formula_display 를 서버가 생성/덮어쓰는지 고정한다.
// - 기존 축(axis1~4)은 고정 한글 문자열(EXISTING_AXIS_FORMULAS).
// - 새 축은 AxisSpec 에서 라벨 기반으로 생성(generateAxisFormula).
// - submit_plan.js 가 모델이 뭘 쓰든 항상 덮어쓰는지(injectFormulaDisplay).
// - plan 조립(submit_plan)과 execute artifact 조립(compute_axis)이 같은 함수를 쓰는지.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EXISTING_AXIS_FORMULAS, generateAxisFormula, resolveFormulaDisplay } from '../tools/axis_formula.js'
import { loadCatalog } from '../tools/get_field_catalog.js'
import { submitPlan } from '../tools/submit_plan.js'
import { executeTool } from '../tools/definitions.js'

const catalog = loadCatalog()

test('§7[E] generateAxisFormula: ratio 는 "분자 ÷ 분모" 형태로 라벨을 쓴다', () => {
  const f = generateAxisFormula({ op: 'ratio', a: { fields: ['emp_2024'] }, b: { fields: ['pop_2024'] } }, catalog)
  assert.equal(f, '2024년 종사자 수 ÷ 2024년 거주인구')
})

test('§7[E] generateAxisFormula: 필드가 여러 개면 괄호로 묶어 더한다', () => {
  const f = generateAxisFormula({ op: 'ratio', a: { fields: ['store_cnt'] }, b: { fields: ['pop_2024', 'emp_2024'] } }, catalog)
  assert.equal(f, '점포 수(유흥·도박·마사지 등 제외) ÷ (2024년 거주인구 + 2024년 종사자 수)')
})

test('§7[E] generateAxisFormula: growth_rate 는 "(a − b) ÷ b (증가율)" 형태', () => {
  const f = generateAxisFormula({ op: 'growth_rate', a: { fields: ['biz_2024'] }, b: { fields: ['biz_2020'] } }, catalog)
  assert.equal(f, '(2024년 사업체 수 − 2020년 사업체 수) ÷ 2020년 사업체 수 (증가율)')
})

test('§7[E] generateAxisFormula: difference 는 "a − b" 형태', () => {
  const f = generateAxisFormula({ op: 'difference', a: { fields: ['permit_open_3y'] }, b: { fields: ['permit_closed_3y'] } }, catalog)
  assert.equal(f, '최근 3년 음식점 개업 수 − 최근 3년 음식점 폐업 수')
})

test('§7[E] generateAxisFormula: 카탈로그에 없는 필드는 라벨 대신 필드명 원문을 그대로 쓴다(계산 자체를 막지 않음)', () => {
  const f = generateAxisFormula({ op: 'ratio', a: { fields: ['store_cnt_food'] }, b: { fields: ['pop_2024'] } }, catalog)
  assert.equal(f, 'store_cnt_food ÷ 2024년 거주인구')
})

test('§7[E] resolveFormulaDisplay: status="existing" 이면 EXISTING_AXIS_FORMULAS 의 고정 문자열을 그대로 쓴다', () => {
  for (const id of ['axis1', 'axis2', 'axis3', 'axis4']) {
    assert.equal(resolveFormulaDisplay({ id, status: 'existing' }, catalog), EXISTING_AXIS_FORMULAS[id])
  }
})

test('§7[E] resolveFormulaDisplay: status="existing" 인데 axis1~4 가 아닌 id 면 던진다', () => {
  assert.throws(() => resolveFormulaDisplay({ id: 'axis5', status: 'existing' }, catalog), /알 수 없는 기존 축/)
})

test('§7[E] resolveFormulaDisplay: status="new" 인데 spec 이 없으면 던진다', () => {
  assert.throws(() => resolveFormulaDisplay({ id: 'aux_x', status: 'new' }, catalog), /spec/)
})

// ---------- 서버가 항상 덮어쓰는지(submit_plan.js) ----------

const BASE_PLAN = {
  schema_version: 'plan.v1',
  query: 'q',
  in_scope: true,
  understanding: { summary: 's', goal: 'g', region: 'r', spatial_unit: 'u', target_rule: 't', time_basis: 'b' },
  assumptions: [],
  data_needs: [
    { id: 'n1', need: '필요', fit: 'suitable', sources: [], reason: '이유', warnings: [], decision_required: false, default_decision: 'accept' },
  ],
  deliverables: [{ id: 'd1', kind: 'report', title: '보고서', purpose: '목적' }],
  new_assets: [{ id: 'aux_x', kind: 'axis', name: '새 축', description: 'd', from: ['metrics.emp_2024'] }],
  out_of_scope: [],
  execution_steps: [],
  caveat_summary: '요약',
}

test('§7[E] submit_plan.js: 모델이 formula_display 에 뭘 쓰든(허튼 값이어도) 서버가 항상 덮어쓴다', () => {
  const plan = {
    ...BASE_PLAN,
    axes: [{ id: 'axis1', name: '축', status: 'existing', role: 'typology', formula_display: '모델이 지어낸 아무 문자열', null_rule: 'r' }],
  }
  const result = submitPlan({ plan })
  assert.equal(result.ok, true)
  assert.equal(result.plan.axes[0].formula_display, EXISTING_AXIS_FORMULAS.axis1)
  assert.notEqual(result.plan.axes[0].formula_display, '모델이 지어낸 아무 문자열')
})

test('§7[E] submit_plan.js: status="new" 축은 모델이 formula_display 를 아예 안 써도(스키마에서 빠졌으므로) spec 에서 생성해 채운다', () => {
  const spec = { id: 'aux_x', name: '새 축', op: 'ratio', a: { fields: ['emp_2024'] }, b: { fields: ['pop_2024'] }, population: 'analysis_target' }
  const plan = {
    ...BASE_PLAN,
    axes: [{ id: 'aux_x', name: '새 축', status: 'new', role: 'descriptive', spec, null_rule: 'r' }],
  }
  const result = submitPlan({ plan })
  assert.equal(result.ok, true)
  assert.equal(result.plan.axes[0].formula_display, generateAxisFormula(spec, catalog))
})

// ---------- plan 조립과 execute artifact 조립이 같은 함수를 쓰는지 ----------

test('§7[E] plan 의 formula_display 와 execute artifact 의 formula_display 가 정확히 같은 문자열이다(같은 함수 사용 확인)', () => {
  const spec = { id: 'aux_x', name: '새 축', op: 'growth_rate', a: { fields: ['biz_2024'] }, b: { fields: ['biz_2020'] }, population: 'analysis_target' }
  const plan = {
    ...BASE_PLAN,
    axes: [{ id: 'aux_x', name: '새 축', status: 'new', role: 'descriptive', spec, null_rule: 'r' }],
  }
  // 1) plan 제출 시 서버가 생성한 값.
  const submitResult = submitPlan({ plan })
  assert.equal(submitResult.ok, true)
  const planFormula = submitResult.plan.axes[0].formula_display

  // 2) execute 에서 compute_axis 가 artifact 를 조립할 때 생성한 값 — 같은 (서버 재계산된) plan 을 ctx.plan 으로 쓴다.
  const ctx = { plan: submitResult.plan, artifacts: [], axisValues: new Map(), emit: (e) => {} }
  executeTool('compute_axis', spec, ctx, {}, 'toolu_x')
  const artifactFormula = ctx.artifacts.find((a) => a.kind === 'axis').formula_display

  assert.equal(planFormula, artifactFormula)
  assert.equal(planFormula, generateAxisFormula(spec, catalog))
})

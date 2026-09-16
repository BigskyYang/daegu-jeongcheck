import { test } from 'node:test'
import assert from 'node:assert/strict'
import { submitPlan } from '../tools/submit_plan.js'
import { submitReport } from '../tools/submit_report.js'

const MINIMAL_VALID_PLAN = {
  schema_version: 'plan.v1',
  query: 'q',
  in_scope: true,
  understanding: { summary: 's', goal: 'g', region: 'r', spatial_unit: 'u', target_rule: 't', time_basis: 'b' },
  assumptions: [],
  data_needs: [
    {
      id: 'n1',
      need: '필요',
      fit: 'suitable',
      sources: [],
      reason: '이유',
      warnings: [],
      decision_required: false,
      default_decision: 'accept',
    },
  ],
  axes: [{ id: 'axis1', name: '축', status: 'existing', role: 'typology', formula_display: 'a/b', null_rule: 'r' }],
  deliverables: [{ id: 'd1', kind: 'report', title: '보고서', purpose: '목적' }],
  new_assets: [],
  out_of_scope: [],
  execution_steps: [],
  caveat_summary: '요약',
}

test('submit_plan: 최소 유효 계획은 통과한다', () => {
  assert.deepEqual(submitPlan({ plan: MINIMAL_VALID_PLAN }), { ok: true })
})

test('submit_plan: fit 이 suitable 이 아니면 data_request 없이는 거부한다 (§5.1)', () => {
  const bad = {
    ...MINIMAL_VALID_PLAN,
    data_needs: [{ ...MINIMAL_VALID_PLAN.data_needs[0], fit: 'partial' }],
  }
  const { ok, errors } = submitPlan({ plan: bad })
  assert.equal(ok, false)
  assert.ok(errors.some((e) => e.includes('data_request')))
})

test('submit_plan: status="new" 인 axis 는 spec 이 없으면 거부한다', () => {
  const bad = {
    ...MINIMAL_VALID_PLAN,
    axes: [{ id: 'new_x', name: '새 축', status: 'new', role: 'descriptive', formula_display: 'a/b', null_rule: 'r' }],
  }
  const { ok, errors } = submitPlan({ plan: bad })
  assert.equal(ok, false)
  assert.ok(errors.some((e) => e.includes('spec')))
})

test('submit_plan: in_scope=false 인데 out_of_scope 가 비어 있으면 거부한다', () => {
  const bad = { ...MINIMAL_VALID_PLAN, in_scope: false, out_of_scope: [] }
  const { ok, errors } = submitPlan({ plan: bad })
  assert.equal(ok, false)
  assert.ok(errors.some((e) => e.includes('out_of_scope')))
})

test('submit_report: 정상 facts/markdown 은 경고 없이 통과한다', () => {
  const { ok, warnings } = submitReport({
    title: '보고서',
    markdown: '분석 대상은 833격자다.',
    facts: [{ id: 'f1', label: '분석 대상', value: 833, unit: '격자', source_call_id: 'c1' }],
  })
  assert.equal(ok, true)
  assert.deepEqual(warnings, [])
})

test('submit_report: facts 에 없는 숫자가 markdown 에 있으면 warnings 를 남긴다 (§6, 간단한 정규식 대조)', () => {
  const { ok, warnings } = submitReport({
    title: '보고서',
    markdown: '분석 대상은 833격자이며 999는 근거 없는 숫자다.',
    facts: [{ id: 'f1', label: '분석 대상', value: 833, source_call_id: 'c1' }],
  })
  assert.equal(ok, true)
  assert.ok(warnings[0].includes('999'))
})

test('submit_report: facts 필드가 없으면 구조 오류로 거부한다', () => {
  const { ok, errors } = submitReport({ title: '보고서', markdown: 'x', facts: [{ id: 'f1' }] })
  assert.equal(ok, false)
  assert.ok(errors.length > 0)
})

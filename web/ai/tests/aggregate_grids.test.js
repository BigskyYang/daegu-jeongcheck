import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aggregateGrids } from '../tools/aggregate_grids.js'

test('population 기본값은 analysis_target(833) 이다', () => {
  const { n_rows_used } = aggregateGrids({ group_by: [], measures: [{ op: 'count', as: 'n' }] })
  assert.equal(n_rows_used, 833)
})

test('§8.2 고정 수치 — population 별 격자 수', () => {
  const count = (population) =>
    aggregateGrids({ population, group_by: [], measures: [{ op: 'count', as: 'n' }] }).n_rows_used
  assert.equal(count('all'), 8692)
  assert.equal(count('in_daegu'), 5974)
  assert.equal(count('analysis_target'), 833)
})

test('§8.2 고정 수치 — 유형 확정 828', () => {
  const byType = aggregateGrids({
    population: 'analysis_target',
    group_by: ['type_id'],
    measures: [{ op: 'count', as: 'n' }],
  })
  const classified = byType.rows.filter((r) => r.type_id != null).reduce((s, r) => s + r.n, 0)
  assert.equal(classified, 828)
})

test('§8.2 고정 수치 — axis2 값 없음 84 (null_count, "값 없음"과 0 을 섞지 않음)', () => {
  const { rows } = aggregateGrids({
    population: 'analysis_target',
    group_by: [],
    measures: [{ op: 'null_count', field: 'axis2_value', as: 'n_null' }],
  })
  assert.equal(rows[0].n_null, 84)
})

test('§8.2 고정 수치 — 정책 C +5%p 56 / +3%p 651 / 0%p 126', () => {
  const byRate = aggregateGrids({
    population: 'analysis_target',
    group_by: ['rate_c'],
    measures: [{ op: 'count', as: 'n' }],
  })
  const rate = Object.fromEntries(byRate.rows.map((r) => [r.rate_c, r.n]))
  assert.equal(rate[0.05], 56)
  assert.equal(rate[0.03], 651)
  assert.equal(rate[0], 126)
})

test('§8.2 고정 수치 — 예산 90억 (budget_c_krw 합계, 미집행 419,247원 이내)', () => {
  const { rows } = aggregateGrids({
    population: 'analysis_target',
    group_by: [],
    measures: [{ op: 'sum', field: 'budget_c_krw', as: 'total' }],
  })
  assert.ok(Math.abs(rows[0].total - 9_000_000_000) < 1_000_000)
})

// ── 함정 1: rate_c 는 대구 안 비대상 격자(5,141개)에도 실제 값(0.0)이 들어 있다 ──────
// (§8.3 표는 null 의미를 "비대상"이라고만 적었지만, 실측하면 in_daegu=false 만 null 이고
//  in_daegu=true & analysis_target=false 는 null 이 아니라 0.0 이다 — web/ai/knowledge/data_catalog.json
//  rate_c 항목 참고.)
test('함정 1 — population 을 안 걸면 rate_c==0 이 126 이 아니라 5,267 이 된다', () => {
  const withTargetFilter = aggregateGrids({
    population: 'analysis_target',
    filter: { rate_c: [0] },
    group_by: [],
    measures: [{ op: 'count', as: 'n' }],
  })
  assert.equal(withTargetFilter.rows[0].n, 126, 'analysis_target 으로 걸러야 §8.2 의 126과 맞는다')

  const withInDaegu = aggregateGrids({
    population: 'in_daegu',
    filter: { rate_c: [0] },
    group_by: [],
    measures: [{ op: 'count', as: 'n' }],
  })
  assert.equal(withInDaegu.rows[0].n, 5267, 'in_daegu 전체로 보면 비대상 5,141개가 rate_c=0 에 섞여 126이 아니게 된다')
})

// ── 함정 2: tier 는 반대로 대구 안 비대상 격자에서 null 이다 (rate_c 와 다른 규칙) ───
test('함정 2 — tier 는 in_daegu 안에서도 비대상 격자면 null', () => {
  const byTier = aggregateGrids({
    population: 'in_daegu',
    group_by: ['tier'],
    measures: [{ op: 'count', as: 'n' }],
  })
  const tierMap = new Map(byTier.rows.map((r) => [r.tier, r.n]))
  assert.equal(tierMap.get(null), 5146, '비대상(in_daegu) 5,141 + 유형미확정 target 5 = 5,146')
  assert.equal((tierMap.get(0) ?? 0) + (tierMap.get(1) ?? 0) + (tierMap.get(2) ?? 0), 828)
})

// ── 함정 3: axis*_class 의 null 은 "값 없음"이 아니라 "8유형 분류 실패" ────────────
test('함정 3 — axis4_class 는 axis4_value 가 다 있어도 분류 실패면 null', () => {
  const { rows } = aggregateGrids({
    population: 'analysis_target',
    group_by: [],
    measures: [
      { op: 'null_count', field: 'axis4_value', as: 'value_null' },
      { op: 'null_count', field: 'axis4_class', as: 'class_null' },
    ],
  })
  assert.equal(rows[0].value_null, 0, 'axis4_value 는 analysis_target 833개 전부 값이 있다')
  assert.equal(rows[0].class_null, 5, '그런데도 axis4_class 는 유형 미확정 5격자에서 null 이다')
})

test('함정 3 — axis3 도 값-결측(4)과 class-결측(5)이 다르다', () => {
  const { rows } = aggregateGrids({
    population: 'analysis_target',
    group_by: [],
    measures: [
      { op: 'null_count', field: 'axis3_value', as: 'value_null' },
      { op: 'null_count', field: 'axis3_class', as: 'class_null' },
    ],
  })
  assert.equal(rows[0].value_null, 4)
  assert.equal(rows[0].class_null, 5)
})

test('sum/mean/median 은 null 을 제외하고 계산하며 제외 건수를 n_null_by_field 로 돌려준다', () => {
  const { n_null_by_field } = aggregateGrids({
    population: 'analysis_target',
    group_by: [],
    measures: [{ op: 'mean', field: 'axis2_value', as: 'mean_axis2' }],
  })
  assert.equal(n_null_by_field.axis2_value, 84)
})

test('mean 은 null 을 제외하고 계산한다 (유형 8, axis2_value 는 144개 전부 관측)', () => {
  const { rows } = aggregateGrids({
    population: 'analysis_target',
    filter: { type_id: [8] },
    group_by: [],
    measures: [
      { op: 'mean', field: 'axis2_value', as: 'mean_axis2' },
      { op: 'count', as: 'n' },
    ],
  })
  assert.equal(rows[0].n, 144)
  assert.ok(Math.abs(rows[0].mean_axis2 - -0.05647364120536721) < 1e-9)
})

test('필터에 걸리는 격자가 없으면 그룹 자체가 없다 (0 으로 대체하지 않음)', () => {
  const { rows, n_rows_used } = aggregateGrids({
    population: 'analysis_target',
    filter: { type_id: [999] }, // 존재하지 않는 유형
    group_by: [],
    measures: [{ op: 'sum', field: 'axis2_value', as: 'sum_axis2' }],
  })
  assert.equal(n_rows_used, 0)
  assert.equal(rows.length, 0)
})

test('허용되지 않은 filter/group_by 필드는 거부한다', () => {
  assert.throws(() => aggregateGrids({ filter: { pop_2024: [1] }, group_by: [], measures: [{ op: 'count', as: 'n' }] }))
  assert.throws(() => aggregateGrids({ group_by: ['grid_cd'], measures: [{ op: 'count', as: 'n' }] }))
})

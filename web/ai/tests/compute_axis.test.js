import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeAxis } from '../tools/compute_axis.js'
import { loadData } from '../data/load.js'

// compute_axis 로 axis1(수요구조)·axis3(경쟁압력)을 다시 계산해 typology.parquet 에서 온
// axis1_value/axis3_value 의 n/n_null, 중앙값과 일치하는지 대조한다 — 이 도구가 §7 규칙대로
// 계산하고 있다는 것을 typology 파이프라인(다른 코드)의 결과와 교차검증하는 셈이다.
//
// ⚠️ meta.axis_definitions.thresholds.values.* (axis1/axis3/axis4 임계값) 는 각 축이 "자기
// 혼자 유효한 analysis_target 격자"의 중앙값이 아니다. TYPOLOGY.md §6.1 이 명시하는 모집단은
// "analysis_target 중 axis1·axis3·axis4 세 축이 모두 유효한 828격자"(교집합) 다.
// 실측 개별 유효 격자 수: axis1_value 828 · axis3_value 829 · axis4_value 833 — 828과 다르다.
// compute_axis 는 spec 에 준 a/b 필드만 보고 계산하고 다른 축의 유효성은 참조하지 않는다(그게
// 맞다 — 새 축을 만들 때 8유형 임계값의 모집단 정의에 종속될 이유가 없다). 그래서 compute_axis
// 자신의 p50 을 이 임계값과 직접 비교해도 되는 축은 "그 축의 개별 유효 모집단이 우연히
// 828-교집합과 같은 축(axis1)"뿐이고, 아닌 축(axis3·axis4)에서는 직접 비교가 어긋난다.
// 세션 2026-09-16 에 axis3 테스트가 바로 이 가정으로 실패했었다 — 도구 버그가 아니라 테스트의
// 모집단 가정이 틀렸던 것. 다음에 axis4 등을 검증할 때도 이 828-교집합을 따로 구해서 비교할 것.

function medianOfTripleValidPopulation(field) {
  const { joined } = loadData()
  const rows = [...joined.values()].filter(
    (r) => r.analysis_target && r.axis1_value != null && r.axis3_value != null && r.axis4_value != null,
  )
  assert.equal(rows.length, 828, '세 축 모두 유효한 격자는 828개여야 함(TYPOLOGY.md §6.1)')
  const values = rows.map((r) => r[field]).sort((a, b) => a - b)
  const mid = Math.floor(values.length / 2)
  return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2
}

test('compute_axis: axis1 = emp_2024/pop_2024 를 analysis_target 에서 재현하면 n=828, n_null=5', () => {
  const { result } = computeAxis({
    id: 'check_axis1',
    op: 'ratio',
    a: { fields: ['emp_2024'] },
    b: { fields: ['pop_2024'] },
    population: 'analysis_target',
  })
  assert.equal(result.n, 828)
  assert.equal(result.n_null, 5)

  const { meta } = loadData()
  // ⚠️ 우연의 일치: axis1 이 결측인 5격자가 곧 "세 축 중 하나라도 결측인" 5격자 전체와 정확히
  // 같은 집합이라서(자기 유효 828 == 교집합 828) compute_axis 자신의 p50 을 meta 임계값과
  // 직접 비교해도 맞는다. 이 성공을 보고 "compute_axis 의 population 이 항상 임계값 모집단과
  // 같다"고 일반화하면 안 된다 — 바로 다음 axis3 테스트에서 그 일반화가 깨진다.
  assert.ok(Math.abs(result.quantiles.p50 - meta.axis_definitions.thresholds.values.axis1) < 1e-9)
  assert.ok(Math.abs(medianOfTripleValidPopulation('axis1_value') - meta.axis_definitions.thresholds.values.axis1) < 1e-9)
})

test('compute_axis: axis3 는 자기 유효모집단(829)이 임계값의 828-교집합과 달라 직접 비교하면 어긋난다', () => {
  const withPopEmp = computeAxis({
    id: 'check_axis3',
    op: 'ratio',
    a: { fields: ['store_cnt'] },
    b: { fields: ['pop_2024', 'emp_2024'] },
    population: 'analysis_target',
  }).result
  assert.equal(withPopEmp.n, 829)
  assert.equal(withPopEmp.n_null, 4)

  const { meta } = loadData()
  // 829(axis3 자체 유효) 와 828(세 축 교집합) 의 차이 1격자(마마06b61a)는 axis3_value 는
  // 있지만 axis1_value 가 없어 교집합에서만 빠진다. 그래서 compute_axis 자신의 p50(829 기준)을
  // meta 임계값(828 기준)과 직접 비교하면 어긋난다 — 이건 compute_axis 의 버그가 아니라
  // 두 수치가 원래 다른 모집단이라서다. (교집합으로 다시 구하면 아래에서 정확히 일치한다.)
  assert.notEqual(withPopEmp.n, 828, 'axis3 자체 유효 격자(829)는 세 축 교집합(828)과 다르다')
  assert.ok(
    Math.abs(withPopEmp.quantiles.p50 - meta.axis_definitions.thresholds.values.axis3) > 1e-6,
    'compute_axis(829 기준)의 p50 을 meta 임계값(828 기준)과 직접 비교하면 어긋나야 정상',
  )
  assert.ok(Math.abs(medianOfTripleValidPopulation('axis3_value') - meta.axis_definitions.thresholds.values.axis3) < 1e-9)

  // TYPOLOGY.md §2.2 — 분모를 pop 하나로 두면(최초 정의, 폐기됨) n_null 이 달라진다(되돌리면 안 되는 이유의 증거).
  const withPopOnly = computeAxis({
    id: 'check_axis3_wrong',
    op: 'ratio',
    a: { fields: ['store_cnt'] },
    b: { fields: ['pop_2024'] },
    population: 'analysis_target',
  }).result
  assert.notEqual(withPopOnly.n_null, withPopEmp.n_null)
})

test('입력 결측·분모 0 사유가 정확히 "입력 결측"/"분모 0" 이며 합이 n_null 과 같다 (0 으로 채우지 않음)', () => {
  const { result, artifact } = computeAxis({
    id: 'check_reason',
    op: 'ratio',
    a: { fields: ['store_cnt'] },
    b: { fields: ['pop_2024', 'emp_2024'] },
    population: 'analysis_target',
  })
  const nullValuesCount = Object.values(artifact.values).filter((v) => v == null).length
  assert.equal(nullValuesCount, result.n_null)
  const reasonSum = Object.values(result.null_reasons).reduce((a, b) => a + b, 0)
  assert.equal(reasonSum, result.n_null)
  assert.ok(Object.keys(result.null_reasons).every((k) => k === '입력 결측' || k === '분모 0'))
})

test('growth_rate/difference 도 지원하고, difference 는 분모 0 규칙이 적용되지 않는다', () => {
  const diff = computeAxis({
    id: 'check_diff',
    op: 'difference',
    a: { fields: ['permit_open_3y'] },
    b: { fields: ['permit_closed_3y'] },
    population: 'analysis_target',
  }).result
  assert.equal(diff.n_null, 0, 'difference 는 두 필드가 결측이 아니면 항상 계산된다(분모 0 규칙 없음)')

  const growth = computeAxis({
    id: 'check_growth',
    op: 'growth_rate',
    a: { fields: ['pop_2024'] },
    b: { fields: ['pop_2018'] },
    population: 'analysis_target',
  }).result
  assert.ok(growth.n + growth.n_null === 833)
})

test('가중합 등 허용되지 않은 연산은 거부한다 (ratio/difference/growth_rate 한 연산만)', () => {
  assert.throws(() =>
    computeAxis({
      id: 'bad',
      op: 'weighted_sum',
      a: { fields: ['store_cnt'] },
      b: { fields: ['pop_2024'] },
      population: 'analysis_target',
    }),
  )
})

test('population 은 analysis_target|in_daegu 만 허용한다 (all 은 AxisSpec 에 없음)', () => {
  assert.throws(() =>
    computeAxis({ id: 'bad', op: 'ratio', a: { fields: ['store_cnt'] }, b: { fields: ['pop_2024'] }, population: 'all' }),
  )
})

// §5(2026-09-20, FE 요청, 라이브 호출 없음): build_chart 의 히스토그램이 하위 1%(p1)~상위
// 1%(p99) 구간만 등간격으로 나누고, 그 밖의 값은 "하위 1% (N격자)"/"상위 1% (N격자)" 두 칸으로
// 묶는지 고정한다. 해당 값이 없으면 그 칸 자체가 생기면 안 된다. null 은 그대로 제외된다(변경
// 없음). N(below_p1_count/above_p99_count)은 result 에 그대로 나가야 한다(§7[F] 의 facts 대조
// 풀이 이 값을 자동으로 알 수 있게).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildChart } from '../tools/build_chart.js'
import { computeAxis } from '../tools/compute_axis.js'

function valuesFromArray(arr) {
  const values = {}
  arr.forEach((v, i) => { values[`g${i}`] = v })
  return values
}

function callHistogram(arr, bins = 5) {
  const axisValues = new Map([['x', { values: valuesFromArray(arr) }]])
  return buildChart({ title: 't', type: 'histogram', query: { axis_id: 'x', histogram_bins: bins } }, { axisValues })
}

test('§5 이상치가 전혀 없으면(모든 값이 같음) 양 끝 칸이 안 생긴다', () => {
  const arr = new Array(100).fill(5) // p1 === p99 === 5, 5 미만·5 초과 값이 없다
  const { artifact, result } = callHistogram(arr, 4)
  assert.equal(result.below_p1_count, 0)
  assert.equal(result.above_p99_count, 0)
  assert.ok(!artifact.chart.data.some((b) => b.label.startsWith('하위 1%')))
  assert.ok(!artifact.chart.data.some((b) => b.label.startsWith('상위 1%')))
  assert.equal(artifact.chart.data.length, 4, '이상치 칸 없이 가운데 칸만 있어야 한다')
})

test('§5 극단값이 있으면 하위 1%/상위 1% 칸이 생기고, 라벨·개수가 맞는다', () => {
  // 촘촘한 값 998개(10.00~19.97) + 양 끝 극단값 2개 — 정의상 극단값이 p1/p99 밖으로 나간다.
  const dense = Array.from({ length: 998 }, (_, i) => 10 + i * 0.01)
  const arr = [-9999, ...dense, 9999]
  const { artifact, result } = callHistogram(arr, 5)

  assert.ok(result.below_p1_count >= 1, '하위 극단값이 최소 1개는 밖으로 나가야 한다')
  assert.ok(result.above_p99_count >= 1, '상위 극단값이 최소 1개는 밖으로 나가야 한다')

  const lowerBin = artifact.chart.data.find((b) => b.label.startsWith('하위 1%'))
  const upperBin = artifact.chart.data.find((b) => b.label.startsWith('상위 1%'))
  assert.ok(lowerBin, '하위 1% 칸이 있어야 한다')
  assert.ok(upperBin, '상위 1% 칸이 있어야 한다')
  assert.equal(lowerBin.label, `하위 1% (${result.below_p1_count}격자)`)
  assert.equal(upperBin.label, `상위 1% (${result.above_p99_count}격자)`)
  assert.equal(lowerBin.count, result.below_p1_count)
  assert.equal(upperBin.count, result.above_p99_count)
  // 이상치 칸에는 bin_start/bin_end 가 없다 — 모든 칸에 공통인 건 label 뿐(가운데 칸에만
  // bin_start/bin_end 가 있다, 아래에서 확인).
  assert.equal('bin_start' in lowerBin, false)
  assert.equal('bin_start' in upperBin, false)

  const middleBins = artifact.chart.data.filter((b) => !b.label.startsWith('하위 1%') && !b.label.startsWith('상위 1%'))
  assert.equal(middleBins.length, 5)
  for (const b of middleBins) {
    assert.ok('bin_start' in b && 'bin_end' in b)
    assert.ok(typeof b.label === 'string' && b.label.includes('~'))
  }

  // 총 개수 보존 — 이상치 두 칸 + 가운데 칸 전부의 count 합 = 전체 격자 수(null 없음).
  const total = artifact.chart.data.reduce((s, b) => s + b.count, 0)
  assert.equal(total, arr.length)
})

test('§5 null 값은 지금처럼 제외된다(히스토그램·p1/p99 계산 모두에서)', () => {
  const arr = [null, null, ...Array.from({ length: 50 }, (_, i) => i)]
  const { artifact } = callHistogram(arr, 5)
  const totalCounted = artifact.chart.data.reduce((s, b) => s + b.count, 0)
  assert.equal(totalCounted, 50, 'null 2개는 어느 칸에도 안 들어가야 한다')
})

test('§5 result 에 n_points(칸 개수)·below_p1_count·above_p99_count 가 있다(facts 대조 풀이 참조)', () => {
  const arr = Array.from({ length: 200 }, (_, i) => i)
  const { result, artifact } = callHistogram(arr, 10)
  assert.equal(result.n_points, artifact.chart.data.length)
  assert.equal(typeof result.below_p1_count, 'number')
  assert.equal(typeof result.above_p99_count, 'number')
})

// §5 지시: "수요 구조와 사업체 증가율로 전후 비교를 보여줘" — 실제 축 데이터로 극단값 문제가
// 실제로 해소되는지 확인한다(§7[D-2]에서 확인한 axis1 최댓값 233.2 같은 극단값 축).
test('§5 실제 축(axis1 수요 구조 패턴)으로 히스토그램을 만들면 극단값이 이상치 칸으로 빠지고 가운데 칸이 안 눌린다', () => {
  const { artifact: axisArtifact } = computeAxis({
    id: 'axis1_like', op: 'ratio', a: { fields: ['emp_2024'] }, b: { fields: ['pop_2024'] }, population: 'analysis_target',
  })
  const axisValues = new Map([['axis1_like', { values: axisArtifact.values }]])
  const { artifact, result } = buildChart(
    { title: '수요 구조 분포', type: 'histogram', query: { axis_id: 'axis1_like', histogram_bins: 10 } },
    { axisValues },
  )
  assert.ok(result.above_p99_count > 0, 'axis1 패턴은 상위 극단값이 있어야 한다(§7[D-2] 실측: max 233.2)')
  const middleBins = artifact.chart.data.filter((b) => 'bin_start' in b)
  // p1~p99 로 좁혔으니 가운데 칸들의 count 합이 0 은 아니어야 한다(전부 한 칸에 몰리지 않고
  // 여러 칸에 분산돼야 극단값 문제가 실제로 해소된 것이다).
  const nonEmptyMiddleBins = middleBins.filter((b) => b.count > 0).length
  assert.ok(nonEmptyMiddleBins >= 2, `가운데 칸이 최소 2개는 값을 가져야 한다(실제: ${nonEmptyMiddleBins}개) — 안 그러면 여전히 한 칸에 몰리는 문제`)
})

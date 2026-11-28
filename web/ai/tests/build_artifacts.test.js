import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeAxis } from '../tools/compute_axis.js'
import { buildChart } from '../tools/build_chart.js'
import { buildMap } from '../tools/build_map.js'
import { buildTable } from '../tools/build_table.js'

test('build_chart: AggregateQuery 로 집계 차트를 만든다', () => {
  const { artifact, result } = buildChart({
    title: '유형별 격자수',
    type: 'bar',
    query: { population: 'analysis_target', group_by: ['type_id'], measures: [{ op: 'count', as: 'grids' }] },
    x: { field: 'type_id', label: '유형' },
    y: { field: 'grids', label: '격자 수' },
  })
  assert.equal(result.n_points, artifact.chart.data.length)
  const total = artifact.chart.data.reduce((s, r) => s + r.grids, 0)
  assert.equal(total, 833)
})

test('build_chart: run 메모리에 없는 축으로 히스토그램을 요청하면 에러', () => {
  assert.throws(() =>
    buildChart({ title: 't', type: 'histogram', query: { axis_id: 'no_such_axis' } }, { axisValues: new Map() }),
  )
})

test('build_chart/build_map: compute_axis 결과를 run 메모리로 넘기면 히스토그램·지도를 만들 수 있다', () => {
  const { artifact: axisArtifact } = computeAxis({
    id: 'new_worker_share',
    op: 'ratio',
    a: { fields: ['emp_2024'] },
    b: { fields: ['pop_2024', 'emp_2024'] },
    population: 'analysis_target',
  })
  const axisValues = new Map([['new_worker_share', { values: axisArtifact.values, format: 'percent' }]])

  const chart = buildChart(
    { title: '분포', type: 'histogram', query: { axis_id: 'new_worker_share', histogram_bins: 5 } },
    { axisValues },
  )
  // §5(2026-09-20): 가운데 5칸(p1~p99) + 하위 1%/상위 1% 두 칸(정의상 ~1%씩은 그 밖으로 나간다) = 7.
  // 히스토그램 자체의 하위 1%/상위 1% 묶기 규칙은 build_chart_histogram.test.js 에서 별도로 고정한다.
  assert.equal(chart.artifact.chart.data.length, 7)

  const map = buildMap({ title: '지도', layer: { type: 'axis', axis_id: 'new_worker_share' } }, { axisValues })
  assert.equal(map.artifact.layer.bins.length, 3)
  assert.equal(map.artifact.layer.format, 'percent')
  assert.equal(Object.keys(map.artifact.layer.values).length, 833)
})

test('build_map: builtin 레이어는 web/src/layers.js 에 실제 등록된 id 만 허용한다', () => {
  assert.doesNotThrow(() => buildMap({ title: 't', layer: { type: 'builtin', id: 'rate' } }))
  assert.doesNotThrow(() => buildMap({ title: 't', layer: { type: 'builtin', id: 'overview' } }))
  assert.throws(() => buildMap({ title: 't', layer: { type: 'builtin', id: 'no_such_layer' } }))
})

test('build_table: group_by/measures 가 있으면 그룹 집계표를 만든다 (격자별 표는 ListGridsQuery 경로 — list_grids_and_build_table.test.js 참고)', () => {
  const { artifact } = buildTable({
    title: '유형별 캐시백',
    download_name: 'x.csv',
    query: {
      population: 'analysis_target',
      group_by: ['type_id', 'rate_c'],
      measures: [{ op: 'count', as: 'grids' }],
    },
  })
  assert.ok(artifact.rows.length > 0)
  assert.deepEqual(
    artifact.columns.map((c) => c.key),
    ['type_id', 'rate_c', 'grids'],
  )
  const total = artifact.rows.reduce((s, r) => s + r.grids, 0)
  assert.equal(total, 833)
})

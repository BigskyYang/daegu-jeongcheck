// docs/AI_HANDOFF.md §7 build_chart. execute 전용.
// query 는 AggregateQuery(집계 차트) 또는 {axis_id, histogram_bins}(축 값 히스토그램) 둘 중 하나다.
// 히스토그램 모드는 같은 run 안에서 먼저 compute_axis 로 계산된 값이 필요하다 — 그 값은 파일에 없고
// run 메모리(ctx.axisValues: Map<axis_id, {values}>)에만 있다(§7 compute_axis 주석 참고).

import { aggregateGrids } from './aggregate_grids.js'

function histogram(values, bins) {
  const nonNull = Object.values(values).filter((v) => v != null)
  if (!nonNull.length) return []
  const min = Math.min(...nonNull)
  const max = Math.max(...nonNull)
  const width = (max - min) / bins || 1
  const counts = new Array(bins).fill(0)
  for (const v of nonNull) {
    const idx = width === 0 ? 0 : Math.min(bins - 1, Math.floor((v - min) / width))
    counts[idx] += 1
  }
  return counts.map((count, i) => ({
    bin_start: min + i * width,
    bin_end: min + (i + 1) * width,
    count,
  }))
}

export function buildChart(input, ctx = {}) {
  const { title, type, query, x, y, series } = input ?? {}
  if (!query) throw new Error('query 가 필요함')

  if (Array.isArray(query.group_by)) {
    const agg = aggregateGrids(query)
    return {
      result: { n_points: agg.rows.length },
      artifact: {
        title,
        chart: { type, x, y, series, data: agg.rows },
        notes: [],
        source: { tool: 'aggregate_grids', input: query },
      },
    }
  }

  if (query.axis_id) {
    const axisEntry = ctx.axisValues?.get(query.axis_id)
    if (!axisEntry) {
      throw new Error(`compute_axis 로 먼저 계산되지 않은 축입니다: ${query.axis_id} (run 메모리에 없음)`)
    }
    const data = histogram(axisEntry.values, query.histogram_bins ?? 10)
    return {
      result: { n_points: data.length },
      artifact: {
        title,
        chart: { type: 'histogram', x, y, data },
        notes: [],
        source: { tool: 'compute_axis', input: query },
      },
    }
  }

  throw new Error('query 형식을 알 수 없음 (AggregateQuery 또는 {axis_id, histogram_bins})')
}

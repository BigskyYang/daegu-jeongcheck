// docs/AI_HANDOFF.md §7 build_chart. execute 전용.
// query 는 AggregateQuery(집계 차트) 또는 {axis_id, histogram_bins}(축 값 히스토그램) 둘 중 하나다.
// 히스토그램 모드는 같은 run 안에서 먼저 compute_axis 로 계산된 값이 필요하다 — 그 값은 파일에 없고
// run 메모리(ctx.axisValues: Map<axis_id, {values}>)에만 있다(§7 compute_axis 주석 참고).

import { aggregateGrids } from './aggregate_grids.js'

function quantile(sorted, q) {
  if (!sorted.length) return null
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

// 소수 자리를 과하게 안 늘리면서 사람이 읽을 구간 라벨을 만든다("12.3~34.5").
function formatBinLabel(start, end) {
  const round = (v) => (Number.isInteger(v) ? v : Math.round(v * 100) / 100)
  return `${round(start)}~${round(end)}`
}

// §5(2026-09-20, FE 요청): 분모가 작은 비율·증가율 축(axis1·aux_biz_growth 등, §7[D-2]·[4] 참고)은
// 극단값 하나 때문에 등간격 구간이 다 한쪽으로 눌린다 — min~max 로 나누면 대부분의 격자가 첫
// 칸에 몰리고 나머지 칸은 거의 빈다. 하위 1%(p1)~상위 1%(p99) 구간만 등간격으로 나누고, 그 밖의
// 값은 두 "이상치" 칸으로 묶는다. 해당 값이 하나도 없으면 그 칸 자체를 안 만든다(값 없이
// "0격자"라고 억지로 보여주지 않는다, CLAUDE.md 절대 원칙 3과 같은 정신). null 은 지금처럼
// 그대로 제외한다(카운트는 compute_axis 의 axis artifact stats.n_null 이 이미 따로 낸다).
//
// 모든 칸(가운데·양 끝)에 공통으로 label(문자열)을 준다 — 가운데 칸은 숫자 구간
// ("12.3~34.5"), 양 끝은 한글 문구("하위 1% (3격자)")라 형태가 다르므로, x.field 는 histogram
// 에서 항상 "label"을 쓴다(가운데 칸에만 있는 bin_start/bin_end 로 축을 잡으면 양 끝 칸이
// 빈값이 된다) — 아래 build_chart 의 tool description 에 이 규칙을 적어 모델에 알린다.
function histogram(values, bins) {
  const nonNull = Object.values(values).filter((v) => v != null)
  if (!nonNull.length) return { data: [], below_count: 0, above_count: 0 }
  const sorted = [...nonNull].sort((a, b) => a - b)
  const p1 = quantile(sorted, 0.01)
  const p99 = quantile(sorted, 0.99)

  const below = sorted.filter((v) => v < p1)
  const above = sorted.filter((v) => v > p99)
  const middle = sorted.filter((v) => v >= p1 && v <= p99)

  const width = (p99 - p1) / bins || 1
  const counts = new Array(bins).fill(0)
  for (const v of middle) {
    const idx = width === 0 ? 0 : Math.min(bins - 1, Math.floor((v - p1) / width))
    counts[idx] += 1
  }
  const middleBins = counts.map((count, i) => {
    const bin_start = p1 + i * width
    const bin_end = p1 + (i + 1) * width
    return { label: formatBinLabel(bin_start, bin_end), bin_start, bin_end, count }
  })

  const data = [
    ...(below.length ? [{ label: `하위 1% (${below.length}격자)`, count: below.length }] : []),
    ...middleBins,
    ...(above.length ? [{ label: `상위 1% (${above.length}격자)`, count: above.length }] : []),
  ]

  return { data, below_count: below.length, above_count: above.length }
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
    const { data, below_count, above_count } = histogram(axisEntry.values, query.histogram_bins ?? 10)
    return {
      // §5: below_count/above_count(하위 1%·상위 1% 로 묶은 격자 수, 0 이면 그 칸 자체가
      // 없다는 뜻)를 result 에 그대로 낸다 — 모델이 보고서에 이 수를 쓰면 §7[F]의 facts 대조
      // 풀(이 실행의 모든 도구 결과)이 자동으로 이 값을 알고 있게 된다.
      result: { n_points: data.length, below_p1_count: below_count, above_p99_count: above_count },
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

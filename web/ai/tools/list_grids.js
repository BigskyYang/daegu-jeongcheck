// docs/AI_HANDOFF.md §7 ListGridsQuery. build_table 이 query 모양(columns 있음)을 보고 이 함수로
// 분기한다(aggregate_grids.js 와는 별도 — "집계와 용도가 다르다, 묶지 않는다"). 격자 1개 = 1행.
// 상위 N 으로 자르지 않고 서버 하드 상한 5,000행만 둔다(§7). 행 전체는 이 함수가 다 만들고,
// build_table 이 그중 result 에는 개수만, artifact 에는 행 전체를 담아 돌려준다.

import { filterByPopulation, matchesFilter } from './_shared.js'

const HARD_LIMIT = 5000

// §7(개정판): 실수 열은 projection 시점에 소수 4자리로 반올림하고, 정렬은 그 반올림된 행 값으로
// 한다 — 표시값과 정렬 순서가 어긋나면 안 된다(같은 "0.0167" 두 행의 순서를 사용자가 설명할 수
// 없다). 특례를 두지 않는다: 정수 열은 4자리로 반올림해도 값이 그대로이므로 이 처리 하나로
// 정수·실수 열 모두 옳다. axis2_value 만을 위한 별도 분기가 필요 없는 이유다.
function round4(value) {
  return typeof value === 'number' ? Math.round(value * 10000) / 10000 : value
}

function getRawValue(row, column, ctx) {
  if (column in row) return row[column] ?? null
  // metrics.json 필드가 아니라 이번 run 에서 compute_axis 로 만든 축 id 일 수 있다(§7 columns 설명).
  const axisEntry = ctx.axisValues?.get(column)
  if (axisEntry) return axisEntry.values[row.grid_cd] ?? null
  throw new Error(`알 수 없는 열: ${column} (metrics.json 필드도 아니고, 이번 run 에서 compute_axis 로 만든 축도 아님)`)
}

function compareValues(a, b, direction = 'asc', nulls = 'last') {
  const aNull = a == null
  const bNull = b == null
  if (aNull && bNull) return 0
  if (aNull) return nulls === 'first' ? -1 : 1
  if (bNull) return nulls === 'first' ? 1 : -1
  if (a === b) return 0
  const cmp = a < b ? -1 : 1
  return direction === 'desc' ? -cmp : cmp
}

export function listGrids(input, ctx = {}) {
  const { population = 'analysis_target', filter, columns, sort, limit } = input ?? {}
  if (!Array.isArray(columns) || columns.length === 0) throw new Error('columns 는 최소 1개 필요함')

  // population 필터를 먼저 적용한 뒤에만 나머지를 계산한다 — aggregate_grids.js 와 같은 규칙,
  // 같은 구현(_shared.js)을 쓴다. 여기서만 따로 구현하면 두 도구의 population 해석이 갈릴 위험이 있다.
  const filtered = filterByPopulation(population).filter((row) => matchesFilter(row, filter))

  // §7 "반올림 후 0이 되는 축은 막지 말고 경고만" — 판단은 모델이 한다. 여기서는 열마다
  // (원값이 0이 아닌데 반올림하면 0이 되는 행 수 / 전체 유효값 수)만 센다. artifact 에 들어갈
  // rows 는 그대로 반올림된 값이다 — 이 집계가 행 자체를 바꾸거나 걸러내지 않는다.
  const roundingStats = new Map(columns.map((c) => [c, { n_nonnull: 0, n_rounded_to_zero: 0 }]))

  let rows = filtered.map((row) => {
    const out = {}
    for (const col of columns) {
      const raw = getRawValue(row, col, ctx)
      const rounded = round4(raw)
      out[col] = rounded
      if (typeof raw === 'number') {
        const stat = roundingStats.get(col)
        stat.n_nonnull++
        if (raw !== 0 && rounded === 0) stat.n_rounded_to_zero++
      }
    }
    return out
  })

  if (Array.isArray(sort) && sort.length) {
    rows.sort((a, b) => {
      for (const { field, direction, nulls } of sort) {
        const cmp = compareValues(a[field], b[field], direction, nulls)
        if (cmp !== 0) return cmp
      }
      return 0
    })
  }

  const n_rows_used = rows.length
  const effectiveLimit = typeof limit === 'number' ? Math.min(limit, HARD_LIMIT) : HARD_LIMIT
  rows = rows.slice(0, effectiveLimit)

  const warnings = []
  for (const [column, stat] of roundingStats) {
    if (stat.n_rounded_to_zero > 0) {
      warnings.push({ column, n_rounded_to_zero: stat.n_rounded_to_zero, n_nonnull: stat.n_nonnull })
    }
  }

  return { rows, n_rows_used, warnings }
}

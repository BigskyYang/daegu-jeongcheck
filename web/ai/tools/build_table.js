// docs/AI_HANDOFF.md §7 build_table. execute 전용.
// query 는 ListGridsQuery(columns 있음 — 격자 1행씩) 또는 AggregateQuery(group_by/measures —
// 그룹 집계) 둘 중 하나다. 어느 쪽인지는 query.columns 유무로 가른다(§7 두 타입은 별도이고
// 묶지 않는다). 후보 목록 표(§12 인수 테스트 1)는 ListGridsQuery 경로로 833행 전체가 나간다 —
// AggregateQuery.group_by 에는 grid_cd 가 없어 격자별 표를 만들 수 없었던 문제(2026-09-16 이전
// 버전의 계약 간극)가 ListGridsQuery 신설로 해소됐다.

import { aggregateGrids } from './aggregate_grids.js'
import { listGrids } from './list_grids.js'

export function buildTable(input, ctx = {}) {
  const { title, query, download_name } = input ?? {}
  if (!query) throw new Error('query 가 필요함')

  if (Array.isArray(query.columns)) {
    const { rows, warnings } = listGrids(query, ctx)
    const columns = query.columns.map((key) => ({ key, label: key }))
    // §7 "반올림 후 0이 되는 축은 막지 말고 경고만" — artifact.rows 는 그대로(반올림된 값)
    // 두고, 모델에 돌려주는 result 요약에만 warnings 를 얹는다. 뺄지 말지는 모델이 판단한다.
    return {
      result: { n_rows: rows.length, ...(warnings.length ? { warnings } : {}) },
      artifact: { title, columns, rows, download_name },
    }
  }

  const agg = aggregateGrids(query)
  const groupBy = query.group_by ?? []
  const columns = [
    ...groupBy.map((f) => ({ key: f, label: f })),
    ...(query.measures ?? []).map((m) => ({ key: m.as, label: m.as })),
  ]
  return {
    result: { n_rows: agg.rows.length },
    artifact: { title, columns, rows: agg.rows, download_name },
  }
}

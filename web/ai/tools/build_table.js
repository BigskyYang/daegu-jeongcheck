// docs/AI_HANDOFF.md §7 build_table. execute 전용.
//
// ⚠️ 계약 간극(구현 중 발견, 고치지 않고 그대로 둠 — FE 담당 확인 필요):
// §7 은 build_table 의 입력을 aggregate_grids 와 같은 AggregateQuery 로 정의한다. 그런데
// AggregateQuery.group_by 에는 grid_cd 가 없다(type_id|type_label|tier|rate_c|adm_dong|
// axis*_class 만 허용) — 즉 이 타입으로는 격자 1개 = 1행인 표를 만들 수 없다. 반면 §12 인수
// 테스트 1과 fixtures/execute.representative.json 의 table_candidates 는 격자별 1행짜리
// "우선 검토 후보 목록"이다(격자코드·행정동·유형·압박등급·캐시백 등 컬럼). 이 도구는 문서에
// 쓰인 대로 AggregateQuery 를 그대로 aggregate_grids 에 넘겨 "그룹별 집계표"만 만든다
// (예: 유형별 5/3/0%p 격자 수 표). 격자별 후보 목록 표는 이 입력 타입으로 못 만든다 —
// AggregateQuery 에 grid_cd 를 그룹 키로 허용하거나, build_table 에 별도의 "행 단위 선택"
// 입력을 추가하는 계약 수정이 필요하다.

import { aggregateGrids } from './aggregate_grids.js'

export function buildTable(input) {
  const { title, query, download_name } = input ?? {}
  if (!query) throw new Error('query 가 필요함')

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

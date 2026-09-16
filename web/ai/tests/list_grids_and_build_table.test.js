import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { listGrids } from '../tools/list_grids.js'
import { buildTable } from '../tools/build_table.js'
import { computeAxis } from '../tools/compute_axis.js'

const WEB_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const RATE_LABEL = { 0.05: '+5%p', 0.03: '+3%p', 0: '0%p' }

function loadFixtureTableRows() {
  const fixture = JSON.parse(
    readFileSync(join(WEB_DIR, 'src/ai/fixtures/execute.representative.json'), 'utf-8'),
  )
  const event = fixture.events.find((e) => e.type === 'artifact' && e.artifact.id === 'table_candidates')
  return event.artifact.rows
}

const CANDIDATE_QUERY = {
  population: 'analysis_target',
  columns: ['grid_cd', 'adm_dong', 'type_id', 'type_label', 'tier', 'rate_c', 'axis2_value', 'axis2_undefined_reason'],
  sort: [
    { field: 'rate_c', direction: 'desc' },
    { field: 'tier', direction: 'desc' },
    { field: 'axis2_value', direction: 'asc', nulls: 'last' },
    { field: 'grid_cd', direction: 'asc' },
  ],
}

test('listGrids: population 기본값 analysis_target, 833행 전체(자르지 않음)', () => {
  const { rows, n_rows_used } = listGrids(CANDIDATE_QUERY)
  assert.equal(n_rows_used, 833)
  assert.equal(rows.length, 833)
})

test('listGrids: §7 후보 표를 fixture candidateRows() 와 내용 대조 (격자별, 순서 무관)', () => {
  const fixtureRows = loadFixtureTableRows()
  const { rows } = listGrids(CANDIDATE_QUERY)
  const mine = new Map(rows.map((r) => [r.grid_cd, r]))

  assert.equal(mine.size, fixtureRows.length, '격자 집합 크기가 같아야 함')

  for (const f of fixtureRows) {
    const r = mine.get(f.grid_cd)
    assert.ok(r, `fixture 에 있는 ${f.grid_cd} 가 내 결과에도 있어야 함`)
    // fixture 의 type/rate/axis2 는 화면 표시용으로 가공된 값이다(라벨 문자열·4자리 반올림).
    // 내 도구는 §7 의 원자료 그대로를 돌려준다 — 가공 규칙을 되돌려 같은 값인지 비교한다.
    const typeStr = r.type_id == null ? '유형 미확정' : `${r.type_id}. ${r.type_label}`
    const rateStr = r.rate_c == null ? null : RATE_LABEL[r.rate_c]
    const axis2Rounded = r.axis2_value == null ? null : Math.round(r.axis2_value * 10000) / 10000
    assert.equal(f.adm_dong, r.adm_dong, f.grid_cd)
    assert.equal(f.type, typeStr, f.grid_cd)
    assert.equal(f.tier, r.tier, f.grid_cd)
    assert.equal(f.rate, rateStr, f.grid_cd)
    assert.equal(f.axis2, axis2Rounded, f.grid_cd)
    assert.equal(f.axis2_reason ?? null, r.axis2_undefined_reason ?? null, f.grid_cd)
  }
})

test('listGrids: 정렬 순서가 fixture 와 거의 같다 — 유일한 차이는 "반올림 후 동점" 케이스뿐', () => {
  // fixture 의 candidateRows() 는 axis2 를 4자리로 반올림한 뒤 그 반올림값으로 정렬한다. 이 도구는
  // §7 대로 axis2_value 원값(반올림 전)으로 정렬한다 — 그래서 두 격자의 axis2 가 반올림하면
  // 같아지지만 원값은 아주 살짝 다를 때만 순서가 갈린다(2026-09-16 실측: 833행 중 2행, 라마98b64b
  // ↔ 마마02a64a). 이건 버그가 아니라 "반올림된 화면표시값 정렬"과 "원값 정렬"의 정의 차이다 —
  // 원값 정렬이 §7 의 문언(axis2_value asc)에 더 충실하다고 보고 그대로 둔다.
  const fixtureRows = loadFixtureTableRows()
  const { rows } = listGrids(CANDIDATE_QUERY)

  const mismatchIndices = []
  for (let i = 0; i < fixtureRows.length; i++) {
    if (fixtureRows[i].grid_cd !== rows[i].grid_cd) mismatchIndices.push(i)
  }

  // 불일치는 "인접한 두 행의 자리가 통째로 바뀐 것"만 허용한다 — 그 이상의 뒤섞임은 진짜 정렬
  // 불일치다. 인접 쌍으로 짝을 지어(mismatchIndices 는 항상 [i, i+1] 형태로 붙어 나와야 함) 각
  // 쌍에서 fixture[i]==mine[i+1] && fixture[i+1]==mine[i] 인지, 그리고 그 두 행의 반올림된
  // axis2·rate·tier 가 전부 같아서(=화면표시 기준 동점) 순서가 갈릴 수 있는 상황인지 확인한다.
  assert.equal(mismatchIndices.length % 2, 0, '불일치는 짝수 개(쌍)여야 한다')
  for (let k = 0; k < mismatchIndices.length; k += 2) {
    const i = mismatchIndices[k]
    assert.equal(mismatchIndices[k + 1], i + 1, `${i}번째 불일치는 바로 다음 행과 짝을 이뤄야 한다`)
    const fi = fixtureRows[i]
    const fi1 = fixtureRows[i + 1]
    const ri = rows[i]
    const ri1 = rows[i + 1]
    assert.equal(fi.grid_cd, ri1.grid_cd, `${i}/${i + 1}번째: 인접 행끼리 자리를 바꾼 경우만 허용`)
    assert.equal(fi1.grid_cd, ri.grid_cd)
    // 반올림 기준으로는 동점이어야 순서가 갈릴 수 있다(원값 기준으로는 동점이 아니라서 우리 쪽
    // 정렬은 갈리지 않는다 — 그게 이 차이의 원인이다).
    assert.equal(fi.rate, RATE_LABEL[ri.rate_c] ?? null)
    assert.equal(fi.tier, ri.tier)
    assert.equal(fi.axis2, fi1.axis2, '반올림 후 axis2 동점이어야 순서가 갈릴 수 있다')
  }
  assert.ok(mismatchIndices.length <= 4, `예상 밖의 순서 불일치 ${mismatchIndices.length}건 (반올림 동점 외의 원인일 수 있음)`)
})

test('listGrids: 서버 하드 상한 5,000행 — in_daegu(5,974) 로 조회하면 5,000행으로 잘린다', () => {
  const { rows, n_rows_used } = listGrids({
    population: 'in_daegu',
    columns: ['grid_cd'],
    sort: [{ field: 'grid_cd', direction: 'asc' }],
  })
  assert.equal(n_rows_used, 5974, 'n_rows_used 는 자르기 전 전체 개수')
  assert.equal(rows.length, 5000, '실제 반환 행은 하드 상한 5,000')
})

test('listGrids: limit 을 주면 그 값(5,000 이하)만큼만 반환한다', () => {
  const { rows, n_rows_used } = listGrids({
    population: 'analysis_target',
    columns: ['grid_cd'],
    sort: [{ field: 'grid_cd', direction: 'asc' }],
    limit: 10,
  })
  assert.equal(n_rows_used, 833)
  assert.equal(rows.length, 10)
})

test('listGrids: population 을 먼저 적용한다 — analysis_target 833행 전체가 잘리지 않는다', () => {
  const { rows } = listGrids({
    population: 'analysis_target',
    columns: ['grid_cd', 'rate_c'],
  })
  assert.equal(rows.length, 833, 'analysis_target(833) 은 하드 상한(5,000) 보다 작아 자르지 않는다')
})

test('listGrids: compute_axis 로 만든 축을 columns 에 넣으면 ctx.axisValues 에서 값을 가져온다', () => {
  const { artifact } = computeAxis({
    id: 'new_worker_share',
    op: 'ratio',
    a: { fields: ['emp_2024'] },
    b: { fields: ['pop_2024', 'emp_2024'] },
    population: 'analysis_target',
  })
  const axisValues = new Map([['new_worker_share', { values: artifact.values }]])
  const { rows } = listGrids(
    { population: 'analysis_target', columns: ['grid_cd', 'new_worker_share'] },
    { axisValues },
  )
  assert.equal(rows.length, 833)
  const sample = rows.find((r) => r.grid_cd)
  assert.equal(sample.new_worker_share, artifact.values[sample.grid_cd])
})

test('listGrids: 존재하지 않는 열은 에러', () => {
  assert.throws(() => listGrids({ population: 'analysis_target', columns: ['no_such_column'] }))
})

test('build_table: columns 가 있으면 ListGridsQuery 경로(격자별 행)로 간다', () => {
  const { result, artifact } = buildTable({
    title: '우선 검토 후보 목록',
    download_name: 'x.csv',
    query: CANDIDATE_QUERY,
  })
  assert.equal(result.n_rows, 833)
  assert.equal(artifact.rows.length, 833)
  assert.deepEqual(
    artifact.columns.map((c) => c.key),
    CANDIDATE_QUERY.columns,
  )
})

test('build_table: group_by/measures 가 있으면 여전히 AggregateQuery 경로(그룹 집계)로 간다', () => {
  const { result, artifact } = buildTable({
    title: '유형별 캐시백',
    download_name: 'x.csv',
    query: {
      population: 'analysis_target',
      group_by: ['type_id', 'rate_c'],
      measures: [{ op: 'count', as: 'grids' }],
    },
  })
  assert.ok(artifact.rows.length > 0)
  assert.equal(result.n_rows, artifact.rows.length)
  const total = artifact.rows.reduce((s, r) => s + r.grids, 0)
  assert.equal(total, 833)
})

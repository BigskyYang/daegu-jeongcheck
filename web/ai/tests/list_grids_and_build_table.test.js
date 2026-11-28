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
    // fixture 의 type/rate 는 화면 표시용 라벨 문자열이다 — 되돌려 같은 값인지 비교한다.
    // axis2_value 는 listGrids 자체가 이미 4자리로 반올림해 돌려주므로(§7 개정판) 그대로 비교한다.
    const typeStr = r.type_id == null ? '유형 미확정' : `${r.type_id}. ${r.type_label}`
    const rateStr = r.rate_c == null ? null : RATE_LABEL[r.rate_c]
    assert.equal(f.adm_dong, r.adm_dong, f.grid_cd)
    assert.equal(f.type, typeStr, f.grid_cd)
    assert.equal(f.tier, r.tier, f.grid_cd)
    assert.equal(f.rate, rateStr, f.grid_cd)
    assert.equal(f.axis2, r.axis2_value, f.grid_cd)
    assert.equal(f.axis2_reason ?? null, r.axis2_undefined_reason ?? null, f.grid_cd)
  }
})

test('listGrids: 정렬 순서가 fixture candidateRows() 와 833행 전체 완전히 일치한다', () => {
  // §7 개정판: 실수 열은 projection 시점에 소수 4자리로 반올림하고 그 반올림된 행 값으로 정렬한다
  // (axis2_value 만의 특례가 아니라 일반 규칙 — get_value() 한 곳만 고치면 된다). 반올림 전 원값
  // 정렬이던 이전 구현은 833행 중 2행(마마02a64a·라마98b64b)의 순서가 fixture 와 갈렸는데,
  // 이 규칙으로 고친 뒤에는 그 예외 없이 순서까지 완전히 같다.
  const fixtureRows = loadFixtureTableRows()
  const { rows } = listGrids(CANDIDATE_QUERY)

  assert.deepEqual(
    rows.map((r) => r.grid_cd),
    fixtureRows.map((f) => f.grid_cd),
    '833행의 grid_cd 순서가 정확히 같아야 함(예외 없음)',
  )
})

test('listGrids: 반올림이 만든 동점 마마02a64a ↔ 라마98b64b 는 grid_cd asc 로 순서가 정해진다', () => {
  // 반올림 전에는 마마02a64a(0.016666…)와 라마98b64b(0.016736…)의 axis2_value 가 달라 정렬 키가
  // 갈렸다. §7 개정판대로 반올림(둘 다 0.0167)하면 rate_c·tier·axis2 세 키가 전부 동점이 되고,
  // 마지막 키 grid_cd asc 가 순서를 정한다 — '라' < '마' 이므로 라마98b64b 가 앞선다. 833행 중
  // 이 규칙이 실제로 순서를 가르는 유일한 쌍이다(실측, 2026-09-16).
  const { rows } = listGrids(CANDIDATE_QUERY)
  const indexOf = (gridCd) => rows.findIndex((r) => r.grid_cd === gridCd)

  const a = rows[indexOf('마마02a64a')]
  const b = rows[indexOf('라마98b64b')]

  assert.equal(a.axis2_value, 0.0167, '반올림된 값이어야 함')
  assert.equal(b.axis2_value, 0.0167, '반올림 후 두 격자의 axis2 가 정확히 동점이어야 함')
  assert.equal(a.rate_c, b.rate_c, '동점을 만드는 전제 — rate_c 도 같아야 함')
  assert.equal(a.tier, b.tier, '동점을 만드는 전제 — tier 도 같아야 함')

  assert.ok(
    indexOf('라마98b64b') < indexOf('마마02a64a'),
    'grid_cd asc 동점 처리 — "라마98b64b" 가 "마마02a64a" 보다 앞서야 함',
  )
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
  // compute_axis 로 만든 축도 예외가 아니다 — projection 이 모든 실수 열을 4자리로 반올림한다
  // (axis2_value 전용 특례가 아니라는 것의 증거: 원값이 아니라 반올림된 값과 같아야 한다).
  const sample = rows.find((r) => r.new_worker_share != null)
  const rawValue = artifact.values[sample.grid_cd]
  assert.equal(sample.new_worker_share, Math.round(rawValue * 10000) / 10000)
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

// §7 "반올림 후 0이 되는 축은 막지 말고 경고만" — 판단은 모델이 계속 하고, 서버는 막지 않는다.
test('listGrids: 원값이 0이 아닌데 반올림하면 0이 되는 열은 warnings 로 알린다 (행은 막지 않음)', () => {
  const axisValues = new Map([
    // 833격자 중 3개만 |값| < 0.00005 로 세팅 — 반올림하면 0. 나머지는 정상 범위 값.
    ['tiny_axis', {
      values: Object.fromEntries(
        (() => {
          const { rows } = listGrids({ population: 'analysis_target', columns: ['grid_cd'] })
          return rows.map((r, i) => [r.grid_cd, i < 3 ? 0.00002 : 0.5])
        })(),
      ),
    }],
  ])

  const { rows, warnings } = listGrids(
    { population: 'analysis_target', columns: ['grid_cd', 'tiny_axis'] },
    { axisValues },
  )

  assert.equal(rows.length, 833, '경고가 있어도 행을 걸러내지 않는다')
  assert.deepEqual(warnings, [{ column: 'tiny_axis', n_rounded_to_zero: 3, n_nonnull: 833 }])
  // artifact 에 실리는 값 자체는 반올림된 0 그대로다 — 경고는 별도 요약일 뿐 행을 바꾸지 않는다.
  const zeroRows = rows.filter((r) => r.tiny_axis === 0)
  assert.equal(zeroRows.length, 3)
})

test('listGrids: 반올림해도 0이 되는 값이 없으면 warnings 가 비어 있다', () => {
  const { warnings } = listGrids({
    population: 'analysis_target',
    columns: ['grid_cd', 'rate_c', 'tier'],
  })
  assert.deepEqual(warnings, [])
})

test('build_table: listGrids 의 warnings 를 result 요약에 그대로 전달한다 (artifact.rows 는 그대로)', () => {
  const [sampleGridCd] = listGrids({ population: 'analysis_target', columns: ['grid_cd'] }).rows.map((r) => r.grid_cd)
  const axisValues = new Map([['tiny_axis', { values: { [sampleGridCd]: 0.00001 } }]])
  const { result, artifact } = buildTable(
    {
      title: '테스트', download_name: 'x.csv',
      query: { population: 'analysis_target', columns: ['grid_cd', 'tiny_axis'] },
    },
    { axisValues },
  )
  assert.ok(Array.isArray(result.warnings) && result.warnings.length === 1)
  assert.equal(result.warnings[0].column, 'tiny_axis')
  // artifact 는 걸러내지 않는다 — 행 개수는 여전히 833(또는 존재하는 격자 전부)이어야 한다.
  assert.equal(artifact.rows.length, result.n_rows)
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loadData } from '../data/load.js'

test('§8.2 고정 수치 — 원자료 그대로 (도구를 거치지 않은 대조군)', () => {
  const { typology, rawInventory } = loadData()
  const rows = typology.records
  assert.equal(rows.length, 8692)
  assert.equal(rows.filter((r) => r.in_daegu).length, 5974)
  assert.equal(rows.filter((r) => r.analysis_target).length, 833)
  assert.equal(rows.filter((r) => r.analysis_target && r.type_id != null).length, 828)
  assert.equal(rows.filter((r) => r.analysis_target && r.axis2_value == null).length, 84)
  assert.equal(rawInventory.tree.file_count, 625)
})

test('§8.2 고정 수치 — 정책 C 0/3/5%p 분포, 예산 90억', () => {
  const { allocation, meta } = loadData()
  const counts = { 0: 0, 0.03: 0, 0.05: 0 }
  for (const r of allocation.records) {
    if (r.analysis_target) counts[r.rate_c] = (counts[r.rate_c] ?? 0) + 1
  }
  assert.equal(counts[0.05], 56)
  assert.equal(counts[0.03], 651)
  assert.equal(counts[0], 126)
  assert.equal(meta.policy.budget.budget_eok, 90)
})

test('joined: grid_cd 로 typology·metrics·allocation 이 합쳐진다 (rate_c·tier 조인)', () => {
  const { joined, allocation, metrics } = loadData()
  assert.equal(joined.size, 8692)
  const sample = allocation.records.find((r) => r.analysis_target)
  const row = joined.get(sample.grid_cd)
  assert.equal(row.rate_c, sample.rate_c)
  assert.equal(row.tier, sample.tier)
  const m = metrics.records.find((r) => r.grid_cd === sample.grid_cd)
  assert.equal(row.pop_2024, m.pop_2024)
})

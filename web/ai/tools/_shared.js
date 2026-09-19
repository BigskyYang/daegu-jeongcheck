// aggregate_grids.js 와 list_grids.js 가 공유하는 population·filter 로직.
// "묶지 않는다"(§7)는 집계와 목록의 계산 로직을 하나로 합치지 말라는 뜻이지, population 필터를
// 두 번 따로 구현해도 된다는 뜻은 아니다 — population 을 먼저 적용하는 규칙(§7, §8.2)이 두 곳에서
// 갈라지면 그게 더 위험하다. 이 파일은 그 규칙 하나만 한 곳에 둔다.

import { loadData } from '../data/load.js'

export const POPULATIONS = {
  analysis_target: (r) => r.analysis_target === true,
  in_daegu: (r) => r.in_daegu === true,
  all: () => true,
}

export const ALLOWED_FILTER_FIELDS = new Set([
  'type_id',
  'tier',
  'rate_c',
  'axis1_class',
  'axis3_class',
  'axis4_class',
  'adm_dong',
])

// population 필터를 먼저 적용한 뒤에만 계산한다(§7 "population 필터를 먼저 적용하고 센다").
// null 의미가 필드마다 다르므로(rate_c 는 대구 밖만 null, tier 는 비대상 전부 null 등) 이
// 필터를 거치지 않고 세면 §8.2 고정 수치와 어긋난다.
export function filterByPopulation(population) {
  const test = POPULATIONS[population]
  if (!test) throw new Error(`알 수 없는 population: ${population}`)
  const { joined } = loadData()
  const rows = []
  for (const row of joined.values()) {
    if (test(row)) rows.push(row)
  }
  return rows
}

export function matchesFilter(row, filter) {
  if (!filter) return true
  for (const [key, allowed] of Object.entries(filter)) {
    if (!ALLOWED_FILTER_FIELDS.has(key)) {
      throw new Error(`filter 에 쓸 수 없는 필드: ${key}`)
    }
    if (!Array.isArray(allowed) || allowed.length === 0) continue
    if (!allowed.includes(row[key])) return false
  }
  return true
}

// web/public/data/*.json 을 1회 읽어 캐시하고, grid_cd 로 typology·metrics·allocation 을 조인한다.
// docs/AI_HANDOFF.md §7 "rate_c, tier 는 allocation.json 에서 grid_cd 로 조인" 규칙을 여기서 한 번만 구현한다.
//
// ⚠️ 주의 (docs/TYPOLOGY.md §3.2, ALLOCATION.md §2.2 실측 확인):
// - rate_c/pay_weight/pay_amount_krw 는 in_daegu=false 인 격자에서만 null 이다.
//   in_daegu=true & analysis_target=false 인 5,141격자는 null 이 아니라 실제 값(rate_c=0.0 등)을 갖는다.
// - tier 는 반대로 in_daegu=true & analysis_target=false 인 격자에도 null 이다
//   (analysis_target=true 인데 유형 미확정인 5격자와 합쳐 null 7,864).
// - axis1_class/axis3_class/axis4_class 의 null 은 "그 축 자체의 값이 없다"는 뜻이 아니라
//   "8유형 분류에 실패했다"는 뜻이다. 세 축 중 하나라도 결측이면 세 class 컬럼이 함께 null 이 된다
//   — 특정 축의 axis*_value 는 값이 있어도 axis*_class 는 null 일 수 있다(실측: 유형 미확정 5격자 중
//   axis4_value 는 5개 다 값이 있는데 axis4_class 는 5개 다 null).
// 이 파일은 원본을 그대로 조인만 한다 — 위 규칙을 "고치지" 않는다. 소비하는 도구가 알고 써야 한다.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'data')

let cache = null

function readJson(name) {
  return JSON.parse(readFileSync(join(DATA_DIR, name), 'utf-8'))
}

function buildJoined(typology, metrics, allocation) {
  const metricsByGrid = new Map(metrics.records.map((r) => [r.grid_cd, r]))
  const allocByGrid = new Map(allocation.records.map((r) => [r.grid_cd, r]))
  const joined = new Map()
  for (const t of typology.records) {
    const m = metricsByGrid.get(t.grid_cd)
    const a = allocByGrid.get(t.grid_cd)
    // 세 파일 모두 같은 격자 프레임(8,692행)을 공유하므로 순서대로 얹으면 된다.
    // in_daegu·analysis_target·type_id 처럼 겹치는 필드는 세 파일에서 동일한 값이다.
    joined.set(t.grid_cd, { ...t, ...m, ...a })
  }
  return joined
}

export function loadData() {
  if (cache) return cache
  const meta = readJson('meta.json')
  const typology = readJson('typology.json')
  const metrics = readJson('metrics.json')
  const allocation = readJson('allocation.json')
  const rawInventory = readJson('raw_inventory.json')
  cache = {
    meta,
    typology,
    metrics,
    allocation,
    rawInventory,
    joined: buildJoined(typology, metrics, allocation),
  }
  return cache
}

// 테스트 전용 — 캐시를 비워 다음 loadData() 호출이 파일을 다시 읽게 한다.
export function resetCache() {
  cache = null
}

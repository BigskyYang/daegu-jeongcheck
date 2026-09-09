// 정적 JSON 로딩 + grid_cd 조인. web/public/data/ 는 읽기 전용.

const BASE = `${import.meta.env.BASE_URL}data/`

async function fetchJson(name) {
  const res = await fetch(BASE + name)
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`)
  return res.json()
}

let corePromise = null

// 초기 로딩: grids.geojson + typology + allocation + meta 만. metrics.json 은 제외.
// 모듈 레벨 캐시 — StrictMode 의 이펙트 2회 실행에도 fetch 는 1회.
export function loadCore() {
  if (!corePromise) corePromise = loadCoreOnce()
  return corePromise
}

async function loadCoreOnce() {
  const t0 = performance.now()
  const [grids, typology, allocation, meta] = await Promise.all([
    fetchJson('grids.geojson'),
    fetchJson('typology.json'),
    fetchJson('allocation.json'),
    fetchJson('meta.json'),
  ])
  const tByCd = new Map(typology.records.map((r) => [r.grid_cd, r]))
  const aByCd = new Map(allocation.records.map((r) => [r.grid_cd, r]))
  return {
    grids,
    meta,
    tByCd,
    aByCd,
    bbox: bboxOf(grids),
    loadMs: Math.round(performance.now() - t0),
  }
}

let metricsCache = null

// 격자 클릭 시 지연 로딩. 한 번 받으면 캐시.
export async function loadMetrics() {
  if (metricsCache) return metricsCache
  const j = await fetchJson('metrics.json')
  metricsCache = new Map(j.records.map((r) => [r.grid_cd, r]))
  return metricsCache
}

// [[minLat,minLng],[maxLat,maxLng]] — L.geoJSON 전체 파싱 없이 bbox만
function bboxOf(fc) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const f of fc.features) {
    const g = f.geometry
    if (!g) continue
    const polys = g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates]
    for (const poly of polys) {
      for (const ring of poly) {
        for (const [x, y] of ring) {
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
      }
    }
  }
  return [
    [minY, minX],
    [maxY, maxX],
  ]
}

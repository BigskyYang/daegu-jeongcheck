// docs/AI_HANDOFF.md §7 get_field_catalog. plan·execute 공용.
// web/ai/knowledge/data_catalog.json(§8.3 항목)을 읽어 요청한 필드만 돌려준다.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const CATALOG_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'knowledge', 'data_catalog.json')

let cache = null
// export: tools/axis_format.js(§7 [D])·tools/axis_formula.js(§7 [E]) 가 같은 카탈로그를
// 재사용한다 — 파일을 두 번 읽지 않는다.
export function loadCatalog() {
  if (!cache) cache = JSON.parse(readFileSync(CATALOG_PATH, 'utf-8'))
  return cache
}

export function getFieldCatalog(input = {}) {
  const catalog = loadCatalog()
  const { fields } = input
  if (!Array.isArray(fields) || fields.length === 0) {
    return { fields: catalog.fields }
  }
  const out = {}
  const not_found = []
  for (const f of fields) {
    if (catalog.fields[f]) out[f] = catalog.fields[f]
    else not_found.push(f)
  }
  return not_found.length ? { fields: out, not_found } : { fields: out }
}

// 테스트 전용
export function resetFieldCatalogCache() {
  cache = null
}

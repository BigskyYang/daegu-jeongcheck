// docs/AI_HANDOFF.md §7 get_data_limitations. plan 전용.
// web/ai/knowledge/limitations.json(§8.4 항목, 15개)을 읽어 topics 로 필터링한다.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const LIMITATIONS_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'knowledge', 'limitations.json')

let cache = null
function loadLimitations() {
  if (!cache) cache = JSON.parse(readFileSync(LIMITATIONS_PATH, 'utf-8'))
  return cache
}

export function getDataLimitations(input = {}) {
  const { items } = loadLimitations()
  const { topics } = input
  if (!Array.isArray(topics) || topics.length === 0) {
    return { items }
  }
  const lowerTopics = topics.map((t) => t.toLowerCase())
  const filtered = items.filter((it) =>
    lowerTopics.some((t) => it.topic.toLowerCase().includes(t) || it.id.toLowerCase().includes(t)),
  )
  return { items: filtered }
}

// 테스트 전용
export function resetLimitationsCache() {
  cache = null
}

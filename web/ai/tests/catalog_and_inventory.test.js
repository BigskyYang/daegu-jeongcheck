import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getFieldCatalog } from '../tools/get_field_catalog.js'
import { getDataLimitations } from '../tools/get_data_limitations.js'
import { getDataInventory } from '../tools/get_data_inventory.js'

test('get_field_catalog: §8.3 의 48개 필드가 전부 있고, fields 로 필터링된다', () => {
  const all = getFieldCatalog({})
  assert.equal(Object.keys(all.fields).length, 48)

  const filtered = getFieldCatalog({ fields: ['rate_c', 'no_such_field'] })
  assert.ok(filtered.fields.rate_c)
  assert.deepEqual(filtered.not_found, ['no_such_field'])
})

test('get_data_limitations: §8.4 의 15개 항목이 전부 있고, topics 로 필터링된다', () => {
  const all = getDataLimitations({})
  assert.equal(all.items.length, 15)

  const filtered = getDataLimitations({ topics: ['군위'] })
  assert.equal(filtered.items.length, 1)
  assert.equal(filtered.items[0].id, 'gunwi_status')
})

test('get_data_inventory: raw 원본 파일수 625, generated 는 saved_assets 를 포함한다', () => {
  const raw = getDataInventory({ scope: 'raw' })
  assert.equal(raw.raw.total_file_count, 625)

  const savedAssets = [{ id: 'asset_x', kind: 'axis', name: '내 축', description: '설명' }]
  const generated = getDataInventory({ scope: 'generated' }, { savedAssets })
  assert.ok(generated.generated.some((g) => g.id === 'asset_x'))
  // saved_assets 를 안 주면(ctx 없음) generated 자료 6개(axis1~4·typology·allocation_c)만 나온다
  const withoutSaved = getDataInventory({ scope: 'generated' })
  assert.equal(withoutSaved.generated.length, 6)
})

test('get_data_inventory: search 로 필터링된다', () => {
  const { generated } = getDataInventory({ scope: 'generated', search: '경쟁 압력' })
  assert.ok(generated.some((g) => g.id === 'axis3'))
  assert.equal(generated.length, 1)
})

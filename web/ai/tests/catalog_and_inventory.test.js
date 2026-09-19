import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getFieldCatalog } from '../tools/get_field_catalog.js'
import { getDataLimitations } from '../tools/get_data_limitations.js'
import { getDataInventory } from '../tools/get_data_inventory.js'

test('get_field_catalog: §8.3 의 48개 필드 + FE 요청으로 추가한 3개(grid_cd·axis2_undefined_reason·budget_c_krw), 총 51개가 있고, fields 로 필터링된다', () => {
  const all = getFieldCatalog({})
  assert.equal(Object.keys(all.fields).length, 51)
  for (const f of ['grid_cd', 'axis2_undefined_reason', 'budget_c_krw']) {
    assert.ok(all.fields[f], `${f} 가 카탈로그에 있어야 함`)
  }

  const filtered = getFieldCatalog({ fields: ['rate_c', 'no_such_field'] })
  assert.ok(filtered.fields.rate_c)
  assert.deepEqual(filtered.not_found, ['no_such_field'])
})

test('get_field_catalog: axis2_value caution 은 store_cnt_food 를 "함께 표시"하라고 지시하지 않는다 (그 필드가 웹 데이터 3개 파일에 없어서 도구로 이행 불가)', () => {
  const { fields } = getFieldCatalog({ fields: ['axis2_value'] })
  assert.ok(!fields.axis2_value.caution.includes('함께 표시해야 한다'))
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

// §7 [E-2](2026-09-20): saved_assets 의 definition 을 예전엔 통째로 빼고 돌려줬다(§4.1 계약은
// {id,kind,name,description,definition}인데 source 로 바뀌치기됐었다) — 모델이 "정의가 같을
// 때만 재사용"을 판단하려면 비교할 definition.spec 자체가 필요하다. 그대로 통과하는지 고정한다.
test('get_data_inventory: §7 E-2 saved_assets 의 definition 을 그대로 돌려준다(재사용 판정에 필요)', () => {
  const spec = { id: 'saved_x', name: '저장된 축', op: 'ratio', a: { fields: ['emp_2024'] }, b: { fields: ['pop_2024'] }, population: 'analysis_target' }
  const savedAssets = [{ id: 'saved_x', kind: 'axis', name: '저장된 축', description: '설명', definition: { spec } }]
  const { generated } = getDataInventory({ scope: 'generated' }, { savedAssets })
  const found = generated.find((g) => g.id === 'saved_x')
  assert.ok(found)
  assert.deepEqual(found.definition, { spec })
})

test('get_data_inventory: definition 을 안 준 saved_asset(구버전 클라이언트 등)은 definition 필드 자체가 없다(null 로 채우지 않음)', () => {
  const savedAssets = [{ id: 'saved_y', kind: 'axis', name: '이름만 있는 축', description: '설명' }]
  const { generated } = getDataInventory({ scope: 'generated' }, { savedAssets })
  const found = generated.find((g) => g.id === 'saved_y')
  assert.ok(found)
  assert.equal('definition' in found, false)
})

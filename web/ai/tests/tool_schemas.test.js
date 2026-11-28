// §2(2026-09-19) 2026-09-18 live execute 1차 시도가 400 으로 막힌 원인(build_chart 등 strict
// 도구의 object 노드에 additionalProperties:false 가 빠짐)이 재발하지 않게, PLAN_TOOL_DEFINITIONS·
// EXECUTE_TOOL_DEFINITIONS 전체를 정적으로 훑어 strict:true 도구는 모든 object 노드에
// additionalProperties:false 가 있는지 검사한다. oneOf 분기(query/layer 의 합집합 타입)도
// 재귀적으로 들어간다.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { PLAN_TOOL_DEFINITIONS, EXECUTE_TOOL_DEFINITIONS } from '../tools/definitions.js'

// object 타입인데(type:"object" 또는 type 배열에 "object" 포함, 또는 properties 가 있어 object 로
// 취급) additionalProperties 가 명시적으로 false 가 아닌 노드를 전부 모은다. array 의 items,
// oneOf/anyOf 가지도 재귀한다 — Anthropic 이 실제로 거부한 지점(build_chart 의 query)이 바로
// oneOf 안의 object 였다.
function findMissingAdditionalPropertiesFalse(schema, path, violations) {
  if (!schema || typeof schema !== 'object') return

  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : []
  const looksLikeObject = types.includes('object') || (types.length === 0 && schema.properties)

  if (looksLikeObject) {
    if (schema.additionalProperties !== false) violations.push(path)
    for (const [key, propSchema] of Object.entries(schema.properties ?? {})) {
      findMissingAdditionalPropertiesFalse(propSchema, `${path}.${key}`, violations)
    }
  }
  if (schema.items) findMissingAdditionalPropertiesFalse(schema.items, `${path}[]`, violations)
  for (const kw of ['oneOf', 'anyOf', 'allOf']) {
    if (Array.isArray(schema[kw])) {
      schema[kw].forEach((sub, i) => findMissingAdditionalPropertiesFalse(sub, `${path}.${kw}[${i}]`, violations))
    }
  }
}

function checkStrictTools(toolDefs, label) {
  const violations = []
  for (const tool of toolDefs) {
    if (tool.strict !== true) continue // strict:false 도구(예: submit_plan)는 이 제약이 없다
    findMissingAdditionalPropertiesFalse(tool.input_schema, `${label}.${tool.name}`, violations)
  }
  return violations
}

test('PLAN_TOOL_DEFINITIONS: strict:true 도구는 전부 모든 object 노드에 additionalProperties:false 가 있다', () => {
  const violations = checkStrictTools(PLAN_TOOL_DEFINITIONS, 'PLAN_TOOL_DEFINITIONS')
  assert.deepEqual(violations, [])
})

test('EXECUTE_TOOL_DEFINITIONS: strict:true 도구는 전부 모든 object 노드에 additionalProperties:false 가 있다(2026-09-18 실측 버그 재발 방지)', () => {
  const violations = checkStrictTools(EXECUTE_TOOL_DEFINITIONS, 'EXECUTE_TOOL_DEFINITIONS')
  assert.deepEqual(violations, [])
})

// 2026-09-18 count_tokens 사전 점검이 "Schema type 'oneOf' is not supported" 를 실제로
// 돌려줬다 — query/layer 가 진짜 합집합이라 build_chart/build_map/build_table 은 strict:true 로
// 못 간다(submit_plan 과 같은 근거). 이 셋이 strict:false 로 남아 있는지 — 그리고 나머지
// EXECUTE_TOOL_DEFINITIONS 도구는 여전히 strict:true 인지(위 additionalProperties 검사가
// "검사 대상이 없어서" 우연히 통과한 게 아닌지) 둘 다 확인한다.
test('build_chart/build_map/build_table 은 strict:false 다(oneOf 미지원, 2026-09-18 count_tokens 재현) — 나머지는 strict:true 유지', () => {
  const byName = Object.fromEntries(EXECUTE_TOOL_DEFINITIONS.map((t) => [t.name, t]))
  for (const n of ['build_chart', 'build_map', 'build_table']) {
    assert.equal(byName[n].strict, false, `${n} 은 strict:false 여야 한다`)
  }
  for (const n of ['get_field_catalog', 'aggregate_grids', 'compute_axis', 'submit_report']) {
    assert.equal(byName[n].strict, true, `${n} 은 strict:true 여야 한다(위 additionalProperties 검사가 실제로 뭔가 검사하고 있다는 증거)`)
  }
})

// "실제 라우트가 API 로 보내는 도구 목록과 테스트가 검사하는 목록이 같은 출처인지" 확인.
// PLAN_TOOL_DEFINITIONS·EXECUTE_TOOL_DEFINITIONS 는 이 테스트도, routes/plan.js·
// routes/execute.js 도 전부 '../tools/definitions.js' 에서 가져온다 — ES 모듈은 같은 경로를
// import 하면 항상 같은 인스턴스를 준다(모듈 싱글턴)이므로, 위 두 테스트가 검사한 배열은
// 라우트가 client.messages.stream() 에 실제로 넘기는 것과 참조 수준에서 동일하다. 복사된 별도
// 목록을 몰래 검사하고 있는 게 아님을 소스 레벨에서도 확인한다(라우트 파일이 이 이름들을
// 실제로 import 하는지).
test('routes/plan.js·routes/execute.js 가 정말 이 배열들을 tools.js 에서 그대로 import 해서 쓰는지(같은 출처 확인)', () => {
  const routesDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'routes')
  const planSrc = readFileSync(join(routesDir, 'plan.js'), 'utf-8')
  const executeSrc = readFileSync(join(routesDir, 'execute.js'), 'utf-8')

  assert.match(planSrc, /import\s*\{[^}]*PLAN_TOOL_DEFINITIONS[^}]*\}\s*from\s*['"]\.\.\/tools\/definitions\.js['"]/)
  assert.match(planSrc, /tools:\s*PLAN_TOOL_DEFINITIONS/)
  assert.match(executeSrc, /import\s*\{[^}]*EXECUTE_TOOL_DEFINITIONS[^}]*\}\s*from\s*['"]\.\.\/tools\/definitions\.js['"]/)
  assert.match(executeSrc, /tools:\s*EXECUTE_TOOL_DEFINITIONS/)
})

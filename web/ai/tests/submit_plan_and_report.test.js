import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { submitPlan } from '../tools/submit_plan.js'
import { submitReport } from '../tools/submit_report.js'
import { TOOL_DEFINITIONS } from '../tools/definitions.js'

const MINIMAL_VALID_PLAN = {
  schema_version: 'plan.v1',
  query: 'q',
  in_scope: true,
  understanding: { summary: 's', goal: 'g', region: 'r', spatial_unit: 'u', target_rule: 't', time_basis: 'b' },
  assumptions: [],
  data_needs: [
    {
      id: 'n1',
      need: '필요',
      fit: 'suitable',
      sources: [],
      reason: '이유',
      warnings: [],
      decision_required: false,
      default_decision: 'accept',
    },
  ],
  axes: [{ id: 'axis1', name: '축', status: 'existing', role: 'typology', formula_display: 'a/b', null_rule: 'r' }],
  deliverables: [{ id: 'd1', kind: 'report', title: '보고서', purpose: '목적' }],
  new_assets: [],
  out_of_scope: [],
  execution_steps: [],
  caveat_summary: '요약',
}

test('submit_plan: 최소 유효 계획은 통과한다', () => {
  // §7 [E](2026-09-19): submitPlan() 은 이제 항상 { ok, plan } 을 돌려준다(성공 시) — plan 은
  // formula_display 가 서버 생성값으로 덮어써진 복제본이다(axis_formula.test.js 에 생성 규칙
  // 자체의 테스트가 있다). MINIMAL_VALID_PLAN 의 axis1(existing)은 입력에 formula_display 를
  // 안 써도(모델 입력 스키마에서 빠졌으므로) 하드코딩된 한글 식으로 채워진다.
  const result = submitPlan({ plan: MINIMAL_VALID_PLAN })
  assert.equal(result.ok, true)
  assert.equal(result.plan.axes[0].formula_display, '수요 구조 = 2024년 종사자 수 ÷ 2024년 거주인구')
})

test('submit_plan: fit 이 suitable 이 아니면 data_request 없이는 거부한다 (§5.1)', () => {
  const bad = {
    ...MINIMAL_VALID_PLAN,
    data_needs: [{ ...MINIMAL_VALID_PLAN.data_needs[0], fit: 'partial' }],
  }
  const { ok, errors } = submitPlan({ plan: bad })
  assert.equal(ok, false)
  assert.ok(errors.some((e) => e.includes('data_request')))
})

test('submit_plan: status="new" 인 axis 는 spec 이 없으면 거부한다', () => {
  const bad = {
    ...MINIMAL_VALID_PLAN,
    axes: [{ id: 'new_x', name: '새 축', status: 'new', role: 'descriptive', formula_display: 'a/b', null_rule: 'r' }],
  }
  const { ok, errors } = submitPlan({ plan: bad })
  assert.equal(ok, false)
  assert.ok(errors.some((e) => e.includes('spec')))
})

test('submit_plan: in_scope=false 인데 out_of_scope 가 비어 있으면 거부한다', () => {
  const bad = { ...MINIMAL_VALID_PLAN, in_scope: false, out_of_scope: [] }
  const { ok, errors } = submitPlan({ plan: bad })
  assert.equal(ok, false)
  assert.ok(errors.some((e) => e.includes('out_of_scope')))
})

// 아래부터는 ajv 구조 검증으로 새로 걸러지는 것들 — 이전(최상위 필드만 보던) 버전은 통과시켰다.

test('submit_plan: data_needs[].sources[] 의 kind 가 허용값이 아니면 거부한다', () => {
  const bad = {
    ...MINIMAL_VALID_PLAN,
    data_needs: [
      { ...MINIMAL_VALID_PLAN.data_needs[0], sources: [{ kind: 'nope', ref: 'x', label: 'y' }] },
    ],
  }
  const { ok, errors } = submitPlan({ plan: bad })
  assert.equal(ok, false)
  assert.ok(errors.some((e) => e.includes('sources')))
})

test('submit_plan: substitute 가 있는데 caveat 가 없으면 거부한다', () => {
  const bad = {
    ...MINIMAL_VALID_PLAN,
    data_needs: [
      {
        ...MINIMAL_VALID_PLAN.data_needs[0],
        fit: 'substitute',
        data_request: { data: 'd', granularity: 'g', enables: 'e', where_to_find: 'w' },
        substitute: { label: 'l', sources: [] }, // caveat 누락
      },
    ],
  }
  const { ok, errors } = submitPlan({ plan: bad })
  assert.equal(ok, false)
  assert.ok(errors.some((e) => e.includes('substitute')))
})

test('submit_plan: axes[].spec.op 이 ratio/difference/growth_rate 가 아니면 거부한다', () => {
  const bad = {
    ...MINIMAL_VALID_PLAN,
    axes: [{
      id: 'new_x', name: '새 축', status: 'new', role: 'descriptive', formula_display: 'a/b', null_rule: 'r',
      spec: { id: 'new_x', name: '새 축', op: 'weighted_sum', a: { fields: ['pop_2024'] }, b: { fields: ['emp_2024'] }, population: 'analysis_target' },
    }],
  }
  const { ok, errors } = submitPlan({ plan: bad })
  assert.equal(ok, false)
  // §7 [E](2026-09-19): formula_display 주입이 ajv 구조 검증보다 먼저 실행되므로, op 자체가
  // 잘못된 경우 이제 "op" 를 언급하는 주입 단계 메시지가 먼저 나온다(예전엔 ajv 의
  // ".spec.op enum 위반" 메시지가 "spec"을 언급했다 — 둘 다 같은 근본 문제를 가리킨다).
  assert.ok(errors.some((e) => e.includes('op')))
})

test('submit_plan: axes[].spec.a.fields 가 빈 배열이면 거부한다 (가중합 방지의 구조적 근거)', () => {
  const bad = {
    ...MINIMAL_VALID_PLAN,
    axes: [{
      id: 'new_x', name: '새 축', status: 'new', role: 'descriptive', formula_display: 'a/b', null_rule: 'r',
      spec: { id: 'new_x', name: '새 축', op: 'ratio', a: { fields: [] }, b: { fields: ['emp_2024'] }, population: 'analysis_target' },
    }],
  }
  const { ok } = submitPlan({ plan: bad })
  assert.equal(ok, false)
})

test('submit_plan: out_of_scope[] 항목에 reason 이 없으면 거부한다', () => {
  const bad = { ...MINIMAL_VALID_PLAN, in_scope: false, out_of_scope: [{ request: '효과 예측' }] }
  const { ok } = submitPlan({ plan: bad })
  assert.equal(ok, false)
})

test('submit_plan: execution_steps[] 항목에 label 이 없으면 거부한다', () => {
  const bad = { ...MINIMAL_VALID_PLAN, execution_steps: [{ id: 'e1' }] }
  const { ok } = submitPlan({ plan: bad })
  assert.equal(ok, false)
})

test('submit_plan: new_assets[] 의 kind 가 axis/dataset 이 아니면 거부한다', () => {
  const bad = {
    ...MINIMAL_VALID_PLAN,
    new_assets: [{ id: 'a1', kind: 'chart', name: 'n', description: 'd', from: ['metrics.pop_2024'] }],
  }
  const { ok } = submitPlan({ plan: bad })
  assert.equal(ok, false)
})

test('submit_plan: 깊은 중첩까지 전부 올바르면 통과한다 (구조 검증이 과하게 막지 않는지 확인)', () => {
  const good = {
    ...MINIMAL_VALID_PLAN,
    data_needs: [
      {
        id: 'n1',
        need: '유동인구',
        fit: 'unavailable',
        sources: [{ kind: 'raw', ref: 'data/x.csv', label: 'x' }],
        reason: '자료 없음',
        substitute: {
          label: '근무 인구 비중',
          sources: [{ kind: 'generated', ref: 'metrics.emp_2024', label: '종사자수' }],
          caveat: '방문객 이동을 재지 않음',
        },
        data_request: { data: 'd', granularity: 'g', enables: 'e', where_to_find: '확인 필요' },
        warnings: [{ level: 'high', text: '범주 오류 위험', evidence: '확인 필요' }],
        decision_required: true,
        default_decision: 'use_substitute',
      },
    ],
    axes: [
      {
        id: 'new_worker_share', name: '근무 인구 비중', status: 'new', role: 'descriptive',
        formula_display: 'emp_2024/(pop_2024+emp_2024)', null_rule: '입력 결측 또는 분모 0 이면 null',
        spec: { id: 'new_worker_share', name: '근무 인구 비중', op: 'ratio', a: { fields: ['emp_2024'] }, b: { fields: ['pop_2024', 'emp_2024'] }, population: 'analysis_target' },
      },
    ],
    new_assets: [{ id: 'asset_worker_share', kind: 'axis', name: '근무 인구 비중', description: 'd', from: ['metrics.emp_2024'] }],
    out_of_scope: [{ request: '효과 예측', reason: '산출 범위 밖' }],
    execution_steps: [{ id: 'e1', label: '새 축 계산' }],
  }
  const result = submitPlan({ plan: good })
  assert.equal(result.ok, true)
})

test('submit_report: 정상 facts/markdown 은 경고 없이 통과한다', () => {
  const { ok, warnings } = submitReport({
    title: '보고서',
    markdown: '분석 대상은 833격자다.',
    facts: [{ id: 'f1', label: '분석 대상', value: 833, unit: '격자', source_call_id: 'c1' }],
  })
  assert.equal(ok, true)
  assert.deepEqual(warnings, [])
})

test('submit_report: facts 에 없는 숫자가 markdown 에 있으면 warnings 를 남긴다 (§6, 간단한 정규식 대조)', () => {
  const { ok, warnings } = submitReport({
    title: '보고서',
    markdown: '분석 대상은 833격자이며 999는 근거 없는 숫자다.',
    facts: [{ id: 'f1', label: '분석 대상', value: 833, source_call_id: 'c1' }],
  })
  assert.equal(ok, true)
  assert.ok(warnings[0].includes('999'))
})

test('submit_report: facts 필드가 없으면 구조 오류로 거부한다', () => {
  const { ok, errors } = submitReport({ title: '보고서', markdown: 'x', facts: [{ id: 'f1' }] })
  assert.equal(ok, false)
  assert.ok(errors.length > 0)
})

// [1](2026-09-19) live execute 2차 시도(2026-09-18)에서 받은 실제 보고서를 고정 픽스처로
// 저장해 회귀 테스트로 쓴다. 원래 21개가 걸렸는데(§6 정규식 휴리스틱이 세 가지 원인 — 분위수
// 라벨 오인·구조 상수 오인·서식 차이 — 로 부풀려짐), 그 세 가지를 구현으로 고치고 나니 9개만
// 남는다: 압박 등급 세부 항목 하나("121" — 0%p 구간의 "등급 0" 서브 카운트, facts 에 없음)·
// "84"(전체 미관측 수, facts 에 없음)·사업체·종사자 증가율의 p25/p75 값 4개(중위값만
// facts 에 있고 p25/p75 는 애초에 fact 로 안 남겼다)·행정동 설명 문단의 서술적 수치 3개
// ("각 2격자"·"1~2개"·임계값 민감도 시나리오의 "10%"). 전부 모델 쪽 판단 문제(facts 를 더
// 촘촘히 남기거나, 서술적 수치를 줄이거나)라 이 테스트는 "정확히 이 9개가 남는다"만 고정하고
// 그 자체를 옳다고 판단하지 않는다.
test('submit_report: live execute 2차 보고서 픽스처 — 구조 상수·분위수 라벨·서식 차이 제외 후 정확히 9개만 남는다', () => {
  const schemaPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'report.live-0918-execute.json')
  const fixture = JSON.parse(readFileSync(schemaPath, 'utf-8'))
  const { ok, unmatchedCount, warnings } = submitReport(fixture)
  assert.equal(ok, true)
  assert.equal(unmatchedCount, 9, `unmatchedCount 가 9 여야 한다 (받은 경고: ${warnings.join('; ')})`)
  const remaining = new Set(warnings[0].split(': ')[1].split(', '))
  assert.deepEqual(
    remaining,
    new Set(['121', '2', '84', '1', '11.7', '6.7', '12.4', '9.8', '10']),
  )
})

// ---------------------------------------------------------------------------
// submit_plan 의 input_schema(definitions.js, Claude 가 실제로 보는 계약)와
// schema/plan.schema.json(submit_plan.js 가 실제로 검증하는 계약)이 어긋나지 않는지 자동 확인.
// 2026-09-17 인수 테스트에서 이 둘이 어긋나 재제출마다 100~200초가 나가는 걸 겪었다
// (DataNeed.substitute·data_request, AxisPlan.spec 을 required+nullable 로 둬서, 모델이
// "해당 없음"을 null 로 보내면 plan.schema.json 이 "must be object" 로 거부). 같은 클래스의
// 실수가 다른 필드에서 재발하는 걸 여기서 잡는다.

function typesOf(schema) {
  if (!schema) return []
  if (Array.isArray(schema.type)) return schema.type
  return schema.type ? [schema.type] : []
}

// plan.schema.json 은 $ref/$defs 를 쓰고, definitions.js 는 평탄화해서 인라인으로 썼다(strict
// 도구 호환 때문 — 파일 상단 주석 참고). 그래서 이름으로 맞춰 비교할 수 없고, 두 트리를 같은
// 경로로 나란히 내려가면서 비교한다. $ref 는 그때그때 plan.schema.json 루트에서 풀어준다.
function derefPlanSchema(node, planSchemaRoot) {
  if (!node?.$ref) return node
  const parts = node.$ref.replace(/^#\//, '').split('/')
  return parts.reduce((acc, key) => acc[key], planSchemaRoot)
}

// inline(definitions.js 트리)과 def(plan.schema.json 트리, 아직 $ref 일 수 있음)를 같은 경로로
// 내려가며 required 집합과 null 허용 여부를 비교한다. mismatches 에 사람이 읽을 문장을 쌓는다.
function compareSchemaTrees(inline, def, planSchemaRoot, path, mismatches) {
  def = derefPlanSchema(def, planSchemaRoot)
  if (!inline || !def) return

  const inlineNullable = typesOf(inline).includes('null')
  const defNullable = typesOf(def).includes('null')
  if (inlineNullable && !defNullable) {
    mismatches.push(`${path}: definitions.js 는 null 을 허용하는데 plan.schema.json 은 아님`)
  }

  // 2026-09-18 §7 A-1: warnings_note 처럼 스키마에 없는 필드를 모델이 추가하는 사고가 있었다.
  // 그 자체는 두 파일 다 additionalProperties:false 로 맞게 막고 있었지만(실제로 재시도로
  // 걸러졌다), 이 비교 테스트는 그 값을 아예 안 봐서 "한쪽만 풀렸는데 통과" 하는 사각지대가
  // 있었다 — 막는다. object 타입인데 한쪽만 additionalProperties 를 선언한 경우도 잡는다.
  if (def.properties || inline.properties) {
    const inlineAP = 'additionalProperties' in inline ? inline.additionalProperties : undefined
    const defAP = 'additionalProperties' in def ? def.additionalProperties : undefined
    if (inlineAP !== defAP) {
      mismatches.push(`${path}: additionalProperties 가 다름 (definitions.js=${JSON.stringify(inlineAP)}, plan.schema.json=${JSON.stringify(defAP)})`)
    }
  }

  if (def.properties) {
    const inlineRequired = new Set(inline.required ?? [])
    const defRequired = new Set(def.required ?? [])
    for (const key of defRequired) {
      if (!inlineRequired.has(key)) {
        mismatches.push(`${path}.${key}: plan.schema.json 은 required 인데 definitions.js 는 아님`)
      }
    }
    for (const key of inlineRequired) {
      if (!defRequired.has(key)) {
        mismatches.push(`${path}.${key}: definitions.js 는 required 인데 plan.schema.json 은 아님(그 필드가 정말 선택적이면 definitions.js 쪽 required 에서 빼야 함)`)
      }
    }
    for (const key of Object.keys(def.properties)) {
      if (inline.properties?.[key]) {
        compareSchemaTrees(inline.properties[key], def.properties[key], planSchemaRoot, `${path}.${key}`, mismatches)
      }
    }
  } else if (def.items) {
    if (inline.items) compareSchemaTrees(inline.items, def.items, planSchemaRoot, `${path}[]`, mismatches)
  }
}

// §7 [E](2026-09-19): formula_display 는 의도적으로 모델 입력 스키마(definitions.js 의
// AXIS_PLAN_SCHEMA)에서 뺐다 — 서버가 axis_formula.js 로 항상 덮어쓰므로 모델이 값을 만들
// 필요가 없다(출력 토큰 절약, AXIS_PLAN_SCHEMA 상단 주석 참고). plan.schema.json(FE 가 받는
// 최종 Plan 의 모양, §5)은 여전히 이 필드를 required 로 둔다 — 서버 주입이 ajv 검증보다 먼저
// 실행되어 항상 채워져 있기 때문이다. 이 한 줄만 "의도된 차이"로 허용하고, 그 밖의 어떤
// required/nullable 불일치든(이 필드를 포함해서 다른 이유로 또 어긋나도) 여전히 잡는다.
const EXPECTED_SCHEMA_MISMATCHES = new Set([
  'plan.axes[].formula_display: plan.schema.json 은 required 인데 definitions.js 는 아님',
])

test('submit_plan input_schema(definitions.js) 는 plan.schema.json 과 required/null 허용 범위가 일치한다(§7[E] formula_display 예외 제외)', () => {
  const schemaPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'schema', 'plan.schema.json')
  const planSchemaRoot = JSON.parse(readFileSync(schemaPath, 'utf-8'))
  const inlinePlanSchema = TOOL_DEFINITIONS.submit_plan.input_schema.properties.plan

  const mismatches = []
  compareSchemaTrees(inlinePlanSchema, planSchemaRoot, planSchemaRoot, 'plan', mismatches)
  const unexpected = mismatches.filter((m) => !EXPECTED_SCHEMA_MISMATCHES.has(m))
  assert.deepEqual(unexpected, [])
})

// 위 비교 테스트가 plan.schema.json 자체가 잘못 바뀌는 경우까지는 못 잡는다(둘 다 같이 틀리면
// "일치"로 통과한다). 그래서 "required+nullable 은 strict:false 도구에서 의미가 없다"는 불변
// 조건을 definitions.js 트리 하나만 보고도 독립적으로 확인한다 — submit_plan 은 strict:false 라
// required 이면서 null 도 허용하는 필드가 하나라도 있으면 그 자체로 설계 실수다(파일 상단 주석).
function findRequiredNullableViolations(schema, path, violations) {
  if (!schema || typeof schema !== 'object') return
  if (schema.properties) {
    const required = new Set(schema.required ?? [])
    for (const [key, propSchema] of Object.entries(schema.properties)) {
      if (required.has(key) && typesOf(propSchema).includes('null')) {
        violations.push(`${path}.${key}`)
      }
      findRequiredNullableViolations(propSchema, `${path}.${key}`, violations)
    }
  }
  if (schema.items) findRequiredNullableViolations(schema.items, `${path}[]`, violations)
}

test('submit_plan 은 strict:false 이므로 required+nullable 조합(strict 전용 관례)이 없어야 한다', () => {
  assert.equal(TOOL_DEFINITIONS.submit_plan.strict, false)
  const violations = []
  findRequiredNullableViolations(TOOL_DEFINITIONS.submit_plan.input_schema, 'input_schema', violations)
  assert.deepEqual(violations, [])
})

// 같은 사각지대를 additionalProperties 에도 적용한다(§7 A-1, 2026-09-18) — object 인데
// properties 가 있으면서 additionalProperties 를 false 로 안 잠근 자리가 하나라도 있으면, 두
// 스키마가 "같이" 느슨해져도 위 비교 테스트는 못 잡는다. definitions.js 트리 하나만으로 확인한다.
function findMissingAdditionalPropertiesFalse(schema, path, violations) {
  if (!schema || typeof schema !== 'object') return
  if (schema.properties) {
    if (schema.additionalProperties !== false) violations.push(path)
    for (const [key, propSchema] of Object.entries(schema.properties)) {
      findMissingAdditionalPropertiesFalse(propSchema, `${path}.${key}`, violations)
    }
  }
  if (schema.items) findMissingAdditionalPropertiesFalse(schema.items, `${path}[]`, violations)
}

test('submit_plan 의 모든 object 필드는 additionalProperties:false 로 잠겨 있다 (스키마에 없는 필드 추가 방지)', () => {
  const violations = []
  findMissingAdditionalPropertiesFalse(TOOL_DEFINITIONS.submit_plan.input_schema, 'input_schema', violations)
  assert.deepEqual(violations, [])
})

test('plan.schema.json 의 모든 object 필드도 additionalProperties:false 로 잠겨 있다', () => {
  const schemaPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'schema', 'plan.schema.json')
  const planSchemaRoot = JSON.parse(readFileSync(schemaPath, 'utf-8'))
  const violations = []
  // $defs 도 각각 훑는다 — 루트에서 $ref 로만 내려가면 어떤 $def 가 한 번도 안 걸릴 수 있다.
  findMissingAdditionalPropertiesFalse(planSchemaRoot, 'plan.schema.json', violations)
  for (const [name, def] of Object.entries(planSchemaRoot.$defs ?? {})) {
    findMissingAdditionalPropertiesFalse(def, `$defs.${name}`, violations)
  }
  assert.deepEqual(violations, [])
})

// [검증] §7 A-1: 실제 라이브 실행에서 모델이 data_needs[] 에 스키마에 없는 "warnings_note" 필드를
// 추가해 구조 검증에 실패했다(재현 로그: instancePath=/data_needs/N,
// additionalProperty="warnings_note"). 그 턴의 정확한 plan 전체는 SSE/녹화 어디에도 남지 않는다
// — tool_use.input 은 검증을 통과한 뒤에만 `plan` 이벤트로 나가고, 실패한 시도의 원본 값은
// 서버 콘솔에 필드 "이름"만 찍힌다(rawAjvErrors 의 params.additionalProperty). 그래서 정확히
// 같은 입력을 다시 넣을 수는 없고, 로그가 알려주는 모양(해당 필드가 data_needs[] 항목에 붙어
// 있었다)대로 최소 재구성해 검증 메커니즘 자체를 고정한다.
test('submit_plan: data_needs[] 에 스키마에 없는 warnings_note 필드가 있으면 거부하고, 빼면 통과한다 (§7 A-1 재현)', () => {
  const withExtraField = {
    ...MINIMAL_VALID_PLAN,
    data_needs: [
      { ...MINIMAL_VALID_PLAN.data_needs[0], warnings_note: '모델이 지어낸 필드' },
    ],
  }
  const rejected = submitPlan({ plan: withExtraField })
  assert.equal(rejected.ok, false)
  assert.equal(rejected.source, 'structure')
  assert.ok(rejected.rawErrors.some((e) => e.params?.additionalProperty === 'warnings_note'))

  const { warnings_note, ...withoutExtraField } = withExtraField.data_needs[0]
  const accepted = submitPlan({ plan: { ...withExtraField, data_needs: [withoutExtraField] } })
  assert.equal(accepted.ok, true)
})

// §7 A-1(2026-09-18 후속): additionalProperties 거부 시 rawErrors 에 거부된 필드의 경로·이름·값이
// 붙는다 — rawAjvErrors 가 additionalProperties 오류에 실제로 거부된 값을 붙여 돌려주는지 고정.
test('submit_plan: additionalProperties 거부 시 rawErrors 에 거부된 필드의 경로·이름·값이 붙는다 (§7 A-1 후속)', () => {
  const bad = {
    ...MINIMAL_VALID_PLAN,
    data_needs: [
      { ...MINIMAL_VALID_PLAN.data_needs[0], warnings_note: '모델이 지어낸 필드 값' },
    ],
  }
  const { ok, rawErrors } = submitPlan({ plan: bad })
  assert.equal(ok, false)
  const preview = rawErrors.find((e) => e.rejectedFieldPreview)?.rejectedFieldPreview
  assert.ok(preview, 'rejectedFieldPreview 가 있어야 한다')
  assert.equal(preview.name, 'warnings_note')
  assert.equal(preview.path, 'data_needs[0].warnings_note')
  assert.equal(preview.value, JSON.stringify('모델이 지어낸 필드 값'))
})

// §7 A-1(2026-09-19, FE 합의로 방침 변경 — AI_HANDOFF.md §5 예외): allowStrip:true 일 때(=
// submit_plan 도구가 실제로 호출하는 방식, web/ai/tools/definitions.js 의 submit_plan case)
// ajv 오류가 전부 additionalProperties 면 그 필드를 지우고 조용히 통과시킨다.
test('submit_plan: allowStrip:true 면 additionalProperties 만 있는 오류는 지우고 통과시킨다 (§7 A-1)', () => {
  const withExtraField = {
    ...MINIMAL_VALID_PLAN,
    data_needs: [
      { ...MINIMAL_VALID_PLAN.data_needs[0], warnings_note: '모델이 지어낸 필드' },
    ],
  }
  const result = submitPlan({ plan: withExtraField }, { allowStrip: true })
  assert.equal(result.ok, true)
  assert.equal(result.plan.data_needs[0].warnings_note, undefined, '지워진 필드는 반환된 plan 에 없어야 한다')
  assert.deepEqual(result.stripped, [{ path: 'data_needs[0].warnings_note', value: JSON.stringify('모델이 지어낸 필드') }])
  // 원본 input.plan 객체는 건드리지 않는다 — 복제본에서만 지운다.
  assert.equal(withExtraField.data_needs[0].warnings_note, '모델이 지어낸 필드')
})

test('submit_plan: allowStrip:true 여도 additionalProperties 외 다른 오류가 섞이면 지금처럼 거부한다 (§7 A-1)', () => {
  const bad = {
    ...MINIMAL_VALID_PLAN,
    in_scope: 'not-a-boolean', // type 오류 — additionalProperties 가 아니다
    data_needs: [
      { ...MINIMAL_VALID_PLAN.data_needs[0], warnings_note: '지어낸 필드' }, // additionalProperties 오류
    ],
  }
  const result = submitPlan({ plan: bad }, { allowStrip: true })
  assert.equal(result.ok, false)
  assert.equal(result.source, 'structure')
  assert.equal(result.stripped, undefined)
})

test('submit_plan: allowStrip:true 여도 지운 뒤 의미 검증(semantic)에서 걸리면 거부한다 (§7 A-1)', () => {
  const bad = {
    ...MINIMAL_VALID_PLAN,
    data_needs: [
      {
        ...MINIMAL_VALID_PLAN.data_needs[0],
        fit: 'partial', // data_request 없이 partial → 의미 검증 위반
        warnings_note: '지어낸 필드', // additionalProperties 오류(구조 검증에서 먼저 걸림)
      },
    ],
  }
  const result = submitPlan({ plan: bad }, { allowStrip: true })
  assert.equal(result.ok, false)
  assert.equal(result.source, 'semantic')
  assert.ok(result.errors.some((e) => e.includes('data_request')))
})

test('submit_plan: allowStrip:false(기본값)면 additionalProperties 만 있어도 지우지 않고 거부한다 — execute 의 plan 재검증 경로와 같다 (§7 A-1)', () => {
  const withExtraField = {
    ...MINIMAL_VALID_PLAN,
    data_needs: [
      { ...MINIMAL_VALID_PLAN.data_needs[0], warnings_note: '모델이 지어낸 필드' },
    ],
  }
  const result = submitPlan({ plan: withExtraField }) // opts 생략 = allowStrip:false
  assert.equal(result.ok, false)
  assert.equal(result.source, 'structure')
})

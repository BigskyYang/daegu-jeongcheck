// Claude 도구 스키마(§7) + 상태 라벨(§4.3) + 실행 디스패처.
// web/ai/tools/*.js 의 순수 계산 함수를 Claude 가 호출할 수 있는 tool_use 형태로 감싼다.
//
// ⚠️ submit_plan 의 input_schema 는 여기 인라인으로 직접 썼다(schema/plan.schema.json 을
// $ref 로 참조하지 않음) — Claude strict 도구 호출이 $defs/$ref, allOf/if/then 을 어디까지
// 지원하는지 확실치 않아, 가장 위험한 도구(전체 plan 흐름이 여기 걸림)는 안전하게 평탄화된
// 스키마로 간다. 의미 조건(data_request 필수, out_of_scope 필수)은 strict 스키마가 아니라
// submit_plan.js 의 손으로 짠 검사가 실제로 강제한다. plan.schema.json 과 필드를 바꿀 때는
// 두 곳 다 고친다.
//
// strict 도구 호출은 모든 속성을 required 에 넣어야 한다(진짜 선택적 필드가 없다) — 그래서
// "선택적" 필드는 type 에 "null" 을 추가해 표현한다(예: {"type":["string","null"]}).
//
// ⚠️ 이 "required + nullable" 관례가 실제로 "강제"되는 건 strict:true 도구뿐이다
// (get_field_catalog·aggregate_grids 등 — 이 파일 아래쪽에 남아 있는 NULLABLE_STRING·
// CLASS_ENUM·AGGREGATE_FILTER_SCHEMA 류가 그 예). build_chart/build_map/build_table 은
// strict:false(2026-09-18 live 실측, "oneOf 미지원" — 아래 build_chart 주석 참고)인데도 같은
// 관례를 쓴다 — Anthropic 이 강제해서가 아니라, AGGREGATE_QUERY_SCHEMA·LIST_GRIDS_QUERY_SCHEMA
// 를 strict:true 인 aggregate_grids 와 그대로 공유하고(복사 안 함), 그 공유 스키마를 그대로
// ajv 검증(validateToolInput)에도 재사용하기 위해서다 — 일관성을 위한 선택이지 규칙은 아니다.
// submit_plan 은 strict:false 라 이 제약이 없다 —
// plan.schema.json 에서 진짜 선택적인 필드(DataNeed.substitute·data_request, AxisPlan.spec 등
// TS 타입에 `?` 가 붙은 필드)는 여기서도 그냥 required 에서 빼고 값이 없으면 필드째 생략하게
// 한다. required 로 남겨둔 채 null 을 허용하면, 모델이 "해당 없음"을 null 로 채워 보내고
// (required 니까 뭐라도 넣어야 하고, 진짜 값이 없으니 null 이 자연스럽다), plan.schema.json 은
// 애초에 그 필드가 없기를 기대하므로 "must be object" 로 거부한다 — 2026-09-17 인수 테스트에서
// 실제로 겪은 실패 패턴이다(재제출에 매번 100~200초). 새 선택적 필드를 추가할 때 이 관례를
// 그대로 베끼면 같은 버그가 재발한다 — ai/tests/submit_plan_and_report.test.js 의
// "required+nullable 조합이 없다" 테스트가 이를 잡는다.

import { getDataInventory } from './get_data_inventory.js'
import { getFieldCatalog, loadCatalog } from './get_field_catalog.js'
import { getDataLimitations } from './get_data_limitations.js'
import { aggregateGrids } from './aggregate_grids.js'
import { computeAxis } from './compute_axis.js'
import { resolveAxisFormat, resolveAxisUnit } from './axis_format.js'
import { resolveFormulaDisplay } from './axis_formula.js'
import { buildChart } from './build_chart.js'
import { buildMap } from './build_map.js'
import { buildTable } from './build_table.js'
import { submitPlan } from './submit_plan.js'
import { submitReport } from './submit_report.js'
import { validateArtifact } from './validate_artifact.js'
import { validateToolInput } from './validate_tool_input.js'
import { DATA_FACTS } from '../agent/systemPrompt.js'

const NULLABLE_STRING = { type: ['string', 'null'] }
const NULLABLE_STRING_ARRAY = { type: ['array', 'null'], items: { type: 'string' } }

const CLASS_ENUM = { type: ['array', 'null'], items: { enum: ['高', '低'] } }

const AGGREGATE_FILTER_SCHEMA = {
  type: ['object', 'null'],
  additionalProperties: false,
  required: ['type_id', 'tier', 'rate_c', 'axis1_class', 'axis3_class', 'axis4_class', 'adm_dong'],
  properties: {
    type_id: { type: ['array', 'null'], items: { type: 'integer' } },
    tier: { type: ['array', 'null'], items: { enum: [0, 1, 2] } },
    rate_c: { type: ['array', 'null'], items: { enum: [0, 0.03, 0.05] } },
    axis1_class: CLASS_ENUM,
    axis3_class: CLASS_ENUM,
    axis4_class: CLASS_ENUM,
    adm_dong: NULLABLE_STRING_ARRAY,
  },
}

const MEASURE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['op', 'field', 'as'],
  properties: {
    op: { enum: ['count', 'sum', 'mean', 'median', 'null_count'] },
    field: NULLABLE_STRING,
    as: { type: 'string' },
  },
}

// §7 AggregateQuery — aggregate_grids 뿐 아니라 build_chart(집계 차트)·build_table(그룹 집계표)
// 도 같은 모양을 쓴다. 한 곳에 두고 셋 다 참조한다(복사 안 함).
const AGGREGATE_QUERY_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['population', 'filter', 'group_by', 'measures'],
  properties: {
    population: { enum: ['analysis_target', 'in_daegu', 'all'] },
    filter: AGGREGATE_FILTER_SCHEMA,
    group_by: {
      type: 'array',
      items: { enum: ['type_id', 'type_label', 'tier', 'rate_c', 'adm_dong', 'axis1_class', 'axis3_class', 'axis4_class'] },
    },
    measures: { type: 'array', minItems: 1, items: MEASURE_SCHEMA },
  },
}

// §7 build_chart 의 query 두 번째 형태(축 히스토그램) — AggregateQuery 와 용도가 다르다.
const HISTOGRAM_QUERY_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['axis_id', 'histogram_bins'],
  properties: {
    axis_id: { type: 'string' },
    histogram_bins: { type: ['integer', 'null'] },
  },
}

// §7 ListGridsQuery — build_table 의 격자별(행 단위) 경로. AggregateQuery 와 용도가 달라 별도
// 타입이다(§7 "묶지 않는다"). sort[].nulls 는 "last"|"first"|null 세 값만 허용하는 스칼라라
// enum 에 null 을 값 자체로 넣는다(이 파일의 다른 nullable 패턴 — type 배열에 "null" 추가 —
// 은 배열·객체용이라 스칼라 enum 에는 이 방식이 더 자연스럽다).
const LIST_GRIDS_QUERY_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['population', 'filter', 'columns', 'sort', 'limit'],
  properties: {
    population: { enum: ['analysis_target', 'in_daegu', 'all'] },
    filter: AGGREGATE_FILTER_SCHEMA,
    columns: { type: 'array', minItems: 1, items: { type: 'string' } },
    sort: {
      type: ['array', 'null'],
      items: {
        type: 'object', additionalProperties: false, required: ['field', 'direction', 'nulls'],
        properties: {
          field: { type: 'string' },
          direction: { enum: ['asc', 'desc'] },
          nulls: { enum: ['last', 'first', null] },
        },
      },
    },
    limit: { type: ['integer', 'null'] },
  },
}

// §6 chart.x/y/series 의 {field, label, unit?} 모양 — unit 이 있는 y 와 없는 x 를 따로 둔다.
const CHART_AXIS_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['field', 'label'],
  properties: { field: { type: 'string' }, label: { type: 'string' } },
}
const CHART_Y_AXIS_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['field', 'label', 'unit'],
  properties: { field: { type: 'string' }, label: { type: 'string' }, unit: NULLABLE_STRING },
}
// series 는 §6 상 선택적(series?) — object|null 로 표현한다(이 파일에서 처음 쓰는 "nullable
// object" 패턴. NULLABLE_STRING/NULLABLE_STRING_ARRAY 와 같은 원리를 object 에 적용한 것).
const NULLABLE_CHART_SERIES_SCHEMA = {
  type: ['object', 'null'], additionalProperties: false, required: ['field', 'label'],
  properties: { field: { type: 'string' }, label: { type: 'string' } },
}

const AXIS_SPEC_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'name', 'op', 'a', 'b', 'population'],
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    op: { enum: ['ratio', 'difference', 'growth_rate'] },
    a: {
      type: 'object', additionalProperties: false, required: ['fields'],
      properties: { fields: { type: 'array', minItems: 1, items: { type: 'string' } } },
    },
    b: {
      type: 'object', additionalProperties: false, required: ['fields'],
      properties: { fields: { type: 'array', minItems: 1, items: { type: 'string' } } },
    },
    population: { enum: ['analysis_target', 'in_daegu'] },
  },
}

const SOURCE_REF_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['kind', 'ref', 'label'],
  properties: {
    kind: { enum: ['raw', 'generated'] },
    ref: { type: 'string' },
    label: { type: 'string' },
  },
}

const WARNING_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['level', 'text', 'evidence'],
  properties: {
    level: { enum: ['info', 'caution', 'high'] },
    text: { type: 'string' },
    evidence: { type: 'string' },
  },
}

// plan.schema.json 의 DataRequest 와 동형(§5 DataNeed.data_request?: DataRequest — 진짜 선택적).
// type 은 'object' 하나뿐이다 — null 은 안 되고, 필요 없으면 DataNeed 쪽에서 이 필드 자체를 뺀다.
const DATA_REQUEST_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['data', 'granularity', 'enables', 'where_to_find'],
  properties: {
    data: { type: 'string' },
    granularity: { type: 'string' },
    enables: { type: 'string' },
    where_to_find: { type: 'string' },
  },
}

const DATA_NEED_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  // substitute·data_request 는 required 에 없다 — plan.schema.json §5 의 `?` 그대로, 값이 없으면
  // null 로 채우지 말고 필드째 생략한다(위 파일 상단 주석 참고).
  required: ['id', 'need', 'fit', 'sources', 'reason', 'warnings', 'decision_required', 'default_decision'],
  properties: {
    id: { type: 'string' },
    need: { type: 'string' },
    fit: {
      enum: ['suitable', 'partial', 'substitute', 'unavailable'],
      description: 'suitable 이 아니면(partial/substitute/unavailable) 이 data_need 에 data_request 를 반드시 채운다(§5.1) — 비우면 검증 실패로 재제출해야 한다.',
    },
    sources: { type: 'array', items: SOURCE_REF_SCHEMA },
    reason: { type: 'string' },
    substitute: {
      type: 'object', additionalProperties: false,
      required: ['label', 'sources', 'caveat'],
      properties: {
        label: { type: 'string' },
        sources: { type: 'array', items: SOURCE_REF_SCHEMA },
        caveat: { type: 'string' },
      },
    },
    data_request: {
      ...DATA_REQUEST_SCHEMA,
      description: 'fit 이 suitable 이 아니면 필수(§5.1). "이런 데이터가 있으면 적합한 지표를 만들 수 있다"를 쓴다. fit:"suitable" 이면 이 필드 자체를 생략한다(null 로 채우지 않는다).',
    },
    warnings: { type: 'array', items: WARNING_SCHEMA },
    decision_required: { type: 'boolean' },
    default_decision: { enum: ['accept', 'use_substitute', 'exclude'] },
  },
}

const AXIS_PLAN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  // spec 은 required 에 없다 — plan.schema.json §5 의 `spec?: AxisSpec`(status="existing" 이면
  // 생략, "new" 면 필수— 이 조건부는 submit_plan.js 의 의미 검증이 강제한다. 여기 구조 스키마는
  // "있어도 되고 없어도 된다"만 말한다).
  // ⚠️ formula_display 는 여기(모델 입력 스키마)에는 일부러 없다(§7 [E], 2026-09-19) — 서버가
  // submit_plan.js 의 injectFormulaDisplay() 에서 항상 덮어쓰므로 모델이 값을 만들 필요가
  // 없다(출력 토큰 절약). 모델이 그래도 이 필드를 써 보내면 additionalProperties 위반이 되는데,
  // 다른 위반이 안 섞였으면 §7 A-1 의 자동 스트립 경로로 조용히 지워진다 — 거부되지 않는다.
  // plan.schema.json(최종 검증용, FE 가 받는 모양)은 여전히 formula_display 를 required 로
  // 둔다 — 서버 주입이 먼저 실행되고 나서 그 스키마로 검증하기 때문에 항상 채워져 있다.
  required: ['id', 'name', 'status', 'role', 'null_rule'],
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    status: { enum: ['existing', 'new'] },
    role: { enum: ['priority_tier', 'within_type_sort', 'typology', 'descriptive'] },
    spec: AXIS_SPEC_SCHEMA,
    null_rule: { type: 'string' },
  },
}

const DELIVERABLE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'kind', 'title', 'purpose'],
  properties: {
    id: { type: 'string' },
    kind: { enum: ['report', 'chart', 'map', 'table', 'axis'] },
    title: { type: 'string' },
    purpose: { type: 'string' },
  },
}

const NEW_ASSET_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'kind', 'name', 'description', 'from'],
  properties: {
    id: { type: 'string' },
    kind: { enum: ['axis', 'dataset'] },
    name: { type: 'string' },
    description: { type: 'string' },
    from: { type: 'array', items: { type: 'string' } },
  },
}

const PLAN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'schema_version', 'query', 'in_scope', 'understanding', 'assumptions',
    'data_needs', 'axes', 'deliverables', 'new_assets', 'out_of_scope',
    'execution_steps', 'caveat_summary',
  ],
  properties: {
    schema_version: { const: 'plan.v1' },
    query: { type: 'string' },
    in_scope: { type: 'boolean' },
    understanding: {
      type: 'object', additionalProperties: false,
      required: ['summary', 'goal', 'region', 'spatial_unit', 'target_rule', 'time_basis'],
      properties: {
        summary: { type: 'string' }, goal: { type: 'string' }, region: { type: 'string' },
        spatial_unit: { type: 'string' }, target_rule: { type: 'string' }, time_basis: { type: 'string' },
      },
    },
    assumptions: { type: 'array', items: { type: 'string' } },
    data_needs: { type: 'array', items: DATA_NEED_SCHEMA },
    axes: { type: 'array', items: AXIS_PLAN_SCHEMA },
    deliverables: { type: 'array', items: DELIVERABLE_SCHEMA },
    new_assets: { type: 'array', items: NEW_ASSET_SCHEMA },
    out_of_scope: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['request', 'reason'],
        properties: { request: { type: 'string' }, reason: { type: 'string' } },
      },
    },
    execution_steps: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['id', 'label'],
        properties: { id: { type: 'string' }, label: { type: 'string' } },
      },
    },
    caveat_summary: { type: 'string' },
  },
}

// ---------- 도구 정의 (§7) ----------

export const TOOL_DEFINITIONS = {
  get_data_inventory: {
    name: 'get_data_inventory',
    description: '보유·생성 자료 목록을 조회한다. scope="generated" 를 먼저, "raw" 를 나중에 부른다.',
    strict: true,
    input_schema: {
      type: 'object', additionalProperties: false, required: ['scope', 'search'],
      properties: {
        scope: { enum: ['raw', 'generated', 'all'] },
        search: NULLABLE_STRING,
      },
    },
  },
  get_field_catalog: {
    name: 'get_field_catalog',
    description: '필드 하나하나의 정의·단위·null 의미·주의사항을 조회한다. fields 를 안 주면 전체를 돌려준다.',
    strict: true,
    input_schema: {
      type: 'object', additionalProperties: false, required: ['fields'],
      properties: { fields: NULLABLE_STRING_ARRAY },
    },
  },
  get_data_limitations: {
    name: 'get_data_limitations',
    description: '알려진 데이터 한계 목록을 조회한다(유동인구 없음, SGIS 마스킹 등). topics 를 안 주면 전체를 돌려준다.',
    strict: true,
    input_schema: {
      type: 'object', additionalProperties: false, required: ['topics'],
      properties: { topics: NULLABLE_STRING_ARRAY },
    },
  },
  aggregate_grids: {
    name: 'aggregate_grids',
    description: '분석 대상 격자를 필터·그룹별로 집계한다. 숫자가 필요하면 반드시 이 도구를 쓴다. 격자를 한 줄씩 보려면 이 도구가 아니라 build_table(ListGridsQuery) 을 쓴다.',
    strict: true,
    input_schema: AGGREGATE_QUERY_SCHEMA,
  },
  compute_axis: {
    name: 'compute_axis',
    description: '새 축(ratio/difference/growth_rate 단일 연산)을 계산한다. plan 단계에서는 사용자 선택에 필요한 미리보기로만 쓴다.',
    strict: true,
    input_schema: AXIS_SPEC_SCHEMA,
  },
  // ⚠️ build_chart·build_map·build_table 실측(2026-09-18 live execute 1차 시도, 400):
  // "tools.3.custom: For 'object' type, additionalProperties must be explicitly set to false" —
  // query/layer/x/y/series 가 그냥 {type:"object"}였다(모든 object 노드에 additionalProperties
  // 필요, 파일 상단 주석이 이미 이 규칙을 알고 있었는데 이 세 도구만 빠뜨렸었다).
  // ⚠️ strict:true 로 고치려고 query/layer 를 oneOf(AggregateQuery | 축 히스토그램, builtin
  // 레이어 | axis 레이어)로 표현했더니, count_tokens 사전 점검(scripts/check-tool-schemas.mjs)이
  // **"Schema type 'oneOf' is not supported"** 로 즉시 거부했다(2026-09-18) — Anthropic strict
  // 도구 스키마는 oneOf 자체를 안 받는다(과금 없는 조회에서 잡아냈다, 실제 생성 요청 전). query/
  // layer 는 진짜 합집합이라 oneOf 없이 한 스키마로 못 담는다 — submit_plan 과 같은 근거로
  // strict:false 로 뺀다(§7 "다른 도구를 strict 에서 빼려면 같은 근거(재현 기록)가 있어야
  // 한다" — 이게 그 재현 기록). 아래 스키마(oneOf 포함)는 강제되진 않지만 모델이 읽는 문서로는
  // 유효해 그대로 둔다 — 실제 강제는 executeTool 의 validateToolInput() 이 ajv 로 한다(아래
  // dispatcher, web/ai/tools/validate_tool_input.js).
  build_chart: {
    name: 'build_chart',
    description: '(execute 전용) 그래프 결과물을 만든다. plan 단계에서는 호출하지 않는다. ' +
      '⚠️ type:"histogram" 은 x 를 반드시 {field:"label", label:...} 로 쓴다 — 서버가 하위 1%· ' +
      '상위 1% 값을 별도 칸("하위 1% (N격자)")으로 묶어서 그 칸엔 bin_start/bin_end 가 없다(모든 ' +
      '칸에 공통으로 있는 건 label 뿐). y 는 {field:"count", label:..., unit:"격자"} 를 쓴다. ' +
      '결과의 below_p1_count/above_p99_count 가 0 이면 그 칸 자체가 없는 것이다 — 보고서에 이 ' +
      '수를 언급하려면(예: "하위 1% N격자") 이 값을 그대로 쓴다(지어내지 않는다).',
    strict: false,
    input_schema: {
      type: 'object', additionalProperties: false, required: ['title', 'type', 'query', 'x', 'y', 'series'],
      properties: {
        title: { type: 'string' },
        type: { enum: ['bar', 'stacked_bar', 'line', 'histogram'] },
        query: { oneOf: [AGGREGATE_QUERY_SCHEMA, HISTOGRAM_QUERY_SCHEMA] },
        x: CHART_AXIS_SCHEMA,
        y: CHART_Y_AXIS_SCHEMA,
        series: NULLABLE_CHART_SERIES_SCHEMA,
      },
    },
  },
  build_map: {
    name: 'build_map',
    description: '(execute 전용) 지도 레이어 결과물을 만든다. plan 단계에서는 호출하지 않는다.',
    strict: false, // build_chart 와 같은 이유(layer 의 oneOf) — 위 build_chart 주석 참고
    input_schema: {
      type: 'object', additionalProperties: false, required: ['title', 'layer'],
      properties: {
        title: { type: 'string' },
        layer: {
          oneOf: [
            {
              type: 'object', additionalProperties: false, required: ['type', 'id'],
              properties: { type: { const: 'builtin' }, id: { enum: ['overview', 'type', 'axis1', 'axis3', 'axis4', 'rate'] } },
            },
            {
              type: 'object', additionalProperties: false, required: ['type', 'axis_id'],
              properties: { type: { const: 'axis' }, axis_id: { type: 'string' } },
            },
          ],
        },
      },
    },
  },
  build_table: {
    name: 'build_table',
    description: '(execute 전용) 표 결과물을 만든다. 격자 한 줄씩(ListGridsQuery) 또는 그룹 집계(AggregateQuery) 둘 다 가능. plan 단계에서는 호출하지 않는다.',
    strict: false, // build_chart 와 같은 이유(query 의 oneOf) — 위 build_chart 주석 참고
    input_schema: {
      type: 'object', additionalProperties: false, required: ['title', 'query', 'download_name'],
      properties: {
        title: { type: 'string' },
        query: { oneOf: [LIST_GRIDS_QUERY_SCHEMA, AGGREGATE_QUERY_SCHEMA] },
        download_name: { type: 'string' },
      },
    },
  },
  submit_plan: {
    name: 'submit_plan',
    description: 'plan 단계 마지막에 계획을 제출한다. 검증에 실패하면 오류를 돌려받아 다시 제출해야 한다. ' +
      '⚠️ data_needs[].fit 이 "suitable" 이 아닌 항목(partial/substitute/unavailable)은 반드시 ' +
      'data_request 를 채워야 한다(§5.1) — 이걸 빠뜨리는 것이 재제출의 흔한 원인이다. 제출 전에 ' +
      'data_needs 를 훑어 fit≠suitable 인데 data_request 가 없는 항목이 없는지 확인할 것. ' +
      '⚠️ data_needs[] 항목은 아래 필드만 쓴다 — id, need, fit, sources, reason, warnings, ' +
      'decision_required, default_decision, (해당할 때만) substitute, data_request. 이 목록에 ' +
      '없는 필드는 절대 추가하지 않는다(실제로 warnings_note·decision_note 같은 이름을 지어낸 ' +
      '사례가 반복됐다) — 정의에 없는 필드만 있으면 서버가 조용히 지우고 통과시키지만, 다른 ' +
      '오류가 하나라도 섞이면 plan 전체가 거부되어 재제출해야 한다. 설명을 더 쓰고 싶으면 필드를 ' +
      '지어내지 말고 이미 있는 자리에 쓴다: 판정 이유·결정(default_decision)을 고른 이유는 모두 ' +
      'reason 에, 항목별 경고는 warnings[].text(필요하면 항목을 하나 더 추가), 대체 지표 설명은 ' +
      'substitute.caveat.',
    // ⚠️ strict:false — §7 은 "모든 도구는 strict:true"라고 하지만, 실측(2026-09-16 live 1차
    // 실행)에서 Plan 전체를 strict 로 걸면 API 가 "The compiled grammar is too large" 400 을
    // 낸다(이 스키마 하나만 non-strict 로 바꾸면 해소됨 — 아래 재현 기록). 실제 구조 검증은
    // 애초에 submit_plan.js 의 손으로 짠 검사가 한다(스키마가 아니라)고 설계했으므로, strict
    // 를 꺼도 정확성이 새지 않는다 — 이 도구만 예외로 둔다.
    strict: false,
    input_schema: {
      type: 'object', additionalProperties: false, required: ['plan'],
      properties: { plan: PLAN_SCHEMA },
    },
  },
  submit_report: {
    name: 'submit_report',
    description: '(execute 전용) execute 단계 마지막에 보고서를 제출한다. plan 단계에서는 호출하지 않는다.',
    strict: true,
    input_schema: {
      type: 'object', additionalProperties: false, required: ['title', 'markdown', 'facts'],
      properties: {
        title: { type: 'string' },
        markdown: { type: 'string' },
        facts: {
          type: 'array',
          items: {
            type: 'object', additionalProperties: false,
            required: ['id', 'label', 'value', 'unit', 'source_call_id'],
            properties: {
              id: { type: 'string' }, label: { type: 'string' },
              value: { type: ['number', 'string', 'null'] },
              unit: NULLABLE_STRING, source_call_id: { type: 'string' },
            },
          },
        },
      },
    },
  },
}

const PLAN_PHASE_TOOL_NAMES = [
  'get_data_inventory', 'get_field_catalog', 'get_data_limitations',
  'aggregate_grids', 'compute_axis', 'submit_plan',
]

// §7 도구 표: get_data_inventory·get_data_limitations·submit_plan 은 plan 전용이라 뺀다.
// get_field_catalog·aggregate_grids·compute_axis 는 plan·execute 겸용이라 양쪽에 다 있다.
const EXECUTE_PHASE_TOOL_NAMES = [
  'get_field_catalog', 'aggregate_grids', 'compute_axis',
  'build_chart', 'build_map', 'build_table', 'submit_report',
]

// 마지막 도구 정의에 cache_control 을 붙여 tools 배열 전체가 프롬프트 캐시에 잡히게 한다
// (§10.1 "요청마다 바이트가 같게" + Anthropic 캐시 브레이크포인트 규칙).
function withCacheControl(names) {
  const defs = names.map((name) => TOOL_DEFINITIONS[name])
  const last = defs[defs.length - 1]
  defs[defs.length - 1] = { ...last, cache_control: { type: 'ephemeral' } }
  return defs
}

export const PLAN_TOOL_DEFINITIONS = withCacheControl(PLAN_PHASE_TOOL_NAMES)
export const EXECUTE_TOOL_DEFINITIONS = withCacheControl(EXECUTE_PHASE_TOOL_NAMES)

// ---------- status 라벨 (§4.3) ----------

const LABELS = {
  get_field_catalog: '데이터 사전 확인',
  get_data_limitations: '데이터 한계 확인',
  aggregate_grids: '격자 집계',
  compute_axis: '새 축 계산',
  build_chart: '그래프 생성',
  build_map: '지도 레이어 준비',
  build_table: '표 생성',
  submit_plan: '계획 정리',
  submit_report: '보고서 작성',
}

// get_data_inventory 는 scope 에 따라 라벨이 갈린다(§7) — "생성 자료 확인" → "보유 자료 확인" 순서.
export function labelOf(name, input) {
  if (name === 'get_data_inventory') {
    if (input?.scope === 'raw') return '보유 자료 확인'
    if (input?.scope === 'generated') return '생성 자료 확인'
    return '자료 확인'
  }
  return LABELS[name] ?? name
}

const BATCH_NOUN = {
  get_data_inventory: '자료 조회',
  get_field_catalog: '필드 조회',
  get_data_limitations: '한계 조회',
  aggregate_grids: '집계',
  compute_axis: '새 축',
  build_chart: '그래프',
  build_map: '지도 레이어',
  build_table: '표',
  submit_report: '보고서',
}

// 같은 어시스턴트 턴에서 같은 도구를 여러 번 부른 경우(§4.3 status 묶음 규칙)의 detail.
export function batchedDetail(name, count, errorCount) {
  const noun = BATCH_NOUN[name] ?? '처리'
  const base = `${noun} ${count}개`
  return errorCount ? `${base} (실패 ${errorCount}건)` : base
}

// ---------- 실행 디스패처 ----------
// 반환 모양: { content: string(짧은 JSON), detail: string, state: "done"|"warn"|"error",
//            terminate?: true, payload?: any }
// content 는 §7 "결과는 짧은 JSON 문자열로 돌려준다"를 그대로 지킨다 — 행 전체·격자 전체는
// 절대 여기 담지 않는다(artifact 로만 간다).

// §7 미결 ① 진단용 — submit_plan 의 구조 검증이 실패했을 때("plan 이 없음"·"(root) must be
// object" 류) 원인을 좁히기 위해 찍는다. 가설 3개: 1) 모델이 plan 전체를 문자열로 감싸 보냄
// (input.plan 이 string) 2) max_tokens 에 걸려 출력이 잘림(turnMeta.stopReason==="max_tokens")
// 3) {plan:{...}} 래핑을 이해 못 함(input 최상위 키에 "plan" 이 없고 Plan 필드가 바로 옴).
function logSubmitPlanStructureFailure(input, turnMeta) {
  const plan = input?.plan
  console.error('[jungcheck-ai] submit_plan 구조 검증 실패 진단:')
  console.error(`  typeof input.plan = ${typeof plan}`)
  console.error(`  Array.isArray(input.plan) = ${Array.isArray(plan)}`)
  console.error(`  input 최상위 키 = ${JSON.stringify(Object.keys(input ?? {}))}`)
  if (typeof plan === 'string') {
    console.error(`  input.plan 앞 200자 = ${JSON.stringify(plan.slice(0, 200))}`)
    console.error(`  input.plan 뒤 200자 = ${JSON.stringify(plan.slice(-200))}`)
  }
  console.error(`  turn.stop_reason = ${turnMeta?.stopReason ?? '(알 수 없음)'}`)
  console.error(`  turn.output_tokens = ${turnMeta?.outputTokens ?? '(알 수 없음)'}`)
  if (turnMeta?.stopReason === 'max_tokens') {
    console.error('  ⚠️ max_tokens 에 걸려 출력이 잘렸을 가능성이 높음 — PLAN_MAX_TOKENS 상향 검토 대상')
  }
}

// §1(execute) artifact id 생성: build_chart/build_map/build_table 의 입력 스키마에는 id 필드가
// 없다(§7 표 참고) — plan.deliverables[] 의 id 와 기계적으로 연결할 방법이 계약에 없다(모델이
// 어느 deliverable 에 대응하는 호출인지 알려주지 않는다). fixture(`web/src/ai/fixtures/
// execute.representative.json`)의 `chart_rate`·`table_candidates` 같은 이름은 사람이 고른
// 의미 있는 슬러그로 보이고, 지금 도구 입력에서 기계적으로 재현할 수 없다 — 그래서 각 tool_use
// 호출의 고유 id(Claude 가 보장하는 값)를 붙여 **항상 유일하고 그 호출로 추적 가능한** id 를
// 쓴다. compute_axis 만 예외 — AxisSpec.id 가 이미 plan.axes[]/new_assets[] 와 자연히 일치하는
// 안정적 식별자라 그대로 쓴다(아래 compute_axis case).
function makeArtifactId(kind, toolUseId) {
  return `${kind}_${toolUseId ?? Math.random().toString(36).slice(2, 10)}`
}

// artifact.schema.json 으로 검증한 뒤 ctx.artifacts 에 쌓고, execute 실행 중(ctx.emit 이 있을
// 때)이면 `artifact` SSE 이벤트로도 낸다. plan 단계의 compute_axis 미리보기(ctx.emit 없음)는
// 이 함수를 타지 않는다 — plan 은 결과물을 만들지 않는다(§10.4).
function emitArtifact(ctx, artifact) {
  // JSON 왕복으로 undefined 값 키를 지운다(예: build_chart 가 series 없이 만들면
  // {series: undefined} 키가 그대로 남는데, 실제 SSE 전송(JSON.stringify)에서는 사라질
  // 값이다 — 검증도 실제로 나갈 모양 그대로 해야 한다).
  const normalized = JSON.parse(JSON.stringify(artifact))
  validateArtifact(normalized)
  ctx.artifacts?.push(normalized)
  ctx.emit?.({ type: 'artifact', artifact: normalized })
}

// §1(2026-09-19): build_chart/build_map/build_table 는 strict:false 라(oneOf 미지원, 위 도구
// 정의의 build_chart 주석 참고) 생성 시점에 입력이 강제되지 않는다 — 여기서 손으로 검증한다.
// 실패하면 던진다: 다른 build_* 도구들도 이미 잘못된 입력에 throw 로 반응해 왔고(예:
// buildMap 의 "알 수 없는 builtin 레이어"), loop.js 가 이걸 잡아 tool_result 를
// is_error:true 로 모델에 돌려준다 — 모델이 보고 고쳐서 다시 부를 수 있다.
function assertValidToolInput(name, input) {
  const { ok, errors } = validateToolInput(name, TOOL_DEFINITIONS[name].input_schema, input)
  if (!ok) {
    throw new Error(`${name} 입력이 스키마를 위반함: ${errors.join('; ')}`)
  }
}

function executeToolInner(name, input, ctx, turnMeta, toolUseId) {
  switch (name) {
    case 'get_data_inventory': {
      const out = getDataInventory(input, { savedAssets: ctx.savedAssets })
      const parts = []
      if (out.generated) parts.push(`생성 자료 ${out.generated.length}개`)
      if (out.raw) parts.push(`원본 파일 ${out.raw.total_file_count}개`)
      return { content: JSON.stringify(out), detail: parts.join(' · ') || '조회 완료', state: 'done' }
    }
    case 'get_field_catalog': {
      const out = getFieldCatalog(input)
      const n = Object.keys(out.fields).length
      const notFound = out.not_found?.length ?? 0
      return {
        content: JSON.stringify(out),
        detail: notFound ? `필드 ${n}개 확인 · 확인 안 됨 ${notFound}개` : `필드 ${n}개 확인`,
        state: notFound ? 'warn' : 'done',
      }
    }
    case 'get_data_limitations': {
      const out = getDataLimitations(input)
      const anyNotInfo = out.items.some((i) => i.warning_level !== 'info')
      return {
        content: JSON.stringify(out),
        detail: `한계 항목 ${out.items.length}개 확인`,
        state: anyNotInfo ? 'warn' : 'done',
      }
    }
    case 'aggregate_grids': {
      const out = aggregateGrids(input)
      return {
        content: JSON.stringify(out),
        detail: `분석 대상 ${out.n_rows_used}격자 · 그룹 ${out.rows.length}개`,
        state: 'done',
      }
    }
    case 'compute_axis': {
      const out = computeAxis(input)
      // §7[D]/[D-2](2026-09-19, FE 피드백 반영): format(percent|number)은 이제 절대 비우지
      // 않는다 — FE 가 "format 이 없으면 범례가 소수로 나온다"고 확인했다. axis1~4(기존 축)는
      // axis_formula.js 의 EXISTING_AXIS_FORMULAS 처럼 서버 고정값을 쓰고(단위 비교 로직을
      // 아예 안 탄다), 새 축은 여전히 growth_rate=percent·difference=number·ratio=단위 비교로
      // 기계적으로 정하되, 그래도 판정이 안 되면(단위 정보 부족 등) **number 로 대체한다** —
      // 이때는 서버 콘솔에만 로그를 남기고 SSE·화면에는 아무 표시도 안 한다(값 자체는 유효한
      // number 라 사용자에게 "문제 있음"으로 보일 경고를 낼 필요가 없다는 판단).
      const axisPlan = ctx.plan?.axes?.find((a) => a.id === input.id)
      const format = resolveAxisFormat(axisPlan, input, loadCatalog(), (reason) => {
        console.warn(`[jungcheck-ai] compute_axis: format 기계적 판정 불가(id=${input.id}) — number 로 대체. 사유: ${reason}`)
      })
      // §4(2026-09-20, FE 합의): unit 은 선택 필드다 — 기존 축 중 axis1(수요 구조)에만
      // "배"를 붙인다(axis_format.js 의 EXISTING_AXIS_UNITS). 새 축·다른 기존 축은 undefined —
      // "다른 축은 unit 을 보내지 마"(FE 표시 규칙이 소수 첫째 자리라 원/㎡ 같은 값엔 안 맞다).
      const unit = resolveAxisUnit(axisPlan)
      // axis artifact 뿐 아니라 ctx.axisValues 에도 같이 저장해야 한다 — build_map.js 가
      // type:"axis" 레이어를 만들 때 이 축을 다시 찾아 layer.format/unit 을 채우는데(§7 [C]),
      // 예전엔 values 만 저장해 format 이 항상 undefined 였다(2026-09-19 발견, live execute 2차
      // 녹화엔 axis 타입 map 이 없어서 안 드러났던 잠재 버그 — docs/AI_PART_STATUS.md §7 [C] 참고).
      ctx.axisValues?.set(input.id, { values: out.artifact.values, format, unit })
      // plan 단계 미리보기(§10.4 "plan 에서는 compute_axis 미리보기만 허용, artifact 는 안 만듦")
      // 는 ctx.emit 이 없다 — execute 실행 중일 때만 kind:"axis" artifact 를 조립해 낸다(§6
      // "compute_axis로 만든 축은 반드시 kind:axis artifact로 한 번 보내 정의·분포·결측을
      // 확인할 수 있게 한다"). null_rule·save 는 AxisSpec 에 없는 필드라 — 같은 id 로 이미
      // 승인된 plan.axes[]/plan.new_assets[] 에서 찾아 채운다(ctx.plan, execute 라우트가 채워
      // 넣는다).
      if (ctx.emit) {
        const newAsset = ctx.plan?.new_assets?.find((a) => a.id === input.id)
        if (!newAsset) {
          throw new Error(`compute_axis: plan.new_assets 에 id="${input.id}" 가 없어 save 정보를 채울 수 없음(§6 axis artifact 의 save 는 필수)`)
        }
        // §7 [E]: formula_display 는 plan.axes[] 에 이미 있는 값을 그대로 믿지 않고 여기서도
        // axis_formula.js 의 같은 함수로 다시 계산한다 — submit_plan.js 의 injectFormulaDisplay
        // 가 plan 제출 시점에 이미 채워 두지만, "계획서와 결과물이 같은 함수를 쓴다"를 ctx.plan
        // 이 어떤 경로로 여기 왔는지와 무관하게 구조적으로 보장하기 위해서다. axisPlan 이 없으면
        // (이론상 새 축이면 plan.axes 에도 있어야 하지만 방어적으로) input(AxisSpec) 자체를
        // status:"new" 축으로 취급해 계산한다.
        const formulaDisplay = resolveFormulaDisplay(axisPlan ?? { id: input.id, status: 'new', spec: input }, loadCatalog())
        const artifact = {
          schema_version: 'artifact.v1',
          id: input.id,
          kind: 'axis',
          title: axisPlan?.name ?? input.name,
          spec: input,
          formula_display: formulaDisplay,
          null_rule: axisPlan?.null_rule ?? '입력 결측 또는 분모 0 이면 null',
          format,
          ...(unit ? { unit } : {}),
          // §6 axis artifact 의 stats 는 {n, n_null, null_reasons, quantiles} 뿐이다 —
          // compute_axis 의 result 에 있는 axis_id 는 artifact 쪽 스키마엔 없다(artifact 자체의
          // 최상위 id 가 이미 축 id 다), 그대로 스프레드하면 안 된다.
          stats: { n: out.result.n, n_null: out.result.n_null, null_reasons: out.result.null_reasons, quantiles: out.result.quantiles },
          values: out.artifact.values,
          notes: [],
          save: { asset_id: newAsset.id, kind: newAsset.kind, name: newAsset.name, description: newAsset.description },
        }
        emitArtifact(ctx, artifact)
      }
      // §7[D-2]: format 판정 불가로 number 를 대체한 경우는 위에서 console.warn 으로만 남기고
      // 여기 SSE 로 나가는 detail/state 에는 반영하지 않는다(값 자체는 유효한 number 다).
      return {
        content: JSON.stringify(out.result),
        detail: `값 있음 ${out.result.n} · 값 없음 ${out.result.n_null}격자`,
        state: out.result.n_null > 0 ? 'warn' : 'done',
      }
    }
    case 'build_chart': {
      assertValidToolInput('build_chart', input)
      const out = buildChart(input, ctx)
      // build_chart.js 는 source.call_id 를 모른다(그 모듈은 tool_use.id 를 안 받는다) —
      // 여기서 채운다. §6 source: {tool, call_id, input} 의 call_id 필수.
      const artifact = {
        schema_version: 'artifact.v1', id: makeArtifactId('chart', toolUseId), kind: 'chart', ...out.artifact,
        source: { ...out.artifact.source, call_id: toolUseId },
      }
      emitArtifact(ctx, artifact)
      return { content: JSON.stringify(out.result), detail: `데이터 포인트 ${out.result.n_points}개`, state: 'done' }
    }
    case 'build_map': {
      assertValidToolInput('build_map', input)
      const out = buildMap(input, ctx)
      const artifact = { schema_version: 'artifact.v1', id: makeArtifactId('map', toolUseId), kind: 'map', ...out.artifact }
      emitArtifact(ctx, artifact)
      const layerDetail = input.layer?.type === 'builtin' ? `레이어: ${input.layer.id}` : '축 레이어 준비'
      return { content: JSON.stringify(out.result), detail: layerDetail, state: 'done' }
    }
    case 'build_table': {
      assertValidToolInput('build_table', input)
      const out = buildTable(input, ctx)
      const artifact = { schema_version: 'artifact.v1', id: makeArtifactId('table', toolUseId), kind: 'table', ...out.artifact }
      emitArtifact(ctx, artifact)
      const warnCount = out.result.warnings?.length ?? 0
      return {
        content: JSON.stringify(out.result),
        detail: warnCount ? `${out.result.n_rows}행 · 반올림 후 0이 되는 열 ${warnCount}개` : `${out.result.n_rows}행`,
        state: warnCount ? 'warn' : 'done',
      }
    }
    case 'submit_plan': {
      // 최초 1회 + 재제출 최대 2회 = 총 3회까지 허용(§5, §10.4 "재제출시키거나(최대 2회)").
      const MAX_ATTEMPTS = 3

      // "소요 시간" = 이 시도의 tool_use 가 도착하기까지 모델이 쓴 시간(생성+네트워크). 직전
      // 체크포인트(런 시작, 또는 직전 시도의 처리 완료 시각)부터 지금까지를 잰다 — 두 체크포인트
      // 사이에 모델 쪽 작업 말고는(직전 도구 실행은 거의 즉시 끝난다) 시간이 나갈 곳이 없다.
      const now = Date.now()
      const checkpoint = ctx.submitPlanLastCheckpoint ?? ctx.runStartedAt ?? now
      const elapsedMs = now - checkpoint
      ctx.submitPlanLastCheckpoint = now

      const { ok, errors, rawErrors = [], source, plan: cleanedPlan, stripped } = submitPlan(input, { allowStrip: true })

      // §7 A-1(AI_HANDOFF.md §5 예외): 정의 안 된 필드만 있어 서버가 조용히 지우고 통과시킨
      // 경우는 "재제출"이 아니다 — 시도 횟수에 넣지 않는다. 지운 내용은 서버 콘솔·녹화 파일
      // 최상위 stripped_fields 에만 남긴다(SSE·화면에는 절대 안 나간다 — 아래 return 의
      // content/detail 에 stripped 관련 문구를 넣지 않는 이유).
      const isTransparentStrip = ok && Array.isArray(stripped) && stripped.length > 0
      if (!isTransparentStrip) {
        ctx.submitPlanAttempts = (ctx.submitPlanAttempts ?? 0) + 1
      }
      const attempt = ctx.submitPlanAttempts ?? 0

      if (isTransparentStrip) {
        console.log(`[jungcheck-ai] submit_plan: 정의 안 된 필드 ${stripped.length}건 자동 제거 후 통과 (재제출 횟수 미포함)`)
        for (const s of stripped) {
          console.log(`  → 제거됨: path=${s.path} value(앞 300자)=${s.value}`)
        }
        ctx.strippedFields = ctx.strippedFields ?? []
        ctx.strippedFields.push(...stripped)
      }

      // 개발용 로그 — SSE 로는 내보내지 않는다. 실패 원인(구조 vs 의미, 정확히 어느 필드)과
      // 재작성에 걸린 시간을 모아야 §5 재제출 흐름을 튜닝할 수 있다.
      if (ok) {
        console.log(`[jungcheck-ai] submit_plan 시도 ${attempt}/${MAX_ATTEMPTS} 통과 (${elapsedMs}ms)`)
      } else {
        console.error(`[jungcheck-ai] submit_plan 시도 ${attempt}/${MAX_ATTEMPTS} 실패 (${elapsedMs}ms, ${source} 검증, 오류 ${rawErrors.length}건)`)
        for (const e of rawErrors) {
          console.error(`  instancePath=${e.instancePath} schemaPath=${e.schemaPath} message="${e.message}" params=${JSON.stringify(e.params)}`)
          // §7 A-1(2026-09-18 후속): additionalProperties 위반은 여전히 거부한다(전체를
          // 자동 통과시키는 건 AI_HANDOFF.md §5 검증 조항과 충돌 — docs/AI_PART_STATUS.md
          // §7 참고, 적용 안 함). 다만 "무슨 값이었는지"는 이번엔 복구해 남긴다(지난 세션의
          // warnings_note 사고 때는 필드 이름만 로그에 남고 값은 못 봤다).
          if (e.rejectedFieldPreview) {
            console.error(`  → 거부된 필드 미리보기: path=${e.rejectedFieldPreview.path} name=${e.rejectedFieldPreview.name} value(앞 300자)=${e.rejectedFieldPreview.value}`)
            ctx.extraFieldSightings = ctx.extraFieldSightings ?? []
            ctx.extraFieldSightings.push({ attempt, outcome: 'rejected', ...e.rejectedFieldPreview })
          }
        }
        // source: "missing"(plan 자체가 없음/falsy) 또는 "structure"(ajv 구조 검증 실패, 예:
        // "(root) must be object") 일 때만 — "semantic" 은 구조는 멀쩡하고 필드 관계만 틀린
        // 것이라 아래 진단이 필요 없다.
        if (source === 'missing' || source === 'structure') {
          logSubmitPlanStructureFailure(input, turnMeta)
        }
      }

      if (ok) {
        // 스트립이 있었다면 cleanedPlan(정의 안 된 필드가 빠진 복제본)을 쓴다 — input.plan 을
        // 그대로 쓰면 지운 필드가 되살아나 이후 plan 이벤트·execute 재검증에 다시 나타난다.
        return {
          content: JSON.stringify({ ok: true }),
          detail: '계획 검증 통과',
          state: 'done',
          terminate: true,
          payload: { ok: true, plan: cleanedPlan ?? input.plan },
        }
      }
      const exhausted = ctx.submitPlanAttempts >= MAX_ATTEMPTS
      // 재작성 시간(실측 ~200초)의 대부분은 이미 맞는 필드까지 처음부터 다시 쓰는 데 나간다.
      // 어느 필드가 틀렸는지 사람이 읽을 문장으로 짚어준 다음, 그 필드만 고치라고 명시한다 —
      // 전체를 다시 쓰라는 뜻으로 읽힐 문구(예: "계획을 다시 제출하라"는 지시)를 섞지 않는다.
      const instruction = exhausted
        ? undefined
        : '전체 plan 을 처음부터 다시 쓰지 말 것. 위 errors 가 지적한 필드만 고치고, 나머지 필드는 방금 제출한 값 그대로 유지해 plan 객체 전체를 다시 제출하라.'
      return {
        content: JSON.stringify({ ok: false, errors, ...(instruction ? { instruction } : {}) }),
        detail: exhausted ? `검증 오류 ${errors.length}건 (재제출 한도 초과)` : `검증 오류 ${errors.length}건 — 수정 후 다시 제출 필요`,
        state: 'error',
        ...(exhausted ? { terminate: true, payload: { ok: false, errors } } : {}),
      }
    }
    case 'submit_report': {
      // §7[F](2026-09-20): 수치 대조 후보 풀을 이 실행의 모든 도구 결과(ctx.toolResultLog,
      // 아래 executeTool 래퍼가 채움) + DATA_FACTS 의 "확인 기준 수치"로 넓힌다 — submit_report.js
      // 상단 주석 참고. 화면에 보이는 artifact.facts(근거 수치 카드)는 여전히 input.facts 그대로다.
      const out = submitReport(input, { toolResultLog: ctx.toolResultLog, dataFactsText: DATA_FACTS })
      if (!out.ok) {
        return { content: JSON.stringify(out), detail: `보고서 형식 오류 ${out.errors.length}건`, state: 'error' }
      }
      // §7[F]: auxFacts(도구 결과·기준 수치)로 해소된 숫자의 출처를 서버 콘솔에만 남긴다 —
      // SSE·화면(근거 수치 카드)에는 절대 안 나간다(§7 A-1 stripped_fields 와 같은 원칙).
      if (out.matchedFromAux?.length) {
        console.log(`[jungcheck-ai] submit_report: 수치 대조 — facts 가 아니라 도구 결과/기준 수치로 해소된 숫자 ${out.matchedFromAux.length}개`)
        for (const m of out.matchedFromAux) console.log(`  → ${m.value} (${m.source})`)
      }
      const artifact = { schema_version: 'artifact.v1', id: 'report', kind: 'report', title: input.title, markdown: input.markdown, facts: input.facts }
      emitArtifact(ctx, artifact)
      const result = {
        content: JSON.stringify({ ok: true }),
        detail: '보고서 완료',
        state: 'done',
        terminate: true,
        payload: { ok: true },
      }
      // §6 "보고서 수치 대조": submit_report 자신의 status 줄을 done→warn 으로 되돌리지 않고
      // 새 step(id: "<submit_report 의 tool_use id>_facts")으로 낸다 — 도구 자체는 실제로
      // 성공했고, 실패한 것은 그 위의 내용 검사이기 때문이다(문제없으면 이 줄 자체를 안 낸다).
      // extraStatus 는 loop.js 가 읽는 일반 메커니즘이다(§10.3 주석 참고) — submit_report 전용
      // 분기를 loop.js 에 심지 않기 위해서다.
      if (out.unmatchedCount) {
        // out.warnings.length 는 쓰지 않는다 — 메시지 문자열 개수(항상 0~1)라 실제 숫자
        // 개수와 다르다(위 submit_report.js 주석, 2026-09-18 live execute 2차 시도 실측:
        // 실제 21개인데 이 필드를 쓰면 "1개"로 찍혔다). unmatchedCount 가 진짜 개수다.
        result.extraStatus = {
          suffix: '_facts',
          label: '보고서 수치 대조',
          state: 'warn',
          detail: `근거 수치에 없는 숫자 ${out.unmatchedCount}개`,
        }
      }
      return result
    }
    default:
      throw new Error(`알 수 없는 도구: ${name}`)
  }
}

// §7[F](2026-09-20): 이 실행(run)에서 실제로 호출된 모든 도구의 결과(content — 모델에게 가는
// tool_result 문자열, 조사용 도구 포함)를 ctx.toolResultLog 에 쌓는다 — submit_report 의
// 수치 대조가 이 로그를 facts 후보 풀로 함께 쓴다(submit_report.js 참고). 도구가 예외를
// 던지면(구조 오류 등) 여기까지 안 오고 그대로 전파된다(loop.js 가 catch) — 실패한 호출에는
// 대조에 쓸 만한 값이 없으므로 기록하지 않는다. plan·execute 는 매 요청마다 새 ctx 를 만드므로
// 다른 run 의 로그가 섞이지 않는다.
export function executeTool(name, input, ctx, turnMeta, toolUseId) {
  const outcome = executeToolInner(name, input, ctx, turnMeta, toolUseId)
  ctx.toolResultLog = ctx.toolResultLog ?? []
  ctx.toolResultLog.push({ tool: name, call_id: toolUseId, content: outcome.content })
  return outcome
}

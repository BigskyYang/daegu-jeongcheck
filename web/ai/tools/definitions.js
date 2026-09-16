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

import { getDataInventory } from './get_data_inventory.js'
import { getFieldCatalog } from './get_field_catalog.js'
import { getDataLimitations } from './get_data_limitations.js'
import { aggregateGrids } from './aggregate_grids.js'
import { computeAxis } from './compute_axis.js'
import { buildChart } from './build_chart.js'
import { buildMap } from './build_map.js'
import { buildTable } from './build_table.js'
import { submitPlan } from './submit_plan.js'
import { submitReport } from './submit_report.js'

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

const DATA_REQUEST_SCHEMA = {
  type: ['object', 'null'],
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
  required: ['id', 'need', 'fit', 'sources', 'reason', 'substitute', 'data_request', 'warnings', 'decision_required', 'default_decision'],
  properties: {
    id: { type: 'string' },
    need: { type: 'string' },
    fit: { enum: ['suitable', 'partial', 'substitute', 'unavailable'] },
    sources: { type: 'array', items: SOURCE_REF_SCHEMA },
    reason: { type: 'string' },
    substitute: {
      type: ['object', 'null'], additionalProperties: false,
      required: ['label', 'sources', 'caveat'],
      properties: {
        label: { type: 'string' },
        sources: { type: 'array', items: SOURCE_REF_SCHEMA },
        caveat: { type: 'string' },
      },
    },
    data_request: DATA_REQUEST_SCHEMA,
    warnings: { type: 'array', items: WARNING_SCHEMA },
    decision_required: { type: 'boolean' },
    default_decision: { enum: ['accept', 'use_substitute', 'exclude'] },
  },
}

const AXIS_PLAN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'name', 'status', 'role', 'formula_display', 'spec', 'null_rule'],
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
    status: { enum: ['existing', 'new'] },
    role: { enum: ['priority_tier', 'within_type_sort', 'typology', 'descriptive'] },
    formula_display: { type: 'string' },
    spec: { type: ['object', 'null'], ...AXIS_SPEC_SCHEMA },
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
    input_schema: {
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
    },
  },
  compute_axis: {
    name: 'compute_axis',
    description: '새 축(ratio/difference/growth_rate 단일 연산)을 계산한다. plan 단계에서는 사용자 선택에 필요한 미리보기로만 쓴다.',
    strict: true,
    input_schema: AXIS_SPEC_SCHEMA,
  },
  build_chart: {
    name: 'build_chart',
    description: '(execute 전용) 그래프 결과물을 만든다. plan 단계에서는 호출하지 않는다.',
    strict: true,
    input_schema: {
      type: 'object', additionalProperties: false, required: ['title', 'type', 'query', 'x', 'y', 'series'],
      properties: {
        title: { type: 'string' },
        type: { enum: ['bar', 'stacked_bar', 'line', 'histogram'] },
        query: {
          type: 'object',
          description: 'AggregateQuery 또는 {axis_id, histogram_bins}',
        },
        x: { type: 'object' },
        y: { type: 'object' },
        series: { type: ['object', 'null'] },
      },
    },
  },
  build_map: {
    name: 'build_map',
    description: '(execute 전용) 지도 레이어 결과물을 만든다. plan 단계에서는 호출하지 않는다.',
    strict: true,
    input_schema: {
      type: 'object', additionalProperties: false, required: ['title', 'layer'],
      properties: { title: { type: 'string' }, layer: { type: 'object' } },
    },
  },
  build_table: {
    name: 'build_table',
    description: '(execute 전용) 표 결과물을 만든다. 격자 한 줄씩(ListGridsQuery) 또는 그룹 집계(AggregateQuery) 둘 다 가능. plan 단계에서는 호출하지 않는다.',
    strict: true,
    input_schema: {
      type: 'object', additionalProperties: false, required: ['title', 'query', 'download_name'],
      properties: { title: { type: 'string' }, query: { type: 'object' }, download_name: { type: 'string' } },
    },
  },
  submit_plan: {
    name: 'submit_plan',
    description: 'plan 단계 마지막에 계획을 제출한다. 검증에 실패하면 오류를 돌려받아 다시 제출해야 한다.',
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

// 마지막 도구 정의에 cache_control 을 붙여 tools 배열 전체가 프롬프트 캐시에 잡히게 한다
// (§10.1 "요청마다 바이트가 같게" + Anthropic 캐시 브레이크포인트 규칙).
function withCacheControl(names) {
  const defs = names.map((name) => TOOL_DEFINITIONS[name])
  const last = defs[defs.length - 1]
  defs[defs.length - 1] = { ...last, cache_control: { type: 'ephemeral' } }
  return defs
}

export const PLAN_TOOL_DEFINITIONS = withCacheControl(PLAN_PHASE_TOOL_NAMES)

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

export function executeTool(name, input, ctx) {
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
      ctx.axisValues?.set(input.id, { values: out.artifact.values })
      return {
        content: JSON.stringify(out.result),
        detail: `값 있음 ${out.result.n} · 값 없음 ${out.result.n_null}격자`,
        state: out.result.n_null > 0 ? 'warn' : 'done',
      }
    }
    case 'build_chart': {
      const out = buildChart(input, ctx)
      ctx.artifacts?.push(out.artifact)
      return { content: JSON.stringify(out.result), detail: `데이터 포인트 ${out.result.n_points}개`, state: 'done' }
    }
    case 'build_map': {
      const out = buildMap(input, ctx)
      ctx.artifacts?.push(out.artifact)
      const layerDetail = input.layer?.type === 'builtin' ? `레이어: ${input.layer.id}` : '축 레이어 준비'
      return { content: JSON.stringify(out.result), detail: layerDetail, state: 'done' }
    }
    case 'build_table': {
      const out = buildTable(input, ctx)
      ctx.artifacts?.push(out.artifact)
      return { content: JSON.stringify(out.result), detail: `${out.result.n_rows}행`, state: 'done' }
    }
    case 'submit_plan': {
      // 최초 1회 + 재제출 최대 2회 = 총 3회까지 허용(§5, §10.4 "재제출시키거나(최대 2회)").
      const MAX_ATTEMPTS = 3
      ctx.submitPlanAttempts = (ctx.submitPlanAttempts ?? 0) + 1
      const { ok, errors } = submitPlan(input)
      if (ok) {
        return {
          content: JSON.stringify({ ok: true }),
          detail: '계획 검증 통과',
          state: 'done',
          terminate: true,
          payload: { ok: true, plan: input.plan },
        }
      }
      const exhausted = ctx.submitPlanAttempts >= MAX_ATTEMPTS
      return {
        content: JSON.stringify({ ok: false, errors }),
        detail: exhausted ? `검증 오류 ${errors.length}건 (재제출 한도 초과)` : `검증 오류 ${errors.length}건 — 수정 후 다시 제출 필요`,
        state: 'error',
        ...(exhausted ? { terminate: true, payload: { ok: false, errors } } : {}),
      }
    }
    case 'submit_report': {
      const out = submitReport(input)
      if (!out.ok) {
        return { content: JSON.stringify(out), detail: `보고서 형식 오류 ${out.errors.length}건`, state: 'error' }
      }
      ctx.artifacts?.push({ schema_version: 'artifact.v1', id: 'report', kind: 'report', title: input.title, markdown: input.markdown, facts: input.facts })
      return {
        content: JSON.stringify({ ok: true }),
        detail: out.warnings.length ? `보고서 완료 · 수치 확인 경고 ${out.warnings.length}건` : '보고서 완료',
        state: out.warnings.length ? 'warn' : 'done',
        terminate: true,
        payload: { ok: true },
      }
    }
    default:
      throw new Error(`알 수 없는 도구: ${name}`)
  }
}

// mock/replay 용 AI 이벤트 fixture 생성기.
// docs/AI_HANDOFF.md §4~§6 계약 형식으로, 모든 숫자를 web/public/data/*.json 에서 계산한다.
// 손으로 숫자를 적지 않는다. 데이터가 바뀌면 다시 실행한다.
//
// 실행: node scripts/build-ai-fixtures.mjs   (web/ 에서)

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveFormulaDisplay } from '../ai/tools/axis_formula.js'

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..')
const DATA = join(WEB, 'public', 'data')
const OUT = join(WEB, 'src', 'ai', 'fixtures')

const read = (name) => JSON.parse(readFileSync(join(DATA, name), 'utf-8'))
const meta = read('meta.json')
const typology = read('typology.json').records
const allocation = new Map(read('allocation.json').records.map((r) => [r.grid_cd, r]))
const metrics = new Map(read('metrics.json').records.map((r) => [r.grid_cd, r]))
const raw = read('raw_inventory.json')
// 축 수식(formula_display)은 live 서버와 같은 함수·같은 필드 라벨 사전으로 만든다 (docs/AI_HANDOFF.md).
const catalog = JSON.parse(readFileSync(join(WEB, 'ai', 'knowledge', 'data_catalog.json'), 'utf-8'))
const formulaOf = (entry) => resolveFormulaDisplay(entry, catalog)

const REPRESENTATIVE_QUESTION =
  '대구로페이 추가 캐시백을 상권별로 차등 지원하려고 해. 우선 검토할 지역을 보여줘.'

// ---------- 집계 ----------
const targets = typology.filter((t) => t.analysis_target)
const countBy = (rows, keyOf) => {
  const acc = new Map()
  for (const row of rows) {
    const key = keyOf(row)
    acc.set(key, (acc.get(key) ?? 0) + 1)
  }
  return acc
}
const RATE_LABEL = { 0.05: '+5%p', 0.03: '+3%p', 0: '0%p' }
const RATE_ORDER = [0.05, 0.03, 0]
const rateOf = (t) => allocation.get(t.grid_cd)?.rate_c
const tierOf = (t) => allocation.get(t.grid_cd)?.tier
const typeLabel = (t) => (t.type_id == null ? '유형 미확정' : `${t.type_id}. ${t.type_label}`)

const nTarget = targets.length
const nClassified = targets.filter((t) => t.type_id != null).length
const nAxis2Null = targets.filter((t) => t.axis2_value == null).length
const rateCounts = countBy(targets, rateOf)
const tierCounts = countBy(targets, tierOf)
const nTierNull = tierCounts.get(null) ?? tierCounts.get(undefined) ?? 0
const budgetTotal = targets.reduce((s, t) => s + (allocation.get(t.grid_cd)?.budget_c_krw ?? 0), 0)
const budgetType8 = targets
  .filter((t) => t.type_id === 8)
  .reduce((s, t) => s + (allocation.get(t.grid_cd)?.budget_c_krw ?? 0), 0)
const type8Share = budgetTotal > 0 ? Math.round((budgetType8 / budgetTotal) * 10000) / 100 : null
const budgetEok = meta.policy?.budget?.budget_eok ?? null

const fmt = (n) => (n == null ? '확인 필요' : n.toLocaleString('ko-KR'))
const n5 = rateCounts.get(0.05) ?? 0
const n3 = rateCounts.get(0.03) ?? 0
const n0 = rateCounts.get(0) ?? 0
const t2 = tierCounts.get(2) ?? 0
const t1 = tierCounts.get(1) ?? 0
const t0 = tierCounts.get(0) ?? 0

// ---------- 새 축 계산 (docs/AI_HANDOFF.md §7 compute_axis 와 같은 규칙) ----------
function quantile(sorted, q) {
  if (!sorted.length) return null
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}
const round4 = (v) => (v == null ? null : Math.round(v * 10000) / 10000)
const pct1 = (v) => (v == null ? null : Math.round(v * 1000) / 10)

// 입력 필드 중 하나라도 null → null(입력 결측), 분모 합 0 → null(분모 0). 0 으로 채우지 않는다.
function computeAxis(spec, population = targets) {
  const values = {}
  const nullReasons = {}
  const sum = (m, fields) => (fields.some((f) => m?.[f] == null) ? null : fields.reduce((acc, f) => acc + m[f], 0))
  for (const t of population) {
    const m = metrics.get(t.grid_cd)
    const a = sum(m, spec.a.fields)
    const b = sum(m, spec.b.fields)
    let value = null
    let reason = null
    if (a == null || b == null) reason = '입력 결측'
    else if (spec.op !== 'difference' && b === 0) reason = '분모 0'
    else value = spec.op === 'ratio' ? a / b : spec.op === 'growth_rate' ? (a - b) / b : a - b
    values[t.grid_cd] = round4(value)
    if (reason) nullReasons[reason] = (nullReasons[reason] ?? 0) + 1
  }
  const sorted = Object.values(values).filter((v) => v != null).sort((x, y) => x - y)
  const stats = {
    n: sorted.length,
    n_null: population.length - sorted.length,
    null_reasons: nullReasons,
    quantiles: Object.fromEntries([['p10', 0.1], ['p25', 0.25], ['p50', 0.5], ['p75', 0.75], ['p90', 0.9]].map(([k, q]) => [k, round4(quantile(sorted, q))])),
  }
  return { values, stats }
}

const medianWhere = (values, rows) => round4(quantile(rows.map((t) => values[t.grid_cd]).filter((v) => v != null).sort((x, y) => x - y), 0.5))

// 대표 질문의 보조 축: 후보 격자의 상황을 설명할 뿐 0/3/5%p 배분에는 쓰지 않는다.
const SUPPORT_AXIS_DEFS = [
  {
    spec: { id: 'new_closure_pressure', name: '음식점 폐업 압력', op: 'ratio', a: { fields: ['permit_closed_3y'] }, b: { fields: ['permit_open_cnt'] }, population: 'analysis_target' },
    null_rule: '현재 영업중 음식점이 0이면 값 없음',
    description: '최근 3년 폐업 건수 ÷ 현재 영업중 음식점 수 (일반음식점 인허가)',
    notes: ['최근 3년 폐업 건수 ÷ 현재 영업중 음식점 수', '음식점 인허가 기준 — 소매·서비스 업종 미포함', '최근 3년 창이라 폐업 좌표 결측 편향이 작음 (C-20)'],
  },
  {
    spec: { id: 'new_biz_growth_2020_2024', name: '사업체 증가율 (2020→2024)', op: 'growth_rate', a: { fields: ['biz_2024'] }, b: { fields: ['biz_2020'] }, population: 'analysis_target' },
    null_rule: '2020·2024 중 값이 없거나 2020년이 0이면 값 없음',
    description: 'SGIS 총사업체수 2020→2024 변화율. 2019→2020 계단(C-18)을 피해 2020년 시작',
    notes: ['2019→2020 계단식 증가(C-18)를 피하려고 2020년을 시작점으로 함', '작은 값은 마스킹·노이즈가 섞임 (C-15)'],
  },
  {
    spec: { id: 'new_pop_change_2018_2024', name: '인구 변화율 (2018→2024)', op: 'growth_rate', a: { fields: ['pop_2024'] }, b: { fields: ['pop_2018'] }, population: 'analysis_target' },
    null_rule: '2018·2024 중 값이 없거나 2018년이 0이면 값 없음',
    description: 'SGIS 총인구 2018→2024 변화율',
    notes: ['작은 값은 마스킹·노이즈가 섞임 (C-15)', '구간 경계는 분위수라 0%(변화 없음)와 일치하지 않을 수 있음'],
  },
]
const supportAxes = SUPPORT_AXIS_DEFS.map((def) => ({
  ...def,
  formula_display: formulaOf({ id: def.spec.id, status: 'new', spec: def.spec }),
  ...computeAxis(def.spec),
}))

const supportAxisArtifact = (axis) => artifact({
  id: `axis_${axis.spec.id}`, kind: 'axis', title: axis.spec.name,
  spec: axis.spec,
  formula_display: axis.formula_display,
  null_rule: axis.null_rule,
  format: 'percent',
  stats: axis.stats,
  values: axis.values,
  notes: ['보조 축 — 추가 캐시백 배분에는 쓰지 않음', ...axis.notes],
  save: { asset_id: `asset_${axis.spec.id}`, kind: 'axis', name: axis.spec.name, description: axis.description },
})

// 보조 축 계산 단계와 axis 결과물을 방출하고 다음 시각을 돌려준다.
function emitSupportAxes(r, start) {
  r.step(start, start + 900, 'e_support', '보조 축 계산', 'compute_axis', 'done',
    `새 축 ${supportAxes.length}개 · 배분에는 쓰지 않음`)
  supportAxes.forEach((axis, index) => {
    r.push(start + 950 + index * 60, 'artifact', { artifact: supportAxisArtifact(axis) })
  })
  return start + 950 + supportAxes.length * 60 + 50
}

function supportAxisSection(groupLabel, groupRows, factPrefix) {
  const facts = []
  const lines = ['', '## 보조 축 (배분에는 쓰지 않음)', `- 후보 격자의 상황을 보기 위해 새 축 ${supportAxes.length}개를 만들었습니다. **${groupLabel}**의 중앙값을 분석 대상 전체와 비교합니다.`]
  for (const axis of supportAxes) {
    const group = pct1(medianWhere(axis.values, groupRows))
    const all = pct1(axis.stats.quantiles.p50)
    facts.push({ id: `${factPrefix}_${axis.spec.id}_group`, label: `${axis.spec.name} · ${groupLabel} 중앙값`, value: group, unit: '%', source_call_id: 'mock_call_support' })
    facts.push({ id: `${factPrefix}_${axis.spec.id}_all`, label: `${axis.spec.name} · 전체 중앙값`, value: all, unit: '%', source_call_id: 'mock_call_support' })
    lines.push(`- ${axis.spec.name}: ${groupLabel} **${group ?? '값 없음'}%**, 전체 ${all ?? '값 없음'}% (값 없음 ${fmt(axis.stats.n_null)}격자)`)
  }
  lines.push('- 보조 축은 "새 자료" 탭에서 지도로 보거나 생성 자료에 저장할 수 있습니다.')
  return { facts, lines }
}

// ---------- 이벤트 빌더 ----------
function recorder(phase, query, runId) {
  const events = []
  let seq = 0
  const push = (t, type, body) => events.push({ v: 1, run_id: runId, seq: seq++, t, type, ...body })
  return {
    events,
    push,
    start: () => push(0, 'run_started', { phase, query }),
    step: (t0, t1, id, label, tool, state, detail) => {
      push(t0, 'status', { step: { id, label, state: 'running', tool } })
      push(t1, 'status', { step: { id, label, state, detail } })
    },
    // 말풍선 글자를 조금씩 흘려 보낸다.
    say: (t, text, chunk = 6, gap = 45) => {
      let time = t
      for (let i = 0; i < text.length; i += chunk) {
        push(time, 'message_delta', { text: text.slice(i, i + chunk) })
        time += gap
      }
      return time
    },
    done: (t) => push(t, 'run_completed', { phase }),
  }
}

const artifact = (body) => ({ schema_version: 'artifact.v1', ...body })
const source = (label, kind, ref) => ({ kind, ref, label })

function writeFixture(name, scenario, phase, query, events) {
  mkdirSync(OUT, { recursive: true })
  const payload = { v: 1, scenario, phase, query, model: 'mock', recorded_at: null, events }
  writeFileSync(join(OUT, name), `${JSON.stringify(payload, null, 1)}\n`, 'utf-8')
  console.log(`wrote src/ai/fixtures/${name} (${events.length} events)`)
}

// ---------- 시나리오 1: 대표 질문 — 계획 ----------
{
  const r = recorder('plan', REPRESENTATIVE_QUESTION, 'mock_plan_representative')
  r.start()
  r.step(300, 850, 's0', '생성 자료 확인', 'get_data_inventory', 'done',
    `검증된 분석 축 4개·파생 데이터 4개 — 경쟁 압력·고정비 부담·개폐업 흐름·배분 결과 재사용`)
  r.step(900, 1300, 's1', '보유 자료 확인', 'get_data_inventory', 'warn',
    `원본 파일 ${fmt(raw.tree.file_count)}개 중 실제 결제액 자료 없음`)
  r.step(1400, 2200, 's2', '데이터 사전 확인', 'get_field_catalog', 'done',
    `분석 대상 ${fmt(nTarget)}격자 · 유형 확정 ${fmt(nClassified)}격자`)
  r.step(2300, 3500, 's3', '데이터 한계 확인', 'get_data_limitations', 'warn',
    `실제 결제액 없음 → 대리지표 필요 · 개·폐업 흐름 값 없음 ${fmt(nAxis2Null)}격자`)
  r.step(3600, 4700, 's4', '격자 집계', 'aggregate_grids', 'done',
    `압박 2요인 ${fmt(t2)} · 1요인 ${fmt(t1)} · 없음 ${fmt(t0)}격자`)
  r.step(4800, 6200, 's5', '계획 정리', 'submit_plan', 'done', `결과물 5개 · 보조 축 ${supportAxes.length}개 · 사용자 선택 1개`)
  const tEnd = r.say(6300,
    '대구광역시 500m 격자에서 추가 캐시백(0·3·5%p)을 차등 적용할 우선 검토 후보를 찾는 요청으로 이해했습니다. ' +
    '결제 규모는 실제 데이터가 없어 가맹 가능 점포 수로 대신하려고 합니다. 후보 격자의 최근 변화를 볼 보조 축 3개도 새로 만듭니다(배분에는 쓰지 않음). 아래 계획을 확인해 주세요.')

  const plan = {
    schema_version: 'plan.v1',
    query: REPRESENTATIVE_QUESTION,
    in_scope: true,
    understanding: {
      summary:
        '대구로페이 추가 캐시백을 상권 여건에 따라 0·3·5%p로 차등 적용할 때, 먼저 검토할 격자를 찾는 요청으로 이해했습니다. ' +
        '결과는 지원 대상 확정이 아니라 담당자가 검토할 후보입니다.',
      goal: '추가 캐시백 차등 적용의 우선 검토 후보 격자 찾기',
      region: '대구광역시',
      spatial_unit: 'SGIS 500m 격자',
      target_rule: `대구 내부이면서 점포 10개 이상인 격자 (${fmt(nTarget)}격자)`,
      time_basis: `SGIS ${meta.data_as_of?.sgis ?? '확인 필요'} · 상가정보 ${meta.data_as_of?.commercial_store_information ?? '확인 필요'} · 음식점 인허가 ${meta.data_as_of?.restaurant_permits ?? '확인 필요'} · 공시지가 ${meta.data_as_of?.official_land_price ?? '확인 필요'}`,
    },
    assumptions: [
      '"상권"은 상권 경계 자료가 없어 500m 격자 단위로 봅니다.',
      '추가 캐시백은 기존 원칙대로 0·3·5%p 세 구간만 씁니다.',
    ],
    data_needs: [
      {
        id: 'need_pressure',
        need: '상권의 경쟁 압력과 고정비 부담',
        fit: 'suitable',
        sources: [
          source('경쟁 압력 (Axis 3)', 'generated', 'meta.axis_definitions.axis3'),
          source('고정비 부담 (Axis 4)', 'generated', 'meta.axis_definitions.axis4'),
          source('소상공인 상가(상권)정보', 'raw', 'data/소상공인시장진흥공단_상가(상권)정보_20260630.zip'),
          source('개별공시지가 공간정보', 'raw', 'data/대구_개별공시지가공간정보'),
        ],
        reason: '두 축 모두 분석 대상 격자에서 계산돼 있고 중앙값으로 높음·낮음을 나눴습니다.',
        warnings: [
          { level: 'info', text: '높음·낮음 기준은 중앙값이라 경계 근처 격자는 등급이 바뀔 수 있습니다.', evidence: 'TYPOLOGY.md §6' },
        ],
        decision_required: false,
        default_decision: 'accept',
      },
      {
        id: 'need_payment',
        need: '격자별 결제 규모 (예산 배분 비중)',
        fit: 'substitute',
        sources: [],
        reason: '실제 대구로페이 결제 데이터가 없습니다.',
        substitute: {
          label: '가맹 가능 점포 수 (점포 수 − 대규모점포 입점 − SSM)',
          sources: [
            source('가맹 가능 점포 수 대리지표', 'generated', 'allocation.pay_weight'),
            source('대규모점포 인허가', 'raw', 'data/생활_대규모점포_대구광역시.csv'),
          ],
          caveat: '결제 금액이 아니라 점포 수 비중입니다. 절대 금액으로 해석하면 안 됩니다.',
        },
        data_request: {
          data: '대구로페이 가맹점별 결제 금액·건수',
          granularity: '가맹점 주소(또는 500m 격자) 단위, 월별',
          enables: '대리지표 대신 실제 결제 규모로 격자별 예산 배분 비중을 산출할 수 있습니다.',
          where_to_find: '대구로페이 운영 측 결제 집계 — 제공처 확인 필요',
        },
        warnings: [
          { level: 'caution', text: '가맹 제외 업종은 공식 목록이 없어 키워드로 근사했습니다.', evidence: 'DATA_INVENTORY C-19' },
          { level: 'caution', text: '예산 90억 원은 실제 대구시 예산이 아닌 시나리오입니다.', evidence: 'meta.limitations' },
        ],
        decision_required: true,
        default_decision: 'use_substitute',
      },
      {
        id: 'need_flow',
        need: '최근 상권 활력 (개·폐업 흐름)',
        fit: 'partial',
        sources: [
          source('개·폐업 흐름 (Axis 2)', 'generated', 'meta.axis_definitions.axis2'),
          source('일반음식점 인허가', 'raw', 'data/식품_일반음식점_대구광역시.csv'),
        ],
        reason: `최근 3년 음식점 인허가로 계산했지만 ${fmt(nAxis2Null)}격자는 값이 없습니다.`,
        data_request: {
          data: '음식점 외 업종(소매·서비스 등)의 개·폐업 인허가 이력',
          granularity: '점포 주소 단위, 인허가·폐업 일자 포함',
          enables: '음식점에 한정되지 않은 상권 활력 지표를 만들고 값이 없는 격자를 줄일 수 있습니다.',
          where_to_find: '같은 지방행정 인허가(LOCALDATA) 체계의 다른 업종 자료 — 업종 범위 확인 필요',
        },
        warnings: [
          { level: 'caution', text: `값이 없는 ${fmt(nAxis2Null)}격자는 0으로 채우지 않고 +5%p 대상에서 제외합니다.`, evidence: 'TYPOLOGY.md · ALLOCATION.md §2' },
          { level: 'info', text: '음식점 인허가 기준이라 소매·서비스 업종 흐름은 반영되지 않습니다.', evidence: 'AXIS2_SOURCE.md' },
        ],
        decision_required: false,
        default_decision: 'accept',
      },
      {
        id: 'need_trend',
        need: '후보 격자의 최근 변화 (폐업·사업체·인구)',
        fit: 'partial',
        sources: [
          source('일반음식점 인허가', 'raw', 'data/식품_일반음식점_대구광역시.csv'),
          source('SGIS 격자 통계 (인구·사업체)', 'raw', 'data/격자통계500M(18-24)_인구_사업체_종사자'),
        ],
        reason: '연도별 사업체·인구와 최근 3년 폐업 건수로 보조 축을 만들 수 있지만, 사업체 시계열에 원인 미상의 계단이 있습니다.',
        data_request: {
          data: '사업체 조사 범위·기준의 연도별 변경 이력',
          granularity: '조사 연도별 (특히 2019→2020)',
          enables: '2018년부터의 사업체 추세를 계단 없이 해석할 수 있습니다.',
          where_to_find: '통계 작성 기관의 조사 설명 자료 — 확인 필요',
        },
        warnings: [
          { level: 'high', text: '사업체 수가 2019→2020에 계단식으로 늘어 원인이 판정되지 않았습니다. 사업체 증가율은 2020년부터 계산합니다.', evidence: 'DATA_INVENTORY C-18' },
          { level: 'info', text: '보조 축은 후보를 설명할 뿐 0/3/5%p 배분에는 쓰지 않습니다.', evidence: 'ALLOCATION.md' },
        ],
        decision_required: false,
        default_decision: 'accept',
      },
      {
        id: 'need_population',
        need: '거주·근무 인구',
        fit: 'partial',
        sources: [source('SGIS 격자 통계 (인구·종사자)', 'raw', 'data/격자통계500M(18-24)_인구_사업체_종사자')],
        reason: '500m 격자 통계가 있지만 작은 값은 마스킹과 노이즈가 섞여 있습니다.',
        data_request: {
          data: '마스킹·노이즈 처리 전 인구·종사자 값',
          granularity: '500m 격자, 연도별',
          enables: '소규모 격자에서도 절대 수치로 인구·종사자를 비교할 수 있습니다.',
          where_to_find: '원자료 이용 가능 여부와 절차 확인 필요',
        },
        warnings: [
          { level: 'caution', text: '통계값 0에는 실제 0과 소규모 마스킹이 섞여 있어 절대 수치로 쓰지 않습니다.', evidence: 'DATA_INVENTORY C-15' },
        ],
        decision_required: false,
        default_decision: 'accept',
      },
    ],
    axes: [
      { id: 'axis3', name: '경쟁 압력', status: 'existing', role: 'priority_tier', formula_display: formulaOf({ id: 'axis3', status: 'existing' }), null_rule: '인구·종사자 합이 없으면 값 없음' },
      { id: 'axis4', name: '고정비 부담', status: 'existing', role: 'priority_tier', formula_display: formulaOf({ id: 'axis4', status: 'existing' }), null_rule: '격자 안 필지가 없으면 값 없음' },
      { id: 'axis2', name: '개·폐업 흐름', status: 'existing', role: 'within_type_sort', formula_display: formulaOf({ id: 'axis2', status: 'existing' }), null_rule: '최근 3년 개폐업 0건 또는 음식 점포 0이면 값 없음' },
      { id: 'axis1', name: '수요 구조', status: 'existing', role: 'typology', formula_display: formulaOf({ id: 'axis1', status: 'existing' }), null_rule: '인구가 없으면 값 없음' },
      ...supportAxes.map((axis) => ({
        id: axis.spec.id, name: axis.spec.name, status: 'new', role: 'descriptive',
        formula_display: axis.formula_display, spec: axis.spec, null_rule: axis.null_rule,
      })),
    ],
    deliverables: [
      { id: 'd_report', kind: 'report', title: '우선 검토 후보 보고서', purpose: '결과와 한계를 한 문서로 정리' },
      { id: 'd_chart_rate', kind: 'chart', title: '추가 캐시백 구간별 격자 수', purpose: '+5·+3·0%p 분포 확인' },
      { id: 'd_chart_type', kind: 'chart', title: '상권 유형별 캐시백 구간', purpose: '어떤 유형에 후보가 몰리는지 확인' },
      { id: 'd_map', kind: 'map', title: '추가 캐시백 구간 지도', purpose: '후보 격자의 위치 확인' },
      { id: 'd_table', kind: 'table', title: '우선 검토 후보 목록', purpose: '격자별 근거 확인과 내보내기' },
      { id: 'd_support_axes', kind: 'axis', title: `보조 축 ${supportAxes.length}개 (배분에는 쓰지 않음)`, purpose: '후보 격자의 음식점 폐업 압력·사업체·인구 변화를 지도로 확인' },
    ],
    new_assets: supportAxes.map((axis) => ({
      id: `asset_${axis.spec.id}`, kind: 'axis', name: axis.spec.name, description: axis.description,
      from: [...axis.spec.a.fields, ...axis.spec.b.fields].map((field) => `metrics.${field}`),
    })),
    out_of_scope: [],
    execution_steps: [
      { id: 'e1', label: '데이터 범위 확인' },
      { id: 'e2', label: '결측값 검토' },
      { id: 'e3', label: '압박 등급 집계' },
      { id: 'e4', label: '그래프 생성' },
      { id: 'e5', label: '지도 레이어 준비' },
      { id: 'e6', label: '후보 목록 생성' },
      { id: 'e_support', label: '보조 축 계산' },
      { id: 'e7', label: '보고서 작성' },
    ],
    caveat_summary:
      '압박 등급(경쟁·고정비)은 실제 데이터로 계산돼 신뢰할 만합니다. 예산 배분 비중은 결제액 대신 점포 수를 쓰므로 방향만 참고해야 하고, 개·폐업 흐름은 일부 격자에 값이 없습니다.',
  }
  r.push(tEnd + 200, 'plan', { plan })
  r.done(tEnd + 260)
  writeFixture('plan.representative.json', 'representative', 'plan', REPRESENTATIVE_QUESTION, r.events)
}

// ---------- 시나리오 1: 대표 질문 — 실행 (결제 대리지표 사용) ----------
function candidateRows({ withRate }) {
  const rows = targets.map((t) => {
    const rate = rateOf(t)
    return {
      grid_cd: t.grid_cd,
      adm_dong: t.adm_dong,
      type: typeLabel(t),
      tier: tierOf(t) ?? null,
      ...(withRate ? { rate: rate == null ? null : RATE_LABEL[rate] } : {}),
      axis2: t.axis2_value == null ? null : Math.round(t.axis2_value * 10000) / 10000,
      axis2_reason: t.axis2_undefined_reason,
    }
  })
  const rateRank = (row) => (row.rate == null ? 9 : ['+5%p', '+3%p', '0%p'].indexOf(row.rate))
  return rows.sort((a, b) =>
    (withRate ? rateRank(a) - rateRank(b) : 0) ||
    (b.tier ?? -1) - (a.tier ?? -1) ||
    (a.axis2 == null) - (b.axis2 == null) ||
    (a.axis2 ?? 0) - (b.axis2 ?? 0) ||
    a.grid_cd.localeCompare(b.grid_cd))
}

const TABLE_COLUMNS_BASE = [
  { key: 'grid_cd', label: '격자코드' },
  { key: 'adm_dong', label: '행정동' },
  { key: 'type', label: '상권 유형' },
  { key: 'tier', label: '압박 등급' },
]
const TABLE_COLUMNS_TAIL = [
  { key: 'axis2', label: '개·폐업 흐름 (Axis 2)' },
  { key: 'axis2_reason', label: 'Axis 2 값 없음 사유' },
]

const typeOrder = [...new Set(targets.map(typeLabel))].sort((a, b) =>
  (a === '유형 미확정') - (b === '유형 미확정') || a.localeCompare(b, 'ko', { numeric: true }))

{
  const r = recorder('execute', REPRESENTATIVE_QUESTION, 'mock_execute_representative')
  r.start()
  r.step(300, 1100, 'e1', '데이터 범위 확인', 'aggregate_grids', 'done',
    `분석 대상 ${fmt(nTarget)}격자 · 유형 확정 ${fmt(nClassified)}격자`)
  r.step(1200, 2100, 'e2', '결측값 검토', 'get_field_catalog', 'warn',
    `개·폐업 흐름 값 없음 ${fmt(nAxis2Null)}격자 — 0으로 채우지 않음`)
  r.step(2200, 3300, 'e3', '압박 등급 집계', 'aggregate_grids', 'done',
    `+5%p ${fmt(n5)} · +3%p ${fmt(n3)} · 0%p ${fmt(n0)}격자`)
  r.push(3350, 'artifact', {
    artifact: artifact({
      id: 'chart_rate', kind: 'chart', title: '추가 캐시백 구간별 격자 수',
      chart: {
        type: 'bar',
        x: { field: 'rate', label: '추가 캐시백' },
        y: { field: 'grids', label: '격자 수', unit: '격자' },
        data: RATE_ORDER.map((rate) => ({ rate: RATE_LABEL[rate], grids: rateCounts.get(rate) ?? 0 })),
      },
      notes: [`분석 대상 ${fmt(nTarget)}격자 기준`, '지원 대상 확정이 아닌 우선 검토 후보'],
      source: { tool: 'aggregate_grids', call_id: 'mock_call_e3', input: { population: 'analysis_target', group_by: ['rate_c'], measures: [{ op: 'count', as: 'grids' }] } },
    }),
  })
  const typeRate = []
  for (const label of typeOrder) {
    const rows = targets.filter((t) => typeLabel(t) === label)
    for (const rate of RATE_ORDER) {
      typeRate.push({ type: label, rate: RATE_LABEL[rate], grids: rows.filter((t) => rateOf(t) === rate).length })
    }
  }
  r.step(3400, 4400, 'e4', '그래프 생성', 'build_chart', 'done', `상권 유형 ${typeOrder.length}개 × 캐시백 3구간`)
  r.push(4450, 'artifact', {
    artifact: artifact({
      id: 'chart_type_rate', kind: 'chart', title: '상권 유형별 추가 캐시백 구간',
      chart: {
        type: 'stacked_bar',
        x: { field: 'type', label: '상권 유형' },
        y: { field: 'grids', label: '격자 수', unit: '격자' },
        series: { field: 'rate', label: '추가 캐시백' },
        data: typeRate,
      },
      notes: ['유형 미확정 격자는 SGIS 결측으로 유형이 부여되지 않은 격자'],
      source: { tool: 'build_chart', call_id: 'mock_call_e4', input: { population: 'analysis_target', group_by: ['type_label', 'rate_c'], measures: [{ op: 'count', as: 'grids' }] } },
    }),
  })
  r.step(4500, 5300, 'e5', '지도 레이어 준비', 'build_map', 'done', '추가 캐시백 구간 레이어')
  r.push(5350, 'artifact', {
    artifact: artifact({
      id: 'map_rate', kind: 'map', title: '추가 캐시백 구간 지도',
      layer: { type: 'builtin', id: 'rate' },
      notes: ['회색은 정책 비적용 또는 값 없음(0이 아님)'],
    }),
  })
  const rows = candidateRows({ withRate: true })
  r.step(5400, 6100, 'e6', '후보 목록 생성', 'build_table', 'done', `${fmt(rows.length)}행`)
  r.push(6150, 'artifact', {
    artifact: artifact({
      id: 'table_candidates', kind: 'table', title: '우선 검토 후보 목록',
      columns: [...TABLE_COLUMNS_BASE, { key: 'rate', label: '추가 캐시백' }, ...TABLE_COLUMNS_TAIL],
      rows,
      download_name: '대구정Check_우선검토후보.csv',
    }),
  })
  const tSupport = emitSupportAxes(r, 6200)
  r.step(tSupport, tSupport + 1100, 'e7', '보고서 작성', 'submit_report', 'done', '요약 · 기준 · 보조 축 · 주의할 점')
  const tSay = r.say(tSupport + 1200, '분석을 마쳤습니다. 보고서·그래프·지도·후보 목록과, 새로 만든 보조 축 3개를 "새 자료"에서 확인할 수 있습니다.')
  const support = supportAxisSection('+5%p 격자', targets.filter((t) => rateOf(t) === 0.05), 'f_support')
  const facts = [
    { id: 'f_target', label: '분석 대상 격자', value: nTarget, unit: '격자', source_call_id: 'mock_call_e1' },
    { id: 'f_5p', label: '+5%p 격자', value: n5, unit: '격자', source_call_id: 'mock_call_e3' },
    { id: 'f_3p', label: '+3%p 격자', value: n3, unit: '격자', source_call_id: 'mock_call_e3' },
    { id: 'f_0p', label: '0%p 격자', value: n0, unit: '격자', source_call_id: 'mock_call_e3' },
    { id: 'f_tier2', label: '압박 2요인 격자', value: t2, unit: '격자', source_call_id: 'mock_call_e3' },
    { id: 'f_axis2_null', label: '개·폐업 흐름 값 없음', value: nAxis2Null, unit: '격자', source_call_id: 'mock_call_e2' },
    { id: 'f_budget', label: '예산 시나리오', value: budgetEok, unit: '억 원', source_call_id: 'mock_call_meta' },
    { id: 'f_type8', label: '유형 8 배정 예산 비중', value: type8Share, unit: '%', source_call_id: 'mock_call_e3' },
    ...support.facts,
  ]
  const markdown = [
    '## 요약',
    `- 분석 대상 **${fmt(nTarget)}격자** 가운데 추가 캐시백 **+5%p ${fmt(n5)}격자**, **+3%p ${fmt(n3)}격자**, **0%p ${fmt(n0)}격자**로 나뉩니다.`,
    '- 이 결과는 지원 대상 확정이 아니라 정책 담당자가 검토할 **우선 검토 후보**입니다.',
    '',
    '## 어떻게 나눴나',
    `- 경쟁 압력(Axis 3)과 고정비 부담(Axis 4)이 모두 높은 **압박 2요인 격자 ${fmt(t2)}곳**을 먼저 봤습니다.`,
    '- **+5%p**는 압박 2요인 격자 중 같은 유형 안에서 최근 3년 개·폐업 흐름(Axis 2)이 하위 25%인 격자입니다.',
    `- +5%p를 먼저 정한 뒤 남은 예산(시나리오 ${fmt(budgetEok)}억 원)으로 **+3%p** 범위를 정했습니다.`,
    '',
    '## 주의할 점',
    '- 결제 규모는 실제 결제액이 아니라 **가맹 가능 점포 수**로 대신했습니다. 금액으로 해석하면 안 됩니다.',
    `- 개·폐업 흐름 값이 없는 **${fmt(nAxis2Null)}격자**는 0으로 채우지 않았고 +5%p 대상에서 제외했습니다.`,
    `- 도심 핵심 상권형(유형 8)이 배정 예산의 **${type8Share}%**를 차지합니다. 실제로 소상공인 점포가 가장 많은 격자입니다.`,
    '- 캐시백의 매출·소비 이동 효과는 산출하지 않았습니다.',
    ...support.lines,
  ].join('\n')
  r.push(tSay + 150, 'artifact', {
    artifact: artifact({ id: 'report', kind: 'report', title: '우선 검토 후보 보고서', markdown, facts }),
  })
  r.done(tSay + 220)
  writeFixture('execute.representative.json', 'representative', 'execute', REPRESENTATIVE_QUESTION, r.events)
}

// ---------- 시나리오 1 변형: 결제 대리지표 제외 → 예산 배분 없이 압박 등급만 ----------
{
  const r = recorder('execute', REPRESENTATIVE_QUESTION, 'mock_execute_representative_no_payment')
  r.start()
  r.step(300, 1100, 'e1', '데이터 범위 확인', 'aggregate_grids', 'done',
    `분석 대상 ${fmt(nTarget)}격자 · 유형 확정 ${fmt(nClassified)}격자`)
  r.step(1200, 2000, 'e2', '결측값 검토', 'get_field_catalog', 'warn',
    `개·폐업 흐름 값 없음 ${fmt(nAxis2Null)}격자 — 0으로 채우지 않음`)
  r.step(2100, 3000, 'e3', '압박 등급 집계', 'aggregate_grids', 'warn',
    `결제 대리지표 제외 → 예산 배분 생략 · 압박 2요인 ${fmt(t2)}격자`)
  const TIER_LABEL = { 2: '압박 2요인', 1: '압박 1요인', 0: '압박 없음' }
  r.push(3050, 'artifact', {
    artifact: artifact({
      id: 'chart_tier', kind: 'chart', title: '압박 등급별 격자 수',
      chart: {
        type: 'bar',
        x: { field: 'tier', label: '압박 등급' },
        y: { field: 'grids', label: '격자 수', unit: '격자' },
        data: [2, 1, 0].map((tier) => ({ tier: TIER_LABEL[tier], grids: tierCounts.get(tier) ?? 0 })),
      },
      notes: nTierNull ? [`등급 없음 ${fmt(nTierNull)}격자 제외`] : [],
      source: { tool: 'aggregate_grids', call_id: 'mock_call_e3', input: { population: 'analysis_target', group_by: ['tier'], measures: [{ op: 'count', as: 'grids' }] } },
    }),
  })
  const typeTier = []
  for (const label of typeOrder) {
    const rows = targets.filter((t) => typeLabel(t) === label)
    for (const tier of [2, 1, 0]) typeTier.push({ type: label, tier: TIER_LABEL[tier], grids: rows.filter((t) => tierOf(t) === tier).length })
  }
  r.step(3100, 4000, 'e4', '그래프 생성', 'build_chart', 'done', `상권 유형 ${typeOrder.length}개 × 압박 등급 3구간`)
  r.push(4050, 'artifact', {
    artifact: artifact({
      id: 'chart_type_tier', kind: 'chart', title: '상권 유형별 압박 등급',
      chart: {
        type: 'stacked_bar',
        x: { field: 'type', label: '상권 유형' },
        y: { field: 'grids', label: '격자 수', unit: '격자' },
        series: { field: 'tier', label: '압박 등급' },
        data: typeTier,
      },
      notes: [],
      source: { tool: 'build_chart', call_id: 'mock_call_e4', input: { population: 'analysis_target', group_by: ['type_label', 'tier'], measures: [{ op: 'count', as: 'grids' }] } },
    }),
  })
  const values = Object.fromEntries(targets.map((t) => [t.grid_cd, tierOf(t) ?? null]))
  r.step(4100, 4900, 'e5', '지도 레이어 준비', 'build_map', 'done', '압박 등급 레이어')
  r.push(4950, 'artifact', {
    artifact: artifact({
      id: 'map_tier', kind: 'map', title: '압박 등급 지도',
      layer: { type: 'axis', axis_id: 'tier', bins: [1, 2], values },
      notes: ['등급 0·1·2 = 경쟁 압력·고정비 부담 중 높은 요인 수', '회색은 값 없음(0이 아님)'],
    }),
  })
  const rows = candidateRows({ withRate: false })
  r.step(5000, 5700, 'e6', '후보 목록 생성', 'build_table', 'done', `${fmt(rows.length)}행`)
  r.push(5750, 'artifact', {
    artifact: artifact({
      id: 'table_candidates', kind: 'table', title: '압박 등급 후보 목록',
      columns: [...TABLE_COLUMNS_BASE, ...TABLE_COLUMNS_TAIL],
      rows,
      download_name: '대구정Check_압박등급후보.csv',
    }),
  })
  const tSupport = emitSupportAxes(r, 5800)
  r.step(tSupport, tSupport + 1100, 'e7', '보고서 작성', 'submit_report', 'done', '요약 · 선택 반영 · 보조 축 · 주의할 점')
  const tSay = r.say(tSupport + 1200, '결제 규모 대리지표를 빼기로 하셔서 예산 배분 없이 압박 등급 기준 후보와 보조 축만 정리했습니다.')
  const support = supportAxisSection('압박 2요인 격자', targets.filter((t) => tierOf(t) === 2), 'f_support')
  const facts = [
    { id: 'f_target', label: '분석 대상 격자', value: nTarget, unit: '격자', source_call_id: 'mock_call_e1' },
    { id: 'f_tier2', label: '압박 2요인 격자', value: t2, unit: '격자', source_call_id: 'mock_call_e3' },
    { id: 'f_tier1', label: '압박 1요인 격자', value: t1, unit: '격자', source_call_id: 'mock_call_e3' },
    { id: 'f_tier0', label: '압박 없음 격자', value: t0, unit: '격자', source_call_id: 'mock_call_e3' },
    { id: 'f_axis2_null', label: '개·폐업 흐름 값 없음', value: nAxis2Null, unit: '격자', source_call_id: 'mock_call_e2' },
    ...support.facts,
  ]
  const markdown = [
    '## 요약',
    `- 분석 대상 **${fmt(nTarget)}격자** 중 경쟁 압력과 고정비 부담이 모두 높은 **압박 2요인 격자는 ${fmt(t2)}곳**, 1요인 ${fmt(t1)}곳, 압박 없음 ${fmt(t0)}곳입니다.`,
    '- 이 결과는 지원 대상 확정이 아니라 **우선 검토 후보**입니다.',
    '',
    '## 선택 반영',
    '- 결제 규모 대리지표(가맹 가능 점포 수)를 **사용하지 않기로** 해서, 예산에 따른 +3%p 범위와 격자별 배정 비중은 **정하지 않았습니다.**',
    '- 추가 캐시백 구간(0·3·5%p)을 보려면 계획 카드의 "선택 바꿔 다시 실행"에서 대리지표 사용을 선택해 주세요.',
    '',
    '## 주의할 점',
    `- 개·폐업 흐름 값이 없는 **${fmt(nAxis2Null)}격자**는 0으로 채우지 않았습니다.`,
    '- 캐시백의 매출·소비 이동 효과는 산출하지 않았습니다.',
    ...support.lines,
  ].join('\n')
  r.push(tSay + 150, 'artifact', {
    artifact: artifact({ id: 'report', kind: 'report', title: '압박 등급 후보 보고서', markdown, facts }),
  })
  r.done(tSay + 220)
  writeFixture('execute.representative.no-payment.json', 'representative', 'execute', REPRESENTATIVE_QUESTION, r.events)
}

// ---------- 시나리오 2: 유동인구 (데이터 없음 → 대체 축을 새로 만들어 저장) ----------
const FOOTFALL_QUERY = '유동인구 많은 상권 보여줘'

// 새 축: 근무 인구 비중 = emp_2024 / (pop_2024 + emp_2024). 입력 결측·분모 0 은 null (0 으로 채우지 않음).
const workerShare = {}
const nullReasons = {}
for (const t of targets) {
  const m = metrics.get(t.grid_cd)
  let value = null
  let reason = null
  if (m?.emp_2024 == null || m?.pop_2024 == null) reason = '입력 결측'
  else if (m.pop_2024 + m.emp_2024 === 0) reason = '분모 0'
  else value = m.emp_2024 / (m.pop_2024 + m.emp_2024)
  workerShare[t.grid_cd] = round4(value)
  if (reason) nullReasons[reason] = (nullReasons[reason] ?? 0) + 1
}
const shareValues = Object.values(workerShare).filter((v) => v != null).sort((a, b) => a - b)
const shareStats = {
  n: shareValues.length,
  n_null: targets.length - shareValues.length,
  null_reasons: nullReasons,
  quantiles: Object.fromEntries([['p10', 0.1], ['p25', 0.25], ['p50', 0.5], ['p75', 0.75], ['p90', 0.9]].map(([k, q]) => [k, round4(quantile(shareValues, q))])),
}
const empZero = targets.filter((t) => metrics.get(t.grid_cd)?.emp_2024 === 0).length
const pct = (v) => (v == null ? '확인 필요' : `${Math.round(v * 1000) / 10}%`)

const WORKER_AXIS_SPEC = {
  id: 'new_worker_share',
  name: '근무 인구 비중',
  op: 'ratio',
  a: { fields: ['emp_2024'] },
  b: { fields: ['pop_2024', 'emp_2024'] },
  population: 'analysis_target',
}
const WORKER_AXIS_SAVE = {
  asset_id: 'asset_worker_share',
  kind: 'axis',
  name: '근무 인구 비중 (유동 수요 대체 지표)',
  description: '종사자 ÷ (인구 + 종사자), SGIS 2024. 방문·유동 인구가 아닌 근무 인구 기준',
}

{
  const r = recorder('plan', FOOTFALL_QUERY, 'mock_plan_footfall')
  r.start()
  r.step(300, 750, 's0', '생성 자료 확인', 'get_data_inventory', 'warn',
    '유동인구를 측정한 기존 축 없음 — 수요 구조(Axis 1)는 거주 대비 근무 비율')
  r.step(800, 1200, 's1', '보유 자료 확인', 'get_data_inventory', 'warn',
    `원본 파일 ${fmt(raw.tree.file_count)}개 중 유동인구 자료 없음`)
  r.step(1300, 2400, 's2', '데이터 한계 확인', 'get_data_limitations', 'warn', '유동인구 없음 → 대체 지표 검토')
  r.step(2500, 3500, 's3', '새 축 계산', 'compute_axis', 'done',
    `근무 인구 비중 미리보기 · 값 있음 ${fmt(shareStats.n)} · 값 없음 ${fmt(shareStats.n_null)}격자`)
  r.step(3600, 4600, 's4', '계획 정리', 'submit_plan', 'done', '새 축 1개 · 사용자 선택 1개 · 필요 데이터 1건')
  const tEnd = r.say(4700,
    '보유 자료에 유동인구가 없습니다. 근무 인구 비중이라는 새 축을 만들어 대신 볼 수는 있지만 방문객 수와는 다릅니다. ' +
    '정확히 보려면 생활인구·유동인구 데이터가 필요합니다. 대체 지표로 진행할지 선택해 주세요.')
  const plan = {
    schema_version: 'plan.v1',
    query: FOOTFALL_QUERY,
    in_scope: true,
    understanding: {
      summary: '사람들이 많이 오가는 상권을 찾는 요청으로 이해했습니다.',
      goal: '유동 수요가 큰 상권 격자 찾기',
      region: '대구광역시',
      spatial_unit: 'SGIS 500m 격자',
      target_rule: `대구 내부이면서 점포 10개 이상인 격자 (${fmt(nTarget)}격자)`,
      time_basis: `SGIS ${meta.data_as_of?.sgis ?? '확인 필요'} 중 2024년`,
    },
    assumptions: ['"유동인구"는 거주자가 아닌 방문·근무로 오가는 사람으로 봅니다.'],
    data_needs: [
      {
        id: 'need_footfall',
        need: '격자별 유동인구',
        fit: 'unavailable',
        sources: [],
        reason: '보유 자료(data/)에 유동인구나 통신 기반 인구 자료가 없습니다.',
        substitute: {
          label: '근무 인구 비중 = 종사자 ÷ (인구 + 종사자) — 새 축',
          sources: [source('SGIS 격자 통계 (인구·종사자)', 'raw', 'data/격자통계500M(18-24)_인구_사업체_종사자')],
          caveat: '근무 인구이며 방문객·유동 수요가 아닙니다. 주말·야간 상권은 낮게 나올 수 있습니다.',
        },
        data_request: {
          data: '생활인구·유동인구 데이터 (통신 기반 등)',
          granularity: '500m 격자 또는 집계구 단위, 시간대·요일별',
          enables: '방문·유동 수요를 직접 측정한 상권 유동 지표를 산출할 수 있습니다.',
          where_to_find: '대구 지역 제공처·격자 단위 제공 여부 확인 필요',
        },
        warnings: [
          { level: 'high', text: '대체 지표는 유동인구를 측정하지 않습니다. 결과를 "유동인구가 많다"고 표현하면 안 됩니다.', evidence: 'DATA_INVENTORY §1' },
          { level: 'caution', text: `종사자 수 0에는 소규모 마스킹이 섞여 있습니다 (값 0: ${fmt(empZero)}격자).`, evidence: 'DATA_INVENTORY C-15' },
        ],
        decision_required: true,
        default_decision: 'use_substitute',
      },
      {
        id: 'need_stores',
        need: '상권 규모 (점포 수)',
        fit: 'suitable',
        sources: [source('소상공인 상가(상권)정보', 'raw', 'data/소상공인시장진흥공단_상가(상권)정보_20260630.zip')],
        reason: '격자별 점포 수가 좌표 기준으로 집계돼 있고 분석 대상(점포 10개 이상)을 정합니다.',
        warnings: [{ level: 'caution', text: '가맹 제외 업종 필터는 키워드 근사입니다.', evidence: 'DATA_INVENTORY C-19' }],
        decision_required: false,
        default_decision: 'accept',
      },
    ],
    axes: [
      {
        id: WORKER_AXIS_SPEC.id, name: WORKER_AXIS_SPEC.name, status: 'new', role: 'descriptive',
        formula_display: formulaOf({ id: WORKER_AXIS_SPEC.id, status: 'new', spec: WORKER_AXIS_SPEC }), spec: WORKER_AXIS_SPEC,
        null_rule: '인구·종사자 중 하나라도 값이 없거나 합이 0이면 값 없음',
      },
    ],
    deliverables: [
      { id: 'd_axis', kind: 'axis', title: '근무 인구 비중 (새 축)', purpose: '대체 지표 정의와 분포 확인' },
      { id: 'd_map', kind: 'map', title: '근무 인구 비중 지도', purpose: '근무 인구 비중이 큰 격자 위치' },
      { id: 'd_chart', kind: 'chart', title: '상권 유형별 근무 인구 비중', purpose: '유형별 비교' },
      { id: 'd_report', kind: 'report', title: '대체 지표 해석 보고서', purpose: '유동인구와의 차이 설명' },
    ],
    new_assets: [
      { id: WORKER_AXIS_SAVE.asset_id, kind: 'axis', name: WORKER_AXIS_SAVE.name, description: WORKER_AXIS_SAVE.description, from: ['metrics.emp_2024', 'metrics.pop_2024'] },
    ],
    out_of_scope: [{ request: '실제 유동인구 규모', reason: '보유 자료에 유동인구가 없어 산출할 수 없습니다.' }],
    execution_steps: [
      { id: 'e1', label: '새 축 계산' },
      { id: 'e2', label: '결측값 검토' },
      { id: 'e3', label: '지도 레이어 준비' },
      { id: 'e4', label: '그래프 생성' },
      { id: 'e5', label: '보고서 작성' },
    ],
    caveat_summary: '요청한 유동인구는 데이터가 없어 근무 인구 비중으로만 대신할 수 있으며, 방문 수요와는 다를 수 있어 신뢰도가 낮습니다. 생활인구 데이터를 확보하면 적합한 지표로 바꿀 수 있습니다.',
  }
  r.push(tEnd + 200, 'plan', { plan })
  r.done(tEnd + 260)
  writeFixture('plan.footfall.json', 'footfall', 'plan', FOOTFALL_QUERY, r.events)
}

{
  const r = recorder('execute', FOOTFALL_QUERY, 'mock_execute_footfall')
  r.start()
  const q = shareStats.quantiles
  r.step(300, 1300, 'e1', '새 축 계산', 'compute_axis', 'done',
    `근무 인구 비중 · 중앙값 ${pct(q.p50)} · 상위 25% 기준 ${pct(q.p75)}`)
  r.push(1350, 'artifact', {
    artifact: artifact({
      id: 'axis_worker_share', kind: 'axis', title: '근무 인구 비중 (새 축)',
      spec: WORKER_AXIS_SPEC,
      formula_display: formulaOf({ id: WORKER_AXIS_SPEC.id, status: 'new', spec: WORKER_AXIS_SPEC }),
      null_rule: '인구·종사자 중 하나라도 값이 없거나 합이 0이면 값 없음',
      format: 'percent',
      stats: shareStats,
      values: workerShare,
      notes: ['방문·유동 인구가 아닌 근무 인구 기준', '0에는 소규모 마스킹이 섞여 있음 (C-15)'],
      save: WORKER_AXIS_SAVE,
    }),
  })
  const nullText = Object.entries(nullReasons).map(([k, v]) => `${k} ${fmt(v)}`).join(' · ') || '없음'
  r.step(1400, 2200, 'e2', '결측값 검토', 'get_field_catalog', shareStats.n_null ? 'warn' : 'done',
    `값 없음 ${fmt(shareStats.n_null)}격자 (${nullText}) — 0으로 채우지 않음`)
  const bins = [q.p25, q.p50, q.p75]
  r.step(2300, 3100, 'e3', '지도 레이어 준비', 'build_map', 'done', '분위수 4구간')
  r.push(3150, 'artifact', {
    artifact: artifact({
      id: 'map_worker_share', kind: 'map', title: '근무 인구 비중 지도',
      layer: { type: 'axis', axis_id: WORKER_AXIS_SPEC.id, bins, values: workerShare, format: 'percent' },
      notes: ['구간 경계 = 분석 대상 격자의 25·50·75% 분위수', '방문·유동 인구가 아님', '회색은 값 없음(0이 아님)'],
    }),
  })
  const byType = typeOrder.map((label) => {
    const vals = targets.filter((t) => typeLabel(t) === label).map((t) => workerShare[t.grid_cd]).filter((v) => v != null).sort((a, b) => a - b)
    return { type: label, median: round4(quantile(vals, 0.5)), n: vals.length }
  })
  r.step(3200, 4000, 'e4', '그래프 생성', 'build_chart', 'done', `상권 유형 ${typeOrder.length}개 중앙값`)
  r.push(4050, 'artifact', {
    artifact: artifact({
      id: 'chart_worker_share_type', kind: 'chart', title: '상권 유형별 근무 인구 비중 (중앙값)',
      chart: {
        type: 'bar',
        x: { field: 'type', label: '상권 유형' },
        y: { field: 'median', label: '근무 인구 비중 중앙값', unit: '비율' },
        data: byType.map(({ type, median }) => ({ type, median })),
      },
      notes: [
        '값 없는 격자는 제외하고 계산',
        ...byType.filter((row) => row.n < 10).map((row) => `${row.type}은 ${fmt(row.n)}격자뿐이라 해석 주의`),
      ],
      source: { tool: 'build_chart', call_id: 'mock_call_e4', input: { axis_id: WORKER_AXIS_SPEC.id, group_by: ['type_label'], measures: [{ op: 'median', field: WORKER_AXIS_SPEC.id, as: 'median' }] } },
    }),
  })
  // 격자가 적은 묶음(유형 미확정 등)은 대표값으로 쓰지 않는다.
  const top = [...byType].filter((row) => row.median != null && row.n >= 10).sort((a, b) => b.median - a.median)[0]
  r.step(4100, 5200, 'e5', '보고서 작성', 'submit_report', 'done', '해석 · 한계 · 필요 데이터')
  const tSay = r.say(5300, '근무 인구 비중을 새 축으로 만들었습니다. 결과물의 "새 자료" 탭에서 생성 자료에 저장할 수 있습니다.')
  const facts = [
    { id: 'f_n', label: '값이 있는 격자', value: shareStats.n, unit: '격자', source_call_id: 'mock_call_e1' },
    { id: 'f_null', label: '값 없음', value: shareStats.n_null, unit: '격자', source_call_id: 'mock_call_e1' },
    { id: 'f_p50', label: '근무 인구 비중 중앙값', value: q.p50, unit: '비율', source_call_id: 'mock_call_e1' },
    { id: 'f_p75', label: '상위 25% 기준', value: q.p75, unit: '비율', source_call_id: 'mock_call_e1' },
  ]
  const markdown = [
    '## 요약',
    `- 유동인구 자료가 없어 **근무 인구 비중**(종사자 ÷ (인구 + 종사자))을 새 축으로 만들었습니다. 값이 있는 격자는 **${fmt(shareStats.n)}곳**입니다.`,
    `- 중앙값은 **${pct(q.p50)}**, 상위 25% 기준은 **${pct(q.p75)}**입니다.${top ? ` 유형별로는 **${top.type}**의 중앙값이 가장 높습니다.` : ''}`,
    '',
    '## 해석할 때 주의',
    '- 이 축은 **근무하는 사람의 비중**입니다. 방문객·유동 인구를 측정하지 않으므로 "유동인구가 많다"고 표현하면 안 됩니다.',
    '- 주말·야간 상권, 관광 상권은 낮게 나올 수 있습니다.',
    `- 값이 없는 **${fmt(shareStats.n_null)}격자**는 0으로 채우지 않았습니다.`,
    '',
    '## 더 적합한 지표를 만들려면',
    '- **생활인구·유동인구 데이터**(500m 격자 또는 집계구, 시간대·요일별)가 있으면 방문 수요를 직접 측정한 지표로 바꿀 수 있습니다. 대구 제공처는 확인이 필요합니다.',
  ].join('\n')
  r.push(tSay + 150, 'artifact', {
    artifact: artifact({ id: 'report', kind: 'report', title: '근무 인구 비중 해석 보고서', markdown, facts }),
  })
  r.done(tSay + 220)
  writeFixture('execute.footfall.json', 'footfall', 'execute', FOOTFALL_QUERY, r.events)
}

// ---------- 시나리오 3: 효과 예측 (범위 밖) ----------
{
  const query = '캐시백 주면 매출이 얼마나 늘어?'
  const r = recorder('plan', query, 'mock_plan_effect')
  r.start()
  r.step(300, 700, 's0', '생성 자료 확인', 'get_data_inventory', 'warn', '캐시백 효과를 다룬 산출물 없음')
  r.step(750, 1200, 's1', '보유 자료 확인', 'get_data_inventory', 'warn', '결제·매출 자료 없음')
  r.step(1300, 2300, 's2', '데이터 한계 확인', 'get_data_limitations', 'warn', '캐시백 효과는 산출 범위 밖')
  r.step(2400, 3200, 's3', '계획 정리', 'submit_plan', 'done', '대안 제안')
  const tEnd = r.say(3300,
    '캐시백에 따른 매출 증가는 결제·매출 자료가 없고 효과 예측은 이 시스템의 범위 밖이라 산출할 수 없습니다. 대신 "우선 검토할 지역"을 찾는 분석은 할 수 있습니다.')
  const plan = {
    schema_version: 'plan.v1',
    query,
    in_scope: false,
    understanding: {
      summary: '추가 캐시백을 지급했을 때 상권 매출이 얼마나 늘어나는지 예측해 달라는 요청으로 이해했습니다.',
      goal: '캐시백 지급에 따른 매출 증가 규모 예측',
      region: '대구광역시',
      spatial_unit: '확인 필요',
      target_rule: '확인 필요',
      time_basis: '확인 필요',
    },
    assumptions: [],
    data_needs: [
      {
        id: 'need_effect',
        need: '캐시백 시행 전후 결제·매출 변화',
        fit: 'unavailable',
        sources: [],
        reason: '실제 대구로페이 결제 자료와 정책 시행 전후 매출 자료가 없습니다.',
        data_request: {
          data: '캐시백 시행 전후 가맹점 결제·매출 패널',
          granularity: '가맹점·월 단위, 시행 전후 비교 기간 포함',
          enables: '효과 분석은 이 시스템의 범위 밖이지만, 별도 정책 평가 연구의 기초 자료가 됩니다.',
          where_to_find: '제공처 확인 필요',
        },
        warnings: [{ level: 'high', text: '대리지표로도 효과를 추정하지 않습니다.', evidence: 'CLAUDE.md 배분 확정 사항' }],
        decision_required: false,
        default_decision: 'exclude',
      },
    ],
    axes: [],
    deliverables: [],
    out_of_scope: [
      { request: '캐시백 지급에 따른 매출 증가 규모', reason: '결제·매출 자료가 없고, 캐시백의 소비 이동·매출 효과 예측은 이 시스템의 범위 밖입니다.' },
    ],
    execution_steps: [],
    caveat_summary: '요청을 수행할 근거 데이터가 없어 분석을 진행하지 않습니다. 우선 검토 후보 찾기로 질문을 바꾸면 분석할 수 있습니다.',
  }
  r.push(tEnd + 200, 'plan', { plan })
  r.done(tEnd + 260)
  writeFixture('plan.effect.json', 'effect', 'plan', query, r.events)
}

// ---------- 시나리오 4: 준비되지 않은 질문 (mock 전용) ----------
{
  const query = ''
  const r = recorder('plan', query, 'mock_plan_unsupported')
  r.start()
  r.step(300, 1000, 's1', '보유 자료 확인', 'get_data_inventory', 'done', `원본 파일 ${fmt(raw.tree.file_count)}개`)
  r.step(1100, 1800, 's2', '계획 정리', 'submit_plan', 'warn', '시연 모드에서 준비되지 않은 질문')
  const tEnd = r.say(1900, '지금은 시연 모드라 준비된 질문만 분석할 수 있습니다. 실제 AI가 연결되면 이 질문도 계획을 세웁니다.')
  const plan = {
    schema_version: 'plan.v1',
    query,
    in_scope: false,
    understanding: {
      summary: '시연(mock) 모드에서는 이 질문의 분석 계획이 준비돼 있지 않습니다.',
      goal: '확인 필요', region: '대구광역시', spatial_unit: '확인 필요', target_rule: '확인 필요', time_basis: '확인 필요',
    },
    assumptions: [],
    data_needs: [],
    axes: [],
    deliverables: [],
    out_of_scope: [{ request: '입력한 질문', reason: '시연 모드는 준비된 질문만 재생합니다. 실제 AI 연결 후 분석할 수 있습니다.' }],
    execution_steps: [],
    caveat_summary: '시연 모드 제한입니다.',
  }
  r.push(tEnd + 200, 'plan', { plan })
  r.done(tEnd + 260)
  writeFixture('plan.unsupported.json', 'unsupported', 'plan', query, r.events)
}

console.log({ nTarget, nClassified, nAxis2Null, n5, n3, n0, t2, t1, t0, nTierNull, type8Share, budgetEok })

// 정책 3안 · 예산 시나리오 레지스트리.
// 모든 수치는 meta.json / allocation.json 에서 읽는다. 여기서 새로 계산하지 않는다.

// 정책 A/B/C — allocation.json 의 rate_a / rate_b / rate_c 열에 대응
export function buildPolicies(meta) {
  const desc = meta.policy?.descriptions ?? {}
  const metrics = meta.policy?.metrics ?? {}
  return [
    { id: 'a_flat', short: 'A', label: 'A 현행 일괄', rateField: 'rate_a', description: desc.a_flat, metrics: metrics.a_flat ?? null },
    { id: 'b_uniform', short: 'B', label: 'B 균등 배분', rateField: 'rate_b', description: desc.b_uniform, metrics: metrics.b_uniform ?? null },
    { id: 'c_priority', short: 'C', label: 'C 우선순위 차등', rateField: 'rate_c', description: desc.c_priority, metrics: metrics.c_priority ?? null },
  ]
}

// 사전 계산된 예산 시나리오 3개뿐이다. 임의 예산값의 배분은 계산하지 않는다.
// rateField 는 allocation.json 의 실제 열 이름.
const SCENARIO_FIELDS = {
  'x0.7': 'rate_c_budget_x07',
  'x1.0': 'rate_c',
  'x1.3': 'rate_c_budget_x13',
}

export function buildBudgetScenarios(meta) {
  const s = meta.sensitivity?.budget ?? {}
  return Object.entries(SCENARIO_FIELDS)
    .filter(([id]) => s[id])
    .map(([id, rateField]) => ({
      id,
      rateField,
      label: id.replace('x', '×'),
      budgetEok: s[id].budget_eok,
      costEok: s[id].cost_eok,
      unspentEok: s[id].unspent_eok,
      n3p: s[id].n_3p,
      n5p: s[id].set5_vs_base?.n_new ?? null,
      nSkipped: s[id].n_skipped_by_budget,
      qUsed: s[id].q_used,
      step: s[id].step,
      jaccard5: s[id].set5_vs_base?.jaccard ?? null,
      jaccard3: s[id].set3_vs_base?.jaccard ?? null,
    }))
}

// 입력 예산(억)에 가장 가까운 사전계산 시나리오. 재계산이 아니라 "가장 가까운 것 표시"다.
export function nearestScenario(scenarios, eok) {
  if (!scenarios.length) return null
  if (eok == null || !Number.isFinite(eok)) return scenarios.find((s) => s.id === 'x1.0') ?? scenarios[0]
  return scenarios.reduce((best, s) =>
    Math.abs(s.budgetEok - eok) < Math.abs(best.budgetEok - eok) ? s : best,
  )
}

// 비교표 행 정의 — meta.policy.metrics 의 키를 그대로 읽는다.
export const COMPARE_ROWS = [
  { key: 'budget_used_eok', label: '예산 사용액', fmt: 'eok' },
  { key: 'budget_use_rate', label: '예산 소진율', fmt: 'pct' },
  { key: 'grids_covered', label: '커버 격자 수', fmt: 'int' },
  { key: 'stores_covered', label: '지원 점포 수', fmt: 'int' },
  { key: 'vulnerable_V1_budget_share', label: '취약 V1 도달 예산비', fmt: 'pct' },
  { key: 'vulnerable_V2_budget_share', label: '취약 V2 도달 예산비', fmt: 'pct' },
  { key: 'gini_budget_by_grid', label: '지니 (격자별 배정액)', fmt: 'num' },
  { key: 'gini_budget_per_store', label: '지니 (1점포당)', fmt: 'num' },
]

export function fmtMetric(v, fmt) {
  if (v == null) return null
  if (fmt === 'eok') return `${v.toLocaleString('ko-KR')}억`
  if (fmt === 'pct') return `${(v * 100).toFixed(1)}%`
  if (fmt === 'int') return v.toLocaleString('ko-KR')
  if (fmt === 'num') return v.toFixed(4)
  return String(v)
}

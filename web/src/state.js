// 정Check 시연 공통 상태.
// 한 번의 검토(run) = 질문 → 계획 스트림(plan) → 사용자 선택·승인 → 실행 스트림(execute) → 결과물.
// AI 이벤트 형식은 docs/AI_HANDOFF.md §4.3.
import { REPRESENTATIVE_QUESTION, STAGE_IDS, stageIndex } from './demoScenario.js'

const HISTORY_KEY = 'jungcheck.reviewHistory.v2'
const HISTORY_LIMIT = 10
const ASSETS_KEY = 'jungcheck.savedAssets.v1'
const ASSETS_LIMIT = 20
const LAST_STAGE = STAGE_IDS.length - 1

export const initialState = {
  stage: 'REQUEST',
  requestSession: 0,
  furthestStage: 0,
  demoMode: true,
  aiSpeed: 1,
  query: '',
  submittedQuery: null,
  requestError: null,
  run: null,
  activeTab: 'plan',
  // 지도 탭에서 보고 있는 레이어 (map 결과물 또는 새 축). 없으면 첫 레이어.
  mapLayerId: null,
  // 검토 기록: 질문, 도달한 가장 먼 단계, 완료된 계획·결과물 스냅샷. 브라우저에만 저장한다.
  history: [],
  currentHistoryId: null,
  // 생성 자료에 저장한 축·데이터. 사용자가 결과물의 '생성 자료에 저장' 버튼으로만 추가한다.
  savedAssets: [],
  selected: null,
  metrics: null,
  metricsLoading: false,
}

let runCounter = 0

function newPhase() {
  return { status: 'streaming', steps: [], text: '', error: null }
}

// 실행 스트림마다 새 id — 취소 후 재시도해도 이전 스트림 이벤트가 섞이지 않는다.
function newExecute() {
  runCounter += 1
  return { ...newPhase(), id: runCounter, artifacts: [] }
}

function newRun({ autoApprove = false, instant = false } = {}) {
  runCounter += 1
  return {
    id: runCounter,
    scenario: null,
    executable: false,
    autoApprove,
    instant,
    plan: { ...newPhase(), data: null },
    decisions: {},
    approved: false,
    execute: null,
  }
}

// ---------- 검토 기록 ----------
export function loadInitialState() {
  try {
    const saved = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]')
    const history = Array.isArray(saved)
      ? saved.filter((item) => item && typeof item.query === 'string' && item.query)
      : []
    return { ...initialState, history: history.slice(0, HISTORY_LIMIT), savedAssets: loadSavedAssets() }
  } catch {
    return initialState
  }
}

function loadSavedAssets() {
  try {
    const saved = JSON.parse(localStorage.getItem(ASSETS_KEY) ?? '[]')
    return Array.isArray(saved) ? saved.filter((item) => item?.id && item?.name).slice(0, ASSETS_LIMIT) : []
  } catch {
    return []
  }
}

export function saveAssets(assets) {
  try {
    localStorage.setItem(ASSETS_KEY, JSON.stringify(assets))
    return true
  } catch {
    return false
  }
}

// 같은 질문에서 같은 자료를 다시 저장하면 새로 쌓지 않고 갱신한다.
export const assetKey = (query, artifact) => `${query}::${artifact.save?.asset_id ?? artifact.id}`

function assetFromArtifact(artifact, query) {
  const base = {
    id: `asset_${Date.now()}`,
    key: assetKey(query, artifact),
    kind: artifact.save.kind,
    name: artifact.save.name,
    description: artifact.save.description,
    origin: 'AI 생성 · 검증 전',
    query,
    created_at: new Date().toISOString(),
  }
  if (artifact.kind === 'axis') {
    return {
      ...base,
      definition: { formula_display: artifact.formula_display, spec: artifact.spec, null_rule: artifact.null_rule },
      stats: artifact.stats,
      values: artifact.values,
    }
  }
  return {
    ...base,
    definition: { columns: artifact.columns.map((column) => column.label) },
    stats: { rows: artifact.rows.length },
    data: { columns: artifact.columns, rows: artifact.rows },
  }
}

export function saveHistory(history) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history))
  } catch {
    // 용량 초과·차단 시 스냅샷 없이 질문과 단계만 저장한다.
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history.map(({ snapshot: _snapshot, ...rest }) => rest)))
    } catch {
      // 저장이 막히면 이번 화면에서만 유지한다.
    }
  }
}

// 스트리밍이 끝난 단계만 스냅샷으로 남긴다.
function snapshotOf(run) {
  if (!run || run.plan.status !== 'done' || !run.plan.data) return null
  const execute = run.execute?.status === 'done'
    ? { steps: run.execute.steps, text: run.execute.text, artifacts: run.execute.artifacts }
    : null
  return {
    scenario: run.scenario,
    executable: run.executable,
    plan: { steps: run.plan.steps, text: run.plan.text, data: run.plan.data },
    decisions: run.decisions,
    approved: run.approved && Boolean(execute),
    execute,
  }
}

function recordSubmission(state, query) {
  const previous = state.history.find((item) => item.query === query)
  const entry = {
    id: previous?.id ?? `${Date.now()}`,
    query,
    submittedAt: new Date().toISOString(),
    furthestStage: 1,
    snapshot: null,
  }
  return {
    history: [entry, ...state.history.filter((item) => item.id !== entry.id)].slice(0, HISTORY_LIMIT),
    currentHistoryId: entry.id,
  }
}

function syncHistory(state) {
  if (!state.currentHistoryId) return state
  const snapshot = snapshotOf(state.run)
  return {
    ...state,
    history: state.history.map((item) =>
      item.id === state.currentHistoryId
        ? { ...item, furthestStage: Math.max(item.furthestStage, state.furthestStage), snapshot: snapshot ?? item.snapshot }
        : item,
    ),
  }
}

// ---------- AI 이벤트 반영 ----------
function upsertStep(steps, step) {
  const index = steps.findIndex((item) => item.id === step.id)
  if (index < 0) return [...steps, step]
  const next = steps.slice()
  next[index] = { ...next[index], ...step }
  return next
}

function applyPhaseEvent(phase, event) {
  switch (event.type) {
    case 'status':
      return { ...phase, steps: upsertStep(phase.steps, event.step) }
    case 'message_delta':
      return { ...phase, text: phase.text + event.text }
    case 'error':
      return { ...phase, status: 'error', error: { code: event.code, message: event.message, retryable: event.retryable } }
    case 'run_completed':
      return phase.status === 'streaming' ? { ...phase, status: 'done' } : phase
    default:
      return phase
  }
}

const TAB_OF_KIND = { report: 'report', chart: 'charts', map: 'map', table: 'table', axis: 'assets' }

function reduceAiEvent(state, { phase, runId, event }) {
  const run = state.run
  if (!run || run.id !== runId) return state

  if (phase === 'plan') {
    let plan = applyPhaseEvent(run.plan, event)
    let decisions = run.decisions
    if (event.type === 'plan') {
      plan = { ...plan, data: event.plan }
      decisions = Object.fromEntries(
        (event.plan.data_needs ?? []).map((need) => [need.id, need.default_decision ?? 'accept']),
      )
    }
    return { ...state, run: { ...run, plan, decisions } }
  }

  if (!run.execute) return state
  let execute = applyPhaseEvent(run.execute, event)
  let next = state
  if (event.type === 'artifact') {
    const artifacts = execute.artifacts.filter((item) => item.id !== event.artifact.id)
    execute = { ...execute, artifacts: [...artifacts, event.artifact] }
    // 첫 결과물이 나오면 오른쪽 패널을 그 결과물로 넘긴다.
    if (!run.execute.artifacts.length) next = { ...next, activeTab: TAB_OF_KIND[event.artifact.kind] ?? next.activeTab }
  }
  if (event.type === 'run_completed') {
    const reached = run.autoApprove ? LAST_STAGE : stageIndex('RESULT')
    next = {
      ...next,
      stage: 'RESULT',
      furthestStage: Math.max(next.furthestStage, reached),
      activeTab: execute.artifacts.some((item) => item.kind === 'report') ? 'report' : next.activeTab,
    }
  }
  return syncHistory({ ...next, run: { ...run, execute } })
}

const TAB_OF_STAGE = { PLAN: 'plan', EXPORT: 'export' }

export function reducer(state, action) {
  switch (action.type) {
    case 'RESET_REQUEST':
      return {
        ...initialState,
        demoMode: state.demoMode,
        aiSpeed: state.aiSpeed,
        history: state.history,
        savedAssets: state.savedAssets,
        requestSession: state.requestSession + 1,
      }
    case 'TOGGLE_DEMO':
      return { ...state, demoMode: !state.demoMode }
    case 'SET_SPEED':
      return { ...state, aiSpeed: action.speed }
    case 'SET_STAGE': {
      const index = stageIndex(action.stage)
      if (index < 0 || index > state.furthestStage) return state
      return { ...state, stage: action.stage, activeTab: TAB_OF_STAGE[action.stage] ?? state.activeTab }
    }
    // 내보내기 탭은 단계 막대의 '내보내기'와 같이 움직인다.
    case 'SET_TAB': {
      if (action.tab === 'export') return reducer(state, { type: 'GO_EXPORT' })
      const stage = state.stage === 'EXPORT' ? 'RESULT' : state.stage
      return { ...state, stage, activeTab: action.tab }
    }
    // 새 축의 '지도에서 보기': 지도 탭으로 가서 그 레이어를 켠다.
    case 'SHOW_MAP_LAYER': {
      const stage = state.stage === 'EXPORT' ? 'RESULT' : state.stage
      return { ...state, stage, activeTab: 'map', mapLayerId: action.id, selected: null }
    }
    case 'SET_MAP_LAYER':
      return { ...state, mapLayerId: action.id }
    case 'SET_QUERY': {
      const query = action.value
      const invalidatesSubmission =
        state.submittedQuery != null && query.trim() !== state.submittedQuery
      return {
        ...state,
        query,
        submittedQuery: invalidatesSubmission ? null : state.submittedQuery,
        furthestStage: invalidatesSubmission ? 0 : state.furthestStage,
        run: invalidatesSubmission ? null : state.run,
        currentHistoryId: invalidatesSubmission ? null : state.currentHistoryId,
        requestError: null,
      }
    }
    // 시연용: 대표 질문을 입력창에 넣고 시작 화면으로 돌아간다(제출하지 않음).
    case 'USE_RECOMMENDED_QUERY':
      return {
        ...state,
        stage: 'REQUEST',
        query: action.query,
        submittedQuery: null,
        furthestStage: 0,
        run: null,
        currentHistoryId: null,
        requestError: null,
      }
    case 'SUBMIT_REQUEST': {
      const query = state.query.trim()
      if (!query) return { ...state, requestError: '정책 질문을 입력해 주세요.' }
      return {
        ...state,
        query,
        submittedQuery: query,
        requestError: null,
        stage: 'PLAN',
        furthestStage: 1,
        run: newRun(),
        activeTab: 'plan',
        selected: null,
        ...recordSubmission(state, query),
      }
    }
    // 시연용: 대표 질문을 로딩 없이 계획 → 기본 선택으로 승인 → 실행까지 돌려 모든 단계를 연다.
    case 'UNLOCK_ALL_STAGES': {
      const query = REPRESENTATIVE_QUESTION
      return {
        ...state,
        query,
        submittedQuery: query,
        requestError: null,
        stage: 'PLAN',
        furthestStage: 1,
        run: newRun({ autoApprove: true, instant: true }),
        activeTab: 'plan',
        selected: null,
        ...recordSubmission(state, query),
      }
    }
    case 'AI_PLAN_STARTED': {
      if (!state.run || state.run.id !== action.runId) return state
      return { ...state, run: { ...state.run, scenario: action.scenario, executable: action.executable } }
    }
    case 'AI_EVENT': {
      const next = reduceAiEvent(state, action)
      return action.phase === 'plan' && action.event.type === 'run_completed' ? syncHistory(next) : next
    }
    case 'SET_DECISION': {
      if (!state.run || state.run.approved) return state
      return { ...state, run: { ...state.run, decisions: { ...state.run.decisions, [action.needId]: action.value } } }
    }
    case 'APPROVE_PLAN': {
      const run = state.run
      if (!run || run.approved || run.plan.status !== 'done' || !run.plan.data?.in_scope || !run.executable) return state
      return syncHistory({
        ...state,
        stage: 'RUNNING',
        furthestStage: Math.max(state.furthestStage, stageIndex('RUNNING')),
        run: { ...run, approved: true, execute: newExecute() },
      })
    }
    case 'CANCEL_RUN': {
      const run = state.run
      if (!run) return state
      if (run.plan.status === 'streaming') {
        return { ...state, run: { ...run, plan: { ...run.plan, status: 'cancelled' } } }
      }
      if (run.execute?.status === 'streaming') {
        return { ...state, run: { ...run, approved: false, execute: { ...run.execute, status: 'cancelled' } } }
      }
      return state
    }
    case 'RETRY_PLAN': {
      if (!state.submittedQuery) return state
      return { ...state, stage: 'PLAN', furthestStage: 1, run: newRun(), activeTab: 'plan', selected: null }
    }
    case 'RETRY_EXECUTE': {
      const run = state.run
      if (!run || !run.plan.data) return state
      return {
        ...state,
        stage: 'RUNNING',
        run: { ...run, approved: true, execute: newExecute() },
      }
    }
    // 승인 후 선택을 바꾸고 싶을 때: 결과물을 비우고 계획 확인으로 돌아간다.
    case 'REVISE_PLAN': {
      const run = state.run
      if (!run?.approved || run.execute?.status === 'streaming') return state
      return syncHistory({
        ...state,
        stage: 'PLAN',
        furthestStage: stageIndex('PLAN'),
        activeTab: 'plan',
        selected: null,
        run: { ...run, approved: false, execute: null },
      })
    }
    case 'EDIT_REQUEST':
      return { ...state, stage: 'REQUEST', requestSession: state.requestSession + 1 }
    case 'GO_EXPORT': {
      if (state.run?.execute?.status !== 'done') return state
      return syncHistory({ ...state, stage: 'EXPORT', furthestStage: LAST_STAGE, activeTab: 'export' })
    }
    // 검토 기록에서 선택: 저장된 계획·결과물을 로딩 없이 복원하고 도달했던 가장 먼 단계를 연다.
    case 'OPEN_HISTORY': {
      const entry = state.history.find((item) => item.id === action.id)
      if (!entry) return state
      const snap = entry.snapshot
      if (!snap) {
        return { ...state, stage: 'REQUEST', query: entry.query, submittedQuery: null, furthestStage: 0, run: null, currentHistoryId: null }
      }
      runCounter += 1
      const execute = snap.execute ? { status: 'done', error: null, id: runCounter, ...snap.execute } : null
      const reachable = execute ? Math.min(entry.furthestStage, LAST_STAGE) : 1
      return {
        ...state,
        query: entry.query,
        submittedQuery: entry.query,
        requestError: null,
        run: {
          id: runCounter,
          scenario: snap.scenario,
          executable: snap.executable,
          autoApprove: false,
          instant: false,
          plan: { status: 'done', error: null, ...snap.plan },
          decisions: snap.decisions,
          approved: snap.approved,
          execute,
        },
        stage: execute ? 'RESULT' : 'PLAN',
        furthestStage: Math.max(1, reachable),
        activeTab: execute ? 'report' : 'plan',
        currentHistoryId: entry.id,
        selected: null,
      }
    }
    case 'SAVE_ASSET': {
      const { artifact } = action
      if (!artifact?.save || !state.submittedQuery) return state
      const asset = assetFromArtifact(artifact, state.submittedQuery)
      const rest = state.savedAssets.filter((item) => item.key !== asset.key)
      return { ...state, savedAssets: [asset, ...rest].slice(0, ASSETS_LIMIT) }
    }
    case 'REMOVE_ASSET':
      return { ...state, savedAssets: state.savedAssets.filter((item) => item.id !== action.id) }
    case 'CLEAR_HISTORY':
      return { ...state, history: [], currentHistoryId: null }
    case 'SELECT_GRID':
      return { ...state, selected: action.gridCd }
    case 'METRICS_PENDING':
      return { ...state, metricsLoading: true }
    case 'METRICS_OK':
      return { ...state, metrics: action.metrics, metricsLoading: false }
    case 'METRICS_FAIL':
      return { ...state, metricsLoading: false }
    default:
      return state
  }
}

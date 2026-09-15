// 정Check 시연 공통 상태. 세부 단계 데이터는 후속 화면에서 확장한다.
import { REPRESENTATIVE_QUESTION, STAGE_IDS } from './demoScenario.js'

const HISTORY_KEY = 'jungcheck.reviewHistory.v1'
const HISTORY_LIMIT = 10

export const initialState = {
  stage: 'REQUEST',
  requestSession: 0,
  furthestStage: 0,
  demoMode: true,
  query: '',
  submittedQuery: null,
  requestError: null,
  // 검토 기록: 제출한 질문과 그 질문으로 도달한 가장 먼 단계. 브라우저에만 저장한다.
  history: [],
  currentHistoryId: null,
  sidebarCollapsed: false,
  layerId: 'overview',
  showNonTarget: false,
  selected: null,
  metrics: null,
  metricsLoading: false,
}

// 저장소 접근이 막힌 환경(시크릿 창 등)에서도 앱은 빈 기록으로 동작한다.
export function loadInitialState() {
  try {
    const saved = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]')
    const history = Array.isArray(saved)
      ? saved.filter((item) => item && typeof item.query === 'string' && item.query)
      : []
    return { ...initialState, history: history.slice(0, HISTORY_LIMIT) }
  } catch {
    return initialState
  }
}

export function saveHistory(history) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history))
  } catch {
    // 저장 실패 시 이번 화면에서만 기록을 유지한다.
  }
}

// 질문 제출을 기록에 반영한다. 같은 질문은 하나로 합쳐 맨 위로 올린다.
function recordSubmission(state, query, furthestStage) {
  const previous = state.history.find((item) => item.query === query)
  const entry = {
    id: previous?.id ?? `${Date.now()}`,
    query,
    submittedAt: new Date().toISOString(),
    furthestStage: Math.max(previous?.furthestStage ?? 0, furthestStage),
  }
  return {
    history: [entry, ...state.history.filter((item) => item.id !== entry.id)].slice(0, HISTORY_LIMIT),
    currentHistoryId: entry.id,
  }
}

function withHistoryProgress(state, furthestStage) {
  if (!state.currentHistoryId) return state.history
  return state.history.map((item) =>
    item.id === state.currentHistoryId
      ? { ...item, furthestStage: Math.max(item.furthestStage, furthestStage) }
      : item,
  )
}

function submit(state, rawQuery, furthestStage, stage) {
  const query = rawQuery.trim()
  return {
    ...state,
    query,
    submittedQuery: query,
    requestError: null,
    stage,
    furthestStage,
    ...recordSubmission(state, query, furthestStage),
  }
}

export function reducer(state, action) {
  switch (action.type) {
    case 'RESET_REQUEST':
      return {
        ...initialState,
        demoMode: state.demoMode,
        history: state.history,
        requestSession: state.requestSession + 1,
      }
    case 'TOGGLE_DEMO':
      return { ...state, demoMode: !state.demoMode }
    case 'SET_STAGE': {
      const stageIndex = STAGE_IDS.indexOf(action.stage)
      return stageIndex >= 0 && stageIndex <= state.furthestStage
        ? { ...state, stage: action.stage }
        : state
    }
    // 현재 단계의 확인 버튼. 제출 전(REQUEST)에는 SUBMIT_REQUEST 만 다음 단계를 연다.
    case 'ADVANCE_STAGE': {
      const stageIndex = STAGE_IDS.indexOf(state.stage)
      if (stageIndex < 1 || stageIndex >= STAGE_IDS.length - 1) return state
      const next = stageIndex + 1
      const furthestStage = Math.max(state.furthestStage, next)
      return {
        ...state,
        stage: STAGE_IDS[next],
        furthestStage,
        history: withHistoryProgress(state, furthestStage),
      }
    }
    case 'SET_QUERY': {
      const query = action.value
      const invalidatesSubmission =
        state.submittedQuery != null && query.trim() !== state.submittedQuery
      return {
        ...state,
        query,
        submittedQuery: invalidatesSubmission ? null : state.submittedQuery,
        furthestStage: invalidatesSubmission ? 0 : state.furthestStage,
        currentHistoryId: invalidatesSubmission ? null : state.currentHistoryId,
        requestError: null,
      }
    }
    // 시연용: 대표 질문을 입력창에 넣고 시작 화면으로 돌아간다(제출은 하지 않음).
    case 'USE_RECOMMENDED_QUERY':
      return {
        ...state,
        stage: 'REQUEST',
        query: action.query,
        submittedQuery: null,
        furthestStage: 0,
        currentHistoryId: null,
        requestError: null,
      }
    case 'SUBMIT_REQUEST': {
      if (!state.query.trim()) {
        return { ...state, requestError: '정책 질문을 입력해 주세요.' }
      }
      return submit(state, state.query, Math.max(state.furthestStage, 1), 'CONFIRM')
    }
    // 시연용: 모든 단계를 연다. 제출된 질문이 없으면 대표 질문을 제출한 것으로 본다.
    case 'UNLOCK_ALL_STAGES': {
      const last = STAGE_IDS.length - 1
      const query = state.submittedQuery ?? REPRESENTATIVE_QUESTION
      return submit(state, query, last, state.stage)
    }
    // 검토 기록에서 선택: 그 질문으로 도달했던 가장 먼 단계를 연다.
    case 'OPEN_HISTORY': {
      const entry = state.history.find((item) => item.id === action.id)
      if (!entry) return state
      const furthestStage = Math.max(1, Math.min(entry.furthestStage, STAGE_IDS.length - 1))
      return {
        ...state,
        query: entry.query,
        submittedQuery: entry.query,
        requestError: null,
        stage: STAGE_IDS[furthestStage],
        furthestStage,
        currentHistoryId: entry.id,
        selected: null,
      }
    }
    case 'CLEAR_HISTORY':
      return { ...state, history: [], currentHistoryId: null }
    case 'TOGGLE_SIDEBAR':
      return { ...state, sidebarCollapsed: !state.sidebarCollapsed }
    case 'SET_LAYER':
      return { ...state, layerId: action.layerId }
    case 'SET_NON_TARGET':
      return { ...state, showNonTarget: action.value }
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

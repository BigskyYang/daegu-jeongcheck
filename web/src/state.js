// 시연 전체 상태를 useReducer 하나로 관리한다 (Redux/Zustand 미사용).

export const initialState = {
  step: 1, // ① 지도 ② 정책비교 ③ 등록 ④ 결제 ⑤ 변경시도

  // ① 지도
  layerId: 'type',
  showNonTarget: false,
  selected: null,
  metrics: null,
  metricsLoading: false,

  // ② 예산·정책 선택 (정적 데이터만 사용)
  budgetInputEok: null, // null = meta 기본값 사용
  scenarioId: 'x1.0',
  policyId: 'c_priority',

  // API 상태
  apiReady: { status: 'idle', data: null, error: null },
  manifest: { status: 'idle', data: null, error: null },

  // ③ 등록
  register: { status: 'idle', data: null, error: null, already: false },
  policySnapshot: null,

  // ④ 결제
  paymentAmount: 100000,
  spend: { status: 'idle', data: null, error: null },
  policyBudget: null,
  spendHistory: { count: 0, items: [] },
  gridKeyToCd: {},

  // ⑤ 변경 시도
  change: { status: 'idle', data: null, error: null, attempted: null },
  changeHistory: { count: 0, items: [] },
}

const pending = { status: 'pending', data: null, error: null }
const ok = (data) => ({ status: 'ok', data, error: null })
const fail = (error) => ({ status: 'error', data: null, error })

export function reducer(state, action) {
  switch (action.type) {
    case 'SET_STEP':
      return { ...state, step: action.step }

    // ---- ① 지도 ----
    case 'SET_LAYER':
      return { ...state, layerId: action.layerId }
    case 'SET_NON_TARGET':
      return { ...state, showNonTarget: action.value }
    case 'SELECT_GRID':
      return { ...state, selected: action.gridCd, spend: initialState.spend }
    case 'METRICS_PENDING':
      return { ...state, metricsLoading: true }
    case 'METRICS_OK':
      return { ...state, metrics: action.metrics, metricsLoading: false }
    case 'METRICS_FAIL':
      return { ...state, metricsLoading: false }

    // ---- ② 정책·예산 ----
    case 'SET_BUDGET_INPUT':
      return { ...state, budgetInputEok: action.value }
    case 'SET_SCENARIO':
      return { ...state, scenarioId: action.scenarioId }
    case 'SET_POLICY':
      // 정책을 고르면 지도는 해당 정책의 캐시백률 레이어로 전환한다.
      return { ...state, policyId: action.policyId, layerId: 'rate' }

    // ---- API 공통 ----
    case 'READY_PENDING':
      return { ...state, apiReady: pending }
    case 'READY_OK':
      return { ...state, apiReady: ok(action.data) }
    case 'READY_FAIL':
      return { ...state, apiReady: fail(action.error) }
    case 'MANIFEST_OK':
      return { ...state, manifest: ok(action.data) }
    case 'MANIFEST_FAIL':
      return { ...state, manifest: fail(action.error) }

    // ---- ③ 등록 ----
    case 'REGISTER_PENDING':
      return { ...state, register: { ...pending, already: false } }
    case 'REGISTER_OK':
      return { ...state, register: { ...ok(action.data), already: false } }
    case 'REGISTER_ALREADY':
      // 409 는 오류가 아니라 "이미 등록됨" 상태다.
      return { ...state, register: { status: 'ok', data: null, error: null, already: true } }
    case 'REGISTER_FAIL':
      return { ...state, register: { ...fail(action.error), already: false } }
    case 'POLICY_SNAPSHOT':
      return { ...state, policySnapshot: action.data }

    // ---- ④ 결제 ----
    case 'SET_PAYMENT_AMOUNT':
      return { ...state, paymentAmount: action.value }
    case 'SPEND_PENDING':
      return { ...state, spend: pending }
    case 'SPEND_OK':
      return {
        ...state,
        spend: ok(action.data),
        gridKeyToCd: action.data?.grid_key
          ? { ...state.gridKeyToCd, [action.data.grid_key]: action.data.grid_cd }
          : state.gridKeyToCd,
      }
    case 'SPEND_FAIL':
      return { ...state, spend: fail(action.error) }
    case 'POLICY_BUDGET':
      return { ...state, policyBudget: action.data }
    case 'SPEND_HISTORY':
      return { ...state, spendHistory: action.data }

    // ---- ⑤ 변경 시도 ----
    case 'CHANGE_PENDING':
      return { ...state, change: { ...pending, attempted: action.attempted } }
    case 'CHANGE_OK':
      return { ...state, change: { ...ok(action.data), attempted: state.change.attempted } }
    case 'CHANGE_FAIL':
      return { ...state, change: { ...fail(action.error), attempted: state.change.attempted } }
    case 'CHANGE_HISTORY':
      return { ...state, changeHistory: action.data }

    default:
      return state
  }
}

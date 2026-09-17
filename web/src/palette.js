// 색상 팔레트만 코드에 둔다 (라벨·임계값·격자수는 meta.json 에서 읽는다).
//
// 지도 색 규칙 (모든 레이어 공통)
// - 순서가 없는 범주(유형)  → TYPE_PALETTE: 서로 구별되는 색
// - 순서가 있는 구간(캐시백 0/3/5%p, 축 高/低, 새 축 분위수 구간) → ORDERED_RAMP 한 가지:
//   낮음 = 연한 주황, 높음 = 진한 빨강. 구간 수가 달라도 같은 램프에서 고르게 뽑는다.
// - 값 없음(null) → NULL_COLOR 회색. 0 과 구분한다.
// 초록은 앱 UI·분석 전 범위 표시에 쓰므로 결과 레이어에는 쓰지 않는다.

// 순서형 단계 색 (ColorBrewer OrRd 5단계)
export const ORDERED_RAMP = ['#fdd49e', '#fdbb84', '#fc8d59', '#e34a33', '#b30000']

// n 개 구간에 쓸 색을 램프 양 끝을 포함해 고르게 뽑는다. n > 램프 길이면 마지막 색을 반복한다.
export function orderedColors(n) {
  if (n <= 1) return n === 1 ? [ORDERED_RAMP[ORDERED_RAMP.length - 1]] : []
  const last = ORDERED_RAMP.length - 1
  return Array.from({ length: n }, (_, i) => ORDERED_RAMP[Math.min(Math.round((i * last) / (n - 1)), last)])
}

const [LOW, MID, HIGH] = orderedColors(3)

// 8유형 카테고리 색 — type_id 1..8 → 인덱스 0..7
export const TYPE_PALETTE = [
  '#4E79A7', // 1
  '#F28E2B', // 2
  '#59A14F', // 3
  '#B07AA1', // 4
  '#76B7B2', // 5
  '#B6A400', // 6
  '#E15759', // 7
  '#9C755F', // 8
]

// 축 등급 (중앙값 2분할)
export const CLASS_PALETTE = {
  '高': HIGH,
  '低': LOW,
}

// 캐시백률 rate_c (decimal fraction)
export const RATE_PALETTE = {
  '0': LOW,
  '0.03': MID,
  '0.05': HIGH,
}

// null = "미관측/비적용" — 0 과 구분되는 별도 색
export const NULL_COLOR = '#9aa0a6'

// 분석 전 REQUEST 지도: 결과 등급을 드러내지 않는 단일 색
export const OVERVIEW_COLOR = '#d7e6dc'

// analysis_target=false 격자 (토글 on 일 때만 렌더)
export const NONTARGET_STYLE = {
  color: '#bdbdbd',
  weight: 0.3,
  fill: true,
  fillColor: '#bdbdbd',
  fillOpacity: 0.05,
}

export const TARGET_STROKE = { color: '#333', weight: 0.4 }
export const SELECT_STYLE = { color: '#000', weight: 3, fill: false }

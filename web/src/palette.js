// 색상 팔레트만 코드에 둔다 (라벨·임계값·격자수는 meta.json 에서 읽는다).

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
  '高': '#d73027',
  '低': '#4575b4',
}

// 캐시백률 rate_c (decimal fraction)
export const RATE_PALETTE = {
  '0': '#e0e0e0',
  '0.03': '#fdae61',
  '0.05': '#d73027',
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

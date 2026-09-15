// 시연 5단계. 해석 로딩은 막대의 칸이 아니라 '분석 계획 확인'의 로딩 상태다.
export const DEMO_STAGES = [
  { id: 'REQUEST', number: 1, label: '정책 탐색' },
  { id: 'PLAN', number: 2, label: '분석 계획 확인' },
  { id: 'RUNNING', number: 3, label: '분석 실행' },
  { id: 'RESULT', number: 4, label: '결과 검토' },
  { id: 'EXPORT', number: 5, label: '내보내기' },
]

export const STAGE_IDS = DEMO_STAGES.map((item) => item.id)
export const stageIndex = (id) => STAGE_IDS.indexOf(id)

export const REPRESENTATIVE_QUESTION =
  '대구로페이 추가 캐시백을 상권별로 차등 지원하려고 해. 우선 검토할 지역을 보여줘.'

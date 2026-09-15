// 시연 6단계. 단계 이동 규칙은 state.js, 단계별 패널 내용은 WorkflowPanel.jsx.
export const DEMO_STAGES = [
  {
    id: 'REQUEST',
    number: 1,
    label: '정책 탐색',
    title: '어떤 정책을 검토할까요?',
  },
  {
    id: 'CONFIRM',
    number: 2,
    label: '요청 확인',
    title: '요청 내용을 확인합니다',
    description: '분석을 시작하기 전에 질문을 어떻게 이해했는지 확인해 주세요.',
  },
  {
    id: 'DATA_REVIEW',
    number: 3,
    label: '데이터 검토',
    title: '보유 데이터로 분석할 수 있는지 검토합니다',
    description: '기존 분석 자료를 쓸 수 있는지, 원본에서 새 데이터와 축을 만들 수 있는지 확인합니다.',
  },
  {
    id: 'RUNNING',
    number: 4,
    label: '분석 실행',
    title: '검토한 계획으로 분석을 실행합니다',
    description: '검증된 격자 데이터와 사전 계산된 분석 산출물을 불러옵니다.',
  },
  {
    id: 'RESULT',
    number: 5,
    label: '결과 검토',
    title: '우선 검토 후보를 지도에서 확인합니다',
    description: '이 결과는 지원 대상 확정이 아니라 정책 담당자가 검토할 후보입니다.',
  },
  {
    id: 'EXPORT',
    number: 6,
    label: '내보내기',
    title: '검토 결과를 내보냅니다',
    description: '결과 검토에서 확인한 우선 검토 후보를 파일로 저장합니다.',
  },
]

export const STAGE_IDS = DEMO_STAGES.map((item) => item.id)

export const REPRESENTATIVE_QUESTION =
  '대구로페이 추가 캐시백을 상권별로 차등 지원하려고 해. 우선 검토할 지역을 보여줘.'

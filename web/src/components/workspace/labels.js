// 계획·결과물 JSON 값(docs/AI_HANDOFF.md §5·§6)을 화면 문구로 바꾸는 표.

export const FIT_LABEL = {
  suitable: '적합',
  partial: '부분 적합',
  substitute: '대체 사용',
  unavailable: '데이터 없음',
}

export const LEVEL_LABEL = { info: '참고', caution: '주의', high: '경고' }

export const ROLE_LABEL = {
  priority_tier: '우선순위 등급',
  within_type_sort: '유형 안 정렬',
  typology: '유형 구분',
  descriptive: '설명용',
}

export const DECISION_LABEL = {
  accept: '그대로 사용',
  use_substitute: '대체 지표 사용',
  exclude: '이 항목 빼고 진행',
}

export const KIND_LABEL = { report: '보고서', chart: '그래프', map: '지도', table: '표', axis: '새 축' }

export const ASSET_KIND_LABEL = { axis: '축', dataset: '데이터' }

// 결과물 종류 → 오른쪽 패널 탭
export const TAB_OF_KIND = { report: 'report', chart: 'charts', map: 'map', table: 'table', axis: 'assets' }

export const SOURCE_KIND_LABEL = { raw: '보유 자료', generated: '생성 자료' }

// 사용자가 고를 수 있는 선택지. 대체안이 있으면 대체 사용, 없으면 그대로/제외.
export function decisionOptions(need) {
  return need.substitute ? ['use_substitute', 'exclude'] : ['accept', 'exclude']
}

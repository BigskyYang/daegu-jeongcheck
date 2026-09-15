// '생성 자료' 서랍 트리. 분석 과정에서 만든 축·파생 데이터를 meta.json 값으로만 채운다.
// 값이 없으면 추정하지 않고 '확인 필요'로 둔다.

const num = (value, digits) =>
  value == null
    ? '확인 필요'
    : value.toLocaleString('ko-KR', digits == null ? undefined : { maximumFractionDigits: digits })

export function buildGeneratedTree(meta) {
  const def = meta.axis_definitions ?? {}
  const thr = def.thresholds?.values ?? {}
  const counts = meta.counts ?? {}
  const tiers = meta.tier_definition ?? {}
  const c = meta.policy?.metrics?.c_priority ?? {}
  const typeCount = Object.keys(meta.types ?? {}).length
  const tierTypes = (level) => (tiers[level]?.types ?? []).join('·') || '확인 필요'
  const splitNote = def.thresholds?.mode === 'median' ? '중앙값 분할' : '분할 기준 확인 필요'

  const axis = (name, formula, role) => ({
    type: 'file', name, format: '축', meta: null, note: `${formula ?? '정의 확인 필요'} · ${role}`,
  })

  return [
    {
      type: 'folder',
      name: '분석 축',
      meta: '4개',
      note: `Axis 1·3·4 ${splitNote}`,
      children: [
        axis('Axis 1 수요 구조', def.axis1, `유형 구분 · 기준 ${num(thr.axis1, 3)}`),
        axis('Axis 2 개·폐업 흐름', def.axis2, `유형 내 정렬 · 미관측 ${num(counts.axis2_missing_analysis_target)}격자`),
        axis('Axis 3 경쟁 압력', def.axis3, `유형 구분·우선순위 등급 · 기준 ${num(thr.axis3, 4)}`),
        axis('Axis 4 고정비 부담', def.axis4, `유형 구분·우선순위 등급 · 기준 ${num(thr.axis4)}원/㎡`),
      ],
    },
    {
      type: 'folder',
      name: '파생 데이터',
      meta: '4개',
      children: [
        {
          type: 'file', name: '격자 마스터', format: '표', meta: `${num(counts.rows)}격자`,
          note: `대구 내부 ${num(counts.in_daegu)} + 2km 버퍼 · 인구·사업체·종사자·점포·인허가 지표`,
        },
        {
          type: 'file', name: '상권 유형', format: '표', meta: `${num(counts.classified_target)}격자`,
          note: `${typeCount || '확인 필요'}유형 · 분석 대상 ${num(counts.analysis_target)}격자 중 분류 완료`,
        },
        {
          type: 'file', name: '우선순위 등급', format: '표', meta: '3등급',
          note: `2등급 유형 ${tierTypes(2)} · 1등급 유형 ${tierTypes(1)} · 0등급 유형 ${tierTypes(0)}`,
        },
        {
          type: 'file', name: '추가 캐시백 배분', format: '표', meta: `${num(counts.analysis_target)}격자`,
          note: `+5%p ${num(c.grids_5p)} · +3%p ${num(c.grids_3p)} · 0%p ${num(c.grids_0p_in_target)} · 예산 ${num(meta.policy?.budget?.budget_eok)}억`,
        },
      ],
    },
  ]
}

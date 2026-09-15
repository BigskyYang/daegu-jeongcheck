// '생성 자료' 서랍 트리.
// - 저장한 자료: 사용자가 결과물에서 저장한 AI 생성 축·데이터(브라우저 저장소)
// - 분석 축·파생 데이터: 기존 검증된 산출물. meta.json 값으로만 채우고, 없으면 '확인 필요'로 둔다.

const num = (value, digits) =>
  value == null
    ? '확인 필요'
    : value.toLocaleString('ko-KR', digits == null ? undefined : { maximumFractionDigits: digits })

const KIND_BADGE = { axis: '축', dataset: '표' }

function savedAssetNode(asset, onRemove) {
  const created = new Date(asset.created_at)
  const when = Number.isNaN(created.getTime()) ? '' : created.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  const detail = asset.kind === 'axis'
    ? `${asset.definition?.formula_display ?? '정의 확인 필요'} · 값 있음 ${num(asset.stats?.n)} · 값 없음 ${num(asset.stats?.n_null)}`
    : `${num(asset.stats?.rows)}행 · ${asset.definition?.columns?.join(', ') ?? ''}`
  return {
    type: 'file',
    key: asset.id,
    name: asset.name,
    format: KIND_BADGE[asset.kind] ?? '자료',
    meta: when,
    note: `${asset.origin} · ${detail}`,
    action: onRemove ? { label: '삭제', onClick: () => onRemove(asset.id) } : undefined,
  }
}

export function buildGeneratedTree(meta, savedAssets = [], onRemove) {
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
      name: '저장한 자료',
      meta: `${savedAssets.length}개`,
      note: savedAssets.length ? 'AI가 분석 중 만든 축·데이터 중 사용자가 저장한 것' : '결과물의 "생성 자료에 저장"으로 추가합니다',
      open: savedAssets.length > 0,
      children: savedAssets.map((asset) => savedAssetNode(asset, onRemove)),
    },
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

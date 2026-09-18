// docs/AI_HANDOFF.md §7 get_data_inventory. plan 전용.
// scope="generated" 는 검증된 분석 산출물(4축·유형·배분) + 요청의 saved_assets(ctx.savedAssets)를
// 포함한다(§4.1, §9-13 — 생성 자료를 raw 보다 먼저 본다). scope="raw" 는 data/ 원본 트리 요약이다.
//
// §7 [E-2](2026-09-20): saved_assets 각 항목의 definition 을 그대로 돌려준다 — 예전엔
// {id,kind,name,description,source} 만 내보내 definition 이 통째로 빠졌다(§4.1 계약은
// {id,kind,name,description,definition}). 모델이 "정의가 같을 때만 재사용"(systemPrompt.js
// 의 "자료를 찾는 순서")을 판단하려면 비교할 definition.spec 자체가 있어야 한다 — 서버는
// FE 가 보낸 값을 그대로 통과시킬 뿐 스스로 만들거나 검증하지 않는다(그 축이 실제로 이
// definition 대로 계산됐는지는 "AI 생성·검증 전" caution 으로 이미 표시한다).

import { loadData } from '../data/load.js'

function generatedDatasets(meta) {
  const def = meta.axis_definitions ?? {}
  return [
    {
      id: 'axis1',
      kind: 'axis',
      name: '수요 구조 (Axis 1)',
      formula: def.axis1 ?? '확인 필요',
      description: '유형화 1단계 분류축. 압박 등급(tier) 계산에는 쓰지 않음',
    },
    {
      id: 'axis2',
      kind: 'axis',
      name: '개·폐업 흐름 (Axis 2)',
      formula: def.axis2 ?? '확인 필요',
      description: `유형 내 정렬축(2단계). 분석 대상 중 미관측 ${meta.counts?.axis2_missing_analysis_target ?? '확인 필요'}격자 — 0으로 채우지 않음`,
    },
    {
      id: 'axis3',
      kind: 'axis',
      name: '경쟁 압력 (Axis 3)',
      formula: def.axis3 ?? '확인 필요',
      description: '유형화 1단계 분류축 + 압박 등급(tier) 요인',
    },
    {
      id: 'axis4',
      kind: 'axis',
      name: '고정비 부담 (Axis 4)',
      formula: def.axis4 ?? '확인 필요',
      description: '유형화 1단계 분류축 + 압박 등급(tier) 요인',
    },
    {
      id: 'typology',
      kind: 'dataset',
      name: '상권 8유형 분류',
      description: `analysis_target ${meta.counts?.analysis_target ?? '확인 필요'}격자 중 ${meta.counts?.classified_target ?? '확인 필요'}격자 분류 완료`,
    },
    {
      id: 'allocation_c',
      kind: 'dataset',
      name: '정책 C(우선순위 차등) 배분 결과',
      description: '격자별 0/3/5%p·tier·결제 대리지표(가맹 가능 점포 수 기반)',
    },
  ]
}

function matchesSearch(item, search) {
  if (!search) return true
  const haystack = `${item.name ?? ''} ${item.description ?? ''} ${item.note ?? ''}`.toLowerCase()
  return haystack.includes(search.toLowerCase())
}

export function getDataInventory(input = {}, ctx = {}) {
  const { scope = 'all', search } = input
  const { meta, rawInventory } = loadData()
  const savedAssets = ctx.savedAssets ?? []

  const generated = [
    ...generatedDatasets(meta),
    ...savedAssets.map((a) => ({
      id: a.id,
      kind: a.kind,
      name: a.name,
      description: a.description,
      source: 'saved_by_user',
      // FE 가 안 보냈으면(구버전 클라이언트 등) 필드 자체를 생략한다 — null 로 채우지 않는다
      // (CLAUDE.md 절대 원칙 3, "모르는 것은 확인 필요로 표기").
      ...(a.definition !== undefined ? { definition: a.definition } : {}),
    })),
  ].filter((item) => matchesSearch(item, search))

  const rawChildren = (rawInventory.tree.children ?? [])
    .map((c) => ({ name: c.name, type: c.type, file_count: c.file_count, size: c.size, note: c.note }))
    .filter((item) => matchesSearch(item, search))

  const raw = {
    total_file_count: rawInventory.tree.file_count,
    total_size_bytes: rawInventory.tree.size,
    scanned_on: rawInventory.scanned_on,
    top_level: rawChildren,
  }

  if (scope === 'generated') return { generated }
  if (scope === 'raw') return { raw }
  if (scope === 'all') return { generated, raw }
  throw new Error(`알 수 없는 scope: ${scope}`)
}

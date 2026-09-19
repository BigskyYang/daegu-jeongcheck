// 레이어 레지스트리 — 색칠 로직은 여기에만 있다.
// 지도 컴포넌트는 선택된 레이어 정의(colorOf / swatches)만 보고 색을 정한다.
// 레이어 추가 = 아래 배열에 정의 한 덩어리 추가.
//
// 라벨·임계값·격자수·유형정의는 meta.json 에서 읽는다. 색만 palette.js.

import { TYPE_PALETTE, CLASS_PALETTE, RATE_PALETTE, NULL_COLOR, OVERVIEW_COLOR } from './palette.js'

const K = (v) => (v == null ? 'null' : String(v))

const typeColor = (id) =>
  id == null ? NULL_COLOR : TYPE_PALETTE[(id - 1) % TYPE_PALETTE.length]

const RATE_LABEL = {
  rate_a: '추가 캐시백 (정책 A 현행 일괄)',
  rate_b: '추가 캐시백 (정책 B 균등)',
  rate_c: '추가 캐시백 (정책 C 우선순위 차등)',
}

export function buildLayers(meta, options = {}) {
  const { rateField = 'rate_c', rateDescription = null } = options
  const types = meta.types ?? {}
  const typeCounts = meta.counts?.type_counts ?? {}
  const thr = meta.axis_definitions?.thresholds ?? {}
  const def = meta.axis_definitions ?? {}

  // 축 등급 레이어 (axis1 / axis3 / axis4) — 공통 형태
  const classLayer = (id, key, label) => ({
    id,
    label,
    // meta.json 에 사람이 읽는 축 이름이 없어 수식 문자열을 설명으로 쓴다.
    description: def[key] ?? '(정의 없음)',
    threshold: thr.values?.[key] ?? null,
    colorOf: (t) => CLASS_PALETTE[t?.[`${key}_class`]] ?? NULL_COLOR,
    tallyKey: (t) => K(t?.[`${key}_class`]),
    swatches: [
      { key: '高', label: '高 (임계값 이상)', color: CLASS_PALETTE['高'] },
      { key: '低', label: '低 (임계값 미만)', color: CLASS_PALETTE['低'] },
      { key: null, label: '미관측/비적용', color: NULL_COLOR },
    ],
  })

  return [
    {
      id: 'overview',
      label: '분석 가능 범위',
      description: '분석 대상 격자(대구 안, 점포 10개 이상)의 공간 범위',
      threshold: null,
      colorOf: () => OVERVIEW_COLOR,
      tallyKey: () => 'target',
      style: { color: '#8fa69a', weight: 0.35, fillOpacity: 0.42 },
      swatches: [{ key: 'target', label: '분석 가능 격자', color: OVERVIEW_COLOR }],
    },
    {
      id: 'type',
      label: '유형',
      description:
        `1단계 분류 — Axis1(${def.axis1}) · Axis3(${def.axis3}) · Axis4(${def.axis4}), ` +
        `각 ${thr.mode ?? '?'} 분할`,
      threshold: null,
      colorOf: (t) => typeColor(t?.type_id),
      tallyKey: (t) => K(t?.type_id),
      swatches: [
        ...Object.keys(types)
          .sort((a, b) => Number(a) - Number(b))
          .map((k) => ({
            key: Number(k),
            label: `${k}. ${types[k].label}`,
            color: typeColor(Number(k)),
            count: typeCounts[k],
          })),
        {
          key: null,
          label: '유형 미확정',
          color: NULL_COLOR,
          count:
            meta.counts?.analysis_target != null && meta.counts?.classified_target != null
              ? meta.counts.analysis_target - meta.counts.classified_target
              : undefined,
        },
      ],
    },

    classLayer('axis1', 'axis1', '축 1 수요 구조'),
    classLayer('axis3', 'axis3', '축 3 경쟁 압력'),
    classLayer('axis4', 'axis4', '축 4 고정비 부담'),

    {
      // 캐시백률 레이어는 필드 구동형이다. 정책 A/B/C 선택과 예산 시나리오가
      // 어느 열(rate_a / rate_b / rate_c / rate_c_budget_x07 / rate_c_budget_x13)을
      // 색칠할지 정하며, 색칠 로직 자체는 여기서만 산다.
      id: 'rate',
      label: RATE_LABEL[rateField] ?? `추가 캐시백 (${rateField})`,
      description: rateDescription ?? '충전 할인 10% 위에 얹는 결제 캐시백 (0 / +3 / +5%p)',
      threshold: null,
      colorOf: (_t, a) =>
        a?.[rateField] == null ? NULL_COLOR : RATE_PALETTE[String(a[rateField])] ?? NULL_COLOR,
      tallyKey: (_t, a) => K(a?.[rateField]),
      swatches: [
        { key: '0', label: '0%p', color: RATE_PALETTE['0'] },
        { key: '0.03', label: '+3%p', color: RATE_PALETTE['0.03'] },
        { key: '0.05', label: '+5%p', color: RATE_PALETTE['0.05'] },
        { key: null, label: '미적용 (대구 밖)', color: NULL_COLOR },
      ],
    },
  ]
}

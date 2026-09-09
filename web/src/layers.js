// 레이어 레지스트리 — 색칠 로직은 여기에만 있다.
// 지도 컴포넌트는 선택된 레이어 정의(colorOf / swatches)만 보고 색을 정한다.
// 레이어 추가 = 아래 배열에 정의 한 덩어리 추가.
//
// 라벨·임계값·격자수·유형정의는 meta.json 에서 읽는다. 색만 palette.js.

import { TYPE_PALETTE, CLASS_PALETTE, RATE_PALETTE, NULL_COLOR } from './palette.js'

const K = (v) => (v == null ? 'null' : String(v))

const typeColor = (id) =>
  id == null ? NULL_COLOR : TYPE_PALETTE[(id - 1) % TYPE_PALETTE.length]

export function buildLayers(meta) {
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

    classLayer('axis1', 'axis1', '축1'),
    classLayer('axis3', 'axis3', '축3'),
    classLayer('axis4', 'axis4', '축4'),

    {
      id: 'rate_c',
      label: '캐시백률 (rate_c)',
      description: meta.policy?.descriptions?.c_priority ?? '정책 C 추가 캐시백율 (decimal fraction)',
      threshold: null,
      colorOf: (_t, a) =>
        a?.rate_c == null ? NULL_COLOR : RATE_PALETTE[String(a.rate_c)] ?? NULL_COLOR,
      tallyKey: (_t, a) => K(a?.rate_c),
      swatches: [
        { key: '0', label: '0%p', color: RATE_PALETTE['0'] },
        { key: '0.03', label: '+3%p', color: RATE_PALETTE['0.03'] },
        { key: '0.05', label: '+5%p', color: RATE_PALETTE['0.05'] },
        { key: null, label: '미적용 (대구 밖·비대상)', color: NULL_COLOR },
      ],
    },
  ]
}

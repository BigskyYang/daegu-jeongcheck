// §7 [G](2026-09-20, 라이브 호출 없음): execute 보고서에 Axis 3·tier·정책 C·高/低·p25/p75·null·
// "웹 데이터" 같은 내부 용어가 그대로 나오는 문제 — OUTPUT_RULES 에 한글 이름 우선·팀 내부
// 명칭 금지 규칙을 정본 한 곳으로 정리했다(기존 "영문 필드명 노출 금지"와 합침). 자유 텍스트
// 프롬프트라 자동 검증엔 한계가 있지만, 핵심 문구가 앞으로도 프롬프트에 남아 있는지(실수로
// 지워지지 않는지)와 중복 규칙이 다시 생기지 않는지는 고정할 수 있다.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OUTPUT_RULES, SYSTEM_PROMPT } from '../agent/systemPrompt.js'

test('§7[G] OUTPUT_RULES: 한글 이름 우선·팀 내부 명칭(정책 C) 금지·괄호 보조 규칙이 있다', () => {
  assert.match(OUTPUT_RULES, /한글 이름을 주로 쓴다/)
  assert.match(OUTPUT_RULES, /팀 내부 명칭/)
  assert.match(OUTPUT_RULES, /정책 C/) // 금지 대상의 구체 예시로 언급돼야 한다
  assert.match(OUTPUT_RULES, /괄호로만 보조/)
})

test('§7[G] OUTPUT_RULES: 금지 대상 예시(Axis 번호·tier·p25/p75·null·高/低)가 구체적으로 언급된다', () => {
  assert.match(OUTPUT_RULES, /Axis\s*3/)
  assert.match(OUTPUT_RULES, /tier/)
  assert.match(OUTPUT_RULES, /p25\/p75/)
  assert.match(OUTPUT_RULES, /null/)
  assert.match(OUTPUT_RULES, /高\/低/)
})

test('§7[G] "영문 필드명을 그대로 노출하지 않는다" 규칙이 정본 한 곳에만 있다(중복 없음)', () => {
  const matches = OUTPUT_RULES.match(/영문 필드명을 그대로 노출하지 않는다/g) ?? []
  assert.equal(matches.length, 1)
})

test('§7[G] OUTPUT_RULES 가 최종 SYSTEM_PROMPT 에 실제로 포함된다(모델이 실제로 읽는 프롬프트에 반영)', () => {
  assert.ok(SYSTEM_PROMPT.includes('보고서(제목·본문)는 한글 이름을 주로 쓴다'))
})

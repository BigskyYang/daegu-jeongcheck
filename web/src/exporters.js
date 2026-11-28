// 결과물 내보내기: 표 → CSV, 계획 + 사용자 선택 + 보고서 → Markdown.
import { DECISION_LABEL, FIT_LABEL, LEVEL_LABEL, ROLE_LABEL } from './components/workspace/labels.js'

export function downloadText(filename, text, type) {
  const blob = new Blob([text], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

// null 은 빈 칸으로 둔다 — 0 으로 바꾸면 "값 없음"과 "0"이 섞인다.
function csvCell(value) {
  if (value == null) return ''
  const text = String(value)
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export function tableToCsv(table) {
  const header = table.columns.map((column) => csvCell(column.label)).join(',')
  const rows = table.rows.map((row) => table.columns.map((column) => csvCell(row[column.key])).join(','))
  // BOM: 엑셀에서 한글이 깨지지 않게 한다.
  return `﻿${header}\n${rows.join('\n')}\n`
}

const line = (text = '') => `${text}\n`

export function buildReportMarkdown({ query, plan, decisions, artifacts, exportedAt = new Date() }) {
  const report = artifacts.find((item) => item.kind === 'report')
  let md = ''
  md += line(`# ${report?.title ?? '정Check 분석 결과'}`)
  md += line()
  md += line(`- 질문: ${query}`)
  md += line(`- 내보낸 시각: ${exportedAt.toLocaleString('ko-KR')}`)
  md += line('- 이 문서는 지원 대상 확정이 아니라 **우선 검토 후보**를 정리한 것입니다.')
  md += line()

  if (plan) {
    const u = plan.understanding
    md += line('## 1. 요청 이해')
    md += line(u.summary)
    md += line()
    md += line(`| 항목 | 내용 |\n|---|---|\n| 목표 | ${u.goal} |\n| 대상 지역 | ${u.region} |\n| 공간 단위 | ${u.spatial_unit} |\n| 분석 대상 | ${u.target_rule} |\n| 기준 시점 | ${u.time_basis} |`)
    md += line()
    if (plan.assumptions?.length) {
      md += line('**가정**')
      plan.assumptions.forEach((item) => { md += line(`- ${item}`) })
      md += line()
    }

    md += line('## 2. 사용한 데이터와 선택')
    for (const need of plan.data_needs ?? []) {
      const decision = decisions?.[need.id] ?? need.default_decision
      md += line(`### ${need.need} — ${FIT_LABEL[need.fit] ?? need.fit}`)
      md += line(`- 판단: ${need.reason}`)
      if (need.sources?.length) md += line(`- 자료: ${need.sources.map((s) => s.label).join(', ')}`)
      if (need.substitute) md += line(`- 대체안: ${need.substitute.label} — ${need.substitute.caveat}`)
      if (need.data_request) md += line(`- 필요한 데이터: ${need.data_request.data} (${need.data_request.granularity})`)
      md += line(`- 사용자 선택: ${DECISION_LABEL[decision] ?? decision}`)
      for (const warning of need.warnings ?? []) {
        md += line(`- ${LEVEL_LABEL[warning.level] ?? warning.level}: ${warning.text} (근거: ${warning.evidence})`)
      }
      md += line()
    }

    const requests = (plan.data_needs ?? []).filter((need) => need.data_request)
    if (requests.length) {
      md += line('## 더 적합한 분석을 위해 필요한 데이터')
      md += line('| 필요한 데이터 | 단위 | 산출할 수 있는 것 | 확보처 |\n|---|---|---|---|')
      requests.forEach(({ data_request: r }) => {
        md += line(`| ${r.data} | ${r.granularity} | ${r.enables} | ${r.where_to_find} |`)
      })
      md += line()
    }

    if (plan.axes?.length) {
      md += line('## 3. 분석 축')
      md += line('| 축 | 역할 | 정의 | 값이 없는 경우 |\n|---|---|---|---|')
      plan.axes.forEach((axis) => {
        md += line(`| ${axis.name} | ${ROLE_LABEL[axis.role] ?? axis.role} | \`${axis.formula_display}\` | ${axis.null_rule} |`)
      })
      md += line()
    }

    if (plan.out_of_scope?.length) {
      md += line('## 범위 밖')
      plan.out_of_scope.forEach((item) => { md += line(`- ${item.request}: ${item.reason}`) })
      md += line()
    }
  }

  if (report) {
    md += line('## 4. 분석 결과')
    md += line(report.markdown)
    md += line()
    if (report.facts?.length) {
      md += line('### 근거 수치')
      md += line('| 항목 | 값 |\n|---|---|')
      report.facts.forEach((fact) => {
        md += line(`| ${fact.label} | ${fact.value == null ? '값 없음' : `${fact.value.toLocaleString?.('ko-KR') ?? fact.value}${fact.unit ? ` ${fact.unit}` : ''}`} |`)
      })
      md += line()
    }
  }

  if (plan?.caveat_summary) {
    md += line('## 신뢰도 요약')
    md += line(plan.caveat_summary)
  }
  return md
}

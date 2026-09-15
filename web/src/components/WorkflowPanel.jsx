import { DEMO_STAGES } from '../demoScenario.js'

const fmt = (value) => (value == null ? '확인 필요' : value.toLocaleString('ko-KR'))

function ConfirmStage({ meta, submittedQuery, onAdvance, onEdit }) {
  const counts = meta.counts ?? {}
  return (
    <div className="stage-body">
      <div className="submitted-query">
        <span>사용자 요청</span>
        <p>{submittedQuery}</p>
      </div>
      <div className="understood-query">
        <span>이해한 내용</span>
        <p>
          대구광역시 500m 격자에서 대구로페이 추가 캐시백(0 / 3 / 5%p)을 차등 적용할
          <b> 우선 검토 후보</b>를 찾는 요청으로 이해했습니다.
        </p>
      </div>
      <div className="review-summary" aria-label="요청 해석 항목">
        <div><span>대상 지역</span><b>대구광역시</b></div>
        <div><span>공간 단위</span><b>SGIS 500m 격자</b></div>
        <div><span>분석 대상</span><b>{fmt(counts.analysis_target)}개 격자 (점포 10개 이상)</b></div>
        <div><span>결과 형태</span><b>우선 검토 후보 지도 · 추가 캐시백 0/3/5%p</b></div>
      </div>
      <button type="button" className="primary-action full" onClick={onAdvance}>이 내용으로 데이터 검토 →</button>
      <button type="button" className="ghost-action" onClick={onEdit}>요청 수정</button>
    </div>
  )
}

function CheckItem({ status, title, children }) {
  return (
    <article className={`check-item is-${status}`}>
      <header>
        <b>{title}</b>
        <span>{status === 'ok' ? '활용 가능' : status === 'derive' ? '생성 가능' : '주의'}</span>
      </header>
      <div>{children}</div>
    </article>
  )
}

function DataReviewStage({ meta, onAdvance, onBack }) {
  const counts = meta.counts ?? {}
  const types = Object.keys(meta.types ?? {}).length
  return (
    <div className="stage-body">
      <CheckItem status="ok" title="기존 분석 자료">
        <p>상권 유형 {types || '확인 필요'}유형({fmt(counts.classified_target)}격자)과 추가 캐시백 배분 결과를 재계산 없이 사용합니다.</p>
      </CheckItem>
      <CheckItem status="derive" title="원본에서 만들 데이터">
        <p>상가정보 점포 수에서 대규모점포·SSM 입점을 뺀 <b>가맹 가능 점포 수</b>를 결제액 대리지표로 씁니다. 음식점 인허가로 최근 3년 개·폐업 수를 만듭니다.</p>
      </CheckItem>
      <CheckItem status="derive" title="분석 축">
        <ul className="axis-list">
          <li><b>경쟁 압력</b> Axis 3 · 우선순위 등급</li>
          <li><b>고정비 부담</b> Axis 4 · 우선순위 등급</li>
          <li><b>개·폐업 흐름</b> Axis 2 · 같은 유형 안 정렬</li>
          <li><b>수요 구조</b> Axis 1 · 유형 구분용, 등급 계산 제외</li>
        </ul>
      </CheckItem>
      <CheckItem status="warn" title="확인할 한계">
        <p>Axis 2 미관측 {fmt(counts.axis2_missing_analysis_target)}격자는 0으로 채우지 않고 5%p 대상에서 제외합니다. 실제 결제액이 없어 대리지표를 쓰며, 정책 효과는 예측하지 않습니다.</p>
      </CheckItem>
      <button type="button" className="primary-action full" onClick={onAdvance}>이 계획으로 분석 실행 →</button>
      <button type="button" className="ghost-action" onClick={onBack}>요청 확인으로</button>
    </div>
  )
}

function RunningStage({ onAdvance }) {
  const steps = ['데이터 범위 확인', '결측값 검토', '분석 축 계산', '우선 검토 후보 지도 생성']
  return (
    <div className="stage-body">
      <ul className="run-checklist">
        {steps.map((step) => (
          <li key={step}><span aria-hidden="true" />{step}</li>
        ))}
      </ul>
      <p className="stage-note">시연에서는 사전 계산된 산출물을 불러오며 실제 실행 상태는 연결하지 않습니다.</p>
      <button type="button" className="primary-action full" onClick={onAdvance}>결과 보기 →</button>
    </div>
  )
}

function ResultStage({ meta, onAdvance }) {
  const c = meta.policy?.metrics?.c_priority ?? {}
  return (
    <div className="stage-body">
      <div className="result-stats">
        <div><span>+5%p</span><b>{fmt(c.grids_5p)}</b><small>격자</small></div>
        <div><span>+3%p</span><b>{fmt(c.grids_3p)}</b><small>격자</small></div>
        <div><span>0%p</span><b>{fmt(c.grids_0p_in_target)}</b><small>격자</small></div>
      </div>
      <div className="result-summary">
        <b>지도에서 격자를 선택해 기존 분석 값을 확인하세요.</b>
        <p>표시 결과는 지원 대상 확정이 아닌 우선 검토 후보입니다.</p>
      </div>
      <button type="button" className="primary-action full" onClick={onAdvance}>내보내기 →</button>
    </div>
  )
}

const CSV_COLUMNS = [
  ['grid_cd', '격자코드'],
  ['adm_dong', '행정동'],
  ['type_id', '유형번호'],
  ['type_label', '유형'],
  ['tier', '압박등급'],
  ['rate_c_pp', '추가캐시백(%p)'],
  ['axis2_value', 'Axis2(개폐업흐름)'],
  ['axis2_undefined_reason', 'Axis2미관측사유'],
]

// null 은 빈 칸으로 둔다 — 0 으로 바꾸면 "값 없음"과 "0"이 섞인다.
function csvCell(value) {
  if (value == null) return ''
  const text = String(value)
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

function buildCandidateCsv(core) {
  const rows = []
  for (const t of core.tByCd.values()) {
    if (!t.analysis_target) continue
    const a = core.aByCd.get(t.grid_cd)
    const record = {
      ...t,
      tier: a?.tier,
      rate_c_pp: a?.rate_c == null ? null : Math.round(a.rate_c * 100),
    }
    rows.push(CSV_COLUMNS.map(([key]) => csvCell(record[key])).join(','))
  }
  const header = CSV_COLUMNS.map(([, label]) => label).join(',')
  return `﻿${header}\n${rows.join('\n')}\n`
}

function ExportStage({ meta, core }) {
  const counts = meta.counts ?? {}
  const download = () => {
    const blob = new Blob([buildCandidateCsv(core)], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = '대구정Check_우선검토후보.csv'
    link.click()
    URL.revokeObjectURL(url)
  }
  return (
    <div className="stage-body">
      <div className="review-summary" aria-label="내보낼 내용">
        <div><span>파일</span><b>우선 검토 후보 목록 (CSV)</b></div>
        <div><span>행 수</span><b>{fmt(counts.analysis_target)}개 격자</b></div>
        <div><span>항목</span><b>격자코드 · 행정동 · 유형 · 압박등급 · 추가 캐시백 · Axis 2</b></div>
      </div>
      <button type="button" className="primary-action full" onClick={download}>CSV 내려받기</button>
      <p className="stage-note">미관측값은 빈 칸으로 저장합니다. 결과는 지원 대상 확정이 아닌 검토 후보입니다.</p>
    </div>
  )
}

export default function WorkflowPanel({ state, meta, core, onStage, onAdvance }) {
  const { stage } = state
  const current = DEMO_STAGES.find((item) => item.id === stage) ?? DEMO_STAGES[0]

  return (
    <section className="workflow-panel" aria-labelledby="stage-title">
      <p className="stage-kicker">STEP {String(current.number).padStart(2, '0')} · {current.label}</p>
      <h1 id="stage-title">{current.title}</h1>
      <p className="stage-description">{current.description}</p>
      {stage === 'CONFIRM' && (
        <ConfirmStage
          meta={meta}
          submittedQuery={state.submittedQuery}
          onAdvance={onAdvance}
          onEdit={() => onStage('REQUEST')}
        />
      )}
      {stage === 'DATA_REVIEW' && (
        <DataReviewStage meta={meta} onAdvance={onAdvance} onBack={() => onStage('CONFIRM')} />
      )}
      {stage === 'RUNNING' && <RunningStage onAdvance={onAdvance} />}
      {stage === 'RESULT' && <ResultStage meta={meta} onAdvance={onAdvance} />}
      {stage === 'EXPORT' && <ExportStage meta={meta} core={core} />}
    </section>
  )
}

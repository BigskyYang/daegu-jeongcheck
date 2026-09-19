import { useEffect, useRef } from 'react'
import { AI_MODE } from '../../ai/client.js'
import SaveAssetButton from './SaveAssetButton.jsx'
import { ASSET_KIND_LABEL, DECISION_LABEL, FIT_LABEL, KIND_LABEL, TAB_OF_KIND, decisionOptions } from './labels.js'

function StepIcon({ state }) {
  if (state === 'running') return <span className="step-icon is-running" aria-label="진행 중" />
  if (state === 'warn') return <span className="step-icon is-warn" aria-label="주의">!</span>
  if (state === 'error') return <span className="step-icon is-error" aria-label="실패">×</span>
  return <span className="step-icon is-done" aria-label="완료" />
}

function StatusList({ steps }) {
  if (!steps.length) return null
  return (
    <ol className="status-list">
      {steps.map((step) => (
        <li key={step.id} className={`is-${step.state}`}>
          <StepIcon state={step.state} />
          <div>
            <b>{step.label}</b>
            {step.detail && <span>{step.detail}</span>}
          </div>
        </li>
      ))}
    </ol>
  )
}

const PHASE_STATE_LABEL = {
  streaming: '진행 중',
  done: '완료',
  error: '실패',
  cancelled: '취소됨',
}

function AssistantBlock({ title, phase, onCancel, onRetry }) {
  const streaming = phase.status === 'streaming'
  return (
    <article className="chat-assistant" aria-busy={streaming}>
      <header>
        <span className="chat-avatar" aria-hidden="true">AI</span>
        <b>{title}</b>
        <span className={`phase-badge is-${phase.status}`}>{PHASE_STATE_LABEL[phase.status]}</span>
        {streaming && (
          <button type="button" className="chat-link-button" onClick={onCancel}>취소</button>
        )}
      </header>
      <StatusList steps={phase.steps} />
      {streaming && !phase.steps.length && <p className="chat-waiting">요청을 읽고 있습니다…</p>}
      {phase.text && (
        <p className={`chat-text${streaming ? ' is-typing' : ''}`}>{phase.text}</p>
      )}
      {phase.status === 'error' && (
        <div className="chat-alert">
          <p>{phase.error?.message ?? '처리 중 문제가 생겼습니다.'}</p>
          {phase.error?.retryable !== false && (
            <button type="button" className="secondary-action" onClick={onRetry}>다시 시도</button>
          )}
        </div>
      )}
      {phase.status === 'cancelled' && (
        <div className="chat-alert is-muted">
          <p>진행을 취소했습니다.</p>
          <button type="button" className="secondary-action" onClick={onRetry}>다시 시도</button>
        </div>
      )}
    </article>
  )
}

function fitCounts(needs) {
  const counts = {}
  needs.forEach((need) => { counts[need.fit] = (counts[need.fit] ?? 0) + 1 })
  return counts
}

function PlanCard({ run, dispatch }) {
  const plan = run.plan.data
  const needs = plan.data_needs ?? []
  const counts = fitCounts(needs)
  const choices = needs.filter((need) => need.decision_required)
  const requests = needs.filter((need) => need.data_request)
  const newAssets = plan.new_assets ?? []
  const canApprove = plan.in_scope && run.executable && !run.approved

  return (
    <article className={`plan-card${plan.in_scope ? '' : ' is-out-of-scope'}`}>
      <header>
        <span className="plan-card-kicker">분석 계획</span>
        <span className={`scope-badge ${plan.in_scope ? 'is-in' : 'is-out'}`}>
          {plan.in_scope ? '분석 가능' : '분석 범위 밖'}
        </span>
      </header>
      <p className="plan-card-summary">{plan.understanding.summary}</p>

      {needs.length > 0 && (
        <ul className="fit-summary" aria-label="데이터 적합도 요약">
          {['suitable', 'partial', 'substitute', 'unavailable'].filter((fit) => counts[fit]).map((fit) => (
            <li key={fit} className={`fit-chip is-${fit}`}>{FIT_LABEL[fit]} {counts[fit]}</li>
          ))}
        </ul>
      )}

      {requests.length > 0 && (
        <div className="plan-requests">
          <b>더 적합한 분석을 위해 필요한 데이터</b>
          <ul>
            {requests.map((need) => (
              <li key={need.id}>{need.data_request.data} <span>— {need.data_request.enables}</span></li>
            ))}
          </ul>
        </div>
      )}

      {newAssets.length > 0 && (
        <p className="plan-new-assets">
          새로 만들 {ASSET_KIND_LABEL[newAssets[0].kind] ?? '자료'}{newAssets.length > 1 ? ` ${newAssets.length}개` : ''}: {newAssets.map((asset) => asset.name).join(' · ')} — 실행 후 생성 자료에 저장할 수 있습니다.
        </p>
      )}

      {choices.length > 0 && (
        <div className="plan-choices">
          {choices.map((need) => (
            <fieldset key={need.id} disabled={run.approved}>
              <legend>{need.need}</legend>
              {need.substitute && <p>{need.substitute.label} — {need.substitute.caveat}</p>}
              <div className="choice-options">
                {decisionOptions(need).map((option) => (
                  <label key={option} className={run.decisions[need.id] === option ? 'is-selected' : ''}>
                    <input
                      type="radio"
                      name={`decision-${need.id}`}
                      value={option}
                      checked={run.decisions[need.id] === option}
                      onChange={() => dispatch({ type: 'SET_DECISION', needId: need.id, value: option })}
                    />
                    {DECISION_LABEL[option]}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
      )}

      {plan.out_of_scope?.length > 0 && (
        <ul className="plan-out-of-scope">
          {plan.out_of_scope.map((item) => (
            <li key={item.request}><b>{item.request}</b> — {item.reason}</li>
          ))}
        </ul>
      )}

      {plan.in_scope && !run.executable && (
        <p className="plan-card-note">
          {AI_MODE === 'mock' ? '시연 모드에서는 이 계획의 실행 결과가 준비돼 있지 않습니다.' : '이 계획은 실행할 수 없습니다.'}
        </p>
      )}

      <footer>
        <button type="button" className="chat-link-button" onClick={() => dispatch({ type: 'SET_TAB', tab: 'plan' })}>
          계획서 자세히 보기
        </button>
        <div>
          {run.approved && run.execute?.status !== 'streaming' && (
            <button type="button" className="secondary-action" onClick={() => dispatch({ type: 'REVISE_PLAN' })}>
              선택 바꿔 다시 실행
            </button>
          )}
          {!run.approved && (
            <button type="button" className="secondary-action" onClick={() => dispatch({ type: 'EDIT_REQUEST' })}>
              요청 수정
            </button>
          )}
          {plan.in_scope && (
            <button
              type="button"
              className="primary-action"
              disabled={!canApprove}
              onClick={() => dispatch({ type: 'APPROVE_PLAN' })}
            >
              {run.approved ? '승인됨' : '승인하고 분석 실행'}
            </button>
          )}
        </div>
      </footer>
    </article>
  )
}

function ResultCard({ artifacts, state, dispatch }) {
  const saveable = artifacts.filter((item) => item.save)
  return (
    <article className="result-card">
      <b>결과물 {artifacts.length}개가 준비됐습니다.</b>
      <div className="result-card-links">
        {artifacts.map((item) => (
          <button key={item.id} type="button" onClick={() => dispatch({ type: 'SET_TAB', tab: TAB_OF_KIND[item.kind] })}>
            <span>{KIND_LABEL[item.kind]}</span>{item.title}
          </button>
        ))}
      </div>
      {saveable.length > 0 && (
        <div className="result-card-save">
          <span>새로 만든 자료</span>
          {saveable.map((item) => (
            <div key={item.id}>
              <b>{item.save.name}</b>
              <SaveAssetButton artifact={item} state={state} dispatch={dispatch} compact />
            </div>
          ))}
        </div>
      )}
      {state.stage !== 'EXPORT' && (
        <button type="button" className="primary-action" onClick={() => dispatch({ type: 'GO_EXPORT' })}>
          내보내기로 이동
        </button>
      )}
    </article>
  )
}

export default function ChatPane({ state, dispatch, collapsed = false, onToggleCollapsed }) {
  const run = state.run
  const scrollRef = useRef(null)
  const planText = run?.plan.text
  const planSteps = run?.plan.steps.length
  const executeText = run?.execute?.text
  const executeSteps = run?.execute?.steps.length

  // 새 진행 상태·글자가 오면 대화 맨 아래로 따라간다.
  useEffect(() => {
    const element = scrollRef.current
    if (element) element.scrollTop = element.scrollHeight
  }, [planText, planSteps, executeText, executeSteps, run?.plan.status, run?.execute?.status])

  return (
    <section className={`chat-pane${collapsed ? ' is-collapsed' : ''}`} aria-label="분석 대화">
      {collapsed ? (
        <button type="button" className="chat-expand" onClick={onToggleCollapsed} aria-label="대화 펼치기" title="대화 펼치기">
          <span className="chat-expand-icon" aria-hidden="true">›</span>
          <span className="chat-expand-label">대화</span>
          {(run?.plan.status === 'streaming' || run?.execute?.status === 'streaming') && (
            <span className="chat-expand-live" aria-label="진행 중" />
          )}
        </button>
      ) : (
      <>
      <header className="chat-header">
        <b>분석 대화</b>
        <button type="button" className="chat-collapse" onClick={onToggleCollapsed} aria-label="대화 접기" title="대화 접기 — 결과물을 넓게 봅니다">
          ‹ 접기
        </button>
      </header>
      <div ref={scrollRef} className="chat-scroll">
        {state.submittedQuery && (
          <div className="chat-user">
            <p>{state.submittedQuery}</p>
          </div>
        )}
        {run && (
          <AssistantBlock
            title="요청 해석"
            phase={run.plan}
            onCancel={() => dispatch({ type: 'CANCEL_RUN' })}
            onRetry={() => dispatch({ type: 'RETRY_PLAN' })}
          />
        )}
        {run?.plan.status === 'done' && run.plan.data && <PlanCard run={run} dispatch={dispatch} />}
        {run?.execute && (
          <AssistantBlock
            title="분석 실행"
            phase={run.execute}
            onCancel={() => dispatch({ type: 'CANCEL_RUN' })}
            onRetry={() => dispatch({ type: 'RETRY_EXECUTE' })}
          />
        )}
        {run?.execute?.status === 'done' && (
          <ResultCard artifacts={run.execute.artifacts} state={state} dispatch={dispatch} />
        )}
      </div>
      <footer className="chat-footer">
        <span>후속 질문은 지원하지 않습니다. 새 질문은 오른쪽 버튼으로 시작하세요.</span>
        <button
          type="button"
          className="chat-back-button"
          onClick={() => dispatch({ type: 'EDIT_REQUEST' })}
          aria-label="시작 화면으로 돌아가 질문 다시 입력"
          title="시작 화면으로 돌아가 질문 다시 입력"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
        </button>
      </footer>
      </>
      )}
    </section>
  )
}

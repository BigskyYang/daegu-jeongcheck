import { useEffect, useRef } from 'react'
import { startExecute, startPlan } from './client.js'

const failure = (err) => ({
  type: 'error',
  code: err?.retryable === false ? 'validation' : 'upstream',
  message: err?.message ?? 'AI 응답을 받지 못했습니다.',
  retryable: err?.retryable !== false,
})

// 상태의 run 이 'streaming' 으로 바뀌면 스트림을 시작하고, 취소·새 검토·언마운트 시 끊는다.
export function useAiRuns(state, dispatch) {
  const run = state.run
  const planKey = run?.plan.status === 'streaming' ? run.id : null
  const executeKey = run?.execute?.status === 'streaming' ? run.execute.id : null

  // 스트림 시작 시점의 최신 값을 읽기 위한 ref. 렌더 중이 아니라 커밋 후에 갱신한다.
  const latest = useRef({ run, speed: state.aiSpeed, query: state.submittedQuery, savedAssets: state.savedAssets })
  useEffect(() => {
    latest.current = { run, speed: state.aiSpeed, query: state.submittedQuery, savedAssets: state.savedAssets }
  })

  useEffect(() => {
    if (planKey == null) return undefined
    const { run: current, speed, query, savedAssets } = latest.current
    const controller = new AbortController()
    const onEvent = (event) => dispatch({ type: 'AI_EVENT', phase: 'plan', runId: current.id, event })
    const handle = startPlan(
      { query, savedAssets },
      { onEvent, signal: controller.signal, speed: current.instant ? 'instant' : speed },
    )
    dispatch({ type: 'AI_PLAN_STARTED', runId: current.id, scenario: handle.scenario, executable: handle.executable })
    handle.done.catch((err) => {
      if (!controller.signal.aborted) onEvent(failure(err))
    })
    return () => controller.abort()
  }, [planKey, dispatch])

  useEffect(() => {
    if (executeKey == null) return undefined
    const { run: current, speed } = latest.current
    const controller = new AbortController()
    const onEvent = (event) => dispatch({ type: 'AI_EVENT', phase: 'execute', runId: current.id, event })
    const handle = startExecute(
      { plan: current.plan.data, decisions: current.decisions, scenario: current.scenario },
      { onEvent, signal: controller.signal, speed: current.instant ? 'instant' : speed },
    )
    handle.done.catch((err) => {
      if (!controller.signal.aborted) onEvent(failure(err))
    })
    return () => controller.abort()
  }, [executeKey, dispatch])

  // 시연 메뉴 '전체 단계 열기': 계획이 끝나면 기본 선택으로 바로 승인한다.
  const shouldAutoApprove = Boolean(
    run?.autoApprove && run.plan.status === 'done' && !run.approved && run.plan.data?.in_scope && run.executable,
  )
  useEffect(() => {
    if (shouldAutoApprove) dispatch({ type: 'APPROVE_PLAN' })
  }, [shouldAutoApprove, dispatch])
}

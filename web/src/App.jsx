import { useCallback, useEffect, useMemo, useReducer } from 'react'
import 'leaflet/dist/leaflet.css'
import './App.css'
import { loadCore, loadMetrics } from './data.js'
import { buildLayers } from './layers.js'
import { buildPolicies, buildBudgetScenarios } from './policies.js'
import { api, API_BASE, API_CONFIGURED, randomBytes32 } from './api.js'
import { initialState, reducer } from './state.js'
import MapView from './components/MapView.jsx'
import LayerControl from './components/LayerControl.jsx'
import Legend from './components/Legend.jsx'
import DetailPanel from './components/DetailPanel.jsx'
import PolicyCompare from './components/PolicyCompare.jsx'
import RegisterPanel from './components/RegisterPanel.jsx'
import SpendPanel from './components/SpendPanel.jsx'
import ChangeAttemptPanel from './components/ChangeAttemptPanel.jsx'
import Limitations from './components/Limitations.jsx'

const STEPS = [
  { n: 1, label: '① 지도' },
  { n: 2, label: '② 정책 비교' },
  { n: 3, label: '③ 등록' },
  { n: 4, label: '④ 결제' },
  { n: 5, label: '⑤ 변경 시도' },
]

export default function App() {
  // 정적 데이터(core)는 시연 상태와 수명이 달라 reducer 밖 단순 슬롯에 둔다.
  const [core, setCore] = useReducer((_, next) => next, null)
  const [state, dispatch] = useReducer(reducer, initialState)

  const meta = core && core !== 'error' ? core.meta : null
  const policies = useMemo(() => (meta ? buildPolicies(meta) : []), [meta])
  const scenarios = useMemo(() => (meta ? buildBudgetScenarios(meta) : []), [meta])

  const activePolicy = policies.find((p) => p.id === state.policyId) ?? null
  const activeScenario = scenarios.find((s) => s.id === state.scenarioId) ?? null

  // 캐시백률 레이어가 어느 열을 색칠할지: 정책 C 면 예산 시나리오 열, 그 외는 정책 열.
  const rateField =
    activePolicy?.id === 'c_priority'
      ? activeScenario?.rateField ?? 'rate_c'
      : activePolicy?.rateField ?? 'rate_c'
  const rateDescription = activePolicy?.description ?? null

  const layers = useMemo(
    () => (meta ? buildLayers(meta, { rateField, rateDescription }) : []),
    [meta, rateField, rateDescription],
  )
  const layer = layers.find((l) => l.id === state.layerId) ?? layers[0] ?? null

  // 정책 ID: 서버 manifest 우선, 없으면 meta.json 의 값
  const policyId =
    state.manifest.data?.policy_version_id ?? meta?.ledger_manifest?.policy_version_id ?? null

  // ---- 초기 로딩 (정적 데이터만) ----
  useEffect(() => {
    loadCore()
      .then(setCore)
      .catch(() => setCore('error'))
  }, [])

  // ---- API readiness + manifest. 실패해도 화면 전체가 깨지지 않는다 ----
  useEffect(() => {
    if (!API_CONFIGURED) return
    dispatch({ type: 'READY_PENDING' })
    api
      .ready()
      .then((d) => dispatch({ type: 'READY_OK', data: d }))
      .catch((e) => dispatch({ type: 'READY_FAIL', error: e }))
    api
      .manifest()
      .then((d) => dispatch({ type: 'MANIFEST_OK', data: d }))
      .catch((e) => dispatch({ type: 'MANIFEST_FAIL', error: e }))
  }, [])

  const apiEnabled =
    API_CONFIGURED && state.apiReady.status === 'ok' && state.apiReady.data?.ready === true

  const counts = useMemo(() => {
    const acc = {}
    if (!meta || !layer) return acc
    for (const t of core.tByCd.values()) {
      if (!t.analysis_target) continue
      const a = core.aByCd.get(t.grid_cd)
      const k = layer.tallyKey ? layer.tallyKey(t, a) : 'null'
      acc[k] = (acc[k] ?? 0) + 1
    }
    return acc
  }, [core, meta, layer])

  const handleSelect = useCallback((cd) => {
    dispatch({ type: 'SELECT_GRID', gridCd: cd })
    dispatch({ type: 'METRICS_PENDING' })
    loadMetrics()
      .then((m) => dispatch({ type: 'METRICS_OK', metrics: m }))
      .catch(() => dispatch({ type: 'METRICS_FAIL' }))
  }, [])

  // ---- 정책 원본·예산·이력 새로고침 ----
  const refreshPolicy = useCallback(async () => {
    if (!policyId) return
    try {
      dispatch({ type: 'POLICY_SNAPSHOT', data: await api.policy(policyId) })
    } catch {
      /* 아직 미등록이면 조용히 넘어간다 */
    }
    try {
      dispatch({ type: 'POLICY_BUDGET', data: await api.policyBudget(policyId) })
    } catch {
      /* 미등록 */
    }
    try {
      dispatch({ type: 'SPEND_HISTORY', data: await api.spendHistory(policyId) })
    } catch {
      /* noop */
    }
    try {
      dispatch({ type: 'CHANGE_HISTORY', data: await api.changeHistory(policyId) })
    } catch {
      /* noop */
    }
  }, [policyId])

  useEffect(() => {
    if (apiEnabled && policyId) refreshPolicy()
  }, [apiEnabled, policyId, refreshPolicy])

  // ---- 3. 정책 등록 ----
  const onRegister = useCallback(async () => {
    dispatch({ type: 'REGISTER_PENDING' })
    try {
      const d = await api.registerPolicy()
      dispatch({ type: 'REGISTER_OK', data: d })
    } catch (e) {
      if (e.status === 409 && e.code === 'policy_already_registered') {
        dispatch({ type: 'REGISTER_ALREADY' })
      } else {
        dispatch({ type: 'REGISTER_FAIL', error: e })
        return
      }
    }
    refreshPolicy()
  }, [refreshPolicy])

  // ---- 4. 가상 결제 ----
  const onSpend = useCallback(async () => {
    if (!policyId || !state.selected) return
    dispatch({ type: 'SPEND_PENDING' })
    try {
      const d = await api.spend({
        policy_version_id: policyId,
        grid_cd: state.selected,
        payment_amount_won: state.paymentAmount,
        payment_ref_hash: randomBytes32(), // 고엔트로피 난수. 개인정보를 해시하지 않는다
      })
      dispatch({ type: 'SPEND_OK', data: d })
    } catch (e) {
      dispatch({ type: 'SPEND_FAIL', error: e })
    }
    refreshPolicy()
  }, [policyId, state.selected, state.paymentAmount, refreshPolicy])

  // ---- 5. 정책 변경 시도 ----
  const onAttempt = useCallback(async () => {
    if (!policyId || !state.policySnapshot) return
    // 기존 값과 다른 임의값을 클라이언트가 생성한다.
    const attempted = {
      attempted_merkle_root: randomBytes32(),
      attempted_total_budget_won: (state.policySnapshot.total_budget_won ?? 0) + 1,
      reason_hash: randomBytes32(),
    }
    dispatch({ type: 'CHANGE_PENDING', attempted })
    try {
      const d = await api.changeAttempt(policyId, attempted)
      dispatch({ type: 'CHANGE_OK', data: d })
    } catch (e) {
      dispatch({ type: 'CHANGE_FAIL', error: e })
    }
    refreshPolicy()
  }, [policyId, state.policySnapshot, refreshPolicy])

  if (core === 'error') return <div className="fatal">정적 데이터 로딩 실패</div>
  if (!meta || !layer) return <div className="fatal">데이터 불러오는 중…</div>

  const c = meta.counts ?? {}
  const sel = state.selected
    ? {
        t: core.tByCd.get(state.selected),
        a: core.aByCd.get(state.selected),
        m: state.metrics?.get(state.selected) ?? null,
      }
    : null

  return (
    <div className="app">
      <MapView
        grids={core.grids}
        tByCd={core.tByCd}
        aByCd={core.aByCd}
        layer={layer}
        showNonTarget={state.showNonTarget}
        selected={state.selected}
        onSelect={handleSelect}
        bbox={core.bbox}
      />

      <aside className="sidebar">
        <h1>{meta.title ?? '대구로페이 상권 지도'}</h1>

        <nav className="steps">
          {STEPS.map((s) => (
            <button
              key={s.n}
              type="button"
              className={state.step === s.n ? 'on' : ''}
              onClick={() => dispatch({ type: 'SET_STEP', step: s.n })}
            >
              {s.label}
            </button>
          ))}
        </nav>

        {state.step !== 1 && state.selected && (
          <p className="hint sel-line">
            선택 격자 <b>{state.selected}</b> · {sel?.t?.adm_dong ?? '—'}
          </p>
        )}

        {state.step === 1 && (
          <>
            <LayerControl
              layers={layers}
              layerId={layer.id}
              onLayerId={(id) => dispatch({ type: 'SET_LAYER', layerId: id })}
              showNonTarget={state.showNonTarget}
              onShowNonTarget={(v) => dispatch({ type: 'SET_NON_TARGET', value: v })}
            />
            <Legend layer={layer} counts={counts} />
            <DetailPanel sel={sel} meta={meta} metricsLoading={state.metricsLoading} />
          </>
        )}

        {state.step === 2 && (
          <>
            <PolicyCompare
              meta={meta}
              policies={policies}
              scenarios={scenarios}
              state={state}
              dispatch={dispatch}
            />
            <Legend layer={layer} counts={counts} />
          </>
        )}

        {state.step === 3 && (
          <RegisterPanel state={state} apiEnabled={apiEnabled} onRegister={onRegister} />
        )}

        {state.step === 4 && (
          <SpendPanel
            state={state}
            sel={sel}
            apiEnabled={apiEnabled}
            onSpend={onSpend}
            dispatch={dispatch}
          />
        )}

        {state.step === 5 && (
          <ChangeAttemptPanel state={state} apiEnabled={apiEnabled} onAttempt={onAttempt} />
        )}

        <Limitations meta={meta} apiBase={API_BASE} apiReady={state.apiReady} />

        <footer className="foot hint">
          schema {meta.schema_version} · 격자 {(c.rows ?? 0).toLocaleString('ko-KR')} · 대구{' '}
          {(c.in_daegu ?? 0).toLocaleString('ko-KR')} · 분석대상 {c.analysis_target ?? '?'} · 유형확정{' '}
          {c.classified_target ?? '?'} · 초기로딩 {core.loadMs} ms
        </footer>
      </aside>
    </div>
  )
}

import { useCallback, useEffect, useMemo, useReducer, useState } from 'react'
import 'leaflet/dist/leaflet.css'
import './App.css'
import { loadCore, loadMetrics } from './data.js'
import { buildLayers } from './layers.js'
import { loadInitialState, reducer, saveHistory } from './state.js'
import { REPRESENTATIVE_QUESTION } from './demoScenario.js'
import { AppHeader, StageBar } from './components/AppHeader.jsx'
import GlobalNavigation from './components/GlobalNavigation.jsx'
import RequestHome from './components/RequestHome.jsx'
import MapView from './components/MapView.jsx'
import LayerControl from './components/LayerControl.jsx'
import Legend from './components/Legend.jsx'
import DetailPanel from './components/DetailPanel.jsx'
import WorkflowPanel from './components/WorkflowPanel.jsx'

export default function App() {
  const [core, setCore] = useState(null)
  const [state, dispatch] = useReducer(reducer, null, loadInitialState)

  const meta = core && core !== 'error' ? core.meta : null
  const layers = useMemo(() => (meta ? buildLayers(meta) : []), [meta])
  const layer = layers.find((item) => item.id === state.layerId) ?? layers[0] ?? null
  const isRequestStage = state.stage === 'REQUEST'
  const isResultStage = state.stage === 'RESULT'
  // 결과 검토 이후(내보내기)에도 지도는 선택한 결과 레이어를 유지하되 조작은 RESULT 에서만 한다.
  const showsResultMap = isResultStage || state.stage === 'EXPORT'

  useEffect(() => {
    saveHistory(state.history)
  }, [state.history])

  useEffect(() => {
    loadCore()
      .then(setCore)
      .catch(() => setCore('error'))
  }, [])

  const counts = useMemo(() => {
    const acc = {}
    if (!core || core === 'error' || !layer) return acc
    for (const t of core.tByCd.values()) {
      if (!t.analysis_target) continue
      const a = core.aByCd.get(t.grid_cd)
      const key = layer.tallyKey ? layer.tallyKey(t, a) : 'null'
      acc[key] = (acc[key] ?? 0) + 1
    }
    return acc
  }, [core, layer])

  const handleSelect = useCallback((gridCd) => {
    if (!isResultStage) return
    dispatch({ type: 'SELECT_GRID', gridCd })
    dispatch({ type: 'METRICS_PENDING' })
    loadMetrics()
      .then((metrics) => dispatch({ type: 'METRICS_OK', metrics }))
      .catch(() => dispatch({ type: 'METRICS_FAIL' }))
  }, [isResultStage])

  if (core === 'error') return <div className="fatal">정적 데이터 로딩 실패</div>
  if (!meta || !layer) return <div className="fatal">데이터 불러오는 중…</div>

  const selected = state.selected
    ? {
        t: core.tByCd.get(state.selected),
        a: core.aByCd.get(state.selected),
        m: state.metrics?.get(state.selected) ?? null,
      }
    : null
  const c = meta.counts ?? {}

  return (
    <div className="app-frame">
      <AppHeader
        demoMode={state.demoMode}
        onToggleDemo={() => dispatch({ type: 'TOGGLE_DEMO' })}
        onFillQuestion={() => dispatch({ type: 'USE_RECOMMENDED_QUERY', query: REPRESENTATIVE_QUESTION })}
        onRestart={() => dispatch({ type: 'RESET_REQUEST' })}
        onUnlockAll={() => dispatch({ type: 'UNLOCK_ALL_STAGES' })}
      />
      {state.demoMode && (
        <StageBar
          stage={state.stage}
          furthestStage={state.furthestStage}
          onStage={(stage) => dispatch({ type: 'SET_STAGE', stage })}
        />
      )}

      <div className="app-main">
        <GlobalNavigation
          meta={meta}
          history={state.history}
          currentHistoryId={state.currentHistoryId}
          onNewRequest={() => dispatch({ type: 'RESET_REQUEST' })}
          onOpenHistory={(id) => dispatch({ type: 'OPEN_HISTORY', id })}
          onClearHistory={() => dispatch({ type: 'CLEAR_HISTORY' })}
        />

        {isRequestStage ? (
          <RequestHome key={state.requestSession} state={state} dispatch={dispatch} />
        ) : (
          <div className={`app-shell${state.sidebarCollapsed ? ' is-collapsed' : ''}`}>
            <div className="app-body">
              <aside className="context-sidebar" aria-label="정책 검토 문맥 패널">
                <button
                  type="button"
                  className="collapse-button"
                  onClick={() => dispatch({ type: 'TOGGLE_SIDEBAR' })}
                  aria-label={state.sidebarCollapsed ? '단계 패널 열기' : '단계 패널 접기'}
                  title={state.sidebarCollapsed ? '패널 열기' : '패널 접기'}
                >
                  <span aria-hidden="true">{state.sidebarCollapsed ? '›' : '‹'}</span>
                </button>

                {!state.sidebarCollapsed && (
                  <div className="sidebar-content">
                    <WorkflowPanel
                      state={state}
                      meta={meta}
                      core={core}
                      onStage={(stage) => dispatch({ type: 'SET_STAGE', stage })}
                      onAdvance={() => dispatch({ type: 'ADVANCE_STAGE' })}
                    />

                    {isResultStage && (
                      <>
                        <div className="sidebar-divider" />
                        <section className="map-controls" aria-label="지도 표시 설정">
                          <div className="section-heading">
                            <p className="section-kicker">MAP</p>
                            <h2>지도 보기</h2>
                          </div>
                          <LayerControl
                            layers={layers.filter((item) => item.id !== 'overview')}
                            layerId={layer.id}
                            onLayerId={(id) => dispatch({ type: 'SET_LAYER', layerId: id })}
                            showNonTarget={state.showNonTarget}
                            onShowNonTarget={(value) => dispatch({ type: 'SET_NON_TARGET', value })}
                          />
                          <Legend layer={layer} counts={counts} />
                          <DetailPanel sel={selected} meta={meta} metricsLoading={state.metricsLoading} />
                        </section>

                        <footer className="data-summary">
                          전체 {(c.rows ?? 0).toLocaleString('ko-KR')} · 대구 {(c.in_daegu ?? 0).toLocaleString('ko-KR')} · 분석 대상 {c.analysis_target ?? '확인 필요'}
                        </footer>
                      </>
                    )}
                  </div>
                )}
              </aside>

              <main className="map-area" aria-label="대구 상권 분석 지도">
                <MapView
                  key={state.sidebarCollapsed ? 'map-collapsed' : 'map-expanded'}
                  grids={core.grids}
                  tByCd={core.tByCd}
                  aByCd={core.aByCd}
                  layer={showsResultMap ? layer : layers[0]}
                  showNonTarget={state.showNonTarget}
                  selected={isResultStage ? state.selected : null}
                  onSelect={handleSelect}
                  bbox={core.bbox}
                  interactive={isResultStage}
                />
                <div className="map-caption">
                  <span className="map-caption-dot" aria-hidden="true" />
                  {showsResultMap ? `${layer.label} · 500m 격자` : '대구광역시 · 500m 분석 가능 격자'}
                </div>
              </main>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

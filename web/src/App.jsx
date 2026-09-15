import { useEffect, useMemo, useReducer, useState } from 'react'
import 'leaflet/dist/leaflet.css'
import './App.css'
import { loadCore } from './data.js'
import { buildLayers } from './layers.js'
import { loadInitialState, reducer, saveAssets, saveHistory } from './state.js'
import { REPRESENTATIVE_QUESTION } from './demoScenario.js'
import { useAiRuns } from './ai/useAiRuns.js'
import { AppHeader, StageBar } from './components/AppHeader.jsx'
import GlobalNavigation from './components/GlobalNavigation.jsx'
import RequestHome from './components/RequestHome.jsx'
import Workspace from './components/workspace/Workspace.jsx'

export default function App() {
  const [core, setCore] = useState(null)
  const [state, dispatch] = useReducer(reducer, null, loadInitialState)

  const meta = core && core !== 'error' ? core.meta : null
  const layers = useMemo(() => (meta ? buildLayers(meta) : []), [meta])

  useAiRuns(state, dispatch)

  useEffect(() => {
    saveHistory(state.history)
  }, [state.history])

  useEffect(() => {
    saveAssets(state.savedAssets)
  }, [state.savedAssets])

  useEffect(() => {
    loadCore()
      .then(setCore)
      .catch(() => setCore('error'))
  }, [])

  if (core === 'error') return <div className="fatal">정적 데이터 로딩 실패</div>
  if (!meta) return <div className="fatal">데이터 불러오는 중…</div>

  return (
    <div className="app-frame">
      <AppHeader
        demoMode={state.demoMode}
        aiSpeed={state.aiSpeed}
        onToggleDemo={() => dispatch({ type: 'TOGGLE_DEMO' })}
        onSpeed={(speed) => dispatch({ type: 'SET_SPEED', speed })}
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
          savedAssets={state.savedAssets}
          onRemoveAsset={(id) => dispatch({ type: 'REMOVE_ASSET', id })}
          onNewRequest={() => dispatch({ type: 'RESET_REQUEST' })}
          onOpenHistory={(id) => dispatch({ type: 'OPEN_HISTORY', id })}
          onClearHistory={() => dispatch({ type: 'CLEAR_HISTORY' })}
        />

        {state.stage === 'REQUEST' ? (
          <RequestHome key={state.requestSession} state={state} dispatch={dispatch} />
        ) : (
          <Workspace state={state} dispatch={dispatch} core={core} meta={meta} layers={layers} />
        )}
      </div>
    </div>
  )
}

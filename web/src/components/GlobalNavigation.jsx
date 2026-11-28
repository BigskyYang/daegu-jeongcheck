import { useEffect, useRef, useState } from 'react'
import RawDataTree, { DataTree } from './RawDataTree.jsx'
import { buildGeneratedTree } from '../generatedData.js'
import { DEMO_STAGES } from '../demoScenario.js'

function formatSubmittedAt(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function ReviewHistory({ history, currentHistoryId, onOpen, onClear }) {
  if (!history.length) {
    return <p className="history-empty">아직 검토 기록이 없습니다. 정책 질문을 분석하면 여기에 쌓입니다.</p>
  }
  return (
    <>
      <ul className="history-list">
        {history.map((item) => {
          const stage = DEMO_STAGES[item.furthestStage] ?? DEMO_STAGES[1]
          return (
            <li key={item.id}>
              <button
                type="button"
                className={item.id === currentHistoryId ? 'is-current' : ''}
                aria-current={item.id === currentHistoryId ? 'true' : undefined}
                onClick={() => onOpen(item.id)}
              >
                <span className="history-query">{item.query}</span>
                <span className="history-meta">
                  <b>{stage.number}. {stage.label}</b>까지 진행 · {formatSubmittedAt(item.submittedAt)}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      <button type="button" className="history-clear" onClick={onClear}>기록 지우기</button>
    </>
  )
}

const DRAWERS = {
  data: { title: '보유 자료', description: '분석에 활용할 수 있는 원본 자료입니다. 가공 산출물은 포함하지 않습니다.' },
  generated: { title: '생성 자료', description: '분석 과정에서 만들어 저장한 축과 파생 데이터입니다. 저장한 자료는 이 브라우저에만 남습니다.' },
  recent: { title: '최근 검토 기록', description: '분석한 질문과 진행한 단계입니다. 누르면 그 단계부터 다시 봅니다.' },
}

const RAIL_ITEMS = [
  { id: 'data', icon: 'data', label: '보유 자료', aria: '보유 자료' },
  { id: 'generated', icon: 'generated', label: '생성 자료', aria: '생성 자료' },
  { id: 'recent', icon: 'recent', label: '검토 기록', aria: '최근 검토 기록' },
]

function NavIcon({ name }) {
  const paths = {
    new: <><path d="M12 5v14M5 12h14" /></>,
    data: <><ellipse cx="12" cy="6" rx="7" ry="3" /><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" /></>,
    generated: <><path d="m12 3.5 8.5 4.25L12 12 3.5 7.75z" /><path d="m3.5 12 8.5 4.25L20.5 12M3.5 16.25 12 20.5l8.5-4.25" /></>,
    recent: <><path d="M4 12a8 8 0 1 0 2.3-5.7L4 8.6" /><path d="M4 4v4.6h4.6M12 8v5l3 2" /></>,
    close: <><path d="m6 6 12 12M18 6 6 18" /></>,
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        {paths[name]}
      </g>
    </svg>
  )
}

export default function GlobalNavigation({
  meta,
  history,
  currentHistoryId,
  savedAssets = [],
  onRemoveAsset,
  onNewRequest,
  onOpenHistory,
  onClearHistory,
}) {
  const [drawer, setDrawer] = useState(null)
  const openerRef = useRef(null)
  const closeButtonRef = useRef(null)

  // 서랍을 연 레일 버튼으로 포커스를 되돌린다.
  const openDrawer = (id, event) => {
    openerRef.current = event.currentTarget
    setDrawer(id)
  }

  const closeDrawer = () => {
    setDrawer(null)
    requestAnimationFrame(() => openerRef.current?.focus())
  }

  useEffect(() => {
    if (!drawer) return undefined
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') closeDrawer()
    }
    document.addEventListener('keydown', handleKeyDown)
    requestAnimationFrame(() => closeButtonRef.current?.focus())
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [drawer])

  const startNewRequest = () => {
    onNewRequest()
    closeDrawer()
  }

  const current = drawer ? DRAWERS[drawer] : null
  const isWideDrawer = drawer === 'data' || drawer === 'generated' || drawer === 'recent'

  return (
    <>
      <aside className={`global-rail${current ? ' is-pinned' : ''}`} aria-label="전역 메뉴">
        <nav>
          <button type="button" aria-label="새 정책 검토" title="새 정책 검토" onClick={startNewRequest}>
            <NavIcon name="new" />
            <span aria-hidden="true">새 검토</span>
          </button>
          {RAIL_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={drawer === item.id ? 'is-active' : ''}
              aria-label={item.aria}
              aria-expanded={drawer === item.id}
              aria-controls="global-drawer"
              title={item.aria}
              onClick={(event) => openDrawer(item.id, event)}
            >
              <NavIcon name={item.icon} />
              <span aria-hidden="true">{item.label}</span>
            </button>
          ))}
        </nav>
      </aside>

      {current && (
        <div className="drawer-layer">
          <button className="drawer-backdrop" type="button" aria-label="메뉴 닫기" onClick={closeDrawer} />
          <aside
            id="global-drawer"
            className={`global-drawer${isWideDrawer ? ' is-wide' : ''}`}
            aria-label="정Check 메뉴"
          >
            <header>
              <div>
                <span>정Check</span>
                <h2>{current.title}</h2>
                {current.description && <p className="drawer-description">{current.description}</p>}
              </div>
              <button ref={closeButtonRef} type="button" aria-label="메뉴 닫기" onClick={closeDrawer}>
                <NavIcon name="close" />
              </button>
            </header>

            {drawer === 'data' && (
              <div className="drawer-section">
                <RawDataTree />
              </div>
            )}

            {drawer === 'generated' && (
              <div className="drawer-section">
                <DataTree nodes={buildGeneratedTree(meta, savedAssets, onRemoveAsset)} />
              </div>
            )}

            {drawer === 'recent' && (
              <div className="drawer-section">
                <ReviewHistory
                  history={history}
                  currentHistoryId={currentHistoryId}
                  onOpen={(id) => {
                    onOpenHistory(id)
                    closeDrawer()
                  }}
                  onClear={onClearHistory}
                />
              </div>
            )}
          </aside>
        </div>
      )}
    </>
  )
}

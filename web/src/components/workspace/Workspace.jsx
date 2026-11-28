import { useCallback, useRef, useState } from 'react'
import ChatPane from './ChatPane.jsx'
import ArtifactPanel from './ArtifactPanel.jsx'

const WIDTH_KEY = 'jungcheck.chatWidth'
const MIN_CHAT = 340
const MIN_PANEL = 440
const DEFAULT_CHAT = 520
const COLLAPSED_CHAT = 52
const KEY_STEP = 32

function readWidth() {
  try {
    const saved = Number(localStorage.getItem(WIDTH_KEY))
    return Number.isFinite(saved) && saved >= MIN_CHAT ? saved : DEFAULT_CHAT
  } catch {
    return DEFAULT_CHAT
  }
}

function storeWidth(width) {
  try {
    localStorage.setItem(WIDTH_KEY, String(Math.round(width)))
  } catch {
    // 너비 기억은 편의 기능이라 실패해도 무시한다.
  }
}

// 제출 이후 작업 화면: 왼쪽 대화 | 끌어서 조절하는 경계 | 오른쪽 결과물.
export default function Workspace({ state, dispatch, core, meta, layers }) {
  const containerRef = useRef(null)
  const [chatWidth, setChatWidth] = useState(readWidth)
  const [collapsed, setCollapsed] = useState(false)
  const [resizing, setResizing] = useState(false)
  // 지도(Leaflet)는 컨테이너 크기가 바뀌면 다시 마운트해야 캔버스 치수가 맞는다.
  const [layoutVersion, setLayoutVersion] = useState(0)

  const clamp = useCallback((width) => {
    const total = containerRef.current?.getBoundingClientRect().width ?? 1200
    return Math.max(MIN_CHAT, Math.min(width, total - MIN_PANEL))
  }, [])

  const finishLayout = (width) => {
    storeWidth(width)
    setLayoutVersion((value) => value + 1)
  }

  const toggleCollapsed = () => {
    setCollapsed((value) => !value)
    setLayoutVersion((value) => value + 1)
  }

  const onPointerDown = (event) => {
    if (event.button !== 0) return
    event.preventDefault()
    const handle = event.currentTarget
    try {
      handle.setPointerCapture(event.pointerId)
    } catch {
      // 캡처가 안 되는 입력이어도 드래그 자체는 진행한다.
    }
    setCollapsed(false)
    setResizing(true)
    const left = containerRef.current.getBoundingClientRect().left
    let latest = chatWidth
    const onMove = (moveEvent) => {
      latest = clamp(moveEvent.clientX - left)
      setChatWidth(latest)
    }
    const onUp = () => {
      handle.removeEventListener('pointermove', onMove)
      handle.removeEventListener('pointerup', onUp)
      handle.removeEventListener('pointercancel', onUp)
      setResizing(false)
      finishLayout(latest)
    }
    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('pointerup', onUp)
    handle.addEventListener('pointercancel', onUp)
  }

  const onKeyDown = (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      toggleCollapsed()
      return
    }
    const delta = event.key === 'ArrowLeft' ? -KEY_STEP : event.key === 'ArrowRight' ? KEY_STEP : 0
    if (!delta) return
    event.preventDefault()
    const next = clamp(chatWidth + delta)
    setCollapsed(false)
    setChatWidth(next)
    finishLayout(next)
  }

  const columns = `${collapsed ? COLLAPSED_CHAT : chatWidth}px 8px minmax(0, 1fr)`

  return (
    <main
      ref={containerRef}
      className={`workspace${resizing ? ' is-resizing' : ''}${collapsed ? ' is-chat-collapsed' : ''}`}
      style={{ gridTemplateColumns: columns }}
    >
      <ChatPane state={state} dispatch={dispatch} collapsed={collapsed} onToggleCollapsed={toggleCollapsed} />
      <div
        className="workspace-divider"
        role="separator"
        aria-orientation="vertical"
        aria-label="대화와 결과물 너비 조절 (방향키로 조절, Enter로 대화 접기)"
        aria-valuenow={collapsed ? COLLAPSED_CHAT : Math.round(chatWidth)}
        aria-valuemin={MIN_CHAT}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onDoubleClick={toggleCollapsed}
        onKeyDown={onKeyDown}
        title="끌어서 너비 조절 · 두 번 눌러 대화 접기"
      >
        <span aria-hidden="true" />
      </div>
      <ArtifactPanel
        state={state}
        dispatch={dispatch}
        core={core}
        meta={meta}
        layers={layers}
        layoutVersion={layoutVersion}
      />
    </main>
  )
}

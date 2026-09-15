import { useEffect, useRef, useState } from 'react'
import { DEMO_STAGES } from '../demoScenario.js'
import { AI_MODE } from '../ai/client.js'

const SPEEDS = [
  { value: 1, label: '보통' },
  { value: 3, label: '3배' },
  { value: 'instant', label: '건너뛰기' },
]

// 발표자용 시연 메뉴. 영상 녹화 중 흐름을 빠르게 재현하거나 되돌리는 용도다.
function DemoMenu({ demoMode, aiSpeed, onToggleDemo, onSpeed, onFillQuestion, onRestart, onUnlockAll }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)
  const buttonRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const handlePointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) setOpen(false)
    }
    const handleKeyDown = (event) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      buttonRef.current?.focus()
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  const run = (action) => {
    action()
    setOpen(false)
  }

  return (
    <div ref={rootRef} className="demo-menu">
      <button
        ref={buttonRef}
        type="button"
        className="demo-menu-button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <b>DEMO</b>시연 메뉴
      </button>
      {open && (
        <div className="demo-menu-list" role="menu" aria-label="시연 메뉴">
          <button type="button" role="menuitem" onClick={() => run(onFillQuestion)}>
            <span>대표 질문 넣기</span>
            <small>시작 화면 입력창에 시연 질문을 채웁니다</small>
          </button>
          <button type="button" role="menuitem" onClick={() => run(onUnlockAll)}>
            <span>전체 단계 열기</span>
            <small>대표 질문을 로딩 없이 계획·실행까지 돌려 모든 단계를 엽니다</small>
          </button>
          <button type="button" role="menuitem" onClick={() => run(onRestart)}>
            <span>처음부터</span>
            <small>질문과 단계 진행을 초기화합니다</small>
          </button>
          <div className="demo-menu-divider" role="separator" />
          <div className="demo-menu-group" role="group" aria-label="AI 응답 속도">
            <span>AI 응답 속도</span>
            <div>
              {SPEEDS.map((speed) => (
                <button
                  key={speed.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={aiSpeed === speed.value}
                  onClick={() => onSpeed(speed.value)}
                >
                  {speed.label}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={demoMode}
            onClick={() => run(onToggleDemo)}
          >
            <span>단계 막대 표시</span>
            <i className="demo-menu-check" aria-hidden="true" />
          </button>
          <p className="demo-menu-mode">AI 모드: <b>{AI_MODE}</b></p>
        </div>
      )}
    </div>
  )
}

export function AppHeader({ demoMode, aiSpeed, onToggleDemo, onSpeed, onFillQuestion, onRestart, onUnlockAll }) {
  return (
    <header className="app-top">
      <img
        src={`${import.meta.env.BASE_URL}assets/logo.png`}
        alt="대구 정Check"
        className="app-top-logo"
      />
      <span className="region-pill"><i aria-hidden="true" />대구광역시</span>
      <div className="app-top-right">
        <DemoMenu
          demoMode={demoMode}
          aiSpeed={aiSpeed}
          onToggleDemo={onToggleDemo}
          onSpeed={onSpeed}
          onFillQuestion={onFillQuestion}
          onRestart={onRestart}
          onUnlockAll={onUnlockAll}
        />
      </div>
    </header>
  )
}

// 시연용 화살표 단계 막대. 아직 도달하지 않은 단계는 누를 수 없다.
export function StageBar({ stage, furthestStage, onStage }) {
  const currentIndex = DEMO_STAGES.findIndex((item) => item.id === stage)
  return (
    <nav className="stage-bar" aria-label="정Check 시연 단계">
      {DEMO_STAGES.map((item, index) => {
        const accessible = index <= furthestStage
        const state = index === currentIndex ? 'is-current' : index < currentIndex ? 'is-done' : ''
        return (
          <button
            key={item.id}
            type="button"
            className={`stage-seg ${state}`}
            aria-current={index === currentIndex ? 'step' : undefined}
            disabled={!accessible}
            title={accessible ? item.label : '이전 단계를 먼저 완료해 주세요.'}
            onClick={() => onStage(item.id)}
          >
            <span className="stage-seg-number" aria-hidden="true">{index < currentIndex ? '✓' : item.number}</span>
            <b>{item.label}</b>
          </button>
        )
      })}
    </nav>
  )
}

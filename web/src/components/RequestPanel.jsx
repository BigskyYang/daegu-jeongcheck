import { useEffect, useRef, useState } from 'react'

function PlusIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

function OptionIcon({ type }) {
  if (type === 'image') {
    return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="14" rx="2" /><circle cx="9" cy="10" r="1.5" /><path d="m6 17 4-4 3 3 2-2 3 3" /></svg>
  }
  if (type === 'voice') {
    return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="4" width="6" height="11" rx="3" /><path d="M6 11a6 6 0 0 0 12 0M12 17v3M9 20h6" /></svg>
  }
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l4 4v14H7zM14 3v5h5" /></svg>
}

function AnalysisIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M4 19V11M9 19V6M14 19v-4M19 19V9" />
      <path d="m15.5 4 .7 1.8L18 6.5l-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" />
    </svg>
  )
}

export default function RequestPanel({ state, dispatch }) {
  const inputRef = useRef(null)
  const imageInputRef = useRef(null)
  const fileInputRef = useRef(null)
  const voiceInputRef = useRef(null)
  const attachmentControlRef = useRef(null)
  const attachmentButtonRef = useRef(null)
  const [isComposing, setIsComposing] = useState(false)
  const [attachments, setAttachments] = useState([])
  const [attachmentMenuOpen, setAttachmentMenuOpen] = useState(false)
  const canSubmit = state.query.trim().length > 0

  const submit = () => dispatch({ type: 'SUBMIT_REQUEST' })

  const handleKeyDown = (event) => {
    if (event.key !== 'Enter' || event.shiftKey || isComposing || event.nativeEvent.isComposing) return
    event.preventDefault()
    submit()
  }

  useEffect(() => {
    if (!attachmentMenuOpen) return undefined
    const handlePointerDown = (event) => {
      if (!attachmentControlRef.current?.contains(event.target)) setAttachmentMenuOpen(false)
    }
    const handleEscape = (event) => {
      if (event.key !== 'Escape') return
      setAttachmentMenuOpen(false)
      attachmentButtonRef.current?.focus()
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [attachmentMenuOpen])

  const addAttachments = (event) => {
    const selected = Array.from(event.target.files ?? [])
    if (selected.length) setAttachments((current) => [...current, ...selected])
    event.target.value = ''
  }

  const chooseAttachment = (inputRef) => {
    setAttachmentMenuOpen(false)
    inputRef.current?.click()
  }

  return (
    <div className="request-panel">
      <label className="sr-only" htmlFor="policy-question">정책 질문</label>
      <div className="prompt-bar">
        <div ref={attachmentControlRef} className="attachment-control">
          <input
            ref={imageInputRef}
            hidden
            type="file"
            multiple
            accept="image/*"
            onChange={addAttachments}
          />
          <input
            ref={fileInputRef}
            hidden
            type="file"
            multiple
            accept=".pdf,.csv,.xlsx,.xls,.doc,.docx,.txt,.hwp,.hwpx"
            onChange={addAttachments}
          />
          <input
            ref={voiceInputRef}
            hidden
            type="file"
            multiple
            accept="audio/*"
            onChange={addAttachments}
          />
          <button
            ref={attachmentButtonRef}
            type="button"
            className="attachment-action"
            aria-label="첨부 옵션 열기"
            aria-haspopup="menu"
            aria-expanded={attachmentMenuOpen}
            onClick={() => setAttachmentMenuOpen((open) => !open)}
          >
            <PlusIcon />
          </button>
          {attachmentMenuOpen && (
            <div className="attachment-menu" role="menu" aria-label="첨부 유형 선택">
              <button type="button" role="menuitem" onClick={() => chooseAttachment(imageInputRef)}>
                <OptionIcon type="image" /><span>이미지</span>
              </button>
              <button type="button" role="menuitem" onClick={() => chooseAttachment(fileInputRef)}>
                <OptionIcon type="file" /><span>파일</span>
              </button>
              <button type="button" role="menuitem" onClick={() => chooseAttachment(voiceInputRef)}>
                <OptionIcon type="voice" /><span>음성</span>
              </button>
            </div>
          )}
        </div>
        <textarea
          ref={inputRef}
          id="policy-question"
          value={state.query}
          rows="1"
          placeholder="어떤 정책을 검토할까요?"
          onChange={(event) => dispatch({ type: 'SET_QUERY', value: event.target.value })}
          onKeyDown={handleKeyDown}
          onCompositionStart={() => setIsComposing(true)}
          onCompositionEnd={() => setIsComposing(false)}
          aria-describedby="query-feedback attachment-feedback"
          aria-invalid={Boolean(state.requestError)}
        />
        <button
          type="button"
          className="analysis-action"
          disabled={!canSubmit}
          onClick={submit}
        >
          <AnalysisIcon />
          분석
        </button>
      </div>
      <div className="prompt-feedback">
        <span id="query-feedback" className="validation-message" aria-live="polite">
          {state.requestError ?? ''}
        </span>
        <span id="attachment-feedback" className="attachment-feedback" aria-live="polite">
          {attachments.length === 1
            ? `첨부: ${attachments[0].name}`
            : attachments.length > 1
              ? `첨부 ${attachments.length}개 선택됨`
              : ''}
        </span>
      </div>
    </div>
  )
}

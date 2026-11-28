// plan.js · execute.js 공용 HTTP 라우트 유틸. 여기 한 곳에만 두고 각 라우트는 이 파일에서
// import 한다 — 복사해서 각자 파일에 다시 쓰지 않는다.

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const RECORDINGS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'recordings')

export function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let data = ''
    req.on('data', (chunk) => {
      data += chunk
    })
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {})
      } catch (err) {
        reject(err)
      }
    })
    req.on('error', reject)
  })
}

export function makeRunId() {
  return `r_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

// §7 [C] 실측 확정(2026-09-18, AI_FAKE_MODEL 로 재현): `req`(IncomingMessage)는 Readable 스트림이라
// 요청 본문을 다 읽으면(=readJsonBody 가 끝나는 시점) 'close' 가 실제 클라이언트 연결 상태와
// 무관하게 거의 즉시(t=0ms) 한 번 발화해 버린다. 그 뒤에 req.on('close', ...) 를 붙이면(옛 코드가
// 그랬다) 이미 지나간 이벤트라 다시는 안 불린다 — 그래서 클라이언트가 몇 분 뒤에 진짜로 끊어도
// 서버는 절대 알아채지 못했다(실측: plan-2026-09-18T03-18-{17,32}Z.json, 둘 다 360초 상한으로만
// 끝남). `res`(ServerResponse)는 우리가 계속 쓰는 동안은 스트림이 안 끝난 상태이므로, 응답을 다
// 안 썼는데(`writableEnded === false`) 'close' 가 뜨면 그게 진짜 연결 종료다. plan·execute 공용.
export function wireAbortOnDisconnect(res) {
  const controller = new AbortController()
  let clientDisconnected = false
  res.on('close', () => {
    if (res.writableEnded) return // 정상적으로 end() 를 부른 뒤의 close — 끊긴 게 아니다.
    clientDisconnected = true
    controller.abort()
  })
  return { controller, isClientDisconnected: () => clientDisconnected }
}

// record:true 면 이벤트 전체를 §11 형식으로 저장한다. extraFieldSightings 는 §7 A-1 진단
// (submit_plan 이 거부한 additionalProperties 위반의 경로·이름·값) — SSE `events` 와는 별도의
// 최상위 `diagnostics` 키로 넣는다. strippedFields 는 §5 예외(정의 안 된 필드만 있어 서버가
// 조용히 지우고 통과시킨 경우)의 기록으로, AI_HANDOFF.md §5·§11 이 정한 대로 별도의 최상위
// `stripped_fields` 키로 넣는다(diagnostics 와 다른 키 — 저건 "거부된" 필드, 이건 "지우고
// 통과시킨" 필드라 의미가 다르다). FE 는 replay 시 `.events` 만 읽으므로(AI_HANDOFF.md §3.1)
// 이 필드들이 있어도 FE 가 보는 이벤트 형태는 그대로다. 순수 서버측 진단 기록.
export function saveRecording({ phase, query, request, events, extraFieldSightings = [], strippedFields = [] }) {
  try {
    mkdirSync(RECORDINGS_DIR, { recursive: true })
    const ts = new Date().toISOString().replace(/[:.]/g, '-')
    const path = join(RECORDINGS_DIR, `${phase}-${ts}.json`)
    const payload = {
      v: 1,
      phase,
      query,
      model: 'claude-opus-5',
      recorded_at: new Date().toISOString(),
      request,
      events,
      ...(extraFieldSightings.length ? { diagnostics: { extra_field_sightings: extraFieldSightings } } : {}),
      ...(strippedFields.length ? { stripped_fields: strippedFields } : {}),
    }
    writeFileSync(path, JSON.stringify(payload, null, 1))
  } catch (err) {
    console.error('[jungcheck-ai] 녹화 저장 실패:', err)
  }
}

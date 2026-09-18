// docs/AI_HANDOFF.md §10.2 Vite 플러그인. Node 전용 — 브라우저 번들에 포함되지 않는다
// (apply:"serve" 라서 dev 서버에서만 붙는다).
//
// ⚠️ 키가 없어도 dev 서버는 떠야 한다(FE 가 mock 모드로 화면 작업 중일 수 있다). 그래서 여기
// configureServer 안에서는 ANTHROPIC_API_KEY 존재를 요구하지 않는다 — health 는 있는 그대로
// 보여주고, /api/ai/plan·/execute 는 요청이 실제로 들어왔을 때(routes/*.js 안에서) 키를 확인한다.

import { loadEnv } from 'vite'
import { handlePlan } from './routes/plan.js'
import { handleExecute } from './routes/execute.js'

export function jungcheckAi() {
  return {
    name: 'jungcheck-ai',
    apply: 'serve',
    configureServer(server) {
      const env = loadEnv(server.config.mode, process.cwd(), '')

      server.middlewares.use('/api/ai/health', (req, res) => {
        const hasKey = Boolean(env.ANTHROPIC_API_KEY)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        // 키 값 자체는 절대 응답에 넣지 않는다 — has_key 는 존재 여부만.
        res.end(JSON.stringify({ ok: hasKey, mode: 'live', model: 'claude-opus-5', has_key: hasKey }))
      })

      server.middlewares.use('/api/ai/plan', (req, res, next) => {
        if (req.method !== 'POST') {
          next()
          return
        }
        handlePlan(req, res, env).catch((err) => {
          console.error('[jungcheck-ai] /api/ai/plan 처리 중 오류:', err)
          if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ error: 'upstream', message: '서버 오류' }))
          } else if (!res.writableEnded) {
            res.end()
          }
        })
      })

      server.middlewares.use('/api/ai/execute', (req, res, next) => {
        if (req.method !== 'POST') {
          next()
          return
        }
        handleExecute(req, res, env).catch((err) => {
          console.error('[jungcheck-ai] /api/ai/execute 처리 중 오류:', err)
          if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ error: 'upstream', message: '서버 오류' }))
          } else if (!res.writableEnded) {
            res.end()
          }
        })
      })
    },
  }
}

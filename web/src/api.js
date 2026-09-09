// FastAPI 원장 래퍼 클라이언트.
// base URL 은 VITE_API_BASE_URL 로 주입한다 (코드에 URL 을 두지 않는다).
// 미설정이면 API_CONFIGURED=false 이고 ③④⑤ 는 비활성, ①② 는 정적 데이터로 동작한다.

const RAW_BASE = import.meta.env.VITE_API_BASE_URL ?? ''
export const API_BASE = String(RAW_BASE).replace(/\/+$/, '')
export const API_CONFIGURED = API_BASE.length > 0

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details ?? null
  }
}

async function call(path, { method = 'GET', body } = {}) {
  if (!API_CONFIGURED) {
    throw new ApiError(0, 'api_base_url_missing', 'VITE_API_BASE_URL 이 설정되지 않았습니다.')
  }
  let res
  try {
    res = await fetch(API_BASE + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError(0, 'network_error', `API 에 연결할 수 없습니다 (${API_BASE})`)
  }
  const text = await res.text()
  let payload = null
  try {
    payload = text ? JSON.parse(text) : null
  } catch {
    payload = null
  }
  if (!res.ok) {
    throw new ApiError(
      res.status,
      payload?.error_code ?? 'http_error',
      payload?.message ?? `HTTP ${res.status}`,
      payload?.details,
    )
  }
  return payload
}

export const api = {
  ready: () => call('/ready'),
  manifest: () => call('/api/manifest'),
  registerPolicy: () => call('/api/policies/register', { method: 'POST' }),
  policy: (id) => call(`/api/policies/${id}`),
  policyBudget: (id) => call(`/api/policies/${id}/budget`),
  spend: (body) => call('/api/spends', { method: 'POST', body }),
  spendHistory: (id) => call(`/api/policies/${id}/spends`),
  changeAttempt: (id, body) => call(`/api/policies/${id}/change-attempts`, { method: 'POST', body }),
  changeHistory: (id) => call(`/api/policies/${id}/change-attempts`),
}

// 32바이트 고엔트로피 난수 → 0x + 64 hex.
// LEDGER.md §5·§11: 개인정보나 추측 가능한 값을 해시해 넣지 않는다.
export function randomBytes32() {
  const b = new Uint8Array(32)
  crypto.getRandomValues(b)
  return '0x' + Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
}

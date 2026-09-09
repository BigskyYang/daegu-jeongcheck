# 대구로페이 상권 지도 · 정책 시연 (React + Vite)

`web/public/data/` 의 정적 JSON 5개와 `backend/` FastAPI 원장 래퍼를 소비하는 시연 프론트엔드다.
정적 데이터는 **읽기 전용**이며 이 앱은 배분·유형화를 다시 계산하지 않는다.

## 시연 5단계

| 단계 | 화면 | 의존 |
|---|---|---|
| ① 지도 | 833 analysis_target 격자, 유형 8색 + 미확정, 레이어 토글, 격자 상세 | 정적 데이터만 |
| ② 정책 비교 | 예산 입력, 정책 A/B/C 지표 비교, 사전계산 예산 시나리오 ×0.7/×1.0/×1.3 | 정적 데이터만 |
| ③ 등록 | `POST /api/policies/register` — policy_version_id·root·tx·block | 원장 API |
| ④ 결제 | `POST /api/spends` — 캐시백·누계·예산 게이지·집행 이력 | 원장 API |
| ⑤ 변경 시도 | `POST /api/policies/{id}/change-attempts` — 원본 대조, `policy_unchanged` | 원장 API |

**API 가 없어도 ①② 는 완전히 동작한다.** ③④⑤ 만 비활성화된다.

## 실행

```bash
npm install
cp .env.example .env.local   # VITE_API_BASE_URL 주입
npm run dev
```

`VITE_API_BASE_URL` 이 비어 있으면 ③④⑤ 는 비활성 상태로 표시된다. 코드에 URL 을 하드코딩하지 않는다.

원장 API 를 함께 띄우려면 `docs/LEDGER.md` §7·§9 를 따른다 (Hardhat 노드 → `deploy:localhost` → uvicorn).

## 구조

```
src/
  api.js        FastAPI 클라이언트 · payment_ref_hash 난수 생성
  state.js      useReducer 하나로 시연 전체 상태 관리
  layers.js     지도 레이어 레지스트리 (색칠 로직은 여기에만)
  policies.js   정책 3안 · 예산 시나리오 레지스트리 (값은 meta.json)
  palette.js    색상 팔레트
  data.js       정적 JSON 로딩 · grid_cd 조인 · metrics 지연 로딩
  components/   MapView · LayerControl · Legend · DetailPanel
                PolicyCompare · RegisterPanel · SpendPanel
                ChangeAttemptPanel · Limitations
```

## 표현 제약

- 원장은 **정책 변경 요청을 기록하고 등록된 정책은 변경하지 않는다.** 인증된
  `attemptPolicyChange` 제출만 기록하며 침입탐지 시스템이 아니다 (`docs/LEDGER.md` §12).
- 90억원은 **시나리오**이며 실제 대구시 예산·집행액이 아니다.
- `pay_amount_krw` 는 **대리지표**이며 실제 결제액이 아니다.
- 캐시백의 소비 이동 효과는 주장하지 않는다.
- `meta.json` 의 `limitations` 를 화면 하단 "한계와 전제" 에 항상 노출한다.

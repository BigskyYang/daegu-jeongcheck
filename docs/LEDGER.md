# 대구로페이 정책 원장과 정책 (c) Merkle manifest

## 1. 범위와 버전

이 디렉터리는 `data_processed/allocation.parquet`의 정책 (c)를 변경하지 않고,
정책 버전과 격자별 배정의 무결성을 로컬 EVM에서 검증하는 시연용 구현이다.
FastAPI REST 래퍼까지 포함한다. React, 실결제 연동, 메인넷 배포, 업그레이드
거버넌스는 범위 밖이다.

- Node.js: 검증 환경 `v24.20.0`
- Hardhat: `3.16.0`
- Solidity: `0.8.28` (`pragma solidity 0.8.28`)
- ethers: `6.17.0`
- OpenZeppelin Contracts: `5.6.1`
- OpenZeppelin Merkle Tree: `1.0.8`

Hardhat 공식 문서는 Hardhat 3가 Node.js `v22.13.0` 이상과, 유지보수 중인 이후
짝수 메이저를 지원한다고 명시한다. 따라서 Node 24는 공식 지원 범위다.
근거: <https://hardhat.org/docs/reference/nodejs-support>

## 2. 왜 833개 항목 대신 Merkle root인가

정책 (c)의 `analysis_target=True`인 833개 격자를 storage에 각각 쓰면 등록 가스와
상태 크기가 항목 수에 비례한다. 이 구현은 오프체인 manifest에 833개 항목과 proof를
보존하고, 컨트랙트에는 정책 ID, Merkle root, 총예산, 등록시각, manifest hash만 둔다.
집행 시 제출된 한 격자의 값만 proof로 검증한다. root가 고정되어 있으므로 등록 뒤
격자별 비율이나 예산을 몰래 바꾸면 기존 root와 일치하지 않는다.

이는 원본 배분의 정확성이나 결제의 진실성을 보증하지 않는다. 온체인에 등록된 root와
제출된 leaf의 일치, 집행 한도, 이벤트 이력만 검증한다.

## 3. 결정적 manifest

생성물은 `ledger/data/policy-c-manifest.json`이다. 생성기는 원본 parquet을 읽기만 하며
다음 사전조건이 다르면 실패한다.

- 전체 크기: 8,692행 × 40열
- `grid_cd` 고유
- 대상: 833행
- 대상의 `grid_cd`, `rate_c`, `budget_c_krw` 결측 0건
- rate 분포: 0 bps 126개, 300 bps 651개, 500 bps 56개

정렬은 NFC 정규화된 `grid_cd` 오름차순이다. 정책 버전 ID는 아래 재현 문자열의
UTF-8 바이트를 `keccak256`한 값이다.

```text
daegu-pay-allocation-policy-c-v1
|source-sha256=<allocation.parquet SHA-256>
|total-budget-won=9000000000
|rounding=decimal-str-round-half-up
|leaf-schema=standard-merkle-v1
```

줄바꿈 없이 위 조각을 연결한다. `grid_key`는
`keccak256(UTF8(NFC(grid_cd)))`이다. `rate_bps`는 0.00→0, 0.03→300,
0.05→500으로만 변환한다.

### 예산 원 단위 직렬화

각 `budget_c_krw`는 Python에서 `Decimal(str(value))`로 만들고
`ROUND_HALF_UP`으로 원 단위 정수화한다. 이는 배분 규칙 변경이 아니라 Solidity의
정수 금액 단위에 맞추는 직렬화 정책이다. 절삭은 하지 않는다.

| 항목 | 값 |
|---|---:|
| pandas 원본 실수 합계 | 8,999,580,753.072292원 |
| `Decimal(str(value))` 누적 합계 | 8,999,580,753.0722937152원 |
| 격자별 정수화 후 합계 | 8,999,580,753원 |
| 등록 정책 총예산 | 9,000,000,000원 |
| `unallocated_reserve_won` | 419,247원 |

### leaf와 tree 규칙

OpenZeppelin `StandardMerkleTree`의 표준 leaf 규칙을 그대로 쓴다.

```solidity
inner = keccak256(abi.encode(
    policy_version_id, // bytes32
    grid_key,          // bytes32
    rate_bps,          // uint16
    grid_budget_won    // uint256
));
leaf = keccak256(bytes.concat(inner));
```

형제 노드 쌍은 OpenZeppelin 방식으로 정렬한 뒤 해시한다. 생성기의 이중 해시와
컨트랙트의 `MerkleProof.verifyCalldata`가 동일하다. manifest hash는
`manifest_hash` 필드 자체를 제외한 payload를 키 정렬·공백 없는 결정적 JSON으로
직렬화한 뒤 UTF-8 `keccak256`한 값이다. 실행시각 같은 비결정적 필드는 넣지 않는다.

현재 생성값:

- `policy_version_id`: `0x840a7630c295a1181b2ef1407b58a80467506a5fb81dc20877a8c5f759572c5f`
- `merkle_root`: `0x2af109e94e68965aaf16edadf87f70601686263ea7ce24117778baf31c9a809e`
- `manifest_hash`: `0x605e452ff02a5c57a3ce4b1b08a1d4cde7c286d5c1e2db7fca13e0ee84b763b3`

## 4. 컨트랙트 명세

컨트랙트는 `DaeguPayPolicyLedger`다. 배포자가 `owner`이며 최초 operator다.
`setOperator(address,bool)`만 operator 권한을 관리한다. 정책 내용을 바꾸는 setter나
테스트 전용 우회 함수는 없다.

### 함수

- `registerPolicy(policyVersionId, merkleRoot, totalBudgetWon, metadataHash)`:
  owner 전용. 0 값과 중복 ID를 거부하고 `block.timestamp`로 등록한다.
- `spend(policyVersionId, gridKey, rateBps, gridBudgetWon, paymentAmountWon,
  paymentRefHash, proof)`: operator 전용. 등록 여부, 0/300/500 bps, proof,
  0원 초과 결제, 결제 참조 중복, 격자별·정책 전체 한도를 검증한다. 캐시백은
  `floor(paymentAmountWon × rateBps / 10,000)`이며 OpenZeppelin `Math.mulDiv`를 쓴다.
- `attemptPolicyChange(policyVersionId, attemptedMerkleRoot,
  attemptedTotalBudgetWon, reasonHash)`: operator가 이 함수로 제출한 인증된 정책 변경
  요청을 이벤트로 남기고 성공 종료하지만 정책 storage는 전혀 변경하지 않는다.
- `getPolicy(policyVersionId)`: root, 총예산, 등록시각, metadata hash, 존재 여부.
- `getPolicyBudget(policyVersionId)`: 정책 집행 누계와 잔여예산.
- `getGridSpent(policyVersionId, gridKey)`: 등록 정책의 격자 집행 누계. 미등록 정책은
  `PolicyNotRegistered`, 등록됐지만 미집행인 격자는 0으로 구분한다.
- `isPaymentRefUsed(paymentRefHash)`: 결제 참조 사용 여부.

### 이벤트

- `OperatorUpdated(operator, allowed)`
- `PolicyRegistered(policyVersionId, merkleRoot, totalBudgetWon, metadataHash,
  registeredAt, registrar)`
- `CashbackSpent(policyVersionId, gridKey, paymentRefHash, paymentAmountWon,
  rateBps, cashbackWon, gridSpentWon, policySpentWon, operator)`
- `PolicyChangeAttempted(policyVersionId, currentMerkleRoot, attemptedMerkleRoot,
  currentTotalBudgetWon, attemptedTotalBudgetWon, currentMetadataHash, reasonHash,
  attemptedBy, attemptedAt)`

`CashbackSpent`와 `PolicyChangeAttempted` 로그로 집행·변경시도 이력을 재구성한다.

## 5. 개인정보와 공개성

manifest에는 격자 코드·격자 키·비율·격자 예산·proof만 있다. 테스트와 데모의
`payment_ref_hash`는 개인정보가 아닌 임의의 고엔트로피 참조값으로 만든다. 카드번호,
사용자 ID, 전화번호, 사업자등록번호 등 짧거나 추측 가능한 값을 단순 해시해 넣어서는
안 된다. storage와 event에도 원문 개인정보를 기록하지 않는다.

`payment_amount_won`은 함수 calldata와 이벤트에 공개된다. 실제 운영에서는 결제자나
가맹점을 식별할 수 있는 다른 데이터와 결합하지 않은 정책 집행 단위만 원장에
전달해야 한다. 이 시연은 그러한 비식별화 절차나 키 관리 체계를 구현하지 않는다.

## 6. 설치와 검증

저장소 루트가 아니라 `ledger/`에서 실행한다. 전역 패키지는 필요 없다.

```powershell
cd ledger
npm install --ignore-scripts --no-audit --no-fund
npm run manifest
npm run compile
npm test
npm run verify:source
```

Python이 PATH에 없으면 아래처럼 pyarrow가 설치된 런타임을 명시할 수 있다.

```powershell
$env:LEDGER_PYTHON = 'C:\path\to\python.exe'
npm run manifest
```

`npm test`는 커밋된 manifest 자체의 833개 leaf·proof·root·hash를 검증하므로 원본
parquet이 없는 clone에서도 실행된다. `npm run verify:source`는 원본 parquet이 있는
환경에서만 커밋 manifest와 완전 일치를 검사한다. 동일한 입력으로 다시 만들면 정책 ID,
833개 `grid_key`와 leaf, Merkle root, manifest hash가 모두 같아야 한다.
자동 테스트는 실제 manifest proof 집행, 네 가지
잘못된 leaf/proof, 두 예산 한도, 중복 결제 참조, 권한, 변경시도 이벤트와 불변성,
재현성, 분포, 개인정보 비기록을 검사한다.

## 7. localhost 5단계 시연

터미널 1에서 노드를 띄우고, 터미널 2에서 배포와 시연을 실행한다.

```powershell
# terminal 1
npm run node

# terminal 2
npm run deploy:localhost
npm run demo:localhost
```

`deploy:localhost`는 주소 전달용 `ledger/data/local-deployment.json`을 만들며 이 파일은
git에서 무시된다. 노드는 시연 뒤 `Ctrl+C`로 종료한다. 기대 결과는 다음과 같다.

1. 정책 (c)의 root와 90억원 등록 성공
2. 등록 원본과 잔여예산 90억원 조회
3. manifest의 실제 300 bps 격자와 proof로 100,000원 결제, 3,000원 집행
4. 정책·격자 누계가 각각 3,000원으로 증가
5. 다른 root·총예산의 변경시도 이벤트가 성공 영수증에 남고, 등록 정책은 동일하며
   기존 proof로 추가 집행 성공

검증 실행에서는 다섯 단계가 모두 통과해 `DEMO_RESULT=PASS`가 출력되었다.

## 8. Solidity 방식의 한계

- Merkle proof는 manifest 포함 여부만 보장한다. 원천 데이터, 배분 산식, 결제 발생,
  가맹점 위치가 사실인지 스스로 확인하지 않는다.
- owner/operator 키 탈취, 잘못된 operator 지정, 프론트러닝, 체인 재구성, RPC 장애,
  가스비와 운영 키 관리는 이 로컬 시연의 해결 범위가 아니다.
- 정책은 등록 뒤 변경할 수 없다. 정당한 변경도 새 `policy_version_id`와 새 root로
  별도 등록해야 한다.
- `payment_ref_hash`는 전 정책에서 한 번만 쓸 수 있지만, 참조 생성 주체의 중복·누락
  방지와 원결제 취소·환불 처리는 구현하지 않았다.
- 컨트랙트에는 0 bps leaf가 유지되지만 FastAPI는 이 격자의 `spend`를 체인에 제출하지
  않고 `not_eligible`로 거부한다.
- 이 코드는 로컬 시연용이며 메인넷 배포, 외부 보안감사, 성능·가스 최적화,
  개인정보 영향평가를 마친 운영 코드가 아니다.

## 9. FastAPI 실행과 설정

Python 3.12 가상환경을 사용한다. 추적되는 파일에는 개인별 Python 경로나 개인키를
기록하지 않는다.

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

| 환경변수 | 의미 | 로컬 기본/필수 여부 |
|---|---|---|
| `LEDGER_RPC_URL` | JSON-RPC URL | 기본 `http://127.0.0.1:8545` |
| `LEDGER_CONTRACT_ADDRESS` | 배포된 컨트랙트 주소 | 필수 |
| `LEDGER_OPERATOR_ADDRESS` | unlocked operator 주소 | 쓰기 요청에 필수 |
| `LEDGER_MANIFEST_PATH` | policy-c manifest | 기본 `ledger/data/policy-c-manifest.json` |
| `LEDGER_ABI_PATH` | Hardhat artifact 또는 ABI | 기본 컴파일 artifact 경로 |
| `LEDGER_DEPLOYMENT_BLOCK` | 이벤트 조회 시작 블록 | 기본 0 |
| `CORS_ORIGINS` | 쉼표로 구분한 허용 origin | 기본 `http://localhost:5173` |

`.env.example`은 키 이름과 비밀이 아닌 로컬 예시만 담는다. 앱 import는 RPC가 꺼져
있어도 성공하고 `/health`는 200을 반환한다. 시작 시 readiness 검사를 수행하되 앱을
중단하지 않으며, `/ready`가 RPC, chain ID, bytecode, manifest, ABI, unlocked operator,
operator 권한을 다시 검사한다. 체인 재시작이나 미배포 주소는 구조화된 503이다.

## 10. REST API

| 메서드·경로 | 역할 |
|---|---|
| `GET /health` | 프로세스 생존 확인 |
| `GET /ready` | 체인·컨트랙트·로컬 자산 readiness |
| `GET /api/manifest` | proof 목록을 제외한 정책 요약 |
| `GET /api/grids/{grid_cd}` | NFC 정규화한 manifest 격자 조회 |
| `POST /api/policies/register` | 서버의 policy-c manifest만 등록 |
| `GET /api/policies/{policy_id}` | 등록 정책 원본 조회 |
| `GET /api/policies/{policy_id}/budget` | 정책 누계·잔여예산 조회 |
| `GET /api/policies/{policy_id}/grids/{grid_cd}/spent` | 등록 정책의 격자 누계 조회 |
| `POST /api/spends` | 서버가 rate·예산·proof를 manifest에서 찾아 집행 |
| `POST /api/policies/{policy_id}/change-attempts` | 인증된 정책 변경 요청 기록 |
| `GET /api/policies/{policy_id}/spends` | `CashbackSpent` 이력 |
| `GET /api/policies/{policy_id}/change-attempts` | `PolicyChangeAttempted` 이력 |

이벤트 조회는 `from_block`, `to_block`을 선택적으로 받고 기본 시작점은 배포 블록,
끝점은 최신 블록이다. 결과는 오래된 이벤트부터 오름차순이며 블록번호, 트랜잭션 hash,
로그 인덱스를 포함한다. 빈 이력은 200과 빈 `items`, 조회 실패는 503으로 구분한다.
`setOperator`는 REST에 노출하지 않는다.

집행 요청 예시:

```json
{
  "policy_version_id": "0x<64 hex>",
  "grid_cd": "라마81a65a",
  "payment_amount_won": 100000,
  "payment_ref_hash": "0x<64 hex high-entropy reference>"
}
```

서버는 클라이언트에서 rate, 격자 예산, proof를 받지 않는다. 결제액은 bool·실수·0·음수를
거부한다. 0 bps 격자는 트랜잭션 없이 409를 반환한다. 정상 응답은 receipt 확정 뒤
`tx_hash`, `block_number`, `cashback_won`, 정책·격자 누계를 포함한다.

정책 변경 요청 예시:

```json
{
  "attempted_merkle_root": "0x<64 hex>",
  "attempted_total_budget_won": 9000000001,
  "reason_hash": "0x<64 hex high-entropy reference>"
}
```

응답은 receipt에서 `PolicyChangeAttempted`를 확인하고 변경 전후 정책 snapshot이 같을 때만
`policy_unchanged=true`를 반환한다.

## 11. 오류와 개인정보

오류 응답은 `error_code`, `message`, `details` 구조다. 주요 코드는 다음과 같다.

- 404: `manifest_grid_not_found`, `policy_not_found`, `policy_not_in_manifest`
- 409: `policy_already_registered`, `payment_reference_conflict`,
  `grid_budget_exceeded`, `policy_budget_exceeded`, `not_eligible`
- 422: `input_validation_error`, `invalid_policy_id`, `invalid_payment_amount`,
  `invalid_payment_reference`, `invalid_block_range`
- 503: `ledger_not_ready`, `rpc_unavailable`, `contract_not_deployed`,
  `ledger_resources_unavailable`, `event_query_failed`
- 500: `transaction_failed`, `expected_event_missing`, `policy_mutation_detected`,
  `internal_error`

RPC 원문 오류나 stack trace는 응답에 내보내지 않는다. Solidity custom error는 selector와
이름을 안정적인 API 코드로 변환한다. 요청 body 전체를 로그에 기록하지 않는다.

요청 스키마에는 이름, 카드번호, 전화번호, 주민번호, 사업자등록번호, 가맹점 소유자,
원문 결제 식별자가 없다. API는 이미 생성된 `payment_ref_hash`만 받고 개인정보 문자열을
대신 해시하는 기능을 제공하지 않는다.

## 12. 변경 요청 기록 범위와 운영 한계

`PolicyChangeAttempted`에 기록되는 것은 인증된 operator가 `attemptPolicyChange` 함수로
제출해 성공한 정책 변경 요청이다. 존재하지 않는 setter 호출, 노드 밖 공격, 전송 전에
차단된 요청, revert된 트랜잭션까지 자동 수집하는 침입탐지 시스템이 아니다. 시연 표현은
“정책 변경 요청을 원장에 기록하고 등록 정책은 변경하지 않는다”로 한정한다.

MVP는 Hardhat가 제공하는 unlocked 로컬 계정을 쓴다. 개인키를 저장하거나 운영 서명
방식을 구현하지 않았다. 쓰기 트랜잭션은 프로세스 내부 `threading.Lock`으로 직렬화해
단일 프로세스 nonce 충돌을 막지만, 다중 worker·다중 서버의 동시성을 해결하지 않는다.
운영 전에는 외부 signer, 분산 lock 또는 nonce coordinator, 인증·인가, 보안감사가 필요하다.

## 13. 전체 검증 및 프론트엔드 연동

```powershell
# ledger
cd ledger
npm run compile
npm test
npm run verify:source
npm run node

# 별도 터미널: 배포
npm run deploy:localhost

# backend: local-deployment.json의 공개 주소를 환경변수에 설정
cd ..\backend
$deployment = Get-Content ..\ledger\data\local-deployment.json | ConvertFrom-Json
$env:LEDGER_CONTRACT_ADDRESS = $deployment.address
$env:LEDGER_OPERATOR_ADDRESS = $deployment.deployer
$env:LEDGER_DEPLOYMENT_BLOCK = '1'
.\.venv\Scripts\python.exe -m pytest -m 'not integration'
$env:RUN_LEDGER_INTEGRATION = '1'
.\.venv\Scripts\python.exe -m pytest -m integration
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# 별도 터미널: HTTP 요청만 사용하는 데모
.\.venv\Scripts\python.exe scripts\demo_api.py
```

프론트엔드는 기본 base URL `http://127.0.0.1:8000`을 설정하고 `/ready`,
`/api/manifest`, 정책·예산·격자 조회, 두 이벤트 이력의 주요 필드를 사용한다. proof와
operator 서명 책임은 백엔드에 남긴다. 이 API와 컨트랙트는 로컬 시연용이며 메인넷 배포,
운영 인증, 다중 프로세스 nonce 관리, 외부 보안감사를 마친 시스템이 아니다.

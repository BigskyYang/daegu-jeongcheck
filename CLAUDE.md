# CLAUDE.md

프론트엔드 작업을 시작하기 전에 `AGENTS.md`와 `docs/DEMO_UX_SPEC.md`를 먼저 읽는다. 세부 UX 지침은 중복 작성하지 않고 두 문서를 기준으로 한다.

**작업 보고는 한국어로 한다.** 코드·커밋 메시지·문서 내 기술 용어(영문 필드명·함수명 등)는 그대로 두되, 사용자에게 하는 설명·요약·질문은 한국어로 쓴다.

대구로페이 상권 우선순위 배분 시스템 — **데이터 분석 파트**

## 프로젝트 목표

SGIS 격자 통계를 기반 단위로 하는 **마스터 테이블**을 구축하고, 거기서
1. **상권 유형화 (4축 · 8유형)**
2. **대구로페이 추가 캐시백 배분 (0 / 3 / 5 %p)**
를 산출하여, React 프론트엔드(정Check)로 넘길 **JSON**을 생성한다. 연속 점수·가중합은 만들지 않는다.

## 기반 단위

- **격자 기준 단위 = SGIS 500m 격자.** 마스터 테이블의 1행 = 1개 500m 격자 셀.
- 격자 프레임: `data/격자경계(25)_{라마,라바,마마,마바}/grid_{블록}_500M.shp`
  (EPSG:5179, Polygon, 4블록 합 139,566 셀). 대구광역시 = 100km 격자 `라마·라바·마마·마바`.
- 격자 조인 키: 500m 경계 `GRID_CD` (8자, 예 `마바00a00a`) ↔ `격자통계500M/*.csv` 2번째 필드.
  조인율 100% 검증됨 (2018·2024). 상세는 `docs/DATA_INVENTORY.md` §A.
- 1km 격자는 별도 코드 체계(6자, 예 `라마0000`)이며 2024 단일 연도. 시계열은 500m {인구·사업체·종사자}만.
- **대구 격자 프레임 확정**: `web/public/data/grids.geojson` (EPSG:4326, 8,692셀 = `in_daegu`(중심점 대구 내) 5,974 + 2km 버퍼 2,718). properties = `grid_cd`, `in_daegu`. 상세 `docs/GEOMETRY_REPORT.md`.
- **공식 좌표계 = EPSG:5179** (UTM-K / ITRF2000·GRS80, CM 127.5°E, LO 38°N, FE 1e6 / FN 2e6). 근거 `data/SOP_prj_utmk/SOP.prj`, 상세 `docs/SGIS_CODEBOOK.md` §5.

## 절대 원칙

1. **결측값은 0으로 대체하지 않는다. NaN으로 유지한다.**
   - "통계값 없음"과 "값이 0"은 다르다. 격자통계는 long 포맷이라, 특정 격자에
     특정 통계항목 행이 아예 없을 수 있다. wide로 피벗할 때 생기는 빈칸은 NaN이다.
   - 0 대체가 필요한 지점이 있으면 그 자리에서 명시적으로, 이유를 남기고 한다.
2. **원본 데이터(`data/`)는 읽기 전용.** 수정·이동·이름변경 금지. `data/`는 `.gitignore` 등재(원본 미커밋).
3. **모르는 것은 "확인 필요"로 표기.** 그럴듯한 추정으로 채우지 않는다. `docs/DATA_INVENTORY.md`가 기준 문서다.
4. 예상과 다른 것을 발견하면 진행을 멈추고 보고한다.

## 반드시 알아야 할 데이터 특성 (전체: `docs/DATA_INVENTORY.md`, `docs/SGIS_CODEBOOK.md`)

- **`격자통계500M/*.csv` 는 헤더 행이 없다.** 필드 순서 `[BASE_YEAR, GRID_CD, item_identifier, item_value]` (SGIS `statistics_guide` 확정, C-2). 읽을 때 `header=None`.
- 500m CSV `item_identifier` 는 총괄 5종만: `to_in_001`(총인구)·`to_in_007`(남)·`to_in_008`(여)·`to_fa_010`(총사업체수)·`to_em_020`(총종사자수). 연령·산업분류 세부는 1km에만.
- **⚠️ 격자 통계값의 0은 "실제 0"과 "마스킹된 소규모값"이 섞여 있어 구분 불가** (C-15). SGIS는 작은 값(인구<5, 사업체·종사자<3)을 0 또는 5(3)로 확률 대체하고 ±7(±4) 노이즈를 섞는다(iLBA). 실측상 인구값에 1~4가 아예 없음. → 절대 카운트 신뢰 금지, 구간화·스무딩·POI 보정으로 흡수. `docs/SGIS_CODEBOOK.md` §2.
- 한글 CSV 인코딩: 격자통계·SGIS·대규모점포·도시철도역 = **cp949**. 버스정류소 = **utf-8-sig**.
- **좌표계 (전부 선언대로 검증됨, `docs/CRS_REVALIDATION.md`)**: 격자·행정경계 **5179** / 대구 건물·공시지가 **5186** / 대형마트 geometry **5187**(속성 x,y는 4326) / 버스정류소 **4326** / 대규모점포 **5174**. 마스터는 5179로 재투영.
- **`9023년_*` 8개 = `2023` 파일명 오타로 확정.** 마스터에는 `2023년_*` 사용, `9023년_*` **제외** (C-1).
- **500m 격자에 가구·주택 통계 없음** (인구·사업체·종사자만). 가구·주택은 1km에만.
- **상권 경계 폴리곤 없음.** 상권은 500m 격자 통계 + POI로 파생 (C-13).
- 대구 건물/공시지가 SHP 컬럼은 `A0~A28` 익명 — 코드정의서 부재 (C-4).
- 도시철도역 CSV·대규모점포 CSV 일부 행은 좌표 없음 → 지오코딩 필요 (C-16, C-7).
- 대구 클리핑: `bnd_sido_00_2025_2Q.shp` 의 `SIDO_CD='22'` (SIDO_NM='대구광역시' 확인). 중심점 in-polygon 기준.

## 코드북

- **`docs/SGIS_CODEBOOK.md`** ← 정리 완료. 통계항목 정의, 마스킹 규칙, CRS, 격자코드 체계.
- 원본: `data/ref_code/ref_code/` (PDF 2·XLS 3·HWP 2) + `data/SOP_prj_utmk/SOP.prj`.
  PDF 2개 + `1. 행정구역 코드(adm_code).xls` 는 도구 부재로 미읽음 → `pip install xlrd pypdf` + poppler 필요.
  나머지는 `data/…/3. 코드집/` 의 `.xlsx`/`.hwpx` 트윈으로 내용 확보함.

## 환경

- Python 3.14 / pandas 3.0.5 / geopandas 1.1.4 / shapely 2.1.2 / pyogrio 0.13.0 / pyarrow 25.0.1 / openpyxl 3.1.5
- 미설치: `xlrd`(.xls), `pypdf`/poppler(PDF), hwp5(.hwp). 필요 시 설치 제안 후 진행.
- 웹: Node + `web/` (`npm install` → `npm run dev`). AI 서버는 `web/ai/` (Vite dev 플러그인).
- 콘솔이 cp949라 한글 stdout이 깨짐 → 스크립트 결과는 UTF-8 파일로 출력하고 읽는다 (`PYTHONIOENCODING=utf-8` 도 가능).

## 진행 상황

- [x] 데이터 인벤토리 (`docs/DATA_INVENTORY.md`)
- [x] SGIS 코드북 정리 (`docs/SGIS_CODEBOOK.md`) — 마스킹 규칙·CRS 확정
- [x] `9023년_*` = `2023` 오타 확정, 제외 방침 (C-1)
- [x] 대구 클리핑 격자 프레임 (`web/public/data/grids.geojson`, `docs/GEOMETRY_REPORT.md`)
- [x] POI/공간데이터 CRS 검증 — 전부 선언대로 정상
- [x] 통계 CSV long→wide 병합 → `data_processed/master.parquet` (`docs/MASTER_TABLE.md`)
- [x] 점 데이터 조인 (상가정보 118,357 · 일반음식점 인허가 97,096) — C-15 해소
- [x] CRS 재검증 (1차 검증 프레임 무효 확인·정정, `docs/CRS_REVALIDATION.md`)
- [x] **`analysis_target` 기준 확정 = `in_daegu & store_cnt >= 10` (833격자)**
- [x] **상권 유형화 8유형** (Axis 1·3·4 2분할) + Axis 2 유형 내 정렬 →
      `data_processed/typology.parquet`, `docs/TYPOLOGY.md`
- [x] **예산 → 격자별 캐시백 배분** (`data_processed/allocation.parquet`, `docs/ALLOCATION.md`)
- [x] React용 JSON 생성 (`scripts/export_web_data.py` → `web/public/data/`, `docs/WEB_DATA.md`)
- [x] 정Check 시연 화면 + AI 서버 (`web/`, `docs/DEMO_UX_SPEC.md`, `docs/AI_HANDOFF.md`)
- [ ] 도시철도역 94 + 대규모점포 61 주소 지오코딩 — 미실시. 현재 산출물은 이 좌표를 쓰지 않는다
- 연속 우선순위 스코어·가중합은 만들지 않는다 (배분은 유형 + Axis 2 순위로 직접 한다)

### 유형화 확정 사항 (`docs/TYPOLOGY.md`)

- Axis 1 (수요 구조) = `emp_2024 / pop_2024` · Axis 3 (경쟁 압력) = `store_cnt / (pop_2024 + emp_2024)`
  · Axis 4 (고정비) = 격자 공시지가 **중앙값** (2026-01-01 기준) · Axis 2 (정렬) =
  `(permit_open_3y − permit_closed_3y) / store_cnt_food`
- **Axis 3 의 분모는 `pop` 이 아니라 `pop+emp` 다.** 최초 `store/pop` 정의는 Axis 1 과
  분모를 공유해 ρ=0.8686 이 나왔다 (변경 후 0.4794). 경위는 `TYPOLOGY.md` §2 — 되돌리지 말 것.
- 임계값은 세 축 모두 **중앙값 분할** (`build_typology.py` 상단 `THRESHOLDS`). 자연 단절점·정책
  기준은 전부 30격자 미만 유형을 만든다 (`TYPOLOGY.md` §6).
- Axis 2 미관측 82격자는 **NaN 유지**. 0 으로 채우면 "순증 0" 과 구분되지 않는다.

### 배분 확정 사항 (`docs/ALLOCATION.md`)

- **격자별 추가 캐시백은 0 / 3 / 5 %p 세 값뿐이다.** **연속 율·8단계 율 금지.**
- **프레이밍**: 대구 전체가 **비수도권 기준 13%** 대상이고, 그 안에서 취약 격자에
  **인구감소지역 수준 15%** 를 적용한다. 국가가 시·군 단위로 하는 차등을 500m 격자로 재현하는 것이며
  새 율을 만드는 것이 아니다. 군위군 인구감소지역 지정 여부는 `data/` 로 **확인 불가 → 확인 필요**.
- 예산 = 발행 3,000억 × 3%p = **90억**.
- 결제액은 **대리지표**다. 채택 = **가맹 가능 점포 수** (`store_cnt − 대규모점포 입점 − SSM`).
  실 결제 데이터 없음. 절대 금액을 주장하지 말 것.
  ⚠️ **대규모점포를 일괄 제외하면 안 된다** — 원장에 서문시장·지하상가 등 전통시장이 대거 포함되며
  이들은 가맹 대상이다. {백화점·대형마트·복합쇼핑몰·쇼핑센터}만 뺐다.
- (c) 우선 대상 = `tier = [Axis3 高] + [Axis4 高]`. **Axis 1 은 쓰지 않는다** — 수요 구조는
  압박의 크기가 아니라 상권의 성격이다. tier2 = 유형 4·8.
- **배정 순서: 5%p 를 먼저 고정하고 남은 예산으로 3%p 범위를 조정한다.** 되돌리지 말 것 —
  반대 순서(예산으로 5%p 확장)는 예산 −30% 에서 5%p 구간을 통째로 없앤다 (`ALLOCATION.md` §2.3).
- `q_fixed = 0.25` 는 **예산과 무관하게 고정**. 예산 ±30%·대리지표 교체에도 5%p 집합 불변(자카드 1.0).
- Axis 2 미관측 격자는 **3%p 는 받되 5%p 대상에서 제외**. 근거가 없으면 배정하지 않는다.
- **유형 8(도심 핵심 상권형)이 배정 예산의 42.24%를 가져간다.** 가맹 불가 점포를 걷어내도
  0.70%p 밖에 안 내려간다 — 실제로 그 격자에 소상공인 점포가 가장 많다. 유형을 임의로 골라
  조정하지 말고 그대로 기록할 것 (`ALLOCATION.md` §1.6 · §2.6).
- 캐시백의 **소비 이동 효과를 주장하지 않는다.** 배분만 계산한다.

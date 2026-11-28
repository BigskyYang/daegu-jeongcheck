# React 정적 데이터 내보내기

`scripts/export_web_data.py`는 기존 분석 결과를 React 지도용 JSON으로 직렬화한다. 분석 규칙·유형·배정액을 다시 계산하지 않으며, `data/`, `data_processed/`, `grids.geojson`은 읽기 전용 입력이다.

## 파일과 조인

모든 레코드는 `grid_cd` 오름차순이며, `web/public/data/grids.geojson`의 8,692개 피처와 정확히 한 번씩 조인한다. GeoJSON에는 geometry만 두고 JSON 파일에는 geometry를 중복하지 않는다.

| 파일 | 레코드 | 용도 |
|---|---:|---|
| `typology.json` | 8,692 | `in_daegu`, `analysis_target`, 4축 값·등급, 유형, 행정동 |
| `metrics.json` | 8,692 | EPSG:5179 중심점, 2018~2024 인구·사업체·종사자, 점포·인허가 지표 |
| `allocation.json` | 8,692 | 정책 A/B/C의 추가 캐시백율, 배정액, 근거 플래그·민감도 열 |
| `meta.json` | 해당 없음 | 파일 경로, 정의, 보고서 확정 통계, 한계 |
| `raw_inventory.json` | 해당 없음 | 화면의 "보유 자료" 트리 — `data/` 파일명·크기 목록 (`scripts/export_raw_inventory.py`) |

`grids.geojson`(8,692 피처, EPSG:4326)은 확정된 격자 프레임으로 커밋돼 있으며 이 스크립트가 만들지 않는다(`docs/GEOMETRY_REPORT.md`).

각 파일의 최상위 `schema_version`은 현재 `1.0.0`이고 키는 `grid_cd`다. JSON은 UTF-8, RFC 8259, `allow_nan=False`로 쓴다. 결측은 `null`이며 0이나 빈 문자열로 바꾸지 않는다. 불리언은 JSON `true`/`false`, 정수형 원본 값은 정수로 보존한다.

## 주요 필드와 단위

`typology.json`은 `axis1_value`, `axis2_value`, `axis3_value`, `axis4_value`, 각 class, `type_id`, `type_label`, `axis2_rank_in_type`, `axis2_undefined_reason`을 제공한다. 유형이 부여되지 않은 5개 analysis target은 `type_id`와 `type_label`이 `null`이다. Axis 2 미관측은 0이 아니라 `null`과 사유 문자열로 표시한다.

`metrics.json`의 `center_x_5179`, `center_y_5179`은 EPSG:5179 좌표다. 인구·종사자는 명, 사업체·점포·인허가 건수는 개, `permit_age_*`는 년이다. `pop_*`, `biz_*`, `emp_*`는 2018~2024 연도별 값이다.

`allocation.json`의 `rate_a`, `rate_b`, `rate_c`는 기본 충전 10% 할인을 포함한 총율이 아니라 추가 캐시백 비율의 decimal fraction이다(예: `0.03` = +3%p). `budget_*_krw`는 원(₩), `pay_weight`·`pay_share_daegu`는 비율이며 `pay_amount_krw`는 실제 결제액이 아닌 정책 시나리오 대리지표다. 대구 밖 격자의 정책 필드는 원본과 동일하게 `null`이다.

## 지도 렌더링 규칙

먼저 `grids.geojson`을 그리고 `grid_cd`로 세 JSON의 단일 레코드를 조인한다. `null`은 “미관측/비적용”이므로 0과 다른 스타일과 설명을 사용한다. 정책 A/B/C는 비교 시나리오이며, `meta.json`의 정책 설명·한계·민감도 및 유형 정의를 함께 표시한다.

## 한계

상가·가맹 제외와 결제 규모는 대리지표를 포함하며, 90억원은 실제 대구시 예산·집행액이 아닌 시나리오다. 발행액=결제액 가정과 캐시백의 사후 효과 미포함도 그대로 남아 있다. Axis 2 미관측은 `analysis_target` 전체 833개 중 84개다. 이 가운데 `type_id`가 있는 유형 확정 target 828개에서는 82개이고, 유형 미확정 target 5개에서는 2개다.

## 실행과 검증

프로젝트 루트에서 다음을 실행한다.

```powershell
python scripts/export_web_data.py
python -m unittest tests/test_web_export.py
```

검증은 JSON 파싱·비유한수 금지, 8,692개 `grid_cd` 집합·중복·정렬, 대구 5,974개·target 833개·유형 828개, 정책 C 0/3/5%p 분포, 두 번 내보낸 SHA-256 동일성, `grids.geojson` SHA-256 불변을 확인한다. 내보내기 스크립트는 임의의 점수·율·유형을 계산하거나 추가하지 않는다.

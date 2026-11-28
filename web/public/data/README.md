# web/public/data

웹 화면과 AI 서버가 읽는 정적 데이터 폴더입니다.

## 저장소에 포함된 파일

| 파일 | 내용 |
|---|---|
| `meta.json` | 축 정의·임계값·8유형 라벨·유형별 격자 수 같은 **집계 수준** 메타데이터 |
| `raw_inventory.json` | 원본 보유 자료의 폴더·파일 목록 (값은 들어 있지 않음) |

## 저장소에서 뺀 파일

아래 파일에는 **500m 격자 하나하나의 값**이 들어 있습니다. 원천 자료인 SGIS 격자통계의 재배포 조건을
확인하지 못해서, 보수적으로 공개 저장소에 올리지 않았습니다(`.gitignore` 등록, 커밋 이력에서도 제거).

| 파일 | 내용 |
|---|---|
| `grids.geojson` | 대구 + 2km 버퍼 8,692개 격자 경계 |
| `typology.json` | 격자별 4개 축 값과 8유형 |
| `metrics.json` | 격자별 인구·사업체·종사자 시계열, 점포·인허가 집계 |
| `allocation.json` | 격자별 추가 캐시백(0/3/5%p)과 정책안 비교 |
| `../../src/ai/fixtures/execute.representative*.json` | 위 데이터로 만든 대표 시나리오 mock 픽스처 |

이 파일이 없으면 지도 화면과 대표 시나리오 시연이 동작하지 않습니다.
화면은 저장소 README의 스크린샷과 시연 영상으로 확인할 수 있습니다.

## 다시 만들기

원본 자료(SGIS 격자통계·경계, 소상공인 상가정보, 일반음식점 인허가, 개별공시지가)를 직접 받아 `data/`에 두고
루트 README의 「데이터 파이프라인」 순서대로 실행합니다. 파일 목록과 인코딩·좌표계는 `docs/DATA_INVENTORY.md`에 있습니다.

```bash
python scripts/build_master.py
python scripts/build_typology.py
python scripts/build_allocation.py
python scripts/export_web_data.py          # 이 폴더의 JSON 생성
cd web && node scripts/build-ai-fixtures.mjs   # mock 픽스처 생성
```

# over.gg — 템빨: 오버기어드 비공식 팬 정보 사이트

프로토타입 (정적 HTML/CSS/JS, 빌드 과정 없음). 게임 공식 이미지·아이콘을 사용하지 않고
모든 아이콘을 자체 제작 SVG로 그렸습니다.

```
site/overgeared-gg/
├─ index.html                  셸 + 아이콘 스프라이트 + 모달
├─ css/core.css                디자인 토큰·레이아웃·헤더·푸터·광고 슬롯
├─ css/views.css               페이지별 컴포넌트
├─ js/util.js                  DOM/포맷/스토리지 헬퍼
├─ js/data.js                  데이터 로더(+ 오프라인 폴백)
├─ js/ads.js                   AdSense 슬롯/플레이스홀더
├─ js/sim.js                   오버기어드(강화 경험치)·오버클럭 시뮬레이션 모델
├─ js/equip-sim.js             장비 일반·축복 강화 시뮬레이션 모델(확률표·기대값·통계)
├─ js/views/*.js               홈 / 무기 / 시뮬레이터 / 장비 강화 / 게시판 / 패치
├─ data/game-data.json         ★ 단일 데이터 소스
├─ data/game-data.fallback.js  JSON에서 자동 생성(오프라인용)
├─ tools/embed_data.py         폴백 재생성 스크립트
├─ tools/qa_equipment.py       장비 강화 시뮬레이터 QA(Playwright)
└─ assets/favicon.svg
```

## 실행

```bash
cd site/overgeared-gg
python3 -m http.server 8765
# http://127.0.0.1:8765/
```

`index.html`을 더블클릭해도 동작하지만(file://), 이 경우 브라우저가 JSON fetch를 막아
`data/game-data.fallback.js` 스냅샷으로 실행됩니다. 로컬 서버 사용을 권장합니다.

## 데이터 갱신 (자동 업데이트 준비)

1. `data/game-data.json`만 수정합니다.
   - `patches` / `roadmap` / `systems` / `weapons` / `sources` / `updatedAt`
   - `notices`(공식 공지 요약) / `knownIssues`(확인 중인 현상) / `faq`도 같은 방식으로 갱신합니다.
2. HTTP로 서비스 중이면 저장 즉시 모든 페이지에 반영됩니다.
3. `file://` 대응이 필요하면 폴백 스냅샷을 재생성합니다.

```bash
python3 tools/embed_data.py
```

크롤러·스케줄 액션이 JSON만 덮어쓰도록 설계되어 있고, 사이트 코드는 수정할 필요가 없습니다.
스키마는 `schemaVersion`으로 관리합니다.

### 신뢰도 표기

모든 항목은 `confidence`를 가집니다.

| 값 | 화면 표기 | 의미 |
|---|---|---|
| `official` | 공식 확인 | 공식 홈페이지·공식 채널에서 직접 확인 |
| `press` | 공식 발표 보도 | 복수 매체가 동일하게 보도한 발표 내용 |
| `estimate` | 추정치 | 공개되지 않은 수치를 체험용으로 계산한 값 |

## 시뮬레이터 모델 — 공식 확률표와 추정치

강화 확률은 넥슨 확률형 아이템 공개 페이지의 **‘오버기어드 강화’(전 부위 공통)** 표를
그대로 씁니다. 성공/실패가 아니라 **강화 경험치 누적** 모델입니다.

| 데이터 | 위치 | 신뢰도 |
|---|---|---|
| 강화 1회당 강화 경험치 확률 (Lv.0~20) | `enhanceExp` | `official` (https://m.nexon.com/probability/8012?language=ko) |
| 레벨업 필요 경험치·강화 비용·돌파 비용 | `simModel` | `estimate` |
| 코어 점수·오버클럭 기준·게이지 | `simModel` / `overclockTiers` | `estimate` |

- 공식 구간: Lv.0~10 `+1000 100%` · Lv.10~15 `+400 70%·+1000 30%` · Lv.15~20 `+150 45%·+400 35%·+1000 20%`
- Lv.20 위(돌파 이후)는 공식 표에 없어 마지막 공개 구간 분포를 쓰는 추정입니다. 화면에서 ‘구간 미공개’로 표시됩니다.
- 기대 시도 횟수는 공식 확률 + 추정 필요 경험치로 브라우저에서 몬테카를로(2,000회)로 계산합니다.
- 저장 키는 `ogg.sim.v2` (성공/실패 모델이던 v1과 형식이 달라 새로 시작합니다).

## 장비 일반·축복 강화 모델 (`#/equipment`)

| 데이터 | 위치 | 신뢰도 |
|---|---|---|
| 일반 강화 성공 확률(무기·방어구·장신구 / 시그니처 / 성물 / 유물 레어·에픽·유니크 / 곡괭이) | `equipEnhance.tables.general` | `official` (https://m.nexon.com/probability/8000?language=ko) |
| 축복 강화 +1·+2·유지·파괴(초기화) 확률 | `equipEnhance.tables.blessing` | `official` (https://m.nexon.com/probability/7998?language=ko) |
| 장비 종류·최대 단계·실패 처리 | `equipEnhance.types` | `official` |

- `+N`은 `+N-1 → +N` 시도입니다. 일반 강화 실패는 파괴, 곡괭이는 `+0` 초기화(장비 유지)입니다.
- 축복 강화는 한 번에 `+1` 또는 `+2`가 오르므로, 목표 도달 확률은 건너뛰는 단계를 반영한 DP로 계산합니다.
- **강화석·골드 소모량과 파괴된 장비의 이후 처리는 공식 글에 없어 숫자를 만들지 않습니다.** 화면은 시도 횟수·확률만 보여 주고,
  파괴 뒤 `복구` / `새 장비`는 이어서 해 보기 위한 시뮬레이터 선택임을 명시합니다.
- 저장 키는 `ogg.equip.v1`입니다.

## 광고 슬롯 (AdSense 대비)

- 위치: 상단 리더보드(728×90 / 모바일 320×100), 본문 인피드(반응형), 우측 사이드(300×250)
- 미리보기: 주소 뒤에 `?ads=1`을 붙이면 표시됩니다 (일반 방문자에게는 보이지 않음)
- 실제 게재: `js/ads.js`의 `OGG.ads`에서 `enabled: true`, `client`, `slots`만 채우고
  `<head>`에 AdSense 스크립트를 추가하면 플레이스홀더가 실제 유닛으로 교체됩니다.
  슬롯 공간은 미리 예약되어 있어 레이아웃 시프트가 없습니다.

## 검증

`tools/qa_equipment.py` — Playwright로 1280px · 360px에서 콘솔 에러·404 0건, 가로 오버플로 0건,
장비 종류·강화 방식·단계 선택, 파괴 배너(복구·새 장비), 곡괭이 초기화, 통계 시뮬레이션,
기존 오버기어드 슬롯 시뮬레이터·홈·패치 화면 회귀를 확인합니다.

```bash
python3 -m pip install playwright && python3 -m playwright install chromium-headless-shell
python3 tools/qa_equipment.py
```

## 법적 고지

본 사이트는 비공식 팬 사이트이며, 템빨: 오버기어드의 상표 및 저작권은 원저작권자에게 있습니다.
문의: dkahdekd@naver.com

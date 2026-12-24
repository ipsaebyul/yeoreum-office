# 🌷 여름이네 비서실 — 3탭 허브

혜민 님과 비서들의 작업 현황을 한눈에 보는 **초경량 3탭 허브**입니다.
작업 · 결정사항 · 기록은 **노션 「여름이네 비서실」**에서 관리하고, 이 페이지는 귀여운 오피스 맵과 비서현황, 그리고 노션 바로가기 카드를 담당해요.

- 사이트: https://ipsaebyul.github.io/yeoreum-office/
- 저장소: https://github.com/ipsaebyul/yeoreum-office (GitHub Pages · `main` / 루트)
- 개편 전 백업: 브랜치·태그 `backup-pre-notion-hub`

## 탭 구성 (각각 독립 페이지 · 모바일 390×844 1화면)

| 탭 | 페이지 | 내용 |
| --- | --- | --- |
| 🗺️ 오피스 맵 | `index.html` | 파스텔 코티지 오피스 맵 + 비서 7인(토르 · 뮤즈 · 스타크 · 클로드 · 오둥이 · 오팅이 · 오즈) 캐릭터 배치, `🪷 연못 문파 사이트` · `🍚 냠콩 앱` 서비스 바로가기 2개 |
| 👥 비서현황 | `assistants.html` | 비서 7인 역할 카드 (클로드 `NEW`) |
| 📒 노션 바로가기 | `notion.html` | 노션 프로젝트 작업실 큰 카드 6개 + `🏠 메인 홈` 링크 |

- 모든 외부 링크는 새 탭(`target="_blank" rel="noopener noreferrer"`)으로 열립니다.
- 하단 안내 한 줄: `모든 작업 · 결정사항 · 기록은 노션에서 관리해요`
- PC(900px 이상)에서는 가운데 정렬된 카드 레이아웃으로 펼쳐집니다.

## 노션 바로가기 링크

| 카드 | 담당 | URL |
| --- | --- | --- |
| 🏠 여름이네 비서실 — 메인 홈 | — | https://app.notion.com/p/43f6d95debde816d9c25dbc0e7d81dfe |
| 🪷 연못 앱 | 오둥이 · 오팅이 · 오즈 · 토르 · 뮤즈 | https://app.notion.com/p/43f6d95debde81b1a933d668724f1e41 |
| 🍚 냠콩 앱 | 토르 · 스타크 · 클로드 | https://app.notion.com/p/43f6d95debde819d9463ecf6fccf7562 |
| 📝 블로그 · 인스타 · 카톡 테마 | 토르 · 뮤즈 · 클로드 | https://app.notion.com/p/43f6d95debde81298725f7a5dea3a1c6 |
| 🎨 디자인허브 · OGQ 마켓 | 토르 · 뮤즈 | https://app.notion.com/p/OGQ-43f6d95debde81279542d8ef52fde1c0 |
| 🎁 무료 이벤트 | 스타크 수집 → 승인 → 토르 대리 응모 | https://app.notion.com/p/43f6d95debde81e2810ad8fc082f66f9 |
| 🏢 비서실 공통 | 일지 · 토론·의견 보드 | https://app.notion.com/p/43f6d95debde8168956bd7170cf7652c |

## 파일 구성

| 파일 | 역할 |
| --- | --- |
| `index.html` · `assistants.html` · `notion.html` | 3개 탭 페이지 (공통 헤더 · 탭 바 · 하단 안내 · 로그인 게이트 포함) |
| `hub.css` | 파스텔 코티지 팔레트, 모바일 1화면 레이아웃, PC 반응형, 로그인 게이트 스타일 |
| `js/hub-auth.js` | Firebase Authentication 비밀번호 로그인 게이트 (로그인 확인만 담당 · 실시간 대화/DB 구독 없음) |
| `bot-login.html` | 비서용 공용 계정 로그인 페이지 |
| `assets/office-map.webp` · `.png` | 오피스 맵 이미지 |
| `assets/chars/*` | 비서 캐릭터 7종 (`claude.svg` 신규) |
| `manifest.webmanifest` | 홈 화면 추가용 매니페스트 |

## 로그인 (비밀번호 게이트)

- 페이지를 열면 먼저 로그인 상태를 확인하고(그동안은 로그인 폼 없이 크림색 배경만 보여요), 로그인되어 있으면 바로 허브가 열립니다. 로그인되어 있지 않을 때(user === null)만 비밀번호 게이트가 뜹니다.
- 계정: `혜민 님` → `hyemin@yeoreum.local`, `준형 님` → `jun@yeoreum.local` (계정·비밀번호는 Firebase 콘솔에서 관리)
- 로그인 상태는 브라우저에 유지되어 탭(페이지)을 옮겨도 다시 묻지 않습니다.
- 비서 공용 계정은 `bot-login.html`에서 로그인합니다.
- 이전의 실시간 대화 화면과 RTDB 폴링은 이번 개편에서 모두 걷어냈습니다. (개편 전 코드는 git 히스토리와 `backup-pre-notion-hub` 브랜치·태그에 남아 있어요.)

## 업데이트 메모

- 스타일을 고친 뒤에는 `hub.css?v=...` / `js/hub-auth.js?v=...` 쿼리를 올려 캐시를 피하세요.
- 2026-12-23: 「오피스 맵 | 비서현황 | 노션 바로가기」 3탭 독립 페이지 초경량 허브로 개편하고 실제 노션 링크 7개를 연결했습니다.
- 2026-12-24: 탭(페이지)을 옮길 때마다 로그인 폼이 잠깐씩 떴던 문제를 고쳤습니다. 로그인 게이트를 기본 `pending` 상태(폼 숨김 · 크림색 배경만)로 두고, Firebase `onAuthStateChanged`로 로그인 상태를 확인한 뒤 로그인되어 있으면 게이트를 숨기고, 로그아웃 상태일 때만 폼을 보여줍니다.

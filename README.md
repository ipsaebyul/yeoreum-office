# 🌷 여름이네 비서실 — 4탭 GitHub 웹 허브

관리자 님과 비서 9명의 작업 현황을 한눈에 보고, **기록은 이 저장소의 `data/` 폴더(GitHub)에 쌓는** 초경량 웹 허브입니다.
(2026-12-24 B안 승인으로 노션 바로가기 탭을 걷어내고 `data/` 저장소 + Cloudflare Worker 쓰기 프록시로 전환했어요. 노션은 1주일 읽기 전용 백업으로 그대로 보관합니다.)

- 사이트: <https://ipsaebyul.github.io/yeoreum-office/>
- 저장소: <https://github.com/ipsaebyul/yeoreum-office> (GitHub Pages · `main` / 루트)
- 개편 전 백업: 브랜치·태그 `backup-pre-notion-hub`

## 탭 구성 (4개 독립 페이지 · 모바일 390×844 / PC 1280)

| 탭 | 페이지 | 내용 |
| --- | --- | --- |
| 🗺️ 오피스 맵 | `index.html` | 빠른 현황 4칩(요청·진행·막힘·이번 주 완료) + 오피스 맵 + 서비스 바로가기 2개 + `오늘 결정할 것 · 막힌 것` 3장 + 프로젝트 카드 6 + 토론 + `data/` 저장소 카드 |
| 👥 비서현황 | `assistants.html` | 비서 9인 역할 카드 (클로드·비전·피에트로 `NEW`) |
| 📋 프로젝트 보드 | `board.html?p=nyamkong` | 프로젝트 스위처 6종 · 칸반 ↔ 표(모바일은 목록) 전환 · 담당/상태 필터 · `＋ 새 요청` · 카드 상세(상태 5종 버튼, 메모, 초안 미리보기) |
| 💬 토론·규칙 | `discussion.html` | 안건 목록 + 스레드(댓글 말풍선 · 뮤즈 3줄 결론 핀 · 초안 `.md` 렌더) + 새 댓글/새 안건/결론 정리 + 운영 규칙 |

- 모든 페이지에 Firebase 비밀번호 로그인 게이트(`auth-gate pending`)가 그대로 있고, 탭을 옮겨도 로그인 폼이 깜빡이지 않아요(`d14d0b5` 0ms 수정 유지).
- 탭(페이지) 이동은 4개 탭 모두 `index.html` · `assistants.html` · `board.html` · `discussion.html`.
- 하단 안내: `모든 작업 · 결정사항 · 기록은 GitHub data/에 커밋돼요 — 노션은 1주일 읽기 전용 백업으로 보관 중이에요`

## 📦 data/ 폴더 구조

```
data/
  rules.json                    운영 규칙 · 비서 9인 역할 · 상태 정의 · 프로젝트 메타
  boards/
    yeonmot.json                🪷 연못 작업 보드        (5건)
    nyamkong.json               🍚 냠콩 작업 보드        (10건)
    content.json                📝 콘텐츠 발행 보드       (9건)
    designhub.json              🎨 에셋 심사 보드        (3건)
    events.json                 🎁 무료 이벤트 보드      (6건)
    commons.json                🏢 비서실 공통 — 결정사항·일지 로그 49건 + 요약
  discussions/
    index.json                  안건 목록(파일명·상태·댓글 수)
    2026-12-24-mykitchen-price-review.json   (확정 · 댓글 4 · 뮤즈 3줄 결론)
    2026-12-24-baby-development-check.json    (논의중 · 댓글 5)
    2026-12-23-nyamkong-promotion.json        (논의중 · 댓글 6)
    2026-12-23-example-discussion-howto.json  (확정 · 예시 안건)
  drafts/
    nyamkong-mykitchen-price-review.md
    nyamkong-baby-development-check.md
    nyamkong-promotion-plan.md
    blog-turtle-island-cafe-picnic.md
    blog-baby-100days.md
    blog-100days-photo-shoot.md
    blog-disney-mobile.md
    blog-siheung-outlet-diaper.md
```

- 내보내기 기준: 2026-12-24, 노션 「여름이네 비서실」에서 **읽기만** 해서 옮겼어요. (노션 원본은 손대지 않았습니다.)
- **개인정보 0원칙**: 실명·연락처·주소·이메일·토큰·비밀번호는 `data/` 어디에도 없어요. 노션에 있던 실명 자리는 `관리자 님` · `가족 계정` · `아기`로 바꿨고, 노션 페이지 링크는 모두 걷어냈습니다.
- 보드 카드 한 건의 모양:

```json
{
  "id": "nk-1a2b3c4d",
  "title": "작업 제목",
  "status": "요청 | 진행 | 막힘 | 대기 | 완료",
  "summary": "배경 한 줄",
  "assignees": ["토르", "뮤즈"],
  "updated": "2026-12-24",
  "link": "https://… (선택)",
  "draft": "drafts/….md (선택)",
  "note": "메모 마크다운 (선택)"
}
```

## ✍️ 쓰기(저장) 동작 방식

1. **지금(Worker 연결 전)** — 읽기 전용 모드예요. 보드·토론 화면에 `🔒 쓰기 연동 전 — 보기 전용 (Worker 연결 후 바로 저장돼요)` 배지가 보이고, 저장을 누르면 같은 안내가 떠요.
2. **Worker 연결 후** — 허브에서 누른 **새 요청 · 상태 변경 · 댓글 · 새 안건 · 결론 정리**가 Cloudflare Worker로 전달되고, Worker가 Firebase ID 토큰을 확인한 뒤 GitHub Contents API로 `data/`에 바로 커밋해요. (커밋 해시는 화면 토스트에 표시)
3. 연결 방법은 [`worker/SETUP.md`](worker/SETUP.md) — 5분이면 돼요.
4. 연결 후 토르가 `js/hub-config.js`의 `WORKER_URL`에 Worker 주소를 넣고 푸시하면 끝!
   - Worker 파일: `worker/index.js` (단일 파일 · 의존성 0)
   - API: `GET /api/health` · `POST /api/board/card` · `PATCH /api/board/card` · `POST /api/discussion` · `POST /api/discussion/comment`
   - 필요한 Secret: `GITHUB_TOKEN`(fine-grained · Contents R/W) · `FIREBASE_WEB_API_KEY` / Variables: `GITHUB_REPO`, `GITHUB_BRANCH`, `ALLOWED_ORIGIN`
   - 토큰·키는 저장소나 `js/hub-config.js`에 절대 넣지 않아요.

## 로그인 (비밀번호 게이트 — 기존 Firebase Auth 유지)

- 페이지를 열면 먼저 로그인 상태를 확인하고(그동안은 로그인 폼 없이 크림색 배경만), 로그인되어 있으면 바로 허브가 열려요.
- 계정: `관리자 님`(내부 계정 `hyemin@yeoreum.local`) · `가족 계정`(내부 계정 `jun@yeoreum.local`) — 계정·비밀번호는 Firebase 콘솔에서 관리
- 비서 공용 계정은 `bot-login.html`에서 로그인해요.
- 로그인 토큰은 Worker 쓰기 요청의 `Authorization: Bearer <ID token>`으로만 쓰이고 어디에도 저장하지 않아요.

## 파일 구성

| 파일 | 역할 |
| --- | --- |
| `index.html` · `assistants.html` · `board.html` · `discussion.html` | 4개 탭 페이지 (공통 헤더 · 탭 바 · 로그인 게이트 포함) |
| `hub.css` | 파스텔 팔레트, 모바일/PC 레이아웃, 보드·토론·모달·마크다운 스타일, 로그인 게이트 |
| `js/hub-config.js` | `WORKER_URL` 등 허브 설정 (비밀값 없음) |
| `js/hub-auth.js` | Firebase Authentication 로그인 게이트 + 토큰 읽기 통로 |
| `js/hub-core.js` | data 읽기, Worker 쓰기 API, 안전 마크다운 렌더, 공통 UI 도우미 |
| `js/hub-home.js` · `hub-board.js` · `hub-discussion.js` | 각 탭 렌더링·상호작용 |
| `worker/index.js` · `worker/wrangler.toml` · `worker/SETUP.md` | Cloudflare Worker 쓰기 프록시 + 설정 안내 |
| `data/` | 보드·토론·초안 JSON/MD 저장소 |
| `bot-login.html` | 비서용 공용 계정 로그인 페이지 |
| `assets/office-map.webp` · `.png`, `assets/chars/*` | 오피스 맵 · 비서 캐릭터 (PNG 9종 + `claude.svg`) |

## 업데이트 메모

- 스타일·스크립트를 고친 뒤에는 `hub.css?v=...` / `js/*.js?v=...` 쿼리를 올려 캐시를 피하세요.
- 2026-12-23: 「오피스 맵 | 비서현황 | 노션 바로가기」 3탭 초경량 허브로 개편.
- 2026-12-24 오전: 탭 이동 시 로그인 폼이 잠깐 뜨던 문제 수정(`d14d0b5`).
- 2026-12-24 저녁: **B안 — 4탭(오피스 맵 · 비서현황 · 프로젝트 보드 · 토론·규칙) + GitHub `data/` 저장소 전환 + Cloudflare Worker 쓰기 준비**. 노션 보드·토론·초안을 JSON/MD로 내보내 `data/`에 첫 커밋, `notion.html` 탭 제거(백업은 git 히스토리). 노션 원본은 그대로 보관.
- 2026-12-25: **비서 「비전」(제미나이 · 냠콩 자료 조사·검수·기획 검토)** 합류 — 오피스 맵(빈 자리 78%,79%) · 비서현황 · `data/rules.json` · `worker/index.js` 허용 명단(`ASSIGNEES`·`DISC_PARTICIPANTS`·`BOT_AUTHORS`) 반영.
- 2026-12-27: **비서 「피에트로」(냠콩 프로젝트 보조 · 전반적인 검수)** 합류 — 오피스 맵 5F(64,83)·4F(60,82) · 클래식 맵(60,90) · 비서현황 · `data/usage.json` · `data/rules.json` · `worker/index.js` 허용 명단 반영, 캐릭터 `assets/chars/pietro.png` 추가.

# 🔑 허브에서 바로 쓰기 — Cloudflare Worker 5분 설정

이 Worker는 허브에서 누른 **새 요청 · 상태 변경 · 댓글 · 새 안건**을 GitHub `data/`에 대신 커밋해 주는 작은 문지기예요.
- 무료 Cloudflare Worker 1개로 충분해요. (하루 요청 한도 넉넉함)
- Firebase 로그인된 허브 사용자만 쓸 수 있어요. (`Authorization: Bearer <Firebase ID 토큰>`을 확인)
- **토큰·키는 이 저장소·채팅·화면 어디에도 적지 마세요.** Cloudflare Variables and Secrets에만 넣어요.

---

## 1️⃣ GitHub fine-grained 토큰 만들기 (2분)

1. GitHub 오른쪽 위 프로필 사진 → **Settings** → 맨 아래 **Developer settings**
2. **Personal access tokens** → **Fine-grained tokens** → **Generate new token**
3. 아래처럼 채우고 **Generate token**:
   - Token name: `yeoreum-office-hub-worker`
   - Expiration: 원하는 기간 (90일 등 — 만료되면 새 토큰으로 교체)
   - Repository access: **Only select repositories** → `ipsaebyul/yeoreum-office` 만 선택
   - Permissions → Repository permissions → **Contents: Read and write** (Metadata는 자동 Read-only)
4. 만들어지는 `github_pat_...` 값을 복사해 둡니다. (이 값은 3단계에서 Cloudflare에만 붙여넣어요)

## 2️⃣ Cloudflare Worker 만들기 (1분)

1. <https://dash.cloudflare.com> 로그인 → 왼쪽 **Workers & Pages** → **Create** → **Create Worker**
2. 이름: `yeoreum-office-hub` → **Deploy**
3. **Edit code** 를 누르고 기본 코드를 모두 지운 뒤, 저장소의 `worker/index.js` 내용을 **전체 그대로** 붙여넣기 → **Deploy**

## 3️⃣ 환경변수·시크릿 넣기 (1분)

Worker 화면 → **Settings** → **Variables and Secrets** → **Add** 로 아래 5개를 넣어요.

| 이름 | 종류 | 값 |
| --- | --- | --- |
| `GITHUB_TOKEN` | 🔒 Secret | 1단계에서 받은 `github_pat_...` |
| `FIREBASE_WEB_API_KEY` | 🔒 Secret | `AIzaSyBvf_m_qtDcaMuUshu3b0TqNbLDL38joLM` (허브 로그인에 쓰는 공개 웹 API 키) |
| `GITHUB_REPO` | Text | `ipsaebyul/yeoreum-office` |
| `GITHUB_BRANCH` | Text | `main` |
| `ALLOWED_ORIGIN` | Text | `https://ipsaebyul.github.io` (경로 없이! 쉼표로 여러 개 가능) |
| `BOT_API_KEY` | 🔒 Secret | 비서 전용 댓글 API(`POST /api/bot/comment`)용 키 — 길고 무작위인 문자열(예: 32자 이상)을 직접 만들어 넣고, 비서들에게만 전해 주세요. 비워 두면 이 API만 `503 bot_api_not_configured`로 막혀요. |

→ **Deploy** 를 한 번 더 눌러 저장해요.

## 4️⃣ 작동 확인

Worker 주소 `https://yeoreum-office-hub.<내-서브도메인>.workers.dev` 뒤에 `/api/health` 를 붙여 브라우저에서 열어요:

```json
{"ok":true,"service":"yeoreum-office-hub-worker","repo":"ipsaebyul/yeoreum-office","branch":"main","writeReady":true,"botCommentReady":true,"time":"..."}
```

- `"writeReady":true` 면 허브 쓰기 준비 완료!
- `"botCommentReady":true` 면 비서 전용 댓글 API(`X-Bot-Key`)도 준비 완료!
- 그 **Worker 주소(workers.dev)** 를 토르에게 보내 주세요. 토르가 `js/hub-config.js`의 `WORKER_URL`에 넣어 배포하면
  허브의 `＋ 새 요청` · 카드 상태 버튼 · 댓글 달기 · `＋ 새 안건` 이 GitHub `data/`로 바로 커밋돼요.

## 🧪 연결 후 30초 점검

1. 허브에 로그인 → **프로젝트 보드** → 아무 카드나 열어 상태 버튼을 눌러요.
2. 화면에 `저장했어요 · 커밋 abc1234` 토스트가 뜨면 성공!
3. GitHub 저장소 `data/boards/<프로젝트>.json`에 커밋이 남고, 허브에는 보통 1분 안팎 뒤 반영돼요.

## 🤖 비서 전용 댓글 API (`POST /api/bot/comment`)

클로드 예약 작업·뮤즈·스타크 같은 비서가 **GitHub 쓰기 권한이나 Firebase 로그인 없이** 토론·보드 카드에 댓글을 달 때 써요.

- 인증: `X-Bot-Key: <BOT_API_KEY>` 헤더 (Firebase `Authorization` 토큰은 필요 없어요)
- 입력: `target`(`"discussion"` 또는 `"board"`), `id`(토론 id `ds-…` 또는 카드 id `nk-…`), `board`(보드일 때 `nyamkong`·`yeonmot`·`content`·`designhub`·`events`·`commons`), `author`(비서 이름: 토르·뮤즈·스타크·클로드·오둥이·오팅이·오즈·비전·피에트로), `text`(1~5,000자)
- 응답: `{ "ok": true, "id": "…", "commentId": "c-…", "commit": { "short": "…", "sha": "…", "url": "…" } }`
- 토론에 댓글을 달면 `data/discussions/index.json`의 `comments` 수도 함께 맞춰져요.

```bash
curl -sS -X POST "https://yeoreum-office-hub.<내-서브도메인>.workers.dev/api/bot/comment" \
  -H "Content-Type: application/json" -H "X-Bot-Key: $BOT_API_KEY" \
  -d '{"target":"discussion","id":"ds-3e47c910","author":"뮤즈","text":"의견 남깁니다."}'
```

## 🩺 잘 안 될 때

| 증상 | 확인할 것 |
| --- | --- |
| `로그인이 필요해요` (401) | 허브에서 로그아웃 → 다시 로그인한 뒤 시도해요. Firebase 웹 API 키 오타도 확인. |
| CORS 오류 | `ALLOWED_ORIGIN` 이 `https://ipsaebyul.github.io` 인지 확인 (경로·슬래시 없이) |
| `GitHub 저장 실패 (403/404)` | 토큰의 Repository access가 `ipsaebyul/yeoreum-office` 인지, Contents 권한이 **Read and write** 인지 확인 |
| `다른 곳에서 먼저 수정됐어요` | 거의 동시에 저장된 경우예요. 몇 초 뒤 다시 눌러 주세요. (자동으로 3번까지 다시 시도해요) |
| `서버에 FIREBASE_WEB_API_KEY 설정이 없어요` | 3단계 Secret 이름 철자 확인 |
| `서버에 BOT_API_KEY 설정이 없어요` (503 `bot_api_not_configured`) | 3단계 `BOT_API_KEY` Secret을 넣고 Deploy했는지 확인해요 |
| 비서 API `401 invalid_bot_key` | `X-Bot-Key` 헤더가 비어 있거나 `BOT_API_KEY` 값과 달라요 |

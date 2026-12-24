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

→ **Deploy** 를 한 번 더 눌러 저장해요.

## 4️⃣ 작동 확인

Worker 주소 `https://yeoreum-office-hub.<내-서브도메인>.workers.dev` 뒤에 `/api/health` 를 붙여 브라우저에서 열어요:

```json
{"ok":true,"service":"yeoreum-office-hub-worker","repo":"ipsaebyul/yeoreum-office","branch":"main","writeReady":true,"time":"..."}
```

- `"writeReady":true` 면 준비 완료!
- 그 **Worker 주소(workers.dev)** 를 토르에게 보내 주세요. 토르가 `js/hub-config.js`의 `WORKER_URL`에 넣어 배포하면
  허브의 `＋ 새 요청` · 카드 상태 버튼 · 댓글 달기 · `＋ 새 안건` 이 GitHub `data/`로 바로 커밋돼요.

## 🧪 연결 후 30초 점검

1. 허브에 로그인 → **프로젝트 보드** → 아무 카드나 열어 상태 버튼을 눌러요.
2. 화면에 `저장했어요 · 커밋 abc1234` 토스트가 뜨면 성공!
3. GitHub 저장소 `data/boards/<프로젝트>.json`에 커밋이 남고, 허브에는 보통 1분 안팎 뒤 반영돼요.

## 🩺 잘 안 될 때

| 증상 | 확인할 것 |
| --- | --- |
| `로그인이 필요해요` (401) | 허브에서 로그아웃 → 다시 로그인한 뒤 시도해요. Firebase 웹 API 키 오타도 확인. |
| CORS 오류 | `ALLOWED_ORIGIN` 이 `https://ipsaebyul.github.io` 인지 확인 (경로·슬래시 없이) |
| `GitHub 저장 실패 (403/404)` | 토큰의 Repository access가 `ipsaebyul/yeoreum-office` 인지, Contents 권한이 **Read and write** 인지 확인 |
| `다른 곳에서 먼저 수정됐어요` | 거의 동시에 저장된 경우예요. 몇 초 뒤 다시 눌러 주세요. (자동으로 3번까지 다시 시도해요) |
| `서버에 FIREBASE_WEB_API_KEY 설정이 없어요` | 3단계 Secret 이름 철자 확인 |

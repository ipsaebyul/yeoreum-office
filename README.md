# 🌷 여름이네 비서실

혜민 님과 비서들이 함께 쓰는 **포근한 합동 AI 비서실** 웹페이지입니다.
파스텔 크림 · 코랄 · 스카이블루 · 세이지그린 팔레트의 코티지 감성으로 만들었어요.

## 구성

| 탭 | 내용 |
| --- | --- |
| 🗺️ 오피스 맵 | 미니어처 오피스 그림 위 방 라벨(대회의실 · 작업실 · 지휘실 · 라운지)과 활동 중인 비서 배지(모바일에서는 아바타+초록불). 움직임 ON/OFF 토글, 방을 누르면 그 탭으로 이동 |
| 💬 회의실 | 방별 채널(🏛️ 대회의실 · 🎯 지휘실 · ☕ 라운지), 발신 멤버 칩, `@all`·`@토르` 멘션 퀵 삽입, 날짜·시간 표시, 안건 핀 고정 |
| 📋 작업실 | 공동 프로젝트 카드 보드 — 상태 필터, 담당자 · 메모 · 링크 편집 |
| 📊 비서현황 | 비서별 실시간 상태(대기중 · 업무중 · 회의중 · 휴식중), 현재 작업 한 줄, 마지막 업데이트 시각, 추가 · 편집 · 삭제 |
| 📝 공용 메모장 | 파스텔 포스트잇 메모 — 추가 · 수정 · 삭제 · 고정 |
| ✅ 할일 보드 | 할 일 / 진행 중 / 완료 3단계 보드 — 담당 지정, 상태 이동, 완료 처리, 삭제 |

## 라이브

- 사이트: https://ipsaebyul.github.io/yeoreum-office/
- 저장소: https://github.com/ipsaebyul/yeoreum-office (GitHub Pages · main / 루트)

기본 `firebaseConfig`가 코드에 들어 있어 페이지를 열면 바로 Realtime Database에 연결됩니다. 연결 상태는 상단 배지(`Firebase 실시간 연결됨` / `로컬 미리보기 모드`)로 보여요.

## 데이터 모드

1. **로컬 미리보기 모드(기본값)** — 별도 설정 없이 바로 열립니다. 데이터는 이 브라우저의 `localStorage`에 저장되고, 같은 브라우저의 다른 탭과도 맞춰집니다.
2. **Firebase Realtime Database 실시간 모드** — 상단 `⚙️ DB 연결`에서 `firebaseConfig` JSON(또는 `databaseURL`)을 붙여넣고 **연결하기**를 누르면 바로 전환됩니다. `onValue` / `set` / `push` / `update` / `remove`로 실시간 동기화됩니다.

### Firebase 세팅 (3분)

1. [Firebase 콘솔](https://console.firebase.google.com/)에서 프로젝트를 만들고 **Realtime Database**를 시작합니다 (무료 Spark 플랜으로 충분).
   - 현재 사용 중인 프로젝트: `yeoreum-office` · `https://yeoreum-office-default-rtdb.firebaseio.com/`
2. 데이터베이스 **규칙**을 아래처럼 둡니다.

   ```json
   {
     "rules": {
       "yeoreum-office": {
         ".read": true,
         ".write": true
       }
     }
   }
   ```

   > 주소를 아는 사람은 누구나 읽고 쓸 수 있는 규칙입니다. 가족만 아는 주소로 쓰는 걸 권해요. 더 조이려면 Firebase **Authentication(익명 로그인 등)** 을 붙이고 규칙에 `auth != null` 조건을 더하면 됩니다.

3. 프로젝트 설정 → 내 앱(웹) → SDK 설정의 `firebaseConfig`를 복사해 `⚙️ DB 연결` 창에 붙여넣고 **연결하기**.

연결 설정은 브라우저(`localStorage`)에 저장되어 다음 방문에도 이어집니다. 코드에 미리 넣고 싶다면 `js/app.js`의 `DEFAULT_FIREBASE_CONFIG`를 채우면 됩니다.

### URL 파라미터

- `?db=local` — 저장된 설정이 있어도 로컬 모드로 엽니다.
- `?config=<base64 JSON>` — 설정을 URL로 넘겨 바로 연결합니다. (`?fb=` 도 같은 역할)
- `?db=https://my-project-default-rtdb.firebaseio.com` — 데이터베이스 주소만 넘길 때.

```js
// base64 만들기 (브라우저 콘솔)
btoa(unescape(encodeURIComponent(JSON.stringify({ databaseURL: "https://…" }))))
```

## 구조

```
index.html          화면 뼈대(헤더 · 6개 탭 · 모달)
css/style.css       파스텔 코티지 테마, 반응형 레이아웃, 움직임 애니메이션
js/app.js           데이터 계층(localStorage ↔ Firebase RTDB), 각 탭 렌더링, 편집 모달
assets/
  cottage-exterior.png/.webp   히어로 배너 — 코티지 외관
  cottage-interior.png/.webp   라운지 배너 — 코지 거실
  office-map.png/.webp         아이소메트릭 미니어처 오피스 맵
```

## 배포

GitHub Pages(`main` 브랜치 루트)로 배포합니다. 정적 파일만 있어 빌드 과정이 없습니다.
`https://ipsaebyul.github.io/yeoreum-office/`

## 데이터 키

Realtime Database에서는 `yeoreum-office/` 아래에 `assistants`, `messages`, `agenda`, `projects`, `memos`, `tasks`, `meta` 노드로 저장됩니다. 처음 연결할 때 비어 있으면 예시 데이터가 한 번 채워집니다.

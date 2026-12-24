/* 여름이네 비서실 허브 설정
   · WORKER_URL: Cloudflare Worker 배포 주소 (예: "https://yeoreum-office-hub.xxxx.workers.dev")
     비워 두면 보기 전용(읽기) 모드로 동작하고, Worker 연결 후 이 값만 넣고 푸시하면
     허브의 카드 추가·상태 변경·댓글 작성이 GitHub data/에 바로 커밋돼요.
   · 토큰·비밀번호는 절대 여기에 넣지 마세요. Worker 쪽 Secret 으로만 보관합니다. */
window.HUB_CONFIG = {
  WORKER_URL: "https://yeoreum-office-hub.winteryuu.workers.dev",
  REPO: "ipsaebyul/yeoreum-office",
  BRANCH: "main",
  DATA_BASE: "data/",
  REPO_URL: "https://github.com/ipsaebyul/yeoreum-office",
};

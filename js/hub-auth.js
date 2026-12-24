/* ==========================================================
   여름이네 비서실 — 3탭 허브 · 비밀번호 로그인 게이트
   · 기존 Firebase Authentication 계정 그대로 유지(내부 이메일은 매핑에만 보관)
   · 실시간 대화·RTDB 구독 없음 — 로그인 확인만 담당
   ========================================================== */

const FB_VERSION = "10.14.1";
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyBvf_m_qtDcaMuUshu3b0TqNbLDL38joLM",
  authDomain: "yeoreum-office.firebaseapp.com",
  projectId: "yeoreum-office",
  storageBucket: "yeoreum-office.firebasestorage.app",
  messagingSenderId: "74439066190",
  appId: "1:74439066190:web:6cae0a8841376d875a791f",
};
// 화면에 보이는 이름 ↔ Firebase Auth 내부 이메일(기존 로그인 유지용, 화면에 노출하지 않음)
const PROFILE_EMAILS = {
  "관리자 님": "hyemin@yeoreum.local",
  "가족 계정": "jun@yeoreum.local",
};

const gate = document.getElementById("authGate");
const form = document.getElementById("authForm");
const pwInput = document.getElementById("authPassword");
const errEl = document.getElementById("authErr");
const submitBtn = document.getElementById("authSubmit");
const whoBtns = Array.from(document.querySelectorAll("[data-auth-who]"));

let authWho = "관리자 님";
let fbAuth = null;
let fbAuthMod = null;
const authListeners = [];

// 다른 허브 스크립트(hub-core.js)가 로그인 토큰을 읽을 수 있게 통로만 열어 둬요.
// (토큰은 메모리에서만 읽고 어디에도 저장하지 않아요.)
window.__yeoreumAuth = {
  getUser: () => (fbAuth && fbAuth.currentUser) || null,
  getIdToken: async () => {
    try {
      const u = fbAuth && fbAuth.currentUser;
      return u ? await u.getIdToken() : null;
    } catch (e) {
      return null;
    }
  },
  onAuth: (cb) => { if (typeof cb === "function") authListeners.push(cb); },
};

function showGate() {
  if (gate) gate.hidden = false;
}
function hideGate() {
  if (gate) gate.hidden = true;
}
// 로그인 확인이 끝났을 때(로그인됨/로그아웃/오류) '확인 중' 상태를 풀어요.
// 페이지가 열릴 땐 gate 가 pending 상태라 로그인 폼 없이 배경만 보이고,
// 여기서 pending 을 풀면 그때부터 user 가 null 인 경우에만 폼이 보여요.
function resolveGate() {
  if (!gate) return;
  gate.classList.remove("pending");
  gate.removeAttribute("aria-hidden");
}
function showErr(msg) {
  if (!errEl) return;
  errEl.textContent = msg;
  errEl.hidden = false;
}
function clearErr() {
  if (errEl) errEl.hidden = true;
}

whoBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    authWho = btn.dataset.authWho || "관리자 님";
    whoBtns.forEach((b) => b.classList.toggle("active", b === btn));
  });
});

if (form) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearErr();
    const pw = (pwInput && pwInput.value ? pwInput.value : "").trim();
    if (!pw) {
      showErr("비밀번호를 입력해 주세요.");
      return;
    }
    if (!fbAuth || !fbAuthMod) {
      showErr("로그인을 준비 중이에요. 잠시 후 다시 시도해 주세요.");
      return;
    }
    const email = PROFILE_EMAILS[authWho] || PROFILE_EMAILS["관리자 님"];
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "확인 중...";
    }
    try {
      await fbAuthMod.signInWithEmailAndPassword(fbAuth, email, pw);
      if (pwInput) pwInput.value = "";
    } catch (err) {
      const code = (err && err.code) || "";
      if (code === "auth/wrong-password" || code === "auth/invalid-credential") {
        showErr("비밀번호가 맞지 않아요. 다시 확인해 주세요.");
      } else if (code === "auth/user-not-found") {
        showErr("아직 등록되지 않은 계정이에요.");
      } else {
        showErr("로그인에 실패했어요: " + ((err && err.message) || code));
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = "들어가기";
      }
    }
  });
}

function updateWhoPill(email) {
  const pill = document.getElementById("whoPill");
  if (!pill) return;
  const familyEmail = PROFILE_EMAILS["가족 계정"];
  const adminEmail = PROFILE_EMAILS["관리자 님"];
  if (email === familyEmail) pill.textContent = "🌟 가족 계정";
  else if (email === adminEmail) pill.textContent = "👑 관리자 님";
}

(async function initAuthGate() {
  try {
    const [appMod, authMod] = await Promise.all([
      import("https://www.gstatic.com/firebasejs/" + FB_VERSION + "/firebase-app.js"),
      import("https://www.gstatic.com/firebasejs/" + FB_VERSION + "/firebase-auth.js"),
    ]);
    const app = appMod.initializeApp(FIREBASE_CONFIG);
    fbAuth = authMod.getAuth(app);
    fbAuthMod = authMod;
    authMod.onAuthStateChanged(fbAuth, (user) => {
      resolveGate();
      if (user) {
        hideGate();
        clearErr();
        document.body.classList.add("authed");
        updateWhoPill((user.email || "").toLowerCase());
      } else {
        showGate();
        document.body.classList.remove("authed");
      }
      authListeners.forEach((cb) => { try { cb(user || null); } catch (e) { /* ignore */ } });
    });
  } catch (err) {
    resolveGate();
    showGate();
    showErr("연결에 문제가 있어요. 인터넷 연결을 확인한 뒤 새로고침해 주세요.");
  }
})();

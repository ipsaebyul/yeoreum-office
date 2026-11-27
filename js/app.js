/* ==========================================================
   여름이네 비서실 — app.js
   · 기본은 localStorage 기반 로컬 미리보기 모드
   · ⚙️ DB 연결에서 firebaseConfig를 넣으면 Realtime Database 실시간 모드
   ========================================================== */

/* ---------- 0. 설정 ---------- */
const NS = "yeoreum-office";               // Realtime Database 안에서 쓸 폴더 이름
const LS_KEY = "yeoreum-office-v1";        // 로컬 데이터 키
const LS_CFG = "yeoreum-office-firebase-config";
const LS_MOTION = "yeoreum-office-motion";
const LS_PROFILE = "yeoreum-office-profile";

function resolveInitialProfile() {
  try {
    const params = new URLSearchParams(location.search);
    const raw = (params.get("as") || params.get("user") || "").trim().toLowerCase();
    if (["jun", "jh", "junhyeong", "준형", "준형 님", "준형님"].includes(raw)) {
      localStorage.setItem(LS_PROFILE, "준형 님");
      return "준형 님";
    }
    if (["hyemin", "hm", "혜민", "혜민 님", "혜민님"].includes(raw)) {
      localStorage.setItem(LS_PROFILE, "혜민 님");
      return "혜민 님";
    }
    const saved = localStorage.getItem(LS_PROFILE);
    if (saved === "혜민 님" || saved === "준형 님") return saved;
  } catch (err) { /* noop */ }
  return "";
}

// 여기에 firebaseConfig를 직접 넣어 두어도 됩니다. (databaseURL이 있어야 연결됩니다)
const DEFAULT_FIREBASE_CONFIG = {
  apiKey: "AIzaSyBvf_m_qtDcaMuUshu3b0TqNbLDL38joLM",
  authDomain: "yeoreum-office.firebaseapp.com",
  projectId: "yeoreum-office",
  storageBucket: "yeoreum-office.firebasestorage.app",
  messagingSenderId: "74439066190",
  appId: "1:74439066190:web:6cae0a8841376d875a791f",
  // databaseURL은 Realtime Database를 만든 뒤 채워 주세요.
  // 예: "https://yeoreum-office-default-rtdb.firebaseio.com"
  //     "https://yeoreum-office-default-rtdb.asia-southeast1.firebasedatabase.app"
  databaseURL: "https://yeoreum-office-default-rtdb.firebaseio.com",
};

const STATUSES = ["대기중", "업무중", "회의중", "휴식중"];
const STATUS_DOT = { "대기중": "", "업무중": "busy", "회의중": "busy", "휴식중": "rest" };
const MEMO_COLORS = ["pink", "sky", "sage", "butter", "cream"];
const MEMO_COLOR_HEX = { pink: "#fbd7dc", sky: "#cfe8f5", sage: "#d9ecdc", butter: "#fbe8c2", cream: "#f7ead9" };
const MEMO_COLOR_NAME = { pink: "분홍", sky: "하늘", sage: "세이지", butter: "버터", cream: "크림" };
const PROJECT_STATUSES = ["기획중", "진행중", "검토중", "보류", "완료"];
const TASK_COLUMNS = [
  { key: "todo", label: "할 일", cls: "col-todo" },
  { key: "doing", label: "진행 중", cls: "col-doing" },
  { key: "done", label: "완료", cls: "col-done" },
];
const AVATAR_FALLBACK = {
  "혜민 님": { emoji: "👑", color: "#fde3e7", role: "여름이네 대표" },
  "준형 님": { emoji: "🌟", color: "#d6ebf8", role: "공동 운영" },
};
const CHANNELS = [
  { key: "meeting", name: "대회의실", emoji: "🏛️" },
  { key: "director", name: "지휘실", emoji: "🎯" },
  { key: "lounge", name: "라운지", emoji: "☕" },
];

/* ---------- 1. 상태 ---------- */
const COLLECTIONS = ["meta", "assistants", "messages", "agenda", "projects", "memos", "tasks", "journals"];
let mode = "local";
const PROFILE_EMAILS = {
  "혜민 님": "hyemin@yeoreum.local",
  "준형 님": "jun@yeoreum.local",
};
let fb = { app: null, db: null, auth: null, mod: null, authMod: null, appMod: null };
let fbUnsubs = [];
let cache = {};
COLLECTIONS.forEach((c) => { cache[c] = {}; });
const renderSubs = Object.fromEntries(COLLECTIONS.map((c) => [c, []]));

let lookups = {};            // select에 쓸 비서 목록 캐시
let activeProfile = resolveInitialProfile();
let authWhoValue = activeProfile || "혜민 님";
let chatFromValue = activeProfile || "혜민 님";
let activeChannel = localStorage.getItem("yeoreum-office-channel") || "meeting";
let projectFilter = "전체";
let motionOn = localStorage.getItem(LS_MOTION) !== "off";
let lastMessageCount = null;

/* ---------- 2. 작은 도구들 ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const pad = (n) => String(n).padStart(2, "0");

function esc(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function uid(prefix = "id") {
  return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
}

function josa(word, withBatchim, withoutBatchim) {
  const w = String(word || "");
  if (!w) return withoutBatchim;
  const code = w.charCodeAt(w.length - 1);
  if (code < 0xac00 || code > 0xd7a3) return withoutBatchim;
  return (code - 0xac00) % 28 === 0 ? withoutBatchim : withBatchim;
}

function safeUrl(url) {
  const raw = String(url || "").trim();
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.href;
  } catch (err) { /* noop */ }
  return "";
}

function fmtTime(ts) {
  const d = new Date(ts);
  return pad(d.getHours()) + ":" + pad(d.getMinutes());
}
function fmtDay(ts) {
  const d = new Date(ts);
  const days = ["일", "월", "화", "수", "목", "금", "토"];
  return d.getFullYear() + "년 " + (d.getMonth() + 1) + "월 " + d.getDate() + "일 " + days[d.getDay()] + "요일";
}
function dayKey(ts) {
  const d = new Date(ts);
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}
function fmtDayChip(ts) {
  const today = dayKey(Date.now());
  const yesterday = dayKey(Date.now() - 86400000);
  const k = dayKey(ts);
  if (k === today) return "오늘";
  if (k === yesterday) return "어제";
  return fmtDay(ts);
}
function fmtRel(ts) {
  if (!ts) return "기록 없음";
  const diff = Date.now() - ts;
  if (diff < 60000) return "방금 전";
  if (diff < 3600000) return Math.floor(diff / 60000) + "분 전";
  if (diff < 86400000) return Math.floor(diff / 3600000) + "시간 전";
  if (diff < 604800000) return Math.floor(diff / 86400000) + "일 전";
  return fmtDay(ts);
}

let toastTimer = null;
function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2400);
}

/* ---------- 3. 데이터 계층 ---------- */
function readLocalAll() {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) || "null") || {};
  } catch (err) {
    console.warn("로컬 데이터를 읽지 못했어요", err);
    return {};
  }
}
function writeLocalAll(data) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(data));
  } catch (err) {
    toast("브라우저 저장 공간을 쓰지 못했어요");
  }
}
function emit(col) {
  (renderSubs[col] || []).forEach((fn) => {
    try { fn(cache[col]); } catch (err) { console.error(err); }
  });
}

async function dbSet(col, id, obj) {
  if (mode === "firebase" && fb.mod) {
    await fb.mod.set(fb.mod.ref(fb.db, NS + "/" + col + "/" + id), obj);
    return;
  }
  const data = readLocalAll();
  if (!data[col]) data[col] = {};
  data[col][id] = obj;
  writeLocalAll(data);
  cache[col] = Object.assign({}, cache[col], { [id]: obj });
  emit(col);
}

async function dbUpdate(col, id, patch) {
  if (mode === "firebase" && fb.mod) {
    await fb.mod.update(fb.mod.ref(fb.db, NS + "/" + col + "/" + id), patch);
    return;
  }
  const data = readLocalAll();
  const current = (data[col] && data[col][id]) || {};
  const next = Object.assign({}, current, patch);
  if (!data[col]) data[col] = {};
  data[col][id] = next;
  writeLocalAll(data);
  cache[col] = Object.assign({}, cache[col], { [id]: next });
  emit(col);
}

async function dbRemove(col, id) {
  if (mode === "firebase" && fb.mod) {
    await fb.mod.remove(fb.mod.ref(fb.db, NS + "/" + col + "/" + id));
    return;
  }
  const data = readLocalAll();
  if (data[col]) delete data[col][id];
  writeLocalAll(data);
  const next = Object.assign({}, cache[col]);
  delete next[id];
  cache[col] = next;
  emit(col);
}

async function dbPush(col, payload) {
  if (mode === "firebase" && fb.mod) {
    const ref = fb.mod.push(fb.mod.ref(fb.db, NS + "/" + col));
    await fb.mod.set(ref, Object.assign({}, payload, { id: ref.key }));
    return ref.key;
  }
  const id = uid("m");
  await dbSet(col, id, Object.assign({}, payload, { id }));
  return id;
}

/* ---------- 4. 기본 데이터 ---------- */
function defaultData() {
  const t = Date.now();
  return {
    meta: { seeded: true, seededAt: t, name: "여름이네 비서실" },
    assistants: {
      "a-tor": { id: "a-tor", name: "토르", role: "혜민 님 비서", emoji: "🧸", color: "#f6e4cf", status: "대기중", task: "비서실 웹페이지 다듬는 중", updatedAt: t - 4 * 60000, order: 1 },
      "a-jun": { id: "a-jun", name: "준형님 비서", role: "준형 님 비서", emoji: "🐱", color: "#d6ebf8", status: "업무중", task: "연못 문파 사이트 기획 정리", updatedAt: t - 12 * 60000, order: 2 },
    },
    agenda: {
      "g-1": { id: "g-1", text: "이번 주 비서실 운영 점검", ts: t - 3600000 },
    },
// 시드 메시지에 채널 지정(회의실)
    messages: {
      "m-welcome": { id: "m-welcome", channel: "meeting", from: "토르", text: "여름이네 비서실 문 열었어요! 🌷 필요한 건 언제든 말씀해 주세요.", ts: t - 52 * 60000 },
      "m-welcome-2": { id: "m-welcome-2", channel: "meeting", from: "준형님 비서", text: "연못 사이트 포인트 상점 초안 정리해서 작업실에 올려 둘게요.", ts: t - 38 * 60000 },
      "m-director": { id: "m-director", channel: "director", from: "토르", text: "오늘 지휘실 안건은 ‘비서실 운영 규칙’이에요. 신호 주시면 바로 시작할게요.", ts: t - 26 * 60000 },
    },
    projects: {
      "p-yeonmot": { id: "p-yeonmot", title: "연못 문파 사이트", status: "진행중", owner: "준형님 비서", memo: "포인트 적립 상점 + 싸이월드식 마이홈 아바타 꾸미기 기획", link: "", ts: t - 3 * 3600000 },
      "p-office": { id: "p-office", title: "여름이네 비서실 세팅", status: "진행중", owner: "토르", memo: "6개 탭 · 오피스 맵 · Firebase 실시간 연동", link: "", ts: t - 2 * 3600000 },
      "p-fukuoka": { id: "p-fukuoka", title: "후쿠오카 2박 3일 준비", status: "기획중", owner: "토르", memo: "2027년 설 전 평일 · 서준이 동반 일정과 식당 후보", link: "", ts: t - 30 * 3600000 },
    },
    memos: {
      "memo-1": { id: "memo-1", text: "서준이 하원 후 옥구공원 산책 코스 🌳", color: "sage", pinned: true, ts: t - 5 * 3600000 },
      "memo-2": { id: "memo-2", text: "연못 포인트 상점 아이디어 — 튤립 쿠폰, 출석 체크", color: "pink", pinned: false, ts: t - 4 * 3600000 },
      "memo-3": { id: "memo-3", text: "비서실에 인스팅트 · 뮤즈 합류시키기", color: "sky", pinned: false, ts: t - 3 * 3600000 },
      "memo-4": { id: "memo-4", text: "장보기: 보습 크림, 애호박 · 단호박", color: "butter", pinned: false, ts: t - 2 * 3600000 },
    },
    tasks: {
      "t-1": { id: "t-1", title: "오피스 맵 방 라벨 위치 다듬기", status: "doing", owner: "토르", ts: t - 40 * 60000 },
      "t-2": { id: "t-2", title: "Firebase Realtime Database 만들고 DB 연결하기", status: "todo", owner: "혜민 님", ts: t - 30 * 60000 },
      "t-3": { id: "t-3", title: "연못 사이트 포인트 상점 기획서 정리", status: "doing", owner: "준형님 비서", ts: t - 90 * 60000 },
      "t-4": { id: "t-4", title: "비서실 6개 탭 뼈대 만들기", status: "done", owner: "토르", ts: t - 120 * 60000 },
    },
  };
}

/* ---------- 5. 로컬 모드 ---------- */
function initLocal() {
  const data = readLocalAll();
  if (!data.meta || !data.meta.seeded) {
    const seed = defaultData();
    COLLECTIONS.forEach((col) => {
      data[col] = Object.assign({}, data[col] || {}, seed[col] || {});
    });
    writeLocalAll(data);
  }
  COLLECTIONS.forEach((col) => {
    cache[col] = data[col] || {};
    emit(col);
  });
}

function unsubscribeAll() {
  fbUnsubs.forEach((fn) => { try { fn(); } catch (err) { /* noop */ } });
  fbUnsubs = [];
}

/* ---------- 6. Firebase 모드 ---------- */
const FB_VERSION = "10.14.1";

function parseConfig(text) {
  const raw = String(text || "").trim();
  if (!raw) throw new Error("firebaseConfig가 비어 있어요.");
  if (raw.charAt(0) === "{") {
    let parsed;
    try { parsed = JSON.parse(raw); } catch (err) { throw new Error("JSON 형식이 올바르지 않아요. 따옴표와 쉼표를 확인해 주세요."); }
    if (parsed.firebaseConfig) parsed = parsed.firebaseConfig;
    delete parsed.storageBucket;
    return parsed;
  }
  if (/^https?:\/\//.test(raw)) {
    return { databaseURL: raw.replace(/\/+$/, "") };
  }
  throw new Error("JSON을 붙여넣거나 databaseURL 주소를 넣어 주세요.");
}

async function connectFirebase(config, options = {}) {
  const save = options.save !== false;
  setConnState("connecting");
  try {
    const appMod = await import("https://www.gstatic.com/firebasejs/" + FB_VERSION + "/firebase-app.js");
    const dbMod = await import("https://www.gstatic.com/firebasejs/" + FB_VERSION + "/firebase-database.js");
    const authMod = await import("https://www.gstatic.com/firebasejs/" + FB_VERSION + "/firebase-auth.js");

    unsubscribeAll();
    if (fb.app && fb.appMod) {
      try { await fb.appMod.deleteApp(fb.app); } catch (err) { /* noop */ }
    }

    const app = appMod.initializeApp(config);
    const db = dbMod.getDatabase(app);
    const auth = authMod.getAuth(app);
    fb = { app, db, auth, mod: dbMod, authMod, appMod };
    mode = "firebase";

    const startSync = async () => {
      unsubscribeAll();
      await seedFirebaseIfEmpty();
      COLLECTIONS.forEach((col) => {
        const colRef = dbMod.ref(db, NS + "/" + col);
        const off = dbMod.onValue(
          colRef,
          (snap) => {
            cache[col] = snap.val() || {};
            setConnState("firebase");
            emit(col);
          },
          (err) => {
            console.warn("Realtime Database 읽기 오류", err);
            setConnState("error");
            toast("Firebase 권한을 확인해 주세요 (규칙 설정)");
          }
        );
        fbUnsubs.push(off);
      });
      const connOff = dbMod.onValue(dbMod.ref(db, ".info/connected"), (snap) => {
        setConnState(snap.val() ? "firebase" : "connecting");
      });
      fbUnsubs.push(connOff);
    };

    authMod.onAuthStateChanged(auth, async (user) => {
      if (user) {
        hideAuthGate();
        const email = (user.email || "").toLowerCase();
        if (email === PROFILE_EMAILS["준형 님"]) setActiveProfile("준형 님", { save: true });
        else if (email === PROFILE_EMAILS["혜민 님"]) setActiveProfile("혜민 님", { save: true });
        await startSync();
      } else {
        unsubscribeAll();
        showAuthGate();
      }
    });

    if (save) {
      try { localStorage.setItem(LS_CFG, JSON.stringify(config)); } catch (err) { /* noop */ }
    }
    updateModeUI();
    return true;
  } catch (err) {
    console.error("Firebase 연결 실패", err);
    unsubscribeAll();
    if (fb.app && fb.appMod) {
      try { await fb.appMod.deleteApp(fb.app); } catch (e2) { /* noop */ }
    }
    mode = "local";
    fb = { app: null, db: null, auth: null, mod: null, authMod: null, appMod: null };
    updateModeUI();
    setConnState("error");
    const msg = String((err && err.message) || err || "");
    if (/permission|PERMISSION_DENIED/i.test(msg)) {
      throw new Error("권한이 거부됐어요. Realtime Database 규칙에서 yeoreum-office 읽기·쓰기를 허용해 주세요.");
    }
    if (/databaseURL|url/i.test(msg)) {
      throw new Error("databaseURL이 올바르지 않은 것 같아요. Firebase 콘솔의 Realtime Database 주소를 확인해 주세요.");
    }
    throw err;
  }
}

async function seedFirebaseIfEmpty() {
  const metaRef = fb.mod.ref(fb.db, NS + "/meta");
  const snap = await fb.mod.get(metaRef);
  if (snap.exists()) return;
  const seed = defaultData();
  const order = ["assistants", "projects", "memos", "tasks", "agenda", "messages"];
  for (const col of order) {
    if (seed[col]) {
      await fb.mod.set(fb.mod.ref(fb.db, NS + "/" + col), seed[col]);
    }
  }
  await fb.mod.set(metaRef, seed.meta);
}

async function goLocalMode(silent) {
  unsubscribeAll();
  if (fb.app && fb.appMod) {
    try { await fb.appMod.deleteApp(fb.app); } catch (err) { /* noop */ }
  }
  fb = { app: null, db: null, mod: null, appMod: null };
  mode = "local";
  try { localStorage.removeItem(LS_CFG); } catch (err) { /* noop */ }
  initLocal();
  updateModeUI();
  if (!silent) toast("로컬 미리보기 모드로 돌아왔어요");
}

function resolveBootConfig() {
  const params = new URLSearchParams(location.search);
  if (params.get("db") === "local") return null;

  const inline = params.get("config") || params.get("fb");
  if (inline) {
    try {
      const json = decodeURIComponent(escape(atob(inline.replace(/-/g, "+").replace(/_/g, "/"))));
      return parseConfig(json);
    } catch (err) {
      console.warn("URL의 firebaseConfig를 읽지 못했어요", err);
    }
  }
  try {
    const saved = localStorage.getItem(LS_CFG);
    if (saved) return parseConfig(saved);
  } catch (err) { /* noop */ }
  if (window.YEOREUM_FIREBASE_CONFIG && window.YEOREUM_FIREBASE_CONFIG.databaseURL) return window.YEOREUM_FIREBASE_CONFIG;
  if (DEFAULT_FIREBASE_CONFIG && DEFAULT_FIREBASE_CONFIG.databaseURL) return DEFAULT_FIREBASE_CONFIG;
  return null;
}

/* ---------- 7. 연결 상태 UI ---------- */
function setConnState(state) {
  const badge = $("#connBadge");
  const label = $("#connLabel");
  const mini = $("#connMin");
  if (!badge || !label) return;
  badge.classList.remove("local", "firebase", "connecting", "error");
  let full = "로컬 미리보기 모드";
  let short = "로컬";
  if (state === "firebase") {
    badge.classList.add("firebase");
    full = "Firebase 실시간 연결됨";
    short = "실시간 연결";
  } else if (state === "connecting") {
    badge.classList.add("connecting");
    full = "Firebase 연결 중…";
    short = "연결 중";
  } else if (state === "error") {
    badge.classList.add("error");
    full = "연결 확인 필요";
    short = "확인 필요";
  } else {
    badge.classList.add("local");
  }
  label.textContent = full;
  if (mini) mini.textContent = short;
  const dbCurrent = $("#dbCurrent");
  if (dbCurrent) {
    dbCurrent.innerHTML = mode === "firebase"
      ? "지금은 <b>Firebase 실시간 연결</b> 상태예요. 비서들과 같은 데이터를 실시간으로 봐요."
      : "지금은 <b>로컬 미리보기 모드</b>예요. Firebase를 연결하면 비서들과 실시간으로 같은 데이터를 봐요.";
  }
}
function updateModeUI() {
  setConnState(mode === "firebase" ? "firebase" : "local");
  const footerMode = $("#footerMode");
  if (footerMode) footerMode.textContent = mode === "firebase" ? "Firebase Realtime Database" : "로컬 브라우저";
}

/* ---------- 8. 보조 조회 ---------- */
function assistantList() {
  return Object.values(cache.assistants || {}).sort((a, b) => (a.order || 0) - (b.order || 0) || String(a.name).localeCompare(String(b.name), "ko"));
}
function assistantByName(name) {
  return assistantList().find((a) => a.name === name) || null;
}
function avatarOf(name) {
  const found = assistantByName(name);
  if (found) return { emoji: found.emoji || "🧸", color: found.color || "#f6e4cf" };
  return AVATAR_FALLBACK[name] || { emoji: "🙂", color: "#f4efe9" };
}
function peopleNames() {
  return ["혜민 님", "준형 님"].concat(assistantList().map((a) => a.name));
}
function roleOf(name) {
  const found = assistantByName(name);
  if (found) return found.role || "비서";
  return (AVATAR_FALLBACK[name] && AVATAR_FALLBACK[name].role) || "";
}
function channelOf(key) {
  return CHANNELS.find((c) => c.key === key) || CHANNELS[0];
}
function setChannel(key, render) {
  if (!CHANNELS.some((c) => c.key === key)) return;
  activeChannel = key;
  try { localStorage.setItem("yeoreum-office-channel", key); } catch (err) { /* noop */ }
  lastMessageCount = null;
  if (render) {
    renderChatFrom();
    renderChat();
  }
}
function activeCount() {
  return assistantList().filter((a) => a.status !== "휴식중").length;
}
function standbyCount() {
  return assistantList().filter((a) => a.status === "대기중").length;
}

/* ---------- 9. 탭 ---------- */
const TABS = ["map", "meeting", "work", "assistants", "memos", "tasks", "journals"];

function switchTab(tab) {
  if (!TABS.includes(tab)) tab = "map";
  $$(".tab").forEach((btn) => {
    const on = btn.dataset.tab === tab;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-selected", on ? "true" : "false");
  });
  $$(".panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === "panel-" + tab);
  });
  if (location.hash !== "#" + tab) {
    history.replaceState(null, "", "#" + tab);
  }
  if (tab === "meeting") scrollChatToBottom(true);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* ---------- 10. 렌더: 오피스 맵 ---------- */
const BADGE_SLOTS = [
  { left: 45, top: 45 },
  { left: 67, top: 45 },
  { left: 49, top: 25 },
  { left: 27, top: 44 },
  { left: 78, top: 66 },
  { left: 48, top: 70 },
];

function renderHero() {
  const list = assistantList();
  const standby = standbyCount();
  const title = $("#heroTitle");
  const count = $("#heroCount");
  if (count) count.textContent = String(standby > 0 ? standby : list.length);
  if (title) {
    if (!list.length) {
      title.innerHTML = "혜민 님, <br class='only-mobile' />첫 비서를 모셔 볼까요?";
    } else if (standby > 0) {
      title.innerHTML = "혜민 님, <br class='only-mobile' />비서 " + esc(standby) + "명이 대기 중이에요";
    } else {
      title.innerHTML = "혜민 님, <br class='only-mobile' />비서 " + esc(list.length) + "명이 분주하게 움직이고 있어요";
    }
  }
  const onPill = $("#onPill");
  if (onPill) onPill.textContent = "👥 ON " + activeCount() + "명";
  const roomsPill = $("#roomsPill");
  if (roomsPill) roomsPill.textContent = "🟢 3개 방 가동";

  const toggle = $("#motionToggle");
  const frame = $("#mapFrame");
  if (toggle) {
    toggle.textContent = motionOn ? "✨ 움직임 ON" : "🌙 움직임 OFF";
    toggle.classList.toggle("on", motionOn);
    toggle.classList.toggle("off", !motionOn);
    toggle.setAttribute("aria-pressed", motionOn ? "true" : "false");
  }
  if (frame) frame.classList.toggle("motion-on", motionOn);
}

function renderMapAssistants() {
  const wrap = $("#mapAssistants");
  if (!wrap) return;
  const list = assistantList();
  wrap.innerHTML = list
    .slice(0, 6)
    .map((a, i) => {
      const slot = BADGE_SLOTS[i % BADGE_SLOTS.length];
      const dotCls = STATUS_DOT[a.status] || "";
      return (
        '<div class="assistant-badge" style="left:' + slot.left + "%;top:" + slot.top + '%">' +
        '<span class="ab-emoji" style="background:' + esc(a.color || "#f6e4cf") + '">' + esc(a.emoji || "🧸") + "</span>" +
        '<span class="ab-name">' + esc(a.name) + "</span>" +
        '<span class="ab-dot ' + dotCls + '"></span>' +
        "</div>"
      );
    })
    .join("");
}

function renderSummary() {
  const wrap = $("#mapSummary");
  if (!wrap) return;
  const msgs = Object.values(cache.messages || {});
  const lastMsg = msgs.sort((a, b) => (b.ts || 0) - (a.ts || 0))[0];
  const agendaCount = Object.keys(cache.agenda || {}).length;
  const doingProjects = Object.values(cache.projects || {}).filter((p) => p.status === "진행중").length;
  const memoCount = Object.keys(cache.memos || {}).length;
  const openTasks = Object.values(cache.tasks || {}).filter((t) => t.status !== "done").length;

  const items = [
    { emoji: "🏛️", bg: "#fdeef0", title: "대회의실", text: "안건 " + agendaCount + "개 · 최근 대화 " + (lastMsg ? fmtRel(lastMsg.ts) : "없음"), time: lastMsg ? fmtTime(lastMsg.ts) : "" },
    { emoji: "📋", bg: "#e7f2f9", title: "작업실", text: "진행 중 프로젝트 " + doingProjects + "개", time: "" },
    { emoji: "☕", bg: "#eaf3e6", title: "라운지", text: "포스트잇 " + memoCount + "장", time: "" },
    { emoji: "✅", bg: "#fff2dd", title: "할일 보드", text: "남은 할 일 " + openTasks + "개", time: "" },
  ];

  wrap.innerHTML = items
    .map(
      (it) =>
        '<div class="mini">' +
        '<span class="mini-emoji" style="background:' + it.bg + '">' + it.emoji + "</span>" +
        '<span class="mini-text"><b>' + it.title + "</b><span>" + esc(it.text) + "</span></span>" +
        (it.time ? '<span class="mini-time">' + esc(it.time) + "</span>" : "") +
        "</div>"
    )
    .join("");
}

/* ---------- 11. 렌더: 회의실 ---------- */
function renderChatFrom() {
  const bar = $("#channelBar");
  if (bar) {
    bar.innerHTML = CHANNELS.map(
      (c) =>
        '<button type="button" class="channel-pill' + (c.key === activeChannel ? " active" : "") + '" data-channel-key="' + c.key + '" aria-pressed="' + (c.key === activeChannel ? "true" : "false") + '">' +
        c.emoji + " " + c.name + "</button>"
    ).join("");
  }
  const line = $("#channelLine");
  if (line) {
    const ch = channelOf(activeChannel);
    line.textContent = ch.emoji + " " + ch.name + " · ON " + activeCount() + "명";
  }

  const names = peopleNames();
  if (!names.includes(chatFromValue)) chatFromValue = names[0] || "혜민 님";
  const senders = $("#senderChips");
  if (senders) {
    senders.innerHTML = names
      .map((n) => {
        const av = avatarOf(n);
        return (
          '<button type="button" class="sender-chip' + (n === chatFromValue ? " active" : "") + '" data-sender="' + esc(n) + '" aria-pressed="' + (n === chatFromValue ? "true" : "false") + '">' +
          '<span class="sc-emoji">' + esc(av.emoji) + "</span>" + esc(n) + "</button>"
        );
      })
      .join("");
  }

  const mentions = $("#mentionChips");
  if (mentions) {
    mentions.innerHTML = ['<button type="button" class="mention-chip" data-mention="@all">@all</button>']
      .concat(names.map((n) => '<button type="button" class="mention-chip" data-mention="@' + esc(n) + ' ">@' + esc(n) + "</button>"))
      .join("");
  }
}

function insertMention(token) {
  const input = $("#chatInput");
  if (!input) return;
  const start = input.selectionStart == null ? input.value.length : input.selectionStart;
  const end = input.selectionEnd == null ? input.value.length : input.selectionEnd;
  const needsSpace = start > 0 && input.value.charAt(start - 1) !== " ";
  const text = (needsSpace ? " " : "") + token + " ";
  input.value = input.value.slice(0, start) + text + input.value.slice(end);
  const caret = start + text.length;
  input.focus();
  try { input.setSelectionRange(caret, caret); } catch (err) { /* noop */ }
}

function renderAgenda() {
  const wrap = $("#agendaList");
  if (!wrap) return;
  const list = Object.values(cache.agenda || {}).sort((a, b) => (a.ts || 0) - (b.ts || 0));
  if (!list.length) {
    wrap.innerHTML = '<span class="section-desc">아직 핀 꽂은 안건이 없어요.</span>';
    return;
  }
  wrap.innerHTML = list
    .map(
      (g) =>
        '<span class="agenda-chip">' + esc(g.text) +
        '<button type="button" data-agenda-remove="' + esc(g.id) + '" aria-label="안건 삭제">✕</button></span>'
    )
    .join("");
}

function renderChat() {
  const win = $("#chatWindow");
  if (!win) return;
  const nearBottom = win.scrollHeight - win.scrollTop - win.clientHeight < 90;
  const all = Object.values(cache.messages || {});
  const list = all
    .filter((m) => (m.channel || "meeting") === activeChannel)
    .sort((a, b) => (a.ts || 0) - (b.ts || 0));

  if (!list.length) {
    const ch = channelOf(activeChannel);
    win.innerHTML =
      '<div class="chat-empty">' + ch.emoji + " " + ch.name + josa(ch.name, "은", "는") + " 아직 조용해요.<br />첫 마디를 건네 볼까요? 🌷</div>";
    lastMessageCount = 0;
    return;
  }

  let html = "";
  let lastDay = "";
  list.forEach((m) => {
    const k = dayKey(m.ts || Date.now());
    if (k !== lastDay) {
      html += '<div class="date-chip">' + esc(fmtDayChip(m.ts)) + "</div>";
      lastDay = k;
    }
    const mine = m.from === "혜민 님";
    const avatar = avatarOf(m.from);
    const role = roleOf(m.from);
    html +=
      '<div class="msg' + (mine ? " mine" : "") + '">' +
      '<span class="avatar" style="background:' + esc(avatar.color) + '">' + esc(avatar.emoji) + "</span>" +
      '<div class="msg-body">' +
      '<div class="msg-meta"><span class="msg-name">' + esc(m.from) + "</span>" +
      (role ? '<span class="msg-role">' + esc(role) + "</span>" : "") +
      '<span class="msg-time">' + esc(fmtTime(m.ts || Date.now())) + "</span></div>" +
      '<div class="msg-text">' + esc(m.text) + "</div>" +
      "</div></div>";
  });
  win.innerHTML = html;

  if (nearBottom || lastMessageCount === null || list.length !== lastMessageCount) {
    scrollChatToBottom(false);
  }
  lastMessageCount = list.length;
}

function scrollChatToBottom(instant) {
  const win = $("#chatWindow");
  if (!win) return;
  win.scrollTo({ top: win.scrollHeight, behavior: instant ? "auto" : "smooth" });
}

/* ---------- 12. 렌더: 작업실 ---------- */
function renderProjectFilters() {
  const wrap = $("#projectFilters");
  if (!wrap) return;
  const present = PROJECT_STATUSES.filter((s) => Object.values(cache.projects || {}).some((p) => p.status === s));
  const options = ["전체"].concat(present);
  if (!options.includes(projectFilter)) projectFilter = "전체";
  wrap.innerHTML = options
    .map((s) => '<button type="button" class="filter-chip' + (s === projectFilter ? " active" : "") + '" data-project-filter="' + esc(s) + '">' + esc(s) + "</button>")
    .join("");
}

function renderProjects() {
  renderProjectFilters();
  const grid = $("#projectGrid");
  if (!grid) return;
  let list = Object.values(cache.projects || {}).sort((a, b) => (b.ts || 0) - (a.ts || 0));
  if (projectFilter !== "전체") list = list.filter((p) => p.status === projectFilter);

  if (!list.length) {
    grid.innerHTML = '<div class="empty-hint">아직 카드가 없어요. 새 프로젝트를 추가해 보세요.</div>';
    return;
  }

  grid.innerHTML = list
    .map((p) => {
      const link = p.link
        ? '<a href="' + esc(safeUrl(p.link)) + '" target="_blank" rel="noopener">🔗 링크 열기</a>'
        : "";
      return (
        '<article class="project-card">' +
        '<div class="project-top"><h3 class="project-title">' + esc(p.title) + '</h3>' +
        '<span class="card-badge st-' + esc(p.status) + '">' + esc(p.status) + "</span></div>" +
        (p.memo ? '<p class="project-memo">' + esc(p.memo) + "</p>" : "") +
        '<div class="project-meta">' +
        (p.owner ? '<span class="owner-chip">👤 ' + esc(p.owner) + "</span>" : "") +
        '<span>' + esc(fmtRel(p.ts)) + " 업데이트</span>" +
        '</div>' +
        (link ? '<div class="project-link">' + link + "</div>" : "") +
        '<div class="project-actions">' +
        '<button type="button" class="btn ghost tiny" data-project-edit="' + esc(p.id) + '">✏️ 편집</button>' +
        '<button type="button" class="btn ghost tiny danger" data-project-del="' + esc(p.id) + '">🗑 삭제</button>' +
        "</div></article>"
      );
    })
    .join("");
}

/* ---------- 13. 렌더: 비서현황 ---------- */
function renderAssistants() {
  const grid = $("#assistantGrid");
  if (!grid) return;
  const list = assistantList();
  if (!list.length) {
    grid.innerHTML = '<div class="empty-hint">아직 비서가 없어요. + 새 비서 추가로 첫 비서를 모셔 와요.</div>';
    return;
  }
  grid.innerHTML = list
    .map((a) => {
      const statusOptions = STATUSES.map((s) => '<option value="' + s + '"' + (s === a.status ? " selected" : "") + ">" + s + "</option>").join("");
      return (
        '<article class="assistant-card">' +
        '<div class="assistant-face" style="background:' + esc(a.color || "#f6e4cf") + '">' + esc(a.emoji || "🧸") + "</div>" +
        '<div class="assistant-body">' +
        '<div class="assistant-line"><h3 class="assistant-name">' + esc(a.name) + "</h3>" +
        '<span class="assistant-role">' + esc(a.role || "비서") + "</span>" +
        '<select class="status-pill status-' + esc(STATUSES.includes(a.status) ? a.status : "대기중") + '" data-status-id="' + esc(a.id) + '" aria-label="' + esc(a.name) + ' 상태">' + statusOptions + "</select></div>" +
        '<p class="assistant-task"><span class="task-label">현재 작업</span><span>' + esc(a.task || "아직 배정된 작업이 없어요") + "</span></p>" +
        '<p class="assistant-updated">🕒 마지막 업데이트 ' + esc(fmtRel(a.updatedAt)) + "</p>" +
        '<div class="assistant-actions">' +
        '<button type="button" class="btn ghost tiny" data-assistant-edit="' + esc(a.id) + '">✏️ 편집</button>' +
        '<button type="button" class="btn ghost tiny danger" data-assistant-del="' + esc(a.id) + '">🗑 삭제</button>' +
        "</div></div></article>"
      );
    })
    .join("");
}

/* ---------- 14. 렌더: 메모장 ---------- */
function renderMemos() {
  const grid = $("#memoGrid");
  if (!grid) return;
  const list = Object.values(cache.memos || {}).sort((a, b) => {
    if (!!b.pinned !== !!a.pinned) return b.pinned ? 1 : -1;
    return (b.ts || 0) - (a.ts || 0);
  });
  if (!list.length) {
    grid.innerHTML = '<div class="empty-hint">아직 메모가 없어요. + 메모 추가로 생각을 붙여 두세요.</div>';
    return;
  }
  grid.innerHTML = list
    .map((m) => {
      const color = MEMO_COLORS.includes(m.color) ? m.color : "pink";
      return (
        '<article class="memo color-' + color + (m.pinned ? " pinned" : "") + '">' +
        (m.pinned ? '<span class="pin-flag" aria-hidden="true">📌</span>' : "") +
        '<p class="memo-text">' + esc(m.text) + "</p>" +
        '<div class="memo-foot"><span class="memo-time">' + esc(fmtRel(m.ts)) + "</span>" +
        '<span class="memo-tools">' +
        '<button type="button" data-memo-pin="' + esc(m.id) + '" aria-label="고정 전환" title="고정">📌</button>' +
        '<button type="button" data-memo-edit="' + esc(m.id) + '" aria-label="메모 편집" title="편집">✏️</button>' +
        '<button type="button" data-memo-del="' + esc(m.id) + '" aria-label="메모 삭제" title="삭제">🗑</button>' +
        "</span></div></article>"
      );
    })
    .join("");
}

/* ---------- 14-2. 렌더: 일지 ---------- */
function renderJournals() {
  const listEl = $("#journalList");
  if (!listEl) return;
  const list = Object.values(cache.journals || {}).sort((a, b) => {
    const da = String(a.date || "");
    const db = String(b.date || "");
    if (db !== da) return db.localeCompare(da);
    return (b.ts || 0) - (a.ts || 0);
  });
  if (!list.length) {
    listEl.innerHTML = '<div class="empty">아직 기록된 일지가 없어요. 📓<br />매일 밤 11시 30분에 토르가 그날 대화를 요약해 올려 두고, + 일지 작성으로 직접 남기실 수도 있어요!</div>';
    return;
  }
  listEl.innerHTML = list
    .map((j) => {
      return (
        '<article class="journal-card">' +
        '<div class="journal-head">' +
        '<div class="journal-meta">' +
        '<span class="journal-date">' + esc(j.date || dayKey(j.ts || Date.now())) + "</span>" +
        (j.author ? '<span class="journal-author">작성: ' + esc(j.author) + "</span>" : "") +
        "</div>" +
        '<div class="journal-actions">' +
        '<button class="btn ghost tiny" type="button" data-journal-edit="' + esc(j.id) + '">✏️ 편집</button>' +
        '<button class="btn ghost tiny" type="button" data-journal-del="' + esc(j.id) + '">🗑</button>' +
        "</div></div>" +
        '<h3 class="journal-title">' + esc(j.title || "비서실 일일 요약") + "</h3>" +
        '<p class="journal-summary">' + esc(j.summary || "") + "</p>" +
        "</article>"
      );
    })
    .join("");
}

/* ---------- 15. 렌더: 할일 보드 ---------- */
function renderTasks() {
  const board = $("#taskBoard");
  if (!board) return;
  const all = Object.values(cache.tasks || {});
  board.innerHTML = TASK_COLUMNS.map((col) => {
    const items = all.filter((t) => (t.status || "todo") === col.key).sort((a, b) => (a.ts || 0) - (b.ts || 0));
    const cards = items.length
      ? items
          .map((t) => {
            const tools = [];
            if (col.key === "todo") tools.push('<button type="button" data-task-move="' + esc(t.id) + '" data-to="doing" aria-label="진행 중으로" title="진행 중으로">→</button>');
            if (col.key === "doing") {
              tools.push('<button type="button" data-task-move="' + esc(t.id) + '" data-to="todo" aria-label="할 일로" title="할 일로">←</button>');
              tools.push('<button type="button" data-task-move="' + esc(t.id) + '" data-to="done" aria-label="완료로" title="완료">✓</button>');
            }
            if (col.key === "done") tools.push('<button type="button" data-task-move="' + esc(t.id) + '" data-to="doing" aria-label="진행 중으로 되돌리기" title="되돌리기">↩</button>');
            tools.push('<button type="button" data-task-edit="' + esc(t.id) + '" aria-label="할 일 편집" title="편집">✏️</button>');
            tools.push('<button type="button" data-task-del="' + esc(t.id) + '" aria-label="할 일 삭제" title="삭제">🗑</button>');
            return (
              '<div class="task-card' + (col.key === "done" ? " task-done" : "") + '">' +
              '<p class="task-title">' + esc(t.title) + "</p>" +
              '<div class="task-foot">' +
              (t.owner ? '<span class="task-owner">👤 ' + esc(t.owner) + "</span>" : "") +
              '<span class="task-tools">' + tools.join("") + "</span>" +
              "</div></div>"
            );
          })
          .join("")
      : '<div class="empty-hint">비어 있어요</div>';

    return (
      '<section class="board-col ' + col.cls + '">' +
      '<div class="board-col-head"><span class="col-dot"></span><h3>' + col.label + "</h3>" +
      '<span class="count-badge">' + items.length + "</span>" +
      '<button type="button" class="board-add" data-task-add="' + col.key + '" aria-label="' + col.label + '에 추가">＋</button>' +
      "</div>" + cards + "</section>"
    );
  }).join("");
}

/* ---------- 16. 공용 모달 ---------- */
let modalSubmit = null;

function openForm(config) {
  const backdrop = $("#modalBackdrop");
  $("#modalTitle").textContent = config.title || "편집";
  const fieldsWrap = $("#modalFields");
  fieldsWrap.innerHTML = "";

  (config.fields || []).forEach((field) => {
    const holder = document.createElement("label");
    holder.className = "field";
    const label = document.createElement("span");
    label.className = "field-label";
    label.textContent = field.label;
    holder.appendChild(label);

    let input;
    if (field.type === "textarea") {
      input = document.createElement("textarea");
      input.rows = field.rows || 3;
    } else if (field.type === "select") {
      input = document.createElement("select");
      (field.options || []).forEach((opt) => {
        const value = typeof opt === "object" ? opt.value : opt;
        const labelText = typeof opt === "object" ? opt.label : (value === "" ? "— 선택 안 함 —" : opt);
        const o = document.createElement("option");
        o.value = value;
        o.textContent = labelText;
        input.appendChild(o);
      });
    } else if (field.type === "color") {
      input = document.createElement("input");
      input.type = "hidden";
      const row = document.createElement("div");
      row.className = "color-row";
      MEMO_COLORS.forEach((c) => {
        const dot = document.createElement("button");
        dot.type = "button";
        dot.className = "color-dot" + ((field.value || "pink") === c ? " active" : "");
        dot.style.background = MEMO_COLOR_HEX[c];
        dot.dataset.color = c;
        dot.setAttribute("aria-label", MEMO_COLOR_NAME[c] || c);
        dot.title = MEMO_COLOR_NAME[c] || c;
        dot.addEventListener("click", () => {
          input.value = c;
          Array.from(row.children).forEach((child) => child.classList.remove("active"));
          dot.classList.add("active");
        });
        row.appendChild(dot);
      });
      input.value = field.value || "pink";
      holder.appendChild(row);
      fieldsWrap.appendChild(holder);
      input.name = field.name;
      fieldsWrap.appendChild(input);
      return;
    } else {
      input = document.createElement("input");
      input.type = "text";
    }

    input.name = field.name;
    input.value = field.value == null ? "" : field.value;
    if (field.placeholder) input.placeholder = field.placeholder;
    if (field.required) input.required = true;
    if (field.maxLength) input.maxLength = field.maxLength;
    holder.appendChild(input);
    fieldsWrap.appendChild(holder);
  });

  modalSubmit = (values) => {
    if (config.onSubmit) config.onSubmit(values);
  };

  backdrop.hidden = false;
  const first = fieldsWrap.querySelector("input, textarea, select");
  if (first) setTimeout(() => first.focus(), 60);
}

function closeForm() {
  $("#modalBackdrop").hidden = true;
  modalSubmit = null;
}

function collectFormValues() {
  const values = {};
  $$("#modalFields [name]").forEach((el) => {
    values[el.name] = el.value.trim();
  });
  return values;
}

/* ---------- 17. 편집 핸들러 ---------- */
function openAssistantForm(assistant) {
  const isNew = !assistant;
  const colorOptions = [
    { value: "#f6e4cf", label: "베이지" },
    { value: "#d6ebf8", label: "하늘" },
    { value: "#e2f0dd", label: "세이지" },
    { value: "#fbdde1", label: "분홍" },
    { value: "#efe4f6", label: "라벤더" },
    { value: "#f9e9c9", label: "버터" },
  ];
  const colors = colorOptions.map((c) => c.value);
  openForm({
    title: isNew ? "새 비서 추가" : assistant.name + " 편집",
    fields: [
      { name: "name", label: "이름", value: assistant ? assistant.name : "", placeholder: "예: 인스팅트", required: true, maxLength: 20 },
      { name: "role", label: "역할", value: assistant ? assistant.role : "", placeholder: "예: 혜민 님 비서", maxLength: 30 },
      { name: "emoji", label: "캐릭터 이모지", value: assistant ? assistant.emoji : "🐣", placeholder: "예: 🐣", maxLength: 4 },
      { name: "color", label: "배경 색", type: "select", options: colorOptions, value: assistant ? assistant.color : colorOptions[0].value },
      { name: "task", label: "현재 작업 한 줄", value: assistant ? assistant.task : "", placeholder: "예: 일정 정리 중", maxLength: 80 },
    ],
    onSubmit: async (values) => {
      const payload = {
        id: assistant ? assistant.id : uid("a"),
        name: values.name || "이름 없는 비서",
        role: values.role || "비서",
        emoji: values.emoji || "🐣",
        color: values.color || colors[0],
        status: assistant ? assistant.status : "대기중",
        task: values.task || "",
        order: assistant ? assistant.order : assistantList().length + 1,
        updatedAt: Date.now(),
      };
      await dbSet("assistants", payload.id, payload);
      closeForm();
      toast(isNew ? "새 비서를 모셔 왔어요" : "비서 정보를 저장했어요");
    },
  });
}

function openProjectForm(project) {
  const isNew = !project;
  openForm({
    title: isNew ? "새 프로젝트" : "프로젝트 편집",
    fields: [
      { name: "title", label: "프로젝트 이름", value: project ? project.title : "", placeholder: "예: 연못 문파 사이트", required: true, maxLength: 60 },
      { name: "status", label: "진행 상태", type: "select", options: PROJECT_STATUSES, value: project ? project.status : "기획중" },
      { name: "owner", label: "담당 비서", type: "select", options: [""].concat(peopleNames()), value: project ? project.owner || "" : "" },
      { name: "memo", label: "메모", type: "textarea", value: project ? project.memo : "", placeholder: "무엇을 하는 프로젝트인지 적어 두세요", rows: 3, maxLength: 300 },
      { name: "link", label: "링크 (선택)", value: project ? project.link : "", placeholder: "https://", maxLength: 300 },
    ],
    onSubmit: async (values) => {
      const payload = {
        id: project ? project.id : uid("p"),
        title: values.title || "새 프로젝트",
        status: values.status || "기획중",
        owner: values.owner || "",
        memo: values.memo || "",
        link: values.link || "",
        ts: Date.now(),
      };
      await dbSet("projects", payload.id, payload);
      closeForm();
      toast("프로젝트 카드를 저장했어요");
    },
  });
}

function openMemoForm(memo) {
  const isNew = !memo;
  openForm({
    title: isNew ? "새 메모" : "메모 편집",
    fields: [
      { name: "text", label: "메모 내용", type: "textarea", value: memo ? memo.text : "", placeholder: "떠오른 생각을 적어 두세요", required: true, rows: 4, maxLength: 400 },
      { name: "color", label: "색", type: "color", value: memo ? memo.color : "pink" },
    ],
    onSubmit: async (values) => {
      const payload = {
        id: memo ? memo.id : uid("memo"),
        text: values.text || "",
        color: MEMO_COLORS.includes(values.color) ? values.color : "pink",
        pinned: memo ? !!memo.pinned : false,
        ts: memo ? memo.ts : Date.now(),
      };
      await dbSet("memos", payload.id, payload);
      closeForm();
      toast("메모를 저장했어요");
    },
  });
}

function openJournalForm(journal) {
  const isNew = !journal;
  openForm({
    title: isNew ? "새 일지 작성" : "일지 편집",
    fields: [
      { name: "date", label: "날짜 (YYYY-MM-DD)", value: journal ? journal.date : dayKey(Date.now()), placeholder: "2026-11-28", required: true, maxLength: 16 },
      { name: "title", label: "제목", value: journal ? journal.title : "", placeholder: "예: 비서실 오픈 & 역할 분담 논의", required: true, maxLength: 80 },
      { name: "author", label: "작성자", type: "select", options: peopleNames(), value: journal ? journal.author || "혜민 님" : "혜민 님" },
      { name: "summary", label: "대화 요약 / 기록", type: "textarea", value: journal ? journal.summary : "", placeholder: "그날 있었던 대화 요약과 결정된 내용을 적어 주세요", required: true, rows: 6, maxLength: 1500 },
    ],
    onSubmit: async (values) => {
      const payload = {
        id: journal ? journal.id : uid("j"),
        date: values.date || dayKey(Date.now()),
        title: values.title || "비서실 일일 요약",
        author: values.author || "혜민 님",
        summary: values.summary || "",
        ts: journal ? journal.ts : Date.now(),
      };
      await dbSet("journals", payload.id, payload);
      closeForm();
      toast("일지를 저장했어요");
    },
  });
}

function openTaskForm(task, presetStatus) {
  const isNew = !task;
  openForm({
    title: isNew ? "새 할 일" : "할 일 편집",
    fields: [
      { name: "title", label: "할 일", value: task ? task.title : "", placeholder: "예: Firebase 대시보드 만들기", required: true, maxLength: 120 },
      { name: "owner", label: "담당", type: "select", options: [""].concat(peopleNames()), value: task ? task.owner || "" : "" },
      { name: "status", label: "상태", type: "select", options: TASK_COLUMNS.map((c) => ({ value: c.key, label: c.label })), value: task ? task.status || "todo" : presetStatus || "todo" },
    ],
    onSubmit: async (values) => {
      const payload = {
        id: task ? task.id : uid("t"),
        title: values.title || "새 할 일",
        owner: values.owner || "",
        status: values.status || "todo",
        ts: task ? task.ts : Date.now(),
      };
      await dbSet("tasks", payload.id, payload);
      closeForm();
      toast("할 일을 저장했어요");
    },
  });
}

/* ---------- 18. 이벤트 ---------- */
function bindEvents() {
  // 탭
  $$(".tab").forEach((btn) => btn.addEventListener("click", () => switchTab(btn.dataset.tab)));
  $$("[data-goto]").forEach((btn) =>
    btn.addEventListener("click", () => {
      if (btn.dataset.channel) setChannel(btn.dataset.channel, true);
      switchTab(btn.dataset.goto);
    })
  );

  // 움직임 토글
  const motionBtn = $("#motionToggle");
  if (motionBtn) {
    motionBtn.addEventListener("click", () => {
      motionOn = !motionOn;
      localStorage.setItem(LS_MOTION, motionOn ? "on" : "off");
      renderHero();
    });
  }

  // 채팅
  const chatForm = $("#chatForm");
  if (chatForm) {
    chatForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const input = $("#chatInput");
      const text = (input.value || "").trim();
      if (!text) return;
      input.value = "";
      const id = await dbPush("messages", { from: chatFromValue, text, ts: Date.now(), channel: activeChannel });
      if (!id) toast("메시지를 보내지 못했어요");
      scrollChatToBottom(false);
    });
  }

  const channelBar = $("#channelBar");
  if (channelBar) {
    channelBar.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-channel-key]");
      if (!btn) return;
      setChannel(btn.dataset.channelKey, true);
    });
  }

  const senderChips = $("#senderChips");
  if (senderChips) {
    senderChips.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-sender]");
      if (!btn) return;
      chatFromValue = btn.dataset.sender;
      renderChatFrom();
    });
  }

  const mentionChips = $("#mentionChips");
  if (mentionChips) {
    mentionChips.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-mention]");
      if (!btn) return;
      insertMention(btn.dataset.mention);
    });
  }

  // 안건 추가 / 삭제
  const addAgenda = $("#addAgenda");
  if (addAgenda) {
    addAgenda.addEventListener("click", () => {
      openForm({
        title: "안건 핀 꽂기",
        fields: [{ name: "text", label: "안건", value: "", placeholder: "예: 다음 주 나들이 일정 정하기", required: true, maxLength: 80 }],
        onSubmit: async (values) => {
          if (!values.text) return;
          const id = uid("g");
          await dbSet("agenda", id, { id, text: values.text, ts: Date.now() });
          closeForm();
          toast("안건을 고정했어요");
        },
      });
    });
  }
  const agendaList = $("#agendaList");
  if (agendaList) {
    agendaList.addEventListener("click", async (event) => {
      const btn = event.target.closest("[data-agenda-remove]");
      if (!btn) return;
      await dbRemove("agenda", btn.dataset.agendaRemove);
    });
  }

  // 비서
  const addAssistant = $("#addAssistant");
  if (addAssistant) addAssistant.addEventListener("click", () => openAssistantForm(null));

  const assistantGrid = $("#assistantGrid");
  if (assistantGrid) {
    assistantGrid.addEventListener("click", async (event) => {
      const edit = event.target.closest("[data-assistant-edit]");
      if (edit) {
        const found = cache.assistants[edit.dataset.assistantEdit];
        if (found) openAssistantForm(found);
        return;
      }
      const del = event.target.closest("[data-assistant-del]");
      if (del) {
        const found = cache.assistants[del.dataset.assistantDel];
        if (found && confirm("‘" + found.name + "’ 님을 명단에서 뺄까요?")) {
          await dbRemove("assistants", found.id);
          toast("비서를 명단에서 뺐어요");
        }
      }
    });
    assistantGrid.addEventListener("change", async (event) => {
      const sel = event.target.closest("[data-status-id]");
      if (!sel) return;
      await dbUpdate("assistants", sel.dataset.statusId, { status: sel.value, updatedAt: Date.now() });
      toast("상태를 ‘" + sel.value + "’" + josa(sel.value, "으로", "로") + " 바꿨어요");
    });
  }

  // 프로젝트
  const addProject = $("#addProject");
  if (addProject) addProject.addEventListener("click", () => openProjectForm(null));
  const projectGrid = $("#projectGrid");
  if (projectGrid) {
    projectGrid.addEventListener("click", async (event) => {
      const edit = event.target.closest("[data-project-edit]");
      if (edit) {
        const found = cache.projects[edit.dataset.projectEdit];
        if (found) openProjectForm(found);
        return;
      }
      const del = event.target.closest("[data-project-del]");
      if (del) {
        const found = cache.projects[del.dataset.projectDel];
        if (found && confirm("‘" + found.title + "’ 카드를 삭제할까요?")) {
          await dbRemove("projects", found.id);
          toast("카드를 삭제했어요");
        }
      }
    });
  }
  const filters = $("#projectFilters");
  if (filters) {
    filters.addEventListener("click", (event) => {
      const chip = event.target.closest("[data-project-filter]");
      if (!chip) return;
      projectFilter = chip.dataset.projectFilter;
      renderProjects();
    });
  }

  // 메모
  const addMemo = $("#addMemo");
  if (addMemo) addMemo.addEventListener("click", () => openMemoForm(null));

  // 일지
  const addJournal = $("#addJournal");
  if (addJournal) addJournal.addEventListener("click", () => openJournalForm(null));
  const journalList = $("#journalList");
  if (journalList) {
    journalList.addEventListener("click", async (event) => {
      const edit = event.target.closest("[data-journal-edit]");
      if (edit) {
        const found = cache.journals[edit.dataset.journalEdit];
        if (found) openJournalForm(found);
        return;
      }
      const del = event.target.closest("[data-journal-del]");
      if (del) {
        const found = cache.journals[del.dataset.journalDel];
        if (found && confirm((found.date || "") + " 일지를 삭제할까요?")) await dbRemove("journals", found.id);
      }
    });
  }
  const memoGrid = $("#memoGrid");
  if (memoGrid) {
    memoGrid.addEventListener("click", async (event) => {
      const pin = event.target.closest("[data-memo-pin]");
      if (pin) {
        const found = cache.memos[pin.dataset.memoPin];
        if (found) await dbUpdate("memos", found.id, { pinned: !found.pinned });
        return;
      }
      const edit = event.target.closest("[data-memo-edit]");
      if (edit) {
        const found = cache.memos[edit.dataset.memoEdit];
        if (found) openMemoForm(found);
        return;
      }
      const del = event.target.closest("[data-memo-del]");
      if (del) {
        const found = cache.memos[del.dataset.memoDel];
        if (found && confirm("이 메모를 지울까요?")) {
          await dbRemove("memos", found.id);
          toast("메모를 지웠어요");
        }
      }
    });
  }

  // 할일
  const addTask = $("#addTask");
  if (addTask) addTask.addEventListener("click", () => openTaskForm(null, "todo"));
  const board = $("#taskBoard");
  if (board) {
    board.addEventListener("click", async (event) => {
      const add = event.target.closest("[data-task-add]");
      if (add) {
        openTaskForm(null, add.dataset.taskAdd);
        return;
      }
      const move = event.target.closest("[data-task-move]");
      if (move) {
        await dbUpdate("tasks", move.dataset.taskMove, { status: move.dataset.to });
        return;
      }
      const edit = event.target.closest("[data-task-edit]");
      if (edit) {
        const found = cache.tasks[edit.dataset.taskEdit];
        if (found) openTaskForm(found);
        return;
      }
      const del = event.target.closest("[data-task-del]");
      if (del) {
        const found = cache.tasks[del.dataset.taskDel];
        if (found && confirm("이 할 일을 삭제할까요?")) {
          await dbRemove("tasks", found.id);
          toast("할 일을 삭제했어요");
        }
      }
    });
  }

  // 공용 모달
  $("#modalClose").addEventListener("click", closeForm);
  $("#modalCancel").addEventListener("click", closeForm);
  $("#modalBackdrop").addEventListener("click", (event) => {
    if (event.target === $("#modalBackdrop")) closeForm();
  });
  $("#modalForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const values = collectFormValues();
    if (modalSubmit) modalSubmit(values);
  });

  // DB 모달
  $("#dbBtn").addEventListener("click", openDbModal);
  $("#dbClose").addEventListener("click", () => { $("#dbBackdrop").hidden = true; });
  $("#dbBackdrop").addEventListener("click", (event) => {
    if (event.target === $("#dbBackdrop")) $("#dbBackdrop").hidden = true;
  });
  $("#dbConnect").addEventListener("click", handleDbConnect);
  $("#dbLocal").addEventListener("click", async () => {
    $("#dbBackdrop").hidden = true;
    await goLocalMode(false);
  });

  const profileBtn = $("#profileBtn");
  if (profileBtn) profileBtn.addEventListener("click", openProfileModal);
  const profileClose = $("#profileClose");
  if (profileClose) profileClose.addEventListener("click", () => { $("#profileBackdrop").hidden = true; });
  const profileBackdrop = $("#profileBackdrop");
  if (profileBackdrop) {
    profileBackdrop.addEventListener("click", (event) => {
      if (event.target === profileBackdrop) profileBackdrop.hidden = true;
    });
  }
  $$("[data-pick-profile]").forEach((btn) => {
    btn.addEventListener("click", () => {
      setActiveProfile(btn.dataset.pickProfile, { save: true });
      $("#profileBackdrop").hidden = true;
      toast(activeProfile + "으로 고정했어요");
    });
  });

  const logoutBtn = $("#logoutBtn");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      $("#profileBackdrop").hidden = true;
      if (fb.auth && fb.authMod) {
        await fb.authMod.signOut(fb.auth);
        toast("로그아웃했어요");
      } else {
        showAuthGate();
      }
    });
  }

  $$("[data-auth-who]").forEach((btn) => {
    btn.addEventListener("click", () => {
      authWhoValue = btn.dataset.authWho;
      $$("[data-auth-who]").forEach((b) => b.classList.toggle("active", b.dataset.authWho === authWhoValue));
    });
  });

  const authForm = $("#authForm");
  if (authForm) {
    authForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const pw = ($("#authPassword").value || "").trim();
      const errEl = $("#authErr");
      const btn = $("#authSubmit");
      errEl.hidden = true;
      if (!fb.auth || !fb.authMod) {
        errEl.textContent = "Firebase 연결을 준비 중이에요. 잠시 후 다시 시도해 주세요.";
        errEl.hidden = false;
        return;
      }
      const email = PROFILE_EMAILS[authWhoValue] || PROFILE_EMAILS["혜민 님"];
      btn.disabled = true;
      btn.textContent = "확인 중...";
      try {
        await fb.authMod.signInWithEmailAndPassword(fb.auth, email, pw);
        $("#authPassword").value = "";
        setActiveProfile(authWhoValue, { save: true });
      } catch (err) {
        const code = (err && err.code) || "";
        if (code === "auth/wrong-password" || code === "auth/invalid-credential") {
          errEl.textContent = "비밀번호가 맞지 않아요. 다시 확인해 주세요.";
        } else if (code === "auth/user-not-found") {
          errEl.textContent = "아직 등록되지 않은 계정이에요.";
        } else {
          errEl.textContent = "로그인에 실패했어요: " + (err.message || code);
        }
        errEl.hidden = false;
      } finally {
        btn.disabled = false;
        btn.textContent = "들어가기";
      }
    });
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (!$("#modalBackdrop").hidden) closeForm();
      if (!$("#dbBackdrop").hidden) $("#dbBackdrop").hidden = true;
      if ($("#profileBackdrop") && !$("#profileBackdrop").hidden) $("#profileBackdrop").hidden = true;
    }
  });

  // 다른 탭에서 저장하면 로컬 모드에서도 새로 고침
  window.addEventListener("storage", (event) => {
    if (event.key !== LS_KEY || mode !== "local") return;
    const data = readLocalAll();
    COLLECTIONS.forEach((col) => {
      cache[col] = data[col] || {};
      emit(col);
    });
  });

  window.addEventListener("hashchange", () => switchTab((location.hash || "#map").slice(1)));
}

/* ---------- 19. DB 모달 동작 ---------- */
function showAuthGate() {
  const gate = $("#authGate");
  if (!gate) return;
  if ($("#profileBackdrop")) $("#profileBackdrop").hidden = true;
  authWhoValue = activeProfile || "혜민 님";
  $$("[data-auth-who]").forEach((b) => b.classList.toggle("active", b.dataset.authWho === authWhoValue));
  if ($("#authErr")) $("#authErr").hidden = true;
  gate.hidden = false;
}

function hideAuthGate() {
  const gate = $("#authGate");
  if (gate) gate.hidden = true;
}

function setActiveProfile(name, { save = true } = {}) {
  const valid = name === "준형 님" ? "준형 님" : "혜민 님";
  activeProfile = valid;
  chatFromValue = valid;
  if (save) {
    try { localStorage.setItem(LS_PROFILE, valid); } catch (err) { /* noop */ }
  }
  const btn = $("#profileBtn");
  if (btn) btn.textContent = (valid === "준형 님" ? "🌟 " : "👑 ") + valid;
  const sub = $("#brandSub");
  if (sub) sub.innerHTML = '<span class="live-dot"></span>' + esc(valid) + " 접속중";
  $$("[data-pick-profile]").forEach((el) => {
    el.classList.toggle("active", el.dataset.pickProfile === valid);
  });
  renderChatFrom();
}

function openProfileModal() {
  const bd = $("#profileBackdrop");
  if (!bd) return;
  $$("[data-pick-profile]").forEach((el) => {
    el.classList.toggle("active", el.dataset.pickProfile === activeProfile);
  });
  bd.hidden = false;
}

function openDbModal() {
  $("#dbError").hidden = true;
  const saved = (function () {
    try { return JSON.parse(localStorage.getItem(LS_CFG) || "null"); } catch (err) { return null; }
  })();
  const base = saved || (DEFAULT_FIREBASE_CONFIG.projectId ? DEFAULT_FIREBASE_CONFIG : null);
  if (base) {
    $("#dbUrl").value = base.databaseURL || "";
    $("#dbApiKey").value = base.apiKey || "";
    $("#dbProjectId").value = base.projectId || "";
    $("#dbAuthDomain").value = base.authDomain || "";
    $("#dbJson").value = JSON.stringify({
      apiKey: base.apiKey || "",
      authDomain: base.authDomain || "",
      databaseURL: base.databaseURL || "",
      projectId: base.projectId || "",
      messagingSenderId: base.messagingSenderId || "",
      appId: base.appId || "",
    }, null, 2);
  }
  setConnState(mode === "firebase" ? "firebase" : "local");
  $("#dbBackdrop").hidden = false;
}

function configFromForm() {
  let cfg = {};
  const jsonText = $("#dbJson").value.trim();
  if (jsonText) cfg = Object.assign({}, parseConfig(jsonText));

  const fieldUrl = $("#dbUrl").value.trim();
  if (fieldUrl) cfg.databaseURL = fieldUrl.replace(/\/+$/, "").trim();
  const apiKey = $("#dbApiKey").value.trim();
  const projectId = $("#dbProjectId").value.trim();
  const authDomain = $("#dbAuthDomain").value.trim();
  if (apiKey) cfg.apiKey = apiKey;
  if (projectId) cfg.projectId = projectId;
  if (authDomain) cfg.authDomain = authDomain;

  if (!cfg.databaseURL) throw new Error("databaseURL이 비어 있어요. Firebase 콘솔 → Realtime Database의 주소를 넣어 주세요.");
  return cfg;
}

async function handleDbConnect() {
  const errBox = $("#dbError");
  errBox.hidden = true;
  const btn = $("#dbConnect");
  btn.disabled = true;
  btn.textContent = "연결하는 중…";
  try {
    const cfg = configFromForm();
    if (!cfg.databaseURL) throw new Error("databaseURL이 없어요. JSON이나 주소를 확인해 주세요.");
    await connectFirebase(cfg);
    $("#dbBackdrop").hidden = true;
    toast("Firebase 실시간 연결 완료 ✨");
  } catch (err) {
    errBox.hidden = false;
    errBox.textContent = (err && err.message) ? err.message : "연결하지 못했어요. 설정을 다시 확인해 주세요.";
  } finally {
    btn.disabled = false;
    btn.textContent = "연결하기";
  }
}

/* ---------- 20. 시작 ---------- */
function registerRenderers() {
  const all = () => {
    renderHero();
    renderMapAssistants();
    renderSummary();
    renderChatFrom();
    renderChat();
    renderAgenda();
    renderProjects();
    renderAssistants();
    renderMemos();
    renderTasks();
    renderJournals();
  };
  COLLECTIONS.forEach((col) => renderSubs[col].push(all));
}

async function boot() {
  registerRenderers();
  bindEvents();
  initLocal();
  updateModeUI();
  if (activeProfile) {
    setActiveProfile(activeProfile, { save: false });
  }

  const initialTab = (location.hash || "#map").slice(1);
  switchTab(initialTab);

  const cfg = resolveBootConfig();
  if (cfg && cfg.databaseURL) {
    try {
      await connectFirebase(cfg, { save: false });
    } catch (err) {
      console.warn("저장된 Firebase 설정으로 연결하지 못했어요", err);
      setConnState("local");
      toast("저장된 Firebase 설정으로 연결하지 못해 로컬 모드로 열었어요");
    }
  }
}

boot();

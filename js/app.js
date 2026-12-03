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
const LS_VIEW = "yeoreum-office-meeting-view";
const LS_DEBATE = "yeoreum-office-debate-open";
const LS_DM = "yeoreum-office-dm-room";
const LS_WORK_SUB = "yeoreum-office-work-sub";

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
const TASK_COLUMNS = [
  { key: "todo", label: "할 일", cls: "col-todo" },
  { key: "doing", label: "진행 중", cls: "col-doing" },
  { key: "done", label: "완료", cls: "col-done" },
];
const AVATAR_FALLBACK = {
  "혜민 님": { emoji: "👑", color: "#fde3e7", role: "여름이네 대표" },
  "준형 님": { emoji: "🌟", color: "#d6ebf8", role: "공동 운영" },
};
// 회의실 탭 안의 하위 채널 — 순서: 지휘 / 회의실 / 라운지 / 토론 / 1:1 대화
// 지휘(director)는 채팅이 아니라 규칙 보드(rules)로 보여 줘요.
const CHANNELS = [
  { key: "director", name: "지휘", emoji: "🎯", rules: true },
  { key: "meeting", name: "회의실", emoji: "🏛️" },
  { key: "lounge", name: "라운지", emoji: "☕" },
];
const RULES_CHANNEL = "director";
const RULE_SCOPES = ["공통 규칙", "혜민 님 규칙", "준형 님 규칙"];
const RULE_SCOPE_CLS = { "공통 규칙": "common", "혜민 님 규칙": "hyemin", "준형 님 규칙": "jun" };
const DEBATE_KEY = "debate";
const DM_VIEW = "dm";
const DEBATE_STEPS = [
  { key: 1, label: "1단 · 각자 따로" },
  { key: 2, label: "2단 · 서로 질문과 반론" },
  { key: 3, label: "3단 · 결과" },
];
const DEBATE_ALL = "@모두";

/* ---------- 1. 상태 ---------- */
// projects · memos는 화면에서 뺐어요(공용 메모장 탭 제거 · 작업실의 옛 프로젝트 보드 제거).
// DB에 남아 있는 예전 데이터는 그대로 두고, 새로 구독하지도 않아요.
const COLLECTIONS = ["meta", "assistants", "messages", "agenda", "rules", "tasks", "journals", "debates", "dmRooms", "dm", "worklogs"];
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
let debateMode = localStorage.getItem(LS_VIEW) === DEBATE_KEY;
let dmMode = localStorage.getItem(LS_VIEW) === DM_VIEW;
let activeDmRoomId = localStorage.getItem(LS_DM) || "";
let dmEnsureTimer = null;
const dmEnsuredRooms = new Set();
let dmLastCount = null;
let activeDebateId = localStorage.getItem(LS_DEBATE) || "";
let debateOpenAt = 0;
const autoRevealTried = new Set();
let workSub = localStorage.getItem(LS_WORK_SUB) === "journals" ? "journals" : "tasks";
let assistSub = "roster";
let motionOn = localStorage.getItem(LS_MOTION) !== "off";
let lastMessageCount = null;

// messages는 전체를 다 받지 않고 최근 창(window)만 구독해요.
// (전체 1,100건 이상 · 약 1.8MB를 LTE에서 통째로 받으면 첫 화면이 몇 초씩 멈춰요)
const MSG_PAGE = 100;          // '이전 대화 더 보기' 한 번에 늘리는 개수
let msgLimit = MSG_PAGE;       // 지금 구독 중인 최근 메시지 개수
let msgUnsub = null;           // messages 구독 해제 함수
let msgBootPending = false;    // Firebase 첫 스냅샷 전 로딩 안내
let msgBootTimer = null;       // 로딩이 영영 안 끝나는 일을 막는 안전장치
let msgLoadError = false;      // 첫 대화를 불러오지 못함
let msgMoreLoading = false;    // 이전 대화를 더 불러오는 중
let msgMoreDone = false;       // 더 불러올 이전 대화가 없음
let msgMorePending = false;    // 이전 대화를 붙이는 동안 자동 스크롤 잠금
let msgKeepFromBottom = null;  // 이전 대화를 붙일 때 스크롤 위치 유지용
let msgGen = 0;                // 구독 세대 — 끊은 구독의 늦은 응답을 버리는 데 씨요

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
// 메시지 ts는 숫자(ms)가 기본이지만, REST로 쓴 글 중에는 ISO 문자열 ts도 있습니다.
// 정렬·표시가 깨지지 않게 숫자로 맞춰 줘요.
function tsNum(v) {
  if (typeof v === "number" && isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number(v);
    if (isFinite(n) && n > 0) return n;
    const parsed = Date.parse(v);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return 0;
}
// 발신자 이름은 from이 정식이지만, REST로 올린 글 중에는 sender/senderName만 있는 경우가 있어요.
// 그대로 두면 화면에 '익명'이나 '?'로 뜨기 때문에 한곳에서 받아 줍니다.
function fromName(obj, fallback = "익명") {
  if (!obj || typeof obj !== "object") return fallback;
  const name = obj.from || obj.sender || obj.senderName;
  const text = String(name == null ? "" : name).trim();
  if (!text) return fallback;
  const byId = (cache.assistants && cache.assistants[text]) || null;
  return byId && byId.name ? byId.name : text;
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
  checkAutoReveal();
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

// 문서 안의 하위 경로(예: debates/{id}/phase1/{key})에 값 하나를 써 넣어요.
async function dbSetChild(col, id, childPath, value) {
  if (mode === "firebase" && fb.mod) {
    await fb.mod.set(fb.mod.ref(fb.db, NS + "/" + col + "/" + id + "/" + childPath), value);
    return;
  }
  const data = readLocalAll();
  const cur = (data[col] && data[col][id]) || {};
  const parts = String(childPath).split("/");
  let node = cur;
  parts.slice(0, -1).forEach((p) => {
    if (!node[p] || typeof node[p] !== "object") node[p] = {};
    node = node[p];
  });
  node[parts[parts.length - 1]] = value;
  if (!data[col]) data[col] = {};
  data[col][id] = cur;
  writeLocalAll(data);
  cache[col] = Object.assign({}, cache[col], { [id]: cur });
  emit(col);
}

// 문서 안의 하위 경로에 push ID로 한 줄을 덧붙여요.
async function dbPushChild(col, id, childPath, payload) {
  if (mode === "firebase" && fb.mod) {
    const ref = fb.mod.push(fb.mod.ref(fb.db, NS + "/" + col + "/" + id + "/" + childPath));
    await fb.mod.set(ref, Object.assign({}, payload, { id: ref.key }));
    return ref.key;
  }
  const key = uid("p");
  await dbSetChild(col, id, childPath + "/" + key, Object.assign({}, payload, { id: key }));
  return key;
}

// NS 아래 임의의 컬렉션 경로(예: dm/{roomId})에 push ID로 한 줄을 덧붙여요.
// 1:1 대화는 방(roomId) 단위 노드에 메시지를 쌓기 때문에 컬렉션/문서 2단 구조로는 부족해요.
function setLocalPath(root, path, value) {
  const parts = String(path).split("/").filter(Boolean);
  if (!parts.length) return;
  let node = root;
  parts.slice(0, -1).forEach((p) => {
    if (!node[p] || typeof node[p] !== "object") node[p] = {};
    node = node[p];
  });
  node[parts[parts.length - 1]] = value;
}

function removeLocalPath(root, path) {
  const parts = String(path).split("/").filter(Boolean);
  if (!parts.length) return;
  let node = root;
  for (let i = 0; i < parts.length - 1; i += 1) {
    node = node[parts[i]];
    if (!node || typeof node !== "object") return;
  }
  delete node[parts[parts.length - 1]];
}

function refreshLocalCollection(col) {
  const data = readLocalAll();
  cache[col] = data[col] || {};
  emit(col);
}

async function dbPushAt(nodePath, payload) {
  if (mode === "firebase" && fb.mod) {
    const ref = fb.mod.push(fb.mod.ref(fb.db, NS + "/" + nodePath));
    await fb.mod.set(ref, Object.assign({}, payload, { id: ref.key }));
    return ref.key;
  }
  const data = readLocalAll();
  const key = uid("dm");
  setLocalPath(data, nodePath + "/" + key, Object.assign({}, payload, { id: key }));
  writeLocalAll(data);
  refreshLocalCollection(String(nodePath).split("/")[0]);
  return key;
}

async function dbRemoveAt(nodePath) {
  if (mode === "firebase" && fb.mod) {
    await fb.mod.remove(fb.mod.ref(fb.db, NS + "/" + nodePath));
    return;
  }
  const data = readLocalAll();
  removeLocalPath(data, nodePath);
  writeLocalAll(data);
  refreshLocalCollection(String(nodePath).split("/")[0]);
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
    worklogs: {},
// 시드 메시지에 채널 지정(회의실)
    messages: {
      "m-welcome": { id: "m-welcome", channel: "meeting", from: "토르", text: "여름이네 비서실 문 열었어요! 🌷 필요한 건 언제든 말씀해 주세요.", ts: t - 52 * 60000 },
      "m-welcome-2": { id: "m-welcome-2", channel: "meeting", from: "준형님 비서", text: "연못 사이트 포인트 상점 초안 정리해서 작업실에 올려 둘게요.", ts: t - 38 * 60000 },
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
  msgGen += 1;
  if (msgUnsub) { try { msgUnsub(); } catch (err) { /* noop */ } msgUnsub = null; }
}

/* ---------- 5-1. messages 최근 창 구독 ---------- */
function beginMsgBoot() {
  msgBootPending = true;
  msgLoadError = false;
  clearTimeout(msgBootTimer);
  // 첫 스냅샷이 끝내 오지 않아도 로딩 화면에 갇히지 않게 해요.
  msgBootTimer = setTimeout(() => {
    msgBootTimer = null;
    if (!msgBootPending) return;
    msgBootPending = false;
    msgLoadError = true;
    renderChat();
  }, 20000);
}

function endMsgBoot(ok) {
  clearTimeout(msgBootTimer);
  msgBootTimer = null;
  msgBootPending = false;
  if (!ok) msgLoadError = true;
}

// 전체 messages 대신 최근 msgLimit건만 받아요. 정렬 기준은 키가 아니라 ts예요.
// (RTDB 푸시 키는 '-P…'로 시작해 키 순서가 시간 순서와 달라요. orderByKey를 쓰면
//  'm-welcome' 같은 초기 글이 맨 뒤로 밀려요.)
// 규칙의 yeoreum-office/messages에 ".indexOn": ["ts"]가 있어야 서버가 이 쿼리를
// 직접 처리해요. 인덱스가 없으면 SDK가 전체를 내려받아 클라이언트에서 거릅니다.
function subscribeMessages() {
  if (mode !== "firebase" || !fb.mod || !fb.db) return;
  msgGen += 1;
  const gen = msgGen;
  if (msgUnsub) { try { msgUnsub(); } catch (err) { /* noop */ } msgUnsub = null; }
  msgMoreLoading = true;
  const colRef = fb.mod.ref(fb.db, NS + "/messages");
  const q = fb.mod.query(colRef, fb.mod.orderByChild("ts"), fb.mod.limitToLast(msgLimit));
  msgUnsub = fb.mod.onValue(
    q,
    (snap) => {
      // 더 넓은 창으로 다시 구독한 뒤 예전 구독의 응답이 늦게 오면 버려요.
      if (gen !== msgGen) return;
      const val = snap.val() || {};      const count = Object.keys(val).length;
      cache.messages = val;
      msgMoreLoading = false;
      msgMorePending = false;
      msgMoreDone = count < msgLimit;
      msgLoadError = false;
      endMsgBoot(true);
      setConnState("firebase");
      emit("messages");
      renderHero();
    },
    (err) => {
      if (gen !== msgGen) return;
      console.warn("messages 읽기 오류", err);
      msgMoreLoading = false;
      msgMorePending = false;
      endMsgBoot(false);
      setConnState("error");
      renderChat();
      toast("대화를 불러오지 못했어요 — Firebase 권한(규칙)을 확인해 주세요");
    }
  );
}

function loadMoreMessages() {
  if (mode !== "firebase" || msgMoreLoading || msgMoreDone) return;
  const win = $("#chatWindow");
  if (win) msgKeepFromBottom = win.scrollHeight - win.scrollTop;
  msgMorePending = true;
  msgMoreLoading = true;
  msgLimit += MSG_PAGE;
  renderChat();
  subscribeMessages();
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
  msgLimit = MSG_PAGE;
  msgMoreDone = false;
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
      // 로그인했을 때는 대화가 도착할 때까지 로딩 안내를 보여 즐어요.
      if (!Object.keys(cache.messages || {}).length) beginMsgBoot();
      // 초기 시드 확인은 구독을 막지 않고 뒤에서 진행해요.
      // (기다리면 LTE에서 왕복 한 번이 그대로 첫 화면 지연이 됩니다.)
      seedFirebaseIfEmpty().catch((err) => console.warn("초기 데이터 확인 실패", err));
      COLLECTIONS.forEach((col) => {
        if (col === "messages") return; // messages는 최근 창만 따로 구독해요
        const colRef = dbMod.ref(db, NS + "/" + col);
        const off = dbMod.onValue(
          colRef,
          (snap) => {
            cache[col] = snap.val() || {};
            setConnState(msgBootPending ? "connecting" : "firebase");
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
      subscribeMessages();
      const connOff = dbMod.onValue(dbMod.ref(db, ".info/connected"), (snap) => {
        if (!snap.val()) { setConnState("connecting"); return; }
        // 첫 대화 스냅샷이 오기 전에는 '실시간 연결'보다 '연결 중'이 사실에 가까워요.
        setConnState(msgBootPending ? "connecting" : "firebase");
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
        msgMoreLoading = false;
        msgMorePending = false;
        endMsgBoot(false);
        renderChat();
        renderHero();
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
  const order = ["assistants", "tasks", "agenda", "messages"];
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
  msgLimit = MSG_PAGE;
  msgMoreLoading = false;
  msgMoreDone = false;
  msgMorePending = false;
  msgLoadError = false;
  clearTimeout(msgBootTimer);
  msgBootTimer = null;
  msgBootPending = false;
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
  return assistantList().find((a) => a.name === name || a.id === name) || null;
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
// 지휘(director) 채널은 채팅 대신 규칙 보드를 보여 줘요.
function rulesActive() {
  return !debateMode && !dmMode && activeChannel === RULES_CHANNEL;
}
function setChannel(key, render) {
  if (key === DM_VIEW) {
    dmMode = true;
    debateMode = false;
    lastMessageCount = null;
    // 1:1 대화는 사람이 말을 거는 방이라 발신을 접속 프로필로 맞춰 둬요.
    chatFromValue = activeProfile || "혜민 님";
  } else if (key === DEBATE_KEY) {
    debateMode = true;
    dmMode = false;
  } else {
    if (!CHANNELS.some((c) => c.key === key)) return;
    activeChannel = key;
    debateMode = false;
    dmMode = false;
    lastMessageCount = null;
  }
  if (dmMode) {
    try { localStorage.setItem(LS_VIEW, DM_VIEW); } catch (err) { /* noop */ }
  } else if (debateMode) {
    try { localStorage.setItem(LS_VIEW, DEBATE_KEY); } catch (err) { /* noop */ }
  } else {
    try {
      localStorage.setItem("yeoreum-office-channel", activeChannel);
      localStorage.setItem(LS_VIEW, "chat");
    } catch (err) { /* noop */ }
  }
  if (render) {
    renderChatFrom();
    renderDm();
    renderChat();
    renderDebate(true);
    renderRules();
  }
}
function activeCount() {
  return assistantList().filter((a) => a.status !== "휴식중").length;
}
function standbyCount() {
  return assistantList().filter((a) => a.status === "대기중").length;
}

/* ---------- 9. 탭 ---------- */
// 상단 탭은 4개 — 오피스 맵 / 비서현황 / 회의실 / 작업실
const TABS = ["map", "assistants", "meeting", "work"];

function currentTab() {
  const active = $(".panel.active");
  return active ? String(active.id || "").replace("panel-", "") : "";
}

function switchTab(tab, sub) {
  if (!TABS.includes(tab)) tab = "map";
  const from = currentTab();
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
  // 작업실로 들어올 때는 할일 보드를 먼저 보여 줘요. (이미 작업실 안이면 보던 하위 탭 유지)
  if (tab === "work") switchWorkSub(sub || (from === "work" ? workSub : "tasks"));
  // 비서현황도 하위 탭 2개 — 비서명단(기본) / 오늘의 비서
  if (tab === "assistants") switchAssistSub(sub || (from === "assistants" ? assistSub : "roster"));
  if (tab === "meeting") {
    renderRules();
    scrollChatToBottom(true);
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// 작업실 하위 탭 — 할일 보드(기본) / 일지
function switchWorkSub(sub, options = {}) {
  workSub = sub === "journals" ? "journals" : "tasks";
  $$("[data-work-sub]").forEach((btn) => {
    const on = btn.dataset.workSub === workSub;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-selected", on ? "true" : "false");
  });
  const tasksView = $("#workViewTasks");
  const journalsView = $("#workViewJournals");
  if (tasksView) tasksView.hidden = workSub !== "tasks";
  if (journalsView) journalsView.hidden = workSub !== "journals";
  if (options.save !== false) {
    try { localStorage.setItem(LS_WORK_SUB, workSub); } catch (err) { /* noop */ }
  }
}

// 비서현황 하위 탭 — 비서명단(기본) / 오늘의 비서(이달의 일한 시간 순위)
function switchAssistSub(sub) {
  assistSub = sub === "today" ? "today" : "roster";
  $$("[data-assist-sub]").forEach((btn) => {
    const on = btn.dataset.assistSub === assistSub;
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-selected", on ? "true" : "false");
  });
  const rosterView = $("#assistViewRoster");
  const todayView = $("#assistViewToday");
  if (rosterView) rosterView.hidden = assistSub !== "roster";
  if (todayView) todayView.hidden = assistSub !== "today";
  if (assistSub === "today") renderWorkRank();
}

/* ---------- 10. 렌더: 오피스 맵 ---------- */
// 오피스 맵에 사는 비서 6명 — 스프라이트 · 말불선 색 · 자리(발끝 기준 %) · 하는 말
const MAP_CHARS = [
  {
    id: "tor", name: "토르", img: "assets/chars/tor.png",
    bubble: "#FFE0EA", ink: "#A2556E", bxm: -18,
    spots: [[21, 51], [24, 52], [28, 50]],
    roam: [[70, 64]],
    lines: ["열일 중!", "검수 완료~", "확인할게요!", "정리 중이에요", "보고서 쓰는 중"],
  },
  {
    id: "muse", name: "뮤즈", img: "assets/chars/muse.png",
    bubble: "#ECE0FA", ink: "#7B5AA6", bxm: 20,
    spots: [[66, 56], [63, 58], [68, 57]],
    roam: [[62, 68]],
    lines: ["초안 쓰는 중 ✍️", "디자인 다듬는 중", "커피 한 잔 ☕", "확인할게요!"],
  },
  {
    id: "stark", name: "스타크", img: "assets/chars/stark.png",
    bubble: "#DCEBFB", ink: "#4C6E96", bxm: 8,
    spots: [[38, 70], [36, 71], [40, 68]],
    roam: [[31, 49]],
    lines: ["코드 올렸어요", "빌드 돌리는 중", "버그 잡는 중", "잠깐 회의 중"],
  },
  {
    id: "odung", name: "오둥이", img: "assets/chars/odung.png",
    bubble: "#DDF3E6", ink: "#3F7C5B", bxm: -14,
    spots: [[24, 74], [26, 72], [22, 76]],
    roam: [[63, 70]],
    lines: ["일정 정리 중", "차 한 잔 ☕", "보고 드릴게요", "확인 완료!"],
  },
  {
    id: "oting", name: "오팅이", img: "assets/chars/oting.png",
    bubble: "#FFF3CF", ink: "#9A7A35", bxm: 10,
    spots: [[52, 64], [54, 65], [50, 62]],
    roam: [[40, 75]],
    lines: ["할일 정리 중", "잠깐 쉬는 중~", "정리 완료!", "다음 할 일은?"],
  },
  {
    id: "oz", name: "오즈", img: "assets/chars/oz.png",
    bubble: "#FFE6D2", ink: "#A2623B", bxm: 12,
    spots: [[35, 48], [33, 47], [37, 49]],
    roam: [[47, 74]],
    lines: ["달려갈게요!", "체크 완료!", "메모 중 📝", "같이 할까요?"],
  },
];

const MAP_MOVE_MS = 4600;
const MAP_TALK_MS = 3600;
const mapState = {};
const mapTimers = { move: 0, talk: 0 };
let mapRendered = false;
let mapMotionActive = false;

function mapCharEl(id) {
  const wrap = $("#mapAssistants");
  return wrap ? wrap.querySelector('.map-char[data-char="' + id + '"]') : null;
}

function mapSetSpot(c, spot) {
  const el = mapCharEl(c.id);
  if (!el || !spot) return;
  el.style.left = spot[0] + "%";
  el.style.top = spot[1] + "%";
  el.style.zIndex = String(4 + Math.round(spot[1] / 4));
  mapState[c.id].spot = spot;
}

function mapSay(c) {
  const el = mapCharEl(c.id);
  if (!el) return;
  const bubble = el.querySelector(".mc-bubble");
  const text = el.querySelector(".mc-text");
  if (!bubble || !text) return;
  const st = mapState[c.id];
  st.line = (st.line + 1 + Math.floor(Math.random() * (c.lines.length - 1))) % c.lines.length;
  text.textContent = c.lines[st.line];
  bubble.classList.remove("pop");
  void bubble.offsetWidth; // 애니메이션 재생을 위한 리플로우
  bubble.classList.add("pop");
}

function mapGap() {
  // 좁은 화면에서는 말풍선이 차지하는 비율이 커서 더 넓게 떨어져 있어야 해요.
  const narrow = !!(window.matchMedia && window.matchMedia("(max-width: 759px)").matches);
  return narrow ? { x: 13, y: 8 } : { x: 6, y: 5 };
}

function mapSpotFree(c, spot) {
  const gap = mapGap();
  return MAP_CHARS.every((o) => {
    if (o.id === c.id) return true;
    const s = mapState[o.id] && mapState[o.id].spot;
    return !s || Math.abs(s[0] - spot[0]) > gap.x || Math.abs(s[1] - spot[1]) > gap.y;
  });
}

function mapMoveSome(force) {
  if (!mapMotionActive) return;
  const picks = MAP_CHARS.filter(() => force || Math.random() < 0.45).slice(0, 2);
  picks.forEach((c) => {
    const st = mapState[c.id];
    const roam = c.roam && c.roam.length && Math.random() < 0.12;
    const pool = (roam ? c.roam : c.spots).filter((sp) => mapSpotFree(c, sp));
    if (!pool.length) return;
    let idx = Math.floor(Math.random() * pool.length);
    if (pool.length > 1 && pool[idx] === st.spot) idx = (idx + 1) % pool.length;
    mapSetSpot(c, pool[idx]);
    if (Math.random() < 0.4) mapSay(c);
  });
}

function syncMapMotion() {
  const reduce = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const shouldRun = mapRendered && motionOn && !reduce;
  if (shouldRun === mapMotionActive) return;
  mapMotionActive = shouldRun;
  window.clearInterval(mapTimers.move);
  window.clearInterval(mapTimers.talk);
  mapTimers.move = 0;
  mapTimers.talk = 0;
  if (!shouldRun) return;
  mapTimers.move = window.setInterval(() => mapMoveSome(false), MAP_MOVE_MS);
  mapTimers.talk = window.setInterval(() => {
    MAP_CHARS.forEach((c) => { if (Math.random() < 0.55) mapSay(c); });
  }, MAP_TALK_MS);
  window.setTimeout(() => mapMoveSome(false), 1600);
}

function renderHero() {
  const list = assistantList();
  const standby = standbyCount();
  const title = $("#heroTitle");
  const count = $("#heroCount");
  if (count) count.textContent = msgBootPending ? "…" : String(standby > 0 ? standby : list.length);
  if (title) {
    if (msgBootPending) {
      // 첫 데이터가 도착하기 전에는 '첫 비서를 모셔 볼까요?' 같은 잘못된 안내를 띄우지 않아요.
      title.innerHTML = "혜민 님, <br class='only-mobile' />비서실 문을 여는 중이에요";
    } else if (!list.length) {
      title.innerHTML = "혜민 님, <br class='only-mobile' />첫 비서를 모셔 볼까요?";
    } else if (standby > 0) {
      title.innerHTML = "혜민 님, <br class='only-mobile' />비서 " + esc(standby) + "명이 대기 중이에요";
    } else {
      title.innerHTML = "혜민 님, <br class='only-mobile' />비서 " + esc(list.length) + "명이 분주하게 움직이고 있어요";
    }
  }
  const onPill = $("#onPill");
  if (onPill) onPill.textContent = msgBootPending ? "👥 ON …" : "👥 ON " + activeCount() + "명";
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
  syncMapMotion();
}

function renderMapAssistants() {
  const wrap = $("#mapAssistants");
  if (!wrap) return;
  if (!mapRendered) {
    wrap.innerHTML = MAP_CHARS.map((c, i) => {
      const spot = c.spots[0];
      const vars = "--bubble:" + c.bubble + ";--ink:" + c.ink + ";--bxm:" + (c.bxm || 0) + "px" +
        ";--dur:" + (3.2 + i * 0.27).toFixed(2) + "s;--delay:-" + (i * 0.43).toFixed(2) + "s";
      return (
        '<div class="map-char" data-char="' + c.id + '" style="left:' + spot[0] + "%;top:" + spot[1] +
        "%;z-index:" + (4 + Math.round(spot[1] / 4)) + ";" + vars + '">' +
        '<div class="mc-bubble" role="presentation">' +
        '<span class="mc-name">' + esc(c.name) + "</span>" +
        '<span class="mc-text">' + esc(c.lines[i % c.lines.length]) + "</span>" +
        "</div>" +
        '<div class="mc-body"><img class="mc-img" src="' + esc(c.img) + '" alt="' + esc(c.name) +
        ' 캐릭터" loading="eager" decoding="async" draggable="false" /></div>' +
        "</div>"
      );
    }).join("");
    MAP_CHARS.forEach((c, i) => { mapState[c.id] = { spot: c.spots[0], line: i % c.lines.length }; });
    mapRendered = true;
  }
  syncMapMotion();
}

function renderSummary() {
  const wrap = $("#mapSummary");
  if (!wrap) return;
  const msgs = Object.values(cache.messages || {});
  const lastTsOf = (channel) => {
    let last = 0;
    msgs.forEach((m) => {
      if (!m || (m.channel || "meeting") !== channel) return;
      const ts = tsNum(m.ts);
      if (ts > last) last = ts;
    });
    return last;
  };
  const agendaCount = Object.keys(cache.agenda || {}).length;
  const ruleCount = rulesList().length;
  const openTasks = Object.values(cache.tasks || {}).filter((t) => t.status !== "done").length;
  const journalCount = Object.keys(cache.journals || {}).length;
  const meetingTs = lastTsOf("meeting");
  const directorTs = lastTsOf(RULES_CHANNEL);
  const loungeTs = lastTsOf("lounge");

  const items = [
    { emoji: "🎯", bg: "#f6effb", title: "지휘", text: "규칙 " + ruleCount + "개", time: directorTs ? fmtTime(directorTs) : "", goto: "meeting", channel: "director" },
    { emoji: "🏛️", bg: "#fdeef0", title: "회의실", text: "안건 " + agendaCount + "개 · 최근 대화 " + (meetingTs ? fmtRel(meetingTs) : "없음"), time: meetingTs ? fmtTime(meetingTs) : "", goto: "meeting", channel: "meeting" },
    { emoji: "📋", bg: "#e7f2f9", title: "작업실", text: "남은 할 일 " + openTasks + "개 · 일지 " + journalCount + "편", time: "", goto: "work", channel: "" },
    { emoji: "☕", bg: "#eaf3e6", title: "라운지", text: "최근 대화 " + (loungeTs ? fmtRel(loungeTs) : "없음"), time: loungeTs ? fmtTime(loungeTs) : "", goto: "meeting", channel: "lounge" },
  ];

  wrap.innerHTML = items
    .map(
      (it) =>
        '<button type="button" class="mini mini-link" data-goto="' + it.goto + '"' +
        (it.channel ? ' data-channel="' + it.channel + '"' : "") + ">" +
        '<span class="mini-emoji" style="background:' + it.bg + '">' + it.emoji + "</span>" +
        '<span class="mini-text"><b>' + it.title + "</b><span>" + esc(it.text) + "</span></span>" +
        (it.time ? '<span class="mini-time">' + esc(it.time) + "</span>" : "") +
        "</button>"
    )
    .join("");
}

/* ---------- 11. 렌더: 회의실 ---------- */
function renderChatFrom() {
  const bar = $("#channelBar");
  const chatOn = !debateMode && !dmMode;
  if (bar) {
    bar.innerHTML = CHANNELS.map(
      (c) =>
        '<button type="button" class="channel-pill' + (chatOn && c.key === activeChannel ? " active" : "") + '" data-channel-key="' + c.key + '" aria-pressed="' + (chatOn && c.key === activeChannel ? "true" : "false") + '">' +
        c.emoji + " " + c.name + "</button>"
    ).join("") +
      '<button type="button" class="channel-pill debate-pill' + (debateMode ? " active" : "") + '" data-channel-key="' + DEBATE_KEY + '" aria-pressed="' + (debateMode ? "true" : "false") + '">🗣️ 토론</button>' +
      '<button type="button" class="channel-pill dm-pill' + (dmMode ? " active" : "") + '" data-channel-key="' + DM_VIEW + '" aria-pressed="' + (dmMode ? "true" : "false") + '">💌 1:1 대화</button>';
    // 가로 스크롤되는 채널 바에서 선택된 채널이 가려지지 않게 보여 줘요.
    const activePill = bar.querySelector(".channel-pill.active");
    if (activePill) {
      const target = activePill.offsetLeft - (bar.clientWidth - activePill.clientWidth) / 2;
      bar.scrollLeft = Math.max(0, target);
    }
  }
  const line = $("#channelLine");
  if (line) {
    if (dmMode) {
      const room = currentDmRoom();
      line.textContent = "💌 1:1 대화 · " + (room ? dmRoomTitle(room) : "방을 골라 주세요");
    } else if (debateMode) {
      line.textContent = "🗣️ 토론 · 비서 " + debateParticipants().length + "명 · 1단 → 2단 → 3단";
    } else if (rulesActive()) {
      line.textContent = "🎯 지휘 · 규칙 " + rulesList().length + "개";
    } else {
      const ch = channelOf(activeChannel);
      line.textContent = ch.emoji + " " + ch.name + " · ON " + activeCount() + "명";
    }
  }
  const chatView = $("#chatView");
  const debateView = $("#debateView");
  const dmView = $("#dmView");
  const rulesView = $("#rulesView");
  if (chatView) chatView.hidden = debateMode || dmMode || rulesActive();
  if (debateView) debateView.hidden = !debateMode;
  if (dmView) dmView.hidden = !dmMode;
  if (rulesView) rulesView.hidden = !rulesActive();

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

// 채팅 창 위쪽의 '이전 대화 더 보기' 영역 (Firebase 모드에서만)
function chatMoreHtml() {
  if (mode !== "firebase") return "";
  if (msgMoreLoading) {
    return '<div class="chat-more"><span class="chat-more-note">이전 대화를 불러오는 중…</span></div>';
  }
  if (msgMoreDone) {
    return '<div class="chat-more"><span class="chat-more-note">🌱 대화의 처음이에요</span></div>';
  }
  return (
    '<div class="chat-more">' +
    '<button class="btn ghost tiny" type="button" data-chat-more>↑ 이전 대화 더 보기</button>' +
    '<span class="chat-more-note">최근 ' + msgLimit + "개만 불러왔어요</span>" +
    "</div>"
  );
}

function renderChat() {
  const win = $("#chatWindow");
  if (!win) return;

  // 첫 스냅샷 전에는 가짜 샘플 글 대신 깔끔한 로딩 안내만 보여 줘요.
  if (msgBootPending) {
    win.innerHTML =
      '<div class="chat-loading"><span class="chat-spinner" aria-hidden="true"></span>대화를 불러오는 중...</div>';
    lastMessageCount = null;
    return;
  }

  const nearBottom = win.scrollHeight - win.scrollTop - win.clientHeight < 90;
  const all = Object.values(cache.messages || {});
  const list = all
    .filter((m) => (m.channel || "meeting") === activeChannel)
    .sort((a, b) => tsNum(a.ts) - tsNum(b.ts));

  if (!list.length) {
    const ch = channelOf(activeChannel);
    const noMore = mode === "firebase" && !msgMoreDone && Object.keys(cache.messages || {}).length > 0;
    const empty = msgLoadError
      ? "대화를 불러오지 못했어요.<br />연결 상태를 확인하고 잠시 뒤 새로고침해 주세요."
      : noMore
        ? ch.emoji + " " + ch.name + josa(ch.name, "은", "는") + " 최근 대화가 아직 없어요.<br />위의 ‘이전 대화 더 보기’로 더 불러와 보세요."
        : ch.emoji + " " + ch.name + josa(ch.name, "은", "는") + " 아직 조용해요.<br />첫 마디를 건네 볼까요? 🌷";
    win.innerHTML = chatMoreHtml() + '<div class="chat-empty">' + empty + "</div>";
    lastMessageCount = 0;
    msgKeepFromBottom = null;
    return;
  }

  let html = chatMoreHtml();
  let lastDay = "";
  list.forEach((m) => {
    const ts = tsNum(m.ts) || Date.now();
    const k = dayKey(ts);
    if (k !== lastDay) {
      html += '<div class="date-chip">' + esc(fmtDayChip(ts)) + "</div>";
      lastDay = k;
    }
    const viewer = activeProfile || "혜민 님";
    const sender = fromName(m);
    const mine = sender === viewer;
    const avatar = avatarOf(sender);
    const role = roleOf(sender);
    html +=
      '<div class="msg' + (mine ? " mine" : "") + '">' +
      '<span class="avatar" style="background:' + esc(avatar.color) + '">' + esc(avatar.emoji) + "</span>" +
      '<div class="msg-body">' +
      '<div class="msg-meta"><span class="msg-name">' + esc(sender) + "</span>" +
      (role ? '<span class="msg-role">' + esc(role) + "</span>" : "") +
      '<span class="msg-time">' + esc(fmtTime(ts)) + "</span></div>" +
      '<div class="msg-text">' + esc(m.text) + "</div>" +
      "</div></div>";
  });
  win.innerHTML = html;

  if (msgKeepFromBottom != null) {
    // '이전 대화 더 보기'는 위쪽만 늘어나니 보던 위치를 그대로 지켜 줘요.
    win.scrollTop = Math.max(0, win.scrollHeight - msgKeepFromBottom);
    msgKeepFromBottom = null;
  } else if (!msgMorePending && (nearBottom || lastMessageCount === null || list.length !== lastMessageCount)) {
    scrollChatToBottom(false);
  }
  lastMessageCount = list.length;
}

function scrollChatToBottom(instant) {
  const win = $("#chatWindow");
  if (!win) return;
  win.scrollTo({ top: win.scrollHeight, behavior: instant ? "auto" : "smooth" });
}

/* ---------- 11-2. 렌더: 🗣️ 토론 ---------- */
function debateList() {
  return Object.values(cache.debates || {}).sort((a, b) => (b.ts || 0) - (a.ts || 0));
}

// 활성 비서(휴식중이 아닌 비서) — 1단 제출 대상이에요.
function debateParticipants() {
  const all = assistantList();
  const active = all.filter((a) => a.status !== "휴식중");
  return (active.length ? active : all).map((a) => a.name);
}

function phase1KeyFor(name) {
  const found = assistantByName(name);
  return found ? found.id : String(name);
}

function phase1Entries(debate) {
  return Object.entries((debate && debate.phase1) || {})
    .filter(([, v]) => v && String(v.text || "").trim())
    .map(([key, v]) => ({ key, from: fromName(v, key), text: String(v.text || ""), ts: v.ts || 0 }))
    .sort((a, b) => a.ts - b.ts);
}

function phase2Entries(debate) {
  return Object.entries((debate && debate.phase2) || {})
    .filter(([, v]) => v && String(v.text || "").trim())
    .map(([key, v]) => ({ key, from: fromName(v, "?"), to: v.to || DEBATE_ALL, text: String(v.text || ""), ts: v.ts || 0 }))
    .sort((a, b) => a.ts - b.ts);
}

function debatePhaseNum(debate) {
  if (!debate) return 1;
  if (debate.result && String(debate.result.text || "").trim()) return 3;
  const n = Number(debate.phase);
  if (n === 3) return 3;
  if (n === 2 || debate.revealed) return 2;
  return 1;
}

function debateSubmittedNames(debate) {
  return new Set(phase1Entries(debate).map((e) => e.from));
}

function debateCardHtml(d) {
  const p = debatePhaseNum(d);
  const entries = phase1Entries(d);
  const total = Math.max(debateParticipants().length, entries.length);
  const chipLabel = p === 3 ? "3단 · 결과" : p === 2 ? "2단 · 질문·반론" : "1단 · 각자 따로";
  const chipCls = p === 3 ? "p3" : p === 2 ? "p2" : "p1";
  const av = avatarOf(d.createdBy || "혜민 님");
  return (
    '<article class="debate-card" data-debate-open="' + esc(d.id) + '" role="button" tabindex="0">' +
    '<div class="debate-card-top">' +
    '<h3 class="debate-card-title">' + esc(d.title || "제목 없는 토론") + "</h3>" +
    '<span class="phase-chip ' + chipCls + '">' + chipLabel + "</span>" +
    "</div>" +
    (d.topic ? '<p class="debate-card-topic">' + esc(d.topic) + "</p>" : "") +
    '<div class="debate-card-meta">' +
    '<span class="owner-chip">' + esc(av.emoji) + " " + esc(d.createdBy || "혜민 님") + "</span>" +
    '<span>👥 ' + entries.length + "/" + total + "명 1단 제출</span>" +
    '<span>🕒 ' + esc(fmtRel(d.ts)) + "</span>" +
    '<button type="button" class="debate-del" data-debate-del="' + esc(d.id) + '" aria-label="토론 삭제" title="토론 삭제">🗑</button>' +
    "</div></article>"
  );
}

function renderDebateList() {
  const wrap = $("#debateList");
  if (!wrap) return;
  const list = debateList();
  if (!list.length) {
    wrap.innerHTML =
      '<div class="debate-empty">🗣️ 아직 열린 토론이 없어요.<br />+ 새 토론 열기로 주제를 던지면 비서들이 <b>1단 각자 따로</b>부터 차근차근 의견을 모아요.</div>';
    return;
  }
  wrap.innerHTML = list.map(debateCardHtml).join("");
}

function debateStepsHtml(d) {
  const p = debatePhaseNum(d);
  return (
    '<div class="debate-steps">' +
    DEBATE_STEPS.map((s) => {
      const cls = p === s.key ? " active" : p > s.key ? " done" : "";
      return '<span class="debate-step' + cls + '">' + (p > s.key ? "✓ " : "") + s.label + "</span>";
    }).join("") +
    "</div>"
  );
}

function phase1CardsHtml(d) {
  const entries = phase1Entries(d);
  const parts = debateParticipants();
  const done = debateSubmittedNames(d);
  const pending = parts.filter((n) => !done.has(n));

  if (!entries.length && !pending.length) {
    return '<p class="phase-empty">아직 비서 명단이 비어 있어요.</p>';
  }

  const blind = entries
    .map((e) => {
      const av = avatarOf(e.from);
      return (
        '<div class="p1-card blind">' +
        '<div class="p1-head"><span class="avatar" style="background:' + esc(av.color) + '">' + esc(av.emoji) + "</span>" +
        '<b class="p1-name">' + esc(e.from) + '</b><span class="p1-state">제출 완료</span></div>' +
        '<div class="p1-blind-lines" aria-hidden="true"><span></span><span></span><span class="short"></span></div>' +
        '<p class="p1-blind-note">🔒 1단 공개 전까지 내용은 가려져 있어요</p>' +
        "</div>"
      );
    })
    .join("");

  const waiting = pending
    .map((n) => {
      const av = avatarOf(n);
      return (
        '<div class="p1-card waiting">' +
        '<div class="p1-head"><span class="avatar" style="background:' + esc(av.color) + '">' + esc(av.emoji) + "</span>" +
        '<b class="p1-name">' + esc(n) + '</b><span class="p1-state">작성 중…</span></div>' +
        '<p class="p1-wait">아직 의견을 남기지 않았어요</p>' +
        "</div>"
      );
    })
    .join("");

  return '<div class="p1-grid">' + blind + waiting + "</div>";
}

function phase1RevealedHtml(d) {
  const entries = phase1Entries(d);
  if (!entries.length) return '<p class="phase-empty">아직 남겨진 1단 의견이 없어요.</p>';
  return (
    '<div class="p1-grid">' +
    entries
      .map((e) => {
        const av = avatarOf(e.from);
        return (
          '<article class="p1-card shown">' +
          '<div class="p1-head"><span class="avatar" style="background:' + esc(av.color) + '">' + esc(av.emoji) + "</span>" +
          '<b class="p1-name">' + esc(e.from) + "</b>" +
          '<span class="p1-role">' + esc(roleOf(e.from)) + "</span>" +
          '<time class="p1-time">' + esc(fmtTime(e.ts)) + "</time></div>" +
          '<p class="p1-text">' + esc(e.text) + "</p></article>"
        );
      })
      .join("") +
    "</div>"
  );
}

function peopleOptionsHtml(names, selected) {
  return names
    .map((n) => '<option value="' + esc(n) + '"' + (n === selected ? " selected" : "") + ">" + esc(n === DEBATE_ALL ? "모두에게" : n) + "</option>")
    .join("");
}

function phase1FormHtml(d) {
  const parts = debateParticipants();
  if (!parts.length) return "";
  const mine = parts.includes(chatFromValue) ? chatFromValue : parts[0];
  return (
    '<form class="debate-form p1-form" data-debate-p1-form="' + esc(d.id) + '">' +
    '<div class="debate-form-head"><b>✍️ 1단 의견 쓰기</b><span>공개 전에는 다른 비서의 의견이 보이지 않아요.</span></div>' +
    '<textarea name="text" rows="3" maxlength="2000" placeholder="이 주제에 대한 내 생각을 독립적으로 적어 주세요"></textarea>' +
    '<div class="debate-form-row">' +
    '<label class="mini-field"><span>발신</span><select name="from">' + peopleOptionsHtml(parts, mine) + "</select></label>" +
    '<button class="btn primary small" type="submit">1단 제출</button>' +
    "</div></form>"
  );
}

function phase2CardsHtml(d) {
  const entries = phase2Entries(d);
  if (!entries.length) return '<p class="phase-empty">아직 질문이나 반론이 없어요. 아래에서 누구에게 물어볼지 골라 보세요.</p>';
  return (
    '<div class="p2-list">' +
    entries
      .map((e) => {
        const av = avatarOf(e.from);
        const toName = e.to === DEBATE_ALL ? "모두" : e.to;
        return (
          '<article class="p2-card" style="--p2-color:' + esc(av.color) + '">' +
          '<div class="p2-head">' +
          '<span class="avatar" style="background:' + esc(av.color) + '">' + esc(av.emoji) + "</span>" +
          '<span class="p2-route"><b>' + esc(e.from) + '</b><span class="p2-arrow">→</span><b>' + esc(toName) + "</b></span>" +
          '<time class="p2-time">' + esc(fmtTime(e.ts)) + "</time></div>" +
          '<p class="p2-text">' + esc(e.text) + "</p></article>"
        );
      })
      .join("") +
    "</div>"
  );
}

function phase2FormHtml(d) {
  const names = peopleNames();
  const fromName = names.includes(chatFromValue) ? chatFromValue : names[0] || "혜민 님";
  const toName = names.find((n) => n !== fromName) || DEBATE_ALL;
  return (
    '<form class="debate-form p2-form" data-debate-p2-form="' + esc(d.id) + '">' +
    '<div class="debate-form-row p2-target-row">' +
    '<label class="mini-field"><span>발신</span><select name="from">' + peopleOptionsHtml(names, fromName) + "</select></label>" +
    '<span class="p2-arrow-big" aria-hidden="true">→</span>' +
    '<label class="mini-field"><span>대상</span><select name="to">' + peopleOptionsHtml(names.concat([DEBATE_ALL]), toName) + "</select></label>" +
    "</div>" +
    '<div class="debate-form-send">' +
    '<input name="text" type="text" maxlength="500" autocomplete="off" placeholder="질문이나 반론을 적어 주세요 (예: 그 근거가 충분한가요?)" />' +
    '<button class="btn primary small" type="submit">올리기</button>' +
    "</div></form>"
  );
}

function resultCardHtml(d) {
  const r = d.result && String(d.result.text || "").trim() ? d.result : null;
  if (!r) return '<p class="phase-empty">아직 정리된 결과가 없어요. 2단까지의 이야기를 한 장으로 모아 주세요.</p>';
  const av = avatarOf(r.from || "혜민 님");
  return (
    '<article class="result-card">' +
    '<div class="result-head"><span class="result-badge">🍯 최종 결과</span>' +
    '<span class="result-from">' + esc(av.emoji) + " " + esc(r.from || "혜민 님") + " · " + esc(fmtTime(r.ts)) + "</span></div>" +
    '<p class="result-text">' + esc(r.text) + "</p></article>"
  );
}

function resultFormHtml(d) {
  const names = peopleNames();
  const fromName = names.includes(chatFromValue) ? chatFromValue : names[0] || "혜민 님";
  const cur = d.result && d.result.text ? String(d.result.text) : "";
  return (
    '<form class="debate-form result-form" data-debate-result-form="' + esc(d.id) + '">' +
    '<div class="debate-form-head"><b>🍯 결과 정리</b><span>1·2단에서 오간 의견을 반영해 한 장으로 정리해요.</span></div>' +
    '<textarea name="text" rows="4" maxlength="3000" placeholder="결론 · 채택한 의견 · 남은 확인 사항을 적어 주세요">' + esc(cur) + "</textarea>" +
    '<div class="debate-form-row">' +
    '<label class="mini-field"><span>정리한 사람</span><select name="from">' + peopleOptionsHtml(names, fromName) + "</select></label>" +
    '<button class="btn primary small" type="submit">결과 저장</button>' +
    "</div></form>"
  );
}

function debateDetailHtml(d) {
  const p = debatePhaseNum(d);
  const entries = phase1Entries(d);
  const total = Math.max(debateParticipants().length, entries.length);
  const av = avatarOf(d.createdBy || "혜민 님");
  let html = "";

  html +=
    '<div class="debate-detail-head">' +
    '<button class="btn ghost tiny" id="debateBackBtn" type="button">← 토론 목록</button>' +
    '<span class="debate-detail-time">🕒 ' + esc(fmtDayChip(d.ts)) + " " + esc(fmtTime(d.ts)) + "</span>" +
    "</div>";
  html += '<h3 class="debate-title">' + esc(d.title || "제목 없는 토론") + "</h3>";
  if (d.topic) html += '<p class="debate-topic">' + esc(d.topic) + "</p>";
  html +=
    '<div class="debate-meta">' +
    '<span class="owner-chip">' + esc(av.emoji) + " " + esc(d.createdBy || "혜민 님") + "</span>" +
    '<span>👥 참여 비서 ' + debateParticipants().length + "명</span>" +
    '<span class="debate-state-chip' + (p > 1 ? " open" : "") + '">' + (p > 1 ? "🔓 1단 공개됨" : "🔒 1단 비공개") + "</span>" +
    "</div>";
  html += debateStepsHtml(d);

  // ---- 1단 ----
  html += '<section class="debate-phase p1-phase">';
  html += '<div class="phase-head"><span class="phase-num">1단</span><h4>각자 따로</h4><span class="phase-note">서로의 의견을 보기 전에 독립적으로 적어요.</span></div>';
  if (p === 1 && !d.revealed) {
    html += '<div class="p1-summary"><b>' + entries.length + "/" + total + "명 제출 완료</b><span>" + (entries.length >= total && total > 0 ? "모두 제출했어요! 이제 공개할 수 있어요." : "모든 비서가 제출하면 자동으로 2단이 열려요.") + "</span></div>";
    html += phase1CardsHtml(d);
    html +=
      '<div class="reveal-bar">' +
      '<button class="btn primary small" type="button" data-debate-reveal="' + esc(d.id) + '">모두 제출 대기 중 · 지금 공개하고 2단으로</button>' +
      '<span class="reveal-note">기다리지 않고 바로 공개해도 괜찮아요.</span>' +
      "</div>";
    html += phase1FormHtml(d);
  } else {
    html += phase1RevealedHtml(d);
  }
  html += "</section>";

  // ---- 2단 ----
  html += '<section class="debate-phase p2-phase">';
  html += '<div class="phase-head"><span class="phase-num">2단</span><h4>서로 질문과 반론</h4><span class="phase-note">누구의 말이든 지목해서 묻고 반론해요.</span></div>';
  if (p < 2) {
    html += '<p class="phase-locked">🔒 1단을 공개하면 2단이 열려요.</p>';
  } else {
    html += phase2CardsHtml(d);
    html += phase2FormHtml(d);
  }
  html += "</section>";

  // ---- 3단 ----
  html += '<section class="debate-phase result-phase">';
  html += '<div class="phase-head"><span class="phase-num">3단</span><h4>결과</h4><span class="phase-note">오간 이야기를 한 장으로 모아요.</span></div>';
  if (p < 2) {
    html += '<p class="phase-locked">🔒 2단을 지나면 결과를 정리할 수 있어요.</p>';
  } else if (p === 2) {
    html +=
      '<div class="result-bar"><div class="result-bar-copy"><b>2단까지 마쳤나요?</b><span>결과 정리 단계로 넘기면 최종 요약을 한곳에 모아 볼 수 있어요.</span></div>' +
      '<button class="btn primary small" type="button" data-debate-to-result="' + esc(d.id) + '">2단 마치고 결과 정리로</button></div>';
  } else {
    html += resultCardHtml(d);
    html += resultFormHtml(d);
  }
  html += "</section>";

  return html;
}

function debateEditing() {
  const detail = $("#debateDetail");
  const el = document.activeElement;
  if (!detail || !el || !detail.contains(el)) return false;
  return /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
}

function renderDebateDetail() {
  const wrap = $("#debateDetail");
  const listWrap = $("#debateList");
  if (!wrap) return;
  const found = activeDebateId ? (cache.debates || {})[activeDebateId] : null;
  if (!found) {
    // 방금 연 토론이 실시간 DB에서 아직 도착하지 않았을 수 있어요.
    if (activeDebateId && Date.now() - debateOpenAt < 4000) {
      wrap.hidden = false;
      if (listWrap) listWrap.hidden = true;
      wrap.innerHTML = '<p class="phase-empty">토론을 불러오는 중…</p>';
      return;
    }
    activeDebateId = "";
    try { localStorage.removeItem(LS_DEBATE); } catch (err) { /* noop */ }
    wrap.hidden = true;
    wrap.innerHTML = "";
    if (listWrap) listWrap.hidden = false;
    return;
  }
  wrap.hidden = false;
  if (listWrap) listWrap.hidden = true;
  wrap.innerHTML = debateDetailHtml(found);
}

function renderDebate(force) {
  const view = $("#debateView");
  if (!view) return;
  if (!force && debateEditing()) return;
  renderDebateDetail();
  renderDebateList();
  const listWrap = $("#debateList");
  if (listWrap) listWrap.hidden = !!activeDebateId && !!((cache.debates || {})[activeDebateId]);
}

// 1단을 모두 제출한 토론은 자동으로 공개해요. 렌더 도중에 데이터를 바꾸면
// 방금 그린 화면을 옛 데이터 렌더가 덮어쓰므로, 마이크로태스크로 미뤄서 반영해요.
function checkAutoReveal() {
  const parts = debateParticipants();
  if (!parts.length) return;
  debateList().forEach((d) => {
    if (!d || d.revealed || Number(d.phase) >= 2) return;
    if (autoRevealTried.has(d.id)) return;
    const done = debateSubmittedNames(d);
    if (!parts.every((n) => done.has(n))) return;
    autoRevealTried.add(d.id);
    Promise.resolve().then(() => {
      dbUpdate("debates", d.id, { revealed: true, phase: 2 });
      if (d.id === activeDebateId) toast("모두 제출해서 1단을 공개하고 2단을 열었어요 🗣️");
    });
  });
}

function openDebate(id) {
  activeDebateId = id || "";
  debateOpenAt = Date.now();
  try {
    if (activeDebateId) localStorage.setItem(LS_DEBATE, activeDebateId);
    else localStorage.removeItem(LS_DEBATE);
  } catch (err) { /* noop */ }
  renderDebate(true);
}

function openDebateForm() {
  openForm({
    title: "🗣️ 새 토론 열기",
    fields: [
      { name: "title", label: "토론 제목", value: "", placeholder: "예: 서준이 겨울 외투 예산과 브랜드", required: true, maxLength: 80 },
      { name: "topic", label: "주제 · 질문 (맥락)", type: "textarea", value: "", placeholder: "비서들과 함께 생각하고 싶은 질문과 상황을 적어 주세요", rows: 4, maxLength: 1200 },
      { name: "createdBy", label: "연 사람", type: "select", options: ["혜민 님", "준형 님"], value: activeProfile || "혜민 님" },
    ],
    onSubmit: async (values) => {
      const id = uid("deb");
      const payload = {
        id,
        title: values.title || "제목 없는 토론",
        topic: values.topic || "",
        createdBy: values.createdBy || activeProfile || "혜민 님",
        ts: Date.now(),
        phase: 1,
        revealed: false,
      };
      await dbSet("debates", id, payload);
      activeDebateId = id;
      debateOpenAt = Date.now();
      try { localStorage.setItem(LS_DEBATE, id); } catch (err) { /* noop */ }
      closeForm();
      renderDebate(true);
      toast("토론을 열었어요 — 비서들의 1단 의견을 기다려요 🗣️");
    },
  });
}

async function revealDebate(id) {
  await dbUpdate("debates", id, { revealed: true, phase: 2 });
  toast("1단 의견을 공개하고 2단을 열었어요");
}

async function submitPhase1(debate, values) {
  const text = String(values.text || "").trim();
  if (!text) { toast("의견을 적어 주세요"); return; }
  const from = values.from || debateParticipants()[0];
  await dbSetChild("debates", debate.id, "phase1/" + phase1KeyFor(from), { from, text, ts: Date.now() });
  toast("1단 의견을 남겼어요");
}

async function submitPhase2(debate, values) {
  const text = String(values.text || "").trim();
  if (!text) { toast("질문이나 반론을 적어 주세요"); return; }
  const from = values.from || chatFromValue;
  const to = values.to || DEBATE_ALL;
  await dbPushChild("debates", debate.id, "phase2", { from, to, text, ts: Date.now() });
  toast(from + " → " + (to === DEBATE_ALL ? "모두" : to) + " 에게 남겼어요");
}

async function submitResult(debate, values) {
  const text = String(values.text || "").trim();
  if (!text) { toast("결과 요약을 적어 주세요"); return; }
  const from = values.from || chatFromValue;
  await dbSetChild("debates", debate.id, "result", { from, text, ts: Date.now() });
  if (debate.phase !== 3) await dbUpdate("debates", debate.id, { phase: 3 });
  toast("결과를 정리했어요 🍯");
}

/* ---------- 11-3. 렌더: 💌 1:1 대화 ---------- */
function dmProfileCode(name) {
  return name === "준형 님" ? "jh" : "hm";
}

function dmRoomsAll() {
  return Object.values(cache.dmRooms || {}).filter(
    (r) => r && r.id && Array.isArray(r.members) && r.members.filter(Boolean).length >= 2
  );
}

function dmRoomTitle(room) {
  if (!room) return "";
  const title = String(room.title || "").trim();
  if (title) return title;
  return room.members.join(" ↔ ");
}

function dmMessages(roomId) {
  const node = (cache.dm || {})[roomId] || {};
  return Object.entries(node)
    .filter(([, v]) => v && typeof v === "object" && String(v.text || "").trim())
    .map(([key, v]) => ({
      key: v.id || key,
      from: fromName(v, ""),
      text: String(v.text || ""),
      ts: Number(v.ts) || 0,
    }))
    .sort((a, b) => a.ts - b.ts);
}

function dmLastMessage(roomId) {
  const list = dmMessages(roomId);
  return list.length ? list[list.length - 1] : null;
}

function currentDmRoom() {
  return dmRoomsAll().find((r) => r.id === activeDmRoomId) || null;
}

function rememberDmRoom(id) {
  try {
    if (id) localStorage.setItem(LS_DM, id);
    else localStorage.removeItem(LS_DM);
  } catch (err) { /* noop */ }
}

// 내 방(현재 프로필 ↔ 각 비서)을 먼저, 그다음 최근 대화 순으로 보여 줘요.
function dmRoomsList() {
  const mine = activeProfile || "혜민 님";
  return dmRoomsAll().sort((a, b) => {
    const am = a.members.includes(mine) ? 0 : 1;
    const bm = b.members.includes(mine) ? 0 : 1;
    if (am !== bm) return am - bm;
    const at = (dmLastMessage(a.id) || {}).ts || a.ts || 0;
    const bt = (dmLastMessage(b.id) || {}).ts || b.ts || 0;
    if (at !== bt) return bt - at;
    return String(dmRoomTitle(a)).localeCompare(String(dmRoomTitle(b)), "ko");
  });
}

function dmChipLabel(room) {
  const mine = activeProfile || "혜민 님";
  const others = room.members.filter((m) => m !== mine);
  if (room.members.includes(mine) && others.length === 1) {
    const av = avatarOf(others[0]);
    return av.emoji + " " + others[0];
  }
  return room.members.map((m) => avatarOf(m).emoji).join("↔") + " " + room.members.join(" ↔ ");
}

// 기본 ‘나 ↔ 비서’ 방을 자동으로 만들어 둬요. id가 정해져 있어 여러 기기에서 중복되지 않아요.
// 비서 이름을 바꾸면 그 비서의 자동 방 이름·멤버도 따라가도록 맞춰 줘요.
async function ensureDefaultDmRooms() {
  const mine = activeProfile || "혜민 님";
  const rooms = dmRoomsAll();
  const pending = [];
  const renames = [];
  for (const a of assistantList()) {
    if (!a.id || !a.name) continue;
    const id = "dm-" + dmProfileCode(mine) + "-" + a.id;
    const wantTitle = mine + " ↔ " + a.name;
    const existing = (cache.dmRooms || {})[id];
    if (existing) {
      const stale = existing.auto && Array.isArray(existing.members) && existing.members[1] !== a.name;
      if (stale && !rooms.some((r) => r.id !== id && r.members.slice().sort().join("|") === [mine, a.name].sort().join("|"))) {
        renames.push({ id, title: wantTitle, members: [mine, a.name] });
      }
      dmEnsuredRooms.add(id);
      continue;
    }
    if (dmEnsuredRooms.has(id)) continue;
    // 같은 두 사람의 방이 이미 있으면(손으로 만든 방 포함) 또 만들지 않아요.
    const pair = [mine, a.name].sort().join("|");
    if (rooms.some((r) => r.members.slice().sort().join("|") === pair)) {
      dmEnsuredRooms.add(id);
      continue;
    }
    dmEnsuredRooms.add(id);
    pending.push({ id, title: wantTitle, name: a.name });
  }
  for (const room of renames) {
    await dbUpdate("dmRooms", room.id, { title: room.title, members: room.members });
  }
  for (const room of pending) {
    await dbSet("dmRooms", room.id, {
      id: room.id,
      title: room.title,
      members: [mine, room.name],
      auto: true,
      createdBy: mine,
      ts: Date.now(),
    });
  }
}

function scheduleEnsureDmRooms() {
  if (dmEnsureTimer) return;
  if (!assistantList().length) return;
  dmEnsureTimer = setTimeout(() => {
    dmEnsureTimer = null;
    ensureDefaultDmRooms().catch((err) => console.warn("1:1 방 준비 실패", err));
  }, 500);
}

function renderDm() {
  const bar = $("#dmRoomsBar");
  if (!bar) return;
  scheduleEnsureDmRooms();
  if (!dmMode) return;
  // 프로필을 아직 고르지 않은 기기에서는 혜민 님으로 보고 그려요.
  const viewer = activeProfile || "혜민 님";

  const rooms = dmRoomsList();
  const roomDataLoaded = Object.keys(cache.dmRooms || {}).length > 0;
  // 방 데이터가 아직 도착하지 않은 첫 렌더에서는 기억해 둔 방을 지우지 않아요.
  if (roomDataLoaded && !rooms.some((r) => r.id === activeDmRoomId)) {
    activeDmRoomId = rooms.length ? rooms[0].id : "";
    rememberDmRoom(activeDmRoomId);
  }

  bar.innerHTML = rooms.length
    ? rooms
        .map((r) => {
          const on = r.id === activeDmRoomId;
          const last = dmLastMessage(r.id);
          return (
            '<button type="button" class="dm-room-chip' + (on ? " active" : "") + '" role="tab" aria-selected="' + (on ? "true" : "false") + '" data-dm-room="' + esc(r.id) + '" title="' + esc(dmRoomTitle(r)) + '">' +
            '<span class="drc-label">' + esc(dmChipLabel(r)) + "</span>" +
            (last ? '<span class="drc-time">' + esc(fmtRel(last.ts)) + "</span>" : "") +
            "</button>"
          );
        })
        .join("")
    : '<span class="dm-hint">아직 1:1 방이 없어요. + 새 1:1 방으로 대화 상대를 골라 보세요.</span>';

  const head = $("#dmHead");
  const win = $("#dmWindow");
  const composer = $("#dmComposer");
  const room = currentDmRoom();
  const line = $("#channelLine");
  if (line) line.textContent = "💌 1:1 대화 · " + (room ? dmRoomTitle(room) : "방을 골라 주세요");
  if (composer) composer.hidden = !room;
  if (!room) {
    if (head) head.innerHTML = '<p class="dm-hint">💌 1:1 대화 · 아래 <b>+ 새 1:1 방</b>으로 두 사람을 골라 방을 만들면 단둘이 이야기할 수 있어요.</p>';
    if (win) {
      win.innerHTML = '<div class="chat-empty">💌 아직 1:1 방이 없어요.<br />나 ↔ 비서, 또는 비서 ↔ 비서로 방을 만들 수 있어요.</div>';
      dmLastCount = 0;
    }
    return;
  }

  if (head) {
    const members = room.members
      .map((m) => {
        const av = avatarOf(m);
        return '<span class="dm-member"><span class="dm-member-emoji" style="background:' + esc(av.color) + '">' + esc(av.emoji) + "</span>" + esc(m) + "</span>";
      })
      .join('<span class="dm-vs" aria-hidden="true">↔</span>');
    head.innerHTML =
      '<div class="dm-head-main">' + members + "</div>" +
      '<div class="dm-head-tools">' +
      '<button class="btn ghost tiny" type="button" data-dm-clear="' + esc(room.id) + '">🧹 대화 비우기</button>' +
      (room.auto ? "" : '<button class="btn ghost tiny danger" type="button" data-dm-room-del="' + esc(room.id) + '">🗑 방 삭제</button>') +
      "</div>";
  }

  if (win) {
    const list = dmMessages(room.id);
    if (!list.length) {
      win.innerHTML =
        '<div class="chat-empty">💌 ' + esc(dmRoomTitle(room)) + josa(dmRoomTitle(room), "은", "는") + " 아직 조용해요.<br />먼저 말을 걸어 볼까요? 🌷</div>";
      dmLastCount = 0;
    } else {
      const nearBottom = win.scrollHeight - win.scrollTop - win.clientHeight < 90;
      let html = "";
      let lastDay = "";
      list.forEach((m) => {
        const k = dayKey(m.ts || Date.now());
        if (k !== lastDay) {
          html += '<div class="date-chip">' + esc(fmtDayChip(m.ts)) + "</div>";
          lastDay = k;
        }
        // 내가 쓴 말은 항상 내 쪽(오른쪽), 내가 없는 비서끼리 방은 두 번째 사람이 오른쪽이에요.
        const rightSide = m.from === viewer
          ? true
          : room.members.includes(viewer)
            ? false
            : m.from === room.members[1];
        const mine = rightSide && m.from === viewer;
        const av = avatarOf(m.from);
        const role = roleOf(m.from);
        html +=
          '<div class="msg dm-msg' + (rightSide ? " dm-right" : "") + (mine ? " mine" : "") + '">' +
          '<span class="avatar" style="background:' + esc(av.color) + '">' + esc(av.emoji) + "</span>" +
          '<div class="msg-body">' +
          '<div class="msg-meta"><span class="msg-name">' + esc(m.from || "?") + "</span>" +
          (role ? '<span class="msg-role">' + esc(role) + "</span>" : "") +
          '<span class="msg-time">' + esc(fmtTime(m.ts || Date.now())) + "</span>" +
          '<button class="dm-del" type="button" data-dm-del="' + esc(m.key) + '" aria-label="메시지 삭제" title="메시지 삭제">🗑</button>' +
          "</div>" +
          '<div class="msg-text">' + esc(m.text) + "</div>" +
          "</div></div>";
        });
      win.innerHTML = html;
      if (nearBottom || dmLastCount === null || list.length !== dmLastCount) scrollDmToBottom(false);
      dmLastCount = list.length;
    }
  }

  const names = ["혜민 님", "준형 님"].concat(room.members).filter((n, i, arr) => n && arr.indexOf(n) === i);
  if (!names.includes(chatFromValue)) chatFromValue = names.includes(viewer) ? viewer : names[0];
  const chips = $("#dmSenderChips");
  if (chips) {
    chips.innerHTML = names
      .map((n) => {
        const av = avatarOf(n);
        const on = n === chatFromValue;
        return (
          '<button type="button" class="sender-chip' + (on ? " active" : "") + '" data-dm-sender="' + esc(n) + '" aria-pressed="' + (on ? "true" : "false") + '">' +
          '<span class="sc-emoji">' + esc(av.emoji) + "</span>" + esc(n) + "</button>"
        );
      })
      .join("");
  }
}

function scrollDmToBottom(instant) {
  const win = $("#dmWindow");
  if (!win) return;
  win.scrollTo({ top: win.scrollHeight, behavior: instant ? "auto" : "smooth" });
}

function openDmRoom(id) {
  activeDmRoomId = id || "";
  rememberDmRoom(activeDmRoomId);
  dmLastCount = null;
  renderDm();
  scrollDmToBottom(true);
}

async function sendDm(text) {
  const room = currentDmRoom();
  const value = String(text || "").trim();
  if (!room) {
    toast("먼저 1:1 방을 골라 주세요");
    return;
  }
  if (!value) return;
  const allowed = ["혜민 님", "준형 님"].concat(room.members);
  const from = allowed.includes(chatFromValue) ? chatFromValue : activeProfile || "혜민 님";
  await dbPushAt("dm/" + room.id, { from, text: value, ts: Date.now() });
  scrollDmToBottom(false);
}

async function clearDmRoom(roomId) {
  const room = dmRoomsAll().find((r) => r.id === roomId);
  if (!room) return;
  if (!confirm("‘" + dmRoomTitle(room) + "’ 대화를 모두 지울까요?")) return;
  await dbRemoveAt("dm/" + room.id);
  toast("대화를 비웠어요");
}

async function deleteDmRoom(roomId) {
  const room = dmRoomsAll().find((r) => r.id === roomId);
  if (!room) return;
  if (room.auto) {
    toast("기본으로 만든 방이에요. 대화 비우기로 내용만 지울 수 있어요");
    return;
  }
  if (!confirm("‘" + dmRoomTitle(room) + "’ 방을 지울까요? 대화 기록도 함께 사라져요.")) return;
  await dbRemove("dmRooms", room.id);
  await dbRemoveAt("dm/" + room.id);
  if (activeDmRoomId === room.id) {
    activeDmRoomId = "";
    rememberDmRoom("");
  }
  toast("1:1 방을 지웠어요");
}

function openDmRoomForm() {
  const mine = activeProfile || "혜민 님";
  const people = ["혜민 님", "준형 님"]
    .concat(assistantList().map((a) => a.name))
    .filter((n, i, arr) => n && arr.indexOf(n) === i);
  if (people.length < 2) {
    toast("대화 상대를 고르려면 등록된 비서가 필요해요");
    return;
  }
  const other = people.find((n) => n !== mine) || people[0];
  openForm({
    title: "💌 새 1:1 방",
    fields: [
      { name: "a", label: "대화 상대 A", type: "select", options: people, value: mine },
      { name: "b", label: "대화 상대 B", type: "select", options: people, value: other },
    ],
    onSubmit: async (values) => {
      const a = values.a;
      const b = values.b;
      if (!a || !b || a === b) {
        toast("서로 다른 두 사람을 골라 주세요");
        return;
      }
      const found = dmRoomsAll().find((r) => r.members.length === 2 && r.members.includes(a) && r.members.includes(b));
      closeForm();
      if (found) {
        openDmRoom(found.id);
        setChannel(DM_VIEW, true);
        toast("이미 있는 ‘" + dmRoomTitle(found) + "’ 방으로 들어왔어요");
        return;
      }
      const id = uid("dmr");
      await dbSet("dmRooms", id, {
        id,
        title: a + " ↔ " + b,
        members: [a, b],
        createdBy: activeProfile || "혜민 님",
        ts: Date.now(),
      });
      openDmRoom(id);
      setChannel(DM_VIEW, true);
      toast("‘" + a + " ↔ " + b + "’ 1:1 방을 열었어요 💌");
    },
  });
}

/* ---------- 12. 렌더: 🎯 지휘 — 규칙 보드 ---------- */
// 규칙은 yeoreum-office/rules에 쌓여요. 비서들이 REST로 직접 쓸 때를 대비해
// title/text/body/from 처럼 다른 이름으로 들어온 칸도 함께 받아 줍니다.
function ruleScope(rule) {
  const raw = String((rule && (rule.scope || rule.target || rule.category)) || "");
  if (RULE_SCOPES.includes(raw)) return raw;
  if (/준형/.test(raw)) return "준형 님 규칙";
  if (/혜민/.test(raw)) return "혜민 님 규칙";
  return "공통 규칙";
}
function ruleTitle(rule) {
  return String((rule && (rule.title || rule.name || rule.heading)) || "제목 없는 규칙");
}
function ruleBody(rule) {
  return String((rule && (rule.text || rule.body || rule.rule || rule.content)) || "");
}
function ruleAuthor(rule) {
  return String((rule && (rule.author || rule.writer || rule.from)) || "");
}
function ruleTs(rule) {
  return tsNum((rule && (rule.ts || rule.updatedAt || rule.createdAt)) || 0);
}
function rulesList() {
  return Object.entries(cache.rules || {})
    .filter(([, v]) => v && typeof v === "object")
    .map(([key, v]) => Object.assign({}, v, { id: v.id || key }))
    .sort((a, b) => ruleTs(b) - ruleTs(a));
}
function ruleCardHtml(rule) {
  const scope = ruleScope(rule);
  const cls = RULE_SCOPE_CLS[scope] || "common";
  const ts = ruleTs(rule);
  const author = ruleAuthor(rule);
  return (
    '<article class="rule-card scope-' + cls + '">' +
    '<div class="rule-head">' +
    '<div class="rule-meta">' +
    '<span class="rule-badge">' + esc(scope) + "</span>" +
    (ts ? '<span class="rule-date">' + esc(dayKey(ts)) + " " + esc(fmtTime(ts)) + "</span>" : "") +
    (author ? '<span class="rule-author">작성: ' + esc(author) + "</span>" : "") +
    "</div>" +
    '<div class="rule-actions">' +
    '<button class="btn ghost tiny" type="button" data-rule-edit="' + esc(rule.id) + '">✏️ 편집</button>' +
    '<button class="btn ghost tiny" type="button" data-rule-del="' + esc(rule.id) + '" aria-label="규칙 삭제" title="규칙 삭제">🗑</button>' +
    "</div></div>" +
    '<h3 class="rule-title">' + esc(ruleTitle(rule)) + "</h3>" +
    '<p class="rule-text">' + esc(ruleBody(rule)) + "</p>" +
    "</article>"
  );
}
function renderRules() {
  const listEl = $("#ruleList");
  if (!listEl) return;
  const list = rulesList();
  if (!list.length) {
    listEl.innerHTML =
      '<div class="rule-empty">🎯 아직 적어 둔 규칙이 없어요.<br />+ 규칙 추가로 비서실 모두가 지킬 약속을 하나씩 남겨 보세요. 비서들도 이 보드(<code>yeoreum-office/rules</code>)를 그대로 읽어 갑니다.</div>';
    return;
  }
  listEl.innerHTML = list.map(ruleCardHtml).join("");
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

/* ---------- 13-b. 렌더: 비서현황 › 오늘의 비서 (이달의 일한 시간 순위) ---------- */
// 비서들이 남긴 대화·할일·일지·토론 기록의 시각을 이어 붙여 일한 시간을 어림해요.
// - 15분 안에 이어지는 기록은 한 번의 작업(session)으로 보고, 세션마다 기본 8분을 잡아요.
//   (기록이 하나뿐이면 8분, 여러 개가 이어지면 실제로 이어진 시간 + 마무리 4분을 더해요)
// - 비서가 직접 남긴 `yeoreum-office/worklogs/{id}` = { assistant, minutes, note, ts } 분은 그대로 더해요.
const WORK_CORE_ASSISTANTS = ["토르", "뮤즈", "스타크", "오둥이", "오팅이", "오즈"];
const WORK_BAR_COLORS = { "토르": "#f0949f", "뮤즈": "#b9a3e3", "스타크": "#8cbde3", "오둥이": "#8ecf9b", "오팅이": "#f3c46c", "오즈": "#f0a986" };
const WORK_BAR_FALLBACK = ["#f0949f", "#8cbde3", "#8ecf9b", "#b9a3e3", "#f3c46c", "#f0a986", "#9fd6cd", "#e9a7c4"];
const SEOUL_OFFSET_MS = 9 * 60 * 60 * 1000;
const WORK_GAP_MS = 15 * 60 * 1000;
const WORK_SESSION_MIN = 8;
const WORK_TAIL_MIN = 4;

// 이번 달(한국 시간)의 시작·끝과 몇 월인지
function seoulMonthRange(now = Date.now()) {
  const seoul = new Date(now + SEOUL_OFFSET_MS);
  const year = seoul.getUTCFullYear();
  const month = seoul.getUTCMonth() + 1;
  return {
    year,
    month,
    start: Date.UTC(year, month - 1, 1) - SEOUL_OFFSET_MS,
    end: Date.UTC(year, month, 1) - SEOUL_OFFSET_MS,
  };
}

// 한 세션(이어진 기록 묶음)의 일한 시간(분)
function sessionMinutes(stamps) {
  const list = Array.from(new Set(stamps.filter((t) => Number.isFinite(t) && t > 0))).sort((a, b) => a - b);
  let total = 0;
  let i = 0;
  while (i < list.length) {
    let j = i;
    while (j + 1 < list.length && list[j + 1] - list[j] <= WORK_GAP_MS) j += 1;
    const span = (list[j] - list[i]) / 60000;
    total += WORK_SESSION_MIN + span + (j > i ? WORK_TAIL_MIN : 0);
    i = j + 1;
  }
  return total;
}

function workBarColor(name, index) {
  if (WORK_BAR_COLORS[name]) return WORK_BAR_COLORS[name];
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) % 997;
  return WORK_BAR_FALLBACK[(hash + index) % WORK_BAR_FALLBACK.length];
}

function fmtWorkMinutes(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  if (total < 60) return total + "분";
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h + "시간" + (m ? " " + m + "분" : "");
}

// 순위에 올릴 비서 — 여섯 핵심 비서 + 비서현황에 추가로 등록된 비서
function workRankRoster() {
  const seen = new Set();
  const out = [];
  assistantList().forEach((a) => {
    const name = String(a.name || "").trim();
    if (!name || seen.has(name)) return;
    seen.add(name);
    out.push({ name, role: String(a.role || "").trim() || "비서", emoji: a.emoji || "", color: a.color || "" });
  });
  WORK_CORE_ASSISTANTS.forEach((name) => {
    if (seen.has(name)) return;
    seen.add(name);
    out.push({ name, role: "비서", emoji: "", color: "" });
  });
  return out;
}

// 비서별로 이번 달 기록 시각을 모아요 (대화 · 할일 · 일지 · 토론)
function workEventStamps() {
  const map = new Map();
  const add = (name, rawTs) => {
    const who = String(name || "").trim();
    const ts = tsNum(rawTs);
    if (!who || !ts) return;
    if (!map.has(who)) map.set(who, []);
    map.get(who).push(ts);
  };
  Object.values(cache.messages || {}).forEach((m) => add(fromName(m), m.ts));
  Object.values(cache.tasks || {}).forEach((t) => add(t.owner, t.ts));
  Object.values(cache.journals || {}).forEach((j) => add(j.author, j.ts || (j.date ? String(j.date) + "T00:00:00+09:00" : 0)));
  Object.values(cache.debates || {}).forEach((d) => {
    phase1Entries(d).forEach((e) => add(e.from, e.ts));
    phase2Entries(d).forEach((e) => add(e.from, e.ts));
  });
  return map;
}

function workRankData() {
  const range = seoulMonthRange();
  const limit = Math.min(range.end, Date.now() + 60000);
  const stamps = workEventStamps();
  const logs = Object.values(cache.worklogs || {});
  const rows = workRankRoster().map((person, index) => {
    const list = (stamps.get(person.name) || []).filter((t) => t >= range.start && t < limit);
    let minutes = sessionMinutes(list);
    logs.forEach((w) => {
      if (!w || String(w.assistant || "").trim() !== person.name) return;
      const ts = tsNum(w.ts);
      const value = Number(w.minutes);
      if (!(value > 0) || !ts || ts < range.start || ts >= range.end) return;
      minutes += Math.min(value, 24 * 60);
    });
    return Object.assign({}, person, { minutes: Math.max(0, Math.round(minutes)), order: index });
  });
  rows.sort((a, b) => b.minutes - a.minutes || a.order - b.order);
  return { range, rows };
}

// MAP_CHARS의 산리오 풍 스프라이트, 없으면 비서 아바타 이모지
function workSpriteHtml(name, small) {
  const char = MAP_CHARS.find((c) => c.name === name);
  if (char) {
    return '<img class="rank-sprite' + (small ? " small" : "") + '" src="' + char.img + '" alt="' + esc(name) + ' 캐릭터" loading="lazy" />';
  }
  const av = avatarOf(name);
  return '<span class="rank-emoji' + (small ? " small" : "") + '" style="background:' + esc(av.color) + '" aria-hidden="true">' + esc(av.emoji) + "</span>";
}

function renderWorkRank() {
  const card = $("#workRankCard");
  if (!card) return;
  const { range, rows } = workRankData();
  const monthLabel = range.month + "월";
  if (!rows.length) {
    card.innerHTML = '<div class="empty-hint">아직 비서 명단이 비어 있어요. 🌷</div>';
    return;
  }

  const top = rows[0];
  const least = rows.length > 1 ? rows[rows.length - 1] : null;
  const maxMinutes = Math.max(1, top.minutes);

  const heroHtml =
    '<section class="rank-hero" aria-label="이번 달 가장 열일한 비서">' +
    workSpriteHtml(top.name, false) +
    '<p class="rank-hero-name">' + esc(top.name) + "</p>" +
    '<p class="rank-hero-role">' + esc(top.role) + "</p>" +
    '<p class="rank-hero-time"><span aria-hidden="true">👑</span>' + esc(fmtWorkMinutes(top.minutes)) + "</p>" +
    '<p class="rank-hero-sub">' + monthLabel + " 1일부터 지금까지</p>" +
    "</section>";

  const leastHtml = least
    ? '<section class="rank-least" aria-label="이번 달 일 제일 적게 한 비서">' +
      '<p class="rank-least-badge"><span aria-hidden="true">🐢</span> 일 제일 적게 한 비서</p>' +
      workSpriteHtml(least.name, true) +
      '<p class="rank-least-name">' + esc(least.name) + "</p>" +
      '<p class="rank-least-role">' + esc(least.role) + "</p>" +
      '<p class="rank-least-time">' + esc(fmtWorkMinutes(least.minutes)) + "</p>" +
      "</section>"
    : "";

  const listHtml = rows
    .map((row, i) => {
      const medal = ["🥇", "🥈", "🥉"][i] || String(i + 1);
      const pct = row.minutes > 0 ? Math.max(4, Math.round((row.minutes / maxMinutes) * 100)) : 0;
      return (
        '<li class="rank-row' + (i < 3 ? " rank-top" + (i + 1) : "") + '">' +
        '<span class="rank-medal" aria-hidden="true">' + medal + "</span>" +
        '<span class="rank-who"><b class="rank-name">' + esc(row.name) + '</b><small class="rank-role">' + esc(row.role) + "</small></span>" +
        '<span class="rank-bar" aria-hidden="true"><i style="width:' + pct + "%;background:" + workBarColor(row.name, i) + '"></i></span>' +
        '<span class="rank-time">' + esc(fmtWorkMinutes(row.minutes)) + "</span>" +
        "</li>"
      );
    })
    .join("");

  card.innerHTML =
    '<div class="rank-duo">' + heroHtml + leastHtml + "</div>" +
    '<div class="rank-list-head"><h3>⏱️ ' + monthLabel + ' 일한 시간 순위</h3><span>' + rows.length + "명</span></div>" +
    '<ol class="rank-list">' + listHtml + "</ol>" +
    '<p class="rank-note">대화 · 할일 · 일지 · 토론 기록으로 자동 집계하고, 직접 남긴 작업시간도 더해요.</p>';
}

/* ---------- 14. 렌더: 일지 ---------- */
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

function openRuleForm(rule) {
  const isNew = !rule;
  const authorDefault = activeProfile || "혜민 님";
  openForm({
    title: isNew ? "규칙 추가" : "규칙 편집",
    fields: [
      { name: "scope", label: "구분", type: "select", options: RULE_SCOPES, value: rule ? ruleScope(rule) : "공통 규칙" },
      { name: "title", label: "규칙 제목", value: rule ? ruleTitle(rule) : "", placeholder: "예: 결제·예약은 꼭 승인받고 진행", required: true, maxLength: 80 },
      { name: "author", label: "작성자", type: "select", options: peopleNames(), value: rule ? ruleAuthor(rule) || authorDefault : authorDefault },
      { name: "text", label: "규칙 내용", type: "textarea", value: rule ? ruleBody(rule) : "", placeholder: "비서실 모두가 지킬 약속을 편하게 적어 주세요", required: true, rows: 6, maxLength: 2000 },
    ],
    onSubmit: async (values) => {
      const now = Date.now();
      const payload = Object.assign({}, rule || {}, {
        id: rule ? rule.id : uid("r"),
        scope: RULE_SCOPES.includes(values.scope) ? values.scope : "공통 규칙",
        title: values.title || "제목 없는 규칙",
        text: values.text || "",
        author: values.author || authorDefault,
        ts: rule ? ruleTs(rule) : now,
        updatedAt: now,
      });
      await dbSet("rules", payload.id, payload);
      closeForm();
      toast(isNew ? "규칙을 추가했어요" : "규칙을 저장했어요");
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
  $$("[data-work-sub]").forEach((btn) =>
    btn.addEventListener("click", () => switchWorkSub(btn.dataset.workSub))
  );
  $$("[data-assist-sub]").forEach((btn) =>
    btn.addEventListener("click", () => switchAssistSub(btn.dataset.assistSub))
  );
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-goto]");
    if (!btn) return;
    if (btn.dataset.channel) setChannel(btn.dataset.channel, true);
    switchTab(btn.dataset.goto, btn.dataset.workSub || btn.dataset.assistSub || "");
  });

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

  // '이전 대화 더 보기' — 누를 때마다 최근 창을 100건씩 넓혀요.
  const chatWindow = $("#chatWindow");
  if (chatWindow) {
    chatWindow.addEventListener("click", (event) => {
      if (event.target.closest("[data-chat-more]")) loadMoreMessages();
    });
  }

  // 🗣️ 토론
  const newDebateBtn = $("#newDebate");
  if (newDebateBtn) newDebateBtn.addEventListener("click", openDebateForm);

  const debateView = $("#debateView");
  if (debateView) {
    debateView.addEventListener("click", async (event) => {
      const del = event.target.closest("[data-debate-del]");
      if (del) {
        event.stopPropagation();
        const found = (cache.debates || {})[del.dataset.debateDel];
        if (found && confirm("‘" + found.title + "’ 토론을 지울까요? 1·2단 기록도 함께 사라져요.")) {
          if (activeDebateId === found.id) openDebate("");
          await dbRemove("debates", found.id);
          toast("토론을 지웠어요");
        }
        return;
      }
      const reveal = event.target.closest("[data-debate-reveal]");
      if (reveal) {
        await revealDebate(reveal.dataset.debateReveal);
        return;
      }
      const toResult = event.target.closest("[data-debate-to-result]");
      if (toResult) {
        await dbUpdate("debates", toResult.dataset.debateToResult, { phase: 3 });
        toast("결과 정리 단계로 넘겼어요");
        return;
      }
      if (event.target.closest("#debateBackBtn")) {
        openDebate("");
        return;
      }
      const open = event.target.closest("[data-debate-open]");
      if (open) openDebate(open.dataset.debateOpen);
    });

    debateView.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const card = event.target.closest("[data-debate-open]");
      if (!card || event.target.closest("button, input, select, textarea")) return;
      event.preventDefault();
      openDebate(card.dataset.debateOpen);
    });

    debateView.addEventListener("focusout", (event) => {
      // 입력칸에서 손을 떼면 그동안 들어온 새 데이터를 다시 그려요. 폼 안에서 칸만 옮기면 그대로 둬요.
      const next = event.relatedTarget;
      const detail = $("#debateDetail");
      if (next && detail && detail.contains(next)) return;
      setTimeout(() => { if (!debateEditing()) renderDebate(true); }, 0);
    });

    debateView.addEventListener("submit", async (event) => {
      const form = event.target.closest("form");
      if (!form) return;
      const id = form.dataset.debateP1Form || form.dataset.debateP2Form || form.dataset.debateResultForm;
      const debate = id ? (cache.debates || {})[id] : null;
      if (!debate) return;
      event.preventDefault();
      const values = {};
      new FormData(form).forEach((value, key) => { values[key] = String(value || "").trim(); });
      if (form.dataset.debateP1Form) await submitPhase1(debate, values);
      else if (form.dataset.debateP2Form) await submitPhase2(debate, values);
      else await submitResult(debate, values);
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

  // 💌 1:1 대화
  const dmForm = $("#dmForm");
  if (dmForm) {
    dmForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const input = $("#dmInput");
      const text = (input.value || "").trim();
      if (!text) return;
      input.value = "";
      await sendDm(text);
    });
  }

  const dmRoomsBar = $("#dmRoomsBar");
  if (dmRoomsBar) {
    dmRoomsBar.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-dm-room]");
      if (!btn) return;
      openDmRoom(btn.dataset.dmRoom);
    });
  }

  const dmNewRoom = $("#dmNewRoom");
  if (dmNewRoom) dmNewRoom.addEventListener("click", openDmRoomForm);

  const dmSenderChips = $("#dmSenderChips");
  if (dmSenderChips) {
    dmSenderChips.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-dm-sender]");
      if (!btn) return;
      chatFromValue = btn.dataset.dmSender;
      renderChatFrom();
      renderDm();
    });
  }

  const dmView = $("#dmView");
  if (dmView) {
    dmView.addEventListener("click", async (event) => {
      const del = event.target.closest("[data-dm-del]");
      if (del) {
        const room = currentDmRoom();
        if (!room) return;
        if (confirm("이 메시지를 지울까요?")) await dbRemoveAt("dm/" + room.id + "/" + del.dataset.dmDel);
        return;
      }
      const clear = event.target.closest("[data-dm-clear]");
      if (clear) {
        await clearDmRoom(clear.dataset.dmClear);
        return;
      }
      const remove = event.target.closest("[data-dm-room-del]");
      if (remove) await deleteDmRoom(remove.dataset.dmRoomDel);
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

  // 🎯 지휘 — 규칙 보드
  const addRule = $("#addRule");
  if (addRule) addRule.addEventListener("click", () => openRuleForm(null));
  const ruleList = $("#ruleList");
  if (ruleList) {
    ruleList.addEventListener("click", async (event) => {
      const edit = event.target.closest("[data-rule-edit]");
      if (edit) {
        const id = edit.dataset.ruleEdit;
        const found = (cache.rules || {})[id];
        if (found) openRuleForm(Object.assign({ id }, found));
        return;
      }
      const del = event.target.closest("[data-rule-del]");
      if (del) {
        const id = del.dataset.ruleDel;
        const found = (cache.rules || {})[id];
        if (found && confirm("‘" + ruleTitle(found) + "’ 규칙을 지울까요?")) {
          await dbRemove("rules", id);
          toast("규칙을 지웠어요");
        }
      }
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
  renderChat();
  renderDm();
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
    renderRules();
    renderAssistants();
    renderWorkRank();
    renderTasks();
    renderJournals();
    renderDebate();
    renderDm();
  };
  COLLECTIONS.forEach((col) => renderSubs[col].push(all));
}

async function boot() {
  registerRenderers();
  bindEvents();

  const cfg = resolveBootConfig();
  if (cfg && cfg.databaseURL) {
    // Firebase 모드에서는 샘플 글 2개를 먼저 그리지 않고,
    // 첫 스냅샷이 올 때까지 '대화를 불러오는 중...'만 보여 줘요.
    beginMsgBoot();
    updateModeUI();
    setConnState("connecting");
    // 첫 스냅샷 전에도 정적 HTML의 예시 숫자가 남지 않게 빈 상태를 한 번 그려 줘요.
    renderHero();
    renderSummary();
    renderChat();
    renderMapAssistants();
  } else {
    initLocal();
    updateModeUI();
  }
  if (activeProfile) {
    setActiveProfile(activeProfile, { save: false });
  }

  const initialTab = (location.hash || "#map").slice(1);
  switchTab(initialTab);

  if (cfg && cfg.databaseURL) {
    try {
      await connectFirebase(cfg, { save: false });
    } catch (err) {
      console.warn("저장된 Firebase 설정으로 연결하지 못했어요", err);
      endMsgBoot(false);
      initLocal();
      setConnState("local");
      renderChat();
      toast("저장된 Firebase 설정으로 연결하지 못해 로컬 모드로 열었어요");
    }
  }
}

boot();

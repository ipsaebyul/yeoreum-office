/* ==========================================================
   여름이네 비서실 — Cloudflare Worker 쓰기 프록시 (단일 파일 · 의존성 0)
   · Firebase 로그인(ID 토큰)을 확인한 허브 사용자만 GitHub data/에 커밋할 수 있어요.
   · 읽기(GET)는 GitHub Pages가 그대로 제공하고, 이 Worker는 쓰기(POST/PATCH)만 담당합니다.
   · 토큰·키는 모두 Cloudflare Secret/Variables(env)에만 있고 코드에는 없습니다.

   환경변수(env)
     GITHUB_TOKEN         (Secret, 필수)  fine-grained PAT · ipsaebyul/yeoreum-office · Contents Read and write
     FIREBASE_WEB_API_KEY (Secret, 필수)  Firebase 웹 API 키 (ID 토큰 검증용)
     GITHUB_REPO          (Var,   선택)  기본 "ipsaebyul/yeoreum-office"
     GITHUB_BRANCH        (Var,   선택)  기본 "main"
     ALLOWED_ORIGIN       (Var,   선택)  기본 "https://ipsaebyul.github.io" (쉼표로 여러 개 가능)
     ALLOWED_EMAILS       (Var,   선택)  비우면 Firebase 프로젝트의 로그인된 모든 사용자 허용

   API
     GET   /api/health
     POST  /api/board/card            { project, card:{ title, summary, status, assignees, link } }
     PATCH /api/board/card            { project, id, patch:{ status, title, summary, assignees, note, link, draft } }
     POST  /api/board/comment         { project, id, author, text }      — 카드 댓글 추가 (완료 주소·메모)
     POST  /api/discussion            { title, body, participants, link, status }
     POST  /api/discussion/comment    { file, author, text }            — 댓글 추가
                                       { file, status, conclusion_lines, conclusion_short }  — 결론·상태 갱신
   ========================================================== */

const DEFAULT_REPO = "ipsaebyul/yeoreum-office";
const DEFAULT_BRANCH = "main";
const DEFAULT_ORIGIN = "https://ipsaebyul.github.io";

const PROJECTS = ["yeonmot", "nyamkong", "content", "designhub", "events", "commons"];
const PREFIX = { yeonmot: "ym", nyamkong: "nk", content: "ct", designhub: "dh", events: "ev", commons: "cm" };
const STATUSES = ["요청", "진행", "막힘", "대기", "완료"];
const DISC_STATUSES = ["논의중", "요청", "보류", "확정"];
const ASSIGNEES = ["토르", "뮤즈", "스타크", "클로드", "오둥이", "오팅이", "오즈", "관리자 님", "가족 계정"];
const DISC_PARTICIPANTS = ["전체", "토르", "뮤즈", "스타크", "클로드", "오둥이", "오팅이", "오즈", "관리자 님", "가족 계정"];
const MAX_BODY_BYTES = 200 * 1024;
const MAX_COMMENT_CHARS = 2000;

/* ───────────────────────── entry ───────────────────────── */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    try {
      if (url.pathname === "/api/health" && request.method === "GET") {
        return json({
          ok: true,
          service: "yeoreum-office-hub-worker",
          repo: env.GITHUB_REPO || DEFAULT_REPO,
          branch: env.GITHUB_BRANCH || DEFAULT_BRANCH,
          writeReady: !!(env.GITHUB_TOKEN && env.FIREBASE_WEB_API_KEY),
          time: new Date().toISOString(),
        }, 200, cors);
      }

      if (!url.pathname.startsWith("/api/")) {
        return fail(404, "not_found", "없는 주소예요.", cors);
      }

      // ── 인증: Firebase ID 토큰 검증 ──
      const auth = await verifyFirebase(request, env);
      if (!auth.ok) return fail(401, "unauthorized", auth.message || "로그인이 필요해요.", cors);

      let body = {};
      if (request.method === "POST" || request.method === "PATCH") {
        const raw = await request.text();
        if (raw.length > MAX_BODY_BYTES) return fail(413, "too_large", "보내는 내용이 너무 커요.", cors);
        if (raw) {
          try { body = JSON.parse(raw); } catch (e) { return fail(400, "bad_json", "JSON 형식이 아니에요.", cors); }
        }
      }

      if (request.method === "POST" && url.pathname === "/api/board/card") {
        return await handleAddCard(env, body, auth, cors);
      }
      if (request.method === "PATCH" && url.pathname === "/api/board/card") {
        return await handlePatchCard(env, body, auth, cors);
      }
      if (request.method === "POST" && url.pathname === "/api/board/comment") {
        return await handleBoardComment(env, body, auth, cors);
      }
      if (request.method === "POST" && url.pathname === "/api/discussion") {
        return await handleNewDiscussion(env, body, auth, cors);
      }
      if (request.method === "POST" && url.pathname === "/api/discussion/comment") {
        return await handleDiscussionComment(env, body, auth, cors);
      }
      return fail(404, "not_found", "없는 API 주소예요.", cors);
    } catch (err) {
      return fail(500, "server_error", String((err && err.message) || err || "서버 오류"), cors);
    }
  },
};

/* ───────────────────────── CORS / response ───────────────────────── */
function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const list = String(env.ALLOWED_ORIGIN || DEFAULT_ORIGIN).split(",").map((s) => s.trim()).filter(Boolean);
  const allowAll = list.includes("*");
  const picked = allowAll ? "*" : (list.includes(origin) ? origin : list[0] || DEFAULT_ORIGIN);
  return {
    "Access-Control-Allow-Origin": picked,
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET,POST,PATCH,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Max-Age": "86400",
  };
}

function json(obj, status, cors) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, cors || {}),
  });
}

function fail(status, code, message, cors) {
  return json({ ok: false, error: { code, message } }, status, cors);
}

/* ───────────────────────── auth ───────────────────────── */
async function verifyFirebase(request, env) {
  const h = request.headers.get("Authorization") || "";
  const m = h.match(/^Bearer\s+(.+)$/i);
  if (!m) return { ok: false, message: "로그인 토큰이 없어요. 허브에 로그인한 뒤 다시 시도해 주세요." };
  const idToken = m[1].trim();
  const key = env.FIREBASE_WEB_API_KEY;
  if (!key) return { ok: false, message: "서버에 FIREBASE_WEB_API_KEY 설정이 없어요." };

  let res;
  try {
    res = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=" + encodeURIComponent(key), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
    });
  } catch (e) {
    return { ok: false, message: "Firebase에 연결하지 못했어요." };
  }
  if (!res.ok) return { ok: false, message: "로그인 정보를 확인하지 못했어요. 다시 로그인해 주세요." };
  let data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  const u = data && data.users && data.users[0];
  if (!u || !u.localId) return { ok: false, message: "유효하지 않은 로그인 토큰이에요." };

  const allowEmails = String(env.ALLOWED_EMAILS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const email = String(u.email || "").toLowerCase();
  if (allowEmails.length && !allowEmails.includes(email)) {
    return { ok: false, message: "이 계정은 쓰기 권한이 없어요." };
  }
  return { ok: true, uid: u.localId, email };
}

/* ───────────────────────── GitHub contents API ───────────────────────── */
function b64ToUtf8(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function utf8ToB64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

async function ghFetch(env, apiPath, init) {
  const repo = env.GITHUB_REPO || DEFAULT_REPO;
  const headers = Object.assign({
    "Authorization": "Bearer " + (env.GITHUB_TOKEN || ""),
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "yeoreum-office-hub-worker",
  }, (init && init.headers) || {});
  return await fetch(`https://api.github.com/repos/${repo}/${apiPath}`, Object.assign({}, init, { headers }));
}

async function ghGetFile(env, filePath) {
  const branch = env.GITHUB_BRANCH || DEFAULT_BRANCH;
  const res = await ghFetch(env, `contents/${encodePath(filePath)}?ref=${encodeURIComponent(branch)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub 읽기 실패 (${res.status})`);
  const data = await res.json();
  const b64 = String(data.content || "").replace(/\n/g, "");
  return { sha: data.sha, text: b64ToUtf8(b64), data };
}

async function ghPutFile(env, filePath, text, message, sha) {
  const branch = env.GITHUB_BRANCH || DEFAULT_BRANCH;
  const payload = { message, content: utf8ToB64(text), branch };
  if (sha) payload.sha = sha;
  return await ghFetch(env, `contents/${encodePath(filePath)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

function encodePath(p) {
  return String(p).split("/").map((seg) => encodeURIComponent(seg)).join("/");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* 기존 파일을 읽고 mutate → 저장. sha 충돌(409/422) 시 최신 파일로 다시 시도해요. */
async function updateJsonFile(env, filePath, mutate, message, attempts = 4) {
  let lastErr = null;
  for (let i = 0; i < attempts; i++) {
    const cur = await ghGetFile(env, filePath);
    if (!cur) throw new HttpError(404, "파일을 찾지 못했어요: " + filePath);
    let obj;
    try { obj = JSON.parse(cur.text); } catch (e) { throw new HttpError(500, "저장소 JSON을 읽지 못했어요: " + filePath); }
    const next = await mutate(obj);
    const msg = typeof message === "function" ? message(next) : message;
    const text = JSON.stringify(next, null, 2) + "\n";
    const res = await ghPutFile(env, filePath, text, msg, cur.sha);
    if (res.ok) {
      const data = await res.json();
      return { obj: next, data, commit: commitInfo(data) };
    }
    if (res.status === 409 || res.status === 422) {
      lastErr = new HttpError(409, "다른 곳에서 먼저 수정됐어요. 다시 시도해 주세요.");
      await sleep(120 * (i + 1));
      continue;
    }
    const detail = (await res.text()).slice(0, 240);
    throw new HttpError(502, `GitHub 저장 실패 (${res.status}): ${detail}`);
  }
  throw lastErr || new HttpError(409, "GitHub 저장을 마치지 못했어요.");
}

function commitInfo(data) {
  const c = data && data.commit;
  const sha = c && c.sha ? String(c.sha) : "";
  return { short: sha.slice(0, 7), sha, url: c && c.html_url ? c.html_url : null };
}

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/* ───────────────────────── helpers ───────────────────────── */
function nowKST() {
  const d = new Date(Date.now() + 9 * 3600 * 1000);
  return d.toISOString().slice(0, 19) + "+09:00";
}
function todayKST() {
  const d = new Date(Date.now() + 9 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}
function randomId(n = 8) {
  const bytes = new Uint8Array(Math.ceil(n / 2));
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").slice(0, n);
}
function cleanText(v, max) {
  let s = String(v == null ? "" : v).replace(/\r\n/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim();
  if (s.length > max) s = s.slice(0, max);
  return s;
}
function safeUrl(v) {
  const s = cleanText(v, 500);
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.protocol === "http:" || u.protocol === "https:") return u.toString();
  } catch (e) { /* ignore */ }
  return null;
}
function safeDraftPath(v) {
  const s = cleanText(v, 200);
  if (!s) return null;
  if (!/^drafts\/[A-Za-z0-9._-]+\.md$/.test(s)) return null;
  return s;
}
function slugify(title) {
  const s = String(title || "").toLowerCase().trim()
    .replace(/[^a-z0-9가-힣]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28);
  return s || "topic";
}

/* ───────────────────────── POST /api/board/card ───────────────────────── */
async function handleAddCard(env, body, auth, cors) {
  const project = String(body.project || "");
  if (!PROJECTS.includes(project)) return fail(400, "bad_project", "알 수 없는 프로젝트예요.", cors);
  const c = body.card || {};
  const title = cleanText(c.title, 120);
  if (!title) return fail(400, "missing_title", "작업 제목이 필요해요.", cors);
  const status = STATUSES.includes(c.status) ? c.status : "요청";
  const assignees = Array.isArray(c.assignees) ? c.assignees.filter((a) => ASSIGNEES.includes(a)) : [];
  const card = {
    id: `${PREFIX[project]}-${randomId(8)}`,
    title,
    status,
    summary: cleanText(c.summary || "", 300),
    assignees,
    updated: todayKST(),
    created: todayKST(),
    link: safeUrl(c.link),
  };
  const author = cleanText(body.author || "관리자 님", 20);
  const filePath = `data/boards/${project}.json`;
  const message = `feat(board): ${project} 카드 추가 — ${title} [${author}]`;

  let result;
  try {
    result = await updateJsonFile(env, filePath, (board) => {
      board.cards = Array.isArray(board.cards) ? board.cards : [];
      board.cards.unshift(card);
      board.updated = todayKST();
      board.exported_at = nowKST();
      return board;
    }, message);
  } catch (e) {
    return fail(e.status || 500, "github_error", e.message || "저장하지 못했어요.", cors);
  }
  return json({ ok: true, card, commit: result.commit, updated: result.obj.updated }, 200, cors);
}

/* ───────────────────────── PATCH /api/board/card ───────────────────────── */
async function handlePatchCard(env, body, auth, cors) {
  const project = String(body.project || "");
  if (!PROJECTS.includes(project)) return fail(400, "bad_project", "알 수 없는 프로젝트예요.", cors);
  const id = cleanText(body.id, 40);
  if (!id) return fail(400, "missing_id", "카드 id가 필요해요.", cors);
  const p = body.patch || {};
  const patch = {};
  if ("status" in p) {
    if (!STATUSES.includes(p.status)) return fail(400, "bad_status", "상태는 요청·진행·막힘·대기·완료 중 하나여야 해요.", cors);
    patch.status = p.status;
  }
  if ("title" in p) {
    const t = cleanText(p.title, 120);
    if (!t) return fail(400, "bad_title", "제목은 비울 수 없어요.", cors);
    patch.title = t;
  }
  if ("summary" in p) patch.summary = cleanText(p.summary, 300);
  if ("note" in p) patch.note = cleanText(p.note, 20000);
  if ("assignees" in p) patch.assignees = Array.isArray(p.assignees) ? p.assignees.filter((a) => ASSIGNEES.includes(a)) : [];
  if ("link" in p) patch.link = safeUrl(p.link);
  if ("draft" in p) patch.draft = safeDraftPath(p.draft);
  if (!Object.keys(patch).length) return fail(400, "empty_patch", "바꿀 내용이 없어요.", cors);

  const author = cleanText(body.author || "관리자 님", 20);
  const filePath = `data/boards/${project}.json`;
  let updatedCard = null;
  let result;
  try {
    result = await updateJsonFile(env, filePath, (board) => {
      const cards = Array.isArray(board.cards) ? board.cards : [];
      const idx = cards.findIndex((c) => c && c.id === id);
      if (idx < 0) throw new HttpError(404, "카드를 찾지 못했어요.");
      const merged = Object.assign({}, cards[idx], patch, { updated: todayKST() });
      if ("draft" in patch && !patch.draft) delete merged.draft;
      cards[idx] = merged;
      updatedCard = merged;
      board.cards = cards;
      board.updated = todayKST();
      board.exported_at = nowKST();
      return board;
    }, () => `fix(board): ${project} 카드 수정 — ${updatedCard ? updatedCard.title : id} · ${Object.keys(patch).join(",")} [${author}]`);
  } catch (e) {
    return fail(e.status || 500, e.status === 404 ? "not_found" : "github_error", e.message || "저장하지 못했어요.", cors);
  }
  return json({ ok: true, card: updatedCard, commit: result.commit, updated: result.obj.updated }, 200, cors);
}

/* ───────────────────────── POST /api/board/comment ───────────────────────── */
async function handleBoardComment(env, body, auth, cors) {
  const project = String(body.project || "");
  if (!PROJECTS.includes(project)) return fail(400, "bad_project", "알 수 없는 프로젝트예요.", cors);
  const id = cleanText(body.id, 40);
  if (!id) return fail(400, "missing_id", "카드 id가 필요해요.", cors);

  if (typeof body.text !== "string" || !body.text.trim()) {
    return fail(400, "empty_text", "댓글 내용을 비울 수 없어요.", cors);
  }
  // cleanText 는 앞뒤 공백·제어문자를 정리하고 max 길이로 자르므로, 한 글자 더 읽어 초과를 판별해요.
  const text = cleanText(body.text, MAX_COMMENT_CHARS + 1);
  if (!text) return fail(400, "empty_text", "댓글 내용을 비울 수 없어요.", cors);
  if (text.length > MAX_COMMENT_CHARS) {
    return fail(400, "too_long", `댓글은 ${MAX_COMMENT_CHARS}자까지 쓸 수 있어요.`, cors);
  }

  const author = cleanText(body.author, 20) || "관리자 님";
  const comment = { id: "bc-" + randomId(8), author, text, ts: nowKST() };
  const filePath = `data/boards/${project}.json`;
  let updatedCard = null;
  let result;
  try {
    result = await updateJsonFile(env, filePath, (board) => {
      const cards = Array.isArray(board.cards) ? board.cards : [];
      const idx = cards.findIndex((c) => c && c.id === id);
      if (idx < 0) throw new HttpError(404, "카드를 찾지 못했어요.");
      const target = Object.assign({}, cards[idx]);
      target.comments = Array.isArray(target.comments) ? target.comments.slice() : [];
      target.comments.push(comment);
      target.updated = todayKST();
      cards[idx] = target;
      updatedCard = target;
      board.cards = cards;
      board.updated = todayKST();
      board.exported_at = nowKST();
      return board;
    }, () => `feat(board): ${project} 카드 댓글 — ${updatedCard ? updatedCard.title : id} [${author}]`);
  } catch (e) {
    return fail(e.status || 500, e.status === 404 ? "card_not_found" : "github_error", e.message || "저장하지 못했어요.", cors);
  }
  return json({ ok: true, comment, card: updatedCard, commit: result.commit, updated: result.obj.updated }, 200, cors);
}

/* ───────────────────────── POST /api/discussion ───────────────────────── */
async function handleNewDiscussion(env, body, auth, cors) {
  const title = cleanText(body.title, 120);
  if (!title) return fail(400, "missing_title", "안건 제목이 필요해요.", cors);
  const status = DISC_STATUSES.includes(body.status) ? body.status : "논의중";
  const participants = Array.isArray(body.participants) && body.participants.length
    ? body.participants.filter((x) => DISC_PARTICIPANTS.includes(x))
    : ["전체"];
  const text = cleanText(body.body || "", 20000);
  const link = safeUrl(body.link);
  const date = todayKST();
  const file = `${date}-${slugify(title)}-${randomId(3)}.json`;
  const id = `ds-${randomId(8)}`;
  const author = cleanText(body.author || "관리자 님", 20);
  const thread = {
    schema: 1,
    id,
    file,
    title,
    status,
    participants: participants.length ? participants : ["전체"],
    project: "commons",
    created: date,
    updated: date,
    link,
    conclusion_short: "",
    conclusion_lines: [],
    body: text,
    draft: null,
    comments: [],
  };
  const filePath = `data/discussions/${file}`;
  let res;
  try {
    res = await ghPutFile(env, filePath, JSON.stringify(thread, null, 2) + "\n",
      `feat(discussion): 새 안건 — ${title} [${author}]`, null);
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 240);
      return fail(502, "github_error", `GitHub 저장 실패 (${res.status}): ${detail}`, cors);
    }
  } catch (e) {
    return fail(502, "github_error", String(e.message || e), cors);
  }
  const data = await res.json();
  const commit = commitInfo(data);

  // index.json 갱신 (실패해도 새 안건 파일은 이미 커밋됨 — 경고만 남겨요)
  let indexWarning = null;
  try {
    const meta = {
      file, id, title, status, updated: date, participants: thread.participants,
      project: thread.project, comments: 0, draft: null,
    };
    await updateJsonFile(env, "data/discussions/index.json", (idx) => {
      idx.threads = Array.isArray(idx.threads) ? idx.threads : [];
      idx.threads = idx.threads.filter((t) => t && t.file !== file);
      idx.threads.unshift(meta);
      idx.updated = date;
      return idx;
    }, `chore(discussion): index 갱신 — ${title}`, 3);
  } catch (e) {
    indexWarning = "안건 파일은 저장됐지만 index.json 갱신이 늦어졌어요: " + (e.message || e);
  }

  return json({ ok: true, thread, file, commit, warning: indexWarning }, 200, cors);
}

/* ───────────────────────── POST /api/discussion/comment ───────────────────────── */
async function handleDiscussionComment(env, body, auth, cors) {
  const file = cleanText(body.file, 160);
  if (!/^[0-9A-Za-z가-힣._-]+\.json$/.test(file)) return fail(400, "bad_file", "토론 파일 이름이 올바르지 않아요.", cors);

  const hasText = typeof body.text === "string" && body.text.trim().length > 0;
  const hasConclusion = ("status" in body) || ("conclusion_lines" in body) || ("conclusion_short" in body);
  if (!hasText && !hasConclusion) return fail(400, "empty", "댓글 내용이나 결론이 필요해요.", cors);

  const author = ASSIGNEES.includes(body.author) ? body.author : "관리자 님";
  const text = hasText ? cleanText(body.text, 20000) : "";
  if (hasText && !text) return fail(400, "empty_text", "댓글 내용이 비어 있어요.", cors);
  if ("status" in body && body.status != null && !DISC_STATUSES.includes(body.status)) {
    return fail(400, "bad_status", "토론 상태는 논의중·요청·보류·확정 중 하나여야 해요.", cors);
  }
  let conclusionLines = null;
  if ("conclusion_lines" in body) {
    if (!Array.isArray(body.conclusion_lines)) return fail(400, "bad_conclusion", "결론은 줄 목록이어야 해요.", cors);
    conclusionLines = body.conclusion_lines.map((l) => cleanText(l, 300)).filter(Boolean).slice(0, 3);
  }
  const conclusionShort = "conclusion_short" in body ? cleanText(body.conclusion_short || "", 400) : null;

  const comment = hasText ? { id: "c-" + randomId(8), author, time: nowKST(), text } : null;
  const filePath = `data/discussions/${file}`;
  let updated = null;
  let result;
  try {
    result = await updateJsonFile(env, filePath, (thread) => {
      thread.comments = Array.isArray(thread.comments) ? thread.comments : [];
      if (comment) thread.comments.push(comment);
      if ("status" in body && body.status != null) thread.status = body.status;
      if (conclusionLines !== null) thread.conclusion_lines = conclusionLines;
      if (conclusionShort !== null) thread.conclusion_short = conclusionShort;
      thread.updated = todayKST();
      updated = thread;
      return thread;
    }, () => comment
        ? `feat(discussion): ${updated ? updated.title : file} — 새 댓글 [${author}]`
        : `feat(discussion): ${updated ? updated.title : file} — 결론·상태 갱신 (${updated ? updated.status : ""}) [${author}]`);
  } catch (e) {
    return fail(e.status || 500, e.status === 404 ? "not_found" : "github_error", e.message || "저장하지 못했어요.", cors);
  }
  return json({ ok: true, comment, discussion: updated, commit: result.commit }, 200, cors);
}

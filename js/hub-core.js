/* ==========================================================
   여름이네 비서실 — GitHub 허브 공통 모듈
   · data/*.json 읽기 / Cloudflare Worker 쓰기 / 마크다운 렌더
   ========================================================== */

export const CFG = Object.assign(
  { WORKER_URL: "", REPO: "ipsaebyul/yeoreum-office", BRANCH: "main", DATA_BASE: "data/", REPO_URL: "https://github.com/ipsaebyul/yeoreum-office" },
  window.HUB_CONFIG || {}
);

export const STATUS_ORDER = ["요청", "진행", "막힘", "대기", "완료"];
export const STATUS_TONE = { 요청: "req", 진행: "prog", 막힘: "block", 대기: "wait", 완료: "done" };
export const STATUS_DESC = {
  요청: "확인하면 진행돼요", 진행: "잘 돌아가고 있어요", 막힘: "승인·도움이 필요해요",
  대기: "다음 차례를 기다려요", 완료: "끝난 일이에요",
};
export const DISC_STATUS_ORDER = ["논의중", "요청", "보류", "확정", "완료"];
export const DISC_TONE = { 논의중: "talk", 요청: "req", 보류: "hold", 확정: "done", 완료: "closed" };

export const ASSISTANTS = [
  { name: "토르", tone: "tor", img: "assets/chars/tor.png" },
  { name: "뮤즈", tone: "muse", img: "assets/chars/muse.png" },
  { name: "스타크", tone: "stark", img: "assets/chars/stark.png" },
  { name: "클로드", tone: "claude", img: "assets/chars/claude.svg" },
  { name: "오둥이", tone: "odung", img: "assets/chars/odung.png" },
  { name: "오팅이", tone: "oting", img: "assets/chars/oting.png" },
  { name: "오즈", tone: "oz", img: "assets/chars/oz.png" },
  { name: "비전", tone: "vision", emoji: "💎" },
  { name: "피에트로", tone: "pietro", emoji: "🪽" },
  { name: "혜민님", tone: "admin", emoji: "👑" },
  { name: "준형님", tone: "family", emoji: "🌟" },
  { name: "전체", tone: "all", emoji: "👥" },
];
/* 예전 data/*.json에 남은 표기 → 화면 표기 (데이터는 그대로 두고 화면에서만 이어 보여요) */
const NAME_ALIASES = { "관리자 님": "혜민님", "가족 계정": "준형님" };
export function canonName(name) {
  return NAME_ALIASES[name] || name;
}
/* 화면 표기 → Worker 허용 표기 (canonName의 역방향). Worker는 배포본 그대로 두고 쓰기 요청에서만 맞춰 보내요 */
const WIRE_ALIASES = { "혜민님": "관리자 님", "준형님": "가족 계정" };
export function toWireName(name) {
  return WIRE_ALIASES[name] || name;
}
const AMAP = Object.fromEntries(ASSISTANTS.map((a) => [a.name, a]));

for (const [oldName, newName] of Object.entries(NAME_ALIASES)) {
  if (AMAP[newName] && !AMAP[oldName]) AMAP[oldName] = AMAP[newName];
}

export function assistant(name) {
  return AMAP[canonName(name)] || AMAP[name] || { name, tone: "all", emoji: "🙂" };
}

export function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function isWriteEnabled() {
  return !!String(CFG.WORKER_URL || "").trim();
}

/* ───────────── auth token (hub-auth.js 가 노출) ───────────── */
export async function getAuthToken() {
  try {
    if (window.__yeoreumAuth && typeof window.__yeoreumAuth.getIdToken === "function") {
      return await window.__yeoreumAuth.getIdToken();
    }
  } catch (e) { /* ignore */ }
  return null;
}

/* ───────────── data loading ───────────── */
export async function fetchText(path) {
  const base = CFG.DATA_BASE.endsWith("/") ? CFG.DATA_BASE : CFG.DATA_BASE + "/";
  const url = base + path + (path.includes("?") ? "&" : "?") + "v=" + Date.now();
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`${path} (${res.status})`);
  return await res.text();
}

export async function fetchJSON(path) {
  return JSON.parse(await fetchText(path));
}

export async function loadRules() {
  return await fetchJSON("rules.json");
}

export async function loadBoard(project) {
  return await fetchJSON(`boards/${project}.json`);
}

export async function loadAllBoards(rules) {
  const projects = (rules && rules.projects) || [];
  const out = await Promise.all(projects.map(async (p) => {
    try {
      const b = await loadBoard(p.id);
      return Object.assign({}, p, b, { project: p.id });
    } catch (e) {
      return Object.assign({}, p, { project: p.id, cards: [], error: String(e && e.message || e) });
    }
  }));
  return out;
}

export async function loadDiscussions() {
  const idx = await fetchJSON("discussions/index.json");
  const files = (idx.threads || []).map((t) => t.file);
  const threads = await Promise.all(files.map(async (f) => {
    try {
      const d = await fetchJSON(`discussions/${f}`);
      d.file = d.file || f;
      return d;
    } catch (e) {
      return null;
    }
  }));
  return { index: idx, threads: threads.filter(Boolean) };
}

/* ───────────── Worker write API ───────────── */
export async function apiWrite(method, path, body) {
  if (!isWriteEnabled()) {
    const err = new Error("쓰기 연동 전이에요 — Worker를 연결하면 바로 저장돼요");
    err.code = "worker_not_configured";
    throw err;
  }
  const token = await getAuthToken();
  if (!token) {
    const err = new Error("로그인 정보를 확인하고 있어요. 잠시 후 다시 시도해 주세요.");
    err.code = "no_auth";
    throw err;
  }
  const url = CFG.WORKER_URL.replace(/\/+$/, "") + path;
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
      body: JSON.stringify(body || {}),
    });
  } catch (e) {
    throw new Error("Worker에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.");
  }
  let data = null;
  try { data = await res.json(); } catch (e) { /* ignore */ }
  if (!res.ok || !data || data.ok === false) {
    const msg = (data && data.error && data.error.message) || (data && data.message) || `요청에 실패했어요 (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    err.code = (data && data.error && data.error.code) || null;
    throw err;
  }
  return data;
}

/* ───────────── UI helpers ───────────── */
export function avatarChip(name, opts = {}) {
  const a = assistant(name);
  const shown = canonName(name);
  const cls = `who ${a.tone}${opts.small ? " sm" : ""}`;
  const img = a.img
    ? `<span class="av ac-${a.tone}"><img src="${a.img}" alt="" loading="lazy"></span>`
    : `<span class="av ac-${a.tone} emoji">${a.emoji || "🙂"}</span>`;
  return `<span class="${cls}">${img}${esc(shown)}</span>`;
}

export function statusChip(status, kind = "card") {
  const tone = kind === "disc" ? (DISC_TONE[status] || "talk") : (STATUS_TONE[status] || "req");
  return `<span class="st ${tone}"><i></i>${esc(status)}</span>`;
}

export function fmtShortDate(d) {
  if (!d) return "";
  const s = String(d).slice(0, 10);
  const m = s.match(/^\d{4}-(\d{2})-(\d{2})$/);
  return m ? `${m[1]}.${m[2]}` : s;
}

export function fmtDateKo(d) {
  if (!d) return "";
  const s = String(d).slice(0, 10);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return s;
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const days = ["일", "월", "화", "수", "목", "금", "토"];
  return `${m[1]}.${m[2]}.${m[3]} (${days[dt.getDay()]})`;
}

export function fmtTimeKo(iso) {
  if (!iso) return "";
  const m = String(iso).match(/^\d{4}-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (m) return `${m[1]}.${m[2]} ${m[3]}:${m[4]}`;
  return fmtShortDate(iso);
}

export function weekLabel(now = new Date()) {
  const y = now.getFullYear(), m = now.getMonth() + 1, d = now.getDate();
  const ord = ["", "첫째", "둘째", "셋째", "넷째", "다섯째"];
  return `${m}월 ${ord[Math.min(5, Math.ceil(d / 7))]} 주`;
}

export function weekStart(now = new Date()) {
  const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = dt.getDay(); // 0 Sun
  const diff = day === 0 ? 6 : day - 1; // Monday start
  dt.setDate(dt.getDate() - diff);
  return dt;
}

export function dateStr(dt) {
  const y = dt.getFullYear(), m = String(dt.getMonth() + 1).padStart(2, "0"), d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

let toastTimer = null;
export function toast(msg, tone = "ok") {
  let el = document.getElementById("hubToast");
  if (!el) {
    el = document.createElement("div");
    el.id = "hubToast";
    el.className = "hub-toast";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.className = `hub-toast show ${tone}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = "hub-toast " + tone; }, 3200);
}

/* ───────────── safe markdown renderer ───────────── */
const URL_RE = /https?:\/\/[^\s<>()"']+/g;

function inlineMd(raw) {
  let s = esc(raw);
  const links = [];
  const stash = (html) => {
    const key = `\u0000L${links.length}\u0000`;
    links.push(html);
    return key;
  };
  // markdown links [text](url)
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (m, t, u) => {
    return stash(`<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`);
  });
  // bare urls
  s = s.replace(URL_RE, (u) => stash(`<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`));
  // bold / italic / inline code
  s = s.replace(/`([^`\n]+)`/g, "<code>$1</code>");
  s = s.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  s = s.replace(/\u0000L(\d+)\u0000/g, (m, i) => links[Number(i)] || "");
  return s;
}

function isTableSep(line) {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line || "");
}

function splitRow(line) {
  let l = line.trim();
  if (l.startsWith("|")) l = l.slice(1);
  if (l.endsWith("|")) l = l.slice(0, -1);
  return l.split("|").map((c) => c.trim());
}

export function renderMarkdown(md, opts = {}) {
  const src = String(md == null ? "" : md).replace(/\r\n/g, "\n").replace(/\ufffd/g, "");
  const lines = src.split("\n");
  const out = [];
  let i = 0;
  let para = [];
  const flushPara = () => {
    if (para.length) {
      out.push(`<p>${para.map(inlineMd).join("<br>")}</p>`);
      para = [];
    }
  };
  while (i < lines.length) {
    const line = lines[i];
    // code fence
    if (/^```/.test(line.trim())) {
      flushPara();
      const buf = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i].trim())) { buf.push(lines[i]); i++; }
      i++;
      out.push(`<pre><code>${esc(buf.join("\n"))}</code></pre>`);
      continue;
    }
    // blank
    if (!line.trim()) { flushPara(); i++; continue; }
    // hr
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { flushPara(); out.push("<hr>"); i++; continue; }
    // heading
    const hm = line.match(/^(#{1,4})\s+(.*)$/);
    if (hm) {
      flushPara();
      const lvl = Math.min(4, hm[1].length + 2); // # -> h3, ## -> h3? keep ## -> h4
      const tag = hm[1].length <= 2 ? "h4" : "h5";
      out.push(`<${tag}>${inlineMd(hm[2].trim())}</${tag}>`);
      i++; continue;
    }
    // table
    if (line.includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      flushPara();
      const head = splitRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      let html = `<div class="md-table-wrap"><table class="md-table"><thead><tr>${head.map((h) => `<th>${inlineMd(h)}</th>`).join("")}</tr></thead><tbody>`;
      for (const r of rows) {
        html += `<tr>${head.map((_, ci) => `<td>${inlineMd(r[ci] || "")}</td>`).join("")}</tr>`;
      }
      html += "</tbody></table></div>";
      out.push(html);
      continue;
    }
    // blockquote
    if (/^\s*>\s?/.test(line)) {
      flushPara();
      const buf = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*>\s?/, ""));
        i++;
      }
      const inner = buf.map((l) => (l.trim() ? `<p>${inlineMd(l)}</p>` : "")).join("");
      out.push(`<blockquote>${inner}</blockquote>`);
      continue;
    }
    // unordered list (incl. task list)
    if (/^\s*[-*+]\s+/.test(line)) {
      flushPara();
      const items = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        let t = lines[i].replace(/^\s*[-*+]\s+/, "");
        const tm = t.match(/^\[([ xX])\]\s+(.*)$/);
        if (tm) {
          items.push(`<li class="task"><span class="chk ${tm[1].toLowerCase() === "x" ? "on" : ""}"></span><span>${inlineMd(tm[2])}</span></li>`);
        } else {
          items.push(`<li>${inlineMd(t)}</li>`);
        }
        i++;
      }
      out.push(`<ul>${items.join("")}</ul>`);
      continue;
    }
    // ordered list
    if (/^\s*\d+[.)]\s+/.test(line)) {
      flushPara();
      const items = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(`<li>${inlineMd(lines[i].replace(/^\s*\d+[.)]\s+/, ""))}</li>`);
        i++;
      }
      out.push(`<ol>${items.join("")}</ol>`);
      continue;
    }
    para.push(line.trim());
    i++;
  }
  flushPara();
  return out.join("\n");
}

/* 댓글용: 문단/줄바꿈 + 굵게/코드/링크만 */
export function renderComment(text) {
  const blocks = String(text == null ? "" : text).replace(/\r\n/g, "\n").split(/\n{2,}/);
  return blocks.map((b) => {
    const lines = b.split("\n").map((l) => {
      let s = l;
      const li = /^\s*[-*•]\s+/.test(s);
      if (li) s = "• " + s.replace(/^\s*[-*•]\s+/, "");
      return inlineMd(s);
    });
    return `<p>${lines.join("<br>")}</p>`;
  }).join("");
}

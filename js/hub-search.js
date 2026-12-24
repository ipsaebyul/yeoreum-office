/* 전역 검색 — 상단 바에서 보드 카드(제목·요약·본문·담당·댓글)와 토론(제목·본문·결론·참여·댓글)을
   한 번에 찾아요. 데이터는 첫 포커스/입력 때만 불러오고(지연 로딩), 검색은 전부 브라우저 안에서 해요. */
import {
  esc, canonName, fmtShortDate, statusChip,
  loadRules, loadAllBoards, loadDiscussions,
} from "./hub-core.js";

const MOBILE_QUERY = "(max-width: 899px)";
const isMobile = () => window.matchMedia(MOBILE_QUERY).matches;
const MAX_RESULTS = 40;

let items = null;          // 검색 색인 (한 번만 만들어요)
let loadingPromise = null;
let results = [];
let tokens = [];
let active = -1;
let timer = null;

/* 저장(새 카드·댓글·상태) 뒤에는 다음 검색 때 색인을 다시 만들어요 */
window.__yeoreumSearchReset = () => { items = null; loadingPromise = null; };

/* ───────────── DOM ───────────── */
const host = document.querySelector(".hdr");
const hdrRight = document.querySelector(".hdr-right");
if (host && hdrRight) initSearch();
else console.warn("[hub-search] .hdr/.hdr-right 를 찾지 못해 전역 검색을 붙이지 못했어요.");

function initSearch() {
  const gs = document.createElement("div");
  gs.className = "gs";
  gs.id = "globalSearch";
  gs.innerHTML = `
    <button type="button" class="gs-btn" id="gsBtn" aria-label="전체 검색 열기" aria-expanded="false">🔍</button>
    <div class="gs-box" role="search">
      <span class="gs-ico" aria-hidden="true">🔍</span>
      <input id="gsInput" class="gs-input" type="search" inputmode="search" enterkeyhint="search"
        placeholder="보드·본문·댓글·토론 검색" autocomplete="off" autocapitalize="off" spellcheck="false"
        aria-label="비서실 전체 검색" aria-controls="gsPanel" aria-expanded="false">
      <button type="button" class="gs-clear" id="gsClear" aria-label="검색어 지우기" hidden>✕</button>
      <kbd class="gs-kbd" aria-hidden="true">/</kbd>
      <button type="button" class="gs-cancel" id="gsCancel">닫기</button>
    </div>
    <div class="gs-panel" id="gsPanel" role="region" aria-label="검색 결과">
      <div class="gs-head"><span class="gs-n" id="gsCount" aria-live="polite">검색 준비 중</span><span class="gs-sub" id="gsSub"></span></div>
      <div class="gs-list" id="gsList" role="list"></div>
    </div>`;
  hdrRight.insertBefore(gs, hdrRight.firstChild);

  const backdrop = document.createElement("div");
  backdrop.className = "gs-backdrop";
  backdrop.id = "gsBackdrop";
  backdrop.hidden = true;
  document.body.appendChild(backdrop);

  const input = gs.querySelector("#gsInput");
  const btn = gs.querySelector("#gsBtn");
  const clearBtn = gs.querySelector("#gsClear");
  const cancelBtn = gs.querySelector("#gsCancel");
  const countEl = gs.querySelector("#gsCount");
  const subEl = gs.querySelector("#gsSub");
  const listEl = gs.querySelector("#gsList");

  const isOpen = () => gs.classList.contains("open");

  function openSearch(focusInput) {
    gs.classList.add("open");
    host.classList.add("gs-host");
    input.setAttribute("aria-expanded", "true");
    btn.setAttribute("aria-expanded", "true");
    if (isMobile()) backdrop.hidden = false;
    if (focusInput) {
      try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
    }
    if (items) runSearch();
    else {
      renderLoading();
      ensureIndex()
        .then(() => { if (isOpen()) runSearch(); })
        .catch((e) => { renderError(e); });
    }
  }

  function closeSearch() {
    gs.classList.remove("open");
    host.classList.remove("gs-host");
    backdrop.hidden = true;
    input.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-expanded", "false");
    active = -1;
  }

  function clearInput() {
    input.value = "";
    syncClear();
    if (isOpen()) runSearch();
    input.focus();
  }

  function syncClear() {
    clearBtn.hidden = !input.value.length;
  }

  function scheduleSearch() {
    clearTimeout(timer);
    timer = setTimeout(() => { if (isOpen()) runSearch(); }, 60);
  }

  /* ───────────── 입력 · 열기/닫기 ───────────── */
  btn.addEventListener("click", () => { openSearch(true); });

  input.addEventListener("focus", () => { if (!isOpen()) openSearch(false); });

  input.addEventListener("input", () => {
    syncClear();
    scheduleSearch();
  });

  // 한글 조합(IME) 중간 상태로 결과가 깜빡이지 않게 조합이 끝난 뒤 한 번 더 찾아요
  input.addEventListener("compositionend", () => {
    syncClear();
    scheduleSearch();
  });

  clearBtn.addEventListener("click", clearInput);
  cancelBtn.addEventListener("click", () => closeSearch());

  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") {
      if (!results.length) return;
      e.preventDefault();
      setActive((active + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      if (!results.length) return;
      e.preventDefault();
      setActive(active <= 0 ? results.length - 1 : active - 1);
    } else if (e.key === "Enter") {
      if (!results.length) return;
      e.preventDefault();
      const it = results[active >= 0 ? active : 0];
      if (it) openItem(it);
    }
  });

  backdrop.addEventListener("mousedown", (e) => {
    if (e.target === backdrop) closeSearch();
  });

  document.addEventListener("mousedown", (e) => {
    if (!isOpen()) return;
    if (gs.contains(e.target)) return;
    closeSearch();
  });

  window.addEventListener("resize", () => {
    if (!isOpen()) return;
    backdrop.hidden = !isMobile();
  });

  document.addEventListener("keydown", (e) => {
    const t = e.target;
    const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
    const key = String(e.key || "").toLowerCase();
    if ((e.metaKey || e.ctrlKey) && key === "k") {
      e.preventDefault();
      if (isOpen() && document.activeElement === input) closeSearch();
      else openSearch(true);
      return;
    }
    if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      openSearch(true);
      return;
    }
    if (e.key === "Escape" && isOpen()) {
      e.preventDefault();
      e.stopPropagation();
      closeSearch();
      if (document.activeElement === input) input.blur();
    }
  });

  /* ───────────── 색인 (지연 로딩) ───────────── */
  function ensureIndex() {
    if (items) return Promise.resolve(items);
    if (!loadingPromise) {
      loadingPromise = (async () => {
        const rules = await loadRules();
        const [boards, disc] = await Promise.all([loadAllBoards(rules), loadDiscussions()]);
        items = buildIndex(rules, boards, disc);
        return items;
      })().catch((e) => {
        loadingPromise = null;
        throw e;
      });
    }
    return loadingPromise;
  }

  /* ───────────── 렌더 ───────────── */
  function renderLoading() {
    countEl.textContent = "불러오는 중…";
    subEl.textContent = "";
    listEl.innerHTML = `<div class="gs-empty">검색할 데이터를 불러오고 있어요…</div>`;
  }

  function renderError(e) {
    console.error(e);
    countEl.textContent = "불러오지 못했어요";
    subEl.textContent = "";
    listEl.innerHTML = `<div class="gs-empty">검색할 데이터를 불러오지 못했어요.<br>${esc((e && e.message) || e)}</div>`;
  }

  function renderIdle() {
    countEl.textContent = items ? `전체 ${items.length}건 색인됨` : "검색 준비 중";
    subEl.textContent = isMobile() ? "" : "↑↓ 이동 · Enter 열기 · Esc 닫기";
    listEl.innerHTML = items
      ? `<div class="gs-empty">제목 · 요약 · 본문 · 담당 · 댓글 · 토론을 한 번에 찾아요.<br>찾고 싶은 단어를 입력해 보세요.</div>`
      : `<div class="gs-empty">검색할 데이터를 불러오고 있어요…</div>`;
    results = [];
    active = -1;
  }

  function runSearch() {
    const raw = input.value.trim();
    const toks = raw.toLowerCase().split(/\s+/).filter(Boolean);
    tokens = toks;
    if (!items) { renderLoading(); return; }
    if (!toks.length) { renderIdle(); return; }
    const all = search(toks);
    results = all.slice(0, MAX_RESULTS);
    active = -1;
    if (!all.length) {
      countEl.textContent = "검색 결과 0건";
      subEl.textContent = "";
      listEl.innerHTML = `<div class="gs-empty">‘${esc(raw)}’에 맞는 결과가 없어요.<br>다른 단어나 더 짧은 단어로 찾아보세요.</div>`;
      return;
    }
    countEl.textContent = `검색 결과 ${all.length}건`;
    subEl.textContent = all.length > results.length
      ? `상위 ${results.length}건 표시`
      : (isMobile() ? "" : "↑↓ 이동 · Enter 열기 · Esc 닫기");
    listEl.innerHTML = results.map((it, i) => itemHtml(it, i, toks)).join("") +
      (all.length > results.length ? `<div class="gs-more">${all.length - results.length}건 더 있어요 — 단어를 더 넣으면 좁혀져요</div>` : "");
    listEl.querySelectorAll(".gs-item").forEach((el) => {
      el.addEventListener("click", () => {
        const it = results[Number(el.dataset.i)];
        if (it) openItem(it);
      });
      el.addEventListener("mousemove", () => setActive(Number(el.dataset.i), false));
    });
    listEl.scrollTop = 0;
  }

  function setActive(i, scroll = true) {
    if (i === active) return;
    active = i;
    listEl.querySelectorAll(".gs-item").forEach((el) => {
      const on = Number(el.dataset.i) === i;
      el.classList.toggle("is-on", on);
      el.setAttribute("aria-selected", on ? "true" : "false");
      if (on && scroll) el.scrollIntoView({ block: "nearest" });
    });
  }

  function itemHtml(it, i, toks) {
    const badge = it.kind === "disc"
      ? `<span class="gs-badge disc">💬 ${esc(it.projectLabel)} 토론</span>`
      : `<span class="gs-badge">${esc(it.emoji)} ${esc(it.projectLabel)}</span>`;
    const snip = snippetHtml(it, toks);
    return `<button type="button" class="gs-item" role="listitem" data-i="${i}" aria-selected="false">
      <span class="gs-item-top">${badge}${statusChip(it.status, it.kind === "disc" ? "disc" : "card")}<span class="gs-date">${esc(fmtShortDate(it.updated))}</span></span>
      <span class="gs-title">${highlight(it.title, toks)}</span>
      ${snip}
    </button>`;
  }

  /* ───────────── 결과 열기 ───────────── */
  function openItem(it) {
    closeSearch();
    if (it.kind === "card") {
      if (typeof window.__yeoreumBoardNav === "function") {
        Promise.resolve(window.__yeoreumBoardNav(it.project, it.id)).then((ok) => {
          if (!ok) location.href = `board.html?p=${encodeURIComponent(it.project)}&c=${encodeURIComponent(it.id)}`;
        }).catch(() => {
          location.href = `board.html?p=${encodeURIComponent(it.project)}&c=${encodeURIComponent(it.id)}`;
        });
      } else {
        location.href = `board.html?p=${encodeURIComponent(it.project)}&c=${encodeURIComponent(it.id)}`;
      }
      return;
    }
    if (typeof window.__yeoreumDiscussionNav === "function") {
      let ok = false;
      try { ok = window.__yeoreumDiscussionNav(it.id); } catch (e) { ok = false; }
      if (ok) return;
    }
    location.href = `discussion.html?d=${encodeURIComponent(it.id)}`;
  }
}

/* ───────────── 검색 색인 만들기 ───────────── */
function buildIndex(rules, boards, disc) {
  const out = [];
  for (const b of boards) {
    const p = {
      id: b.project || b.id,
      label: b.short || b.title || b.project,
      emoji: b.emoji || "📋",
    };
    for (const c of (b.cards || [])) {
      const title = String(c.title || "");
      const fields = [{ key: "title", text: plain(title) }];
      if (c.summary) fields.push({ key: "summary", label: "요약", text: plain(c.summary) });
      if (c.note) fields.push({ key: "note", label: "본문", text: plain(c.note) });
      if (Array.isArray(c.assignees) && c.assignees.length) {
        fields.push({ key: "assignees", label: "담당", text: c.assignees.map(canonName).join(", ") });
      }
      for (const cm of (Array.isArray(c.comments) ? c.comments : [])) {
        fields.push({ key: "comment", label: "댓글", text: plain(cm.text), who: canonName(cm.author || "") });
      }
      out.push(makeItem({
        kind: "card", project: p.id, projectLabel: p.label, emoji: p.emoji,
        id: c.id, title: plain(title) || title || "(제목 없음)",
        status: c.status || "요청", updated: c.updated || "", fields,
      }));
    }
  }
  const projects = (rules && rules.projects) || [];
  for (const t of (disc && disc.threads) || []) {
    const pr = projects.find((p) => p.id === t.project);
    const title = String(t.title || "");
    const fields = [{ key: "title", text: plain(title) }];
    if (t.body) fields.push({ key: "body", label: "본문", text: plain(t.body) });
    if (t.conclusion_short) fields.push({ key: "conclusion", label: "결론", text: plain(t.conclusion_short) });
    for (const l of (Array.isArray(t.conclusion_lines) ? t.conclusion_lines : [])) {
      fields.push({ key: "conclusion", label: "결론", text: plain(l) });
    }
    if (Array.isArray(t.participants) && t.participants.length) {
      fields.push({ key: "participants", label: "참여", text: t.participants.map(canonName).join(", ") });
    }
    for (const cm of (Array.isArray(t.comments) ? t.comments : [])) {
      fields.push({ key: "comment", label: "댓글", text: plain(cm.text), who: canonName(cm.author || "") });
    }
    out.push(makeItem({
      kind: "disc", project: t.project || "commons",
      projectLabel: pr ? (pr.short || pr.title || "토론") : "토론", emoji: "💬",
      id: t.id, file: t.file || "", title: plain(title) || title || "(제목 없음)",
      status: t.status || "논의중", updated: t.updated || "", fields,
    }));
  }
  return out;
}

function makeItem(it) {
  it.hay = it.fields.map((f) => (f.who ? f.who + " " : "") + f.text).join("\n").toLowerCase();
  return it;
}

const FIELD_WEIGHT = {
  title: 60, summary: 24, conclusion: 22, note: 16, body: 16,
  comment: 10, assignees: 9, participants: 9,
};

function search(toks) {
  const out = [];
  for (const it of items) {
    if (!toks.every((t) => it.hay.includes(t))) continue;
    let score = 0;
    for (const f of it.fields) {
      const txt = ((f.who ? f.who + " " : "") + f.text).toLowerCase();
      if (!toks.some((t) => txt.includes(t))) continue;
      score = Math.max(score, FIELD_WEIGHT[f.key] || 5);
      if (toks.every((t) => txt.includes(t))) score += 8;
      if (!toks.every((t) => txt.includes(t))) score += 2;
    }
    out.push({ it, score });
  }
  out.sort((a, b) => (b.score - a.score) || String(b.it.updated).localeCompare(String(a.it.updated)));
  return out.map((r) => r.it);
}

/* ───────────── 본문 다듬기 · 스니펫 · 하이라이트 ───────────── */
function plain(s) {
  return String(s == null ? "" : s)
    .replace(/\r\n/g, "\n")
    .replace(/```/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, " $1 ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*>\s?/gm, "")
    .replace(/^\s*[-*+]\s+(\[[ xX]\]\s+)?/gm, "")
    .replace(/^\s*\d+[.)]\s+/gm, "")
    .replace(/[|*_`~]/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n+/g, " ")
    .trim();
}

function escRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function highlight(text, toks) {
  const src = String(text == null ? "" : text);
  if (!src || !toks || !toks.length) return esc(src);
  const re = new RegExp("(" + toks.slice().sort((a, b) => b.length - a.length).map(escRe).join("|") + ")", "gi");
  return src.split(re).map((part, i) => (i % 2 ? `<mark>${esc(part)}</mark>` : esc(part))).join("");
}

const SNIPPET_ORDER = ["note", "summary", "conclusion", "comment", "body", "assignees", "participants"];

function snippetHtml(it, toks) {
  let field = null;
  let hit = -1;
  let whoOnly = false;
  outer: for (const key of SNIPPET_ORDER) {
    for (const f of it.fields) {
      if (f.key !== key) continue;
      const low = (f.text || "").toLowerCase();
      let idx = -1;
      for (const t of toks) {
        const i = low.indexOf(t);
        if (i >= 0 && (idx < 0 || i < idx)) idx = i;
      }
      if (idx >= 0) { field = f; hit = idx; break outer; }
      const wl = (f.who || "").toLowerCase();
      if (wl && toks.some((t) => wl.includes(t))) { field = f; whoOnly = true; break outer; }
    }
  }
  if (!field) {
    // 제목에서만 맞았을 때는 요약(없으면 본문 앞부분)을 살짝 보여 줘요
    const f = it.fields.find((x) => x.key === "summary") || it.fields.find((x) => x.key === "note");
    if (!f || !f.text) return "";
    return `<span class="gs-snip"><b>${esc(f.label)}</b>${esc(clip(f.text, 0, 74))}</span>`;
  }
  const label = field.label || "제목";
  if (whoOnly) {
    const text = field.text ? ` — ${clip(field.text, 0, 56)}` : "";
    return `<span class="gs-snip"><b>${esc(label)}</b>${highlight(field.who || "", toks)}${esc(text)}</span>`;
  }
  const from = Math.max(0, hit - 28);
  const to = Math.min(field.text.length, hit + 64);
  let start = from;
  let end = to;
  if (start > 0) {
    const sp = field.text.indexOf(" ", start);
    if (sp >= 0 && sp < hit) start = sp + 1;
  }
  if (end < field.text.length) {
    const sp = field.text.lastIndexOf(" ", end);
    if (sp > hit) end = sp;
  }
  const piece = field.text.slice(start, end);
  const prefix = field.who ? `${field.who} · ` : "";
  return `<span class="gs-snip"><b>${esc(label)}</b>${esc(prefix)}${start > 0 ? "…" : ""}${highlight(piece, toks)}${end < field.text.length ? "…" : ""}</span>`;
}

function clip(text, start, len) {
  const s = String(text || "").slice(start, start + len);
  return start + len < String(text || "").length ? s + "…" : s;
}

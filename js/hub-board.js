/* 프로젝트 보드 — data/boards/{project}.json 을 읽어 칸반/표/목록으로 그리고,
   Worker 연결 시 카드 추가·상태 변경을 GitHub data/에 커밋해요 */
import {
  CFG, STATUS_ORDER, STATUS_TONE, ASSISTANTS, esc, fmtShortDate, fmtDateKo, fmtTimeKo, assistant, canonName, toWireName,
  loadRules, loadBoard, fetchText, renderMarkdown, renderComment, avatarChip, statusChip,
  isWriteEnabled, apiWrite, toast, dateStr,
} from "./hub-core.js";

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const draftCache = new Map();
const DRAFT_LIMIT = 4500;
const CMT_LIMIT = 2000;
const CMT_OPTIONS = ASSISTANTS.filter((a) => a.name !== "전체").map((a) => a.name);

/* 작성자 기억 — 마지막으로 고른 작성자를 localStorage에 저장하고, 선택 전에는 저장을 막아요 */
const AUTHOR_KEY = "yeoreum_hub_author";
function savedAuthor(options) {
  try {
    const v = (localStorage.getItem(AUTHOR_KEY) || "").trim();
    return options.includes(v) ? v : "";
  } catch (e) { return ""; }
}
function rememberAuthor(v) {
  try {
    if (v) localStorage.setItem(AUTHOR_KEY, v);
    else localStorage.removeItem(AUTHOR_KEY);
  } catch (e) { /* 저장소를 못 쓰는 브라우저는 기억하지 않아요 */ }
}
const state = {
  rules: null, projects: [], projectId: params.get("p") || params.get("project") || "nyamkong", board: null,
  mode: window.matchMedia("(max-width: 899px)").matches ? "table" : "kanban",
  who: "전체", status: "전체", expanded: new Set(), card: null, newDraft: null,
  cmtAuthor: savedAuthor(CMT_OPTIONS), cmtText: "", cmtCardId: null,
  busy: false,
};

function isMobile() { return window.matchMedia("(max-width: 899px)").matches; }
function writeBadge() {
  return isWriteEnabled()
    ? `<span class="wbadge on">✍️ 쓰기 연결됨 — 저장하면 GitHub data/에 바로 커밋돼요</span>`
    : `<span class="wbadge off">🔒 쓰기 연동 전 — 보기 전용 (Worker 연결 후 바로 저장돼요)</span>`;
}

/* ───────────── data ───────────── */
async function load() {
  try {
    const rules = await loadRules();
    state.rules = rules;
    state.projects = rules.projects || [];
    if (!state.projects.some((p) => p.id === state.projectId)) state.projectId = state.projects[0]?.id || "nyamkong";
    await reloadBoard();
    render();
    const c = params.get("c") || params.get("card");
    if (c) {
      const card = (state.board.cards || []).find((x) => x.id === c);
      if (card) openCard(card);
    }
  } catch (e) {
    console.error(e);
    $("#boardTitle").textContent = "보드를 불러오지 못했어요";
    $("#boardSub").innerHTML = `<span>${esc(e.message || e)}</span>`;
    $("#kanban").innerHTML = `<div class="empty-card">데이터를 불러오지 못했어요: ${esc(e.message || e)}</div>`;
  }
}

async function reloadBoard() {
  const b = await loadBoard(state.projectId);
  b.cards = Array.isArray(b.cards) ? b.cards : [];
  state.board = b;
}

/* ───────────── header / chips / filters ───────────── */
function projectMeta() {
  return state.projects.find((p) => p.id === state.projectId) || { id: state.projectId, title: state.board?.short || state.projectId, emoji: "📋", short: state.board?.short || state.projectId };
}

function renderHeader() {
  const p = projectMeta();
  const b = state.board;
  document.title = `여름이네 비서실 — ${p.emoji || "📋"} ${b.short || p.short || p.title}`;
  $("#crumbName").textContent = b.short || p.short || p.title;
  $("#boardTitle").textContent = `${b.emoji || p.emoji || "📋"} ${b.title ? String(b.title).replace(/^[^\s]+\s/, "") : (p.title || "")}`.trim();
  const team = (b.team || p.team || []).slice(0, 5).map((n) => avatarChip(n, { small: true })).join("");
  let extra = "";
  if (state.projectId === "commons" && b.logs_summary) {
    extra = `<span class="mini">일지·결정사항 로그 ${b.logs_summary.total}건 · ${esc(b.logs_summary.first || "")} ~ ${esc(b.logs_summary.last || "")}</span>`;
  }
  $("#boardSub").innerHTML = `${team}<span class="mini">📄 data/boards/${esc(state.projectId)}.json · ${b.cards.length}건</span><span class="mini">🕒 ${esc(fmtShortDate(b.updated || ""))} 업데이트</span>${extra}`;
  const pulse = $("#repoPulse");
  if (pulse) pulse.textContent = `📦 data/boards/${state.projectId}.json · ${b.cards.length}건`;
  document.querySelectorAll("#projectChips .pchip").forEach((a) => {
    a.classList.toggle("on", a.dataset.p === state.projectId);
  });
}

function renderChips() {
  const box = $("#projectChips");
  box.innerHTML = state.projects.map((p) => {
    const b = state.board && state.projectId === p.id ? state.board : null;
    const cnt = b ? ` <span class="cnt">${b.cards.length}</span>` : "";
    return `<a class="pchip${p.id === state.projectId ? " on" : ""}" href="board.html?p=${encodeURIComponent(p.id)}" data-p="${esc(p.id)}">${esc(p.emoji)} ${esc(p.short || p.title)}${cnt}</a>`;
  }).join("") + `<a class="pchip" href="discussion.html">💬 토론·규칙</a>`;
}

function whoList() {
  const b = state.board;
  const seen = new Set([...(b.team || []), ...b.cards.flatMap((c) => c.assignees || [])].map(canonName));
  const order = ASSISTANTS.map((a) => a.name);
  return order.filter((n) => seen.has(n));
}

function renderFilters() {
  const b = state.board;
  const who = ["전체", ...whoList()];
  const sts = ["전체", ...STATUS_ORDER];
  const cnt = (s) => b.cards.filter((c) => c.status === s).length;
  $("#filters").innerHTML = `
    <span class="flabel">담당</span>
    ${who.map((w) => `<button type="button" class="fchip${state.who === w ? " on" : ""}" data-who="${esc(w)}">${esc(w)}</button>`).join("")}
    <span class="flabel">상태</span>
    ${sts.map((s) => `<button type="button" class="fchip${state.status === s ? " on" : ""}" data-status="${esc(s)}">${esc(s)}${s !== "전체" ? `<span class="cnt">${cnt(s)}</span>` : ""}</button>`).join("")}
    <span class="grow"></span>
    <button type="button" class="fchip" id="btnReload" title="data/에서 다시 불러오기">↻ 새로고침</button>
    ${writeBadge()}`;
  $("#filters").querySelectorAll("[data-who]").forEach((btn) => {
    btn.onclick = () => { state.who = btn.dataset.who; render(); };
  });
  $("#filters").querySelectorAll("[data-status]").forEach((btn) => {
    btn.onclick = () => { state.status = btn.dataset.status; render(); };
  });
  const rb = $("#btnReload");
  if (rb) rb.onclick = async () => { try { await reloadBoard(); render(); toast("data/에서 다시 불러왔어요", "ok"); } catch (e) { toast("불러오지 못했어요: " + e.message, "err"); } };
}

function filteredCards() {
  return (state.board.cards || []).filter((c) => {
    if (state.who !== "전체" && !(c.assignees || []).some((a) => canonName(a) === state.who)) return false;
    if (state.status !== "전체" && c.status !== state.status) return false;
    return true;
  });
}

/* ───────────── card bits ───────────── */
function flagFor(c) {
  if (c.status === "막힘") return `<span class="kflag">⚠ 승인 필요</span>`;
  if (c.status === "대기") return `<span class="kflag warn">🕒 승인·확인 대기</span>`;
  return "";
}

function cmtCount(c) {
  return Array.isArray(c.comments) ? c.comments.length : 0;
}

function cmtBadge(c) {
  const n = cmtCount(c);
  return n > 0 ? `<span class="kcmt" title="댓글 ${n}개">💬 ${n}</span>` : "";
}

function kcardHtml(c) {
  const draft = c.draft ? `<div class="klink"><span class="mono-path">📄 ${esc(c.draft)}</span></div>` : "";
  const flag = flagFor(c);
  const who = (c.assignees || []).slice(0, 3).map((n) => avatarChip(n, { small: true })).join("");
  const tick = c.status === "완료" ? `<span class="tick" title="완료">✓</span>` : "";
  return `<button type="button" class="kcard" data-card="${esc(c.id)}">
    <div class="kt">${esc(c.title)}</div>
    ${c.summary ? `<div class="kd">${esc(c.summary)}</div>` : ""}
    ${draft}${flag}
    <div class="kf">${tick}${who}${cmtBadge(c)}<span class="date">${esc(fmtShortDate(c.updated))}</span></div>
  </button>`;
}

function mcardHtml(c) {
  const who = (c.assignees || []).slice(0, 3).map((n) => avatarChip(n, { small: true })).join("");
  const draft = c.draft ? `<div class="klink"><span class="mono-path">📄 ${esc(c.draft)}</span></div>` : "";
  return `<button type="button" class="mcard r-${STATUS_TONE[c.status] || "req"}" data-card="${esc(c.id)}">
    <div class="mt">${esc(c.title)}</div>
    ${c.summary ? `<div class="md">${esc(c.summary)}</div>` : ""}
    ${draft}${flagFor(c)}
    <div class="mf">${who}${cmtBadge(c)}<span class="date">${esc(fmtShortDate(c.updated))}</span></div>
  </button>`;
}

function bindCards(root) {
  root.querySelectorAll("[data-card]").forEach((el) => {
    el.onclick = () => {
      const card = (state.board.cards || []).find((c) => c.id === el.dataset.card);
      if (card) openCard(card);
    };
  });
  root.querySelectorAll("[data-expand]").forEach((el) => {
    el.onclick = () => { state.expanded.add(el.dataset.expand); render(); };
  });
}

/* ───────────── views ───────────── */
const COL_LIMIT = 12;
const LIST_LIMIT = 15;

function renderKanban() {
  const cards = filteredCards();
  const box = $("#kanban");
  box.innerHTML = STATUS_ORDER.map((st) => {
    const list = cards.filter((c) => c.status === st);
    const key = `col-${st}`;
    const open = state.expanded.has(key);
    const shown = open ? list : list.slice(0, COL_LIMIT);
    const more = list.length - shown.length;
    return `<section class="col c-${STATUS_TONE[st]}${list.length ? "" : " empty"}" data-col="${esc(st)}">
      <div class="col-h">${statusChip(st)}<span class="cnt">${list.length}</span></div>
      ${shown.map(kcardHtml).join("")}
      ${more > 0 ? `<button type="button" class="cmore" data-expand="${esc(key)}">+ ${more}건 더 보기</button>` : ""}
    </section>`;
  }).join("");
  bindCards(box);
}

function renderTable() {
  const cards = filteredCards().slice().sort((a, b) => {
    const d = STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status);
    return d !== 0 ? d : String(b.updated).localeCompare(String(a.updated));
  });
  const box = $("#tableView");
  if (!cards.length) {
    box.innerHTML = `<div class="empty-card" style="margin:14px">조건에 맞는 카드가 없어요.</div>`;
    return;
  }
  box.innerHTML = `<table class="btable">
    <thead><tr><th>상태</th><th>작업</th><th>담당</th><th>업데이트</th><th>링크</th></tr></thead>
    <tbody>${cards.map((c) => `<tr data-card="${esc(c.id)}">
      <td>${statusChip(c.status)}</td>
      <td class="t-title">${esc(c.title)}${c.summary ? `<small>${esc(c.summary)}</small>` : ""}</td>
      <td class="t-who">${(c.assignees || []).map((n) => avatarChip(n, { small: true })).join("")}</td>
      <td class="t-date">${esc(fmtShortDate(c.updated))}</td>
      <td class="t-link">${c.link ? "열기 ↗" : (c.draft ? "초안 📄" : "—")}</td>
    </tr>`).join("")}</tbody></table>`;
  bindCards(box);
}

function renderList() {
  const cards = filteredCards();
  const box = $("#listView");
  const parts = [];
  for (const st of STATUS_ORDER) {
    const list = cards.filter((c) => c.status === st);
    if (!list.length) continue;
    const key = `grp-${st}`;
    const open = state.expanded.has(key);
    const shown = open ? list : list.slice(0, LIST_LIMIT);
    const more = list.length - shown.length;
    parts.push(`<div class="mgrp">
      <div class="msec-t">${statusChip(st)}<span class="cnt">${list.length}건</span></div>
      ${shown.map(mcardHtml).join("")}
      ${more > 0 ? `<button type="button" class="cmore" data-expand="${esc(key)}">+ ${more}건 더 보기</button>` : ""}
    </div>`);
  }
  box.innerHTML = parts.join("") || `<div class="empty-card">조건에 맞는 카드가 없어요.</div>`;
  bindCards(box);
}

function updateViewVisibility() {
  const mob = isMobile();
  const kanban = $("#kanban"), table = $("#tableView"), list = $("#listView");
  kanban.hidden = state.mode !== "kanban";
  table.hidden = !(state.mode === "table" && !mob);
  list.hidden = !(state.mode === "table" && mob);
  $("#viewKanban").classList.toggle("on", state.mode === "kanban");
  $("#viewTable").classList.toggle("on", state.mode === "table");
}

function renderNote() {
  const b = state.board;
  const p = state.projectId;
  const total = b.cards.length;
  const path = `data/boards/${p}.json`;
  if (p === "commons" && b.logs_summary) {
    $("#boardNote").innerHTML = `<span>📋 <b>비서실 공통</b> — 결정사항·일지 로그 ${total}건${b.logs_summary.latest?.length ? ` · 최신: <b>${esc(b.logs_summary.latest[0].title)}</b>` : ""}</span><span class="rt">규칙은 <a href="discussion.html#rules" style="color:#5F7E58;font-weight:700;text-decoration:none">토론·규칙 →</a></span>`;
    return;
  }
  $("#boardNote").innerHTML = `<span>📄 이 보드는 저장소의 <b class="mono-path">${esc(path)}</b> 한 파일이에요 — 바뀐 내용은 GitHub에 커밋되고 허브는 1분 안팎 뒤 반영돼요.</span><span class="rt">상태 5종: 요청 · 진행 · 막힘 · 대기 · 완료</span>`;
}

function render() {
  if (!state.board) return;
  renderHeader();
  renderChips();
  renderFilters();
  renderKanban();
  renderTable();
  renderList();
  updateViewVisibility();
  renderNote();
}

/* ───────────── card modal ───────────── */
function trimDraft(md, expanded) {
  if (md.length <= DRAFT_LIMIT || expanded) return md;
  let cut = md.slice(0, DRAFT_LIMIT);
  const lastNl = cut.lastIndexOf("\n");
  if (lastNl > DRAFT_LIMIT * 0.7) cut = cut.slice(0, lastNl);
  return cut + "\n\n…";
}

async function loadDraftInto(path, targetId, btnId, expanded) {
  const target = document.getElementById(targetId);
  if (!target) return;
  let md = draftCache.get(path);
  if (md == null) {
    try { md = await fetchText(path); draftCache.set(path, md); }
    catch (e) { target.innerHTML = `<div class="draft-empty">초안을 불러오지 못했어요: ${esc(e.message || e)}</div>`; return; }
  }
  const t2 = document.getElementById(targetId);
  if (!t2) return;
  t2.innerHTML = renderMarkdown(trimDraft(md, expanded));
  const btn = document.getElementById(btnId);
  if (btn) {
    if (md.length > DRAFT_LIMIT) {
      btn.hidden = false;
      btn.textContent = expanded ? "접기 ▲" : `전문 보기 (${md.length.toLocaleString()}자) ▼`;
      btn.onclick = () => loadDraftInto(path, targetId, btnId, !expanded);
    } else {
      btn.hidden = true;
    }
  }
}

function cmtAvatarHtml(name) {
  const a = assistant(name);
  const img = a.img ? `<img src="${a.img}" alt="" loading="lazy">` : (a.emoji || "🙂");
  return `<span class="av ac-${a.tone}${a.img ? "" : " emoji"}">${img}</span>`;
}

/* 카드 댓글 — 토론 탭과 같은 [닉네임] 말풍선 모양, URL은 새 탭으로 안전하게 링크 */
function commentsHtml(c) {
  const cs = Array.isArray(c.comments) ? c.comments : [];
  if (!cs.length) {
    return `<div class="draft-empty">아직 댓글이 없어요 — 완료한 글 주소나 메모를 첫 댓글로 남겨 보세요.</div>`;
  }
  return cs.map((cm) => {
    const tone = assistant(cm.author).tone;
    return `<div class="cmt ${tone}">
      ${cmtAvatarHtml(cm.author)}
      <div class="cb">
        <div class="ch"><span class="nm">${esc(canonName(cm.author))}</span><span class="tm">${esc(fmtTimeKo(cm.ts))}</span></div>
        <div class="bub">${renderComment(cm.text)}</div>
      </div>
    </div>`;
  }).join("");
}

function authorOptionsHtml(options, selected) {
  const head = `<option value=""${selected ? "" : " selected"}>작성자 선택…</option>`;
  return head + options.map((n) => `<option value="${esc(n)}"${n === selected ? " selected" : ""}>${esc(n)}</option>`).join("");
}

function commentComposerHtml(c) {
  const authorOpts = authorOptionsHtml(CMT_OPTIONS, state.cmtAuthor);
  return `<div class="composer b-composer">
    <div class="c-head">✍️ 새 댓글
      <select id="cmtAuthor" aria-label="작성자">${authorOpts}</select>
    </div>
    <textarea class="textarea" id="cmtText" maxlength="${CMT_LIMIT}" placeholder="완료 주소나 메모를 남겨 보세요 (예: https://blog.naver.com/...)">${esc(state.cmtCardId === c.id ? state.cmtText : "")}</textarea>
    <div class="c-actions">
      <span class="hint">${isWriteEnabled() ? "저장하면 GitHub data/boards에 커밋돼요 · 주소는 눌러서 바로 열려요" : "🔒 쓰기 연동 전 — 보기 전용 (Worker 연결 후 바로 저장돼요)"}</span>
      <button type="button" class="btn-ghost pri" id="cmtSend">댓글 남기기</button>
    </div>
  </div>`;
}

function renderCardModal(focusStatus) {
  const c = state.card;
  if (!c) return;
  const b = state.board;
  const p = projectMeta();
  const sheet = $("#cardSheet");
  const nCmt = cmtCount(c);
  const statusBtns = STATUS_ORDER.map((s) => `<button type="button" class="stbtn ${STATUS_TONE[s]}${c.status === s ? " on" : ""}" data-set-status="${esc(s)}" aria-pressed="${c.status === s}"><i></i>${esc(s)}</button>`).join("");
  const whoBtns = whoList().map((n) => avatarChip(n, { small: true })).join("");
  sheet.innerHTML = `
    <div class="sheet-head">
      <h3 id="cardModalTitle">${esc(c.title)}</h3>
      <button type="button" class="xbtn" data-close aria-label="닫기">✕</button>
    </div>
    <div class="meta">
      ${statusChip(c.status)} <span class="mini">${esc(p.emoji || "")} ${esc(b.short || p.short || "")}</span>
      <span>🕒 ${esc(fmtDateKo(c.updated))}</span>
      ${c.kind === "log" ? `<span class="mini">공통 일지 로그</span>` : ""}
      ${c.link ? `<a class="mini" href="${esc(c.link)}" target="_blank" rel="noopener noreferrer">관련 링크 ↗</a>` : ""}
    </div>
    <div class="sum">${esc(c.summary || (c.kind === "log" ? "공통 일지 · 결정사항 로그" : "배경 한 줄이 아직 없어요."))}</div>
    <div class="sect-t">상태 바꾸기 <span class="more">누르면 바로 저장돼요</span></div>
    <div class="chiprow" style="margin-top:6px">${statusBtns}</div>
    ${isWriteEnabled() ? "" : `<div class="wnote">🔒 쓰기 연동 전 — 보기 전용 (Worker 연결 후 바로 저장돼요)</div>`}
    <div class="sect-t">담당</div>
    <div class="chiprow" style="margin-top:6px">${whoBtns || `<span class="more">담당이 아직 없어요</span>`}</div>
    ${c.note ? `<div class="sect-t">메모</div><div class="md" style="margin-top:6px">${renderMarkdown(c.note)}</div>` : ""}
    ${c.draft ? `<div class="draft-box">
      <div class="db-bar"><span class="mono-path">📄 data/${esc(c.draft)}</span><span class="more">GitHub에 커밋된 초안</span></div>
      <div class="db-body"><div class="md" id="modalDraftBody">초안을 불러오는 중…</div></div>
      <div class="db-foot"><span>GitHub에서 원문 보기</span><button type="button" class="expand-btn" id="modalDraftMore" hidden></button></div>
    </div>` : ""}
    <div class="sect-t" id="cardCommentsTitle">💬 댓글 <span class="more">${nCmt ? nCmt + "개 · 완료 주소는 눌러서 바로 열려요" : "완료한 글 주소를 남겨 보세요"}</span></div>
    <div class="cmts" id="cardComments">${commentsHtml(c)}</div>
    ${commentComposerHtml(c)}
    <div class="sheet-actions">
      <span class="left">${esc(b.title || "")} · ${esc(c.id)}</span>
      <button type="button" class="btn-ghost" data-close>닫기</button>
    </div>`;

  sheet.querySelectorAll("[data-close]").forEach((el) => { el.onclick = closeModals; });
  sheet.querySelectorAll("[data-set-status]").forEach((btn) => {
    btn.onclick = () => changeStatus(c, btn.dataset.setStatus);
  });
  const sel = sheet.querySelector("#cmtAuthor");
  if (sel) sel.onchange = () => { state.cmtAuthor = sel.value; rememberAuthor(sel.value); };
  const ta = sheet.querySelector("#cmtText");
  if (ta) {
    ta.oninput = () => { state.cmtCardId = c.id; state.cmtText = ta.value; };
    ta.onkeydown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); submitComment(c); }
    };
  }
  const send = sheet.querySelector("#cmtSend");
  if (send) send.onclick = () => submitComment(c);
  if (c.draft) loadDraftInto(c.draft, "modalDraftBody", "modalDraftMore", false);
  if (focusStatus) {
    const el = sheet.querySelector(`[data-set-status="${focusStatus}"]`);
    if (el) el.focus();
  }
}

function openCard(card) {
  state.card = card;
  if (state.cmtCardId !== card.id) { state.cmtCardId = card.id; state.cmtText = ""; }
  renderCardModal();
  const m = $("#cardModal");
  m.hidden = false;
  document.body.style.overflow = "hidden";
  m.querySelector(".xbtn")?.focus();
}

function closeModals() {
  $("#cardModal").hidden = true;
  $("#newModal").hidden = true;
  document.body.style.overflow = "";
  state.newDraft = null;
  state.cmtText = "";
  state.cmtCardId = null;
}

async function submitComment(card) {
  if (state.busy) return;
  const authorSel = document.getElementById("cmtAuthor");
  const author = String(authorSel ? authorSel.value : state.cmtAuthor || "").trim();
  if (!author || !CMT_OPTIONS.includes(author)) {
    toast("작성자를 먼저 선택해 주세요", "warn");
    authorSel?.focus();
    return;
  }
  state.cmtAuthor = author;
  rememberAuthor(author);
  const ta = document.getElementById("cmtText");
  const text = (ta?.value || "").trim();
  if (!text) { toast("댓글 내용을 적어 주세요", "warn"); ta?.focus(); return; }
  if (text.length > CMT_LIMIT) { toast(`댓글은 ${CMT_LIMIT}자까지 쓸 수 있어요`, "warn"); ta?.focus(); return; }
  if (!isWriteEnabled()) {
    toast("쓰기 연동 전 — 보기 전용 (Worker 연결 후 바로 저장돼요)", "warn");
    return;
  }
  state.busy = true;
  const btn = document.getElementById("cmtSend");
  if (btn) { btn.disabled = true; btn.textContent = "저장 중…"; }
  try {
    const res = await apiWrite("POST", "/api/board/comment", {
      project: state.projectId, id: card.id, author: toWireName(author), text,
    });
    if (res.card) {
      updateCardLocal(res.card);
    } else if (res.comment) {
      card.comments = Array.isArray(card.comments) ? card.comments.slice() : [];
      card.comments.push(res.comment);
      card.updated = res.comment.ts ? String(res.comment.ts).slice(0, 10) : dateStr(new Date());
      updateCardLocal(card);
    }
    resetSearchIndex();
    state.cmtText = "";
    render();
    if (state.card) renderCardModal();
    document.getElementById("cmtText")?.focus();
    toast("댓글을 남겼어요", "ok");
  } catch (e) {
    const oldWorker = e.status === 404 && (e.code === "not_found" || /없는 API|not.?found/i.test(e.message || ""));
    if (oldWorker) {
      toast("Worker 코드 업데이트가 필요해요 — 새 worker/index.js를 붙여넣고 Deploy 해 주세요", "warn");
    } else if (e.code === "card_not_found") {
      toast("카드를 찾지 못했어요 — ↻ 새로고침 후 다시 시도해 주세요", "err");
    } else {
      toast("댓글을 저장하지 못했어요: " + (e.message || e), "err");
    }
    if (btn && document.body.contains(btn)) { btn.disabled = false; btn.textContent = "댓글 남기기"; }
  } finally {
    state.busy = false;
  }
}

function updateCardLocal(updated) {
  if (!updated) return;
  const idx = state.board.cards.findIndex((c) => c.id === updated.id);
  if (idx >= 0) state.board.cards[idx] = Object.assign({}, state.board.cards[idx], updated);
  if (state.card && state.card.id === updated.id) state.card = state.board.cards[idx];
}

async function changeStatus(card, next) {
  if (state.busy) return;
  if (card.status === next) return;
  if (!isWriteEnabled()) {
    toast("쓰기 연동 전 — 보기 전용 (Worker 연결 후 바로 저장돼요)", "warn");
    return;
  }
  const prev = card.status;
  // optimistic
  card.status = next;
  card.updated = dateStr(new Date());
  render();
  renderCardModal();
  state.busy = true;
  try {
    const res = await apiWrite("PATCH", "/api/board/card", { project: state.projectId, id: card.id, patch: { status: next } });
    updateCardLocal(res.card);
    resetSearchIndex();
    if (res.sha) state.board.sha = res.sha;
    toast(`'${next}'(으)로 저장했어요`, "ok");
    render();
    if (state.card) renderCardModal();
  } catch (e) {
    card.status = prev;
    render();
    if (state.card) renderCardModal();
    toast("저장하지 못했어요: " + (e.message || e), "err");
  } finally {
    state.busy = false;
  }
}

/* ───────────── new request modal ───────────── */
function renderNewModal() {
  const sheet = $("#newSheet");
  const d = state.newDraft || (state.newDraft = { title: "", summary: "", note: "", status: "요청", assignees: [], link: "" });
  if (typeof d.note !== "string") d.note = "";
  const stBtns = STATUS_ORDER.map((s) => `<button type="button" class="stbtn ${STATUS_TONE[s]}${d.status === s ? " on" : ""}" data-new-status="${esc(s)}"><i></i>${esc(s)}</button>`).join("");
  const whoOpts = ASSISTANTS.filter((a) => a.name !== "전체").map((a) => `<button type="button" class="chipbtn${d.assignees.includes(a.name) ? " on" : ""}" data-new-who="${esc(a.name)}">${esc(a.name)}</button>`).join("");
  sheet.innerHTML = `
    <div class="sheet-head">
      <h3 id="newModalTitle">＋ 새 요청 — ${esc(projectMeta().short || "")}</h3>
      <button type="button" class="xbtn" data-close aria-label="닫기">✕</button>
    </div>
    ${isWriteEnabled() ? "" : `<div class="wnote">🔒 쓰기 연동 전 — 보기 전용 (Worker 연결 후 바로 저장돼요)</div>`}
    <div class="field"><label for="newTitle">작업 제목 *</label><input id="newTitle" class="input" maxlength="120" placeholder="예: 냠콩 새 레시피 카드뉴스 6장" value="${esc(d.title)}"></div>
    <div class="field"><label for="newSummary">배경 한 줄</label><textarea id="newSummary" class="textarea" style="min-height:64px" maxlength="300" placeholder="왜 하는 일인지 한 줄로 적어요">${esc(d.summary)}</textarea></div>
    <div class="field"><label for="newNote">상세 내용 · 본문 <span class="opt">(선택)</span></label><textarea id="newNote" class="textarea new-note" maxlength="20000" placeholder="여러 줄로 자세히 적어 주세요. 줄바꿈·링크(https://…)·목록(- )·**굵게**도 그대로 보여요."></textarea><div class="field-hint"><span>최대 20,000자 · 여러 줄·링크 자유 입력</span><span id="newNoteCount">0자</span></div></div>
    <div class="field"><label>상태</label><div class="chiprow">${stBtns}</div></div>
    <div class="field"><label>담당</label><div class="chiprow">${whoOpts}</div></div>
    <div class="field"><label for="newLink">관련 링크 (선택)</label><input id="newLink" class="input" type="url" placeholder="https://…" value="${esc(d.link)}"></div>
    <div class="sheet-actions">
      <span class="left">저장하면 data/boards/${esc(state.projectId)}.json 에 커밋돼요</span>
      <button type="button" class="btn-ghost" data-close>취소</button>
      <button type="button" class="btn-ghost pri" id="newSave">저장</button>
    </div>`;
  sheet.querySelectorAll("[data-close]").forEach((el) => { el.onclick = closeModals; });
  sheet.querySelectorAll("[data-new-status]").forEach((el) => {
    el.onclick = () => { d.status = el.dataset.newStatus; renderNewModal(); };
  });
  sheet.querySelectorAll("[data-new-who]").forEach((el) => {
    el.onclick = () => {
      const n = el.dataset.newWho;
      d.assignees = d.assignees.includes(n) ? d.assignees.filter((x) => x !== n) : [...d.assignees, n];
      renderNewModal();
    };
  });
  sheet.querySelector("#newTitle").oninput = (e) => { d.title = e.target.value; };
  sheet.querySelector("#newSummary").oninput = (e) => { d.summary = e.target.value; };
  const noteEl = sheet.querySelector("#newNote");
  const noteCount = sheet.querySelector("#newNoteCount");
  if (noteEl) {
    noteEl.value = d.note || "";
    if (noteCount) noteCount.textContent = `${(d.note || "").length.toLocaleString()}자`;
    noteEl.oninput = (e) => {
      d.note = e.target.value;
      if (noteCount) noteCount.textContent = `${d.note.length.toLocaleString()}자`;
    };
  }
  sheet.querySelector("#newLink").oninput = (e) => { d.link = e.target.value; };
  sheet.querySelector("#newSave").onclick = submitNew;
}

async function submitNew() {
  const d = state.newDraft;
  if (!d) return;
  const title = (d.title || "").trim();
  if (!title) { toast("작업 제목을 적어 주세요", "warn"); $("#newTitle")?.focus(); return; }
  if (!isWriteEnabled()) {
    toast("쓰기 연동 전 — 보기 전용 (Worker 연결 후 바로 저장돼요)", "warn");
    return;
  }
  if (state.busy) return;
  state.busy = true;
  const saveBtn = $("#newSave");
  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = "저장 중…"; }
  try {
    const note = (d.note || "").trim();
    const payload = {
      project: state.projectId,
      card: {
        title,
        summary: (d.summary || "").trim(),
        status: d.status || "요청",
        assignees: (d.assignees || []).map(toWireName),
        link: (d.link || "").trim() || null,
      },
    };
    const res = await apiWrite("POST", "/api/board/card", payload);
    let created = res.card || null;
    let noteFailed = null;
    if (created && note) {
      // Worker 재배포 없이 본문 저장: PATCH /api/board/card 의 patch.note(최대 20,000자)를 이어서 보내요
      try {
        const patched = await apiWrite("PATCH", "/api/board/card", { project: state.projectId, id: created.id, patch: { note } });
        if (patched && patched.card) created = patched.card;
        else created = Object.assign({}, created, { note });
      } catch (e2) {
        noteFailed = e2;
        created = Object.assign({}, created, { note: "" });
      }
    }
    if (created) state.board.cards.unshift(created);
    resetSearchIndex();
    state.newDraft = null;
    closeModals();
    render();
    if (noteFailed) toast("카드는 만들었지만 본문 저장에 실패했어요 — 카드만 저장됐어요: " + (noteFailed.message || noteFailed), "warn");
    else toast("새 요청을 저장했어요", "ok");
  } catch (e) {
    toast("저장하지 못했어요: " + (e.message || e), "err");
  } finally {
    state.busy = false;
    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = "저장"; }
  }
}

function openNew() {
  state.newDraft = { title: "", summary: "", note: "", status: "요청", assignees: [], link: "" };
  renderNewModal();
  const m = $("#newModal");
  m.hidden = false;
  document.body.style.overflow = "hidden";
  $("#newTitle")?.focus();
}

/* 데이터가 바뀌면(새 카드·댓글·상태) 전역 검색 색인을 다음 검색 때 다시 만들게 해요 */
function resetSearchIndex() {
  try { if (typeof window.__yeoreumSearchReset === "function") window.__yeoreumSearchReset(); } catch (e) { /* ignore */ }
}

/* ───────────── 전역 검색 결과에서 같은 페이지 안에서 바로 카드 열기 ───────────── */
window.__yeoreumBoardNav = async (projectId, cardId) => {
  try {
    if (!projectId || !cardId) return false;
    if (!state.projects.some((p) => p.id === projectId)) return false;
    if (state.projectId !== projectId) {
      state.projectId = projectId;
      await reloadBoard();
    }
    const card = (state.board.cards || []).find((x) => x.id === cardId);
    if (!card) return false;
    $("#newModal").hidden = true;
    render();
    history.replaceState(null, "", `board.html?p=${encodeURIComponent(projectId)}&c=${encodeURIComponent(cardId)}`);
    openCard(card);
    return true;
  } catch (e) {
    console.error(e);
    return false;
  }
};

/* ───────────── events ───────────── */
function bindChrome() {
  $("#viewKanban").onclick = () => { state.mode = "kanban"; updateViewVisibility(); };
  $("#viewTable").onclick = () => { state.mode = "table"; updateViewVisibility(); };
  $("#btnNew").onclick = openNew;
  document.querySelectorAll("#cardModal, #newModal").forEach((m) => {
    m.addEventListener("mousedown", (e) => { if (e.target === m) closeModals(); });
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModals(); });
  window.addEventListener("resize", () => {
    if (!isMobile() && state.mode === "table") { /* 유지 */ }
    updateViewVisibility();
  });
}

bindChrome();
load();

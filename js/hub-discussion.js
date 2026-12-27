/* 토론·규칙 — data/discussions/*.json + data/drafts/*.md + data/rules.json */
import {
  CFG, DISC_STATUS_ORDER, DISC_TONE, ASSISTANTS, esc, fmtShortDate, fmtDateKo, fmtTimeKo, canonName, toWireName,
  assistant, loadRules, loadDiscussions, fetchText, renderMarkdown, renderComment,
  avatarChip, statusChip, isWriteEnabled, apiWrite, toast, dateStr,
} from "./hub-core.js";

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const draftCache = new Map();
const DRAFT_LIMIT = 5000;
const NICK_OPTIONS = ASSISTANTS.filter((a) => a.name !== "전체").map((a) => a.name);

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
  rules: null, threads: [], threadId: params.get("d") || null, fileParam: params.get("file") || null,
  busy: false, cmtAuthor: savedAuthor(NICK_OPTIONS), conclStatus: null, newThread: null,
};
const DISC_PROJECT = { nyamkong: "🍚 냠콩 앱", commons: "🏢 비서실 공통", yeonmot: "🪷 연못 앱", content: "📝 블로그·콘텐츠", designhub: "🎨 디자인허브·OGQ", events: "🎁 무료 이벤트" };

function current() {
  return state.threads.find((t) => t.id === state.threadId) || state.threads[0] || null;
}

function toneOf(name) { return assistant(name).tone; }

function avatarHtml(name, big = false) {
  const a = assistant(name);
  const img = a.img ? `<img src="${a.img}" alt="" loading="lazy">` : (a.emoji || "🙂");
  return `<span class="av${big ? "" : ""} ac-${a.tone}${a.img ? "" : " emoji"}"${big ? ' style="width:32px;height:32px"' : ""}>${img}</span>`;
}

/* ───────────── load ───────────── */
async function load() {
  try {
    const rules = await loadRules();
    state.rules = rules;
    const disc = await loadDiscussions();
    state.threads = (disc.threads || []).slice().sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
    if (!state.threadId && state.fileParam) {
      const byFile = state.threads.find((t) => t.file === state.fileParam || t.id === state.fileParam);
      if (byFile) state.threadId = byFile.id;
    }
    if (!state.threads.some((t) => t.id === state.threadId)) state.threadId = state.threads[0]?.id || null;
    render();
    if (location.hash === "#rules") document.getElementById("rulesSec")?.scrollIntoView();
  } catch (e) {
    console.error(e);
    $("#threadPanel").innerHTML = `<div class="thread"><div class="empty-card">토론 데이터를 불러오지 못했어요: ${esc(e.message || e)}</div></div>`;
  }
}

/* ───────────── render: list + summary ───────────── */
function renderList() {
  const box = $("#threadList");
  const counts = Object.fromEntries(DISC_STATUS_ORDER.map((s) => [s, state.threads.filter((t) => t.status === s).length]));
  $("#threadCount").textContent = `${state.threads.length}건`;
  $("#discSum").textContent = DISC_STATUS_ORDER.map((s) => `${s} ${counts[s] || 0}`).join(" · ");
  const pulse = $("#repoPulse");
  if (pulse) pulse.textContent = `📦 data/discussions · ${state.threads.length}건 · 초안은 data/drafts/`;
  box.innerHTML = state.threads.map((t) => {
    const on = t.id === state.threadId;
    return `<button type="button" class="titem${on ? " on" : ""}" data-tid="${esc(t.id)}">
      <span class="tdot s-${DISC_TONE[t.status] || "talk"}"></span>
      <span style="min-width:0;flex:1">
        <span class="tt" style="display:block">${esc(t.title)}</span>
        <span class="tm">${esc((t.participants || []).map(canonName).join(" · ") || "참여 미정")} · 댓글 ${(t.comments || []).length} · ${esc(fmtShortDate(t.updated))}</span>
      </span>
      <span class="tr">${statusChip(t.status, "disc")}</span>
    </button>`;
  }).join("") || `<div class="draft-empty">아직 안건이 없어요.</div>`;
  box.querySelectorAll("[data-tid]").forEach((el) => {
    el.onclick = () => {
      state.threadId = el.dataset.tid;
      state.conclStatus = null;
      history.replaceState(null, "", `discussion.html?d=${encodeURIComponent(state.threadId)}`);
      render();
      if (window.matchMedia("(max-width: 899px)").matches) {
        $("#threadPanel")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    };
  });
}

/* ───────────── render: thread ───────────── */
function pinnedHtml(t) {
  const lines = t.conclusion_lines || [];
  const closed = t.status === "확정" || t.status === "완료";
  if (lines.length) {
    return `<div class="pinned">
      <div class="pin-h">📌 뮤즈 3줄 결론 <span class="by">최종 수정 ${esc(fmtShortDate(t.updated))}</span></div>
      <ol>${lines.slice(0, 3).map((l, i) => `<li><span class="n">${i + 1}</span><span>${esc(l)}</span></li>`).join("")}</ol>
      <div class="pin-f"><span>뮤즈 · ${esc(t.conclusion_short ? "결론 확정" : "3줄 요약")}</span><span>${closed ? "✓ " + esc(t.status) : esc(t.status)}</span></div>
    </div>`;
  }
  return `<div class="pinned">
    <div class="pin-h">📌 뮤즈 3줄 결론 <span class="by">${closed ? esc(t.status) : "아직 결론 전"}</span></div>
    <div class="pending-note">${esc(t.conclusion_short || (t.status === "완료" ? "라이브 반영까지 마쳐 완료로 닫은 안건이에요." : "의견을 모으는 중이에요. 모이면 뮤즈가 3줄 결론을 적고 상태를 확정으로 닫아요."))}</div>
    <div class="pin-f"><span>뮤즈가 정리해요</span><span>${esc(t.status)}</span></div>
  </div>`;
}

function commentsHtml(t) {
  const cs = t.comments || [];
  if (!cs.length) return `<div class="draft-empty">아직 댓글이 없어요 — 첫 의견을 남겨 보세요.</div>`;
  return cs.map((c) => {
    const tone = toneOf(c.author);
    return `<div class="cmt ${tone}">
      ${avatarHtml(c.author, true)}
      <div class="cb">
        <div class="ch"><span class="nm">${esc(canonName(c.author))}</span><span class="tm">${esc(fmtTimeKo(c.time ?? c.createdAt))}</span></div>
        <div class="bub">${renderComment(c.text ?? c.body)}</div>
      </div>
    </div>`;
  }).join("");
}

function renderThread() {
  const t = current();
  const panel = $("#threadPanel");
  if (!t) { panel.innerHTML = `<div class="thread"><div class="empty-card">안건을 선택해 주세요.</div></div>`; return; }
  const who = (t.participants || []).map((p) => avatarChip(p, { small: true })).join("");
  const authorOpts = `<option value=""${state.cmtAuthor ? "" : " selected"}>작성자 선택…</option>` + NICK_OPTIONS.map((n) => `<option value="${esc(n)}"${n === state.cmtAuthor ? " selected" : ""}>${esc(n)}</option>`).join("");
  const cs = state.conclStatus || t.status;
  const conclStatusBtns = DISC_STATUS_ORDER.map((s) => `<button type="button" class="chipbtn${cs === s ? " on" : ""}" data-concl-status="${esc(s)}">${esc(s)}</button>`).join("");
  const conclText = (t.conclusion_lines || []).join("\n");

  panel.innerHTML = `<div class="thread">
    <div class="th-head">
      <h2>${esc(t.title)}</h2>
      <div class="th-meta">
        ${statusChip(t.status, "disc")}
        ${who}
        ${t.draft ? `<span class="mono-path">📄 data/${esc(t.draft)}</span>` : ""}
        ${t.link ? `<a class="mini" href="${esc(t.link)}" target="_blank" rel="noopener noreferrer">관련 링크 ↗</a>` : ""}
      </div>
      <div class="th-rule">✍️ <b>말머리 규칙</b> — 댓글은 <code>[닉네임]</code> 말머리로 남기고, 뮤즈가 3줄 결론을 적으면 <code>확정</code>으로 닫고 라이브 반영까지 마치면 <code>완료</code>로 바꿔요.</div>
    </div>
    ${pinnedHtml(t)}
    ${(t.body && !t.draft) ? `<details class="concl-form" style="margin-top:10px"><summary>📄 안건 본문 보기</summary><div class="md" style="margin-top:8px">${renderMarkdown(t.body)}</div></details>` : ""}
    <div class="cmts">${commentsHtml(t)}</div>
    <div class="composer">
      <div class="c-head">✍️ 새 댓글 달기
        <select id="cmtAuthor" aria-label="작성자">${authorOpts}</select>
      </div>
      <textarea class="textarea" id="cmtText" maxlength="8000" placeholder="의견을 적어 주세요… (줄바꿈·목록·**굵게** 사용 가능)"></textarea>
      <div class="c-actions">
        <span class="hint">${isWriteEnabled() ? "저장하면 GitHub data/discussions에 커밋돼요 · 개인정보 0원칙" : "🔒 쓰기 연동 전 — 보기 전용 (Worker 연결 후 바로 저장돼요)"}</span>
        <button type="button" class="btn-ghost pri" id="cmtSend">댓글 달기</button>
      </div>
      <details class="concl-form">
        <summary>🎨 뮤즈 결론 정리 · 상태 바꾸기</summary>
        <div class="cf-body">
          <div class="chiprow" id="conclStatusRow">${conclStatusBtns}</div>
          <textarea class="textarea" id="conclLines" style="min-height:84px" placeholder="3줄 결론을 한 줄에 하나씩 적어요 (최대 3줄)">${esc(conclText)}</textarea>
          <div style="display:flex;justify-content:flex-end"><button type="button" class="btn-ghost" id="conclSave">결론 저장</button></div>
        </div>
      </details>
    </div>
  </div>`;

  const sel = $("#cmtAuthor");
  if (sel) sel.onchange = () => { state.cmtAuthor = sel.value; rememberAuthor(sel.value); };
  $("#cmtSend").onclick = () => submitComment(t);
  panel.querySelectorAll("[data-concl-status]").forEach((b) => {
    b.onclick = () => { state.conclStatus = b.dataset.conclStatus; renderThread(); };
  });
  $("#conclSave").onclick = () => submitConclusion(t);
}

function renderSide() {
  const t = current();
  const side = $("#sidePanel");
  if (!t) { side.innerHTML = ""; return; }
  const proj = DISC_PROJECT[t.project] || t.project || "비서실 공통";
  const who = (t.participants || []).map((p) => avatarChip(p, { small: true })).join(" ");
  side.innerHTML = `
    <div class="panel">
      <div class="panel-head"><h3>📄 초안 미리보기</h3>${t.draft ? `<span class="mono-path">data/${esc(t.draft)}</span>` : ""}</div>
      ${t.draft ? `<div class="draft" style="margin:0 12px 12px">
          <div class="dr-body"><div class="md" id="draftBody">초안을 불러오는 중…</div></div>
          <div class="dr-foot"><span class="gh">GitHub에 커밋된 .md를 그대로 렌더했어요</span><button type="button" class="expand-btn" id="draftMore" hidden></button></div>
        </div>` : `<div class="draft-empty">이 안건에는 연결된 초안이 없어요.</div>`}
    </div>
    <div class="panel" style="margin-top:10px">
      <div class="panel-head"><h3>ℹ️ 안건 정보</h3></div>
      <div style="padding:0 14px 12px;display:flex;flex-direction:column;gap:5px;font-family:var(--f-ui);font-size:11px;color:#7C655D;line-height:1.5">
        <div>📁 프로젝트 · ${esc(proj)}</div>
        <div>👥 참여 · ${who || "미정"}</div>
        <div>🕒 업데이트 · ${esc(fmtDateKo(t.updated))}</div>
        <div>🗂️ 파일 · <span class="mono-path" style="font-size:10px">data/discussions/${esc(t.file)}</span></div>
        ${t.link ? `<div>🔗 <a href="${esc(t.link)}" target="_blank" rel="noopener noreferrer" style="color:#5B7EA6">${esc(t.link)}</a></div>` : ""}
      </div>
    </div>`;
  if (t.draft) loadDraftInto(t.draft, "draftBody", "draftMore", false);
}

function trimDraft(md, expanded) {
  if (md.length <= DRAFT_LIMIT || expanded) return md;
  let cut = md.slice(0, DRAFT_LIMIT);
  const nl = cut.lastIndexOf("\n");
  if (nl > DRAFT_LIMIT * 0.7) cut = cut.slice(0, nl);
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
    } else btn.hidden = true;
  }
}

/* ───────────── rules ───────────── */
function renderRules() {
  const r = state.rules;
  const box = $("#rulesSec");
  if (!r) return;
  box.innerHTML = `
    <h3 id="rulesTitle">📜 운영 규칙</h3>
    <div class="rsub">${esc(r.headline || "")}</div>
    <div class="rules-3">${(r.operating_rules_3 || []).map((x) => `<div>${esc(x)}</div>`).join("")}</div>
    <div class="rgrid">${(r.core_rules || []).map((c) => `<div class="rcard"><b><i>${esc(c.no)}</i>${esc(c.title)}</b><span>${esc(c.text)}</span></div>`).join("")}</div>
    <div class="sect-t" style="margin-top:12px;font-family:var(--f-ui);font-weight:700;font-size:11.5px;color:#8A7266">👥 비서 ${(r.assistants || []).length}인 역할 분담</div>
    <div class="roles">${(r.assistants || []).map((a) => `<div class="role-row">${avatarChip(a.name, { small: true })}<p>${esc(a.role)}</p></div>`).join("")}</div>
    <div class="sect-t" style="margin-top:12px;font-family:var(--f-ui);font-weight:700;font-size:11.5px;color:#8A7266">💬 비동기 토론 규칙</div>
    <div class="rules-3" style="flex-direction:column">${(r.async_discussion || []).map((x) => `<div>${esc(x)}</div>`).join("")}</div>
    ${(r.direct_commit_rules || []).length ? `<div class="sect-t" style="margin-top:12px;font-family:var(--f-ui);font-weight:700;font-size:11.5px;color:#8A7266">🛠 GitHub 직접 커밋 규칙</div>
    <div class="rules-3" style="flex-direction:column">${r.direct_commit_rules.map((x) => `<div>${esc(x)}</div>`).join("")}</div>` : ""}
    <div class="rules-foot">
      📋 ${esc(r.log_rule || "")}<br>
      📦 ${esc(r.storage?.reads || "")} ${esc(r.storage?.writes || "")}<br>
      🔒 ${esc(r.storage?.privacy || "")}
    </div>`;
}

function render() {
  renderList();
  renderThread();
  renderSide();
  renderRules();
}

/* ───────────── writes ───────────── */
async function saveThreadLocal(res, threadId) {
  const updated = res && (res.discussion || res.thread);
  if (updated) {
    const i = state.threads.findIndex((t) => t.id === (updated.id || threadId));
    if (i >= 0) state.threads[i] = Object.assign({}, state.threads[i], updated);
    else state.threads.unshift(updated);
    state.threadId = updated.id || state.threadId;
  }
}

async function submitComment(t) {
  if (state.busy) return;
  const authorSel = $("#cmtAuthor");
  const author = String(authorSel ? authorSel.value : state.cmtAuthor || "").trim();
  if (!author || !NICK_OPTIONS.includes(author)) {
    toast("작성자를 먼저 선택해 주세요", "warn");
    authorSel?.focus();
    return;
  }
  state.cmtAuthor = author;
  rememberAuthor(author);
  const ta = $("#cmtText");
  const text = (ta?.value || "").trim();
  if (!text) { toast("댓글 내용을 적어 주세요", "warn"); ta?.focus(); return; }
  if (!isWriteEnabled()) { toast("쓰기 연동 전 — 보기 전용 (Worker 연결 후 바로 저장돼요)", "warn"); return; }
  state.busy = true;
  const btn = $("#cmtSend");
  if (btn) { btn.disabled = true; btn.textContent = "저장 중…"; }
  try {
    const res = await apiWrite("POST", "/api/discussion/comment", { file: t.file, author: toWireName(author), text });
    if (res.comment) {
      t.comments = t.comments || [];
      t.comments.push(res.comment);
      t.updated = res.comment.time ? String(res.comment.time).slice(0, 10) : dateStr(new Date());
      if (res.discussion) {
        t.status = res.discussion.status || t.status;
        t.conclusion_lines = res.discussion.conclusion_lines || t.conclusion_lines;
        t.conclusion_short = res.discussion.conclusion_short || t.conclusion_short;
      }
    } else if (res.discussion) {
      const i = state.threads.findIndex((x) => x.id === t.id);
      state.threads[i] = Object.assign({}, state.threads[i], res.discussion);
    }
    resetSearchIndex();
    render();
    toast("댓글을 저장했어요", "ok");
  } catch (e) {
    toast("저장하지 못했어요: " + (e.message || e), "err");
  } finally {
    state.busy = false;
    if (btn) { btn.disabled = false; btn.textContent = "댓글 달기"; }
  }
}

async function submitConclusion(t) {
  if (state.busy) return;
  const status = state.conclStatus || t.status;
  const raw = ($("#conclLines")?.value || "").trim();
  const lines = raw.split("\n").map((l) => l.replace(/^\s*\d+[.)]\s*/, "").trim()).filter(Boolean).slice(0, 3);
  if (!lines.length && status === t.status) { toast("바뀐 내용이 없어요", "warn"); return; }
  if (!isWriteEnabled()) { toast("쓰기 연동 전 — 보기 전용 (Worker 연결 후 바로 저장돼요)", "warn"); return; }
  state.busy = true;
  const btn = $("#conclSave");
  if (btn) { btn.disabled = true; btn.textContent = "저장 중…"; }
  try {
    const cs = lines.length ? `${status} — ${lines[0]}` : `${status}`;
    const res = await apiWrite("POST", "/api/discussion/comment", { file: t.file, status, conclusion_lines: lines, conclusion_short: cs });
    if (res.discussion) {
      const i = state.threads.findIndex((x) => x.id === t.id);
      state.threads[i] = Object.assign({}, state.threads[i], res.discussion);
      state.conclStatus = null;
    }
    resetSearchIndex();
    render();
    toast("안건을 저장했어요", "ok");
  } catch (e) {
    toast("저장하지 못했어요: " + (e.message || e), "err");
  } finally {
    state.busy = false;
    if (btn) { btn.disabled = false; btn.textContent = "결론 저장"; }
  }
}

/* ───────────── new thread modal ───────────── */
const WHO_CHOICES = ["전체", ...ASSISTANTS.filter((a) => a.name !== "전체").map((a) => a.name)];

function renderNewModal() {
  const sheet = $("#newSheet");
  const d = state.newThread;
  sheet.innerHTML = `
    <div class="sheet-head">
      <h3 id="newModalTitle">＋ 새 안건 — 토론 · 의견 보드</h3>
      <button type="button" class="xbtn" data-close aria-label="닫기">✕</button>
    </div>
    ${isWriteEnabled() ? "" : `<div class="wnote">🔒 쓰기 연동 전 — 보기 전용 (Worker 연결 후 바로 저장돼요)</div>`}
    <div class="field"><label for="ntTitle">안건 제목 *</label><input id="ntTitle" class="input" maxlength="120" placeholder="예: 냠콩 다음 업데이트 우선순위" value="${esc(d.title)}"></div>
    <div class="field"><label for="ntBody">배경 · 질문</label><textarea id="ntBody" class="textarea" maxlength="8000" placeholder="안건 배경과 의견을 들을 질문을 적어 주세요">${esc(d.body)}</textarea></div>
    <div class="field"><label>참여</label><div class="chiprow">${WHO_CHOICES.map((n) => `<button type="button" class="chipbtn${d.participants.includes(n) ? " on" : ""}" data-nt-who="${esc(n)}">${esc(n)}</button>`).join("")}</div></div>
    <div class="field"><label for="ntLink">관련 링크 (선택)</label><input id="ntLink" class="input" type="url" placeholder="https://…" value="${esc(d.link)}"></div>
    <div class="sheet-actions">
      <span class="left">저장하면 data/discussions/ 에 새 파일이 커밋돼요</span>
      <button type="button" class="btn-ghost" data-close>취소</button>
      <button type="button" class="btn-ghost pri" id="ntSave">안건 올리기</button>
    </div>`;
  sheet.querySelectorAll("[data-close]").forEach((el) => { el.onclick = closeModal; });
  sheet.querySelectorAll("[data-nt-who]").forEach((el) => {
    el.onclick = () => {
      const n = el.dataset.ntWho;
      if (n === "전체") d.participants = d.participants.includes("전체") ? [] : ["전체"];
      else d.participants = d.participants.filter((x) => x !== "전체");
      if (n !== "전체") d.participants = d.participants.includes(n) ? d.participants.filter((x) => x !== n) : [...d.participants, n];
      renderNewModal();
    };
  });
  sheet.querySelector("#ntTitle").oninput = (e) => { d.title = e.target.value; };
  sheet.querySelector("#ntBody").oninput = (e) => { d.body = e.target.value; };
  sheet.querySelector("#ntLink").oninput = (e) => { d.link = e.target.value; };
  sheet.querySelector("#ntSave").onclick = submitNewThread;
}

function closeModal() {
  $("#newModal").hidden = true;
  document.body.style.overflow = "";
  state.newThread = null;
}

function openNewThread() {
  state.newThread = { title: "", body: "", participants: ["전체"], link: "" };
  renderNewModal();
  $("#newModal").hidden = false;
  document.body.style.overflow = "hidden";
  $("#ntTitle")?.focus();
}

async function submitNewThread() {
  const d = state.newThread;
  if (!d) return;
  const title = (d.title || "").trim();
  if (!title) { toast("안건 제목을 적어 주세요", "warn"); $("#ntTitle")?.focus(); return; }
  if (!isWriteEnabled()) { toast("쓰기 연동 전 — 보기 전용 (Worker 연결 후 바로 저장돼요)", "warn"); return; }
  if (state.busy) return;
  state.busy = true;
  const btn = $("#ntSave");
  if (btn) { btn.disabled = true; btn.textContent = "올리는 중…"; }
  try {
    const res = await apiWrite("POST", "/api/discussion", {
      title, body: (d.body || "").trim(), participants: (d.participants.length ? d.participants : ["전체"]).map(toWireName),
      link: (d.link || "").trim() || null, status: "논의중",
    });
    const th = res.thread || res.discussion;
    if (th) {
      state.threads.unshift(th);
      state.threadId = th.id;
    }
    closeModal();
    resetSearchIndex();
    history.replaceState(null, "", `discussion.html?d=${encodeURIComponent(state.threadId || "")}`);
    render();
    toast("새 안건을 올렸어요", "ok");
  } catch (e) {
    toast("저장하지 못했어요: " + (e.message || e), "err");
  } finally {
    state.busy = false;
    if (btn) { btn.disabled = false; btn.textContent = "안건 올리기"; }
  }
}

/* 데이터가 바뀌면 전역 검색 색인을 다음 검색 때 다시 만들게 해요 */
function resetSearchIndex() {
  try { if (typeof window.__yeoreumSearchReset === "function") window.__yeoreumSearchReset(); } catch (e) { /* ignore */ }
}

/* ───────────── 전역 검색 결과에서 같은 페이지 안에서 바로 안건 열기 ───────────── */
window.__yeoreumDiscussionNav = (idOrFile) => {
  const t = state.threads.find((x) => x.id === idOrFile || x.file === idOrFile);
  if (!t) return false;
  state.threadId = t.id;
  state.conclStatus = null;
  history.replaceState(null, "", `discussion.html?d=${encodeURIComponent(t.id)}`);
  render();
  const panel = $("#threadPanel");
  if (isMobileView()) panel?.scrollIntoView({ behavior: "smooth", block: "start" });
  return true;
};
function isMobileView() { return window.matchMedia("(max-width: 899px)").matches; }

/* ───────────── events ───────────── */
function bindChrome() {
  $("#btnNewThread").onclick = openNewThread;
  const m = $("#newModal");
  m.addEventListener("mousedown", (e) => { if (e.target === m) closeModal(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !m.hidden) closeModal(); });
}

bindChrome();
load();

/* 메인 홈 (오피스 맵 탭) — data/boards·discussions 를 읽어 빠른 현황·결정 카드·프로젝트 카드를 그려요 */
import {
  CFG, esc, fmtShortDate, fmtDateKo, weekStart, dateStr, weekLabel,
  loadRules, loadAllBoards, loadDiscussions, avatarChip, statusChip, isWriteEnabled, assistant, canonName,
} from "./hub-core.js";

const $ = (s) => document.querySelector(s);

function cardDoneThisWeek(cards) {
  const ws = dateStr(weekStart(new Date()));
  return cards.filter((c) => c.status === "완료" && String(c.updated || "") >= ws).length;
}

function topBadge(board) {
  const cards = board.cards || [];
  const cnt = (s) => cards.filter((c) => c.status === s).length;
  if (cnt("막힘")) return { st: "막힘", n: cnt("막힘") };
  if (cnt("진행")) return { st: "진행", n: cnt("진행") };
  if (cnt("요청")) return { st: "요청", n: cnt("요청") };
  if (cnt("대기")) return { st: "대기", n: cnt("대기") };
  return { st: "완료", n: cnt("완료") };
}

function renderStats(boards) {
  const all = boards.flatMap((b) => b.cards || []);
  const req = all.filter((c) => c.status === "요청").length;
  const prog = all.filter((c) => c.status === "진행").length;
  const block = all.filter((c) => c.status === "막힘").length;
  const done = cardDoneThisWeek(all);
  const box = $("#homeStats");
  if (!box) return;
  box.innerHTML = `
    <div class="stat req"><span class="num">${req}</span><span class="lb"><b>요청</b><span>확인하면 진행돼요</span></span></div>
    <div class="stat prog"><span class="num">${prog}</span><span class="lb"><b>진행 중</b><span>잘 돌아가고 있어요</span></span></div>
    <div class="stat block"><span class="num">${block}</span><span class="lb"><b>막힘</b><span>승인·도움이 필요해요</span></span></div>
    <div class="stat done"><span class="num">${done}</span><span class="lb"><b>이번 주 완료</b><span>${esc(weekLabel())}</span></span></div>`;
}

function collectToday(boards, threads) {
  const items = [];
  const pri = { 막힘: 0, 논의중: 1, 요청: 2, 대기: 3, 보류: 4 };
  for (const b of boards) {
    for (const c of (b.cards || [])) {
      if (c.kind === "log") continue;
      if (["막힘", "요청", "대기"].includes(c.status)) {
        items.push({ kind: "card", pri: pri[c.status] ?? 5, updated: c.updated || "", board: b, card: c });
      }
    }
  }
  for (const t of threads) {
    if (["논의중", "요청", "보류"].includes(t.status)) {
      items.push({ kind: "disc", pri: pri[t.status] ?? 5, updated: t.updated || "", thread: t });
    }
  }
  items.sort((a, b) => (a.pri - b.pri) || String(b.updated).localeCompare(String(a.updated)));
  return items.slice(0, 3);
}

function renderToday(boards, threads) {
  const box = $("#todayGrid");
  if (!box) return;
  const items = collectToday(boards, threads);
  if (!items.length) {
    box.innerHTML = `<div class="empty-card">🌿 지금 결정을 기다리는 안건이 없어요. 모두 잘 돌아가고 있어요!</div>`;
    return;
  }
  box.innerHTML = items.map((it) => {
    if (it.kind === "disc") {
      const t = it.thread;
      const tone = t.status === "보류" ? "butter" : "lilac";
      const who = (t.participants || []).slice(0, 2).map((p) => avatarChip(p, { small: true })).join("");
      return `<a class="dcard ${tone}" href="discussion.html?d=${encodeURIComponent(t.id)}">
        <div class="dtop">${statusChip(t.status, "disc")}<span class="pmin">💬 토론·의견 보드</span></div>
        <div class="dtitle">${esc(t.title)}</div>
        <div class="dnote">${esc(t.conclusion_short || "의견을 모으고 있어요")}</div>
        <div class="dfoot"><span class="who-s">참여 ${who}</span><span class="dlink">스레드 보기 →</span></div>
      </a>`;
    }
    const c = it.card, b = it.board;
    const tone = c.status === "막힘" ? "rose" : (c.status === "대기" ? "lilac" : "butter");
    const who = (c.assignees || []).slice(0, 2).map((p) => avatarChip(p, { small: true })).join("") || `<span class="who-s">담당 미정</span>`;
    return `<a class="dcard ${tone}" href="board.html?p=${encodeURIComponent(b.project)}&c=${encodeURIComponent(c.id)}">
      <div class="dtop">${statusChip(c.status)}<span class="pmin">${esc(b.emoji || "")} ${esc(b.title || b.short || "")}</span></div>
      <div class="dtitle">${esc(c.title)}</div>
      <div class="dnote">${esc(c.summary || (c.kind === "log" ? "공통 일지 · 결정사항 로그" : ""))}</div>
      <div class="dfoot"><span class="who-s">담당 ${who}</span><span class="dlink">${esc(b.short || "보드")} 보드 →</span></div>
    </a>`;
  }).join("");
}

function renderProjects(boards, threads, rules, draftsCount) {
  const box = $("#projectGrid");
  if (!box) return;
  const pmeta = (rules && rules.projects) || [];
  const boardBy = Object.fromEntries(boards.map((b) => [b.project, b]));
  const parts = [];
  for (const p of pmeta) {
    const b = boardBy[p.id] || { cards: [] };
    const cards = b.cards || [];
    const badge = p.id === "commons"
      ? { st: "완료", n: cards.length }
      : topBadge(b);
    const team = (p.team || []).slice(0, 3).map((n) => avatarChip(n, { small: true })).join("") +
      ((p.team || []).length > 3 ? `<span class="more">+${p.team.length - 3}</span>` : "");
    const metaPath = `data/boards/${p.id}.json`;
    parts.push(`<a class="pcard tone-${p.tone}" href="board.html?p=${encodeURIComponent(p.id)}">
      <div class="ptop"><span class="pico">${esc(p.emoji)}</span><span class="stx">${esc(badge.st === "완료" && p.id === "commons" ? "로그" : badge.st)} ${badge.n}</span></div>
      <h3>${esc(p.title)}</h3>
      <div class="pdesc">${esc(p.subtitle || "")}</div>
      <div class="pbody">${team}</div>
      <div class="psrc">📄 ${esc(metaPath)} · ${cards.length}건</div>
      <div class="pfoot"><span>🕒 ${esc(fmtShortDate(b.updated || ""))} 업데이트</span><span class="pgo">보드 열기 →</span></div>
    </a>`);
  }
  // 토론 카드
  const talkN = threads.filter((t) => t.status === "논의중").length;
  const talkAll = threads.length;
  const talkWho = Array.from(new Set(threads.flatMap((t) => t.participants || []).map(canonName).filter((x) => x !== "전체"))).slice(0, 3)
    .map((n) => avatarChip(n, { small: true })).join("");
  const lastTalk = threads.map((t) => t.updated || "").sort().pop() || "";
  parts.push(`<a class="pcard tone-lilac" href="discussion.html">
    <div class="ptop"><span class="pico">💬</span><span class="stx">논의중 ${talkN}</span></div>
    <h3>토론 · 의견 보드</h3>
    <div class="pdesc">비동기 토론 — [닉네임] 말머리 · 뮤즈 3줄 결론</div>
    <div class="pbody">${talkWho}${talkAll > 3 ? `<span class="more">+${talkAll - 3}</span>` : ""}</div>
    <div class="psrc">💬 data/discussions/index.json · ${talkAll}건</div>
    <div class="pfoot"><span>🕒 ${esc(fmtShortDate(lastTalk))} 업데이트</span><span class="pgo">토론 열기 →</span></div>
  </a>`);
  // data 저장소 카드
  const writeOn = isWriteEnabled();
  parts.push(`<a class="pcard repo" href="${esc(CFG.REPO_URL)}" target="_blank" rel="noopener noreferrer">
    <div class="ptop"><span class="pico">📦</span><span class="stx">${writeOn ? "● 쓰기 연결됨" : "● 연결 전"}</span></div>
    <h3>data/ 저장소</h3>
    <div class="pdesc">${esc(CFG.REPO)} · GitHub Pages</div>
    <div class="pbody"><span class="mini">보드 ${boards.length}</span><span class="mini">토론 ${talkAll}</span><span class="mini">초안 ${draftsCount}</span></div>
    <div class="psrc">data/boards · data/discussions · data/drafts</div>
    <div class="pfoot"><span>${writeOn ? "✍️ Worker로 바로 커밋" : "🔒 보기 전용 · Worker 연결 전"}</span><span class="pgo">GitHub 열기 →</span></div>
  </a>`);
  box.innerHTML = parts.join("");
}

async function main() {
  const today = new Date();
  const dateEl = $("#homeDate");
  if (dateEl) dateEl.textContent = fmtDateKo(dateStr(today)) + " 기준";
  try {
    const rules = await loadRules();
    const [boards, disc] = await Promise.all([loadAllBoards(rules), loadDiscussions()]);
    const threads = disc.threads || [];
    renderStats(boards);
    renderToday(boards, threads);
    const draftsCount = 8;
    renderProjects(boards, threads, rules, draftsCount);
    const pulse = $("#repoPulse");
    if (pulse) pulse.textContent = `📦 data/ · ${boards.reduce((n, b) => n + (b.cards || []).length, 0)}건 불러옴`;
    const tabCount = $("#tabBoardCount");
    if (tabCount) tabCount.textContent = "";
  } catch (e) {
    console.error(e);
    const box = $("#todayGrid");
    if (box) box.innerHTML = `<div class="empty-card">데이터를 불러오지 못했어요: ${esc(e.message || e)}</div>`;
  }
}

main();

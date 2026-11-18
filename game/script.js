/* =========================================================
 * 雨の日の観光プランナー — ゲーム進行（Ver.2.2）
 * テキスト・施設・営業時間・地図・判定条件は data.js（GAME_DATA）にあります。
 * このファイルは災害の種類に依存しない共通の進行役です。
 * ========================================================= */
(function () {
  "use strict";

  const D = window.GAME_DATA;
  const SPOTS = D.spots;
  const SLOTS = D.slots;
  const SLOT_KEYS = Object.keys(SLOTS); // morning / noon / evening
  const J = D.judge;
  const app = document.getElementById("app");
  const LOG_KEY = "amePlanner.logs";
  const DEV = /[?&]dev(=1)?\b/.test(location.search);

  /* ---------------- 状態 ---------------- */
  let gameState = null; // 計測用（開発者向けログ）
  let ui = null; // 画面の一時状態
  let actions = {}; // data-act → 関数

  function newGameState() {
    return {
      version: D.meta.version,
      scenarioId: D.meta.scenarioId,
      playId: Date.now().toString(36),
      startedAt: new Date().toISOString(),
      finishedAt: null,
      round: 1, // 1 = 初回、2 = 安全チェック不合格後の再調査
      openedMaterials: [], // {key, name, order, round, at}（同じ資料を再度開いても記録）
      viewedSpotDetails: [], // パンフレットで詳細を開いた施設
      questionsAsked: [], // {who, id, q, round, at}
      knownWishes: Object.keys(D.wishes).filter((k) => D.wishes[k].initial), // お願いメモに出ている希望
      wishLog: [], // {id, source, round, at}
      viewedWeatherArticle: false,
      viewedBosaiSite: false,
      hazardDiscovered: null, // {at, round, openedCountBefore}
      viewedNoticePhoto: false,
      basicIssues: [], // 提出前の基本条件チェックで見つかった問題
      safetyChecks: [], // {round, plan, pass, issues, at}
      firstPlan: null,
      firstSafety: null,
      finalPlan: null,
      finalSafety: null,
      openedAfterFail: [], // 安全チェック不合格後に確認した資料
      satisfaction: null, // {misaki, yui}
      result: null, // GOOD / NORMAL / BAD
      sceneLog: [],
    };
  }

  function emptyPlan() {
    const p = {};
    SLOT_KEYS.forEach((s) => (p[s] = null));
    return p;
  }

  function newUi() {
    return {
      plan: emptyPlan(),
      activeSlot: SLOT_KEYS[0],
      legendKey: null,
      photoZoom: false,
      talkWho: null,
      backOf: {},
      currentMaterial: null,
      onBoard: false,
    };
  }

  function now() {
    return new Date().toISOString();
  }

  function logScene(id) {
    if (gameState) gameState.sceneLog.push({ scene: id, round: gameState.round, at: now() });
  }

  /* ---------------- ユーティリティ ---------------- */
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function avatar(who, extra) {
    const c = D.characters[who];
    if (!c || !c.icon) return "";
    return `<span class="avatar ${extra || ""}" style="--c:${c.color}" aria-hidden="true">${esc(c.icon)}</span>`;
  }
  function planEntries(p) {
    return SLOT_KEYS.filter((s) => p[s]).map((s) => [s, p[s]]);
  }
  function planCount(p) {
    return planEntries(p).length;
  }
  function planRecord(p) {
    const r = {};
    SLOT_KEYS.forEach((s) => (r[s] = p[s] ? { id: p[s], name: SPOTS[p[s]].name } : null));
    return r;
  }
  function planText(p) {
    if (!p) return "";
    return SLOT_KEYS.filter((s) => p[s])
      .map((s) => `${SLOTS[s].label}:${typeof p[s] === "string" ? SPOTS[p[s]].name : p[s].name}`)
      .join(" / ");
  }
  function knows(id) {
    return gameState.knownWishes.includes(id);
  }
  // お願いメモに希望を追加（新しく追加されたものを返す）
  function reveal(ids, source) {
    const added = ids.filter((id) => !knows(id));
    added.forEach((id) => {
      gameState.knownWishes.push(id);
      gameState.wishLog.push({ id, source, round: gameState.round, at: now() });
    });
    return added;
  }

  /* --- 営業時間アイコン --- */
  function hoursIcons(hours, label) {
    return `<span class="hours">${label ? `<span class="hours-label">${esc(label)}</span>` : ""}${SLOT_KEYS.map(
      (s) => `<span class="h ${hours.includes(s) ? "on" : "off"}" title="${esc(SLOTS[s].label)}${hours.includes(s) ? "：営業" : "：時間外"}"><span aria-hidden="true">${SLOTS[s].icon}</span>${esc(SLOTS[s].label)}</span>`
    ).join("")}</span>`;
  }

  /* ---------------- 判定 ---------------- */
  // 基本条件（提出前）：予約との重複など
  function basicIssues(plan) {
    return J.basic.conflicts.filter((c) => c.spots.includes(plan[c.slot]));
  }

  // 母の安全チェック（安全性のみ）
  function safetyCheck(plan) {
    const cond = J.safety.conditions;
    const issues = [];
    planEntries(plan).forEach(([slot, id]) => {
      const s = SPOTS[id];
      if (s.risk === "landslideZone" && cond.longRain) issues.push({ slot, spot: id, type: "hazard" });
      if (cond.closedRoads.includes(s.road)) issues.push({ slot, spot: id, type: "road" });
    });
    return { pass: issues.length === 0, issues };
  }

  // 満足度チェック（時間帯によって有効になる特徴も考慮）
  function hasFeature(id, slot, f) {
    const v = SPOTS[id].features[f];
    return v === true || (Array.isArray(v) && v.includes(slot));
  }
  function satisfaction(plan) {
    const entries = planEntries(plan);
    const r = {};
    Object.entries(J.satisfaction).forEach(([who, needs]) => {
      const missing = needs.filter((f) => !entries.some(([slot, id]) => hasFeature(id, slot, f)));
      r[who] = { ok: missing.length === 0, missing };
    });
    return r;
  }

  /* ---------------- 画面描画 ---------------- */
  function render({ scene, bg, body, footer, noTop, keepScroll }) {
    actions = {};
    const old = document.getElementById("content");
    const oldTop = keepScroll && old ? old.scrollTop : 0;
    const top = noTop
      ? ""
      : `<header class="topbar">
          <span class="scene-label">${esc(scene || "")}</span>
          <span class="top-right">${DEV ? `<button class="icon-btn dev" data-act="dev">DEV</button>` : ""}<button class="icon-btn" data-act="askTitle" aria-label="${esc(D.ui.toTitle)}">⟲</button></span>
        </header>`;
    app.innerHTML = `
      <div class="screen bg-${bg || "inn"}">
        ${top}
        <main class="content" id="content">${body}</main>
        ${footer ? `<footer class="footer">${footer}</footer>` : ""}
      </div>`;
    actions.askTitle = askTitle;
    actions.dev = openDev;
    if (!keepScroll) {
      const first = app.querySelector("[data-autofocus]") || app.querySelector(".content button, .footer button");
      if (first) first.focus({ preventScroll: true });
    }
    const c = document.getElementById("content");
    if (c) c.scrollTop = oldTop;
  }

  // クリック／タップの共通処理
  app.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (!el || el.disabled || el.getAttribute("aria-disabled") === "true") return;
    const fn = actions[el.dataset.act];
    if (fn) fn(el.dataset.arg);
  });
  // キーボード：Enter / Space で会話を進める
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    if (document.querySelector(".modal")) return;
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === "BUTTON" || tag === "A" || tag === "TEXTAREA") return; // ボタンは標準動作
    const nx = app.querySelector('[data-act="next"]');
    if (nx) {
      e.preventDefault();
      nx.click();
    }
  });

  // 確認ダイアログ（共通）。no を省略するとボタン1つ
  function confirmModal({ title, body, yes, no, yesClass, onYes }) {
    const ov = document.createElement("div");
    ov.className = "modal";
    ov.innerHTML = `
      <div class="modal-box" role="dialog" aria-modal="true">
        <p class="modal-title">${esc(title)}</p>
        ${body || ""}
        <div class="row">
          ${no ? `<button class="btn" data-m="no">${esc(no)}</button>` : ""}
          <button class="btn ${yesClass || "primary"}" data-m="yes">${esc(yes)}</button>
        </div>
      </div>`;
    document.body.appendChild(ov);
    ov.querySelector("[data-m]").focus();
    ov.addEventListener("click", (e) => {
      const m = e.target.closest("[data-m]");
      if (!m) return;
      ov.remove();
      if (m.dataset.m === "yes" && onYes) onYes();
    });
  }

  /* ---------------- 会話 ---------------- */
  // lines: [[who, text], ...] / opts: {scene, bg, cast, extra}
  function dialogue(lines, done, opts) {
    opts = opts || {};
    let i = 0;
    const show = () => {
      const [who, raw] = lines[i];
      const ch = D.characters[who];
      const cast = (opts.cast || ["mom"])
        .map((w) => avatar(w, "big " + (w === who ? "speaking" : "")))
        .join("");
      const cls = who === "sys" ? "narration" : who === "think" ? "think" : "";
      render({
        scene: opts.scene,
        bg: opts.bg,
        body: `
          ${opts.extra || ""}
          <div class="stage">${cast}</div>`,
        footer: `
          <button class="textbox ${cls}" data-act="next" data-autofocus>
            ${ch.name ? `<span class="speaker" style="--c:${ch.color}">${esc(ch.name)}</span>` : ""}
            <span class="line">${esc(raw)}</span>
            <span class="tap">${esc(D.ui.tapToNext)} ▼</span>
          </button>`,
      });
      actions.next = () => {
        i++;
        if (i >= lines.length) done();
        else show();
      };
    };
    show();
  }

  // 区切りごとに登場人物が変わる会話 segments: [{cast, lines}]
  function dialogueSegments(segments, done, opts) {
    let k = 0;
    const step = () => {
      if (k >= segments.length) return done();
      const seg = segments[k++];
      dialogue(seg.lines, step, Object.assign({}, opts, { cast: seg.cast }));
    };
    step();
  }

  function transition(text, done) {
    render({
      noTop: true,
      bg: "dark",
      body: `<div class="transition"><p>${esc(text)}</p></div>`,
      footer: `<button class="btn primary" data-act="go" data-autofocus>${esc(D.ui.next)}</button>`,
    });
    actions.go = done;
  }

  function thinkBubble(text) {
    return `<div class="speech think">${avatar("me")}<p>${esc(text)}</p></div>`;
  }

  /* ---------------- タイトル ---------------- */
  function title() {
    render({
      noTop: true,
      bg: "title",
      body: `
        <div class="title-wrap">
          <div class="title-art" aria-hidden="true">☔🏠🌿</div>
          <h1>${esc(D.meta.title)}</h1>
          <p class="subtitle">${esc(D.meta.subtitle)}</p>
          <p class="disclaimer">${esc(D.meta.disclaimer)}</p>
        </div>`,
      footer: `<button class="btn primary big" data-act="start" data-autofocus>${esc(D.ui.start)}</button>
               <p class="ver">ver ${esc(D.meta.version)}</p>`,
    });
    actions.start = startGame;
  }

  function startGame() {
    gameState = newGameState();
    ui = newUi();
    scene1();
  }

  function askTitle() {
    confirmModal({
      title: D.ui.confirmTitle,
      body: `<p>${esc(D.ui.confirmBody)}</p>`,
      yes: D.ui.yes,
      no: D.ui.no,
      yesClass: "danger",
      onYes: title,
    });
  }

  /* ---------------- ① 宿泊客からの相談 ---------------- */
  function scene1() {
    logScene("s1");
    dialogueSegments(D.intro, missionScreen, { scene: D.scenes.s1, bg: "inn" });
  }

  function missionScreen() {
    const M = D.mission;
    render({
      scene: D.scenes.s1,
      bg: "inn",
      body: `
        <div class="mission big">
          <span class="mission-tag">${esc(M.tag)}</span>
          <p class="mission-title">${esc(M.title)}</p>
          <ul class="mission-list">
            ${M.items.map((it) => `<li><b>${esc(it.label)}</b>${esc(it.text)}</li>`).join("")}
          </ul>
        </div>`,
      footer: `<button class="btn primary" data-act="go" data-autofocus>${esc(M.button)}</button>`,
    });
    actions.go = hub;
  }

  /* ---------------- ② 資料調査（ハブ）／⑤ 再調査 ---------------- */
  function hubScene() {
    return gameState.round === 1 ? D.scenes.s2 : D.scenes.s5;
  }

  function materialVisible(k) {
    const m = D.materials[k];
    if (!m.hidden) return true;
    return k === "hazard" && !!gameState.hazardDiscovered;
  }

  function hub() {
    logScene(gameState.round === 1 ? "s2" : "s5");
    ui.currentMaterial = null;
    const opened = new Set(gameState.openedMaterials.map((m) => m.key));
    const cards = Object.entries(D.materials)
      .filter(([k]) => materialVisible(k))
      .map(([k, m]) => {
        const badge = opened.has(k)
          ? `<span class="badge">✓ 確認済み</span>`
          : m.hidden
          ? `<span class="badge found">${esc(D.hub.newTag)}</span>`
          : `<span class="badge new">未確認</span>`;
        return `
        <button class="material ${m.wide ? "wide" : ""}" data-act="open" data-arg="${k}">
          <span class="m-icon" aria-hidden="true">${m.icon}</span>
          <span class="m-text">
            <span class="m-name">${esc(m.name)}</span>
            ${m.sub ? `<span class="m-sub">${esc(m.sub)}</span>` : ""}
          </span>
          ${badge}
        </button>`;
      })
      .join("");
    render({
      scene: hubScene(),
      bg: "front",
      body: `
        ${thinkBubble(gameState.round === 1 ? D.hub.lead : D.hub.retryLead)}
        <div class="material-grid">${cards}</div>
        <p class="small">${esc(D.hub.note)}</p>`,
      footer: `<button class="btn primary" data-act="board">${esc(D.hub.toBoard)}</button>`,
    });
    actions.open = (k) => openMaterial(k, hub);
    actions.board = board;
  }

  // 資料名（ハブにない下位ページも含む）
  function materialName(key) {
    if (D.materials[key]) return D.materials[key].name;
    if (key === "article") return D.article.title;
    if (key === "site") return D.site.title;
    if (key.startsWith("spot:")) return SPOTS[key.slice(5)].name;
    return key;
  }

  function recordOpen(key) {
    const rec = { key, name: materialName(key), order: gameState.openedMaterials.length + 1, round: gameState.round, at: now() };
    gameState.openedMaterials.push(rec);
    if (gameState.round === 2) gameState.openedAfterFail.push(rec.key);
  }

  const VIEWS = {};
  function openMaterial(key, back) {
    recordOpen(key);
    ui.backOf[key] = back;
    ui.currentMaterial = null;
    ui.legendKey = null;
    if (key === "reservation") reveal(["breakfast"], "reservation");
    if (key === "article") gameState.viewedWeatherArticle = true;
    if (key === "site") gameState.viewedBosaiSite = true;
    if (key === "talk") ui.talkWho = null;
    if (key.startsWith("spot:")) {
      const id = key.slice(5);
      if (!gameState.viewedSpotDetails.includes(id)) gameState.viewedSpotDetails.push(id);
      return viewSpotDetail(id);
    }
    VIEWS[key]();
  }

  function materialFrame(key, inner, opts) {
    opts = opts || {};
    const same = ui.currentMaterial === key; // 同じ資料の中での操作ならスクロール位置を保つ
    ui.currentMaterial = key;
    render({
      scene: hubScene() + "｜" + materialName(key),
      bg: "paper",
      body: inner,
      footer: `<button class="btn" data-act="back">← ${esc(D.ui.back)}</button>`,
      keepScroll: same,
    });
    actions.back = () => {
      ui.currentMaterial = null;
      (ui.backOf[key] || hub)();
    };
  }

  /* --- お願いメモ --- */
  VIEWS.memo = function viewMemo() {
    const M = D.memo;
    const groups = M.groups
      .map((g) => {
        const items = Object.entries(D.wishes).filter(([id, w]) => w.who === g.who && knows(id));
        if (!items.length) return "";
        const who = g.who === "both" ? `<span class="memo-icon" aria-hidden="true">👥</span>` : avatar(g.who);
        return `
          <li class="memo-item">
            <span class="memo-who">${who}</span>
            <div>
              <div class="memo-label">${esc(g.label)}</div>
              <ul class="memo-wishes">${items.map(([, w]) => `<li>${esc(w.text)}</li>`).join("")}</ul>
            </div>
          </li>`;
      })
      .join("");
    const hidden = Object.keys(D.wishes).some((id) => !knows(id));
    materialFrame(
      "memo",
      `<div class="memo-paper">
         <h2>📝 ${esc(M.title)}</h2>
         <ul class="memo-list">${groups}</ul>
       </div>
       <div class="note">${esc(M.plan)}${hidden ? `<br>${esc(M.hiddenHint)}` : ""}</div>`
    );
  };

  /* --- 宿泊客に話を聞く --- */
  VIEWS.talk = function viewTalk() {
    const T = D.talk;
    const askedIds = new Set(gameState.questionsAsked.map((q) => q.id));
    let inner;
    if (!ui.talkWho) {
      inner = `
        <h2>💬 ${esc(T.title)}</h2>
        <p>${esc(T.lead)}</p>
        <div class="guest-pick">
          ${Object.keys(T.guests)
            .map((w) => {
              const n = T.guests[w].questions.filter((q) => askedIds.has(q.id)).length;
              return `<button class="guest-btn" data-act="who" data-arg="${w}">${avatar(w, "big speaking")}<span class="g-name">${esc(D.characters[w].name)}さん</span><span class="small">${n} / ${T.guests[w].questions.length} ${esc(T.asked)}</span></button>`;
            })
            .join("")}
        </div>`;
    } else {
      const w = ui.talkWho;
      inner = `
        <div class="speech">${avatar(w)}<p>${esc(D.characters[w].name)}さん：${esc(T.pickQuestion)}</p></div>
        <div class="choices">
          ${T.guests[w].questions
            .map((q) => `<button class="choice" data-act="ask" data-arg="${q.id}">${esc(q.q)}${askedIds.has(q.id) ? ` <span class="badge">${esc(T.asked)}</span>` : ""}</button>`)
            .join("")}
        </div>
        <button class="btn sub-btn" data-act="who" data-arg="">${esc(T.back)}</button>`;
    }
    materialFrame("talk", inner);
    actions.who = (w) => {
      ui.talkWho = w || null;
      ui.currentMaterial = null;
      VIEWS.talk();
    };
    actions.ask = (qid) => {
      const w = ui.talkWho;
      const q = T.guests[w].questions.find((x) => x.id === qid);
      gameState.questionsAsked.push({ who: w, id: q.id, q: q.q, round: gameState.round, at: now() });
      const added = reveal(q.reveals, "talk:" + q.id);
      const lines = [["me", q.q], ...q.a];
      if (added.length) lines.push(["sys", D.memo.added + "：" + added.map((id) => D.wishes[id].text).join("／")]);
      dialogue(
        lines,
        () => {
          ui.currentMaterial = null;
          VIEWS.talk();
        },
        { scene: hubScene() + "｜" + D.materials.talk.name, bg: "inn", cast: [w] }
      );
    };
  };

  /* --- 観光パンフレット --- */
  function spotCard(id, opts) {
    const s = SPOTS[id];
    opts = opts || {};
    return `
      <div class="spot-card">
        <div class="spot-photo" aria-hidden="true">${s.emoji}</div>
        <div class="spot-body">
          <div class="spot-name">${esc(s.name)} <span class="area-tag">${esc(s.district)}</span></div>
          ${opts.noHours ? "" : hoursIcons(s.hours, s.hoursLabel)}
          ${opts.brief ? `<p class="spot-text">${esc(s.brief)}</p>` : ""}
        </div>
      </div>`;
  }

  VIEWS.pamphlet = function viewPamphlet() {
    materialFrame(
      "pamphlet",
      `<h2>${esc(D.pamphlet.title)}</h2>
       <p class="small">${esc(D.pamphlet.note)}</p>
       ${Object.keys(SPOTS)
         .map((id) => `<button class="spot-link" data-act="detail" data-arg="${id}">${spotCard(id, { brief: true })}<span class="more">${esc(D.pamphlet.more)} ›</span></button>`)
         .join("")}`
    );
    actions.detail = (id) => openMaterial("spot:" + id, VIEWS.pamphlet);
  };

  function viewSpotDetail(id) {
    const s = SPOTS[id];
    const acts = (s.activities || [])
      .map((a) => `<div class="activity"><b>${esc(a.name)}</b>${hoursIcons(a.slots)}</div>`)
      .join("");
    materialFrame(
      "spot:" + id,
      `<div class="spot-detail">
         <div class="detail-photo" aria-hidden="true">${s.emoji}</div>
         <h2>${esc(s.name)}</h2>
         <p class="small">${esc(s.district)}／${esc(D.roads[s.road].name)}沿い</p>
         <div class="detail-hours"><span class="dh-title">${esc(D.pamphlet.hoursTitle)}</span>${hoursIcons(s.hours, s.hoursLabel)}</div>
         ${acts}
         <ul class="detail-list">${s.detail.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
       </div>`
    );
  }

  /* --- 地図（観光マップ・ハザードマップ） --- */
  function mapSvg(mode) {
    const L = D.mapLayout;
    const hz = mode === "hazard";
    const pin = (p, cls) => `
      <g class="pin ${cls}">
        <circle cx="${p.x}" cy="${p.y}" r="6"/>
        <text x="${p.x}" y="${p.y + (p.ly || -10)}" text-anchor="middle">${esc(p.label)}</text>
      </g>`;
    const roads = Object.entries(L.roadPaths)
      .map(([k, r]) => `<path class="road" d="${r.d}"/>`)
      .join("");
    const roadLabels = Object.entries(L.roadPaths)
      .map(([k, r]) => `<text class="road-label" x="${r.label.x}" y="${r.label.y}" text-anchor="${r.label.anchor}">${esc(D.roads[k].name)}</text>`)
      .join("");
    return `
    <svg class="map-svg ${hz ? "hz" : ""}" viewBox="${L.viewBox}" role="img" aria-label="${hz ? "架空の土砂災害ハザードマップ" : "架空の観光マップ"}">
      <rect x="0" y="0" width="340" height="330" fill="${hz ? "#f4f4ef" : "#eef3e6"}"/>
      <path d="${L.mountains}" fill="${hz ? "#dfe4d8" : "#b9d6a4"}"/>
      <ellipse cx="${L.lake.cx}" cy="${L.lake.cy}" rx="${L.lake.rx}" ry="${L.lake.ry}" fill="#a9d3f0"/>
      <path d="${L.river}" fill="none" stroke="#7fb7e6" stroke-width="6"/>
      ${
        hz
          ? L.zones.yellow.map((d) => `<path class="zone yellow" d="${d}"/>`).join("") +
            L.zones.red.map((e) => `<ellipse class="zone red" cx="${e.cx}" cy="${e.cy}" rx="${e.rx}" ry="${e.ry}"/>`).join("")
          : ""
      }
      <g class="roads">${roads}</g>
      ${L.districts.map((d) => `<text class="district" x="${d.x}" y="${d.y}" text-anchor="middle">${esc(d.name)}</text>`).join("")}
      <text class="pass-label" x="${L.pass.x}" y="${L.pass.y}" text-anchor="end">▲${esc(L.pass.name)}</text>
      ${roadLabels}
      <g class="station"><rect x="${L.station.x - 9}" y="${L.station.y - 5}" width="18" height="10" rx="2"/><text x="${L.station.x + (L.station.lx || 0)}" y="${L.station.y + (L.station.ly || 18)}" text-anchor="${L.station.anchor || "middle"}">${esc(L.station.label)}</text></g>
      ${Object.values(SPOTS).map((s) => pin(s.map, "spot")).join("")}
      ${pin(L.inn, "inn")}
      ${
        hz
          ? L.shelters
              .map(
                (s) => `<g class="pin shelter"><rect x="${s.x - 7}" y="${s.y - 7}" width="14" height="14" rx="3"/><text x="${s.x}" y="${s.y + 3.5}" text-anchor="middle" class="shelter-mark">避</text><text x="${s.x}" y="${s.y + 18}" text-anchor="middle">${esc(s.label)}</text></g>`
              )
              .join("")
          : ""
      }
    </svg>`;
  }

  VIEWS.map = function viewMap() {
    const M = D.map;
    materialFrame(
      "map",
      `<h2>${esc(M.title)}</h2>
       <div class="map-box">${mapSvg("tourist")}</div>
       <p class="small">${esc(M.note)}</p>
       <div class="map-legend">${M.legend.map((l) => `<span><i class="lg-${l.cls}"></i>${esc(l.label)}</span>`).join("")}</div>
       <h3 class="sub-h">${esc(M.roadsTitle)}</h3>
       <ul class="road-list">
         ${Object.values(D.roads)
           .map((r) => `<li><b>${esc(r.name)}</b><span>${esc(r.to)}</span>${r.note ? `<span class="small">${esc(r.note)}</span>` : ""}</li>`)
           .join("")}
       </ul>`
    );
  };

  VIEWS.hazard = function viewHazard() {
    const H = D.hazard;
    const legendBtns = Object.entries(H.legend)
      .map(
        ([k, l]) => `<button class="legend-btn ${ui.legendKey === k ? "on" : ""}" data-act="legend" data-arg="${k}">
            <span class="swatch sw-hz-${k}"></span>${esc(l.label)}</button>`
      )
      .join("");
    const exp = ui.legendKey && H.legend[ui.legendKey];
    materialFrame(
      "hazard",
      `<div class="tag">${esc(H.tag)}</div>
       <h2>${esc(H.title)}</h2>
       <div class="map-box">${mapSvg("hazard")}</div>
       <p class="small">${esc(H.note)}</p>
       <div class="legend">${legendBtns}</div>
       <div class="legend-exp" aria-live="polite">${exp ? `<b>${esc(exp.label)}</b><br>${esc(exp.text)}` : "凡例をタップすると説明が表示されます。"}</div>
       <div class="note">${esc(H.caution)}</div>`
    );
    actions.legend = (k) => {
      ui.legendKey = k;
      VIEWS.hazard();
    };
  };

  /* --- 口コミサイト --- */
  VIEWS.reviews = function viewReviews() {
    const R = D.reviews;
    const st = (n) => "★".repeat(n) + "☆".repeat(5 - n);
    materialFrame(
      "reviews",
      `<div class="tag">${esc(R.tag)}</div>
       <h2>${esc(R.title)}</h2>
       ${Object.keys(SPOTS)
         .map(
           (id) => `<section class="review-spot">
              <h3><span aria-hidden="true">${SPOTS[id].emoji}</span> ${esc(SPOTS[id].name)}</h3>
              ${(R.items[id] || []).map((r) => `<div class="review"><span class="r-stars">${st(r.stars)}</span><p>「${esc(r.text)}」</p></div>`).join("")}
            </section>`
         )
         .join("")}`
    );
  };

  /* --- 天気予報 → 関連記事 → 防災情報サイト → ハザードマップ --- */
  VIEWS.weather = function viewWeather() {
    const W = D.weather;
    materialFrame(
      "weather",
      `<h2>${esc(W.title)}</h2>
       <div class="forecast">
         <p class="fc-title">${esc(W.dayLabel)}</p>
         <div class="fc-row">
           ${W.forecast
             .map((f) => `<div class="day"><span class="d-label">${SLOTS[f.slot].icon} ${esc(SLOTS[f.slot].label)}</span><span class="d-icon" aria-hidden="true">${f.icon}</span><span>${esc(f.weather)}</span></div>`)
             .join("")}
         </div>
       </div>
       <div class="note">${esc(W.recent)}</div>
       <div class="note outlook">${esc(W.outlook)}</div>
       <div class="related">
         <p class="small">${esc(W.linkTitle)}</p>
         <button class="link-btn" data-act="article">📰 ${esc(W.link)} ›</button>
       </div>`
    );
    actions.article = () => openMaterial("article", VIEWS.weather);
  };

  VIEWS.article = function viewArticle() {
    const A = D.article;
    materialFrame(
      "article",
      `<div class="tag">${esc(A.tag)}</div>
       <h2>${esc(A.title)}</h2>
       <div class="article-body">${A.body.map((p) => `<p>${esc(p)}</p>`).join("")}</div>
       <button class="link-btn" data-act="site">🔎 ${esc(A.link)} ›</button>`
    );
    actions.site = () => openMaterial("site", VIEWS.article);
  };

  VIEWS.site = function viewSite() {
    const S = D.site;
    materialFrame(
      "site",
      `<div class="site-box">
         <div class="tag">${esc(S.tag)}</div>
         <h2>🏛️ ${esc(S.title)}</h2>
         <p>${esc(S.lead)}</p>
         ${S.links.map((l) => `<button class="link-btn big" data-act="hazard" data-arg="${l.key}">⚠️ ${esc(l.label)} ›</button>`).join("")}
         ${gameState.hazardDiscovered ? `<div class="note ok">${esc(S.found)}</div>` : ""}
         <p class="small">${esc(S.kikikuru)}</p>
       </div>`
    );
    actions.hazard = () => {
      if (!gameState.hazardDiscovered) {
        gameState.hazardDiscovered = {
          at: now(),
          round: gameState.round,
          openedCountBefore: gameState.openedMaterials.length,
        };
      }
      openMaterial("hazard", VIEWS.site);
    };
  };

  /* --- 地域のお知らせ --- */
  // 斜面の写真（仮のイラスト）。zoom=true で湧水部分を拡大
  function slopeSvg(zoom) {
    if (zoom) {
      return `<svg class="photo-svg" viewBox="0 0 300 170" role="img" aria-label="拡大した斜面の写真：土の間から水が湧き出している">
        <rect width="300" height="170" fill="#8a7352"/>
        <path d="M0 40 Q80 20 150 45 T300 35 V0 H0 Z" fill="#5f7d3e"/>
        <path d="M40 60 L70 90 L60 120 M200 55 L185 85 L205 110" stroke="#4d3d27" stroke-width="3" fill="none"/>
        <ellipse cx="150" cy="78" rx="26" ry="12" fill="#5d4a30"/>
        <path d="M140 80 Q135 115 120 170 M150 82 Q152 120 148 170 M160 80 Q170 115 182 170" stroke="#7fc4ef" stroke-width="7" fill="none" stroke-linecap="round" opacity=".9"/>
        <circle cx="150" cy="95" r="52" fill="none" stroke="#e0503a" stroke-width="3" stroke-dasharray="6 4"/>
      </svg>`;
    }
    return `<svg class="photo-svg" viewBox="0 0 300 170" role="img" aria-label="湧水が確認された斜面の写真">
      <rect width="300" height="170" fill="#cfd8dc"/>
      <path d="M0 170 L0 50 Q60 30 120 60 Q180 90 300 80 V170 Z" fill="#6d8f4e"/>
      <path d="M60 170 L90 95 Q120 80 160 110 L190 170 Z" fill="#8a7352"/>
      <path d="M124 108 Q122 135 118 170" stroke="#7fc4ef" stroke-width="3" fill="none"/>
      <circle cx="124" cy="112" r="16" fill="none" stroke="#e0503a" stroke-width="2" stroke-dasharray="4 3"/>
      <path d="M0 150 Q150 135 300 150" stroke="#9a9a9a" stroke-width="10" fill="none"/>
    </svg>`;
  }

  VIEWS.notice = function viewNotice() {
    const N = D.notice;
    materialFrame(
      "notice",
      `<div class="notice-board">
         <div class="tag">${esc(N.tag)}</div>
         <h2>${esc(N.title)}</h2>
         <ul class="notice-others">${N.others.map((o) => `<li>${esc(o)}</li>`).join("")}</ul>
         <div class="article">
           <p class="article-title">⚠ ${esc(N.articleTitle)}</p>
           ${N.body.map((p) => `<p>${esc(p)}</p>`).join("")}
           <button class="photo-btn" data-act="photo" aria-pressed="${ui.photoZoom}">${slopeSvg(ui.photoZoom)}</button>
           <p class="small">${esc(ui.photoZoom ? N.photoZoomCaption : N.photoCaption)}</p>
           ${ui.photoZoom ? `<div class="note">${esc(N.explain)}</div>` : ""}
         </div>
       </div>`
    );
    actions.photo = () => {
      ui.photoZoom = !ui.photoZoom;
      if (ui.photoZoom) gameState.viewedNoticePhoto = true;
      VIEWS.notice();
    };
  };

  /* --- 予約情報 --- */
  VIEWS.reservation = function viewReservation() {
    const R = D.reservation;
    materialFrame(
      "reservation",
      `<div class="ledger">
         <div class="tag">${esc(R.tag)}</div>
         <h2>📋 ${esc(R.title)}</h2>
         <table class="ledger-table">
           ${R.rows.map((r) => `<tr><th>${esc(r.label)}</th><td>${esc(r.value)}</td></tr>`).join("")}
         </table>
       </div>`
    );
  };

  /* ---------------- ③ 旅行プラン作成／⑤ プラン修正 ---------------- */
  function board() {
    const retry = gameState.round === 2;
    logScene(retry ? "s5_board" : "s3");
    const B = D.board;
    const plan = ui.plan;
    const count = planCount(plan);
    const active = ui.activeSlot;
    const slotBtn = (s) => {
      const id = plan[s];
      const breakfast = s === "morning" && knows("breakfast");
      return `<button class="slot ${active === s ? "active" : ""}" data-act="slot" data-arg="${s}" aria-pressed="${active === s}">
          <span class="slot-label">${SLOTS[s].icon} ${esc(SLOTS[s].label)}</span>
          <span class="slot-val">${id ? esc(SPOTS[id].name) : esc(B.empty)}</span>
          ${breakfast ? `<span class="slot-note">🍚 ${esc(B.breakfastNote)}</span>` : ""}
        </button>`;
    };
    const cards = Object.keys(SPOTS)
      .map((id) => {
        const s = SPOTS[id];
        const usedIn = SLOT_KEYS.find((k) => k !== active && plan[k] === id);
        const closed = !s.hours.includes(active);
        const full = !plan[active] && count >= J.basic.count;
        const chosen = plan[active] === id;
        const disabled = !chosen && (closed || usedIn || full);
        let tag = "";
        if (!chosen) {
          if (usedIn) tag = `<span class="closed used">${esc(SLOTS[usedIn].label)}${esc(B.usedIn)}</span>`;
          else if (closed) tag = `<span class="closed">${esc(SLOTS[active].label)}${esc(B.closed)}</span>`;
          else if (full) tag = `<span class="closed used">${esc(B.full)}</span>`;
        }
        // 体験の時間は、パンフレットで詳細を見た施設だけ表示
        const acts = gameState.viewedSpotDetails.includes(id) && s.activities
          ? s.activities.map((a) => `<span class="pc-act">${esc(a.short)}：${a.slots.map((x) => esc(SLOTS[x].label)).join("・")}</span>`).join("")
          : "";
        return `<button class="pick-card ${chosen ? "chosen" : ""}" data-act="pick" data-arg="${id}" ${disabled ? "disabled" : ""}>
            <span class="pc-photo" aria-hidden="true">${s.emoji}</span>
            <span class="pc-name">${esc(s.name)}</span>
            <span class="area-tag">${esc(s.district)}</span>
            ${hoursIcons(s.hours, s.hoursLabel)}
            ${acts}
            ${tag}
          </button>`;
      })
      .join("");
    const ready = count === J.basic.count;
    render({
      scene: retry ? D.scenes.s5 : D.scenes.s3,
      bg: "board",
      keepScroll: ui.onBoard,
      body: `
        <div class="board-head">
          <div class="mission"><span class="mission-tag">MISSION</span><span>${esc(B.mission)}</span></div>
          <button class="memo-link" data-act="memo">${esc(B.memo)}</button>
        </div>
        ${thinkBubble(ready ? B.ready : retry ? B.retryLead : B.lead)}
        <p class="lead small">${esc(B.howTo)}</p>
        <div class="slots three">${SLOT_KEYS.map(slotBtn).join("")}</div>
        <div class="pick-grid">${cards}</div>`,
      footer: `
        <div class="row">
          <button class="btn" data-act="mat">${esc(B.toMaterials)}</button>
          <button class="btn primary" data-act="go" ${ready ? "" : "disabled"}>${esc(retry ? B.toFinal : B.toPresent)}</button>
        </div>`,
    });
    ui.onBoard = true;
    const leave = (fn) => () => {
      ui.onBoard = false;
      fn();
    };
    actions.slot = (s) => {
      if (ui.activeSlot === s && plan[s]) plan[s] = null; // 同じ枠をもう一度タップで空にする
      ui.activeSlot = s;
      board();
    };
    actions.pick = (id) => {
      if (plan[active] === id) plan[active] = null;
      else plan[active] = id;
      // 次の空き枠へ（2か所そろうまで）
      if (planCount(plan) < J.basic.count) {
        const nextEmpty = SLOT_KEYS.find((k) => !plan[k] && k !== active);
        if (plan[active] && nextEmpty) ui.activeSlot = nextEmpty;
      }
      board();
    };
    actions.memo = leave(() => openMaterial("memo", board));
    actions.mat = leave(hub);
    actions.go = () => {
      if (!checkBasic()) return;
      leave(retry ? confirmFinal : presentation)();
    };
  }

  // 基本条件の確認（問題があれば提出せずにその場で直せる）
  function checkBasic() {
    const issues = basicIssues(ui.plan);
    if (!issues.length) return true;
    const c = issues[0];
    const known = knows(c.knownBy);
    gameState.basicIssues.push({ id: c.id, round: gameState.round, plan: planRecord(ui.plan), known, at: now() });
    confirmModal({
      title: "ちょっと待って",
      body: `${thinkBubble(known ? c.known : c.unknown)}`,
      yes: "プランを見直す",
    });
    return false;
  }

  /* ---------------- ④ 母の安全チェック ---------------- */
  function planSummary(p) {
    return `<div class="plan-summary">
        ${planEntries(p)
          .map(([s, id]) => `<div><span class="slot-label">${SLOTS[s].icon} ${esc(SLOTS[s].label)}</span>${spotCard(id, { noHours: true })}</div>`)
          .join("")}
      </div>`;
  }

  function copyPlan(p) {
    return Object.assign({}, p);
  }

  function presentation() {
    logScene("s4");
    const plan = copyPlan(ui.plan);
    gameState.firstPlan = planRecord(plan); // この時点の初回プランを記録
    dialogue(D.present.intro, () => runSafety(plan, 1), { scene: D.scenes.s4, bg: "evening", cast: ["mom"], extra: planSummary(plan) });
  }

  function runSafety(plan, round) {
    const r = safetyCheck(plan);
    gameState.safetyChecks.push({ round, plan: planRecord(plan), pass: r.pass, issues: r.issues, at: now() });
    if (round === 1) gameState.firstSafety = { pass: r.pass, issues: r.issues };
    else gameState.finalSafety = { pass: r.pass, issues: r.issues };
    const P = D.present;
    const opts = { scene: round === 1 ? D.scenes.s4 : D.scenes.s5, bg: "evening", cast: ["mom"] };
    if (r.pass) {
      if (round === 1) {
        gameState.finalPlan = planRecord(plan);
        gameState.finalSafety = { pass: true, issues: [] };
      }
      return safetyPassCard(() => dialogue(round === 1 ? P.pass : P.passRetry, () => propose(plan), opts));
    }
    if (round === 1) {
      // 不合格：母は答えを言わずに調査を促す → 1回だけ修正できる
      const types = [...new Set(r.issues.map((i) => i.type))];
      const lines = [...P.fail, ...types.map((t) => P.failHints[t]), ...P.failEnd];
      gameState.round = 2;
      return dialogue(lines, hub, opts);
    }
    gameState.result = "BAD";
    badEnd();
  }

  function safetyPassCard(done) {
    const P = D.present;
    render({
      scene: gameState.round === 1 ? D.scenes.s4 : D.scenes.s5,
      bg: "evening",
      body: `
        <div class="check-card">
          <p class="check-title">${avatar("mom")} ${esc(P.checkTitle)}</p>
          <ul class="checklist">
            ${J.safety.items.map((t) => `<li><span class="ck" aria-hidden="true">✔</span><div>${esc(t)}</div></li>`).join("")}
          </ul>
        </div>`,
      footer: `<button class="btn primary" data-act="go" data-autofocus>${esc(D.ui.next)}</button>`,
    });
    actions.go = done;
  }

  /* ---------------- ⑤ 最終提出 ---------------- */
  function confirmFinal() {
    const B = D.board;
    confirmModal({
      title: B.confirmTitle,
      body: planSummary(ui.plan),
      yes: B.confirmYes,
      no: B.confirmNo,
      onYes: submitFinal,
    });
  }

  function submitFinal() {
    const plan = copyPlan(ui.plan);
    gameState.finalPlan = planRecord(plan);
    logScene("final");
    dialogue(D.present.finalIntro, () => runSafety(plan, 2), { scene: D.scenes.s5, bg: "evening", cast: ["mom"], extra: planSummary(plan) });
  }

  /* ---------------- ⑥ 2人への提案 → GOOD / NORMAL ---------------- */
  function propose(plan) {
    logScene("s6");
    const Pr = D.propose;
    const sat = satisfaction(plan);
    gameState.satisfaction = sat;
    const allOk = Object.values(sat).every((x) => x.ok);
    gameState.result = allOk ? "GOOD" : "NORMAL";
    const opts = { scene: D.scenes.s6, bg: "morning", cast: ["misaki", "yui", "mom"] };
    const planCard = `<div class="recommend"><p class="rec-title">${esc(Pr.planTitle)}</p>${planSummary(plan)}</div>`;
    let lines;
    if (allOk) {
      lines = D.good.lines;
    } else {
      // 施設ごとの反応 → 満たせなかった希望 → 母のひとこと
      const reacts = planEntries(plan).map(([slot, id]) => {
        const s = SPOTS[id];
        const act = s.activities && s.activityReaction && s.activities.some((a) => a.slots.includes(slot));
        return act ? s.activityReaction : s.reaction;
      });
      const unsat = Object.keys(sat).filter((w) => !sat[w].ok).flatMap((w) => D.normal.unsatisfied[w]);
      lines = [...reacts, ...unsat, ...D.normal.after];
    }
    transition(Pr.transition, () =>
      dialogue(Pr.before, () => dialogue(lines, () => (allOk ? endCard("good", D.good, planSummary(plan)) : endCard("normal", D.normal, planSummary(plan))), Object.assign({}, opts, { extra: planCard })), opts)
    );
  }

  function endCard(kind, E, extra) {
    render({
      scene: D.scenes[kind],
      bg: kind === "bad" ? "evening" : "morning",
      body: `
        <div class="end-card ${kind}">
          <div class="end-badge">${esc(E.badge)}</div>
          <h1>「${esc(E.title)}」</h1>
          <p>${esc(E.text)}</p>
          ${extra || ""}
        </div>`,
      footer: `<button class="btn primary big" data-act="go" data-autofocus>${esc(D.toReflection)}</button>`,
    });
    actions.go = reflection;
  }

  /* ---------------- BAD END ---------------- */
  function badEnd() {
    logScene("bad");
    dialogue(D.bad.lines, () => endCard("bad", D.bad, `<p class="small">${esc(D.bad.note)}</p>`), {
      scene: D.scenes.bad,
      bg: "evening",
      cast: ["mom"],
    });
  }

  /* ---------------- 振り返り（全エンディング共通） ---------------- */
  function reflection() {
    logScene("reflection");
    if (!gameState.finishedAt) {
      gameState.finishedAt = new Date().toISOString();
      saveLog();
    }
    const R = D.reflection;
    render({
      scene: D.scenes.reflection,
      bg: "paper",
      body: `
        <h2 class="reflect-title">${esc(R.title)}</h2>
        ${R.sections
          .map((s) => `<section class="reflect"><h3>${esc(s.head)}</h3>${s.body.map((p) => `<p>${esc(p)}</p>`).join("")}</section>`)
          .join("")}
        <section class="reflect last"><h3>${esc(R.lastHead)}</h3><p>「${esc(R.last)}」</p></section>
        <p class="small">${esc(R.realNote)}</p>`,
      footer: `<div class="row">
          <button class="btn" data-act="title">${esc(R.toTitle)}</button>
          <button class="btn primary" data-act="retry" data-autofocus>${esc(R.retry)}</button>
        </div>`,
    });
    actions.retry = startGame;
    actions.title = title;
  }

  /* ---------------- ログ（ブラウザ内のみ） ---------------- */
  function saveLog() {
    try {
      const logs = JSON.parse(localStorage.getItem(LOG_KEY) || "[]");
      logs.push(JSON.parse(JSON.stringify(gameState)));
      localStorage.setItem(LOG_KEY, JSON.stringify(logs.slice(-50)));
    } catch (e) {
      /* 保存できない環境では何もしない */
    }
  }
  function loadLogs() {
    try {
      return JSON.parse(localStorage.getItem(LOG_KEY) || "[]");
    } catch (e) {
      return [];
    }
  }
  function downloadText(text, name, type) {
    const blob = new Blob([text], { type });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 500);
  }
  function download(obj, name) {
    downloadText(JSON.stringify(obj, null, 2), name, "application/json");
  }

  // 1プレイ＝1行のCSV（表計算ソフトで開ける形）
  const CSV_COLS = [
    ["playId", (l) => l.playId],
    ["version", (l) => l.version],
    ["startedAt", (l) => l.startedAt],
    ["finishedAt", (l) => l.finishedAt],
    ["result", (l) => l.result],
    ["firstPlan", (l) => planText(l.firstPlan)],
    ["firstSafety", (l) => (l.firstSafety ? (l.firstSafety.pass ? "PASS" : "FAIL") : "")],
    ["firstSafetyIssues", (l) => (l.firstSafety ? l.firstSafety.issues.map((i) => i.spot + ":" + i.type).join(" ") : "")],
    ["finalPlan", (l) => planText(l.finalPlan)],
    ["finalSafety", (l) => (l.finalSafety ? (l.finalSafety.pass ? "PASS" : "FAIL") : "")],
    ["misakiSatisfied", (l) => (l.satisfaction ? l.satisfaction.misaki.ok : "")],
    ["yuiSatisfied", (l) => (l.satisfaction ? l.satisfaction.yui.ok : "")],
    ["openedOrder", (l) => l.openedMaterials.map((m) => m.key).join(">")],
    ["openedAfterFail", (l) => (l.openedAfterFail || []).join(">")],
    ["questionsAsked", (l) => l.questionsAsked.map((q) => q.id).join(" ")],
    ["viewedWeatherArticle", (l) => l.viewedWeatherArticle],
    ["viewedBosaiSite", (l) => l.viewedBosaiSite],
    ["hazardDiscovered", (l) => !!l.hazardDiscovered],
    ["hazardDiscoveredRound", (l) => (l.hazardDiscovered ? l.hazardDiscovered.round : "")],
    ["hazardDiscoveredAfterOpens", (l) => (l.hazardDiscovered ? l.hazardDiscovered.openedCountBefore : "")],
    ["basicIssues", (l) => l.basicIssues.map((b) => b.id + (b.known ? "(known)" : "(unknown)")).join(" ")],
    ["knownWishes", (l) => l.knownWishes.join(" ")],
  ];
  function toCsv(logs) {
    const cell = (v) => {
      const s = v === null || v === undefined ? "" : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const head = CSV_COLS.map((c) => c[0]).join(",");
    const rows = logs.map((l) => CSV_COLS.map((c) => cell(c[1](l))).join(","));
    return "﻿" + [head, ...rows].join("\r\n");
  }

  // 開発者パネル（URLに ?dev=1 を付けたときだけ表示）
  function openDev() {
    const ov = document.createElement("div");
    ov.className = "modal dev";
    const cur = gameState ? JSON.stringify(gameState, null, 2) : "(未プレイ)";
    ov.innerHTML = `
      <div class="modal-box dev-box">
        <p class="modal-title">開発者用ログ</p>
        <pre>${esc(cur)}</pre>
        <p class="small">保存済みプレイ数：${loadLogs().length}（振り返り画面まで進むと保存）</p>
        <div class="row wrap">
          <button class="btn" data-d="cur">現在のログJSON</button>
          <button class="btn" data-d="all">全ログJSON</button>
          <button class="btn" data-d="csv">全ログCSV</button>
          <button class="btn danger" data-d="clear">保存ログ削除</button>
          <button class="btn primary" data-d="close">閉じる</button>
        </div>
      </div>`;
    document.body.appendChild(ov);
    ov.addEventListener("click", (e) => {
      const d = e.target.closest("[data-d]");
      if (!d) return;
      const k = d.dataset.d;
      if (k === "cur" && gameState) download(gameState, `amePlanner_${gameState.playId}.json`);
      if (k === "all") download(loadLogs(), "amePlanner_all_logs.json");
      if (k === "csv") downloadText(toCsv(loadLogs()), "amePlanner_all_logs.csv", "text/csv");
      if (k === "clear") {
        try {
          localStorage.removeItem(LOG_KEY);
        } catch (err) {}
        ov.remove();
      }
      if (k === "close") ov.remove();
    });
  }

  // テスト・調整用に公開
  window.AmePlanner = {
    get state() {
      return gameState;
    },
    get ui() {
      return ui;
    },
    title,
    startGame,
    safetyCheck,
    satisfaction,
    toCsv,
    loadLogs,
  };

  title();
})();

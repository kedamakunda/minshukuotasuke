/* =========================================================
 * 雨の日の観光プランナー — ゲーム進行
 * テキストは data.js（GAME_DATA）にあります。
 * ========================================================= */
(function () {
  "use strict";

  const D = window.GAME_DATA;
  const SPOTS = D.spots;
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
      playId: Date.now().toString(36),
      startedAt: new Date().toISOString(),
      finishedAt: null,
      openedMaterials: [], // {name, order, scene, at}
      viewedHazardMap: false,
      viewedRainHistory: false,
      viewedRequestMemo: false, // お願いメモを開いたか（Ver.1.1）
      firstPlan: null, // {am, pm}
      firstReason: null,
      presentations: [], // 全プレゼン履歴 {plan, reason, outcome, at}
      confirmAnswer: null, // 市街地プラン時の根拠確認
      precursorAnswer: "not_opened", // not_opened / opened_unanswered / A / B / C
      level4Answer: null,
      hintCount: 0,
      finalPlan: null,
      sceneLog: [],
    };
  }

  function newUi() {
    return {
      phase: "before_alert", // before_alert / after_alert
      draft: { am: null, pm: null },
      activeSlot: "am",
      mapMode: "tourist",
      legendKey: null,
      showHistory: false,
      materialFrom: "hub",
    };
  }

  function now() {
    return new Date().toISOString();
  }

  function logScene(id) {
    if (gameState) gameState.sceneLog.push({ scene: id, at: now() });
  }

  /* ---------------- ユーティリティ ---------------- */
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function stars(n) {
    return n > 0 ? "★".repeat(n) + "☆".repeat(5 - n) : "―";
  }
  function avatar(who, extra) {
    const c = D.characters[who];
    if (!c || !c.icon) return "";
    return `<span class="avatar ${extra || ""}" style="--c:${c.color}" aria-hidden="true">${esc(c.icon)}</span>`;
  }
  function isMountain(id) {
    return id && SPOTS[id].area === "mountain";
  }
  function fill(text) {
    const p = gameState && (gameState.finalPlan || ui.draft);
    return text.replace("{am}", p && p.am ? SPOTS[p.am].name : "").replace("{pm}", p && p.pm ? SPOTS[p.pm].name : "");
  }

  /* ---------------- 画面描画 ---------------- */
  function render({ scene, bg, body, footer, noTop }) {
    actions = {};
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
    const first = app.querySelector("[data-autofocus]") || app.querySelector(".content button, .footer button");
    if (first) first.focus({ preventScroll: true });
    const c = document.getElementById("content");
    if (c) c.scrollTop = 0;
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
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === "BUTTON" || tag === "A" || tag === "TEXTAREA") return; // ボタンは標準動作
    const nx = app.querySelector('[data-act="next"]');
    if (nx) {
      e.preventDefault();
      nx.click();
    }
  });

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
      render({
        scene: opts.scene,
        bg: opts.bg,
        body: `
          ${opts.extra || ""}
          <div class="stage">${cast}</div>`,
        footer: `
          <button class="textbox ${who === "sys" ? "narration" : ""}" data-act="next" data-autofocus>
            ${ch.name ? `<span class="speaker" style="--c:${ch.color}">${esc(ch.name)}</span>` : ""}
            <span class="line">${esc(fill(raw))}</span>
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

  function transition(text, done) {
    render({
      noTop: true,
      bg: "dark",
      body: `<div class="transition"><p>${esc(text)}</p></div>`,
      footer: `<button class="btn primary" data-act="go" data-autofocus>${esc(D.ui.next)}</button>`,
    });
    actions.go = done;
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
    const ov = document.createElement("div");
    ov.className = "modal";
    ov.innerHTML = `
      <div class="modal-box" role="dialog" aria-modal="true">
        <p class="modal-title">${esc(D.ui.confirmTitle)}</p>
        <p>${esc(D.ui.confirmBody)}</p>
        <div class="row">
          <button class="btn" data-m="no">${esc(D.ui.no)}</button>
          <button class="btn danger" data-m="yes">${esc(D.ui.yes)}</button>
        </div>
      </div>`;
    document.body.appendChild(ov);
    ov.querySelector('[data-m="no"]').focus();
    ov.addEventListener("click", (e) => {
      const m = e.target.closest("[data-m]");
      if (!m) return;
      ov.remove();
      if (m.dataset.m === "yes") title();
    });
  }

  /* ---------------- 1 相談 ---------------- */
  function scene1() {
    logScene("s1");
    dialogue(D.intro, hub, { scene: D.scenes.s1, bg: "inn", cast: ["mom", "misaki", "yui"] });
  }

  /* ---------------- 2 資料調査（ハブ） ---------------- */
  function hub() {
    logScene("s2");
    const opened = new Set(gameState.openedMaterials.map((m) => m.key));
    const cards = Object.entries(D.materials)
      .map(
        ([k, m]) => `
        <button class="material ${m.sub ? "wide" : ""}" data-act="open" data-arg="${k}">
          <span class="m-icon" aria-hidden="true">${m.icon}</span>
          <span class="m-text">
            <span class="m-name">${esc(m.name)}</span>
            ${m.sub ? `<span class="m-sub">${esc(m.sub)}</span>` : ""}
          </span>
          ${opened.has(k) ? `<span class="badge">✓ 確認済み</span>` : `<span class="badge new">未確認</span>`}
        </button>`
      )
      .join("");
    render({
      scene: ui.phase === "after_alert" ? D.scenes.s6 : D.scenes.s2,
      bg: "front",
      body: `
        <div class="speech">${avatar("me")}<p>${esc(D.hub.lead)}</p></div>
        <div class="material-grid">${cards}</div>`,
      footer: `<button class="btn primary" data-act="board">${esc(D.hub.toBoard)}</button>`,
    });
    actions.open = (k) => openMaterial(k, hub);
    actions.board = board;
  }

  function recordOpen(key) {
    gameState.openedMaterials.push({
      key,
      name: D.materials[key].name,
      order: gameState.openedMaterials.length + 1,
      scene: ui.phase,
      at: now(),
    });
  }

  function openMaterial(key, back) {
    recordOpen(key);
    ui.materialBack = back;
    if (key === "map") {
      ui.legendKey = null;
      if (ui.mapMode === "hazard") gameState.viewedHazardMap = true;
    }
    if (key === "memo") gameState.viewedRequestMemo = true;
    if (key === "notice" && gameState.precursorAnswer === "not_opened") {
      gameState.precursorAnswer = "opened_unanswered";
    }
    showMaterial(key);
  }

  function materialFrame(key, inner) {
    render({
      scene: (ui.phase === "after_alert" ? D.scenes.s6 : D.scenes.s2) + "｜" + D.materials[key].name,
      bg: "paper",
      body: inner,
      footer: `<button class="btn" data-act="back">← ${esc(D.ui.back)}</button>`,
    });
    actions.back = ui.materialBack || hub;
  }

  function showMaterial(key) {
    ({ memo: viewMemo, pamphlet: viewPamphlet, map: viewMap, weather: viewWeather, notice: viewNotice })[key]();
  }

  /* --- お願いメモ（宿泊客の希望） --- */
  function viewMemo() {
    const M = D.memo;
    const items = M.items
      .map(
        (it) => `
        <li class="memo-item">
          <span class="memo-who">${it.who.map((w) => avatar(w)).join("")}</span>
          <div>
            <div class="memo-label">${esc(it.label)} <span class="memo-tag">${esc(it.tag)}</span></div>
            <p>${esc(it.text)}</p>
          </div>
        </li>`
      )
      .join("");
    materialFrame(
      "memo",
      `<div class="memo-paper">
         <h2>📝 ${esc(M.title)}</h2>
         <p class="small">${esc(M.from)}</p>
         <ul class="memo-list">${items}</ul>
       </div>
       <div class="note">${esc(M.note)}</div>`
    );
  }

  /* --- 観光パンフレット --- */
  function spotCard(id, opts) {
    const s = SPOTS[id];
    opts = opts || {};
    return `
      <div class="spot-card area-${s.area}">
        <div class="spot-photo" aria-hidden="true">${s.emoji}</div>
        <div class="spot-body">
          <div class="spot-name">${esc(s.name)} <span class="area-tag ${s.area}">${esc(s.areaLabel)}</span></div>
          <div class="spot-stars">自然 <b>${stars(s.nature)}</b>　カフェ <b>${stars(s.cafe)}</b></div>
          ${opts.noText ? "" : `<p class="spot-text">${esc(s.text)}</p>`}
        </div>
      </div>`;
  }

  function viewPamphlet() {
    materialFrame(
      "pamphlet",
      `<h2>${esc(D.pamphlet.title)}</h2>
       <p class="small">${esc(D.pamphlet.note)}</p>
       ${Object.keys(SPOTS).map((id) => spotCard(id)).join("")}`
    );
  }

  /* --- 町の地図 --- */
  function mapSvg(mode) {
    const hz = mode === "hazard";
    const pin = (x, y, label, cls) => `
      <g class="pin ${cls}">
        <circle cx="${x}" cy="${y}" r="7"/>
        <text x="${x}" y="${y - 11}" text-anchor="middle">${label}</text>
      </g>`;
    return `
    <svg class="map-svg" viewBox="0 0 340 290" role="img" aria-label="${hz ? "架空の土砂災害ハザードマップ" : "架空の観光マップ"}">
      <rect x="0" y="0" width="340" height="290" fill="#eef3e6"/>
      <path d="M0 0 H340 V125 Q300 140 250 132 Q190 150 130 135 Q70 150 0 132 Z" fill="${hz ? "#d9dfd2" : "#b9d6a4"}"/>
      <path d="M20 115 L70 40 L110 95 L160 25 L215 100 L260 35 L320 110" fill="none" stroke="${hz ? "#a9b3a0" : "#7fae66"}" stroke-width="3"/>
      ${hz ? "" : `<text x="300" y="20" class="area-label" text-anchor="end">山間部</text><text x="320" y="282" class="area-label" text-anchor="end">市街地</text>`}
      <path d="M215 0 Q195 70 205 130 Q215 200 180 290" fill="none" stroke="#7fb7e6" stroke-width="7"/>
      ${
        hz
          ? `<path class="zone yellow" d="M5 20 Q60 10 120 30 Q180 5 250 20 Q320 10 335 40 L335 120 Q290 132 240 126 Q180 140 125 128 Q70 140 5 124 Z"/>
             <ellipse class="zone red" cx="95" cy="60" rx="38" ry="18"/>
             <ellipse class="zone red" cx="232" cy="52" rx="40" ry="16"/>`
          : ""
      }
      <path d="M170 185 L90 75 M170 185 L238 65 M170 185 L100 222 M170 185 L250 230" stroke="#b08a5a" stroke-width="3" stroke-dasharray="${hz ? "0" : "6 4"}" fill="none" opacity="${hz ? 0.35 : 1}"/>
      <rect x="140" y="236" width="150" height="10" fill="#d8cdbb"/>
      ${pin(90, 75, "森のカフェ", "spot")}
      ${pin(238, 65, "渓谷の遊歩道", "spot")}
      ${pin(100, 222, "まちなか植物園", "spot")}
      ${pin(250, 230, "花時計カフェ", "spot")}
      ${pin(170, 185, "民宿みどり荘", "inn")}
      ${hz ? `<g class="pin shelter"><rect x="34" y="250" width="16" height="16" rx="3"/><text x="42" y="262" text-anchor="middle" class="shelter-mark">避</text><text x="56" y="263" class="shelter-label">公民館</text></g>` : ""}
    </svg>`;
  }

  function viewMap() {
    gameState.viewedHazardMap = gameState.viewedHazardMap || ui.mapMode === "hazard";
    const hz = ui.mapMode === "hazard";
    const legend = hz ? D.map.hazardLegend : D.map.touristLegend;
    const legendBtns = Object.entries(legend)
      .map(
        ([k, l]) => `<button class="legend-btn ${ui.legendKey === k ? "on" : ""}" data-act="legend" data-arg="${k}">
            <span class="swatch sw-${hz ? "hz" : "tr"}-${k}"></span>${esc(l.label)}</button>`
      )
      .join("");
    const exp = ui.legendKey && legend[ui.legendKey];
    materialFrame(
      "map",
      `<div class="tabs" role="tablist">
         <button role="tab" aria-selected="${!hz}" class="tab ${!hz ? "on" : ""}" data-act="mode" data-arg="tourist">${esc(D.map.tabTourist)}</button>
         <button role="tab" aria-selected="${hz}" class="tab ${hz ? "on hz" : ""}" data-act="mode" data-arg="hazard">${esc(D.map.tabHazard)}</button>
       </div>
       <div class="map-box">${mapSvg(ui.mapMode)}</div>
       <p class="small">${esc(hz ? D.map.hazardNote : D.map.note)}</p>
       <div class="legend">${legendBtns}</div>
       <div class="legend-exp" aria-live="polite">${exp ? `<b>${esc(exp.label)}</b><br>${esc(exp.text)}` : "凡例をタップすると説明が表示されます。"}</div>`
    );
    actions.mode = (m) => {
      ui.mapMode = m;
      ui.legendKey = null;
      if (m === "hazard") gameState.viewedHazardMap = true;
      viewMap();
    };
    actions.legend = (k) => {
      ui.legendKey = k;
      viewMap();
    };
  }

  /* --- 天気予報 --- */
  function viewWeather() {
    const W = D.weather;
    const day = (d) => `<div class="day"><span class="d-label">${esc(d.label)}</span><span class="d-icon" aria-hidden="true">${d.icon}</span><span>${esc(d.weather)}</span></div>`;
    materialFrame(
      "weather",
      `<h2>${esc(W.title)}</h2>
       <div class="forecast">
         <div class="day big"><span class="d-label">${esc(W.tomorrow.label)}</span><span class="d-icon" aria-hidden="true">${W.tomorrow.icon}</span><span>${esc(W.tomorrow.weather)}</span></div>
         <p class="small center">${esc(W.tomorrow.detail)}</p>
       </div>
       <button class="btn" data-act="hist">${esc(ui.showHistory ? W.historyHide : W.historyButton)}</button>
       ${
         ui.showHistory
           ? `<div class="history">${W.history.map(day).join("")}</div>
              <div class="note">${esc(W.historyNote)}</div>`
           : ""
       }`
    );
    actions.hist = () => {
      ui.showHistory = !ui.showHistory;
      if (ui.showHistory) gameState.viewedRainHistory = true;
      viewWeather();
    };
  }

  /* --- 地域のお知らせ --- */
  function viewNotice() {
    const N = D.notice;
    const ans = gameState.precursorAnswer;
    const answered = ["A", "B", "C"].includes(ans);
    const sel = ui.noticePick || (answered ? ans : null);
    const choices = Object.entries(N.choices)
      .map(([k, t]) => {
        let cls = "";
        if (sel) cls = k === N.correct ? "correct" : k === sel ? "wrong" : "dim";
        return `<button class="choice ${cls}" data-act="pick" data-arg="${k}" ${sel ? 'aria-disabled="true"' : ""}><b>${k}</b> ${esc(t)}</button>`;
      })
      .join("");
    materialFrame(
      "notice",
      `<div class="notice-board">
         <div class="tag">${esc(N.tag)}</div>
         <h2>${esc(N.title)}</h2>
         <p>${esc(N.body)}</p>
       </div>
       <p class="q">${esc(N.question)}</p>
       <div class="choices">${choices}</div>
       ${
         sel
           ? `<div class="note ${sel === N.correct ? "ok" : "ng"}">${esc(N.feedback[sel])}<br><br>${esc(N.common)}<br><span class="small">${esc(N.source)}</span></div>`
           : ""
       }`
    );
    actions.pick = (k) => {
      if (!["A", "B", "C"].includes(gameState.precursorAnswer)) gameState.precursorAnswer = k; // 初回回答のみ記録
      ui.noticePick = k;
      viewNotice();
      const n = app.querySelector(".note");
      if (n) n.scrollIntoView({ behavior: "smooth", block: "start" });
    };
  }

  /* ---------------- 3 / 6 プランボード ---------------- */
  function board() {
    const final = ui.phase === "after_alert";
    logScene(final ? "s6" : "s3");
    const B = D.board;
    // 警報後は山の施設を外す
    if (final) {
      ["am", "pm"].forEach((s) => {
        if (isMountain(ui.draft[s])) ui.draft[s] = null;
      });
    }
    const slot = (s) => {
      const id = ui.draft[s];
      return `<button class="slot ${ui.activeSlot === s ? "active" : ""}" data-act="slot" data-arg="${s}" aria-pressed="${ui.activeSlot === s}">
          <span class="slot-label">${esc(B[s])}</span>
          <span class="slot-val">${id ? esc(SPOTS[id].name) : esc(B.empty)}</span>
        </button>`;
    };
    const cards = Object.keys(SPOTS)
      .map((id) => {
        const s = SPOTS[id];
        const other = ui.activeSlot === "am" ? ui.draft.pm : ui.draft.am;
        const closed = final && s.area === "mountain";
        const usedOther = other === id;
        const chosen = ui.draft[ui.activeSlot] === id;
        const disabled = closed || usedOther;
        return `<button class="pick-card area-${s.area} ${chosen ? "chosen" : ""}" data-act="pick" data-arg="${id}" ${disabled ? "disabled" : ""}>
            <span class="pc-photo" aria-hidden="true">${s.emoji}</span>
            <span class="pc-name">${esc(s.name)}</span>
            <span class="area-tag ${s.area}">${esc(s.areaLabel)}</span>
            <span class="pc-stars">自然${stars(s.nature)}<br>カフェ${stars(s.cafe)}</span>
            ${closed ? `<span class="closed">${esc(B.closedTag)}</span>` : usedOther ? `<span class="closed used">${ui.activeSlot === "am" ? "午後" : "午前"}で選択中</span>` : ""}
          </button>`;
      })
      .join("");
    const ready = ui.draft.am && ui.draft.pm;
    render({
      scene: final ? D.scenes.s6 : D.scenes.s3,
      bg: "board",
      body: `
        <p class="lead">${esc(final ? B.finalLead : B.lead)}</p>
        <div class="slots">${slot("am")}${slot("pm")}</div>
        <div class="pick-grid">${cards}</div>`,
      footer: `
        <div class="row">
          <button class="btn" data-act="mat">${esc(B.toMaterials)}</button>
          <button class="btn primary" data-act="go" ${ready ? "" : "disabled"}>${esc(final ? B.finalButton : B.toPresent)}</button>
        </div>`,
    });
    actions.slot = (s) => {
      ui.activeSlot = s;
      board();
    };
    actions.pick = (id) => {
      ui.draft[ui.activeSlot] = id;
      if (ui.activeSlot === "am" && !ui.draft.pm) ui.activeSlot = "pm";
      else if (ui.activeSlot === "pm" && !ui.draft.am) ui.activeSlot = "am";
      board();
    };
    actions.mat = hub;
    actions.go = final ? finishPlan : presentation;
  }

  /* ---------------- 4 母へのプレゼン ---------------- */
  function planSummary(p) {
    return `<div class="plan-summary">
        <div><span class="slot-label">午前</span>${spotCard(p.am, { noText: true })}</div>
        <div><span class="slot-label">午後</span>${spotCard(p.pm, { noText: true })}</div>
      </div>`;
  }

  function presentation() {
    logScene("s4");
    const P = D.present;
    render({
      scene: D.scenes.s4,
      bg: "inn",
      body: `
        <div class="speech">${avatar("mom")}<p>${esc("どんなプランにしたの？聞かせて。")}</p></div>
        ${planSummary(ui.draft)}
        <p class="q">${esc(P.lead)}</p>
        <div class="choices">
          ${Object.entries(P.reasons).map(([k, t]) => `<button class="choice" data-act="reason" data-arg="${k}">${esc(t)}</button>`).join("")}
        </div>`,
      footer: `<button class="btn" data-act="back">← プランボードへ戻る</button>`,
    });
    actions.back = board;
    actions.reason = onReason;
  }

  function onReason(reason) {
    const P = D.present;
    const plan = { am: ui.draft.am, pm: ui.draft.pm };
    if (!gameState.firstPlan) {
      gameState.firstPlan = { am: plan.am, pm: plan.pm, amName: SPOTS[plan.am].name, pmName: SPOTS[plan.pm].name };
      gameState.firstReason = reason;
    }
    const hasMountain = isMountain(plan.am) || isMountain(plan.pm);
    let outcome, lines, next;
    if (hasMountain) {
      outcome = "RETRY";
      gameState.hintCount++;
      lines = [P.reasonReact[reason], ...P.retry];
      next = () => hintScreen(P.hintRetry);
    } else if (!gameState.viewedHazardMap) {
      outcome = "REVIEW";
      gameState.hintCount++;
      lines = [P.reasonReact[reason], ...P.review];
      next = () => hintScreen(P.hintReview);
    } else {
      outcome = "GOOD";
      lines = [P.reasonReact[reason], ...P.good];
      next = confirmReason;
    }
    gameState.presentations.push({ plan, reason, outcome, viewedHazardMap: gameState.viewedHazardMap, at: now() });
    dialogue(lines, next, { scene: D.scenes.s4, bg: "inn", cast: ["mom"] });
  }

  function hintScreen(text) {
    const P = D.present;
    render({
      scene: D.scenes.s4,
      bg: "inn",
      body: `
        <div class="hint-card">
          <div class="hint-title">💡 ${esc(P.hintTitle)}</div>
          <div class="speech">${avatar("mom")}<p>${esc(text)}</p></div>
        </div>`,
      footer: `<div class="row">
          <button class="btn" data-act="board">${esc(P.backToBoard)}</button>
          <button class="btn primary" data-act="mat" data-autofocus>${esc(P.backToMaterials)}</button>
        </div>`,
    });
    actions.mat = hub;
    actions.board = board;
  }

  function confirmReason() {
    const P = D.present;
    render({
      scene: D.scenes.s4,
      bg: "inn",
      body: `
        <div class="speech">${avatar("mom")}<p>${esc(P.confirmQuestion)}</p></div>
        <div class="choices">
          ${Object.entries(P.confirmChoices).map(([k, t]) => `<button class="choice" data-act="ans" data-arg="${k}"><b>${k}</b> ${esc(t)}</button>`).join("")}
        </div>`,
    });
    actions.ans = (k) => {
      if (!gameState.confirmAnswer) gameState.confirmAnswer = k;
      dialogue([...P.confirmFeedback[k], ...P.accepted], eveningScene, { scene: D.scenes.s4, bg: "inn", cast: ["mom"] });
    };
  }

  /* ---------------- 5 追加情報（レベル4） ---------------- */
  function alertCard() {
    const E = D.evening;
    return `<div class="alert-card" role="alert">
        <div class="alert-tag">${esc(E.alertTag)}</div>
        <div class="alert-title"><span class="lv">レベル4</span>${esc(E.alertTitle.replace("レベル4", ""))}</div>
        <div class="alert-area">${esc(E.alertArea)}</div>
        <p>${esc(E.alertBody)}</p>
      </div>`;
  }

  function eveningScene() {
    logScene("s5");
    const E = D.evening;
    transition(E.transition, () =>
      dialogue(E.before, () => dialogue(E.after, level4Question, { scene: D.scenes.s5, bg: "evening", cast: ["mom", "misaki", "yui"], extra: alertCard() }), {
        scene: D.scenes.s5,
        bg: "evening",
        cast: ["mom"],
      })
    );
  }

  function level4Question() {
    const E = D.evening;
    render({
      scene: D.scenes.s5,
      bg: "evening",
      body: `
        ${alertCard()}
        <p class="q">${esc(E.question)}</p>
        <div class="choices">
          ${Object.entries(E.choices).map(([k, t]) => `<button class="choice" data-act="ans" data-arg="${k}"><b>${k}</b> ${esc(t)}</button>`).join("")}
        </div>`,
    });
    actions.ans = (k) => {
      if (!gameState.level4Answer) gameState.level4Answer = k; // 初回回答のみ
      ui.phase = "after_alert";
      const lines = k === E.correct ? E.feedback[k] : [...E.feedback[k], ...E.merge];
      dialogue(lines, safetyCheck, { scene: D.scenes.s5, bg: "evening", cast: ["mom"], extra: alertCard() });
    };
  }

  function safetyCheck() {
    const E = D.evening;
    render({
      scene: D.scenes.s5,
      bg: "evening",
      body: `
        <h2>${esc(E.checkTitle)}</h2>
        <ul class="checklist">
          ${E.checks.map((c) => `<li><span class="ck" aria-hidden="true">✔</span><div><b>${esc(c.label)}</b><br>${esc(c.text)}</div></li>`).join("")}
        </ul>
        <div class="note">${esc(E.checkNote)}</div>`,
      footer: `<button class="btn primary" data-act="go" data-autofocus>${esc(D.ui.next)}</button>`,
    });
    actions.go = () => dialogue(E.afterCheck, board, { scene: D.scenes.s5, bg: "evening", cast: ["mom"] });
  }

  /* ---------------- 6 最終プラン・エンディング ---------------- */
  function finishPlan() {
    // 念のため：山の施設を含むプランでは出発させない
    if (isMountain(ui.draft.am) || isMountain(ui.draft.pm)) return board();
    gameState.finalPlan = { am: ui.draft.am, pm: ui.draft.pm, amName: SPOTS[ui.draft.am].name, pmName: SPOTS[ui.draft.pm].name };
    logScene("ending");
    transition(D.ending.transition, () =>
      dialogue(D.ending.lines, endScreen, { scene: D.scenes.s6, bg: "morning", cast: ["misaki", "yui", "mom"] })
    );
  }

  function endScreen() {
    gameState.finishedAt = new Date().toISOString();
    saveLog();
    const En = D.ending;
    render({
      scene: "エンディング",
      bg: "morning",
      body: `
        <div class="end-wrap">
          <div class="title-art" aria-hidden="true">🌿☕✨</div>
          <h1>${esc(En.endTitle)}</h1>
          <p>${esc(En.endText)}</p>
          ${planSummary(gameState.finalPlan)}
          <ul class="points">${En.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>
          <p class="small">${esc(En.realNote)}</p>
        </div>`,
      footer: `<button class="btn primary big" data-act="restart" data-autofocus>${esc(En.restart)}</button>`,
    });
    actions.restart = startGame;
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
  function download(obj, name) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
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

  // 開発者パネル（URLに ?dev=1 を付けたときだけ表示）
  function openDev() {
    {
      const ov = document.createElement("div");
      ov.className = "modal dev";
      const cur = gameState ? JSON.stringify(gameState, null, 2) : "(未プレイ)";
      ov.innerHTML = `
        <div class="modal-box dev-box">
          <p class="modal-title">開発者用ログ</p>
          <pre>${esc(cur)}</pre>
          <p class="small">保存済みプレイ数：${loadLogs().length}</p>
          <div class="row wrap">
            <button class="btn" data-d="cur">現在のログJSON</button>
            <button class="btn" data-d="all">全ログJSON</button>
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
        if (k === "clear") {
          try {
            localStorage.removeItem(LOG_KEY);
          } catch (err) {}
          ov.remove();
        }
        if (k === "close") ov.remove();
      });
    }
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
  };

  title();
})();

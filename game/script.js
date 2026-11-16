/* =========================================================
 * 雨の日の観光プランナー — ゲーム進行
 * テキスト・観光地・判定条件は data.js（GAME_DATA）にあります。
 * このファイルは災害の種類に依存しない共通の進行役です。
 * ========================================================= */
(function () {
  "use strict";

  const D = window.GAME_DATA;
  const SPOTS = D.spots;
  const J = D.judge;
  const app = document.getElementById("app");
  const LOG_KEY = "amePlanner.logs";
  const DEV = /[?&]dev(=1)?\b/.test(location.search);

  /* ---------------- 状態 ---------------- */
  let gameState = null; // 計測用（開発者向けログ）
  let ui = null; // 画面の一時状態
  let actions = {}; // data-act → 関数

  function newGameState() {
    const clues = {};
    Object.keys(J.clues).forEach((k) => (clues[k] = { attempts: [], understood: false }));
    return {
      version: D.meta.version,
      scenarioId: D.meta.scenarioId,
      playId: Date.now().toString(36),
      startedAt: new Date().toISOString(),
      finishedAt: null,
      round: 1, // 1 = 初回、2 = 再調査・プラン修正
      openedMaterials: [], // {key, name, order, round, at}
      viewedRequestMemo: false,
      viewedHazardMap: false,
      viewedRainHistory: false,
      viewedBosaiInfo: false,
      viewedNoticePhoto: false,
      clues, // 気づきチェック {attempts:[{answer, correct, round, at}], understood}
      precursorAnswer: "not_opened", // not_opened / opened_unanswered / A / B / C（初回回答）
      firstPlan: null,
      firstReason: null,
      firstInvestigation: null, // 初回プレゼン時点の調査履歴
      firstJudge: null,
      presentations: [], // {round, plan, reason, judge, at}
      hintCount: 0,
      finalPlan: null,
      finalInvestigation: null,
      finalJudge: null,
      result: null, // GOOD_FIRST / GOOD_RETRY / BAD
      sceneLog: [],
    };
  }

  function newUi() {
    return {
      draft: { am: null, pm: null },
      activeSlot: "am",
      mapMode: "tourist",
      legendKey: null,
      showHistory: false,
      showBosai: false,
      photoZoom: false,
      materialBack: null,
      currentMaterial: null,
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
  function stars(n) {
    return n > 0 ? "★".repeat(n) + "☆".repeat(5 - n) : "―";
  }
  function avatar(who, extra) {
    const c = D.characters[who];
    if (!c || !c.icon) return "";
    return `<span class="avatar ${extra || ""}" style="--c:${c.color}" aria-hidden="true">${esc(c.icon)}</span>`;
  }
  function planRecord(p) {
    return { am: p.am, pm: p.pm, amName: SPOTS[p.am].name, pmName: SPOTS[p.pm].name };
  }

  /* ---------------- 判定 ---------------- */
  // 調査の記録（資料を開いた記録と、気づきチェックの理解を分けて残す）
  function investigationSnapshot() {
    return {
      openedKeys: [...new Set(gameState.openedMaterials.map((m) => m.key))],
      viewedRequestMemo: gameState.viewedRequestMemo,
      viewedHazardMap: gameState.viewedHazardMap,
      viewedRainHistory: gameState.viewedRainHistory,
      viewedBosaiInfo: gameState.viewedBosaiInfo,
      viewedNoticePhoto: gameState.viewedNoticePhoto,
      understoodClues: Object.keys(J.clues).filter((k) => gameState.clues[k].understood),
    };
  }

  // 成功条件は data.js の judge を参照
  function evaluate(plan, reason, round) {
    const ids = [plan.am, plan.pm];
    const safe = ids.every((id) => !J.riskyAreas.includes(SPOTS[id].area));
    const fits = Object.entries(J.wishes).every(([attr, min]) => ids.some((id) => (SPOTS[id][attr] || 0) >= min));
    const understood = Object.keys(J.clues).filter((k) => gameState.clues[k].understood);
    const enoughClues = understood.length >= J.minClues;
    const reasonOk = round === 1 ? J.firstRoundReasons.includes(reason) : true;
    return { round, safe, fits, understood, enoughClues, reason: reason || null, reasonOk, success: safe && fits && enoughClues && reasonOk };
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

  // 確認ダイアログ（共通）
  function confirmModal({ title, body, yes, no, yesClass, onYes }) {
    const ov = document.createElement("div");
    ov.className = "modal";
    ov.innerHTML = `
      <div class="modal-box" role="dialog" aria-modal="true">
        <p class="modal-title">${esc(title)}</p>
        ${body || ""}
        <div class="row">
          <button class="btn" data-m="no">${esc(no)}</button>
          <button class="btn ${yesClass || "primary"}" data-m="yes">${esc(yes)}</button>
        </div>
      </div>`;
    document.body.appendChild(ov);
    ov.querySelector('[data-m="no"]').focus();
    ov.addEventListener("click", (e) => {
      const m = e.target.closest("[data-m]");
      if (!m) return;
      ov.remove();
      if (m.dataset.m === "yes") onYes();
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

  function hub() {
    logScene(gameState.round === 1 ? "s2" : "s5");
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

  function recordOpen(key) {
    gameState.openedMaterials.push({
      key,
      name: D.materials[key].name,
      order: gameState.openedMaterials.length + 1,
      round: gameState.round,
      at: now(),
    });
  }

  function openMaterial(key, back) {
    recordOpen(key);
    ui.materialBack = back;
    ui.currentMaterial = null;
    if (key === "memo") gameState.viewedRequestMemo = true;
    if (key === "map") {
      ui.legendKey = null;
      if (ui.mapMode === "hazard") gameState.viewedHazardMap = true;
    }
    if (key === "notice" && gameState.precursorAnswer === "not_opened") {
      gameState.precursorAnswer = "opened_unanswered";
    }
    showMaterial(key);
  }

  function materialFrame(key, inner) {
    const same = ui.currentMaterial === key; // 同じ資料の中での操作ならスクロール位置を保つ
    ui.currentMaterial = key;
    render({
      scene: hubScene() + "｜" + D.materials[key].name,
      bg: "paper",
      body: inner,
      footer: `<button class="btn" data-act="back">← ${esc(D.ui.back)}</button>`,
      keepScroll: same,
    });
    actions.back = () => {
      ui.currentMaterial = null;
      (ui.materialBack || hub)();
    };
  }

  function showMaterial(key) {
    ({ memo: viewMemo, pamphlet: viewPamphlet, map: viewMap, weather: viewWeather, notice: viewNotice })[key]();
  }

  /* --- 気づきチェック（資料を開いただけでは「理解」としない） --- */
  function evidenceOk(key) {
    const ev = J.clues[key].evidence;
    return !ev.length || ev.some((f) => gameState[f]);
  }

  function checkBlock(key) {
    const C = D[key].check;
    if (!evidenceOk(key)) return `<div class="check locked">🔍 ${esc(C.locked)}</div>`;
    const st = gameState.clues[key];
    const last = st.attempts[st.attempts.length - 1];
    const solved = st.understood;
    const choices = Object.entries(C.choices)
      .map(([k, t]) => {
        let cls = "";
        if (solved) cls = k === C.correct ? "correct" : "dim";
        else if (last && k === last.answer) cls = "wrong";
        return `<button class="choice ${cls}" data-act="check" data-arg="${k}" ${solved ? 'aria-disabled="true"' : ""}><b>${k}</b> ${esc(t)}</button>`;
      })
      .join("");
    const fb = solved
      ? `<div class="note ok">${esc(C.correctText)}${C.source ? `<br><span class="small">${esc(C.source)}</span>` : ""}</div>`
      : last
      ? `<div class="note ng">${esc(C.wrong[last.answer])}</div>`
      : "";
    return `<div class="check"><p class="q">🔍 ${esc(C.question)}</p><div class="choices">${choices}</div>${fb}</div>`;
  }

  function bindCheck(key, rerender) {
    actions.check = (ans) => {
      const st = gameState.clues[key];
      if (st.understood) return;
      const ok = ans === D[key].check.correct;
      st.attempts.push({ answer: ans, correct: ok, round: gameState.round, at: now() });
      if (ok) st.understood = true;
      if (key === "notice" && !["A", "B", "C"].includes(gameState.precursorAnswer)) gameState.precursorAnswer = ans;
      rerender();
      const n = app.querySelector(".check .note");
      if (n) n.scrollIntoView({ behavior: "smooth", block: "nearest" });
    };
  }

  /* --- お願いメモ（宿泊客の希望） --- */
  function viewMemo() {
    const M = D.memo;
    const items = M.items
      .map(
        (it) => `
        <li class="memo-item">
          <span class="memo-who">${it.who.length ? it.who.map((w) => avatar(w)).join("") : `<span class="memo-icon" aria-hidden="true">${it.icon || ""}</span>`}</span>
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
       <div class="note">${esc(M.note)}<br>${esc(M.advice)}</div>`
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
          <div class="spot-stars">自然 <b>${stars(s.nature)}</b>　カフェ <b>${stars(s.cafe)}</b><br>写真映え <b>${stars(s.photo)}</b></div>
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
       <div class="legend-exp" aria-live="polite">${exp ? `<b>${esc(exp.label)}</b><br>${esc(exp.text)}` : "凡例をタップすると説明が表示されます。"}</div>
       ${hz ? `<div class="note">${esc(D.map.caution)}</div>` : ""}
       ${checkBlock("map")}`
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
    bindCheck("map", viewMap);
  }

  /* --- 天気予報 --- */
  function viewWeather() {
    const W = D.weather;
    const B = W.bosai;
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
       }
       <button class="btn bosai-btn" data-act="bosai">${esc(ui.showBosai ? W.bosaiHide : W.bosaiButton)}</button>
       ${
         ui.showBosai
           ? `<div class="bosai-card">
                <div class="tag">${esc(B.tag)}</div>
                <p class="bosai-title">${esc(B.title)}</p>
                <ul class="bosai-rows">
                  ${B.rows.map((r) => `<li class="${r.level}"><b>${esc(r.area)}</b><span>${esc(r.status)}</span></li>`).join("")}
                </ul>
                <p class="bosai-lv4"><span class="lv">レベル4</span>${esc(B.lv4)}</p>
                <p class="small">${esc(B.note)}</p>
              </div>`
           : ""
       }
       ${checkBlock("weather")}`
    );
    actions.hist = () => {
      ui.showHistory = !ui.showHistory;
      if (ui.showHistory) gameState.viewedRainHistory = true;
      viewWeather();
    };
    actions.bosai = () => {
      ui.showBosai = !ui.showBosai;
      if (ui.showBosai) gameState.viewedBosaiInfo = true;
      viewWeather();
    };
    bindCheck("weather", viewWeather);
  }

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
    return `<svg class="photo-svg" viewBox="0 0 300 170" role="img" aria-label="報告があった斜面の写真">
      <rect width="300" height="170" fill="#cfd8dc"/>
      <path d="M0 170 L0 50 Q60 30 120 60 Q180 90 300 80 V170 Z" fill="#6d8f4e"/>
      <path d="M60 170 L90 95 Q120 80 160 110 L190 170 Z" fill="#8a7352"/>
      <path d="M124 108 Q122 135 118 170" stroke="#7fc4ef" stroke-width="3" fill="none"/>
      <circle cx="124" cy="112" r="16" fill="none" stroke="#e0503a" stroke-width="2" stroke-dasharray="4 3"/>
      <path d="M200 60 l8 -14 l8 14 Z M230 70 l8 -14 l8 14 Z" fill="#3f6a2e"/>
    </svg>`;
  }

  function viewNotice() {
    const N = D.notice;
    materialFrame(
      "notice",
      `<div class="notice-board">
         <div class="tag">${esc(N.tag)}</div>
         <h2>${esc(N.title)}</h2>
         <ul class="notice-others">${N.others.map((o) => `<li>${esc(o)}</li>`).join("")}</ul>
         <div class="article">
           <p class="article-title">⚠ ${esc(N.articleTitle)}</p>
           <p>${esc(N.body)}</p>
           <button class="photo-btn" data-act="photo" aria-pressed="${ui.photoZoom}">${slopeSvg(ui.photoZoom)}</button>
           <p class="small">${esc(ui.photoZoom ? N.photoZoomCaption : N.photoCaption)}</p>
           ${ui.photoZoom || gameState.viewedNoticePhoto ? `<div class="note">${esc(N.explain)}</div>` : ""}
         </div>
       </div>
       ${checkBlock("notice")}`
    );
    actions.photo = () => {
      ui.photoZoom = !ui.photoZoom;
      if (ui.photoZoom) gameState.viewedNoticePhoto = true;
      viewNotice();
    };
    bindCheck("notice", viewNotice);
  }

  /* ---------------- ③ 旅行プラン作成／⑤ プラン修正 ---------------- */
  function board() {
    const retry = gameState.round === 2;
    logScene(retry ? "s5_board" : "s3");
    const B = D.board;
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
        const usedOther = other === id;
        const chosen = ui.draft[ui.activeSlot] === id;
        return `<button class="pick-card area-${s.area} ${chosen ? "chosen" : ""}" data-act="pick" data-arg="${id}" ${usedOther ? "disabled" : ""}>
            <span class="pc-photo" aria-hidden="true">${s.emoji}</span>
            <span class="pc-name">${esc(s.name)}</span>
            <span class="area-tag ${s.area}">${esc(s.areaLabel)}</span>
            <span class="pc-stars">自然${stars(s.nature)}<br>カフェ${stars(s.cafe)}<br>写真${stars(s.photo)}</span>
            ${usedOther ? `<span class="closed used">${ui.activeSlot === "am" ? "午後" : "午前"}で選択中</span>` : ""}
          </button>`;
      })
      .join("");
    const ready = ui.draft.am && ui.draft.pm;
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
        <div class="slots">${slot("am")}${slot("pm")}</div>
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
      ui.activeSlot = s;
      board();
    };
    actions.pick = (id) => {
      ui.draft[ui.activeSlot] = id;
      if (ui.activeSlot === "am" && !ui.draft.pm) ui.activeSlot = "pm";
      else if (ui.activeSlot === "pm" && !ui.draft.am) ui.activeSlot = "am";
      board();
    };
    actions.memo = leave(() => openMaterial("memo", board));
    actions.mat = leave(hub);
    actions.go = leave(retry ? confirmFinal : presentation);
  }

  /* ---------------- ④ 母へのプレゼン（初回の判定） ---------------- */
  function planSummary(p) {
    return `<div class="plan-summary">
        <div><span class="slot-label">午前</span>${spotCard(p.am, { noText: true })}</div>
        <div><span class="slot-label">午後</span>${spotCard(p.pm, { noText: true })}</div>
      </div>`;
  }

  function presentation() {
    logScene("s4");
    const plan = { am: ui.draft.am, pm: ui.draft.pm };
    // この時点で初回のプランと調査履歴を記録する
    gameState.firstPlan = planRecord(plan);
    gameState.firstInvestigation = investigationSnapshot();
    dialogue(D.present.intro, askReason, { scene: D.scenes.s4, bg: "evening", cast: ["mom"], extra: planSummary(plan) });
  }

  function askReason() {
    const P = D.present;
    render({
      scene: D.scenes.s4,
      bg: "evening",
      body: `
        ${planSummary(ui.draft)}
        <div class="speech">${avatar("mom")}<p>${esc(P.question)}</p></div>
        <div class="choices">
          ${Object.entries(P.reasons).map(([k, t]) => `<button class="choice" data-act="reason" data-arg="${k}"><b>${k}</b> ${esc(t)}</button>`).join("")}
        </div>`,
    });
    actions.reason = onReason;
  }

  function onReason(reason) {
    const plan = { am: ui.draft.am, pm: ui.draft.pm };
    const j = evaluate(plan, reason, 1);
    gameState.firstReason = reason;
    gameState.firstJudge = j;
    gameState.presentations.push({ round: 1, plan, reason, judge: j, at: now() });
    const opts = { scene: D.scenes.s4, bg: "evening", cast: ["mom"] };
    if (j.success) {
      // 分岐A：再調査なしで GOOD END
      gameState.result = "GOOD_FIRST";
      gameState.finalPlan = planRecord(plan);
      gameState.finalInvestigation = gameState.firstInvestigation;
      gameState.finalJudge = j;
      dialogue(D.present.success, goodEnd, opts);
    } else {
      // 分岐B：母のヒント → 1回だけ再調査・プラン修正
      gameState.hintCount++;
      gameState.round = 2;
      dialogue(D.present.insufficient, hub, opts);
    }
  }

  /* ---------------- ⑤ 最終提出（最終判定） ---------------- */
  function confirmFinal() {
    const B = D.board;
    confirmModal({
      title: B.confirmTitle,
      body: planSummary(ui.draft),
      yes: B.confirmYes,
      no: B.confirmNo,
      onYes: submitFinal,
    });
  }

  function submitFinal() {
    const plan = { am: ui.draft.am, pm: ui.draft.pm };
    const j = evaluate(plan, null, 2);
    gameState.finalPlan = planRecord(plan);
    gameState.finalInvestigation = investigationSnapshot();
    gameState.finalJudge = j;
    gameState.presentations.push({ round: 2, plan, reason: null, judge: j, at: now() });
    logScene("final");
    if (j.success) {
      gameState.result = "GOOD_RETRY";
      dialogue(D.finalSuccess, goodEnd, { scene: D.scenes.s5, bg: "evening", cast: ["mom"], extra: planSummary(plan) });
    } else {
      gameState.result = "BAD";
      badEnd();
    }
  }

  /* ---------------- ⑥ GOOD END ---------------- */
  function goodEnd() {
    logScene("s6");
    const G = D.good;
    const opts = { scene: D.scenes.s6, bg: "morning", cast: ["misaki", "yui", "mom"] };
    const planCard = `<div class="recommend"><p class="rec-title">${esc(G.planTitle)}</p>${planSummary(gameState.finalPlan)}</div>`;
    transition(G.transition, () =>
      dialogue(G.before, () => dialogue(G.after, goodCard, Object.assign({}, opts, { extra: planCard })), opts)
    );
  }

  function endCard(kind, E, extra) {
    render({
      scene: kind === "good" ? D.scenes.s6 : D.scenes.s7,
      bg: kind === "good" ? "morning" : "evening",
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

  function goodCard() {
    endCard("good", D.good, planSummary(gameState.finalPlan));
  }

  /* ---------------- ⑦ BAD END ---------------- */
  function badEnd() {
    logScene("s7");
    dialogue(D.bad.lines, () => endCard("bad", D.bad, `<p class="small">${esc(D.bad.note)}</p>`), {
      scene: D.scenes.s7,
      bg: "evening",
      cast: ["mom"],
    });
  }

  /* ---------------- ⑧ 振り返り（共通。正解の組み合わせは表示しない） ---------------- */
  function reflection() {
    logScene("s8");
    if (!gameState.finishedAt) {
      gameState.finishedAt = new Date().toISOString();
      saveLog();
    }
    const R = D.reflection;
    render({
      scene: D.scenes.s8,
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

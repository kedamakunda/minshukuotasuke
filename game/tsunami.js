/* =========================================================
 * 津波エピソード 第1話「港町の待ち合わせ」— 進行（Ver.0.7）
 * テキスト・施設・標識・推理の答えは data-tsunami.js（TSUNAMI_DATA）にあります。
 *
 * 共通部品（script.js の window.InnKit）を使用：
 *  民宿ロビーの背景・会話ウィンドウ・立ち絵・やること・下部ボタン・発見メッセージ・
 *  調査メモの外観・通知・確認ダイアログ・エンディング／振り返りの外観・戻る操作
 * 洪水編（flood.js）と同じ作り：町の背景レイヤー（setTownScene）の上の調べる場所をタップ
 * 津波編だけ：電話の回想・SNSの投稿と写真の拡大・写真と景色の見比べ・標識の図（簡略化したイメージ）
 * ========================================================= */
(function () {
  "use strict";

  const K = window.InnKit;
  const T = window.TSUNAMI_DATA;
  if (!K || !T) return;
  const esc = K.esc;
  const FAC = Object.keys(T.facilities); // school / park / center

  let S = null; // 進行状態（記録用）
  let U = null; // 画面の一時状態

  /* ---------------- 状態 ---------------- */
  function newState() {
    return {
      version: T.meta.version,
      baseVersion: K.D.meta.version,
      scenarioId: T.meta.scenarioId,
      playId: Date.now().toString(36),
      startedAt: now(),
      finishedAt: null,
      place: "lobby", // lobby / harbor / school / park / center / area
      flags: {},
      seen: {},
      knownFacts: [],
      factLog: [],
      opened: [], // {key, at}
      visits: [], // 施設に行った順
      answers: [], // {choice, correct, at}
      sceneLog: [],
    };
  }
  function newUi() {
    return {
      current: null,
      viewKey: null,
      memoTab: "photo",
      zoom: false, // 写真の拡大（見比べ画面と共通）
      photoReturn: null,
      mapSel: null,
      pick: null, // 推理で選んでいる候補（調べに戻っても消えない）
      deduceMemo: false,
    };
  }
  function now() {
    return new Date().toISOString();
  }
  const has = (f) => !!(S && S.flags[f]);
  const setFlag = (f) => f && !S.flags[f] && (S.flags[f] = now());
  const knows = (id) => S.knownFacts.includes(id);
  function addFacts(ids, source) {
    const added = (ids || []).filter((id) => !knows(id));
    added.forEach((id) => {
      S.knownFacts.push(id);
      S.factLog.push({ id, source, at: now() });
    });
    if (added.length) K.toast(K.D.memo.added);
    return added;
  }
  const recordOpen = (key) => S.opened.push({ key, at: now() });
  const logScene = (id) => S.sceneLog.push({ scene: id, at: now() });
  function taskText() {
    const t = T.tasks.find((x) => !has(x.until));
    return t ? t.text : "";
  }
  const talkOpts = (extra) => ({ scene: has("solved") ? T.scenes.area : T.scenes.explore, bg: "town", cast: ["saki"], extra: extra || "" });

  /* ---------------- シーン1〜3：民宿で相談 → 電話の回想 → SNSの写真 → 依頼開始 ---------------- */
  function start() {
    S = newState();
    U = newUi();
    K.begin({ id: T.meta.scenarioId, finished: () => !!(S && S.finishedAt), dev: openDev }, T.characters);
    logScene("intro");
    K.dialogue(T.intro, callRing, { scene: T.scenes.intro, bg: "lobby", cast: ["saki"] });
  }
  // 回想：着信画面
  function callRing() {
    logScene("flashback");
    const C = T.call;
    K.render({
      scene: T.scenes.flashback,
      bg: "lobby-dim",
      cls: "flashback",
      body: `<div class="fb-label">${esc(C.label)}</div>
        <div class="call-card ringing" role="img" aria-label="${esc(C.caller)}から${esc(C.ringing)}">
          <span class="call-icon" aria-hidden="true">📞</span>
          <p class="call-who">${esc(C.caller)}</p>
          <p class="call-state">${esc(C.ringing)}</p>
        </div>`,
      footer: `<button class="btn primary big" data-act="go" data-autofocus>${esc(C.answer)}</button>`,
    });
    K.actions.go = () =>
      K.dialogue(C.lines, callCut, { scene: T.scenes.flashback, bg: "lobby-dim", cls: "flashback", cast: ["saki"], extra: callBadge(C.talking) });
  }
  function callBadge(text, ended) {
    return `<div class="fb-label">${esc(T.call.label)}</div><div class="call-badge ${ended ? "ended" : ""}">📞 ${esc(T.call.caller)}　<b>${esc(text)}</b></div>`;
  }
  function callCut() {
    const C = T.call;
    K.dialogue([["sys", C.cut], ...C.after], afterCall, { scene: T.scenes.flashback, bg: "lobby-dim", cls: "flashback", cast: ["saki"], extra: callBadge(C.ended, true) });
  }
  function afterCall() {
    logScene("lobby");
    K.dialogue(T.afterCall, () => K.dialogue(T.showPost, mission, { scene: T.scenes.intro, bg: "lobby", cast: ["saki"], extra: snsPost(false) }), {
      scene: T.scenes.intro,
      bg: "lobby",
      cast: ["saki"],
    });
  }
  function mission() {
    addFacts(T.introFacts, "intro"); // 先に記録するので、ここで戻っても消えない
    setFlag("posted");
    const M = T.mission;
    U.viewKey = "mission";
    K.render({
      scene: T.scenes.intro,
      bg: "lobby-dim",
      body: `<div class="mission big ts-mission">
          <span class="mission-tag">${esc(M.tag)}</span>
          <p class="mission-title">${esc(M.title)}</p>
        </div>
        ${snsPost(true)}
        <p class="small ts-note-light">${esc(M.note)}</p>`,
      footer: `<button class="btn primary" data-act="go" data-autofocus>${esc(M.button)}</button>`,
    });
    K.actions.photo = () => openPhoto(mission);
    K.actions.go = () =>
      K.transition(T.introTransition, () => {
        S.place = "harbor";
        logScene("harbor");
        K.setTownScene("ts-harbor", harborArt(), T.harbor.hotspots);
        K.dialogue(T.harbor.arrive, placeView, talkOpts());
      });
  }

  /* ---------------- SNSの投稿と写真 ---------------- */
  function snsPost(tap) {
    const P = T.sns;
    const photo = `<div class="sns-photo">${streetSnap("center", false)}</div>`;
    return `<div class="sns-post">
        <div class="sns-head"><span class="sns-icon" aria-hidden="true">友</span><span><b>${esc(P.user)}</b><small>${esc(P.handle)}・${esc(P.time)}</small></span><span class="sns-app">${esc(P.app)}</span></div>
        <p class="sns-text">${esc(P.text)}</p>
        ${tap ? `<button class="sns-photo-btn" data-act="photo" aria-label="${esc(P.tapHint)}">${photo}<span class="sns-zoom" aria-hidden="true">🔍</span></button><p class="small sns-hint">👆 ${esc(P.tapHint)}</p>` : photo}
        <p class="sns-likes">♡ ${P.likes}</p>
      </div>`;
  }
  // 写真の拡大（どの画面から開いても、閉じると元の画面に戻る）
  function openPhoto(ret) {
    recordOpen("photo");
    U.photoReturn = ret;
    photoView();
  }
  function photoView() {
    const P = T.sns;
    U.viewKey = "photo";
    K.render({
      scene: P.viewTitle,
      bg: "dark",
      cls: "photo-view",
      body: `${K.closeBtn(P.close)}
        <div class="photo-big">${streetSnap("center", U.zoom)}</div>
        <p class="photo-note">${esc(U.zoom ? P.noteZoom : P.noteFull)}</p>
        <p class="photo-note small">${esc(P.caution)}</p>`,
      footer: `<button class="btn" data-act="zoom" aria-pressed="${U.zoom}">${esc(U.zoom ? P.zoomOut : P.zoomIn)}</button>`,
    });
    K.actions.zoom = () => {
      U.zoom = !U.zoom;
      if (U.zoom) recordOpen("photo:zoom");
      photoView();
    };
    K.actions.back = () => {
      U.viewKey = null;
      (U.photoReturn || placeView)();
    };
  }
  // 写真と、いまいる場所の景色を並べる
  function comparePanel(k, zoom) {
    return `<div class="compare-grid">
        <figure><figcaption>📷 ${esc(T.ui.photoLabel)}</figcaption>${streetSnap("center", zoom)}</figure>
        <figure><figcaption>📍 ${esc(T.ui.hereLabel)}</figcaption>${streetSnap(k, zoom)}</figure>
      </div>`;
  }

  /* ---------------- 探索画面の共通（やること＋下部ボタン） ---------------- */
  // 推理ボタンは隠さない（探索を始めたら、いつでも推理できる）。推理が済んだら周辺の探索だけ
  function navFooter(active) {
    const N = T.ui.nav;
    return `<div class="nav-row">
        <button class="pill dark ${active === "map" ? "on" : ""}" data-act="navMap" aria-pressed="${active === "map"}">${esc(N.map)}</button>
        <button class="pill dark ${active === "memo" ? "on" : ""}" data-act="navMemo" aria-pressed="${active === "memo"}">${esc(N.memo)}</button>
      </div>
      ${has("solved") ? "" : `<button class="pill orange" data-act="navMain">${esc(N.deduce)}</button>`}`;
  }
  function bindNav() {
    const a = K.actions;
    a.navMap = () => (U.viewKey === "map" ? backToCurrent() : openMap());
    a.navMemo = () => (U.viewKey === "memo" ? backToCurrent() : openMemo());
    a.navMain = deduceBoard;
  }
  function backToCurrent() {
    U.viewKey = null;
    (U.current || placeView)();
  }
  function fRender(key, body, opts) {
    opts = opts || {};
    const same = U.viewKey === key;
    U.viewKey = key;
    if (!opts.overlay) U.current = opts.self;
    K.render({
      task: taskText(),
      bg: opts.bg || "town-dim",
      cls: "explore " + (opts.cls || ""),
      body: opts.raw ? body : `<div class="ex-scroll" data-scroll="ex">${body}</div>${opts.bubble || ""}`,
      footer: navFooter(opts.active),
      keepScroll: same,
    });
    bindNav();
  }
  // 背景の上に出す、場所の名前・戻るボタン・ひとこと
  function placeTop(name, back, lead) {
    return `<div class="ts-top">${back ? `<button class="ts-back" data-act="back">${esc(back)}</button>` : ""}<span class="place-chip">📍 ${esc(name)}</span></div>
      ${lead ? `<div class="lobby-lead ts-lead">${K.thinkBubble(lead)}</div>` : ""}`;
  }
  function bottomButtons(left) {
    return `<button class="hot phone-hot" data-act="${left.act}"><span class="hot-ring" aria-hidden="true"></span><span class="hot-label">${esc(left.label)}</span></button>
      <button class="hot phone-hot companion-hot done" data-act="companion"><span class="hot-ring" aria-hidden="true"></span><span class="hot-label">👤 ${esc(T.ui.companion)}</span></button>`;
  }
  function placeView() {
    if (S.place === "area") return areaView();
    if (T.facilities[S.place]) return facView(S.place);
    return harborView();
  }

  /* ---------------- シーン5：港の入口（背景の施設をタップ） ---------------- */
  function harborView() {
    const H = T.harbor;
    S.place = "harbor";
    K.setTownScene("ts-harbor", harborArt(), H.hotspots);
    document.querySelectorAll("#bg .hot").forEach((b) => b.classList.toggle("done", has(b.dataset.arg)));
    const lead = S.seen.harborLead ? "" : H.lead;
    fRender("harbor", `${placeTop(H.name, "", lead)}${bottomButtons({ act: "photo", label: "📷 " + T.ui.photo })}`, {
      bg: "town-explore",
      cls: "lobby-view",
      self: harborView,
      raw: true,
    });
    const a = K.actions;
    a.hot = goFacility;
    a.photo = () => openPhoto(harborView);
    a.companion = talkView;
    a.back = null;
  }
  function goFacility(k) {
    S.seen.harborLead = true;
    S.place = k;
    recordOpen("go:" + k);
    if (!has(k)) {
      setFlag(k);
      S.visits.push(k);
      logScene(k);
    }
    U.viewKey = null;
    facView(k);
  }

  /* ---------------- シーン6：施設（標識・施設案内・写真との見比べ） ---------------- */
  function facView(k) {
    const f = T.facilities[k];
    K.setTownScene("ts-" + k, facArt(k), f.hotspots);
    document.querySelectorAll("#bg .hot").forEach((b) => b.classList.toggle("done", has(b.dataset.arg + "_" + k)));
    const first = !has("sign_" + k) && !has("info_" + k);
    fRender("fac-" + k, `${placeTop(f.name, T.ui.backHarbor, first ? f.lead : "")}${bottomButtons({ act: "compare", label: "📷 " + T.ui.compare })}`, {
      bg: "town-explore",
      cls: "lobby-view",
      self: () => facView(k),
      raw: true,
    });
    const a = K.actions;
    a.hot = (id) => (id === "sign" ? signView(k) : boardView(k));
    a.compare = () => compareView(k);
    a.companion = talkView;
    a.back = () => {
      U.viewKey = null;
      harborView();
    };
  }
  // 標識（拡大）
  function signPlates(kinds, size) {
    return `<div class="ts-signs ${size || ""}">${kinds.map((s) => signFigure(s)).join("")}</div>`;
  }
  function signView(k) {
    const f = T.facilities[k];
    const first = !has("sign_" + k);
    recordOpen("sign:" + k);
    fRender(
      "sign-" + k,
      `${K.closeBtn()}<div class="sheet paper-doc ts-sheet"><p class="sheet-tag">${esc(f.name)}</p><h2>入口の標識</h2>
        ${signPlates(f.signs, "big")}
        <p class="small">${esc(T.signs.note)}</p></div>`,
      { cls: "doc-view", self: () => signView(k), bubble: first ? K.foundBubble(f.sign.found) : "" }
    );
    const a = K.actions;
    a.found = () => {
      const lines = k === "park" && !has("sign_school") ? f.sign.linesFirst : f.sign.lines;
      // 標識を見ながら話す → 写真と見比べながら話す
      K.dialogue(
        lines,
        () =>
          K.dialogue(
            f.sign.compareLines,
            () => {
              addFacts(f.sign.facts, "sign:" + k);
              setFlag("sign_" + k);
              U.viewKey = null;
              signView(k);
            },
            talkOpts(comparePanel(k, true))
          ),
        talkOpts(signPlates(f.signs))
      );
    };
    a.back = () => {
      U.viewKey = null;
      facView(k);
    };
  }
  // 施設の案内板
  function boardHtml(k) {
    const B = T.facilities[k].board;
    return `<div class="ts-board">
        <p class="tb-title">${esc(B.title)}</p>
        ${B.lead ? `<p class="tb-lead">${esc(B.lead)}</p>` : ""}
        ${B.rows
          .map(
            (r) => `<div class="tb-row">${signFigure(r.kind, true)}<div><p class="tb-head">${esc(r.head)}${
              r.hazard ? `<span class="hz-tag">${esc(T.boardHazard)}：${esc(r.hazard)}</span>` : ""
            }</p><p>${esc(r.text)}</p></div></div>`
          )
          .join("")}
        ${B.not ? `<p class="tb-not">${esc(B.not)}</p>` : ""}
      </div>`;
  }
  function boardView(k) {
    const f = T.facilities[k];
    const first = !has("info_" + k);
    recordOpen("info:" + k);
    fRender("info-" + k, `${K.closeBtn()}${boardHtml(k)}<p class="small ts-note-light">${esc(T.signs.note)}</p>`, {
      cls: "doc-view",
      self: () => boardView(k),
      bubble: first ? K.foundBubble(f.info.found) : "",
    });
    const a = K.actions;
    a.found = () => {
      const lines = k === "park" && !has("info_school") ? f.info.linesFirst : f.info.lines;
      K.dialogue(
        lines,
        () => {
          addFacts(f.info.facts, "info:" + k);
          setFlag("info_" + k);
          U.viewKey = null;
          boardView(k);
        },
        talkOpts(boardHtml(k))
      );
    };
    a.back = () => {
      U.viewKey = null;
      facView(k);
    };
  }
  // 写真と見比べる
  function compareView(k) {
    const f = T.facilities[k];
    const first = !has("compare_" + k);
    recordOpen("compare:" + k);
    fRender(
      "compare-" + k,
      `${K.closeBtn()}<div class="sheet paper-doc ts-sheet"><p class="sheet-tag">${esc(f.name)}</p><h2>${esc(T.ui.compare)}</h2>
        ${comparePanel(k, U.zoom)}
        <button class="btn ts-zoom" data-act="zoom" aria-pressed="${U.zoom}">${esc(U.zoom ? T.sns.zoomOut : T.sns.zoomIn)}</button>
        <p class="small">${esc(T.sns.caution)}</p></div>`,
      { cls: "doc-view", self: () => compareView(k), bubble: first ? K.foundBubble("写真と、目の前の景色を見比べてみよう。") : "" }
    );
    const a = K.actions;
    a.zoom = () => {
      U.zoom = !U.zoom;
      compareView(k);
    };
    a.found = () =>
      K.dialogue(
        f.compare.lines,
        () => {
          addFacts(f.compare.facts, "compare:" + k);
          setFlag("compare_" + k);
          U.viewKey = null;
          compareView(k);
        },
        talkOpts(comparePanel(k, false))
      );
    a.back = () => {
      U.viewKey = null;
      facView(k);
    };
  }

  /* ---------------- 紗季さん（同行） ---------------- */
  function talkView() {
    U.viewKey = "talk";
    U.current = talkView;
    const c = T.characters.saki;
    const asked = new Set(S.opened.filter((o) => o.key.startsWith("talk:")).map((o) => o.key.slice(5)));
    K.render({
      task: taskText(),
      bg: "town",
      cls: "talk-screen",
      body: `<div class="cast">${K.portrait("saki", true)}</div>`,
      footer: `<div class="talk-window"><span class="speaker" style="--c:${c.color}">${esc(c.name)}</span>
        <p class="tw-text">${esc(T.talk.lead)}</p>
        <div class="tw-choices">
          ${T.talk.options.map((o) => `<button class="tw-choice" data-act="ask" data-arg="${o.id}">${esc(o.q)}${asked.has(o.id) ? `<span class="badge">${esc(T.ui.asked)}</span>` : ""}</button>`).join("")}
          <button class="tw-choice sub" data-act="back">${esc(T.ui.talkEnd)}</button>
        </div></div>`,
    });
    K.actions.ask = (id) => {
      const o = T.talk.options.find((x) => x.id === id);
      recordOpen("talk:" + id);
      K.dialogue([["me", o.q], ...o.lines], talkView, talkOpts(id === "photo" ? `<div class="sns-photo small-photo">${streetSnap("center", false)}</div>` : ""));
    };
    K.actions.back = () => {
      U.viewKey = null;
      placeView();
    };
  }

  /* ---------------- 町マップ（港・道路・丘・施設） ---------------- */
  function mapCard() {
    const M = T.mapUi;
    const k = U.mapSel;
    if (!k) return `<p class="pt-info">${esc(M.hint)}</p>`;
    const here = S.place === k;
    if (k === "harbor") {
      return `<div class="fac-card" aria-live="polite"><p class="fac-name">⚓ ${esc(T.harbor.name)}</p>
        ${here ? `<p class="small">${esc(M.here)}</p>` : has("solved") ? `<p class="small">${esc(M.afterSolved)}</p>` : `<button class="btn primary ts-go" data-act="go">${esc(M.go)}</button>`}</div>`;
    }
    const f = T.facilities[k];
    const seenSigns = has("sign_" + k);
    return `<div class="fac-card" aria-live="polite">
        <p class="fac-name">${esc(f.name)}<span class="visit-tag ${has(k) ? "on" : ""}">${esc(has(k) ? M.visited : M.notYet)}</span></p>
        <dl><dt>場所</dt><dd>${esc(f.place)}</dd>
          <dt>${esc(M.signsLabel)}</dt><dd>${seenSigns ? signPlates(f.signs, "mini") : esc(M.unknownSigns)}</dd></dl>
        ${here ? `<p class="small">${esc(M.here)}</p>` : has("solved") ? `<p class="small">${esc(M.afterSolved)}</p>` : `<button class="btn primary ts-go" data-act="go">${esc(M.go)}</button>`}
      </div>`;
  }
  function openMap() {
    recordOpen("map");
    if (!U.mapSel && S.place !== "area") U.mapSel = null;
    mapView();
  }
  function mapView() {
    fRender(
      "map",
      `${K.closeBtn(T.mapUi.close)}
       <div class="map-sheet">
         <p class="map-title">${esc(T.mapUi.title)}</p>
         <div class="map-box">${harborMap({ sel: U.mapSel, act: "sel" })}</div>
         ${mapCard()}
         <p class="small">${esc(T.mapUi.note)}</p>
       </div>`,
      { overlay: true, active: "map", cls: "map-view" }
    );
    K.actions.sel = (k) => {
      U.mapSel = k;
      recordOpen("map:" + k);
      mapView();
    };
    K.actions.go = () => {
      const k = U.mapSel;
      U.viewKey = null;
      if (k === "harbor") harborView();
      else goFacility(k);
    };
    K.actions.back = backToCurrent;
  }

  /* ---------------- 調査メモ（SNSの写真・施設の手がかり・避難先の種類） ---------------- */
  function memoContent() {
    const tab = U.memoTab;
    const M = T.memo;
    const list = (items) => (items.length ? `<ul class="memo-ul">${items.map(([, f]) => `<li>${esc(f.text)}</li>`).join("")}</ul>` : `<p class="memo-empty">${esc(M.empty)}</p>`);
    let html = "";
    if (tab === "photo") {
      const done = FAC.filter((k) => has(k));
      html = `<button class="sns-photo-btn memo-photo" data-act="photo" aria-label="${esc(M.photoTap)}"><div class="sns-photo">${streetSnap("center", false)}</div><span class="sns-zoom" aria-hidden="true">🔍</span></button>
        <p class="small">${esc(T.sns.text)}　<span class="sns-hint">👆 ${esc(M.photoTap)}</span></p>
        ${list(Object.entries(T.facts).filter(([id, f]) => f.tab === "photo" && knows(id)))}
        <p class="memo-sub">${esc(M.progress)}（${done.length}/${FAC.length}）</p>
        <ul class="memo-progress">${FAC.map((k) => `<li class="${has(k) ? "done" : ""}">${has(k) ? "✔" : "－"} ${esc(T.facilities[k].name)}</li>`).join("")}</ul>`;
    } else if (tab === "town") {
      const groups = FAC.map((k) => [k, Object.entries(T.facts).filter(([id, f]) => f.fac === k && knows(id))]).filter(([, items]) => items.length);
      html = groups.length ? groups.map(([k, items]) => `<p class="memo-sub">${esc(T.facilities[k].name)}</p>${list(items)}`).join("") : `<p class="memo-empty">${esc(M.empty)}</p>`;
    } else {
      html = list(Object.entries(T.facts).filter(([id, f]) => f.tab === "kinds" && knows(id)));
    }
    return K.notebook(M.tabs, tab, `<p class="memo-goal">🎯 ${esc(taskText())}</p>${html}`);
  }
  function openMemo() {
    recordOpen("memo");
    memoView();
  }
  function memoView() {
    fRender("memo", `${K.closeBtn()}${memoContent()}`, { overlay: true, active: "memo", cls: "memo-view" });
    K.actions.memoTab = (t) => {
      U.memoTab = t;
      memoView();
    };
    K.actions.photo = () => openPhoto(memoView);
    K.actions.back = backToCurrent;
  }

  /* ---------------- シーン7：推理（写真の撮影場所。いつでも挑戦できる） ---------------- */
  function deduceBoard() {
    if (has("solved")) return areaView();
    const Dd = T.deduce;
    const key = "deduce";
    const same = U.viewKey === key;
    U.viewKey = key;
    recordOpen("deduce");
    const card = (k) => {
      const f = T.facilities[k];
      const sel = U.pick === k;
      return `<button class="cand ${sel ? "sel" : ""}" data-act="pick" data-arg="${k}" aria-pressed="${sel}">
          <span class="cand-name">${sel ? "✔ " : ""}${esc(f.name)}</span>
          <span class="cand-sub">${has("sign_" + k) ? `${esc(Dd.signsSeen)}：${signPlates(f.signs, "mini")}` : esc(has(k) ? "標識はまだ見ていない" : Dd.notVisited)}</span>
        </button>`;
    };
    const center = U.deduceMemo
      ? memoContent()
      : `<button class="sns-photo-btn deduce-photo" data-act="photo" aria-label="${esc(T.sns.tapHint)}"><div class="sns-photo">${streetSnap("center", false)}</div><span class="sns-zoom" aria-hidden="true">🔍</span></button>
         <div class="cand-list" role="group" aria-label="候補">${Dd.candidates.map(card).join("")}</div>
         <p class="pt-info" aria-live="polite">${U.pick ? `選んだ場所：<b>${esc(T.facilities[U.pick].name)}</b>` : esc(Dd.pickHint)}</p>`;
    K.render({
      task: taskText(),
      bg: "paper",
      cls: "plan-view deduce-view",
      keepScroll: same,
      body: `
        <div class="plan-row">
          <div class="plan-row-head"><span>🔍 ${esc(T.ui.nav.deduce)}</span><button class="link-mini" data-act="toExplore">${esc(Dd.toExplore)}</button></div>
          <p class="dq-title">${esc(Dd.title)}</p>
        </div>
        <div class="plan-center" data-scroll="center">${center}</div>`,
      footer: `
        <div class="nav-row">
          <button class="pill dark ${U.deduceMemo ? "on" : ""}" data-act="toggleMemo" aria-pressed="${U.deduceMemo}">${esc(U.deduceMemo ? Dd.closeMemo : Dd.openMemo)}</button>
          <button class="pill dark" data-act="photo">📷 ${esc(T.ui.photo)}</button>
        </div>
        <button class="pill orange" data-act="decide">${esc(Dd.decide)}</button>`,
    });
    const a = K.actions;
    a.pick = (k) => {
      U.pick = k;
      deduceBoard();
    };
    a.toggleMemo = () => {
      U.deduceMemo = !U.deduceMemo;
      deduceBoard();
    };
    a.memoTab = (t) => {
      U.memoTab = t;
      deduceBoard();
    };
    a.photo = () => openPhoto(deduceBoard);
    a.toExplore = () => {
      U.viewKey = null;
      U.deduceMemo = false;
      placeView();
    };
    a.back = a.toExplore;
    a.decide = decide;
  }
  function decide() {
    const Dd = T.deduce;
    const k = U.pick;
    if (!k) return K.toast(Dd.needPick);
    // 確定する前に、選んだ場所を確かめる
    K.confirmModal({
      title: Dd.confirmTitle,
      body: `<p class="confirm-pick">${esc(T.facilities[k].name)}</p>`,
      yes: Dd.confirmYes,
      no: Dd.confirmNo,
      onYes: () => judge(k),
    });
  }
  function judge(k) {
    const Dd = T.deduce;
    const ok = k === Dd.answer;
    S.answers.push({ choice: k, correct: ok, at: now() });
    if (!ok) {
      // 正解は言わずに、調査へ戻れる（ゲームオーバーにしない）
      return K.confirmModal({
        title: Dd.wrongTitle,
        body: K.thinkBubble(Dd.wrong[k]),
        yes: Dd.wrongBack,
        no: Dd.wrongAgain,
        onYes: () => {
          U.viewKey = null;
          U.deduceMemo = false;
          placeView();
        },
      });
    }
    addFacts(Dd.facts, "deduce");
    setFlag(Dd.flag);
    logScene("solved");
    U.viewKey = null;
    U.deduceMemo = false;
    K.dialogue(Dd.correct, missionUpdate, talkOpts(comparePanel("center", true)));
  }
  function missionUpdate() {
    const M = T.deduce.mission;
    K.render({
      scene: T.scenes.area,
      bg: "town-dim",
      body: `<div class="mission big ts-mission"><span class="mission-tag">${esc(M.tag)}</span><p class="mission-title">${esc(M.title)}</p></div>`,
      footer: `<button class="btn primary" data-act="go" data-autofocus>${esc(M.button)}</button>`,
    });
    K.actions.go = () => {
      S.place = "area";
      logScene("area");
      K.setTownScene("ts-area", areaArt(false), T.area.hotspots);
      K.dialogue(T.area.arrive, areaView, talkOpts());
    };
  }

  /* ---------------- シーン8：交流センター周辺（公衆電話を調べると再会へ） ---------------- */
  function areaView() {
    const A = T.area;
    S.place = "area";
    K.setTownScene("ts-area", areaArt(false), A.hotspots);
    document.querySelectorAll("#bg .hot").forEach((b) => b.classList.toggle("done", has("area_" + b.dataset.arg)));
    fRender("area", `${placeTop(A.name, "", S.seen.areaLead ? "" : A.lead)}${bottomButtons({ act: "photo", label: "📷 " + T.ui.photo })}`, {
      bg: "town-explore",
      cls: "lobby-view",
      self: areaView,
      raw: true,
    });
    const a = K.actions;
    a.hot = (id) => {
      S.seen.areaLead = true;
      recordOpen("area:" + id);
      setFlag("area_" + id);
      if (id === "phone") return K.dialogue(A.phone, lookAround, talkOpts());
      K.dialogue(A[id], areaView, talkOpts());
    };
    a.photo = () => openPhoto(areaView);
    a.companion = talkView;
    a.back = null;
  }
  // 周囲を見渡す演出 → 友人を見つける
  function lookAround() {
    const A = T.area;
    setFlag("phone");
    logScene("lookAround");
    K.setTownScene("ts-area-friend", areaArt(true), []);
    K.render({
      noTop: true,
      bg: "town",
      cls: "look-around",
      body: `<div class="look-pan" aria-hidden="true"></div><p class="look-text">${esc(A.look)}</p>`,
      footer: `<button class="btn primary" data-act="go" data-autofocus>${esc(K.D.ui.next)}</button>`,
    });
    K.actions.go = () =>
      K.dialogue([...A.found, ["sys", A.bench]], reunion, { scene: T.scenes.area, bg: "town", cast: ["saki"] });
  }

  /* ---------------- シーン9〜10：再会 → 帰り道 → GOOD END → 振り返り ---------------- */
  function reunion() {
    logScene("reunion");
    K.dialogue(T.reunion, () => {
      setFlag("met");
      K.transition(T.homeTransition, () => {
        logScene("home");
        K.setTownScene("ts-home", harborArt(true), []);
        K.dialogue(T.home, endCard, { scene: T.scenes.home, bg: "town", cast: ["saki", "friend"] });
      });
    }, { scene: T.scenes.ending, bg: "town", cast: ["saki", "friend"] });
  }
  function endCard() {
    const E = T.ending;
    K.render({
      scene: T.scenes.ending,
      bg: "town",
      body: `<div class="end-card good"><div class="end-badge">${esc(E.badge)}</div><h1>『${esc(E.title)}』</h1><p>${esc(E.text)}</p></div>`,
      footer: `<button class="btn primary big" data-act="go" data-autofocus>${esc(E.toReflection)}</button>`,
    });
    // お客さんからの口コミ → 振り返り（Ver.3.9〜）
    K.actions.go = () => {
      logScene("review");
      K.innReview(T.innReview, reflection, { scene: T.scenes.ending, bg: "town" });
    };
  }
  function reflection() {
    logScene("reflection");
    if (!S.finishedAt) {
      S.finishedAt = now();
      saveLog();
    }
    const R = T.reflection;
    K.render({
      scene: T.scenes.reflection,
      bg: "paper",
      body: `
        <h2 class="reflect-title">${esc(R.title)}</h2>
        <section class="reflect yours">
          <h3>${esc(R.yourTitle)}</h3>
          <ul class="yours-list">${R.yours.map((y) => `<li class="${knows(y.fact) ? "done" : ""}">${knows(y.fact) ? "✔" : "－"} ${esc(y.label)}</li>`).join("")}</ul>
        </section>
        ${R.sections
          .map(
            (s) => `<section class="reflect"><h3>${esc(s.head)}</h3>${s.visual ? signPlates(s.visual, s.visual.length > 1 ? "pair" : "") : tsunamiIcon()}${s.body
              .map((p) => `<p>${esc(p)}</p>`)
              .join("")}</section>`
          )
          .join("")}
        <section class="reflect"><h3>${esc(R.linksTitle)}</h3>
          <ul class="ts-links">${R.links.map((l) => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.label)}</a></li>`).join("")}</ul>
        </section>
        <p class="small">${esc(T.signs.note)}</p>
        <p class="small">${esc(R.realNote)}</p>`,
      footer: `<div class="row">
          <button class="btn" data-act="title">${esc(R.toTitle)}</button>
          <button class="btn primary" data-act="retry" data-autofocus>${esc(R.retry)}</button>
        </div>`,
    });
    K.actions.title = K.title;
    K.actions.retry = start;
  }
  // 「津波について」の挿し絵（揺れ → 高台へ）。標識ではない説明用の図
  function tsunamiIcon() {
    return `<div class="ts-flow" aria-hidden="true"><span>📳 強い揺れ・長い揺れ</span><span>📢 津波警報等</span><b>→</b><span>⛰️ 高台・津波避難ビル等へ</span></div>`;
  }

  /* ---------------- ログ ---------------- */
  function loadLogs() {
    try {
      return JSON.parse(localStorage.getItem(T.meta.logKey) || "[]");
    } catch (e) {
      return [];
    }
  }
  function saveLog() {
    try {
      const logs = loadLogs();
      logs.push(JSON.parse(JSON.stringify(S)));
      localStorage.setItem(T.meta.logKey, JSON.stringify(logs.slice(-50)));
    } catch (e) {
      /* 保存できない環境では何もしない */
    }
  }
  function openDev() {
    const ov = document.createElement("div");
    ov.className = "modal dev";
    ov.innerHTML = `
      <div class="modal-box dev-box">
        <p class="modal-title">開発者用ログ（津波編）</p>
        <pre>${esc(S ? JSON.stringify(S, null, 2) : "(未プレイ)")}</pre>
        <p class="small">保存済みプレイ数：${loadLogs().length}（振り返り画面まで進むと保存）</p>
        <div class="row wrap">
          <button class="btn" data-d="cur">現在のログJSON</button>
          <button class="btn" data-d="all">全ログJSON</button>
          <button class="btn primary" data-d="close" data-m="no">閉じる</button>
        </div>
      </div>`;
    document.body.appendChild(ov);
    ov.addEventListener("click", (e) => {
      const d = e.target.closest("[data-d]");
      if (!d) return;
      if (d.dataset.d === "cur" && S) K.download(S, `amePlanner_tsunami_${S.playId}.json`);
      if (d.dataset.d === "all") K.download(loadLogs(), "amePlanner_tsunami_all_logs.json");
      if (d.dataset.d === "close") ov.remove();
    });
  }

  /* =========================================================
   * 絵（すべて仮素材。本番のイラストができたら差し替える）
   * ========================================================= */
  const GREEN = "#00975a";

  /* ---------- 標識の図記号（JIS Z 8210 を参考にした簡略化したイメージ） ---------- */
  function runner(x, y, s) {
    return `<g transform="translate(${x} ${y}) scale(${s})" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" fill="none">
      <circle cx="6" cy="-31" r="7.5" fill="#fff" stroke="none"/>
      <path d="M3 -20 L-4 4"/><path d="M1 -16 L14 -22 M1 -16 L-12 -6"/><path d="M-4 4 L9 14 L7 28 M-4 4 L-14 17 L-27 17"/></g>`;
  }
  function pictoInner(kind) {
    const bg = `<rect width="100" height="100" rx="3" fill="${GREEN}"/>`;
    if (kind === "shelter") {
      // 屋根のある建物の枠と、その中へ入っていく人
      return `${bg}<path d="M9 50 L50 13 L91 50" stroke="#fff" stroke-width="8" fill="none" stroke-linejoin="miter"/>
        <path d="M21 41 V90 M79 41 V90" stroke="#fff" stroke-width="8"/>${runner(52, 62, 0.78)}`;
    }
    // 津波（左下の波）と、高台（右の斜面）へ駆け上がる人
    return `${bg}<path d="M34 92 L93 32 V92 Z" fill="#fff"/>
      <path d="M6 92 C4 70 18 54 37 56 C48 57 53 64 51 71 C47 64 37 64 33 72 C30 80 34 87 41 89 L42 92 Z" fill="#fff"/>
      ${runner(58, 52, 0.56)}`;
  }
  // 画面に出す標識（図記号＋名称）
  function signFigure(kind, small) {
    const s = T.signs[kind];
    return `<figure class="ts-sign ${small ? "small" : ""}" role="img" aria-label="${esc(s.name)}の標識（${esc(s.desc)}）">
        <svg viewBox="0 0 100 100" aria-hidden="true">${pictoInner(kind)}</svg>
        <figcaption><b>${esc(s.name)}</b><small>${esc(s.en)}</small></figcaption>
      </figure>`;
  }
  // 景色の中の小さな標識（図記号＋文字の帯。小さいので文字は読めない）
  function signInScene(kind, x, y, w) {
    return `<g transform="translate(${x} ${y}) scale(${w / 100})">
      <rect x="-5" y="-5" width="110" height="140" rx="5" fill="#fff" stroke="#bbb" stroke-width="2"/>
      ${pictoInner(kind)}<rect y="102" width="100" height="26" fill="${GREEN}"/><rect x="18" y="112" width="64" height="6" rx="3" fill="#fff" opacity=".85"/></g>`;
  }

  /* ---------- 写真の景色（横長 320×240）。SNSの写真・見比べ・施設の背景で共通 ----------
   * center：SNSの写真と同じ構図 / school・park：それぞれの場所から見た景色 */
  const ZOOM_BOX = "100 108 120 90"; // 入口と標識のあたり
  function lighthouse(x, y, s) {
    return `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-6 0 L-4 -36 H4 L6 0 Z" fill="#d23c32"/><rect x="-5" y="-26" width="10" height="5" fill="#fff"/><rect x="-5.5" y="-14" width="11" height="5" fill="#fff"/>
      <rect x="-5" y="-44" width="10" height="8" fill="#f6f1e2" stroke="#555" stroke-width=".8"/><path d="M-6 -44 L0 -50 L6 -44 Z" fill="#d23c32"/></g>`;
  }
  function snapInner(kind) {
    const sky = `<rect width="320" height="240" fill="#cfe6f2"/><path d="M0 40 Q60 30 120 44" stroke="#fff" stroke-width="6" opacity=".7" fill="none"/>`;
    if (kind === "school") {
      return `${sky}
        ${[[0, 70], [70, 62], [250, 66]].map(([x, y]) => `<rect x="${x}" y="${y}" width="70" height="60" fill="#e8dcc6"/><path d="M${x - 4} ${y} L${x + 35} ${y - 18} L${x + 74} ${y} Z" fill="#8f6f5a"/>`).join("")}
        <rect x="24" y="66" width="272" height="122" fill="#f3ead3" stroke="#c9b892"/><rect x="140" y="44" width="40" height="30" fill="#f3ead3" stroke="#c9b892"/>
        <circle cx="160" cy="58" r="10" fill="#fff" stroke="#555"/><path d="M160 58 V51 M160 58 H165" stroke="#333" stroke-width="1.5"/>
        ${[0, 1, 2].map((r) => [0, 1, 2, 3, 4, 5, 6].map((c) => `<rect x="${36 + c * 37}" y="${80 + r * 32}" width="24" height="18" fill="#b9d2de"/>`).join("")).join("")}
        <rect x="0" y="188" width="320" height="52" fill="#d9ccb4"/>
        <rect x="150" y="128" width="16" height="74" fill="#b8ad9a"/><rect x="226" y="128" width="16" height="74" fill="#b8ad9a"/>
        <path d="M166 196 H226" stroke="#777" stroke-width="3"/>${[176, 186, 196, 206, 216].map((x) => `<path d="M${x} 196 V176" stroke="#777" stroke-width="2"/>`).join("")}
        ${signInScene("shelter", 172, 140, 14)}
        <circle cx="290" cy="196" r="14" fill="#7ea86f"/><circle cx="20" cy="194" r="12" fill="#7ea86f"/>`;
    }
    if (kind === "park") {
      return `${sky}
        <rect x="0" y="108" width="320" height="70" fill="#8fc3db"/><path d="M0 108 H320" stroke="#e6f3f8" stroke-width="2"/>
        <path d="M30 150 H110" stroke="#999" stroke-width="4"/>${lighthouse(70, 148, 0.5)}
        ${[120, 136, 152].map((y) => `<path d="M140 ${y} q20 -5 40 0 t40 0" stroke="#e6f3f8" stroke-width="1.5" fill="none" opacity=".7"/>`).join("")}
        <path d="M-10 178 Q160 150 330 176 V240 H-10 Z" fill="#a3c98e"/>
        <circle cx="30" cy="160" r="30" fill="#7ea86f"/><circle cx="292" cy="156" r="34" fill="#7ea86f"/>
        <path d="M0 200 H320" stroke="#8a7158" stroke-width="3"/>${[20, 60, 100, 220, 260, 300].map((x) => `<path d="M${x} 200 v18" stroke="#8a7158" stroke-width="3"/>`).join("")}
        <rect x="183" y="166" width="4" height="56" fill="#888"/>${signInScene("tsunami", 176, 136, 18)}
        <rect x="100" y="210" width="60" height="7" rx="2" fill="#a07a56"/>`;
    }
    // center（SNSの写真と同じ構図）：左に建物、入口の横に標識が2つ、右奥に海と赤い灯台
    return `${sky}
      <path d="M200 104 Q260 92 330 100 V130 H200 Z" fill="#94bb84"/>
      <rect x="200" y="122" width="120" height="34" fill="#8fc3db"/><path d="M200 122 H320" stroke="#e6f3f8" stroke-width="2"/>
      <path d="M232 146 H320" stroke="#999" stroke-width="4"/>${lighthouse(268, 145, 0.85)}
      <rect x="16" y="54" width="188" height="150" fill="#efe3cc" stroke="#c9b892"/><rect x="10" y="44" width="200" height="14" fill="#9b6b4e"/>
      ${[0, 1].map((r) => [0, 1, 2, 3, 4].map((c) => `<rect x="${28 + c * 36}" y="${70 + r * 32}" width="24" height="20" fill="#b9d2de"/>`).join("")).join("")}
      <rect x="104" y="134" width="66" height="8" fill="#8a6a50"/>
      <rect x="112" y="142" width="50" height="62" fill="#a9c8d6" stroke="#6f7f86" stroke-width="2"/><path d="M137 142 V204" stroke="#6f7f86" stroke-width="2"/>
      ${signInScene("tsunami", 172, 146, 13)}${signInScene("shelter", 188, 146, 13)}
      <rect x="0" y="204" width="320" height="36" fill="#d9ccb4"/><path d="M0 206 H320" stroke="#b9ab90" stroke-width="2"/>
      <rect x="40" y="186" width="16" height="18" fill="#a0715a"/><circle cx="48" cy="180" r="11" fill="#7ea86f"/>
      <path d="M226 204 V140" stroke="#666" stroke-width="3"/><circle cx="226" cy="138" r="5" fill="#f4e4a8" stroke="#666"/>`;
  }
  function streetSnap(kind, zoom) {
    const label = kind === "center" ? "建物の入口の前で撮った港町の写真" : T.facilities[kind].name + "から見た景色";
    return `<svg class="snap" viewBox="${zoom ? ZOOM_BOX : "0 0 320 240"}" role="img" aria-label="${esc(label)}（仮の絵）">${snapInner(kind)}</svg>`;
  }

  /* ---------- 町の背景（縦長 360×740。上の％で調べる場所を置く） ---------- */
  const ART_HEAD = `<svg class="town-art" viewBox="0 -50 360 740" preserveAspectRatio="xMidYMid slice" aria-hidden="true">`;
  const ART_TAG = `<text x="350" y="672" text-anchor="end" font-size="13" fill="#4a5a60">背景イラスト（仮）</text>`;
  // 施設：写真の景色を拡大して、上下に空と地面をつなげる
  function facArt(k, extra) {
    const ground = k === "park" ? "#a3c98e" : "#d9ccb4";
    return `${ART_HEAD}
      <rect y="-50" width="360" height="740" fill="#cfe6f2"/><rect y="420" width="360" height="270" fill="${ground}"/>
      <svg x="-20" y="130" width="400" height="300" viewBox="0 0 320 240">${snapInner(k)}</svg>
      <g transform="translate(14 392)"><rect width="78" height="52" rx="3" fill="#fffaf0" stroke="#5a4a32" stroke-width="4"/>
        <rect x="8" y="9" width="10" height="10" fill="${GREEN}"/><rect x="22" y="11" width="46" height="5" fill="#8a7a62"/><rect x="8" y="26" width="60" height="4" fill="#bbb"/><rect x="8" y="35" width="50" height="4" fill="#bbb"/>
        <path d="M12 52 V84 M66 52 V84" stroke="#5a4a32" stroke-width="4"/></g>
      ${extra || ""}${ART_TAG}</svg>`;
  }
  // 交流センターの周辺：公衆電話・休憩スペース・ベンチ（見つけたあとは友人が座っている）
  function areaArt(friend) {
    const booth = `<g transform="translate(296 300)"><rect width="46" height="96" rx="4" fill="#e9eef0" stroke="#5f7a6a" stroke-width="3"/><rect x="6" y="12" width="34" height="50" fill="#bcd6df"/>
      <rect x="14" y="24" width="18" height="24" rx="2" fill="#4f9a6a"/><rect x="0" y="0" width="46" height="10" fill="#4f9a6a"/><path d="M8 96 V128 M38 96 V128" stroke="#5f7a6a" stroke-width="3"/></g>`;
    const bench = `<g transform="translate(150 486)"><rect width="110" height="10" rx="3" fill="#a07a56"/><rect y="-22" width="110" height="8" rx="3" fill="#a07a56"/><path d="M10 10 v22 M100 10 v22" stroke="#7a5a3a" stroke-width="5"/>
      ${friend ? `<g><circle cx="56" cy="-46" r="12" fill="#4f8fb0" stroke="#fff" stroke-width="2"/><path d="M40 -32 Q56 -40 72 -32 L74 4 H38 Z" fill="#4f8fb0" stroke="#fff" stroke-width="2"/></g>` : ""}</g>`;
    return facArt("center", booth + bench);
  }
  // 港の入口（左の丘に交流センター、右の丘に公園、左下に小学校、右手前に灯台）。home=true は帰り道（夕方）
  function harborArt(home) {
    return `${ART_HEAD}
      <rect y="-50" width="360" height="740" fill="${home ? "#f3d9b8" : "#cfe6f2"}"/>
      <path d="M-20 360 Q30 120 170 200 L200 360 Z" fill="#a9c79a"/>
      <path d="M190 330 Q250 60 380 80 V360 Z" fill="#94bb84"/>
      ${[[262, 118], [300, 100], [336, 112], [318, 150]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="16" fill="#7ea86f"/>`).join("")}
      <path d="M248 132 h90" stroke="#8a7158" stroke-width="3"/>${[254, 274, 294, 314, 334].map((x) => `<path d="M${x} 132 v12" stroke="#8a7158" stroke-width="3"/>`).join("")}
      <path d="M250 330 Q270 230 300 150" stroke="#cdbb98" stroke-width="10" fill="none"/>
      <path d="M150 360 Q120 280 90 250" stroke="#cdbb98" stroke-width="10" fill="none"/>
      <rect x="34" y="200" width="88" height="48" fill="#efe3cc" stroke="#c9b892"/><rect x="30" y="194" width="96" height="8" fill="#9b6b4e"/>
      ${[0, 1, 2].map((c) => `<rect x="${44 + c * 26}" y="210" width="16" height="12" fill="#b9d2de"/>`).join("")}<rect x="94" y="230" width="14" height="18" fill="#a9c8d6"/>
      <rect x="10" y="356" width="130" height="52" fill="#f3ead3" stroke="#c9b892"/><rect x="58" y="340" width="34" height="20" fill="#f3ead3" stroke="#c9b892"/><circle cx="75" cy="350" r="7" fill="#fff" stroke="#555"/>
      ${[0, 1, 2, 3].map((c) => `<rect x="${20 + c * 30}" y="370" width="18" height="12" fill="#b9d2de"/>`).join("")}
      ${[[150, 372], [190, 380], [230, 372]].map(([x, y]) => `<rect x="${x}" y="${y}" width="34" height="30" fill="#e8dcc6"/><path d="M${x - 3} ${y} L${x + 17} ${y - 12} L${x + 37} ${y} Z" fill="#8f6f5a"/>`).join("")}
      <rect x="0" y="408" width="360" height="56" fill="#e6d9be"/><path d="M0 436 H360" stroke="#fff" stroke-width="2" stroke-dasharray="14 10"/>
      <rect x="0" y="464" width="360" height="226" fill="${home ? "#e0a978" : "#79b3cf"}"/>
      ${[500, 540, 580].map((y) => `<path d="M10 ${y} q20 -8 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0" stroke="#e6f3f8" stroke-width="2" fill="none" opacity=".6"/>`).join("")}
      <path d="M232 520 H360" stroke="#9a9a9a" stroke-width="8"/>${lighthouse(318, 518, 1.6)}
      <path d="M40 486 h70 l-12 16 h-46 Z" fill="#f4efe4"/><path d="M72 486 V458 L94 482" fill="#fff" stroke="#c9c2b4"/>
      ${ART_TAG}</svg>`;
  }

  /* ---------- 町マップ（港・道路・丘・施設の位置関係） ---------- */
  const PTS = {
    center: { x: 104, y: 120, mark: "交", name: "花守丘交流センター", dy: -16 },
    park: { x: 268, y: 70, mark: "公", name: "潮見丘公園", dy: -16 },
    school: { x: 66, y: 214, mark: "学", name: "海辺小学校", dy: 24 },
    harbor: { x: 176, y: 246, mark: "⚓", name: "港の入口", dy: 24 },
  };
  function harborMap(o) {
    o = o || {};
    const pin = (k) => {
      const p = PTS[k];
      const here = S && S.place === k;
      const done = k !== "harbor" && has(k);
      return `<g class="pin ab tap ${o.sel === k ? "sel" : ""} ${here ? "here-pin" : ""}" data-act="${o.act}" data-arg="${k}" role="button" tabindex="0" aria-label="${esc(p.name)}${here ? "（いまここ）" : ""}">
        <circle class="hit" cx="${p.x}" cy="${p.y}" r="22"/><circle cx="${p.x}" cy="${p.y}" r="11"/><text class="ab-letter" x="${p.x}" y="${p.y + 4}" text-anchor="middle">${p.mark}</text>
        <text class="ab-name" x="${p.x}" y="${p.y + p.dy}" text-anchor="middle">${esc(p.name)}${done ? " ✓" : ""}</text>
        ${here ? `<text class="here-tag" x="${p.x + 14}" y="${p.y - 6}">📍</text>` : ""}</g>`;
    };
    return `<svg class="map-svg flood-map ts-map" viewBox="0 0 340 330" role="img" aria-label="花守港周辺の地図（架空の模式図）">
      <rect width="340" height="330" fill="#eef3e6"/>
      <ellipse cx="96" cy="104" rx="88" ry="62" fill="#d9e8c8"/><ellipse cx="90" cy="96" rx="50" ry="32" fill="#c3dbab"/>
      <ellipse cx="270" cy="80" rx="74" ry="58" fill="#d9e8c8"/><ellipse cx="270" cy="74" rx="44" ry="30" fill="#c3dbab"/>
      <text class="district" x="40" y="50" text-anchor="middle">花守丘</text>
      <text class="district" x="300" y="146" text-anchor="middle">潮見丘</text>
      ${[[248, 60], [292, 88], [300, 58]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5" fill="#8fb47c"/>`).join("")}
      <path d="M0 262 H340 V330 H0 Z" fill="#a9d3f0"/>
      <rect x="156" y="262" width="40" height="22" fill="#d8cdb6"/>
      <path d="M250 290 H330" stroke="#9a9a9a" stroke-width="5"/><g transform="translate(318 290) scale(.45)"><path d="M-6 0 L-4 -36 H4 L6 0 Z" fill="#d23c32"/></g>
      <text class="sea-label" x="80" y="306" text-anchor="middle">花守港</text><text class="road-label" x="300" y="314" text-anchor="middle">赤い灯台</text>
      ${[[18, 182], [104, 180], [120, 210], [210, 214], [240, 186]].map(([x, y]) => `<rect class="house" x="${x}" y="${y}" width="18" height="13"/>`).join("")}
      <g class="roads">
        <path class="road" d="M0 246 H340"/>
        <path class="road" d="M66 246 V214"/>
        <path class="road" d="M150 246 C150 200 120 170 104 120"/>
        <path class="road" d="M226 246 C240 190 262 130 268 70"/>
      </g>
      <text class="road-label" x="330" y="240" text-anchor="end">海岸通り</text>
      <text class="road-label" x="144" y="176" text-anchor="end">坂道</text>
      <text class="road-label" x="254" y="176">丘への道</text>
      ${["harbor", "school", "center", "park"].map(pin).join("")}
    </svg>`;
  }

  /* ---------------- 登録 ---------------- */
  window.InnScenarios = window.InnScenarios || {};
  window.InnScenarios[T.meta.scenarioId] = { start };
  window.TsunamiGame = {
    get state() {
      return S;
    },
    get ui() {
      return U;
    },
    start,
    loadLogs,
  };
})();

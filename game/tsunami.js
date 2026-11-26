/* =========================================================
 * 津波エピソード 第1話「港町の待ち合わせ」— 進行（試作）
 * テキスト・施設・標識・推理の答えは data-tsunami.js（TSUNAMI_DATA）にあります。
 *
 * 共通部品（script.js の window.InnKit）を使用：
 *  民宿ロビーの背景・会話ウィンドウ・立ち絵・やること・下部ボタン・発見メッセージ・
 *  スマホの外観・調査メモの外観・通知・確認ダイアログ・エンディング／振り返りの外観・戻る操作
 * 洪水編（flood.js）と同じ作り：町の背景レイヤー（setTownScene）・推理画面（地点をタップ）
 * 津波編だけ：標識の拡大表示・施設マップ（場所／役割／地図での表示）・道順の確認
 * ========================================================= */
(function () {
  "use strict";

  const K = window.InnKit;
  const T = window.TSUNAMI_DATA;
  if (!K || !T) return;
  const esc = K.esc;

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
      place: "harbor",
      flags: {},
      seen: {},
      knownFacts: [],
      factLog: [],
      opened: [], // {key, at}
      viewedFacilities: [], // 施設マップで確かめた施設
      answers: [], // {choice, correct, at}
      routeMiss: 0,
      sceneLog: [],
    };
  }
  function newUi() {
    return {
      current: null,
      viewKey: null,
      memoTab: "call",
      phone: ["home"],
      phoneReturn: null,
      fac: null, // 施設マップで選んでいる施設
      pick: null, // 推理で選んでいる候補（資料を見ても消えない）
      deduceMemo: false,
      route: [], // 道順の確認で進んだ場所
      routeMsg: "",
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
  const chr = (who) => T.characters[who] || K.D.characters[who];
  function taskText() {
    const t = T.tasks.find((x) => !has(x.until));
    return t ? t.text : "";
  }

  /* ---------------- 開始（民宿で依頼 → 依頼開始 → 港へ自動で移動） ---------------- */
  function start() {
    S = newState();
    U = newUi();
    K.begin({ id: T.meta.scenarioId, finished: () => !!(S && S.finishedAt), dev: openDev }, T.characters);
    logScene("intro");
    K.dialogue(T.intro, mission, { scene: T.scenes.intro, bg: "lobby", cast: ["saki"] });
  }
  function mission() {
    addFacts(T.introFacts, "intro"); // 先に記録するので、ここで戻っても消えない
    const M = T.mission;
    K.render({
      scene: T.scenes.intro,
      bg: "lobby-dim",
      body: `<div class="mission big ts-mission">
          <span class="mission-tag">${esc(M.tag)}</span>
          <p class="mission-title">${esc(M.title)}</p>
        </div>`,
      footer: `<button class="btn primary" data-act="go" data-autofocus>${esc(M.button)}</button>`,
    });
    K.actions.go = () =>
      K.transition(T.introTransition, () => {
        S.place = "harbor";
        logScene("harbor");
        U.viewKey = null;
        placeView();
      });
  }

  /* ---------------- 探索画面の共通（やること＋下部ボタン） ---------------- */
  // 推理ボタンは隠さない。推理が済んだら「道順を確かめる」→「潮見丘公園へ」に切り替える
  function mainAction() {
    const N = T.ui.nav;
    if (!has("solved")) return { label: N.deduce, fn: deduceBoard };
    if (!has("routeChecked")) return { label: N.route, fn: routeView };
    return { label: N.go, fn: goPark };
  }
  function navFooter(active) {
    const N = T.ui.nav;
    return `<div class="nav-row">
        <button class="pill dark ${active === "map" ? "on" : ""}" data-act="navMap" aria-pressed="${active === "map"}">${esc(N.map)}</button>
        <button class="pill dark ${active === "memo" ? "on" : ""}" data-act="navMemo" aria-pressed="${active === "memo"}">${esc(N.memo)}</button>
      </div>
      <button class="pill orange" data-act="navMain">${esc(mainAction().label)}</button>`;
  }
  function bindNav() {
    const a = K.actions;
    a.navMap = () => (U.viewKey === "map" ? backToCurrent() : openMap());
    a.navMemo = () => (U.viewKey === "memo" ? backToCurrent() : openMemo());
    a.navMain = () => mainAction().fn();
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

  /* ---------------- 港の入口（背景の上の調べる場所をタップ） ---------------- */
  function placeView() {
    const H = T.harbor;
    K.setTownScene("ts-harbor", harborArt(), H.hotspots);
    document.querySelectorAll("#bg .hot").forEach((b) => b.classList.toggle("done", !!S.flags[b.dataset.arg]));
    const lead = !S.seen.harborLead;
    fRender(
      "harbor",
      `<div class="lobby-lead">
         <p class="place-chip">📍 ${esc(H.name)}</p>
         ${lead ? K.thinkBubble(H.lead) : ""}
       </div>
       <button class="hot phone-hot" data-act="phone"><span class="hot-ring" aria-hidden="true"></span><span class="hot-label">📱 ${esc(T.ui.phone)}</span></button>
       <button class="hot phone-hot companion-hot done" data-act="companion"><span class="hot-ring" aria-hidden="true"></span><span class="hot-label">👤 ${esc(T.ui.companion)}</span></button>`,
      { bg: "town-explore", cls: "lobby-view", self: placeView, raw: true }
    );
    const a = K.actions;
    a.hot = openDoc;
    a.phone = openPhone;
    a.companion = talkView;
    a.back = null;
  }

  /* ---------------- 調べたもの（案内板・交流センターの標識・道路沿いの標識） ---------------- */
  function openDoc(id) {
    S.seen.harborLead = true;
    recordOpen("doc:" + id);
    docView(id);
  }
  function docView(id) {
    const d = T.docs[id];
    const first = !has(d.flag);
    let inner;
    if (id === "board") {
      inner = `<div class="map-sheet ts-board"><p class="sheet-tag">${esc(d.tag)}</p><p class="map-title">${esc(T.mapUi.boardTitle)}</p>
        <div class="map-box">${harborMap({ mode: "board" })}</div><p class="small">${esc(d.text)}</p></div>`;
    } else {
      inner = `<div class="sheet paper-doc"><p class="sheet-tag">${esc(d.tag)}</p><h2>${esc(d.title)}</h2>
        <p>${esc(d.text)}</p>
        <div class="sign-zoom">${signPlate(d.sign, true)}</div>
        <p class="small">${esc(T.signs.note)}</p></div>`;
    }
    fRender("doc-" + id, `${K.closeBtn()}${inner}`, {
      cls: "doc-view",
      self: () => docView(id),
      bubble: first ? K.foundBubble(d.found) : "",
    });
    const a = K.actions;
    // 初めて見たとき：メッセージをタップ → 紗季さんとの会話 → 手がかりを記録して、この画面に戻る
    a.found = () => {
      const lines = id === "sign" && !has("center") ? d.reactFirst : d.react;
      K.dialogue(
        lines,
        () => {
          addFacts(d.facts, "doc:" + id);
          setFlag(d.flag);
          U.viewKey = null;
          docView(id);
        },
        { scene: T.scenes.explore, bg: "town", cast: ["saki"], extra: id === "board" ? "" : `<div class="sign-zoom">${signPlate(d.sign, true)}</div>` }
      );
    };
    a.back = () => {
      U.viewKey = null;
      placeView();
    };
  }

  // 標識（図記号は未作成：正確な名称をテキストで表示）
  function signPlate(kind, big) {
    const s = T.signs[kind];
    return `<div class="sign-plate ${big ? "big" : ""}" role="img" aria-label="${esc(s.name)}の標識（名称のみの仮表示）">
        <span class="sp-name">${esc(s.name)}${s.arrow ? `<b class="sp-arrow" aria-hidden="true">${esc(s.arrow)}</b>` : ""}</span>
        ${big ? `<span class="sp-desc">${esc(s.desc)}</span>` : ""}
      </div>`;
  }

  /* ---------------- 紗季さん（同行） ---------------- */
  function talkView() {
    U.viewKey = "talk";
    U.current = talkView;
    const c = chr("saki");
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
      K.dialogue([["me", o.q], ...o.lines], talkView, { scene: T.scenes.explore, bg: "town", cast: ["saki"] });
    };
    K.actions.back = () => {
      U.viewKey = null;
      placeView();
    };
  }

  /* ---------------- 施設マップ（町マップ・スマホで同じ地図） ---------------- */
  function facDetail() {
    const L = T.mapUi.labels;
    const f = U.fac && T.facilities[U.fac];
    if (!f) return `<p class="pt-info">${esc(T.mapUi.hint)}</p>`;
    return `<div class="fac-card" aria-live="polite">
        <p class="fac-name"><span class="fac-key">${U.fac}</span>${esc(f.name)}</p>
        <dl>
          <dt>${esc(L.place)}</dt><dd>${esc(f.place)}</dd>
          <dt>${esc(L.role)}</dt><dd>${esc(f.role)}</dd>
          <dt>${esc(L.symbol)}</dt><dd><span class="sym-tag ${f.symbol === "表示なし" ? "none" : ""}">${esc(f.symbol)}</span></dd>
          ${f.note ? `<dt>${esc(L.note)}</dt><dd>${esc(f.note)}</dd>` : ""}
        </dl>
        <p class="small">${esc(T.mapUi.symbolNote)}</p>
      </div>`;
  }
  function pickFacility(k) {
    U.fac = k;
    if (!S.viewedFacilities.includes(k)) S.viewedFacilities.push(k);
    setFlag("map");
    addFacts(T.facilities[k].facts, "facility:" + k);
  }
  function openMap() {
    recordOpen("map");
    mapView();
  }
  function mapView() {
    fRender(
      "map",
      `${K.closeBtn(T.mapUi.close)}
       <div class="map-sheet">
         <p class="map-title">${esc(T.mapUi.title)}</p>
         <div class="map-box">${harborMap({ mode: "fac", sel: U.fac, act: "fac" })}</div>
         ${facDetail()}
         <p class="small">${esc(T.mapUi.note)}</p>
       </div>`,
      { overlay: true, active: "map", cls: "map-view" }
    );
    K.actions.fac = (k) => {
      pickFacility(k);
      mapView();
    };
    K.actions.back = backToCurrent;
  }

  /* ---------------- スマホ（公式サイト：施設マップ・避難先の種類） ---------------- */
  function openPhone() {
    recordOpen("phone");
    U.phone = ["home"];
    U.phoneReturn = U.current || placeView;
    phoneView();
  }
  function phoneView() {
    const P = T.phone;
    const page = U.phone[U.phone.length - 1];
    let inner = "";
    if (page === "home") inner = K.phoneApps(P.apps);
    else if (page === "site")
      inner = `<div class="web site"><p class="web-tag">${esc(P.site.lead)}</p><h3 class="web-title">🏛️ ${esc(P.site.title)}</h3>
        ${P.site.links.map((l) => `<button class="wx-link" data-act="open" data-arg="${l.page}">${l.icon} ${esc(l.label)} ›</button>`).join("")}</div>`;
    else if (page === "map")
      inner = `<div class="web"><p class="web-tag">${esc(P.site.title)}</p><h3 class="web-title">${esc(T.mapUi.title)}</h3>
        <div class="map-box phone-map">${harborMap({ mode: "fac", sel: U.fac, act: "fac" })}</div>${facDetail()}</div>`;
    else if (page === "kinds")
      inner = `<div class="web"><p class="web-tag">${esc(P.site.title)}</p><h3 class="web-title">${esc(P.kinds.title)}</h3>
        ${P.kinds.items.map((it) => `<div class="kind-row">${signPlate(it.sign)}<div><b>${esc(it.head)}</b><p>${esc(it.text)}</p></div></div>`).join("")}
        <p class="small">${esc(T.signs.note)}</p></div>`;
    fRender("phone-" + page, K.phoneShell({ home: page === "home", time: P.time, back: P.back, close: P.close, inner, found: "" }), {
      cls: "phone-view",
      raw: true,
      self: phoneView,
    });
    const a = K.actions;
    const go = (p) => {
      U.phone.push(p);
      recordOpen("phone:" + p);
      if (p === "kinds") addFacts(P.kinds.facts, "phone:kinds");
      U.viewKey = null;
      phoneView();
    };
    a.app = go;
    a.open = go;
    a.fac = (k) => {
      pickFacility(k);
      phoneView();
    };
    a.phoneBack = () => {
      if (U.phone.length > 1) U.phone.pop();
      U.viewKey = null;
      phoneView();
    };
    a.back = () => (U.phone.length > 1 ? a.phoneBack() : closePhone());
  }
  function closePhone() {
    U.viewKey = null;
    (U.phoneReturn || placeView)();
  }

  /* ---------------- 調査メモ ---------------- */
  function memoContent() {
    const tab = U.memoTab;
    const items = Object.entries(T.facts).filter(([id, f]) => f.tab === tab && knows(id));
    const html = items.length ? `<ul class="memo-ul">${items.map(([, f]) => `<li>${esc(f.text)}</li>`).join("")}</ul>` : `<p class="memo-empty">${esc(T.memo.empty)}</p>`;
    return K.notebook(T.memo.tabs, tab, `<p class="memo-goal">🎯 ${esc(taskText())}</p>${html}`);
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
    K.actions.back = backToCurrent;
  }

  /* ---------------- 推理（いつでも挑戦できる。選んで「ここだと思う」） ---------------- */
  function deduceBoard() {
    if (has("solved")) return routeView();
    const Dd = T.deduce;
    const key = "deduce";
    const same = U.viewKey === key;
    U.viewKey = key;
    U.current = deduceBoard;
    recordOpen("deduce");
    const sel = U.pick;
    const center = U.deduceMemo
      ? memoContent()
      : `<div class="plan-map">
          <div class="map-box">${harborMap({ mode: "deduce", sel, act: "pick" })}</div>
          <p class="pt-info" aria-live="polite">${sel ? `${esc(Dd.picked)}：<b>${sel}　${esc(T.facilities[sel].name)}</b>` : esc(Dd.pickHint)}</p>
        </div>`;
    K.render({
      task: taskText(),
      bg: "paper",
      cls: "plan-view deduce-view",
      keepScroll: same,
      body: `
        <div class="plan-row">
          <div class="plan-row-head"><span>🔍 ${esc(T.ui.nav.deduce)}</span><button class="link-mini" data-act="toExplore">${esc(Dd.toExplore)}</button></div>
          <p class="dq-title">${esc(Dd.title)}</p>
          <p class="clue-chips">${Dd.clues.map((c) => `<span>${esc(c)}</span>`).join("")}</p>
        </div>
        <div class="plan-center" data-scroll="center">${center}</div>`,
      footer: `
        <div class="nav-row">
          <button class="pill dark ${U.deduceMemo ? "on" : ""}" data-act="toggleMemo" aria-pressed="${U.deduceMemo}">${esc(U.deduceMemo ? Dd.closeMemo : Dd.openMemo)}</button>
          <button class="pill dark" data-act="phone">📱 ${esc(Dd.openPhone)}</button>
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
    a.phone = openPhone;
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
    K.dialogue(Dd.correct, routeView, { scene: T.scenes.explore, bg: "town", cast: ["saki"] });
  }

  /* ---------------- 道順の確認（標識の矢印・階段・道のつながり） ---------------- */
  function routeView() {
    if (!has("solved")) return deduceBoard();
    const R = T.route;
    U.viewKey = "route";
    U.current = routeView;
    if (has("routeChecked")) U.route = R.steps.slice();
    const done = U.route.length === R.steps.length;
    K.render({
      task: taskText(),
      bg: "paper",
      cls: "plan-view deduce-view",
      body: `
        <div class="plan-row">
          <div class="plan-row-head"><span>🧭 ${esc(T.ui.nav.route)}</span><button class="link-mini" data-act="toExplore">‹ 港に戻る</button></div>
          <p class="dq-title">${esc(R.title)}</p>
          <p class="plan-hint">${esc(R.lead)}</p>
        </div>
        <div class="plan-center" data-scroll="center">
          <div class="plan-map">
            <div class="map-box">${harborMap({ mode: "route", route: U.route, act: "node" })}</div>
            <p class="pt-info ${done ? "ok" : ""}" aria-live="polite">${esc(done ? R.done : U.routeMsg || R.lead)}</p>
          </div>
        </div>`,
      footer: `
        <div class="nav-row">
          <button class="pill dark" data-act="memo">${esc(T.ui.nav.memo)}</button>
          <button class="pill dark" data-act="reset" ${U.route.length && !done ? "" : "disabled"}>やり直す</button>
        </div>
        ${done ? `<button class="pill orange" data-act="go">${esc(R.go)}</button>` : ""}`,
    });
    const a = K.actions;
    a.node = (id) => {
      if (done) return;
      const next = R.steps[U.route.length];
      const n = R.nodes[id];
      if (id === next) {
        U.route.push(id);
        U.routeMsg = n.ok;
        if (U.route.length === R.steps.length) {
          setFlag("routeChecked");
          logScene("route");
        }
      } else {
        S.routeMiss++;
        U.routeMsg = n.ng || R.notYet;
      }
      routeView();
    };
    a.reset = () => {
      U.route = [];
      U.routeMsg = "";
      routeView();
    };
    a.memo = () => {
      U.current = routeView;
      openMemo();
    };
    a.go = goPark;
    a.toExplore = () => {
      U.viewKey = null;
      placeView();
    };
    a.back = a.toExplore;
  }

  /* ---------------- 潮見丘公園で再会 → GOOD END → 振り返り ---------------- */
  function goPark() {
    if (!has("routeChecked")) return routeView();
    S.place = "park";
    K.setTownScene("ts-park", parkArt(), []);
    K.transition(T.route.transition, () => {
      logScene("park");
      K.dialogue(T.ending.lines, endCard, { scene: T.scenes.ending, bg: "town", cast: ["saki", "friend"] });
    });
  }
  function endCard() {
    setFlag("met");
    const E = T.ending;
    K.render({
      scene: T.scenes.ending,
      bg: "town",
      body: `<div class="end-card good"><div class="end-badge">${esc(E.badge)}</div><h1>「${esc(E.title)}」</h1><p>${esc(E.text)}</p></div>`,
      footer: `<button class="btn primary big" data-act="go" data-autofocus>${esc(E.toReflection)}</button>`,
    });
    K.actions.go = reflection;
  }
  function reflection() {
    logScene("reflection");
    if (!S.finishedAt) {
      S.finishedAt = now();
      saveLog();
    }
    const R = T.reflection;
    const did = (y) => (y.flag ? has(y.flag) : knows(y.fact));
    const visual = (v) =>
      v === "route"
        ? `<div class="map-box refl-map">${harborMap({ mode: "route", route: T.route.steps, final: true })}</div>`
        : `<div class="refl-signs">${v.map((k) => signPlate(k, true)).join("")}</div>`;
    K.render({
      scene: T.scenes.reflection,
      bg: "paper",
      body: `
        <h2 class="reflect-title">${esc(R.title)}</h2>
        <section class="reflect yours">
          <h3>${esc(R.yourTitle)}</h3>
          <ul class="yours-list">${R.yours.map((y) => `<li class="${did(y) ? "done" : ""}">${did(y) ? "✔" : "－"} ${esc(y.label)}</li>`).join("")}</ul>
        </section>
        ${R.sections.map((s) => `<section class="reflect"><h3>${esc(s.head)}</h3>${visual(s.visual)}${s.body.map((p) => `<p>${esc(p)}</p>`).join("")}</section>`).join("")}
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

  /* ---------------- 地図（港周辺の模式図。案内板・施設マップ・推理・道順・振り返りで共通） ----------------
   * mode: board（名前のみ）／fac（施設をタップ）／deduce（候補を選ぶ）／route（道順の確認） */
  const PTS = {
    A: { x: 62, y: 198, name: "海辺小学校" },
    B: { x: 160, y: 222, name: "港町交流センター" },
    C: { x: 274, y: 78, name: "潮見丘公園" },
    D: { x: 90, y: 70, name: "港の展望広場" },
  };
  const NODES = { sign: { x: 212, y: 246 }, stairs: { x: 246, y: 170 }, park: { x: 274, y: 78 }, slope: { x: 128, y: 168 }, school: { x: 70, y: 226 } };
  const START = { x: 118, y: 246 };
  function harborMap(o) {
    o = o || {};
    const pin = (k, p) => {
      const tap = o.act && o.mode !== "board";
      return `<g class="pin ab ${tap ? "tap" : ""} ${o.sel === k ? "sel" : ""}" ${tap ? `data-act="${o.act}" data-arg="${k}" role="button" tabindex="0" aria-label="${k} ${esc(p.name)}"` : ""}>
        ${tap ? `<circle class="hit" cx="${p.x}" cy="${p.y}" r="20"/>` : ""}<circle cx="${p.x}" cy="${p.y}" r="10"/><text class="ab-letter" x="${p.x}" y="${p.y + 4}" text-anchor="middle">${k}</text>
        <text class="ab-name" x="${p.x}" y="${p.y + (k === "B" ? -15 : 24)}" text-anchor="middle">${esc(p.name)}</text></g>`;
    };
    const route = o.mode === "route";
    const seq = [START, ...(o.route || []).map((id) => NODES[id])];
    const path = seq.length > 1 ? `<path class="ts-route" d="M${seq.map((p) => `${p.x} ${p.y}`).join(" L")}"/>` : "";
    const node = (id) => {
      const n = NODES[id];
      const done = (o.route || []).includes(id);
      const lab = T.route.nodes[id].label;
      return `<g class="pin node ${done ? "done" : ""} ${o.act ? "tap" : ""}" ${o.act ? `data-act="${o.act}" data-arg="${id}" role="button" tabindex="0" aria-label="${esc(lab)}"` : ""}>
        ${o.act ? `<circle class="hit" cx="${n.x}" cy="${n.y}" r="20"/>` : ""}<circle cx="${n.x}" cy="${n.y}" r="9"/><text class="node-mark" x="${n.x}" y="${n.y + 4}" text-anchor="middle">${done ? "✓" : "?"}</text>
        <text class="ab-name" x="${n.x + (id === "stairs" ? 12 : 0)}" y="${n.y + (id === "park" ? -14 : 22)}" text-anchor="${id === "stairs" ? "start" : "middle"}">${esc(lab)}</text></g>`;
    };
    // 階段：丘へ上る段（横線）
    const steps = Array.from({ length: 11 }, (_, i) => {
      const t = i / 10;
      const x = 226 + (262 - 226) * t;
      const y = 238 + (106 - 238) * t;
      return `<path d="M${x - 6} ${y} h12"/>`;
    }).join("");
    return `<svg class="map-svg flood-map ts-map" viewBox="0 0 340 330" role="img" aria-label="花守港周辺の地図（架空の模式図）">
      <rect width="340" height="330" fill="#eef3e6"/>
      <ellipse cx="90" cy="76" rx="74" ry="50" fill="#d9e8c8"/><ellipse cx="90" cy="72" rx="46" ry="28" fill="#c3dbab"/>
      <ellipse cx="276" cy="86" rx="70" ry="54" fill="#d9e8c8"/><ellipse cx="276" cy="80" rx="44" ry="30" fill="#c3dbab"/>
      <text class="district" x="276" y="132" text-anchor="middle">潮見丘</text>
      <text class="district" x="90" y="24" text-anchor="middle">高台</text>
      ${[[262, 70], [292, 92], [300, 66], [252, 96]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5" fill="#8fb47c"/>`).join("")}
      <path d="M0 262 H340 V330 H0 Z" fill="#a9d3f0"/>
      <rect x="146" y="262" width="40" height="26" fill="#d8cdb6"/>
      <text class="sea-label" x="250" y="306" text-anchor="middle">花守港</text>
      ${[[22, 178], [100, 178], [22, 214], [104, 212]].map(([x, y]) => `<rect class="house" x="${x}" y="${y}" width="18" height="13"/>`).join("")}
      <g class="roads">
        <path class="road" d="M0 246 H340"/>
        <path class="road" d="M62 246 V180 H118"/>
        <path class="road" d="M150 246 C150 205 120 190 128 168 S104 112 92 80"/>
      </g>
      <text class="road-label" x="330" y="240" text-anchor="end">海岸通り</text>
      <text class="road-label" x="150" y="150" text-anchor="end">坂道</text>
      <g class="ts-stairs"><path class="st-rail" d="M220 238 L256 106 M232 238 L268 106"/>${steps}</g>
      <text class="road-label" x="214" y="196" text-anchor="end">階段</text>
      <rect class="ts-bldg" x="146" y="212" width="28" height="20" rx="2"/>
      <rect class="ts-school" x="48" y="188" width="28" height="18" rx="2"/>
      ${o.mode !== "board" && o.mode !== "route" ? `<g class="ts-signmark"><rect x="${NODES.sign.x - 7}" y="${NODES.sign.y - 18}" width="14" height="10" rx="2"/><text x="${NODES.sign.x}" y="${NODES.sign.y - 10}" text-anchor="middle">→</text></g>` : ""}
      <g class="here"><circle cx="${START.x}" cy="${START.y}" r="7"/><text x="${START.x}" y="${START.y + 22}" text-anchor="middle">📍現在地（港の入口）</text></g>
      ${route ? path : ""}
      ${route ? Object.keys(NODES).filter((id) => !o.final || T.route.steps.includes(id)).map(node).join("") : Object.entries(PTS).map(([k, p]) => pin(k, p)).join("")}
    </svg>`;
  }

  /* ---------------- 仮の背景（水彩風の色づかい。本番のイラストができたら差し替える） ---------------- */
  function harborArt() {
    const stairs = Array.from({ length: 14 }, (_, i) => `<path d="M${300 + i * 2.6} ${448 - i * 17} h20"/>`).join("");
    return `<svg class="town-art" viewBox="0 -50 360 740" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="ts-sky" x2="0" y2="1"><stop stop-color="#cfe4ef"/><stop offset="1" stop-color="#f7eedd"/></linearGradient>
        <linearGradient id="ts-sea" x2="0" y2="1"><stop stop-color="#8fc2d8"/><stop offset="1" stop-color="#5f9fbf"/></linearGradient>
      </defs>
      <rect y="-50" width="360" height="740" fill="url(#ts-sky)"/>
      <path d="M-10 330 Q40 190 150 236 L150 360 L-10 360 Z" fill="#a9c79a" opacity=".95"/>
      <path d="M30 212 h80 M36 212 v-10 M60 212 v-10 M84 212 v-10 M108 212 v-10" stroke="#6f7f62" stroke-width="2"/>
      <path d="M190 360 Q250 120 380 140 V360 Z" fill="#94bb84"/>
      ${[[262, 190], [300, 170], [336, 182], [320, 228]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="16" fill="#7ea86f" opacity=".9"/>`).join("")}
      <g stroke="#7a6a52" stroke-width="3" opacity=".9">${stairs}</g>
      <path d="M298 452 L334 214" stroke="#7a6a52" stroke-width="2"/>
      <rect x="0" y="300" width="360" height="150" fill="#efe6d4" opacity=".55"/>
      <rect x="118" y="290" width="116" height="150" rx="4" fill="#efe4cf"/><path d="M110 296 L176 262 L242 296 Z" fill="#b9826a"/>
      ${[0, 1, 2].map((r) => [0, 1, 2].map((c) => `<rect x="${132 + c * 32}" y="${310 + r * 30}" width="20" height="18" fill="#bcd3df"/>`).join("")).join("")}
      <rect x="160" y="404" width="34" height="36" fill="#9a7b5c"/>
      <rect x="198" y="402" width="26" height="12" rx="2" fill="#2e7d4f"/>
      <rect x="10" y="372" width="96" height="66" rx="4" fill="#fffaf0" stroke="#7a5a2a" stroke-width="5"/>
      <path d="M18 420 Q50 400 98 412" stroke="#8fc2d8" stroke-width="10" fill="none"/><circle cx="76" cy="390" r="8" fill="#a9c79a"/><circle cx="30" cy="392" r="6" fill="#a9c79a"/>
      <path d="M26 438 V478 M90 438 V478" stroke="#7a5a2a" stroke-width="5"/>
      <rect x="236" y="384" width="64" height="26" rx="3" fill="#2e7d4f"/><text x="268" y="402" text-anchor="middle" font-size="16" fill="#fff" font-weight="bold">→</text>
      <path d="M268 410 V486" stroke="#6a6a6a" stroke-width="5"/>
      <rect x="0" y="440" width="360" height="90" fill="#e6d9be"/>
      <path d="M0 530 H360 V690 H0 Z" fill="url(#ts-sea)"/>
      ${[560, 600, 640].map((y) => `<path d="M10 ${y} q20 -8 40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0 t40 0" stroke="#d8eef7" stroke-width="2" fill="none" opacity=".7"/>`).join("")}
      <path d="M230 560 h70 l-12 18 h-46 Z" fill="#f4efe4"/><path d="M262 560 V528 L286 556" fill="#fff" stroke="#c9c2b4"/>
      <text x="350" y="622" text-anchor="end" font-size="13" fill="#4a5a60">背景イラスト（仮）</text>
    </svg>`;
  }
  function parkArt() {
    return `<svg class="town-art" viewBox="0 -50 360 740" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs><linearGradient id="ts-sky2" x2="0" y2="1"><stop stop-color="#bfdcec"/><stop offset="1" stop-color="#fbefd9"/></linearGradient></defs>
      <rect y="-50" width="360" height="740" fill="url(#ts-sky2)"/>
      <path d="M0 300 H360 V420 H0 Z" fill="#8cc0d8"/>
      <path d="M0 300 Q90 280 180 298 T360 292" stroke="#e6f3f8" stroke-width="3" fill="none"/>
      <path d="M40 330 h40 M150 350 h30 M250 330 h50" stroke="#e6f3f8" stroke-width="2"/>
      <path d="M-10 420 Q180 360 370 410 V690 H-10 Z" fill="#a3c98e"/>
      <path d="M20 440 H340" stroke="#8a7158" stroke-width="3"/>${[30, 80, 130, 180, 230, 280, 330].map((x) => `<path d="M${x} 440 v26" stroke="#8a7158" stroke-width="3"/>`).join("")}
      <circle cx="60" cy="300" r="40" fill="#7ea86f"/><circle cx="310" cy="290" r="46" fill="#7ea86f"/>
      <rect x="140" y="520" width="80" height="10" rx="3" fill="#a07a56"/><path d="M148 530 v20 M212 530 v20" stroke="#a07a56" stroke-width="4"/>
      <text x="350" y="622" text-anchor="end" font-size="13" fill="#4a5a60">背景イラスト（仮）</text>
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

/* =========================================================
 * 洪水・内水氾濫エピソード「あの日、行けなかったお店」— 進行（試作）
 * テキスト・場所・資料・推理の答えは data-flood.js（FLOOD_DATA）にあります。
 *
 * 土砂災害編（script.js）の共通部品 window.InnKit を使って画面を作ります。
 *  共通：民宿ロビー・会話ウィンドウ・立ち絵・スマホの外観・調査メモの外観・
 *        やること・下部ボタン・発見メッセージ・通知・確認ダイアログ・戻る操作
 *  洪水編だけ：町の移動・写真を見せるイベント・浸水実績図・推理（地点を選ぶ）・
 *        洪水／内水ハザードマップの切り替え
 * ========================================================= */
(function () {
  "use strict";

  const K = window.InnKit;
  const F = window.FLOOD_DATA;
  if (!K || !F) return;
  const esc = K.esc;
  const L = F.mapLayout;

  let S = null; // 進行状態（記録用）
  let U = null; // 画面の一時状態

  /* ---------------- 状態 ---------------- */
  function newState() {
    return {
      version: F.meta.version,
      baseVersion: K.D.meta.version,
      scenarioId: F.meta.scenarioId,
      playId: Date.now().toString(36),
      startedAt: now(),
      finishedAt: null,
      place: "inn",
      flags: {}, // フラグ名 → 立った時刻
      seen: {}, // 初回の演出（場所・資料・推理）を見たか
      knownFacts: [], // 調査メモに出ている情報
      factLog: [], // {id, source, at}
      opened: [], // {key, place, at}（資料・会話・スマホのページ・移動）
      asked: [], // {npc, id, at}
      answers: [], // 推理の回答 {q, choice, correct, enough, at}
      sceneLog: [],
    };
  }
  function newUi() {
    return {
      current: null, // 調査メモ・マップを閉じたときの戻り先
      viewKey: null,
      memoTab: "client",
      phone: ["home"], // スマホのページの履歴（戻るで1つ前へ）
      phoneReturn: null,
      recPoint: null,
      hzTab: "river",
      hzPoint: null,
      mapPin: null,
      talk: null,
      sel: { road: null, region: null }, // 推理で選んでいる地点（資料を見ても消えない）
      layer: { road: false, region: null },
      deduceMemo: false,
    };
  }

  function now() {
    return new Date().toISOString();
  }
  function has(flag) {
    return !!(S && S.flags[flag]);
  }
  function setFlag(flag) {
    if (flag && !S.flags[flag]) S.flags[flag] = now();
  }
  function visible(o) {
    return (!o.show || has(o.show)) && (!o.hide || !has(o.hide));
  }
  function knows(id) {
    return S.knownFacts.includes(id);
  }
  // 調査メモへの追加（重複しない。新しく追加したときだけ通知）
  function addFacts(ids, source) {
    const added = (ids || []).filter((id) => !knows(id));
    added.forEach((id) => {
      S.knownFacts.push(id);
      S.factLog.push({ id, source, at: now() });
    });
    if (added.length) K.toast(K.D.memo.added);
    return added;
  }
  function recordOpen(key) {
    S.opened.push({ key, place: S.place, at: now() });
  }
  function logScene(id) {
    S.sceneLog.push({ scene: id, at: now() });
  }
  function chr(who) {
    return F.characters[who] || K.D.characters[who];
  }
  function taskText() {
    const t = F.tasks.find((x) => !has(x.until));
    return t ? t.text : "";
  }
  function inInn() {
    return !!F.places[S.place].lobby;
  }
  const dimBg = () => (inInn() ? "lobby-dim" : "town-dim");
  const talkBg = () => (inInn() ? "lobby" : "town");

  /* ---------------- 開始・依頼 ---------------- */
  function start() {
    S = newState();
    U = newUi();
    K.begin(
      {
        id: F.meta.scenarioId,
        finished: () => !!(S && S.finishedAt),
        dev: openDev,
        snap: () => [S, U], // 今だけの「前の画面」用（Ver.5.1〜）
      },
      F.characters
    );
    K.setLobbyHotspots(F.places.inn.hotspots);
    logScene("intro");
    K.dialogueSegments(F.intro, afterIntro, { scene: F.scenes.intro, bg: "lobby" });
  }

  // 依頼のあとは民宿の探索をはさまず、芳江さんと一緒に最初の場所へ移動する
  function afterIntro() {
    addFacts(F.introFacts, "intro"); // 先に記録するので、ここで戻っても消えない
    S.place = F.introGoTo;
    recordOpen("move:" + S.place);
    K.transition(F.introTransition, () => {
      logScene("explore");
      U.viewKey = null;
      placeView();
    });
  }

  /* ---------------- 探索画面の共通（やること＋下部ボタン） ---------------- */
  function navFooter(active) {
    const N = F.ui.nav;
    return `<div class="nav-row">
        <button class="pill dark ${active === "map" ? "on" : ""}" data-act="navMap" aria-pressed="${active === "map"}">${esc(N.map)}</button>
        <button class="pill dark ${active === "memo" ? "on" : ""}" data-act="navMemo" aria-pressed="${active === "memo"}">${esc(N.memo)}</button>
      </div>
      ${readyQ() ? `<button class="pill orange" data-act="navDeduce">${esc(N.deduce)}</button>` : ""}`;
  }
  function bindNav() {
    const a = K.actions;
    a.navMap = () => (U.viewKey === "map" ? backToCurrent() : openMap());
    a.navMemo = () => (U.viewKey === "memo" ? backToCurrent() : openMemo());
    a.navDeduce = deduceBoard;
  }
  function backToCurrent() {
    U.viewKey = null;
    (U.current || placeView)();
  }

  // 探索中の画面を描く（土砂災害編の exploreRender と同じ形）
  function fRender(key, body, opts) {
    opts = opts || {};
    const same = U.viewKey === key;
    U.viewKey = key;
    if (!opts.overlay) U.current = opts.self;
    K.render({
      task: taskText(),
      bg: opts.bg || dimBg(),
      cls: "explore " + (opts.cls || ""),
      body: opts.raw ? body : `<div class="ex-scroll" data-scroll="ex">${body}</div>${opts.bubble || ""}`,
      footer: navFooter(opts.active),
      keepScroll: same,
    });
    bindNav();
  }

  /* ---------------- 場所（民宿ロビー・町） ---------------- */
  function needsAttention(spot) {
    if (spot === "client") return F.talks.client.options.some((o) => o.primary && visible(o));
    return false;
  }
  function markDone() {
    document.querySelectorAll("#bg .hot").forEach((b) => {
      const id = b.dataset.arg;
      b.classList.toggle("done", !!S.seen["spot:" + id] && !needsAttention(id));
    });
  }

  function placeView() {
    const id = S.place;
    const P = F.places[id];
    // feature：その旗が立つまで目立たせる（最初の発見のあとは通常の表示に戻す）
    const hs = P.hotspots.filter(visible).map((h) => (h.feature && !has(h.feature) ? Object.assign({}, h, { cls: "feature" }) : h));
    if (P.lobby) K.setLobbyHotspots(hs);
    else K.setTownScene(id, townArt(P.art), hs);
    markDone();
    const lead = P.lead && !has(P.leadUntil);
    const companion = !P.lobby
      ? `<button class="hot phone-hot companion-hot ${needsAttention("client") ? "" : "done"}" data-act="companion"><span class="hot-ring" aria-hidden="true"></span><span class="hot-label">👤 ${esc(F.ui.companion)}</span></button>`
      : "";
    fRender(
      "place-" + id,
      `<div class="lobby-lead">
         <p class="place-chip">📍 ${esc(P.name)}</p>
         ${lead ? K.thinkBubble(P.lead) : ""}
       </div>
       <button class="hot phone-hot" data-act="phone"><span class="hot-ring" aria-hidden="true"></span><span class="hot-label">📱 ${esc(F.ui.phone)}</span></button>
       ${companion}`,
      { bg: P.lobby ? "lobby-explore" : "town-explore", cls: "lobby-view", self: placeView, raw: true }
    );
    const a = K.actions;
    a.hot = openSpot;
    a.phone = () => openPhone();
    a.companion = () => openTalk("client");
    a.back = null;
  }

  function openSpot(id) {
    S.seen["place:" + S.place] = true;
    S.seen["spot:" + id] = true;
    const a = F.spotAction[id];
    if (!a) return;
    if (a.doc) openDoc(a.doc);
    else openTalk(a.talk);
  }

  /* ---------------- 資料 ---------------- */
  function openDoc(id) {
    const d = F.docs[id];
    recordOpen("doc:" + id);
    addFacts(d.facts, "doc:" + id);
    setFlag(d.flag);
    docView(id);
  }

  function docView(id) {
    const d = F.docs[id];
    const first = d.found && !S.seen["doc:" + id];
    const list = (items) => `<ul class="notice-body">${items.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`;
    let inner = "";
    if (d.kind === "clipboard") {
      inner = `<div class="clipboard"><div class="clip" aria-hidden="true"></div><div class="sheet">
          <p class="sheet-tag">${esc(d.tag)}</p><h2>${esc(d.title)}</h2>${list(d.items)}
          ${d.from ? `<p class="small align-r">${esc(d.from)}</p>` : ""}</div></div>`;
    } else if (d.kind === "paper") {
      inner = `<div class="sheet paper-doc"><p class="sheet-tag">${esc(d.tag)}</p><h2>${esc(d.title)}</h2>${list(d.items)}</div>`;
    } else if (d.kind === "photo") {
      inner = `<div class="sheet paper-doc"><p class="sheet-tag">${esc(d.tag)}</p><h2>${esc(d.title)}</h2>
          ${
            has("photoShown")
              ? `<div class="old-photo">${oldPhotoSvg()}<span class="photo-tag">写真（仮）</span></div>`
              : `<button class="old-photo tap-photo" data-act="showPhoto" aria-label="${esc(d.tapPhoto)}">${oldPhotoSvg()}<span class="photo-tag">写真（仮）</span></button>
                 <p class="small tap-note">👆 ${esc(d.tapPhoto)}</p>`
          }
          <p class="small">${esc(d.caption)}</p><p>${esc(d.text)}</p></div>`;
    } else if (d.kind === "oldmap") {
      inner = `<div class="map-sheet old-sheet"><p class="sheet-tag">${esc(d.tag)}</p><p class="map-title">${esc(d.title)}</p>
          <div class="map-box">${townSvg("old", { pins: "under" })}</div><p class="small">${esc(d.text)}</p></div>`;
    } else if (d.kind === "ad") {
      inner = `<div class="sheet paper-doc"><p class="sheet-tag">${esc(d.tag)}</p><h2>${esc(d.title)}</h2><p>${esc(d.text)}</p>
          <div class="ad-paper"><p class="ad-catch">${esc(d.ad.catch)}</p><p class="ad-mark" aria-hidden="true">🌰</p>
          <p class="ad-name">${esc(d.ad.name)}</p><p class="ad-addr">${esc(d.ad.addr)}</p><p class="ad-year">${esc(d.ad.year)}</p></div></div>`;
    }
    fRender("doc-" + id, `${K.closeBtn()}${inner}`, {
      cls: "doc-view",
      self: () => docView(id),
      bubble: first ? K.foundBubble(d.found) : "",
    });
    const a = K.actions;
    a.found = () => {
      S.seen["doc:" + id] = true;
      // 昔の写真：発見メッセージをタップしても、芳江さんの回想が始まる
      if (d.kind === "photo" && !has("photoShown")) return showPhotoEvent();
      docView(id);
    };
    a.showPhoto = () => {
      S.seen["doc:" + id] = true;
      showPhotoEvent();
    };
    a.back = () => {
      S.seen["doc:" + id] = true;
      U.viewKey = null;
      placeView();
    };
  }

  /* ---------------- 会話（土砂災害編の質問ウィンドウと同じ見た目） ---------------- */
  function openTalk(npc) {
    recordOpen("talk:" + npc);
    U.talk = npc;
    talkView();
  }

  function talkView() {
    const npc = U.talk;
    const T = F.talks[npc];
    U.viewKey = "talk";
    U.current = talkView;
    const asked = new Set(S.asked.map((x) => x.npc + ":" + x.id));
    const opts = T.options.filter(visible);
    const c = chr(T.cast[0]);
    const win = `<span class="speaker" style="--c:${c.color}">${esc(c.name)}</span>
      <p class="tw-text">${esc(T.lead)}</p>
      <div class="tw-choices">
        ${opts
          .map(
            (o) => `<button class="tw-choice ${o.primary ? "primary" : ""}" data-act="ask" data-arg="${o.id}">${esc(o.q)}${
              asked.has(npc + ":" + o.id) && o.lines ? `<span class="badge">${esc(F.ui.asked)}</span>` : ""
            }</button>`
          )
          .join("")}
        <button class="tw-choice sub" data-act="back">${esc(F.ui.talkEnd)}</button>
      </div>`;
    K.render({
      task: taskText(),
      bg: talkBg(),
      cls: "talk-screen",
      body: `<div class="cast">${T.cast.map((w) => K.portrait(w, true)).join("")}</div>`,
      footer: `<div class="talk-window">${win}</div>`,
    });
    const a = K.actions;
    a.ask = (oid) => {
      const o = T.options.find((x) => x.id === oid);
      S.asked.push({ npc, id: o.id, at: now() });
      if (o.event === "showPhoto") return showPhotoEvent();
      if (o.event === "ending") return ending();
      const lines = o.hint ? [["me", o.q], ["mom", hintText()]] : [["me", o.q], ...o.lines];
      K.dialogue(
        lines,
        () => {
          addFacts(o.facts, "talk:" + npc + ":" + o.id);
          setFlag(o.flag);
          talkView();
        },
        { scene: F.scenes.explore, bg: talkBg(), cast: T.cast }
      );
    };
    a.back = () => {
      U.viewKey = null;
      placeView();
    };
  }
  function hintText() {
    const t = F.tasks.find((x) => !has(x.until));
    return t ? F.hints[t.until] : "";
  }

  // 写真を芳江さんに見せる → 新しい記憶がよみがえる
  function showPhotoEvent() {
    const E = F.showPhoto;
    logScene("showPhoto");
    recordOpen("event:showPhoto");
    K.dialogue(
      E.lines,
      () => {
        addFacts(E.facts, "showPhoto");
        setFlag(E.flag);
        U.viewKey = null;
        placeView();
      },
      { scene: F.scenes.explore, bg: talkBg(), cast: E.cast, extra: `<div class="old-photo held">${oldPhotoSvg()}</div>` }
    );
  }

  /* ---------------- スマホ（土砂災害編と同じ外観。ページは履歴で戻る） ---------------- */
  function openPhone() {
    recordOpen("phone");
    U.phone = ["home"];
    U.phoneReturn = U.current || placeView;
    phoneView();
  }
  function phoneGo(page) {
    U.phone.push(page);
    enterPage(page);
    U.viewKey = null;
    phoneView();
  }
  function enterPage(page) {
    const Ph = F.phone;
    recordOpen("phone:" + page);
    if (page.startsWith("article:")) {
      const art = Ph.news.find((n) => n.id === page.slice(8));
      addFacts(art.facts, page);
      setFlag(art.flag);
    } else if (page === "record") {
      U.recPoint = null;
      addFacts(Ph.record.facts, "record");
      setFlag(Ph.record.flag);
    } else if (page === "hazard") {
      U.hzPoint = null;
      markHazard(U.hzTab);
    }
  }
  function markHazard(tab) {
    const H = F.phone.hazard;
    addFacts(H.facts[tab], "hazard:" + tab);
    setFlag(H.flags[tab]);
  }
  function closePhone() {
    U.viewKey = null;
    (U.phoneReturn || placeView)();
  }

  function phoneView() {
    const Ph = F.phone;
    const page = U.phone[U.phone.length - 1];
    let inner = "";
    if (page === "home") inner = K.phoneApps(Ph.apps);
    else if (page === "news") inner = phoneNews();
    else if (page.startsWith("article:")) inner = phoneArticle(page.slice(8));
    else if (page === "town") inner = phoneTown();
    else if (page === "history") inner = `<div class="web"><p class="web-tag">${esc(Ph.town.title)}</p><h3 class="web-title">${esc(Ph.history.title)}</h3>${Ph.history.body.map((p) => `<p>${esc(p)}</p>`).join("")}</div>`;
    else if (page === "record") inner = phoneRecord();
    else if (page === "hazard") inner = phoneHazard();
    fRender("phone-" + page, K.phoneShell({ home: page === "home", time: Ph.time, back: Ph.back, close: Ph.close, inner, found: "" }), {
      cls: "phone-view",
      raw: true,
      self: phoneView,
    });
    const a = K.actions;
    a.app = phoneGo;
    a.open = phoneGo;
    a.phoneBack = () => {
      if (U.phone.length > 1) U.phone.pop();
      U.viewKey = null;
      phoneView();
    };
    a.back = () => (U.phone.length > 1 ? a.phoneBack() : closePhone());
    a.recPoint = (p) => {
      U.recPoint = p;
      phoneView();
    };
    a.hzTab = (t) => {
      U.hzTab = t;
      U.hzPoint = null;
      markHazard(t);
      phoneView();
    };
    a.hzPoint = (p) => {
      U.hzPoint = p;
      phoneView();
    };
  }

  function phoneNews() {
    const Ph = F.phone;
    return `<div class="web">
      <p class="web-tag">${esc(Ph.newsLead)}</p>
      <h3 class="web-title">📰 ${esc(Ph.newsTitle)}</h3>
      ${Ph.news
        .filter(visible)
        .map(
          (n) => `<button class="news-item" data-act="open" data-arg="article:${n.id}">
            <span class="news-date">${esc(n.date)}${n.isNew ? `<span class="badge new">NEW</span>` : ""}</span>
            <b>${esc(n.title)}</b></button>`
        )
        .join("")}
    </div>`;
  }
  function phoneArticle(id) {
    const n = F.phone.news.find((x) => x.id === id);
    return `<div class="web">
      <p class="web-tag">${esc(F.phone.newsTitle)}／${esc(n.date)}</p>
      <h3 class="web-title">${esc(n.title)}</h3>
      ${n.body.map((p) => `<p>${esc(p)}</p>`).join("")}
      ${n.quote ? `<div class="quote"><b>${esc(n.quote.head)}</b><p>${esc(n.quote.text)}</p></div>` : ""}
      ${(n.after || []).map((p) => `<p>${esc(p)}</p>`).join("")}
      ${n.link ? `<button class="wx-link ${n.link.page === "hazard" ? "hz" : ""}" data-act="open" data-arg="${n.link.page}">🔎 ${esc(n.link.label)} ›</button>` : ""}
    </div>`;
  }
  function phoneTown() {
    const T = F.phone.town;
    return `<div class="web site">
      <p class="web-tag">${esc(T.lead)}</p>
      <h3 class="web-title">🏛️ ${esc(T.title)}</h3>
      ${T.links.map((l) => `<button class="wx-link ${l.page === "hazard" ? "hz" : ""}" data-act="open" data-arg="${l.page}">${l.icon} ${esc(l.label)} ›</button>`).join("")}
    </div>`;
  }
  function phoneRecord() {
    const R = F.phone.record;
    return `<div class="web">
      <p class="web-tag">${esc(R.tag)}</p>
      <h3 class="web-title">${esc(R.title)}</h3>
      <div class="map-box phone-map">${townSvg("old", { layer: "record", pins: "under", sel: U.recPoint, act: "recPoint" })}</div>
      <div class="map-legend"><span><i class="lg-rec"></i>1988年に冠水した場所</span></div>
      <p class="pt-info" aria-live="polite">${esc(U.recPoint ? R.points[U.recPoint] : R.pick)}</p>
      <div class="note">${esc(R.note)}</div>
    </div>`;
  }
  function phoneHazard() {
    const H = F.phone.hazard;
    const t = U.hzTab;
    return `<div class="web">
      <p class="web-tag">${esc(H.tag)}</p>
      <h3 class="web-title">⚠️ ${esc(H.title)}</h3>
      <p>${esc(H.lead)}</p>
      <div class="map-tabs" role="tablist">
        ${Object.entries(H.tabs)
          .map(([k, label]) => `<button role="tab" aria-selected="${k === t}" class="map-tab ${k === t ? "on" : ""}" data-act="hzTab" data-arg="${k}">${esc(label)}</button>`)
          .join("")}
      </div>
      <div class="map-box phone-map">${townSvg("now", { layer: t, pins: "region", sel: U.hzPoint, act: "hzPoint" })}</div>
      <div class="map-legend">${H.legend[t].map((l) => `<span><i class="lg-${l.cls}"></i>${esc(l.label)}</span>`).join("")}</div>
      <p class="pt-info" aria-live="polite">${esc(U.hzPoint ? H.points[t][U.hzPoint] : H.pick)}</p>
      <div class="note">${esc(H.note)}</div>
    </div>`;
  }

  /* ---------------- 調査メモ（土砂災害編と同じノート） ---------------- */
  function memoContent() {
    const tab = U.memoTab;
    const html = F.memo.groups[tab]
      .map((g) => {
        const items = Object.entries(F.facts).filter(([id, f]) => f.tab === tab && f.group === g.id && knows(id));
        if (!items.length) return "";
        return `<section class="memo-sec"><h4>${esc(g.label)}</h4><ul class="memo-ul">${items.map(([, f]) => `<li>${esc(f.text)}</li>`).join("")}</ul></section>`;
      })
      .join("");
    return K.notebook(F.memo.tabs, tab, html || `<p class="memo-empty">${esc(F.memo.empty)}</p>`);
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

  /* ---------------- 町マップ（移動） ---------------- */
  function openMap() {
    recordOpen("map");
    U.mapPin = null;
    mapView();
  }
  function mapView() {
    const places = Object.entries(F.places)
      .filter(([, p]) => visible(p))
      .map(([id, p]) => ({ id, x: p.map.x, y: p.map.y, label: p.name, cur: id === S.place }));
    const sel = U.mapPin && F.places[U.mapPin];
    const pop = sel
      ? `<div class="pin-pop"><b>${esc(sel.name)}</b><span class="small">${esc(sel.desc)}</span>
          ${U.mapPin === S.place ? `<span class="pop-msg">${esc(F.ui.here)}</span>` : `<button class="pill orange small" data-act="go">${esc(F.ui.goHere)}</button>`}
          <button class="pin-x" data-act="pinClose" aria-label="閉じる">×</button></div>`
      : "";
    fRender(
      "map",
      `${K.closeBtn(F.ui.mapClose)}
       <div class="map-sheet">
         <p class="map-title">${esc(F.ui.mapTitle)}</p>
         <div class="map-box">${townSvg("now", { places, sel: U.mapPin })}${pop}</div>
         <p class="small">${esc(F.ui.mapHint)}</p>
         <p class="small">${esc(F.ui.mapNote)}</p>
       </div>`,
      { overlay: true, active: "map", cls: "map-view" }
    );
    const a = K.actions;
    a.place = (id) => {
      U.mapPin = U.mapPin === id ? null : id;
      mapView();
    };
    a.pinClose = () => {
      U.mapPin = null;
      mapView();
    };
    a.go = () => {
      const id = U.mapPin;
      U.mapPin = null;
      if (id && id !== S.place) {
        S.place = id;
        recordOpen("move:" + id);
        logScene("place:" + id);
      }
      U.viewKey = null;
      placeView();
    };
    a.back = backToCurrent;
  }

  /* ---------------- 推理（地図上の地点をタップして答える） ---------------- */
  function currentQ() {
    const Dd = F.deduce;
    if (has(Dd.road.unlock) && !has(Dd.road.flag)) return "road";
    if (has(Dd.region.unlock) && !has(Dd.region.flag)) return "region";
    return null;
  }

  // 「推理する」ボタンを出すのは、推理に必要な資料がそろってから
  function readyQ() {
    const q = currentQ();
    return q && F.deduce[q].need.every(has) ? q : null;
  }

  function deduceBoard() {
    const Dd = F.deduce;
    const q = currentQ();
    if (!q) {
      fRender(
        "deduce-none",
        `${K.closeBtn()}<div class="deduce-none">${K.thinkBubble(Dd.none)}</div>`,
        { overlay: true, cls: "doc-view" }
      );
      K.actions.back = backToCurrent;
      K.actions.navDeduce = backToCurrent;
      return;
    }
    const Q = Dd[q];
    const key = "deduce-" + q;
    const same = U.viewKey === key;
    U.viewKey = key;
    U.current = deduceBoard;
    if (!S.seen["deduce:" + q]) {
      S.seen["deduce:" + q] = true;
      logScene("deduce:" + q);
    }
    // 重ねる資料（見つけたものだけ）
    let layer = null;
    let layerRow = "";
    if (q === "road") {
      if (has(Q.layer.flag)) {
        layer = U.layer.road ? "record" : null;
        layerRow = `<div class="map-tabs"><button class="map-tab ${U.layer.road ? "on" : ""}" aria-pressed="${!!U.layer.road}" data-act="layer" data-arg="record">💧 ${esc(Q.layer.label)}</button></div>`;
      }
    } else {
      const ls = Q.layers.filter((l) => has(l.flag));
      if (ls.length) {
        layer = ls.some((l) => l.id === U.layer.region) ? U.layer.region : null;
        layerRow = `<div class="map-tabs">
          <button class="map-tab ${!layer ? "on" : ""}" data-act="layer" data-arg="">地図のみ</button>
          ${ls.map((l) => `<button class="map-tab hz ${layer === l.id ? "on" : ""}" data-act="layer" data-arg="${l.id}">${esc(l.label)}</button>`).join("")}
        </div>`;
      }
    }
    const pts = q === "road" ? L.underpasses : L.regions;
    const sel = U.sel[q];
    const center = U.deduceMemo
      ? memoContent()
      : `<div class="plan-map">${layerRow}
          <div class="map-box">${townSvg(Q.map, { layer, pins: q === "road" ? "under" : "region", sel, act: "pick" })}</div>
          <p class="pt-info" aria-live="polite">${sel ? `${esc(Dd.picked)}：<b>${sel}　${esc(pts[sel].name)}</b>` : esc(Dd.pickHint)}</p>
        </div>`;
    K.render({
      task: taskText(),
      bg: "paper",
      cls: "plan-view deduce-view",
      keepScroll: same,
      body: `
        <div class="plan-row">
          <div class="plan-row-head"><span>🔍 ${esc(F.ui.nav.deduce)}</span><button class="link-mini" data-act="toExplore">${esc(Dd.toExplore)}</button></div>
          <p class="dq-title">${esc(Q.title)}</p>
          <p class="plan-hint">${esc(Q.lead)}</p>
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
      U.sel[q] = k;
      deduceBoard();
    };
    a.layer = (id) => {
      if (q === "road") U.layer.road = !U.layer.road;
      else U.layer.region = id || null;
      deduceBoard();
    };
    a.toggleMemo = () => {
      U.deduceMemo = !U.deduceMemo;
      if (U.deduceMemo) recordOpen("memo");
      deduceBoard();
    };
    a.memoTab = (t) => {
      U.memoTab = t;
      deduceBoard();
    };
    a.phone = () => openPhone();
    a.toExplore = () => {
      U.viewKey = null;
      U.deduceMemo = false;
      placeView();
    };
    a.back = a.toExplore;
    a.decide = () => decide(q);
  }

  function decide(q) {
    const Dd = F.deduce;
    const Q = Dd[q];
    const k = U.sel[q];
    if (!k) return K.toast(Dd.needPick);
    const ok = k === Q.answer;
    const enough = Q.need.every(has);
    S.answers.push({ q, choice: k, correct: ok, enough, at: now() });
    if (ok && enough) {
      addFacts(Q.facts, "deduce:" + q);
      setFlag(Q.flag);
      U.viewKey = null;
      U.deduceMemo = false;
      logScene("solved:" + q);
      return K.dialogue(Q.correct, placeView, { scene: F.scenes.explore, bg: talkBg(), cast: ["client"] });
    }
    const msgs = [ok ? Q.needHint : Q.wrong[k]];
    if (!ok && !enough) msgs.push(Q.needHint);
    K.confirmModal({ title: Dd.wrongTitle, body: msgs.map((m) => K.thinkBubble(m)).join(""), yes: Dd.wrongYes });
  }

  /* ---------------- エンディング・振り返り ---------------- */
  function ending() {
    logScene("ending");
    setFlag("reported");
    K.dialogueSegments(F.ending.segments, endCard, { scene: F.scenes.ending, bg: talkBg() });
  }
  function endCard() {
    const E = F.ending;
    K.render({
      scene: F.scenes.ending,
      bg: talkBg(),
      body: `
        <div class="end-card good">
          <div class="end-badge">${esc(E.badge)}</div>
          <h1>「${esc(E.title)}」</h1>
          <p>${esc(E.text)}</p>
        </div>`,
      footer: `<button class="btn primary big" data-act="go" data-autofocus>${esc(E.toReflection)}</button>`,
    });
    // お客さんからの口コミ → 振り返り（Ver.3.9〜）
    K.actions.go = () => {
      logScene("review");
      K.innReview(F.innReview, reflection, { scene: F.scenes.ending, bg: talkBg() });
    };
  }
  function reflection() {
    logScene("reflection");
    if (!S.finishedAt) {
      S.finishedAt = now();
      saveLog();
    }
    const R = F.reflection;
    const did = (y) => (y.flag ? has(y.flag) : knows(y.fact));
    const wrong = S.answers.filter((x) => !(x.correct && x.enough)).length;
    K.render({
      scene: F.scenes.reflection,
      bg: "paper",
      body: `
        <h2 class="reflect-title">${esc(R.title)}</h2>
        <section class="reflect yours">
          <h3>${esc(R.yourTitle)}</h3>
          <ul class="yours-list">${R.yours.map((y) => `<li class="${did(y) ? "done" : ""}">${did(y) ? "✔" : "－"} ${esc(y.label)}</li>`).join("")}</ul>
          <p class="small">${esc(R.yourNote.replace("{n}", wrong))}</p>
        </section>
        ${R.sections.map((s) => `<section class="reflect"><h3>${esc(s.head)}</h3>${s.body.map((p) => `<p>${esc(p)}</p>`).join("")}</section>`).join("")}
        <section class="reflect last"><h3>${esc(R.lastHead)}</h3><p>「${esc(R.last)}」</p></section>
        <p class="small">${esc(R.realNote)}</p>`,
      footer: `<div class="row">
          <button class="btn" data-act="title">${esc(R.toTitle)}</button>
          <button class="btn primary" data-act="retry" data-autofocus>${esc(R.retry)}</button>
        </div>`,
    });
    K.actions.title = K.title;
    K.actions.retry = start;
  }

  /* ---------------- ログ（ブラウザ内のみ） ---------------- */
  function saveLog() {
    try {
      const logs = loadLogs();
      logs.push(JSON.parse(JSON.stringify(S)));
      localStorage.setItem(F.meta.logKey, JSON.stringify(logs.slice(-50)));
    } catch (e) {
      /* 保存できない環境では何もしない */
    }
  }
  function loadLogs() {
    try {
      return JSON.parse(localStorage.getItem(F.meta.logKey) || "[]");
    } catch (e) {
      return [];
    }
  }
  function openDev() {
    const ov = document.createElement("div");
    ov.className = "modal dev";
    ov.innerHTML = `
      <div class="modal-box dev-box">
        <p class="modal-title">開発者用ログ（洪水編）</p>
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
      if (d.dataset.d === "cur" && S) K.download(S, `amePlanner_flood_${S.playId}.json`);
      if (d.dataset.d === "all") K.download(loadLogs(), "amePlanner_flood_all_logs.json");
      if (d.dataset.d === "close") ov.remove();
    });
  }

  /* ---------------- 地図（架空の町の模式図） ----------------
   * era: "now"（現在）／"old"（昭和の案内図）
   * o.layer: "record"（浸水実績）／"river"（川の氾濫）／"inland"（市街地の雨水）
   * o.pins: "under"（線路下の道 A・B・C）／"region"（地域 A・B・C）
   * o.places: 町マップの移動先 */
  function townSvg(era, o) {
    o = o || {};
    const old = era === "old";
    const ab = (k, p) => {
      const tap = !!o.act;
      return `<g class="pin ab ${tap ? "tap" : ""} ${o.sel === k ? "sel" : ""}" ${
        tap ? `data-act="${o.act}" data-arg="${k}" role="button" tabindex="0" aria-label="${k} ${esc(p.name)}"` : ""
      }><circle cx="${p.x}" cy="${p.y}" r="10"/><text class="ab-letter" x="${p.x}" y="${p.y + 4}" text-anchor="middle">${k}</text>
        <text class="ab-name" x="${p.x}" y="${p.y + (p.y > 150 || o.pins === "region" ? 24 : -16)}" text-anchor="middle">${esc(p.name)}</text></g>`;
    };
    const under = (k, p) => {
      // 線路下の道は名前を線路の上側に出す
      const tap = !!o.act;
      return `<g class="pin ab ${tap ? "tap" : ""} ${o.sel === k ? "sel" : ""}" ${
        tap ? `data-act="${o.act}" data-arg="${k}" role="button" tabindex="0" aria-label="${k} ${esc(p.name)}"` : ""
      }><circle cx="${p.x}" cy="${p.y}" r="10"/><text class="ab-letter" x="${p.x}" y="${p.y + 4}" text-anchor="middle">${k}</text>
        <text class="ab-name" x="${p.x}" y="${p.y - 15}" text-anchor="middle">${esc(p.name)}</text></g>`;
    };
    const placePin = (p) =>
      `<g class="pin place tap ${p.cur ? "cur" : ""} ${o.sel === p.id ? "sel" : ""}" data-act="place" data-arg="${p.id}" role="button" tabindex="0" aria-label="${esc(p.label)}">
        <circle cx="${p.x}" cy="${p.y}" r="9"/><text x="${p.x}" y="${p.y - 13}" text-anchor="middle">${p.cur ? "📍" : ""}${esc(p.label)}</text></g>`;
    const H = L.hill;
    return `<svg class="map-svg flood-map ${old ? "old" : ""}" viewBox="0 0 340 330" role="img" aria-label="${old ? "昭和の花守町の案内図" : "花守町の地図"}（架空）">
      <rect width="340" height="330" fill="${old ? "#f3ead2" : "#eef3e6"}"/>
      <ellipse cx="${H.cx}" cy="${H.cy}" rx="62" ry="38" fill="${old ? "#e4d8b2" : "#d3e5c2"}"/>
      <ellipse cx="${H.cx}" cy="${H.cy}" rx="38" ry="21" fill="${old ? "#d8c99c" : "#bcd8a6"}"/>
      ${o.layer === "river" ? `<path class="hz-r3" d="${L.river3}"/><path class="hz-r1" d="${L.river1}"/>` : ""}
      ${o.layer === "inland" ? L.inland.map((e) => `<ellipse class="hz-i1" cx="${e.cx}" cy="${e.cy}" rx="${e.rx}" ry="${e.ry}"/>`).join("") : ""}
      <path d="${L.river}" fill="none" stroke="#7fb7e6" stroke-width="8"/>
      <g class="roads">${L.roads.map((r) => `<path class="road" d="${r.d}"/>`).join("")}</g>
      <path class="rail" d="M0 ${L.railY}H340"/><path class="rail-tie" d="M0 ${L.railY}H340"/>
      ${o.layer === "record" ? L.record.map((e) => `<ellipse class="rec" cx="${e.cx}" cy="${e.cy}" rx="${e.rx}" ry="${e.ry}"/>`).join("") : ""}
      ${L.roads.filter((r) => r.name).map((r) => `<text class="road-label" x="${r.lx}" y="${r.ly}" text-anchor="${r.anchor}">${esc(r.name)}</text>`).join("")}
      ${L.districts.map((d) => `<text class="district" x="${d.x}" y="${d.y}" text-anchor="middle">${esc(d.name)}</text>`).join("")}
      ${o.pins === "region" ? "" : `<text class="district" x="${H.cx}" y="${H.cy - 24}" text-anchor="middle">${esc(H.label)}</text>`}
      <text class="river-label" x="30" y="24">柳川</text>
      <g class="station"><rect x="${L.station.x - 14}" y="${L.station.y - 7}" width="28" height="14" rx="2"/><text x="${L.station.x}" y="${L.station.y - 12}" text-anchor="middle">${esc(L.station.label)}</text></g>
      ${
        old
          ? `${L.oldShops.map((x) => `<rect class="old-shop" x="${x - 6}" y="219" width="12" height="9"/>`).join("")}
             <g class="clock"><rect x="${L.clockTower.x - 4}" y="${L.clockTower.y - 6}" width="8" height="18"/><circle cx="${L.clockTower.x}" cy="${L.clockTower.y - 9}" r="7"/><path d="M${L.clockTower.x} ${L.clockTower.y - 13}v4h3"/>
               <text x="${L.clockTower.x - 12}" y="${L.clockTower.y + 6}" text-anchor="end">${esc(L.clockTower.label)}</text></g>
             <text class="old-title" x="334" y="322" text-anchor="end">昭和60年ごろ</text>`
          : ""
      }
      ${o.pins === "under" ? Object.entries(L.underpasses).map(([k, p]) => under(k, p)).join("") : ""}
      ${o.pins === "region" ? Object.entries(L.regions).map(([k, p]) => ab(k, p)).join("") : ""}
      ${(o.places || []).map(placePin).join("")}
    </svg>`;
  }

  /* ---------------- 仮の絵（背景・昔の写真）。本番の画像ができたら差し替える ---------------- */
  function oldPhotoSvg() {
    return `<svg viewBox="0 0 300 200" role="img" aria-label="昔の花守駅南口の写真（仮）：大きな時計台と、線路の下へ下る道">
      <rect width="300" height="200" fill="#e9dcc0"/>
      <rect x="0" y="70" width="300" height="34" fill="#8d7656"/>
      <rect x="0" y="66" width="300" height="6" fill="#5e4b33"/>
      <path d="M118 104 L182 104 L176 140 L124 140 Z" fill="#3e3224"/>
      <path d="M40 200 L124 140 L176 140 L260 200 Z" fill="#b9a27c"/>
      <path d="M124 140 L176 140 L190 150 L110 150 Z" fill="#8b7a5c" opacity=".6"/>
      <rect x="44" y="40" width="22" height="120" fill="#6f5a3e"/>
      <circle cx="55" cy="40" r="20" fill="#f4ead2" stroke="#5e4b33" stroke-width="4"/>
      <path d="M55 40 V28 M55 40 H64" stroke="#3e3224" stroke-width="3"/>
      <rect x="210" y="36" width="80" height="34" fill="#a58b64"/><path d="M204 38 L250 18 L296 38 Z" fill="#7a6346"/>
      <circle cx="96" cy="176" r="5" fill="#5e4b33"/><rect x="92" y="181" width="8" height="14" fill="#5e4b33"/>
      <circle cx="220" cy="172" r="5" fill="#5e4b33"/><rect x="216" y="177" width="8" height="14" fill="#5e4b33"/>
      <rect width="300" height="200" fill="#a0784a" opacity=".12"/>
    </svg>`;
  }

  function townArt(kind) {
    const sky = { sakura: ["#cfe6f5", "#f2f7f2"], old: ["#d9dee3", "#f1efe8"], hill: ["#cfe8f7", "#eef6e6"] }[kind];
    const ground = { sakura: "#d8d0c0", old: "#cfc6b4", hill: "#cfd6b8" }[kind];
    const tag = `<text x="350" y="622" text-anchor="end" font-size="13" fill="#555">背景イラスト（仮）</text>`;
    let scene = "";
    if (kind === "sakura") {
      scene = `
        <rect x="0" y="200" width="360" height="40" fill="#8a8f96"/><rect x="0" y="194" width="360" height="8" fill="#5c6168"/>
        <rect x="150" y="120" width="120" height="74" fill="#e9e4da"/><path d="M140 124 L210 92 L280 124 Z" fill="#8c5a4a"/><text x="210" y="160" text-anchor="middle" font-size="16" fill="#555">花守駅</text>
        <rect x="0" y="240" width="110" height="250" fill="#e8c9a8"/><rect x="0" y="300" width="110" height="26" fill="#d26b5b"/>
        <rect x="250" y="240" width="110" height="250" fill="#cfd9c4"/><rect x="250" y="300" width="110" height="26" fill="#5b8ad2"/>
        <rect x="8" y="270" width="96" height="86" rx="4" fill="#fffaf0" stroke="#6b4a2a" stroke-width="6"/>
        <rect x="16" y="280" width="38" height="28" fill="#b9a27c"/><circle cx="26" cy="288" r="5" fill="#f4ead2" stroke="#5e4b33" stroke-width="2"/><rect x="24" y="292" width="4" height="14" fill="#5e4b33"/>
        <rect x="60" y="280" width="36" height="28" fill="#a58b64"/><rect x="16" y="314" width="80" height="34" fill="#c9b48c"/><path d="M30 340 L46 322 L62 322 L78 340 Z" fill="#8d7656"/>
        <path d="M28 356 L20 404 M84 356 L92 404" stroke="#6b4a2a" stroke-width="6"/>
        <rect x="268" y="248" width="60" height="44" fill="#f4ead2" stroke="#5e4b33" stroke-width="4"/><path d="M298 292 V360" stroke="#5e4b33" stroke-width="5"/><path d="M276 262 H320 M276 274 H312" stroke="#a58b64" stroke-width="3"/>
        <circle cx="223" cy="392" r="16" fill="#5f8a9a"/><rect x="207" y="408" width="32" height="56" rx="12" fill="#5f8a9a"/>`;
    } else if (kind === "old") {
      scene = `
        <rect x="0" y="230" width="130" height="260" fill="#b89b77"/><path d="M-10 236 L60 200 L140 236 Z" fill="#6e5a45"/>
        <rect x="230" y="210" width="130" height="280" fill="#c9b79a"/><path d="M220 216 L295 180 L370 216 Z" fill="#6e5a45"/>
        <rect x="140" y="260" width="80" height="230" fill="#d8cdb8"/>
        <rect x="10" y="286" width="84" height="64" fill="#7a5a2a"/><rect x="16" y="292" width="72" height="52" fill="#f3ecd8"/><rect x="22" y="298" width="30" height="40" fill="#e9c98c"/><rect x="56" y="300" width="26" height="16" fill="#cfd8dc"/>
        <rect x="222" y="216" width="62" height="22" fill="none" stroke="#8a7a62" stroke-width="3" stroke-dasharray="5 4"/>
        <rect x="250" y="340" width="100" height="120" fill="#efe6d4"/><rect x="250" y="330" width="100" height="16" fill="#6f8f5a"/><text x="300" y="343" text-anchor="middle" font-size="12" fill="#fff">雑貨</text>`;
    } else {
      scene = `
        <path d="M0 330 Q180 200 360 240 V690 H0 Z" fill="#a9c98e"/>
        <rect x="0" y="250" width="110" height="200" fill="#f0dcc0"/><rect x="0" y="268" width="110" height="22" fill="#c98a4a"/><text x="55" y="284" text-anchor="middle" font-size="12" fill="#fff">パン</text>
        <rect x="120" y="330" width="100" height="150" fill="#e3e7d0"/><rect x="120" y="344" width="100" height="18" fill="#5f8a4a"/><text x="170" y="358" text-anchor="middle" font-size="12" fill="#fff">茶屋</text>
        <rect x="240" y="236" width="120" height="230" fill="#efe2cc"/><path d="M232 240 L300 204 L368 240 Z" fill="#7a4a2a"/>
        <rect x="262" y="300" width="80" height="44" fill="#4a3a6a"/><path d="M282 300 V344 M302 300 V344 M322 300 V344" stroke="#efe2cc" stroke-width="2"/><text x="302" y="290" text-anchor="middle" font-size="14" fill="#7a4a2a">花結び</text>`;
    }
    return `<svg class="town-art" viewBox="0 -50 360 740" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs><linearGradient id="sky-${kind}" x2="0" y2="1"><stop stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs>
      <rect y="-50" width="360" height="740" fill="url(#sky-${kind})"/>
      <path d="M0 690 L0 480 L360 480 L360 690 Z" fill="${ground}"/>
      <path d="M130 480 L230 480 L322 690 L38 690 Z" fill="${ground}" stroke="#bdb3a0" stroke-width="2"/>
      ${scene}
      ${tag}
    </svg>`;
  }

  /* ---------------- 登録 ---------------- */
  window.InnScenarios = window.InnScenarios || {};
  window.InnScenarios[F.meta.scenarioId] = { start };
  // テスト・調整用に公開
  window.FloodGame = {
    get state() {
      return S;
    },
    get ui() {
      return U;
    },
    start,
    loadLogs,
    currentQ,
    readyQ,
  };
})();

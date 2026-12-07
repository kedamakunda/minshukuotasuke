/* =========================================================
 * 津波エピソード 第1話「港町の待ち合わせ」— 進行（Ver.4.5 で作り直し）
 * テキスト・施設・写真・手がかり・判定は data-tsunami.js（TSUNAMI_DATA）にあります。
 *
 * 共通部品（script.js の window.InnKit）を使用：
 *  背景・会話ウィンドウ・立ち絵・やること・発見メッセージ・調査メモの外観・通知・確認ダイアログ・
 *  町の背景レイヤー（setTownScene）・口コミ・エンディング／振り返りの外観・戻る操作
 * 津波編だけ：電話（回想・再着信）・SNSの写真（ストーリー形式・5枚）・施設マップと絞り込み・
 *  分かれ道（2択）・ベンチ探し・探索時間・標識の図（簡略化したイメージ）
 * ========================================================= */
(function () {
  "use strict";

  const K = window.InnKit;
  const T = window.TSUNAMI_DATA;
  if (!K || !T) return;
  const esc = K.esc;
  const FAC = Object.keys(T.facilities);
  const PHOTOS = T.sns.photos;
  const CAST = ["wataru"];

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
      stage: "intro", // intro / choose（施設を選ぶ）/ fork（分かれ道）/ bench（緑道に着いた）/ met（再会）
      place: "lobby", // lobby / map / 施設のid / fork / straight / tower / bench
      clues: [], // 見つけた手がかり（data の clues の id）
      know: [], // 防災の知識（data の knowledge の id）
      factLog: [], // {id, at}
      opened: [], // {key, at}
      visits: [], // {fac, right, at}
      roads: [], // {road, right, at}
      wrong: [], // 誤探索（別々の場所だけ数える）"fac:marine" / "road:tower"
      time: 0, // 探索時間（分）
      called: false, // コウキからの再着信があったか
      found: false,
      ending: null, // good / normal
      sceneLog: [],
    };
  }
  function newUi() {
    return {
      current: null, // 写真やメモを閉じたときに戻る画面
      viewKey: null,
      memoTab: "photo",
      story: 0, // いま見ている写真（0〜4）
      zoom: false,
      storyRet: null,
      mapSel: null,
      dimShown: {}, // 絞り込みの演出を見せた条件
    };
  }
  function now() {
    return new Date().toISOString();
  }
  const hasClue = (id) => S.clues.includes(id);
  const recordOpen = (key) => S.opened.push({ key, at: now() });
  const logScene = (id) => S.sceneLog.push({ scene: id, at: now() });
  function addKnow(ids) {
    (ids || []).forEach((id) => {
      if (!S.know.includes(id)) S.know.push(id);
    });
  }
  function addClue(id) {
    if (hasClue(id)) return false;
    S.clues.push(id);
    S.factLog.push({ id, at: now() });
    addKnow(T.clues[id].know);
    return true;
  }
  function taskText() {
    if (S.stage === "fork") return T.tasks.fork;
    return T.tasks.choose;
  }
  const fill = (s, map) => String(s).replace(/\{(\w+)\}/g, (m, k) => (map[k] !== undefined ? map[k] : m));
  const talkOpts = (extra, cast) => ({ scene: T.scenes.search, bg: "town", cls: "ts-talk", cast: cast || CAST, extra: extra || "" });
  const timeChip = () => `<span class="ts-time" aria-label="${esc(T.ui.time)} ${S.time}${esc(T.ui.minutes)}">⏱ ${esc(T.ui.time)} <b>${S.time}</b>${esc(T.ui.minutes)}</span>`;
  // 誤探索を数える（同じ場所は1回だけ）。2回目で電話のイベント（1回のプレイで1度だけ）
  function addWrong(key) {
    if (!S.wrong.includes(key)) S.wrong.push(key);
  }
  const needRescue = () => !S.called && S.wrong.length >= 2;

  /* ---------------- シーン1〜3：ロビーで相談 → 電話の回想 → SNSの写真 → 依頼開始 ---------------- */
  function start() {
    S = newState();
    U = newUi();
    K.begin({ id: T.meta.scenarioId, finished: () => !!(S && S.finishedAt), dev: openDev }, T.characters);
    logScene("intro");
    K.dialogue(T.intro, callRing, sk({ scene: T.scenes.intro, bg: "lobby", cast: CAST }));
  }
  // 最初の会話（依頼〜電話〜SNSの投稿を見せてもらう）は「会話をスキップ」でミッションへ飛ばせる（Ver.4.6〜。土砂災害編と同じボタン）
  function skipTalk() {
    S.skipped = (S.skipped || []).concat({ what: "talk", at: now() });
    logScene("skip");
    mission();
  }
  const sk = (o) => Object.assign(o, { skip: skipTalk });
  // 会話以外の画面（着信）にも、同じスキップのボタンを出す
  function addSkipButton() {
    const tr = document.querySelector("#screen .top-right");
    if (!tr) return;
    const U2 = K.D.ui;
    tr.insertAdjacentHTML("afterbegin", `<button class="icon-btn skip-btn" data-act="skipTalk">${esc(U2.skipTalk)} ≫</button>`);
    K.actions.skipTalk = () =>
      K.confirmModal({ title: U2.skipTalkTitle, body: `<p>${esc(U2.skipTalkBody)}</p>`, yes: U2.skipYes, no: U2.skipNo, onYes: skipTalk });
  }
  function callCard(C, cls) {
    return `<div class="call-card ringing" role="img" aria-label="${esc(C.caller)}から${esc(C.ringing)}">
        <span class="call-icon" aria-hidden="true">📞</span>
        <p class="call-who">${esc(C.caller)}</p>
        <p class="call-state">${esc(C.ringing)}</p>
      </div>`;
  }
  function callBadge(caller, text, ended, label) {
    return `${label ? `<div class="fb-label">${esc(label)}</div>` : ""}<div class="call-badge ${ended ? "ended" : ""}">📞 ${esc(caller)}　<b>${esc(text)}</b></div>`;
  }
  // 回想：公衆電話から着信 →「電話に出る」→ 通話
  function callRing() {
    logScene("flashback");
    const C = T.call;
    K.render({
      scene: T.scenes.flashback,
      bg: "lobby-dim",
      cls: "flashback",
      body: `<div class="fb-label">${esc(C.label)}</div>${callCard(C)}`,
      footer: `<button class="btn primary big" data-act="go" data-autofocus>${esc(C.answer)}</button>`,
    });
    addSkipButton();
    const o = (text, ended) => sk({ scene: T.scenes.flashback, bg: "lobby-dim", cls: "flashback", cast: CAST, extra: callBadge(C.caller, text, ended, C.label) });
    K.actions.go = () => K.dialogue(C.lines, () => K.dialogue(C.after, afterCall, o(C.ended, true)), o(C.talking));
  }
  function afterCall() {
    logScene("lobby");
    const o = sk({ scene: T.scenes.intro, bg: "lobby", cast: CAST });
    K.dialogue(T.afterCall, () => K.dialogue(T.showPost, mission, Object.assign({}, o, { extra: postPreview() })), o);
  }
  // ワタルさんが見せてくれた画面（写真①の小さな表示）
  function postPreview() {
    return `<div class="ts-post-preview">${storyHead(PHOTOS[0])}<div class="ts-post-photo">${photoSvg(PHOTOS[0])}</div></div>`;
  }
  function mission() {
    const M = T.mission;
    U.viewKey = "mission";
    K.render({
      scene: T.scenes.intro,
      bg: "lobby-dim",
      body: `<div class="mission big ts-mission">
          <span class="mission-tag">${esc(M.tag)}</span>
          <p class="mission-title">${esc(M.title)}</p>
        </div>
        <p class="small ts-note-light">${esc(M.note)}</p>`,
      footer: `<button class="btn primary" data-act="go" data-autofocus>${esc(M.button)}</button>`,
    });
    K.actions.go = () => {
      S.stage = "choose";
      logScene("map");
      U.viewKey = null;
      // はじめてのマップ：範囲を見せるひとこと → すぐSNSの写真へ → 調べ方のひとこと（Ver.4.6〜。会話と同じ画面の下の枠に出す）
      U.mapIntro = true;
      mapView();
      sayOver(T.mapUi.introLead, () => {
        U.mapIntro = false;
        openStory(mapView, 0);
        sayOver(T.mapUi.snsLead);
      });
    };
  }

  // 今の画面の上に、会話と同じ形の枠（心の声）を出す。画面のどこをタッチしても次へ。出ている間はほかの操作はできない
  // who：話す人（省くと心の声）。主人公が声に出して言うときは "me"
  function sayOver(text, done, who) {
    const scr = document.getElementById("screen");
    if (!scr) return done && done();
    const old = scr.querySelector(".ts-voice");
    if (old) old.remove();
    const ch = who && who !== "think" ? K.D.characters[who] || T.characters[who] : null;
    scr.insertAdjacentHTML(
      "beforeend",
      `<div class="ts-voice" role="dialog" aria-label="${esc(text)}"><button class="textbox ${ch ? "" : "think"} ts-voice-box" data-autofocus>
        ${ch ? `<span class="speaker" style="--c:${ch.color}">${esc(ch.name)}</span>` : ""}
        <span class="line">${esc(text)}</span><span class="tap">タップで次へ ▼</span></button></div>`
    );
    const el = scr.querySelector(".ts-voice");
    const btn = el.querySelector("button");
    btn.focus({ preventScroll: true });
    let closed = false;
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      if (closed) return;
      closed = true;
      el.remove();
      if (done) done();
    });
  }

  /* ---------------- 探索画面の共通（やること＋下部ボタン） ---------------- */
  function navFooter(active) {
    return `<div class="nav-row">
        <button class="pill dark ${active === "sns" ? "on" : ""}" data-act="navSns" aria-pressed="${active === "sns"}">${esc(T.ui.sns)}</button>
        <button class="pill dark ${active === "memo" ? "on" : ""}" data-act="navMemo" aria-pressed="${active === "memo"}">${esc(T.ui.memo)}</button>
      </div>`;
  }
  function bindNav() {
    const a = K.actions;
    a.navSns = () => (U.viewKey === "sns" ? backToCurrent() : openStory(U.current));
    a.navMemo = () => (U.viewKey === "memo" ? backToCurrent() : memoView());
  }
  function backToCurrent() {
    U.viewKey = null;
    (U.current || mapView)();
  }
  // 探索の画面を描く（overlay：写真・メモなど、閉じると U.current に戻る画面）
  function exRender(key, body, opts) {
    opts = opts || {};
    const same = U.viewKey === key;
    U.viewKey = key;
    if (!opts.overlay) U.current = opts.self;
    K.render({
      task: taskText(),
      bg: opts.bg || "town-dim",
      cls: "explore ts-explore " + (opts.cls || ""),
      body: opts.raw ? body : `<div class="ex-scroll" data-scroll="ex">${body}</div>${opts.bubble || ""}`,
      footer: navFooter(opts.active),
      keepScroll: same,
    });
    bindNav();
  }
  // 背景の上に出す、場所の名前・探索時間・ひとこと
  function placeTop(name, lead) {
    return `<div class="ts-top"><span class="place-chip">📍 ${esc(name)}</span>${timeChip()}</div>
      ${lead ? `<div class="lobby-lead ts-lead">${K.thinkBubble(lead)}</div>` : ""}`;
  }

  /* ---------------- SNSの写真（ストーリー形式。5枚を自由な順番で） ---------------- */
  function storyHead(p) {
    return `<div class="story-head"><span class="sns-icon" aria-hidden="true">コ</span><span><b>${esc(T.sns.user)}</b><small>${esc(T.sns.handle)}・${esc(p.time)}</small></span><span class="sns-app">${esc(T.sns.app)}</span></div>`;
  }
  function openStory(ret, index) {
    recordOpen("sns");
    U.storyRet = ret || U.current;
    if (index !== undefined) U.story = index;
    U.zoom = false;
    storyView();
  }
  function storyView() {
    const P = T.sns;
    const i = U.story;
    const p = PHOTOS[i];
    recordOpen("sns:" + p.id);
    const bars = PHOTOS.map((x, n) => `<span class="sb ${n < i ? "done" : n === i ? "on" : ""}"></span>`).join("");
    const spots = p.clues
      .map((c) => {
        const got = hasClue(c.id);
        return `<button class="clue-spot ${got ? "got" : ""}" data-act="clue" data-arg="${c.id}" style="left:${c.x}%;top:${c.y}%;width:${c.w}%;height:${c.h}%" aria-label="${esc(c.label)}${got ? "（調べた）" : ""}"><span class="cs-ring" aria-hidden="true"></span>${got ? `<span class="cs-check" aria-hidden="true">✓</span>` : ""}</button>`;
      })
      .join("");
    U.viewKey = "sns";
    K.render({
      noTop: true,
      bg: "dark",
      cls: "story-view",
      body: `<div class="story-bars" aria-hidden="true">${bars}</div>
        <div class="story-top">${storyHead(p)}<span class="story-count">${i + 1} / ${PHOTOS.length}</span>${
          // マップから開いたときは、はっきりした「マップへ」ボタンで戻る（Ver.4.6〜）
          (U.storyRet || mapView) === mapView ? `<button class="ts-to-map" data-act="back">🗺 ${esc(P.toMap)}</button>` : K.closeBtn(P.close)
        }</div>
        <div class="story-stage ${U.zoom ? "zoomed" : ""}" data-scroll="story">
          <div class="story-photo" id="storyPhoto">${photoSvg(p)}${spots}</div>
        </div>
        <p class="story-text">${esc(p.text)}</p>
        <p class="story-hint">👆 ${esc(P.tapHint)}</p>`,
      footer: `<div class="story-nav">
          <button class="btn" data-act="prev" ${i === 0 ? "disabled" : ""} aria-label="前の写真">${esc(P.prev)}</button>
          <button class="btn" data-act="zoom" aria-pressed="${U.zoom}">${esc(U.zoom ? P.zoomOff : P.zoom)}</button>
          <button class="btn" data-act="next" ${i === PHOTOS.length - 1 ? "disabled" : ""} aria-label="次の写真">${esc(P.next)}</button>
        </div>`,
    });
    const a = K.actions;
    a.prev = () => goStory(-1);
    a.next = () => goStory(1);
    a.zoom = () => {
      U.zoom = !U.zoom;
      storyView();
    };
    a.clue = clueView;
    a.back = () => {
      U.viewKey = null;
      (U.storyRet || mapView)();
    };
    bindSwipe(document.getElementById("storyPhoto"));
  }
  function goStory(d) {
    const n = U.story + d;
    if (n < 0 || n >= PHOTOS.length) return;
    U.story = n;
    U.zoom = false;
    storyView();
  }
  // 左右のスワイプで写真を切り替える（拡大中は使わない）
  function bindSwipe(el) {
    if (!el) return;
    let x0 = null;
    let y0 = null;
    el.addEventListener("touchstart", (e) => {
      if (U.zoom || e.touches.length !== 1) return;
      x0 = e.touches[0].clientX;
      y0 = e.touches[0].clientY;
    }, { passive: true });
    el.addEventListener("touchend", (e) => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0;
      const dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) goStory(dx < 0 ? 1 : -1);
    }, { passive: true });
  }
  // 手がかりを拡大して見る → 調査メモに書く
  function clueView(id) {
    const c = T.clues[id];
    const p = PHOTOS.find((x) => x.id === c.photo);
    const spot = p.clues.find((x) => x.id === id);
    const added = addClue(id);
    recordOpen("clue:" + id);
    // 写真①の標識をはじめて見つけたとき：拡大だけ見せて、その画面でワタルさんとの会話になる（説明の注釈は出さない。Ver.4.7〜）
    if (added && S.stage === "choose" && id === T.mapUi.filters.sign.clue) return signTalk(id);
    const toMap = added && S.stage === "choose" && Object.values(T.mapUi.filters).some((f) => f.clue === id);
    let detail = "";
    if (c.sign) detail = signPlates([c.sign], "big", answerHz());
    else if (c.plate) detail = `<div class="ts-plate-big">${plateFigure(c.plate)}</div>`;
    else if (c.guide) detail = `<div class="ts-guide-big">${guideFigure("right")}</div>`;
    U.viewKey = "clue";
    K.render({
      noTop: true,
      bg: "dark",
      cls: "story-view clue-view",
      body: `${K.closeBtn()}
        <div class="clue-sheet">
          <p class="sheet-tag">写真${"①②③④⑤"[c.photo - 1]}</p>
          <h2>${esc(c.title)}</h2>
          <div class="clue-crop">${photoSvg(p, cropBox(spot))}</div>
          ${detail}
          <p class="clue-text">${esc(c.text)}</p>
          ${c.sign || c.guide ? `<p class="small">${esc(T.signNote)}</p>` : ""}
          <p class="clue-memo ${added ? "new" : ""}">📒 ${esc(added ? T.sns.added : T.sns.again)}</p>
        </div>`,
      // マップに使う手がかり：ボタンは出さず、説明を読み終えて下の会話の枠をタッチすると、そのままマップへ戻って反映する
      footer: toMap
        ? `<button class="textbox ts-read-next" data-act="toMap" data-autofocus><span class="line">${esc(T.sns.reflect)}</span><span class="tap">タップで次へ ▼</span></button>`
        : `<button class="btn primary" data-act="back" data-autofocus>写真にもどる</button>`,
    });
    if (added) K.toast(T.sns.added);
    K.actions.back = storyView;
    // マップの照らし合わせに使う手がかりを新しく見つけたら、すぐマップに戻って反映する（Ver.4.6〜）
    K.actions.toMap = () => {
      U.viewKey = null;
      mapView();
    };
  }
  /* ---------- 写真①の標識の会話（Ver.4.7〜）：わかる → 穴埋め／わからない → 説明 → 同じ条件の施設を調べる ---------- */
  function signTalk(id) {
    const ST = T.signTalk;
    const c = T.clues[id];
    const p = PHOTOS.find((x) => x.id === c.photo);
    const spot = p.clues.find((x) => x.id === id);
    const zoom = `<div class="clue-sheet ts-sign-zoom"><p class="sheet-tag">写真${"①②③④⑤"[c.photo - 1]}</p>
        <h2>${esc(c.title)}</h2><div class="clue-crop">${photoSvg(p, cropBox(spot))}</div></div>`;
    const opts = { scene: T.scenes.search, bg: "dark", cls: "ts-talk ts-sign-talk", cast: CAST, extra: zoom };
    S.signTalk = { choice: null, quiz: [] };
    logScene("signTalk");
    U.viewKey = "signTalk";
    K.toast(T.sns.added);
    const common = () =>
      K.dialogue(ST.common, () => {
        U.viewKey = null;
        U.demo = true;
        mapView();
      }, opts);
    const quiz = (n) => {
      if (n >= ST.quiz.length) return K.dialogue(ST.know, common, opts);
      const q = ST.quiz[n];
      pickScreen(q.blank, "me", q.options, (i) => {
        const right = i === q.answer;
        S.signTalk.quiz.push({ q: n, pick: q.options[i], right, at: now() });
        K.dialogue(right ? q.right : q.wrong, () => quiz(n + 1), opts);
      }, opts);
    };
    K.dialogue(ST.ask, () =>
      pickScreen(ST.prompt, "think", ST.choices.map((x) => x.label), (i) => {
        const ch = ST.choices[i];
        S.signTalk.choice = ch.id;
        logScene("signTalk:" + ch.id);
        if (ch.id === "know") return quiz(0);
        K.dialogue(ST.unknown, () => signExplain(zoom, () => K.dialogue(ST.explained, common, opts)), opts);
      }, opts), opts);
  }
  // 会話の中で選ぶ画面（下の枠に問いかけ、その上に選択肢）。who：枠の話し手（think は心の声）
  function pickScreen(prompt, who, labels, onPick, opts) {
    const ch = who !== "think" ? K.D.characters[who] || T.characters[who] : null;
    K.render({
      scene: opts.scene,
      bg: opts.bg,
      cls: "talk-screen choice-screen " + (opts.cls || ""),
      body: `${opts.extra ? `<div class="talk-extra">${opts.extra}</div>` : ""}<div class="cast">${(opts.cast || []).map((w) => K.portrait(w, false)).join("")}</div>`,
      footer: `<div class="choice-list" role="group" aria-label="${esc(prompt)}">
          ${labels.map((l, i) => `<button class="btn choice-btn" data-act="pick" data-arg="${i}"${i === 0 ? " data-autofocus" : ""}>${esc(l)}</button>`).join("")}
        </div>
        <div class="textbox ${ch ? "" : "think"} choice-prompt">${ch ? `<span class="speaker" style="--c:${ch.color}">${esc(ch.name)}</span>` : ""}<span class="line">${esc(prompt)}</span></div>`,
    });
    K.actions.pick = (i) => onPick(Number(i));
  }
  // 「わからない」：調べて読む防災標識の説明
  function signExplain(zoom, done) {
    const ST = T.signTalk;
    recordOpen("signExplain");
    K.render({
      noTop: true,
      bg: "dark",
      cls: "story-view clue-view ts-sign-explain",
      body: `<div class="clue-sheet">
          <p class="sheet-tag">${esc(ST.explainTag)}</p>
          ${signPlates(["area"], "big", answerHz())}
          ${ST.explain.map((t) => `<p class="clue-text">${esc(t)}</p>`).join("")}
          <p class="small">${esc(T.signNote)}</p>
        </div>`,
      footer: `<button class="btn primary" data-act="explained" data-autofocus>${esc(ST.explainNext)}</button>`,
    });
    K.actions.explained = done;
  }

  // 手がかりのまわりを切り出す範囲（写真は 360×640）
  function cropBox(c) {
    const cx = ((c.x + c.w / 2) / 100) * 360;
    const cy = ((c.y + c.h / 2) / 100) * 640;
    const w = Math.max((c.w / 100) * 360 * 1.5, 150);
    const h = Math.max(w * 0.75, (c.h / 100) * 640 * 1.15); // 縦長の手がかり（標識など）は全体が入る高さに
    return `${(cx - w / 2).toFixed(1)} ${(cy - h / 2).toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`;
  }

  /* ---------------- 調査メモ（SNSの写真・調べた場所・防災の知識） ---------------- */
  function memoContent() {
    const M = T.memo;
    const tab = U.memoTab;
    const empty = `<p class="memo-empty">${esc(M.empty)}</p>`;
    let html = "";
    if (tab === "photo") {
      const all = Object.keys(T.clues);
      const got = all.filter(hasClue);
      html = `<button class="btn ts-memo-open" data-act="openSns">📱 ${esc(M.open)}</button>
        <p class="memo-sub">${esc(fill(M.found, { n: got.length, all: all.length }))}</p>
        ${got.length ? `<ul class="memo-ul">${got.map((id) => `<li>${esc(T.clues[id].memo)}</li>`).join("")}</ul>` : empty}`;
    } else if (tab === "town") {
      const items = [
        ...S.visits.map((v) => `<li>${esc(T.facilities[v.fac].name)}：${esc(v.right ? M.visitRight : M.visitWrong)}</li>`),
        ...S.roads.map((r) => `<li>${esc(T.fork.names[r.road])}：${esc(r.right ? M.visitRight : M.visitWrong)}</li>`),
      ];
      html = items.length ? `<ul class="memo-ul">${items.join("")}</ul>` : empty;
    } else {
      html = S.know.length ? `<ul class="memo-ul">${S.know.map((id) => `<li>${esc(T.knowledge[id])}</li>`).join("")}</ul>` : empty;
    }
    return K.notebook(M.tabs, tab, `<p class="memo-goal">🎯 ${esc(taskText())}</p>${html}`);
  }
  function memoView() {
    recordOpen("memo");
    exRender("memo", `${K.closeBtn()}${memoContent()}`, { overlay: true, active: "memo", cls: "memo-view" });
    K.actions.memoTab = (t) => {
      U.memoTab = t;
      memoView();
    };
    K.actions.openSns = () => openStory(memoView);
    K.actions.back = backToCurrent;
  }

  /* ---------------- 施設マップ（駅の南。施設を選ぶ） ---------------- */
  // 写真の手がかりと照らし合わせて、条件に合わない理由を返す（見つけた手がかりだけ使う）
  function misses(k) {
    const f = T.facilities[k];
    const F = T.mapUi.filters;
    const out = [];
    const sameHz = f.emergency.length === T.match.hazards.length && T.match.hazards.every((h) => f.emergency.includes(h));
    if (hasClue(F.sign.clue) && !(f.signs.includes("area") && sameHz)) out.push(F.sign.miss);
    if (hasClue(F.elev.clue) && f.elevation !== T.match.elevation) out.push(F.elev.miss);
    return out;
  }
  function visitOf(k) {
    return S.visits.find((v) => v.fac === k);
  }
  // 施設の防災標識（と「施設の種類」の（津波避難ビル）などの注記）は、写真の標識（p1_sign）を調べてから見られる（Ver.4.6〜）
  const signsKnown = () => hasClue(T.mapUi.filters.sign.clue);
  // 施設の一覧と照らし合わせは、写真の手がかりを1つ見つけてから出す（Ver.4.6〜）
  const listShown = () => Object.values(T.mapUi.filters).some((f) => hasClue(f.clue));
  function facCard(k) {
    const M = T.mapUi;
    const L = M.labels;
    const f = T.facilities[k];
    const v = visitOf(k);
    const ms = misses(k);
    return `<div class="fac-card ts-fac-card" aria-live="polite">
        <p class="fac-name">${esc(f.name)}${v ? `<span class="visit-tag on">${esc(M.visited)}</span>` : ""}</p>
        ${ms.length ? `<p class="miss-tags">${ms.map((m) => `<span class="miss">${esc(m)}</span>`).join("")}</p>` : ""}
        <dl>
          <dt>${esc(L.area)}</dt><dd>${esc(f.area)}</dd>
          <dt>${esc(L.type)}</dt><dd>${esc(signsKnown() ? f.type : f.type.replace(/（[^）]*）/g, ""))}</dd>
          <dt>${esc(L.shelter)}</dt><dd>${esc(f.shelter ? L.yes : L.no)}</dd>
          <dt>${esc(L.emergency)}</dt><dd>${esc(f.emergency.length ? L.yes : L.no)}${f.emergency.length ? `<br><span class="hz-list">${esc(L.hazards)}：</span>${hzTable(f.emergency)}` : ""}</dd>
          <dt>${esc(L.elevation)}</dt><dd>約${f.elevation}m</dd>
          ${signsKnown() ? `<dt>${esc(L.signs)}</dt><dd>${f.signs.length ? signPlates(f.signs, "mini") + " " + f.signs.map((s) => esc(signLabel(s, f.emergency))).join("・") : "－"}</dd>` : ""}
        </dl>
        ${v ? `<p class="small">${esc(v.right ? T.memo.visitRight : T.memo.visitWrong)}</p>` : ""}
        <button class="btn primary ts-go" data-act="go">${esc(M.go)}<small>（${esc(fill(M.cost, { n: T.timeCost.facility }))}）</small></button>
      </div>`;
  }
  const signMatch = (f) => f.signs.includes("area") && f.emergency.length === T.match.hazards.length && T.match.hazards.every((h) => f.emergency.includes(h));
  const matchCount = () => FAC.filter((k) => !misses(k).length).length;
  // 照らし合わせの欄。写真①の標識は「指定緊急避難場所 → 対応する災害」の2段で絞り込む（Ver.4.7〜。demo のときはアニメーション）
  function filterBox(demo) {
    const M = T.mapUi;
    const D2 = M.demo;
    const on = Object.values(M.filters).filter((f) => hasClue(f.clue));
    if (!on.length) return `<p class="ts-filter none">${esc(M.filterNone)}</p>`;
    const n1 = FAC.filter((k) => T.facilities[k].emergency.length).length;
    const n2 = FAC.filter((k) => signMatch(T.facilities[k])).length;
    const cnt = (n) => `<span class="tf-n">${esc(fill(D2.count, { n }))}</span>`;
    const sign = hasClue(M.filters.sign.clue)
      ? `<div class="tf-steps">
          <p class="tf-step s1"><span class="tf-check">✔</span><span class="tf-l">${esc(D2.step1)}</span>${cnt(n1)}</p>
          <div class="tf-step s2"><p><span class="tf-check">✔</span><span class="tf-l">${esc(D2.step2)}</span>${cnt(n2)}</p>${hzTable(T.match.hazards)}</div>
        </div>`
      : "";
    const chips = on.filter((f) => f !== M.filters.sign).map((f) => `<span class="tf-chip">✔ ${esc(f.label)}</span>`).join("");
    return `<div class="ts-filter ${demo ? "ts-demo" : ""}"><p class="tf-title">${esc(sign ? D2.title : M.filterTitle)}</p>${sign}${chips}</div>`;
  }
  // 絞り込みの動きのあいだはほかの操作を止め、終わったら（またはタッチしたら）ひとこと
  function afterDemo(ms, text) {
    const scr = document.getElementById("screen");
    scr.insertAdjacentHTML("beforeend", `<div class="ts-block" aria-hidden="true"></div>`);
    const blk = scr.querySelector(".ts-block");
    let done = false;
    const fin = () => {
      if (done) return;
      done = true;
      clearTimeout(t);
      if (blk.isConnected) blk.remove();
      if (U.viewKey === "map" && blk.ownerDocument.contains(scr)) sayOver(text, null, "me");
    };
    const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setTimeout(fin, reduce ? 0 : ms);
    blk.addEventListener("click", fin);
  }
  function mapView() {
    S.place = "map";
    const M = T.mapUi;
    const demo = !!U.demo;
    U.demo = false;
    // 新しく使えるようになった条件だけ、候補が薄くなる動きを見せる
    const fresh = Object.entries(M.filters).filter(([key, f]) => hasClue(f.clue) && !U.dimShown[key]);
    const animate = fresh.length > 0 && U.viewKey !== "map";
    fresh.forEach(([key]) => (U.dimShown[key] = true));
    const list = FAC.map((k) => {
      const f = T.facilities[k];
      const ms = misses(k);
      const v = visitOf(k);
      return `<button class="ts-fac ${ms.length ? "dim" : "match"} ${animate && ms.length ? "dim-new" : ""} ${U.mapSel === k ? "sel" : ""}" data-act="sel" data-arg="${k}" aria-pressed="${U.mapSel === k}">
          <span class="tsf-name">${esc(f.name)}</span>
           <span class="tsf-sub">${esc(f.area)}${signsKnown() && f.signs.length ? " " + signPlates(f.signs, "mini") : ""}</span>
          ${v ? `<span class="visit-tag on">${esc(M.visited)}</span>` : ""}
        </button>`;
    }).join("");
    exRender(
      "map",
      `<div class="map-sheet ts-map-sheet">
         <div class="ts-map-head"><p class="map-title">${esc(M.title)}</p>${timeChip()}</div>
         ${U.mapIntro ? "" : K.thinkBubble(M.lead)}
         <div class="map-box">${townMap(animate)}</div>
         <p class="small">${esc(M.range)}${esc(M.rangeNote)}</p>
         ${listShown() ? `${filterBox(demo)}
         <div class="ts-fac-list" role="group" aria-label="施設">${list}</div>` : ""}
         ${U.mapSel ? facCard(U.mapSel) : `<p class="pt-info">${esc(M.hint)}</p>`}
         <p class="small">${esc(M.note)}</p>
       </div>`,
      { self: mapView, cls: "map-view" + (U.mapIntro ? " ts-map-intro" : "") + (demo ? " ts-demo-sheet" : "") }
    );
    // 絞り込んだ結果のひとこと（写真①の標識のアニメーションのあと。または候補が1つになったとき。1つになったときは1回だけ）
    const n = matchCount();
    const sayOne = n === 1 && !U.oneShown;
    if (demo || (animate && sayOne)) {
      if (n === 1) U.oneShown = true;
      if (demo) {
        const box = document.querySelector("#screen .ts-filter");
        if (box) box.scrollIntoView({ block: "start" });
      }
      afterDemo(demo ? 3600 : 1500, n === 1 ? M.demo.one : fill(M.demo.some, { n }));
    }
    const a = K.actions;
    a.sel = (k) => {
      U.mapSel = k;
      recordOpen("map:" + k);
      const f = T.facilities[k];
      addKnow(["def_shelter", "def_emergency"]);
      if (signsKnown() && f.signs.includes("area")) addKnow(["def_evac"]);
      if (signsKnown() && f.signs.includes("tsunamiBldg")) addKnow(["def_bldg"]);
      mapView();
    };
    a.go = () => U.mapSel && goFacility(U.mapSel);
    a.back = null;
  }

  /* ---------------- 施設の近くへ移動 ---------------- */
  function goFacility(k) {
    const f = T.facilities[k];
    const right = k === T.answer;
    S.time += T.timeCost.facility;
    S.place = k;
    S.visits.push({ fac: k, right, at: now() });
    logScene("fac:" + k);
    U.viewKey = null;
    setScene("ts-fac-" + k, sceneArt("fac", k), []);
    const A = T.arrive;
    const look = fill(A.look, { signs: f.signs.length ? f.signs.map((s) => signLabel(s, f.emergency)).join("・") : A.noSign, plate: f.plate });
    const extra = `${placeTop(f.name, "")}${compareGrid([1, 2], "fac", k)}<p class="ts-look">${esc(fill(A.lead, { name: f.name }))}${esc(look)}</p>`;
    if (right) {
      return K.dialogue(A.right, () => K.transition(A.toFork, forkStart), talkOpts(extra));
    }
    addWrong("fac:" + k);
    K.dialogue(A.wrong, () => (needRescue() ? rescue() : mapView()), talkOpts(extra));
  }
  // 写真と現地を並べて見比べる（which：写真の番号の配列）
  function compareGrid(which, key, k) {
    const cells = which
      .map((n) => {
        const p = PHOTOS[n - 1];
        const box = cropBox(p.clues[0]); // 写真の一番大事な手がかりのまわり
        return `<figure><figcaption>📷 写真${"①②③④⑤"[n - 1]}</figcaption>${photoSvg(p, box)}</figure>`;
      })
      .join("");
    return `<div class="compare-grid ts-compare cols-${which.length + 1}">${cells}<figure><figcaption>📍 ${esc(T.ui.hereLabel)}</figcaption>${sceneCrop(key, k)}</figure></div>`;
  }

  /* ---------------- 分かれ道（2択） ---------------- */
  function forkStart() {
    S.stage = "fork";
    logScene("fork");
    forkView();
  }
  // 分かれ道：まわりの地図で道を選ぶ（Ver.4.7〜。現地の景色や誘導標識は出さない）
  function forkView() {
    const Fk = T.fork;
    S.place = "fork";
    setScene("ts-fork-map", "", []);
    const tried = (id) => S.roads.some((r) => r.road === id);
    const btn = (id) =>
      `<button class="btn ts-road-btn ${tried(id) ? "tried" : ""}" data-act="hot" data-arg="${id}">${esc(fill(Fk.go, { road: Fk.names[id] }))}${tried(id) ? `<span class="visit-tag on">${esc(T.mapUi.visited)}</span>` : ""}</button>`;
    exRender(
      "fork",
      `<div class="map-sheet ts-map-sheet ts-fork-sheet">
         <div class="ts-map-head"><p class="map-title">${esc(Fk.name)}</p>${timeChip()}</div>
         ${K.thinkBubble(Fk.lead)}
         <div class="map-box">${forkMap()}</div>
         <p class="small">${esc(Fk.note)}</p>
         <p class="pt-info">${esc(Fk.hint)}</p>
         <div class="ts-road-btns">${btn("straight")}${btn("tower")}</div>
         <div class="ts-fork-photos">${photoButtons([3, 4])}</div>
       </div>`,
      { self: forkView, cls: "map-view ts-fork-view" }
    );
    const a = K.actions;
    a.hot = (id) =>
      K.confirmModal({
        title: Fk.confirm,
        body: `<p class="confirm-pick">${esc(Fk.names[id])}</p>`,
        yes: Fk.yes,
        no: Fk.no,
        onYes: () => chooseRoad(id),
      });
    a.photoN = (n) => openStory(forkView, Number(n) - 1);
    a.back = null;
  }
  // 分かれ道のまわりの地図（340×380。道A・道B・津波避難タワー。標識の場所は出さない）
  function forkMap() {
    const Fk = T.fork;
    const M = Fk.map;
    const road = (id, m) =>
      `<g class="ts-road tap" data-act="hot" data-arg="${id}" role="button" tabindex="0" aria-label="${esc(Fk.names[id])}">
        <path class="hit" d="${m.d}"/><path class="rd" d="${m.d}"/>
        <g class="rd-label"><rect x="${m.label.x - 22}" y="${m.label.y - 14}" width="44" height="24" rx="12"/><text x="${m.label.x}" y="${m.label.y + 3}" text-anchor="middle">${esc(Fk.names[id])}</text></g></g>`;
    const h = M.here;
    const t = M.tower;
    return `<svg class="map-svg ts-fork-map" viewBox="0 0 340 380" role="img" aria-label="${esc(Fk.mapTitle)}（架空の模式図）">
      <rect width="340" height="380" fill="#d9e2cf"/>
      <path class="rd side" d="${M.branchA}"/><path class="rd side" d="${M.branchB}"/>
      ${road("straight", M.straight)}${road("tower", M.tower_road)}
      <g class="ts-tower-pin"><circle cx="${t.x}" cy="${t.y}" r="22"/><path d="M${t.x - 9} ${t.y + 12} L${t.x} ${t.y - 13} L${t.x + 9} ${t.y + 12} M${t.x - 6} ${t.y + 3} H${t.x + 6} M${t.x - 4} ${t.y - 4} H${t.x + 4}" stroke="#fff" stroke-width="2.5" fill="none"/>
        <text x="${t.x}" y="${t.y + 40}" text-anchor="middle">${esc(Fk.towerName)}</text></g>
      <g class="ts-here"><circle cx="${h.x}" cy="${h.y}" r="13"/><circle cx="${h.x}" cy="${h.y}" r="5" fill="#fff"/>
        <text x="${h.x}" y="${h.y - 20}" text-anchor="middle">${esc(Fk.here)}</text></g>
    </svg>`;
  }
  // 背景の上の「写真③を見る」などのボタン
  function photoButtons(nums) {
    return `<div class="ts-photo-btns">${nums.map((n) => `<button class="hot phone-hot" data-act="photoN" data-arg="${n}"><span class="hot-ring" aria-hidden="true"></span><span class="hot-label">📷 写真${"①②③④⑤"[n - 1]}</span></button>`).join("")}</div>`;
  }
  function chooseRoad(id) {
    const right = id === "straight";
    S.time += T.timeCost.road;
    S.roads.push({ road: id, right, at: now() });
    S.place = id;
    logScene("road:" + id);
    U.viewKey = null;
    setScene("ts-" + id, sceneArt(id), []);
    const extra = `${placeTop(right ? T.straight.name : T.tower.name, "")}${compareGrid([4], id)}`;
    if (right) {
      return K.dialogue(T.straight.right, () => K.transition(T.straight.toBench, toGreenway), talkOpts(extra));
    }
    addWrong("road:tower");
    K.dialogue(T.tower.wrong, () => (needRescue() ? rescue() : K.transition(T.tower.back, forkView)), talkOpts(extra));
  }

  /* ---------------- 浜通り緑道（写真⑤のベンチを探す） ---------------- */
  // 浜通り緑道に着いたら、そのままコウキを見つけて再会（Ver.4.7〜。ベンチを探す謎解きはなくした。写真⑤は「座って待っているのかな」と思わせるだけ）
  function toGreenway() {
    S.stage = "bench";
    S.place = "bench";
    logScene("bench");
    foundKoki();
  }

  /* ---------------- 2回間違えたとき：コウキから電話（救済） ---------------- */
  function rescue() {
    const R = T.rescue;
    S.called = true;
    logScene("rescue");
    U.viewKey = null;
    K.dialogue(
      [["sys", "（着信音）"], ["wataru", R.ring]],
      () => {
        K.render({
          scene: T.scenes.call,
          bg: "town-dim",
          body: callCard(R),
          footer: `<button class="btn primary big" data-act="go" data-autofocus>${esc(R.answer)}</button>`,
        });
        K.actions.go = () =>
          K.dialogue(
            R.lines,
            () => {
              K.render({
                scene: T.scenes.call,
                bg: "town-dim",
                body: `<div class="mission big ts-mission"><span class="mission-tag">依頼更新</span><p class="mission-title">${esc(T.tasks.called)}</p></div>`,
                footer: `<button class="btn primary" data-act="go" data-autofocus>${esc(R.go)}</button>`,
              });
              K.actions.go = () =>
                K.transition(R.move, () => {
                  S.time += T.timeCost.move;
                  toGreenway();
                });
            },
            { scene: T.scenes.call, bg: "town-dim", cast: CAST, extra: callBadge(R.caller, T.call.talking) }
          );
      },
      talkOpts()
    );
  }

  /* ---------------- 再会 → エンディング → 口コミ → 振り返り ---------------- */
  function foundKoki() {
    S.found = true;
    S.stage = "met";
    S.ending = S.called ? "normal" : "good";
    logScene("found");
    U.viewKey = null;
    setScene("ts-bench-koki", sceneArt("bench", true), []);
    const lines = [...T.found, ...(S.ending === "good" ? T.reunionGood : T.reunionNormal)];
    K.dialogue(lines, endCard, { scene: T.scenes.ending, bg: "town", cast: ["wataru", "koki"] });
  }
  function endCard() {
    const E = T.endings;
    const e = E[S.ending];
    K.render({
      scene: T.scenes.ending,
      bg: "town",
      body: `<div class="end-card ${S.ending}"><div class="end-badge">${esc(e.badge)}</div><h1>『${esc(E.title)}』</h1><p>${esc(e.text)}</p>
        <p class="end-time">⏱ ${esc(fill(E.time, { n: S.time }))}</p></div>`,
      footer: `<button class="btn primary big" data-act="go" data-autofocus>${esc(E.toReflection)}</button>`,
    });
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
    const all = Object.keys(T.clues);
    K.render({
      scene: T.scenes.reflection,
      bg: "paper",
      body: `
        <h2 class="reflect-title">${esc(R.title)}</h2>
        <section class="reflect yours">
          <h3>${esc(R.yourTitle)}</h3>
          <ul class="yours-list">${all.map((id) => `<li class="${hasClue(id) ? "done" : ""}">${hasClue(id) ? "✔" : "－"} ${esc(T.clues[id].memo)}</li>`).join("")}</ul>
        </section>
        ${R.sections
          .map((s) => {
            let fig = "";
            if (s.visual) fig = signPlates(s.visual, s.hz ? "big" : "pair", s.hz ? answerHz() : null);
            else if (s.plate) fig = `<div class="ts-plate-big small">${plateFigure(s.plate)}</div>`;
            else if (s.guide) fig = `<div class="ts-guide-big small">${guideFigure("right")}</div>`;
            return `<section class="reflect"><h3>${esc(s.head)}</h3>${fig}${s.body.map((p) => `<p>${esc(p)}</p>`).join("")}</section>`;
          })
          .join("")}
        <section class="reflect"><h3>${esc(R.linksTitle)}</h3>
          <ul class="ts-links">${R.links.map((l) => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.label)}</a></li>`).join("")}</ul>
        </section>
        <p class="small">${esc(T.signNote)}</p>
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

  /* =========================================================
   * 絵（すべて仮素材。画像を置くと差し替わる。標識・海抜表示・誘導標識はゲームの絵を重ねる）
   * ========================================================= */
  const GREEN = "#00975a";
  const BGD = T.backgrounds;
  // 画像があるか確かめる（起動時。置いていない画像は仮の絵のまま）
  PHOTOS.forEach((p) => K.probeImage(p.image));
  ["fork", "straight", "tower", "bench"].forEach((k) => K.probeImage(BGD.dir + BGD[k].file));
  FAC.forEach((k) => K.probeImage(BGD.dir + "fac-" + k + ".jpg"));

  /* ---------- 標識の図記号（JIS Z 8210 を参考にした簡略化したイメージ） ---------- */
  function runner(x, y, s) {
    return `<g transform="translate(${x} ${y}) scale(${s})" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" fill="none">
      <circle cx="6" cy="-31" r="7.5" fill="#fff" stroke="none"/>
      <path d="M3 -20 L-4 4"/><path d="M1 -16 L14 -22 M1 -16 L-12 -6"/><path d="M-4 4 L9 14 L7 28 M-4 4 L-14 17 L-27 17"/></g>`;
  }
  const WAVE = `<path d="M6 92 C4 70 18 54 37 56 C48 57 53 64 51 71 C47 64 37 64 33 72 C30 80 34 87 41 89 L42 92 Z" fill="#fff"/>`;
  function pictoInner(kind) {
    const bg = `<rect width="100" height="100" rx="3" fill="${GREEN}"/>`;
    if (kind === "shelter") {
      // 屋根のある建物の枠と、その中へ入っていく人
      return `${bg}<path d="M9 50 L50 13 L91 50" stroke="#fff" stroke-width="8" fill="none" stroke-linejoin="miter"/>
        <path d="M21 41 V90 M79 41 V90" stroke="#fff" stroke-width="8"/>${runner(52, 62, 0.78)}`;
    }
    if (kind === "tsunamiBldg") {
      // 津波（左下の波）と、建物の中の階段を上る人
      return `${bg}${WAVE}<path d="M50 92 V14 H92 V92" stroke="#fff" stroke-width="6" fill="none"/>
        <path d="M56 86 H64 V74 H72 V62 H80 V50 H88" stroke="#fff" stroke-width="5" fill="none"/>${runner(72, 44, 0.5)}`;
    }
    if (kind === "area") {
      // 避難場所：広い場所（だ円）へ駆けこむ人
      return `${bg}<ellipse cx="50" cy="80" rx="38" ry="11" fill="#fff"/>${runner(50, 60, 0.8)}`;
    }
    // 津波（左下の波）と、高台（右の斜面）へ駆け上がる人
    return `${bg}<path d="M34 92 L93 32 V92 Z" fill="#fff"/>${WAVE}${runner(58, 52, 0.56)}`;
  }
  // 災害の種類の図記号（黒地に白。JIS Z 9098 を参考にした簡略化したイメージ。100×100）
  function hzIcon(id) {
    const bg = `<rect width="100" height="100" rx="3" fill="#1d1d1d"/>`;
    const W = `fill="#fff"`;
    const L = `stroke="#fff" fill="none" stroke-linecap="round"`;
    if (id === "debris")
      return `${bg}<path d="M8 14 L92 90 H8 Z" ${W}/><circle cx="26" cy="62" r="8" fill="#1d1d1d"/><circle cx="44" cy="76" r="7" fill="#1d1d1d"/><circle cx="20" cy="82" r="5" fill="#1d1d1d"/>`;
    if (id === "slope")
      return `${bg}<path d="M14 10 H40 V90 H14 Z" ${W}/><path d="M40 90 H92" ${L} stroke-width="6"/><circle cx="56" cy="40" r="7" ${W}/><circle cx="66" cy="60" r="6" ${W}/><circle cx="58" cy="78" r="8" ${W}/>`;
    if (id === "flood")
      return `${bg}${[30, 52, 74].map((y) => `<path d="M10 ${y} q10 -10 20 0 t20 0 t20 0 t20 0" ${L} stroke-width="7"/>`).join("")}`;
    if (id === "fire")
      return `${bg}<path d="M14 90 V56 L34 42 L54 56 V90 Z" ${W}/><path d="M60 90 C48 74 60 62 62 46 C70 56 72 40 70 26 C86 40 94 60 88 78 C84 88 74 92 60 90 Z" ${W}/>`;
    // 高潮・津波：大きな波
    return `${bg}<path d="M6 90 C2 56 30 26 62 30 C80 32 92 44 88 58 C80 46 62 46 56 60 C52 72 58 82 70 86 L72 90 Z" ${W}/>`;
  }
  // 避難場所の標識の「対応する災害」の表（○：使える、×：使えない）
  function hzTable(hz) {
    return `<span class="hz-table">${T.hazards
      .map((h) => `<span class="hz-cell"><svg viewBox="0 0 100 100" aria-hidden="true">${hzIcon(h.id)}</svg><small>${esc(h.name)}</small><b class="${hz.includes(h.id) ? "ok" : "ng"}">${hz.includes(h.id) ? "○" : "×"}</b></span>`)
      .join("")}</span>`;
  }
  const hzLabel = (hz) => T.hazards.map((h) => `${h.name}${hz.includes(h.id) ? "○" : "×"}`).join("・");
  // 標識の名前（避難場所は、×の災害も添える）
  function signLabel(kind, hz) {
    const s = T.signs[kind];
    if (kind !== "area") return s.name;
    const ng = T.hazards.filter((h) => !hz.includes(h.id)).map((h) => h.name);
    return `${s.name}（${ng.length ? ng.join("・") + "は×" : "すべて○"}）`;
  }
  function signFigure(kind, small, hz) {
    const s = T.signs[kind];
    const table = kind === "area" && hz ? hzTable(hz) : "";
    return `<figure class="ts-sign ${small ? "small" : ""} ${table ? "with-hz" : ""}" role="img" aria-label="${esc(s.name)}の標識（${esc(s.desc)}${hz && kind === "area" ? "。" + esc(hzLabel(hz)) : ""}）">
        <span class="ts-sign-main"><svg viewBox="0 0 100 100" aria-hidden="true">${pictoInner(kind)}</svg>
        <figcaption><b>${esc(s.name)}</b><small>${esc(s.en)}</small></figcaption></span>${table}
      </figure>`;
  }
  // hz：避難場所の標識に付ける「対応する災害」（省くと表なし）
  function signPlates(kinds, size, hz) {
    return `<span class="ts-signs ${size || ""}">${kinds.map((s) => signFigure(s, false, size === "mini" ? null : hz)).join("")}</span>`;
  }
  const answerHz = () => T.facilities[T.answer].emergency;
  // 景色の中の小さな標識（図記号＋名称の帯。小さいので文字は読めない）
  // 避難場所（area）は、図記号の下に災害の種類の図記号と○×を並べる（hz）
  function signInScene(kind, x, y, w, hz) {
    if (kind === "area" && hz) {
      const cells = T.hazards
        .map((h, i) => {
          const cx = i * 20;
          const ok = hz.includes(h.id);
          return `<g transform="translate(${cx + 1} 104) scale(.18)">${hzIcon(h.id)}</g>
            <text x="${cx + 10}" y="137" text-anchor="middle" font-size="15" font-weight="bold" fill="${ok ? "#1d1d1d" : "#c0392b"}">${ok ? "○" : "×"}</text>`;
        })
        .join("");
      return `<g transform="translate(${x} ${y}) scale(${w / 100})">
        <rect x="-5" y="-5" width="110" height="150" rx="5" fill="#fff" stroke="#bbb" stroke-width="2"/>
        ${pictoInner(kind)}${cells}</g>`;
    }
    return `<g transform="translate(${x} ${y}) scale(${w / 100})">
      <rect x="-5" y="-5" width="110" height="140" rx="5" fill="#fff" stroke="#bbb" stroke-width="2"/>
      ${pictoInner(kind)}<rect y="102" width="100" height="26" fill="${GREEN}"/><rect x="18" y="112" width="64" height="6" rx="3" fill="#fff" opacity=".85"/></g>`;
  }
  // 海抜表示（その地点の地面の高さ）。景色の中と、拡大表示で共通
  function plateInner(value) {
    return `<rect width="100" height="136" rx="6" fill="#fff" stroke="#1f5fa8" stroke-width="4"/>
      <rect x="2" y="2" width="96" height="34" rx="4" fill="#1f5fa8"/>
      <text x="50" y="27" text-anchor="middle" font-size="22" font-weight="bold" fill="#fff">海抜</text>
      <text x="50" y="86" text-anchor="middle" font-size="40" font-weight="bold" fill="#1f5fa8">${esc(value)}</text>
      <text x="50" y="114" text-anchor="middle" font-size="20" font-weight="bold" fill="#1f5fa8">m</text>
      <text x="50" y="130" text-anchor="middle" font-size="9" fill="#1f5fa8">Above Sea Level</text>`;
  }
  function plateFigure(value) {
    return `<svg viewBox="-4 -4 108 144" role="img" aria-label="海抜 ${esc(value)}m の表示"><g>${plateInner(value)}</g></svg>`;
  }
  function plateInScene(value, x, y, w) {
    return `<g transform="translate(${x} ${y}) scale(${w / 100})">${plateInner(value)}</g>`;
  }
  // 津波避難タワーへの誘導標識（図記号＋名称＋矢印＋距離）。dir：right / up
  function guideInner(dir) {
    const G = T.guideSign;
    const arrow =
      dir === "up"
        ? `<path d="M226 70 V30 M212 44 L226 28 L240 44" stroke="#fff" stroke-width="9" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
        : `<path d="M204 50 H244 M230 36 L246 50 L230 64" stroke="#fff" stroke-width="9" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
    return `<rect width="260" height="100" rx="6" fill="${GREEN}"/>
      <g transform="translate(8 8) scale(.84)"><rect x="-3" y="-3" width="106" height="106" rx="4" fill="#fff"/>${pictoInner("tsunami")}</g>
      <text x="150" y="44" text-anchor="middle" font-size="20" font-weight="bold" fill="#fff" textLength="${Math.min(100, G.name.length * 20)}" lengthAdjust="spacingAndGlyphs">${esc(G.name)}</text>
      <text x="150" y="62" text-anchor="middle" font-size="10" fill="#fff" textLength="${Math.min(100, G.en.length * 5.5)}" lengthAdjust="spacingAndGlyphs">${esc(G.en)}</text>
      <text x="148" y="88" text-anchor="middle" font-size="18" font-weight="bold" fill="#fff">${esc(dir === "up" ? "150m" : G.dist)}</text>${arrow}`;
  }
  function guideFigure(dir) {
    return `<svg viewBox="-4 -4 268 108" role="img" aria-label="${esc(T.guideSign.name)}への誘導標識（矢印は${dir === "up" ? "まっすぐ" : "右"}）">${guideInner(dir)}</svg>`;
  }
  function guideInScene(dir, x, y, w) {
    return `<g transform="translate(${x} ${y}) scale(${w / 260})">${guideInner(dir)}</g>`;
  }
  // 猫（茶色と白）。pose：sit / walk（うしろ姿）/ run / lie
  function cat(x, y, s, pose) {
    const c = "#c8873f";
    const d = "#8a5426";
    let g;
    if (pose === "walk") {
      g = `<ellipse cx="0" cy="-14" rx="11" ry="14" fill="${c}"/><circle cx="0" cy="-32" r="9" fill="${c}"/><path d="M-8 -36 L-6 -46 L-1 -38 Z M8 -36 L6 -46 L1 -38 Z" fill="${c}"/>
        <path d="M-6 -22 h12 M-7 -14 h14 M-6 -6 h12" stroke="${d}" stroke-width="2"/><path d="M0 0 Q14 4 12 -16" stroke="${c}" stroke-width="5" fill="none" stroke-linecap="round"/>`;
    } else if (pose === "run") {
      g = `<ellipse cx="0" cy="-12" rx="20" ry="9" fill="${c}"/><circle cx="20" cy="-20" r="8" fill="${c}"/><path d="M16 -26 L18 -34 L22 -27 Z M22 -26 L26 -33 L27 -24 Z" fill="${c}"/>
        <path d="M-16 -6 L-26 2 M-8 -4 L-4 6 M8 -4 L14 6 M14 -6 L24 0" stroke="${c}" stroke-width="5" stroke-linecap="round"/><path d="M-20 -14 Q-34 -24 -30 -34" stroke="${c}" stroke-width="5" fill="none" stroke-linecap="round"/>
        <path d="M-8 -18 v10 M0 -20 v10 M8 -19 v9" stroke="${d}" stroke-width="2"/>`;
    } else if (pose === "lie") {
      g = `<ellipse cx="0" cy="-8" rx="22" ry="9" fill="${c}"/><circle cx="20" cy="-14" r="8" fill="${c}"/><path d="M15 -20 L17 -28 L21 -21 Z M22 -20 L26 -27 L27 -18 Z" fill="${c}"/>
        <path d="M-8 -15 v10 M0 -16 v10 M8 -15 v9" stroke="${d}" stroke-width="2"/><path d="M-20 -6 Q-30 0 -22 4" stroke="${c}" stroke-width="5" fill="none" stroke-linecap="round"/>`;
    } else {
      g = `<path d="M-12 0 Q-14 -22 0 -26 Q14 -22 12 0 Z" fill="${c}"/><circle cx="0" cy="-32" r="10" fill="${c}"/><path d="M-9 -36 L-7 -47 L-2 -39 Z M9 -36 L7 -47 L2 -39 Z" fill="${c}"/>
        <circle cx="-4" cy="-33" r="1.6" fill="#333"/><circle cx="4" cy="-33" r="1.6" fill="#333"/><path d="M-7 -16 h14 M-8 -9 h16" stroke="${d}" stroke-width="2"/>
        <path d="M10 -2 Q24 0 20 -16" stroke="${c}" stroke-width="5" fill="none" stroke-linecap="round"/>`;
    }
    return `<g transform="translate(${x} ${y}) scale(${s})">${g}</g>`;
  }
  // 住宅街の家（背景用）
  function house(x, y, w, h, wall, roof) {
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${wall}"/><path d="M${x - 6} ${y} L${x + w / 2} ${y - h * 0.45} L${x + w + 6} ${y} Z" fill="${roof}"/>
      <rect x="${x + w * 0.2}" y="${y + h * 0.25}" width="${w * 0.22}" height="${h * 0.22}" fill="#b9d2de"/><rect x="${x + w * 0.58}" y="${y + h * 0.25}" width="${w * 0.22}" height="${h * 0.22}" fill="#b9d2de"/>`;
  }
  function blockWall(x, y, w, h) {
    let lines = "";
    for (let yy = y + 20; yy < y + h; yy += 20) lines += `<path d="M${x} ${yy} H${x + w}" stroke="#a9a397" stroke-width="1.5"/>`;
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#cdc7ba"/><rect x="${x}" y="${y - 6}" width="${w}" height="8" fill="#b8b2a4"/>${lines}`;
  }
  const pole = (x, y1, y2) => `<rect x="${x}" y="${y1}" width="16" height="${y2 - y1}" fill="#9a958c"/><path d="M${x - 30} ${y1 + 30} H${x + 46}" stroke="#7a756c" stroke-width="3"/>`;
  const SKY = (w, h) => `<rect width="${w}" height="${h}" fill="#cfe6f2"/><path d="M20 60 Q80 46 150 62" stroke="#fff" stroke-width="8" opacity=".7" fill="none"/>`;

  /* ---------- SNSの写真（縦長 360×640）。画像があれば画像＋重ねる絵 ---------- */
  function photoOverlay(p) {
    const o = (K.hasImage(p.image) ? p.imgOverlay : p.overlay) || {};
    const X = (v) => (v / 100) * 360;
    const Y = (v) => (v / 100) * 640;
    let s = "";
    if (o.sign) s += signInScene(o.sign.kind, X(o.sign.x), Y(o.sign.y), X(o.sign.w), answerHz());
    if (o.plate) s += plateInScene(o.plate.value, X(o.plate.x), Y(o.plate.y), X(o.plate.w));
    if (o.guide && o.guide.board) {
      // 絵の標識を板ごと隠して、その中に誘導標識を置く
      const g = o.guide;
      const gw = X(g.w) * 0.94;
      const gh = (gw * 100) / 260;
      s += `<rect x="${X(g.x)}" y="${Y(g.y)}" width="${X(g.w)}" height="${Y(g.h)}" rx="4" fill="#f2f1ec" stroke="#c9c6bd" stroke-width="1.5"/>`;
      s += guideInScene("right", X(g.x) + (X(g.w) - gw) / 2, Y(g.y) + (Y(g.h) - gh) / 2, gw);
    } else if (o.guide) s += guideInScene("right", X(o.guide.x), Y(o.guide.y), X(o.guide.w));
    return s;
  }
  function photoArt(n) {
    const ground = `<rect y="470" width="360" height="170" fill="#bdb6a8"/>`;
    if (n === 1) {
      return `${SKY(360, 640)}${house(10, 200, 110, 120, "#efe3cc", "#8f6f5a")}${house(150, 180, 120, 140, "#e8dcc6", "#6f7f86")}${house(290, 210, 90, 110, "#f3ead3", "#9b6b4e")}
        ${ground}${blockWall(0, 330, 360, 145)}${cat(232, 330, 1.25, "sit")}`;
    }
    if (n === 2) {
      return `${SKY(360, 640)}${house(-10, 220, 130, 140, "#efe3cc", "#6f7f86")}${house(200, 200, 150, 160, "#e8dcc6", "#8f6f5a")}
        <path d="M0 120 Q180 150 360 110 M0 140 Q180 175 360 132" stroke="#555" stroke-width="2" fill="none"/>
        ${ground}${blockWall(220, 380, 140, 95)}${pole(152, 60, 600)}<rect x="146" y="60" width="28" height="8" fill="#7a756c"/>`;
    }
    if (n === 3) {
      return `${SKY(360, 640)}${house(110, 230, 80, 80, "#efe3cc", "#8f6f5a")}${house(190, 240, 70, 70, "#e8dcc6", "#6f7f86")}${house(-10, 220, 110, 110, "#f3ead3", "#9b6b4e")}
        <rect y="310" width="360" height="330" fill="#bdb6a8"/>
        <path d="M120 640 L168 310 H196 L260 640 Z" fill="#a9a398"/><path d="M182 640 L182 330" stroke="#fff" stroke-width="3" stroke-dasharray="16 14"/>
        <path d="M230 420 L360 400 V470 L250 500 Z" fill="#a9a398"/>
        ${blockWall(0, 330, 120, 120)}${house(270, 270, 100, 110, "#efe3cc", "#6f7f86")}
        ${pole(300, 150, 420)}${cat(178, 420, 0.8, "walk")}`;
    }
    if (n === 4) {
      return `${SKY(360, 640)}${house(170, 230, 150, 130, "#efe3cc", "#9b6b4e")}
        ${ground}<rect x="0" y="300" width="200" height="170" fill="none" stroke="#3aa08a" stroke-width="6"/>${[40, 80, 120, 160].map((x) => `<path d="M${x} 300 V470" stroke="#3aa08a" stroke-width="6"/>`).join("")}<path d="M0 300 L200 470 M0 470 L200 300" stroke="#7cc4b4" stroke-width="2" opacity=".6"/>
        <rect x="40" y="360" width="46" height="100" rx="8" fill="#d23c32"/><rect x="48" y="376" width="30" height="6" fill="#222"/><rect x="58" y="460" width="10" height="30" fill="#555"/>
        ${cat(286, 500, 1, "run")}`;
    }
    return `<rect width="360" height="640" fill="#cfe6f2"/><rect y="300" width="360" height="340" fill="#a3c98e"/><path d="M0 520 Q180 480 360 520 V640 H0 Z" fill="#d9ccb4"/>
      <rect x="86" y="150" width="20" height="240" fill="#7a5a3a"/><ellipse cx="96" cy="150" rx="90" ry="34" fill="#4f7a45"/><ellipse cx="130" cy="110" rx="70" ry="26" fill="#5c8a50"/><ellipse cx="70" cy="196" rx="60" ry="22" fill="#4f7a45"/>
      <rect x="90" y="360" width="200" height="16" rx="4" fill="#a47a52"/><rect x="90" y="330" width="200" height="12" rx="4" fill="#a47a52"/><rect x="300" y="380" width="44" height="40" rx="4" fill="#c27a4a"/><circle cx="310" cy="370" r="14" fill="#9b8fd6"/><circle cx="332" cy="366" r="14" fill="#8aa0e0"/><path d="M104 376 v40 M276 376 v40" stroke="#555" stroke-width="7"/>
      ${cat(268, 452, 1, "lie")}`;
  }
  // 写真の絵（box を渡すと、その範囲を切り出す）
  function photoSvg(p, box) {
    const img = K.hasImage(p.image) ? `<image href="${esc(p.image)}" x="0" y="0" width="360" height="640" preserveAspectRatio="xMidYMid slice"/>` : photoArt(p.id);
    const tag = K.hasImage(p.image) ? "" : `<text x="352" y="630" text-anchor="end" font-size="12" fill="#4a5a60">写真（仮）</text>`;
    return `<svg class="snap story-svg" viewBox="${box || "0 0 360 640"}" role="img" aria-label="写真${"①②③④⑤"[p.id - 1]}${K.hasImage(p.image) ? "" : "（仮の絵）"}">${img}${photoOverlay(p)}${box ? "" : tag}</svg>`;
  }

  /* ---------- 町の背景（縦長 360×740。上の％で調べる場所を置く） ---------- */
  const ART_HEAD = `<svg class="town-art" viewBox="0 -50 360 740" preserveAspectRatio="xMidYMid slice" aria-hidden="true">`;
  const ART_TAG = `<text x="350" y="672" text-anchor="end" font-size="13" fill="#4a5a60">背景イラスト（仮）</text>`;
  const AX = (p) => (p / 100) * 360;
  const AY = (p) => -50 + (p / 100) * 740;
  function sceneFile(key, k) {
    return BGD.dir + (key === "fac" ? "fac-" + k + ".jpg" : BGD[key].file);
  }
  // 施設の近くの建物（施設の種類ごとの仮の絵）
  function facBuilding(k) {
    const b = {
      chugaku: `<rect x="60" y="60" width="240" height="170" fill="#f3ead3" stroke="#c9b892"/><rect x="160" y="30" width="40" height="34" fill="#f3ead3" stroke="#c9b892"/>`,
      school: `<rect x="40" y="70" width="280" height="160" fill="#f3ead3" stroke="#c9b892"/><rect x="160" y="36" width="40" height="38" fill="#f3ead3" stroke="#c9b892"/><circle cx="180" cy="54" r="12" fill="#fff" stroke="#555"/><path d="M180 54 V46 M180 54 H186" stroke="#333" stroke-width="2"/>`,
      center: `<path d="M-20 230 Q120 40 380 200 V230 Z" fill="#94bb84"/><rect x="90" y="90" width="180" height="120" fill="#efe3cc" stroke="#c9b892"/><rect x="84" y="80" width="192" height="12" fill="#9b6b4e"/>`,
      park: `<path d="M-20 230 Q180 20 380 230 Z" fill="#94bb84"/>${[[90, 120], [160, 90], [230, 110], [280, 150]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="26" fill="#7ea86f"/>`).join("")}`,
      kominkan: `<rect x="70" y="120" width="220" height="110" fill="#efe3cc" stroke="#c9b892"/><path d="M60 120 L180 80 L300 120 Z" fill="#8f6f5a"/>`,
      shioiri: `${[[60, 150], [140, 130], [220, 140], [300, 160]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="30" fill="#7ea86f"/>`).join("")}<rect y="190" width="360" height="40" fill="#a3c98e"/>`,
      marine: `<rect x="120" y="-40" width="150" height="270" fill="#dfe6ea" stroke="#9aa"/>${[0, 1, 2, 3, 4, 5].map((r) => `<rect x="134" y="${-26 + r * 40}" width="122" height="20" fill="#b9d2de"/>`).join("")}`,
    };
    return b[k] || "";
  }
  function sceneInner(key, k, koki) {
    const file = sceneFile(key, k);
    const img = K.hasImage(file) ? `<image href="${esc(file)}" x="0" y="-50" width="360" height="740" preserveAspectRatio="xMidYMid slice"/>` : "";
    let art = "";
    let over = "";
    if (key === "fac") {
      const f = T.facilities[k];
      const o = BGD.facility;
      if (!img) art = `<rect y="-50" width="360" height="740" fill="#cfe6f2"/>${facBuilding(k)}<rect y="230" width="360" height="460" fill="#bdb6a8"/>${blockWall(0, 280, 230, 130)}${pole(AX(o.plate.x) + 13, 0, 520)}`;
      const W = AX(o.signs.w);
      over = f.signs.map((s, i) => signInScene(s, AX(o.signs.x) + i * W * 1.25, AY(o.signs.y), W, f.emergency)).join("") + plateInScene(f.plate, AX(o.plate.x), AY(o.plate.y), AX(o.plate.w));
    } else if (key === "fork") {
      if (!img) art = photoArt(3).replace(cat(178, 420, 0.8, "walk"), "");
      const g = BGD.fork.guide;
      over = guideInScene("right", AX(g.x), AY(g.y), AX(g.w));
    } else if (key === "straight") {
      if (!img) art = photoArt(4).replace(cat(286, 500, 1, "run"), "");
    } else if (key === "tower") {
      if (!img)
        art = `${SKY(360, 690)}<rect y="300" width="360" height="390" fill="#c4bdb0"/><path d="M60 690 L150 300 H210 L300 690 Z" fill="#aaa498"/>
          ${house(-10, 230, 120, 90, "#f7f7f2", "#9aa3aa")}${house(250, 220, 120, 100, "#f7f7f2", "#9aa3aa")}${house(130, 250, 90, 60, "#f7f7f2", "#9aa3aa")}${pole(AX(BGD.tower.guide.x) + 50, 160, 430)}`;
      const g = BGD.tower.guide;
      over = guideInScene("up", AX(g.x), AY(g.y), AX(g.w));
    } else if (key === "bench") {
      if (!img)
        art = `<rect y="-50" width="360" height="740" fill="#cfe6f2"/><rect y="200" width="360" height="490" fill="#a3c98e"/><path d="M120 690 Q170 400 200 200 H230 Q240 400 300 690 Z" fill="#d9ccb4"/>
          <rect x="0" y="340" width="26" height="70" fill="#c33"/><rect x="28" y="400" width="66" height="10" rx="3" fill="#3f6fb5"/><rect x="28" y="384" width="66" height="8" rx="3" fill="#3f6fb5"/><path d="M34 410 v20 M88 410 v20" stroke="#555" stroke-width="5"/>
          <rect x="140" y="130" width="14" height="200" fill="#7a5a3a"/><ellipse cx="148" cy="130" rx="74" ry="26" fill="#4f7a45"/><ellipse cx="170" cy="96" rx="56" ry="20" fill="#5c8a50"/>
          <rect x="150" y="340" width="70" height="10" rx="3" fill="#a47a52"/><rect x="150" y="322" width="70" height="8" rx="3" fill="#a47a52"/><rect x="224" y="336" width="18" height="18" rx="3" fill="#c27a4a"/><circle cx="228" cy="330" r="7" fill="#9b8fd6"/><circle cx="238" cy="328" r="7" fill="#8aa0e0"/><path d="M156 350 v22 M214 350 v22" stroke="#555" stroke-width="5"/>
          <rect x="268" y="470" width="78" height="16" rx="3" fill="#b8b2a4"/><path d="M276 486 v14 M338 486 v14" stroke="#9a958c" stroke-width="8"/><ellipse cx="306" cy="530" rx="60" ry="16" fill="#e7a0b8"/>`;
      if (koki) {
        const q = BGD.bench.koki;
        const W = AX(q.w);
        over = `<g transform="translate(${AX(q.x)} ${AY(q.y)}) scale(${W / 34})"><circle cx="17" cy="12" r="12" fill="#4f8fb0" stroke="#fff" stroke-width="2"/><path d="M1 26 Q17 18 33 26 L35 62 H-1 Z" fill="#4f8fb0" stroke="#fff" stroke-width="2"/></g>${cat(AX(q.x) + W * 1.9, AY(q.y) + W * 1.9, 0.6, "sit")}`;
      }
    }
    return img + art + over + (img ? "" : ART_TAG);
  }
  function sceneArt(key, kOrKoki) {
    return `${ART_HEAD}${sceneInner(key, key === "fac" ? kOrKoki : null, key === "bench" ? kOrKoki : false)}</svg>`;
  }
  // 見比べ用に、現地の景色の一部を切り出す
  function sceneCrop(key, k) {
    let box = "0 150 360 270";
    if (key === "fac") {
      const o = BGD.facility;
      box = `${AX(o.signs.x) - 30} ${AY(o.signs.y) - 70} 300 225`;
    } else if (key === "straight" || key === "tower") box = "0 160 360 270";
    return `<svg class="snap" viewBox="${box}" role="img" aria-label="この場所の景色">${sceneInner(key, k, false).replace(ART_TAG, "")}</svg>`;
  }
  // 画像を使っているかで場面の名前を変え、画像が後から読み込まれても描き直されるようにする
  function setScene(key, art, list) {
    K.setTownScene(key + (art.includes("<image") ? "-img" : ""), art, list);
  }

  /* ---------- 施設マップ（駅・探索範囲・施設の位置。340×380） ---------- */
  function townMap(animate) {
    const st = T.station;
    const pins = FAC.map((k) => {
      const f = T.facilities[k];
      const ms = misses(k);
      const v = visitOf(k);
      return `<g class="pin ab tap ts-pin ${U.mapSel === k ? "sel" : ""} ${ms.length ? "dim" : "match"} ${animate && ms.length ? "dim-new" : ""} ${v ? "visited" : ""}" data-act="sel" data-arg="${k}" role="button" tabindex="0" aria-label="${esc(f.name)}">
        <circle class="hit" cx="${f.x}" cy="${f.y}" r="22"/><circle cx="${f.x}" cy="${f.y}" r="10"/>${v ? `<text class="ab-letter" x="${f.x}" y="${f.y + 4}" text-anchor="middle">✓</text>` : ""}
        <text class="ab-name" x="${f.x}" y="${f.y - 14}" text-anchor="middle">${esc(f.name)}</text></g>`;
    }).join("");
    return `<svg class="map-svg flood-map ts-map" viewBox="0 0 340 380" role="img" aria-label="花守駅の南側の避難施設マップ（架空の模式図）">
      <rect width="340" height="380" fill="#eef3e6"/>
      <ellipse cx="62" cy="160" rx="70" ry="50" fill="#d9e8c8"/><ellipse cx="282" cy="140" rx="64" ry="48" fill="#d9e8c8"/>
      <path d="M0 330 Q170 314 340 330 V380 H0 Z" fill="#a9d3f0"/><text class="sea-label" x="170" y="364" text-anchor="middle">花守港・海</text>
      <path d="M0 22 H340" stroke="#777" stroke-width="4"/><path d="M0 22 H340" stroke="#fff" stroke-width="2" stroke-dasharray="8 8"/>
      <circle cx="${st.x}" cy="${st.y}" r="300" fill="rgba(240,180,41,.08)" stroke="#e0a11b" stroke-width="2" stroke-dasharray="7 6"/>
      <g class="roads"><path class="road" d="M170 34 V330"/><path class="road" d="M20 230 H330"/><path class="road" d="M170 120 Q100 150 66 172"/><path class="road" d="M170 120 Q240 130 276 128"/><path class="road" d="M76 270 Q140 300 262 276"/></g>
      ${T.areas.map((a) => `<text class="district" x="${a.x}" y="${a.y}" text-anchor="middle">${esc(a.name)}</text>`).join("")}
      <g><rect x="${st.x - 30}" y="${st.y - 12}" width="60" height="24" rx="4" fill="#2b3a46"/><text x="${st.x}" y="${st.y + 5}" text-anchor="middle" fill="#fff" font-size="12" font-weight="bold">🚉 ${esc(st.name)}</text></g>
      ${pins}
    </svg>`;
  }

  /* ---------------- 登録 ---------------- */
  window.InnScenarios = window.InnScenarios || {};
  window.InnScenarios[T.meta.scenarioId] = { start };
  // 動作確認用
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

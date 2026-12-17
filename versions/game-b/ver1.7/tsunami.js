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
  // 会話は土砂災害編と同じように1文字ずつ出す（Ver.5.5〜。それまでは全文を一度に）
  const talk = (lines, done, opts) => K.dialogue(lines, done, Object.assign({}, opts, { instant: false }));
  const talkSegments = (segs, done, opts) => K.dialogueSegments(segs, done, Object.assign({}, opts, { instant: false }));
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
      signQuizDone: false, // 写真①の標識の災害を選び終えたか（それまで、マップで絞り込まない。Ver.5.8 のあとで）
      hzPick: null, // 写真①の標識の場所が対応すると選んだ災害（hazards の id。選んだとおりに絞り込む）
      ending: null, // good / normal（再会の会話。コウキからの電話があったか）
      hzMiss: false, // 写真①の標識の災害を、一度でもちがう組み合わせで選んだか（game-b。口コミの分岐）
      rank: null, // 口コミの分岐 good / normal / bad（game-b。まちがいの点 reviewScore で決める）
      sceneLog: [],
    };
  }
  function newUi() {
    return {
      current: null, // 写真やメモを閉じたときに戻る画面
      viewKey: null,
      memoTab: "photo",
      story: 0, // いま見ている写真（0〜2）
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
  // SNSの投稿者のアイコン（Ver.6.0 のあとで、コウキの顔に）：立ち絵の顔のまわりを丸く切り抜く（依頼一覧の顔と同じ計算）。sns.icon がないときは文字
  function snsIcon() {
    const f = T.sns.icon;
    if (!f || !f.src) return `<span class="sns-icon" aria-hidden="true">コ</span>`;
    const k = f.k || 3.0; // 顔の幅が丸の大きさに合うくらいの拡大
    const h = (k * 2000) / 1200; // 立ち絵は 1200×2000
    return `<span class="sns-icon face" aria-hidden="true"><img src="${esc(f.src)}" alt="" style="width:calc(var(--s) * ${k});left:calc(var(--s) * ${(0.5 - (f.x / 100) * k).toFixed(3)});top:calc(var(--s) * ${(0.5 - (f.y / 100) * h).toFixed(3)})"></span>`;
  }
  // 調査メモに書く手がかり（memo のないもの〈押すとメッセージが出るだけのもの〉は調査メモ・振り返り・数に入れない。Ver.6.0 のあとで）
  const memoClues = () => Object.keys(T.clues).filter((id) => T.clues[id].memo);
  function addClue(id) {
    if (hasClue(id)) return false;
    S.clues.push(id);
    S.factLog.push({ id, at: now() });
    dexCollect(id);
    addKnow(T.clues[id].know);
    // 写真の画面のまま調べたとき（猫など）も、下のバーの「マップ」「調査メモ」をすぐ押せる見た目に戻す（Ver.6.3 のあとで）
    if (!navLocked())
      document.querySelectorAll("#screen .nav-locked").forEach((el) => {
        el.classList.remove("nav-locked");
      });
    return true;
  }
  function taskText() {
    if (S.stage === "fork") return (S.forkLook && !guideFound() && T.tasks.forkLook) || T.tasks.fork;
    return T.tasks.choose;
  }
  const fill = (s, map) => String(s).replace(/\{(\w+)\}/g, (m, k) => (map[k] !== undefined ? map[k] : m));
  const talkOpts = (extra, cast) => ({ scene: T.scenes.search, bg: "town", cls: "ts-talk", cast: cast || CAST, extra: extra || "" });
  // 探索時間の表示は Ver.5.8 のあとでなくした（時間は S.time で数え続け、行動ログに残す）。また出すときは SHOW_TIME を true に
  const SHOW_TIME = false;
  const timeChip = () => !SHOW_TIME ? "" : `<span class="ts-time" aria-label="${esc(T.ui.time)} ${S.time}${esc(T.ui.minutes)}">⏱ ${esc(T.ui.time)} <b>${S.time}</b>${esc(T.ui.minutes)}</span>`;
  // 誤探索を数える（同じ場所は1回だけ）。T.rescueAfter 回目で電話のイベント（1回のプレイで1度だけ。Ver.4.8〜は道Bの1回）
  function addWrong(key) {
    if (!S.wrong.includes(key)) S.wrong.push(key);
  }
  const needRescue = () => !S.called && S.wrong.length >= T.rescueAfter;

  /* ---------------- シーン1〜3：ロビーで相談 → 電話の回想 → SNSの写真 → 依頼開始 ---------------- */
  function start() {
    S = newState();
    U = newUi();
    K.begin({ id: T.meta.scenarioId, finished: () => !!(S && S.finishedAt), dev: openDev, snap: () => [S, U], keepBgm: true }, T.characters);
    logScene("intro");
    // ワタルは、はじめて話すところから出す（Ver.4.9〜）。ドアの音はその行で鳴らす（Ver.5.4〜「（ドアが開く音）」の行はなくした）
    const enter = Math.max(0, T.intro.findIndex((l) => l[0] === "wataru"));
    talkSegments(
      [
        { cast: [], lines: T.intro.slice(0, enter) },
        { cast: CAST, lines: T.intro.slice(enter) },
      ].filter((g) => g.lines.length),
      () => fadeBack(callRing, T.sounds.flashIn), // 回想に入るときも、戻るときと同じフェード（Ver.5.1〜）
      sk({ scene: T.scenes.intro, bg: "lobby" })
    );
  }
  // 最初の会話（依頼〜電話〜SNSの投稿を見せてもらう）は「会話をスキップ」でミッションへ飛ばせる（Ver.4.6〜。土砂災害編と同じボタン）
  function skipTalk() {
    // 飛ばした先（ミッション）は「あ、それなら！」より後なので、タイトルからの曲に戻す
    K.musicOff(true);
    K.stopLoopSe();
    K.bgmOn();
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
    tr.insertAdjacentHTML("afterbegin", `<button class="icon-btn skip-btn" data-act="skipTalk">${esc(U2.skipTalk)}</button>`);
    K.actions.skipTalk = () =>
      K.confirmModal({ title: U2.skipTalkTitle, body: `<p>${esc(U2.skipTalkBody)}</p>`, yes: U2.skipYes, no: U2.skipNo, onYes: skipTalk });
  }
  // 電話のアイコン（Ver.6.6 のあとで。ユーザーのアイコン assets/ui/phone.svg を CSS の mask で白く塗る。それまでは 📞 の絵文字）
  const PH_IC = `<i class="ph-ic"></i>`;
  function callCard(C, cls) {
    return `<div class="call-card ringing" role="img" aria-label="${esc(C.caller)}から${esc(C.ringing)}">
        <span class="call-icon" aria-hidden="true">${PH_IC}</span>
        <p class="call-who">${esc(C.caller)}</p>
        <p class="call-state">${esc(C.ringing)}</p>
      </div>`;
  }
  function callBadge(caller, text, ended, label) {
    return `${label ? `<div class="fb-label">${esc(label)}</div>` : ""}<div class="call-badge ${ended ? "ended" : ""}">${PH_IC} ${esc(caller)}　<b>${esc(text)}</b></div>`;
  }
  // 回想の通話中：ワタルのスマホの通話画面（立ち絵は出さない。Ver.4.9〜）
  // ring：着信中の画面（Ver.5.0〜）。下の緑のボタンは「電話に出る」と同じ
  // 通話中の「消音・キーパッド・スピーカー」のボタンは、邪魔なので出さない（Ver.5.3〜。ユーザーの指示）
  function callPhone(C, text, ended, ring) {
    return `${C.label ? `<div class="fb-label">${esc(C.label)}</div>` : ""}
      <div class="call-phone ${ended ? "ended" : ""}${ring ? " ring" : ""}" ${ring ? `aria-label="${esc(C.caller)}から${esc(text)}"` : `role="img" aria-label="${esc(C.caller)}と${esc(text)}"`}>
        <span class="cp-island" aria-hidden="true"></span>
        <span class="cp-avatar" aria-hidden="true">${PH_IC}</span>
        <p class="cp-who">${esc(C.caller)}</p>
        <p class="cp-state">${esc(text)}</p>
        ${
          ring
            ? `<button class="cp-answer" data-act="go" aria-label="${esc(C.answer)}"><span aria-hidden="true">${PH_IC}</span></button>`
            : `<span class="cp-end" aria-hidden="true">${PH_IC}</span>`
        }
      </div>`;
  }
  // 回想：公衆電話から着信 →「電話に出る」→ 通話
  function callRing() {
    logScene("flashback");
    const C = T.call;
    K.loopSe(T.sounds.ring); // 着信中はバイブの音（電話に出るまで。Ver.5.2〜）
    K.render({
      scene: T.scenes.flashback,
      bg: "lobby-dim",
      cls: "flashback ts-call-ring",
      body: callPhone(C, C.ringing, false, true), // 着信中もスマホの画面（Ver.5.0〜）
      footer: `<button class="btn primary big" data-act="go" data-autofocus>${esc(C.answer)}</button>`,
    });
    addSkipButton();
    const o = (text, ended) => sk({ scene: T.scenes.flashback, bg: "lobby-dim", cls: "flashback ts-call-talk", cast: [], extra: callPhone(C, text, ended) });
    K.actions.go = () => {
      K.stopLoopSe();
      talk(C.lines, () => talk(C.after, () => fadeBack(afterCall, T.sounds.flashOut), o(C.ended, true)), o(C.talking));
    };
  }
  // 回想から現実に戻る（Ver.5.1〜 回想に入るときも）：画面がやわらかく白くかすんで、次の場面がにじみ出る。
  // 吹き出し（「……という感じで」）は、ロビーに戻りきってから出す（Ver.4.9〜）
  // se：かすみ始めると同時に鳴らす効果音（Ver.5.2〜）
  function fadeBack(next, se) {
    K.bgmOff(); // 会話のデータで止めていなくても、回想に入るときには止める
    if (se) K.playSe(se);
    let foot = null;
    haze(
      () => {
        next();
        foot = document.querySelector("#screen .footer");
        if (foot) foot.classList.add("ts-wait");
      },
      () => foot && foot.classList.replace("ts-wait", "ts-appear")
    );
  }
  // 場面をやわらかく切り替える（白くかすんで、次の場面がにじみ出る。合計 約1.8秒）。回想の出入り（fadeBack）に使う。
  // next：かすみきったところで次の場面を描く。done：かすみが晴れきったら呼ぶ
  function haze(next, done) {
    const app = document.getElementById("app");
    const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!app || reduce) {
      next();
      if (done) done();
      return;
    }
    const f = document.createElement("div");
    f.className = "ts-fade";
    f.setAttribute("aria-hidden", "true");
    app.appendChild(f);
    void f.offsetWidth; // いったん描いてから、かすませ始める
    f.classList.add("in");
    setTimeout(() => {
      next();
      f.classList.add("out");
      setTimeout(() => {
        f.remove();
        if (done) done();
      }, 1300);
    }, 650);
  }
  // 画面全体を白くして切り替える（Ver.6.6 のあとで。本日のおしごとの「調査を始める」）：1秒かけて白くなり、白いあいだに次の場面を描いて、0.5秒で晴れる
  function whiteOut(next) {
    const app = document.getElementById("app");
    const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!app || reduce) return next();
    const f = document.createElement("div");
    f.className = "ts-fade ts-white";
    f.setAttribute("aria-hidden", "true");
    app.appendChild(f);
    void f.offsetWidth;
    f.classList.add("in");
    setTimeout(() => {
      next();
      f.classList.add("out");
      setTimeout(() => f.remove(), 600);
    }, 1000);
  }
  // 場面を重ねて切り替える（Ver.5.5〜）：今の画面の写しを上に重ね、下に次の場面を描いてから、
  // 写しをゆっくり消す。画面全体が白く明るくなることはない。マップと SNSの写真の行き来に使う（回想の出入りは haze）。
  // next：次の場面を描く。done：切り替わりきったら呼ぶ
  function crossfade(next, done) {
    const app = document.getElementById("app");
    const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!app || reduce) {
      next();
      if (done) done();
      return;
    }
    const f = document.createElement("div");
    f.className = "ts-xfade";
    f.setAttribute("aria-hidden", "true");
    const pairs = [];
    ["bg", "screen"].forEach((id) => {
      const orig = document.getElementById(id);
      if (!orig) return;
      const c = orig.cloneNode(true);
      pairs.push([orig, c]);
      f.appendChild(c);
    });
    // スクロールの位置は写しにも移す。写しの id は見た目（#bg・#screen の CSS）のために残す。
    // 写しは #app のいちばん後ろに置くので、getElementById などは今までどおり本物の画面を見つける
    const scrolls = [];
    pairs.forEach(([o, c]) => {
      const os = [o, ...o.querySelectorAll("*")];
      const cs = [c, ...c.querySelectorAll("*")];
      os.forEach((el, k) => {
        if (el.scrollTop || el.scrollLeft) scrolls.push([cs[k], el.scrollTop, el.scrollLeft]);
      });
    });
    app.appendChild(f);
    scrolls.forEach(([el, t, l]) => {
      el.scrollTop = t;
      el.scrollLeft = l;
    });
    next();
    void f.offsetWidth;
    f.classList.add("out");
    setTimeout(() => {
      f.remove();
      if (done) done();
    }, 900);
  }
  function afterCall() {
    logScene("lobby");
    const o = sk({ scene: T.scenes.intro, bg: "lobby", cast: CAST });
    // ワタルさんがスマホの画面を見せるところは、立ち絵の代わりにスマホの画面（SNSの写真①）を出す（Ver.5.1〜）
    talk(
      T.afterCall,
      () => {
        startSlides();
        talk(T.showPost, mission, Object.assign({}, o, { cls: "ts-call-talk", cast: [], extra: postPreview() }));
        // スマホを取り出す音（衣擦れ）を鳴らし、鳴り終わってから吹き出しを出す（Ver.5.5〜）
        K.playSe(T.sounds.phoneOut);
        const foot = document.querySelector("#screen .footer");
        if (foot) {
          foot.classList.add("ts-wait");
          setTimeout(() => foot.classList.replace("ts-wait", "ts-appear"), T.sounds.phoneOutMs || 800);
        }
      },
      o
    );
  }
  // スマホの画面のSNSの写真を、1.5秒ずつ ①→②→③→① と切り替える（Ver.5.1〜）
  // 切り替えは始めた時刻だけで決める（毎フレーム、今の時刻から写真・バーの伸び・重なり具合を計算する）。
  // 会話をタップして画面を描き直しても、切り替えの速さ・タイミングは変わらず、ずっと同じ長さで流れ続ける
  const SLIDE_MS = 1500;
  const SLIDE_FADE = 250; // 写真が入れ替わるときに重なる時間
  let slideT0 = 0;
  let slideRaf = 0;
  let slideObs = null;
  function showSlide() {
    const ph = document.querySelector("#screen .sns-phone");
    if (!ph || !slideRaf) return;
    const el = performance.now() - slideT0;
    const len = PHOTOS.length;
    const n = Math.floor(el / SLIDE_MS) % len;
    const at = el % SLIDE_MS;
    const prev = (n + len - 1) % len;
    const fade = el < SLIDE_MS ? 1 : Math.min(1, at / SLIDE_FADE); // 最初の1枚目はすぐ見せる
    ph.querySelectorAll(".sp-slide").forEach((s, k) => {
      s.style.opacity = k === n ? fade : k === prev && fade < 1 ? 1 - fade : 0;
    });
    ph.querySelectorAll(".story-bars .sb i").forEach((b, k) => {
      b.style.transform = `scaleX(${k < n ? 1 : k === n ? at / SLIDE_MS : 0})`;
    });
  }
  function slideLoop() {
    showSlide();
    if (slideRaf) slideRaf = requestAnimationFrame(slideLoop);
  }
  function startSlides() {
    stopSlides();
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    slideT0 = performance.now();
    slideRaf = requestAnimationFrame(slideLoop);
    // 会話の行が変わって描き直したら、絵を出す前に今の写真に合わせる（①が一瞬見えないように）
    slideObs = new MutationObserver(showSlide);
    slideObs.observe(document.getElementById("screen"), { childList: true });
  }
  function stopSlides() {
    cancelAnimationFrame(slideRaf);
    slideRaf = 0;
    if (slideObs) slideObs.disconnect();
    slideObs = null;
  }
  // ワタルさんが見せてくれた画面：スマホの中に、SNSの写真をストーリーの形で出す（Ver.5.1〜。それまでは写真①の小さなカード）
  function postPreview() {
    const bars = PHOTOS.map((x, k) => `<span class="sb"><i style="transform:scaleX(${k === 0 && !slideRaf ? 1 : 0})"></i></span>`).join("");
    const slides = PHOTOS.map(
      (p, k) => `<div class="sp-slide" style="opacity:${k === 0 ? 1 : 0}">
        <div class="story-top">${storyHead(p)}<span class="story-count">${k + 1} / ${PHOTOS.length}</span></div>
        <div class="sp-photo">${photoSvg(p)}</div>
      </div>`
    ).join("");
    return `<div class="sns-phone" role="img" aria-label="${esc(T.sns.user)}さんの${esc(T.sns.app)}の写真">
        <span class="cp-island" aria-hidden="true"></span>
        <div class="story-bars" aria-hidden="true">${bars}</div>
        <div class="sp-slides">${slides}</div>
      </div>`;
  }
  // 本日のおしごとのカード（Ver.5.5〜。それまでは「依頼開始」）。土砂災害編と同じように、
  // 上におしごとの見出し、まん中に遊び方（T.howto.steps。ページ数はそのまま steps の数）を出す
  function mission(page) {
    stopSlides();
    const M = T.mission;
    const H = T.howto || { steps: [] };
    const n = H.steps.length;
    const i = Math.min(page || 0, Math.max(0, n - 1));
    const st = H.steps[i];
    const last = i >= n - 1;
    if (page === undefined) U.howSeen = false; // カードをはじめて出したとき（ページをめくったときは page が数字）
    if (last) U.howSeen = true; // 最後のページまで見た
    U.viewKey = "mission";
    K.render({
      scene: T.scenes.intro,
      bg: "lobby-dim",
      cls: "howto-screen", // 遊び方のページがないときも、カードは下のボタンより上の空きのまん中に（Ver.6.6 のあとで）
      body: n
        ? `<div class="mission big howto ts-mission">
          <div class="howto-mission">
            <span class="mission-tag">${esc(M.tag)}</span>
            <p class="mission-title">${esc(M.title)}</p>
            ${M.lead ? `<p class="mission-lead">${esc(M.lead)}</p>` : ""}
          </div>
          <span class="mission-tag">${esc(H.tag)} ${i + 1} / ${n}</span>
          <div class="howto-icon" aria-hidden="true">${esc(st.icon)}</div>
          <p class="mission-title">${esc(st.title)}</p>
          <p class="howto-text">${esc(st.text)}</p>
          <div class="howto-dots" aria-hidden="true">${H.steps.map((_, k) => `<span class="${k === i ? "on" : ""}"></span>`).join("")}</div>
        </div>`
        : `<div class="ts-mission-wrap"><div class="mission big ts-mission">
          <span class="mission-tag">${esc(M.tag)}</span>
          <p class="mission-title">${esc(M.title)}</p>
          ${M.lead ? `<p class="mission-lead">${esc(M.lead)}</p>` : ""}
        </div>
        <button class="btn primary ts-mission-go" data-act="go" data-autofocus>${esc(M.button)}</button></div>`, // 遊び方のページがないときは、「調査を始める」をカードのすぐ下に（Ver.6.6 のあとで）
      // 下のボタン（Ver.5.5〜）：いちばん下に「調査を始める」、その上にページの「次へ」（最後のページでは「もどる」）。
      // 「調査を始める」は、遊び方を最後のページまで見るまで押せない
      footer: !n ? "" : `${n > 1 ? (last ? `<button class="btn ts-how-page" data-act="howBack">${esc(H.back)}</button>` : `<button class="btn ts-how-page" data-act="howNext" data-autofocus>${esc(H.next)}</button>`) : ""}
        <button class="btn primary" data-act="go"${U.howSeen ? " data-autofocus" : " disabled"}>${esc(M.button)}</button>`,
    });
    if (page === undefined) K.playSe((window.INN_GAME || {}).missionSe); // カードが出たときの音（Ver.5.5〜）。ページをめくったときは鳴らさない
    K.actions.howBack = () => mission(i - 1);
    K.actions.howNext = () => mission(i + 1);
    K.actions.go = () => {
      // カードのすぐ下の「調査を始める」（Ver.6.6 のあとで）：押すと縁だけの形からオレンジの塗りに変わり、0.5秒見せてから
      // 画面全体を1秒かけて白くしてから、次の画面へ。調査の曲は画面が切り替わりきってから出す（鳴らし始めは押したとき。iPhone はタップのうちでないと鳴らせないため）
      const btn = document.querySelector("#screen .ts-mission-go");
      if (btn) {
        if (btn.classList.contains("pressed")) return;
        btn.classList.add("pressed");
        K.bgmOff();
        K.playMusic(T.sounds.investigate, T.sounds.investigateVolume, 2000); // 調査の曲は、画面が白から晴れきってから（押して 0.5＋1＋0.5秒）
        setTimeout(() => whiteOut(startMap), 500); // 画面全体を1秒かけて白くし、白いあいだにマップを描いて、さっと晴らす
        return;
      }
      // 調査の曲に切り替える（タイトルからの曲は少しずつ止める。Ver.5.3〜）
      K.bgmOff();
      K.playMusic(T.sounds.investigate, T.sounds.investigateVolume);
      startMap();
    };
    const startMap = () => {
      S.stage = "choose";
      logScene("map");
      U.viewKey = null;
      // はじめてのマップ：範囲を見せるひとこと → すぐSNSの写真へ → 調べ方のひとこと（Ver.4.6〜。会話と同じ画面の下の枠に出す）
      U.mapIntro = true;
      mapView();
      sayOver(T.mapUi.introLead, () => {
        U.mapIntro = false;
        openStory(mapView, 0, () => sayOver(T.mapUi.snsLead)); // 写真に切り替わりきってから、調べ方のひとこと
      });
    };
  }

  // 今の画面の上に、会話と同じ形の枠（心の声）を出す。画面のどこをタッチしても次へ。出ている間はほかの操作はできない
  // who：話す人（省くと心の声）。主人公が声に出して言うときは "me"
  // マップを「避難場所」の標識がある施設だけに一旦絞り込む（ほかのピンを薄くする）。描き直すと元の絞り込みに戻る（Ver.6.0 のあとで）
  function areaOnly() {
    document.querySelectorAll("#screen .ts-pin[data-arg]").forEach((p) => {
      const f = T.facilities[p.dataset.arg];
      if (f && !f.signs.includes("area") && !p.classList.contains("dim")) p.classList.add("dim", "dim-new", "ts-area-dim");
    });
  }
  let voiceChain = false; // 心の声を閉じてすぐ次の心の声を出すとき（並べた文の2つ目から）は、出てくる動きをつけない（チカッとしないように。Ver.6.3 のあとで）
  function sayOver(text, done, who) {
    // 文を [ ] で並べると、タッチごとに1つずつ出す（Ver.5.5〜）。1つだけのときは今までどおり
    // 並べた中に ["wataru", "文"] のような [話し手, 文] を入れると、その文だけその人の名前つきで出す（Ver.6.0 のあとで）
    if (Array.isArray(text)) {
      const rest = text.filter((t) => t);
      if (!rest.length) return done && done();
      const one = (t, next) => {
        if (!Array.isArray(t)) return sayOver(t, next, who);
        if (t[2] && t[2].areaOnly) areaOnly(); // [話し手, 文, { areaOnly: true }]（Ver.6.0 のあとで）
        const had = !!document.querySelector("#screen .ts-voice-sign");
        // [話し手, 文, { low: true }]：その文のあいだ、海抜の地図の「5mまで」の範囲を点滅させる（Ver.6.3 のあとで。mapUi.elevLowImage）
        // [話し手, 文, { roads: true }]：分かれ道の地図の道A・道Bを点滅させる（Ver.6.3 のあとで）
        const blink = t[2] && ((t[2].low && "low-blink") || (t[2].roads && "roads-blink"));
        const lowMap = blink && document.querySelector("#screen .map-svg");
        if (lowMap) lowMap.classList.add(blink);
        // [話し手, 文, { mark: 施設の id }]：その文のあいだ、その施設の札をオレンジで点滅させる（game-b）
        const markPin = t[2] && t[2].mark && document.querySelector(`#screen .ts-pin[data-arg="${t[2].mark}"]`);
        if (markPin) markPin.classList.add("ts-pin-mark");
        // [話し手, 文, { part: "top" | "bottom" }]：その文のあいだ、拡大した海抜表示の上・下を枠で囲む（game-b）
        const partEl = t[2] && t[2].part && document.querySelector("#screen .ts-plate-big");
        const partCls = partEl && "hl-" + t[2].part;
        if (partEl) partEl.classList.add(partCls);
        const after = () => {
          if (lowMap) lowMap.classList.remove(blink);
          if (markPin) markPin.classList.remove("ts-pin-mark");
          if (partEl) partEl.classList.remove(partCls);
          next && next();
        };
        sayOver(t[1], lowMap || markPin || partEl ? after : next, t[0]);
        // [話し手, 文, { sign: true }]：写真①の標識をもう一度出し、災害の種類のマークをオレンジの枠で囲む（Ver.6.1 のあとで）
        // [話し手, 文, { photo: 写真の番号 }]：その文のあいだ、SNSの写真（標識などを重ねた絵）を枠の上に出す（Ver.6.3 のあとで）
        const pv = t[2] && t[2].photo && document.querySelector("#screen .ts-voice");
        if (pv)
          pv.insertAdjacentHTML(
            "afterbegin",
            `<div class="ts-voice-sign ts-voice-photo${had ? " stay" : ""}" aria-hidden="true"><div class="talk-photo">${photoSvg(PHOTOS[t[2].photo - 1])}</div></div>`
          );
        const v = t[2] && t[2].sign && document.querySelector("#screen .ts-voice");
        // Ver.6.3 のあとで：防災標識クイズと同じ平らな標識の絵（signInScene）をそのまま出し、その上に枠だけを書き足す
        if (v)
          v.insertAdjacentHTML(
            "afterbegin",
            `<div class="ts-voice-sign ts-voice-flat${had ? " stay" : ""}" aria-hidden="true"><svg class="ts-sign-flat" viewBox="-6 -6 112 152">${signInScene("area", 0, 0, 100, answerHz())}<rect class="ts-hz-frame" x="-2.5" y="101" width="105" height="41" rx="4"/></svg></div>`
          );
      };
      if (rest.length === 1) return one(rest[0], done);
      return one(rest[0], () => sayOver(rest.slice(1), done, who));
    }
    const scr = document.getElementById("screen");
    if (!scr) return done && done();
    const old = scr.querySelector(".ts-voice");
    if (old) old.remove();
    const ch = who && who !== "think" ? K.D.characters[who] || T.characters[who] : null;
    scr.insertAdjacentHTML(
      "beforeend",
      `<div class="ts-voice${voiceChain || old ? " no-anim" : ""}" role="dialog" aria-label="${esc(text)}"><button class="textbox ${ch ? "" : "think"} ts-voice-box" data-autofocus${ch ? ` style="--c:${ch.color}"` : ""}>
        ${ch ? `<span class="speaker" style="--c:${ch.color}">${esc(ch.name)}</span>` : ""}
        <span class="line" aria-label="${esc(text)}"><span class="typed"></span><span class="untyped" aria-hidden="true">${esc(text)}</span></span><span class="tap" aria-hidden="true">▼</span></button></div>`
    );
    const el = scr.querySelector(".ts-voice");
    const btn = el.querySelector("button");
    btn.classList.add("typing");
    btn.focus({ preventScroll: true });
    const typing = K.typeVoice(btn, text); // 1文字ずつ出す（Ver.5.5〜）。途中でタッチしたら、まず全文を出す
    let closed = false;
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      if (closed) return;
      if (typing.running()) return typing.finish();
      closed = true;
      el.remove();
      voiceChain = true;
      try {
        if (done) done();
      } finally {
        voiceChain = false;
      }
    });
  }

  /* ---------------- 探索画面の共通（やること＋下部ボタン） ---------------- */
  function navFooter(active) {
    // 下のバーは土砂災害編と同じ形（Ver.6.0 のあとで）：左に「マップ」（地図の見た目 map-note）、右に「調査メモ」（ノートの見た目 memo-note）。
    // マップ（や分かれ道の地図）を見ているときは、左のボタンが「SNSの写真」になる（sns-note）。active：写真（sns）・メモ（memo）の画面
    const onMain = !active;
    // 手がかりを1つも見つけていないあいだは「マップ」「調査メモ」を押せない見た目にする（押すと心の声。Ver.6.3 のあとで）
    const lk = navLocked() ? ` nav-locked` : ""; // aria-disabled にすると押しても何も起きないので、見た目だけ
    return `<div class="nav-row">
        ${
          onMain
            ? `<button class="pill sns-note${U.snsNav && S.stage === "fork" ? " nav-nudge" : ""}" data-act="navSns">${esc(T.ui.sns)}</button>`
            : `<button class="pill map-note${lk}" data-act="navMap">${esc(T.ui.mapBtn)}</button>`
        }
        <button class="pill memo-note ${active === "memo" ? "on" : ""}${lk}" data-act="navMemo" aria-pressed="${active === "memo"}">${esc(T.ui.memo)}</button>
      </div>`;
  }
  // ミッションのはじめ、調査メモに入る手がかりを1つも見つけていないあいだ（Ver.6.3 のあとで）
  const navLocked = () => S.stage === "choose" && !S.clues.some((id) => T.clues[id] && T.clues[id].memo);
  function bindNav() {
    const a = K.actions;
    const locked = (go) => () => (navLocked() ? sayOver(T.ui.navLocked) : go());
    a.navSns = () => {
      U.snsNav = false;
      return U.viewKey === "sns" ? backToCurrent() : openStory(U.current);
    };
    // 「マップ」：写真・メモから、マップ（など今の場所の画面）に戻る。写真からは開くときと同じように重ねて切り替える
    a.navMap = locked(() => (U.viewKey === "sns" ? crossfade(backToCurrent) : backToCurrent()));
    a.navMemo = locked(() => (U.viewKey === "memo" ? backToCurrent() : memoView()));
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
    // ヒントボタン（💡）：上の「やること」の横に置き、押すとヒントの文をセリフの枠で出す（Ver.5.3〜）
    if (opts.hint) {
      const task = document.querySelector("#screen .taskbar .task");
      if (task) task.insertAdjacentHTML("afterend", `<button class="icon-btn ts-hint-btn" data-act="hint" aria-label="${esc(T.ui.hint)}"><img src="assets/ui/hint.svg" alt="" aria-hidden="true"></button>`);
      K.actions.hint = () => sayOver(opts.hint);
    }
  }
  // 上の「やること」の文は1行に収める（長いときは文字を小さくする。Ver.6.3 のあとで。土砂災害編の fitLeadLine と同じ）
  function fitTask() {
    const el = document.querySelector("#screen .ts-explore .taskbar .task, #screen .story-view .taskbar .task");
    if (!el || el.dataset.fit === el.textContent) return;
    el.dataset.fit = el.textContent;
    let fs = 15;
    el.style.fontSize = fs + "px";
    while (el.scrollWidth > el.clientWidth && fs > 10) {
      fs -= 0.5;
      el.style.fontSize = fs + "px";
    }
  }
  {
    const scr = document.getElementById("screen");
    if (scr) new MutationObserver(fitTask).observe(scr, { childList: true });
    window.addEventListener("resize", () => {
      const el = document.querySelector("#screen .taskbar .task");
      if (el) delete el.dataset.fit;
      fitTask();
    });
  }
  // 背景の上に出す、場所の名前・探索時間・ひとこと
  function placeTop(name, lead) {
    return `<div class="ts-top"><span class="place-chip">📍 ${esc(name)}</span>${timeChip()}</div>
      ${lead ? `<div class="lobby-lead ts-lead">${K.thinkBubble(lead)}</div>` : ""}`;
  }

  /* ---------------- SNSの写真（ストーリー形式。5枚を自由な順番で） ---------------- */
  // tap：時刻を押せるボタンにする（SNSの写真の画面だけ。押すと T.clues.p_time の心の声。game-b で追加）
  function storyHead(p, tap) {
    const tc = p.timeClue || "p_time";
    const time = tap && T.clues[tc] ? `<button class="story-time" data-act="clue" data-arg="${tc}">${esc(p.time)}</button>` : esc(p.time);
    return `<div class="story-head">${snsIcon()}<span><b>${esc(T.sns.user)}</b><small>${T.sns.handle ? `${esc(T.sns.handle)}・` : ""}${time}</small></span></div>`; // アプリ名（PhotoLog）の札は Ver.5.8 のあとでなくした。「ワタルさんの友達」（handle）は Ver.6.0 のあとでなくした（書くとまた出る）
  }
  // SNSの写真を開く。前の画面からゆっくり重ねて切り替える（Ver.5.5〜 crossfade）。after：切り替わりきったら呼ぶ
  function openStory(ret, index, after) {
    recordOpen("sns");
    U.storyRet = ret || U.current;
    if (index !== undefined) U.story = index;
    U.zoom = false;
    crossfade(storyView, after);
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
        return `<button class="clue-spot ${got ? "got" : ""}" data-act="clue" data-arg="${c.id}" style="left:${c.x}%;top:${c.y}%;width:${c.w}%;height:${c.h}%" aria-label="${esc(c.label)}${got ? "（調べた）" : ""}"><span class="cs-ring" aria-hidden="true"></span></button>`; // 調べた印（✓）は Ver.6.0 のあとでなくした
      })
      .join("");
    U.viewKey = "sns";
    const toMapBtn = (U.storyRet || mapView) === mapView;
    K.render({
      // やること（Ver.5.5〜。マップの画面と同じ、いちばん上の欄。data-tsunami.js の sns.task。空にすると出さない）
      task: P.task || "",
      noTop: true,
      bg: "dark",
      cls: "story-view",
      body: `<div class="story-bars" aria-hidden="true">${bars}</div>
        <div class="story-top">${storyHead(p, true)}<span class="story-count">${i + 1} / ${PHOTOS.length}</span>${
          // マップから開いたときは、下のバーの「マップ」で戻る（Ver.6.0 のあとで。それまでは右上の「マップへ」）
          toMapBtn ? "" : K.closeBtn(P.close)
        }</div>
        <div class="story-stage ${U.zoom ? "zoomed" : ""}" data-scroll="story">
          <button class="story-arrow prev" data-act="prev" ${i === 0 ? "hidden" : ""} aria-label="前の写真"><span aria-hidden="true"></span></button>
          <div class="story-photo ${U.snsHint ? "show-hint" : ""}" id="storyPhoto">${photoSvg(p)}${spots}${
            // 投稿のコメント（「うちの🐈にそっくり」など）は、写真の中の吹き出しに入れる（Ver.6.0 のあとで）
            p.text ? `<p class="story-bubble">${esc(p.text)}</p>` : ""
          }</div>
          <button class="story-arrow next" data-act="next" ${i === PHOTOS.length - 1 ? "hidden" : ""} aria-label="次の写真"><span aria-hidden="true"></span></button>
        </div>`, // 「光っているところを…」は Ver.5.8 のあとで、ヒントボタン（💡）を押したときだけ出す
      footer: navFooter("sns"), // 下のバーはマップ・調査メモ（Ver.6.0 のあとで。前へ・次へは写真の横の矢印に）
    });
    bindNav();
    // 写真の中でタッチした位置を覚える（拡大しない手がかりの印を、その場所に出すため。Ver.6.0 のあとで）
    const photoEl = document.getElementById("storyPhoto");
    if (photoEl)
      photoEl.addEventListener(
        "click",
        (e) => {
          const r = photoEl.getBoundingClientRect();
          U.tapAt = e.clientX || e.clientY ? { x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 } : null;
        },
        true
      );
    if (photoEl) photoEl.addEventListener("click", (e) => missTap(e));
    const a = K.actions;
    a.prev = () => goStory(-1);
    a.next = () => goStory(1);
    a.clue = clueView;
    // 「やること」の横のヒントボタン（💡）：光っているところの説明（Ver.5.8 のあとで。拡大ボタンはなくした）
    const task = document.querySelector("#screen .taskbar .task");
    if (task && P.tapHint) {
      task.insertAdjacentHTML("afterend", `<button class="icon-btn ts-hint-btn" data-act="hint" aria-label="${esc(T.ui.hint)}"><img src="assets/ui/hint.svg" alt="" aria-hidden="true"></button>`);
      // 写真の上の黄色い枠（調べられる場所）は、ヒントボタンを押してから出す（Ver.5.8 のあとで。U.snsHint。ほかの写真でも出したまま）
      // もう一度押すと枠を隠す（そのときはひとことは出さない）
      a.hint = () => {
        stopNudge();
        U.snsHint = !U.snsHint;
        const ph = document.getElementById("storyPhoto");
        if (ph) ph.classList.toggle("show-hint", U.snsHint);
        if (U.snsHint) sayOver(P.tapHint);
      };
    }
    // 「マップへ」：開くときと同じように、重ねて切り替えて戻る（Ver.5.5〜 crossfade）
    a.back = () =>
      crossfade(() => {
        U.viewKey = null;
        (U.storyRet || mapView)();
      });
    bindSwipe(document.querySelector("#screen .story-stage"));
    placeFloatBtns();
    // スワイプで切り替えたときは、写真を横からすべりこませる（Ver.5.5〜）
    const ph = document.getElementById("storyPhoto");
    if (ph && U.slide) ph.classList.add(U.slide > 0 ? "slide-next" : "slide-prev");
    U.slide = 0;
    startNudge();
  }
  // ヒントボタン（💡）で知らせる（Ver.6.3 のあとで）：操作がないまま 10秒たったとき・手がかりではないところを
  // 続けて押したとき、💡 を点滅させて矢印で示す（U.hintNudge。ヒントを押すか手がかりを押すまで、ほかの写真でも出したまま）。
  // 黄色い枠をもう出しているとき・手がかりをすべて見つけたあとは出さない
  let nudgeTimer = null;
  let missCount = 0;
  const nudgeCfg = () => (T.sns && T.sns.nudge) || {};
  const nudgeUseless = () => U.snsHint || PHOTOS.every((p) => p.clues.every((c) => hasClue(c.id)));
  function showNudge() {
    clearTimeout(nudgeTimer);
    if (nudgeUseless()) return;
    U.hintNudge = true;
    const b = document.querySelector("#screen .story-view .ts-hint-btn");
    if (b) b.classList.add("hint-nudge");
  }
  function stopNudge() {
    U.hintNudge = false;
    missCount = 0;
    const b = document.querySelector("#screen .ts-hint-btn.hint-nudge");
    if (b) b.classList.remove("hint-nudge");
  }
  // 操作のない時間を数える。心の声などの枠が出ているあいだは数えない
  function startNudge() {
    clearTimeout(nudgeTimer);
    const view = document.querySelector("#screen .story-view");
    if (!view) return;
    if (U.hintNudge) return showNudge();
    const ms = nudgeCfg().idleMs;
    if (!ms) return;
    const tick = () => {
      if (!view.isConnected || U.hintNudge) return;
      if (document.querySelector(".ts-voice") || U.zoom) return (nudgeTimer = setTimeout(tick, ms));
      showNudge();
    };
    nudgeTimer = setTimeout(tick, ms);
    if (!view.dataset.nudgeBound) {
      view.dataset.nudgeBound = "1";
      view.addEventListener("pointerdown", () => {
        if (U.hintNudge) return;
        clearTimeout(nudgeTimer);
        nudgeTimer = setTimeout(tick, ms);
      });
    }
  }
  // 写真の中の、手がかりではないところを押したとき
  function missTap(e) {
    if (e.target.closest(".clue-spot")) return stopNudge(); // 手がかりを見つけたら、知らせるのをやめる
    const n = nudgeCfg().misses;
    if (!n || U.hintNudge) return;
    if (++missCount >= n) showNudge();
  }
  // BGM のボタンと「◀ 前の画面」を、投稿者の段のすぐ下に置く（Ver.5.5〜。「やること」が2行になっても重ならない）
  function placeFloatBtns() {
    const app = document.getElementById("app");
    const top = document.querySelector("#screen .story-view .story-top");
    if (!app || !top) return;
    app.style.setProperty("--story-float", Math.round(top.getBoundingClientRect().bottom - app.getBoundingClientRect().top + 6) + "px");
  }
  window.addEventListener("resize", placeFloatBtns);
  function goStory(d, swiped) {
    const n = U.story + d;
    if (n < 0 || n >= PHOTOS.length) return;
    U.story = n;
    U.zoom = false;
    U.slide = swiped ? d : 0;
    storyView();
  }
  // 左右のスワイプで写真を切り替える（拡大中は使わない）。
  // Ver.5.5〜：写真のまわりも含めて、指でもマウスでもスワイプできる。スワイプしたときは、写真の手がかりのタップにしない
  function bindSwipe(el) {
    if (!el) return;
    let x0 = null;
    let y0 = null;
    let swiped = false;
    el.addEventListener("pointerdown", (e) => {
      swiped = false;
      if (U.zoom || !e.isPrimary || (e.pointerType === "mouse" && e.button !== 0)) return;
      x0 = e.clientX;
      y0 = e.clientY;
      // 写真の外で指を離しても数える
      window.addEventListener("pointerup", end, { once: true });
    });
    const end = (e) => {
      if (x0 === null || !el.isConnected) return (x0 = null);
      const dx = e.clientX - x0;
      const dy = e.clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) {
        swiped = true;
        const d = dx < 0 ? 1 : -1;
        const n = U.story + d;
        if (n >= 0 && n < PHOTOS.length) setTimeout(() => goStory(d, true), 0);
      }
    };
    el.addEventListener("pointercancel", () => (x0 = null));
    // スワイプのあとに来るクリックは、手がかりを開かないように止める
    el.addEventListener("click", (e) => {
      if (!swiped) return;
      swiped = false;
      e.stopPropagation();
      e.preventDefault();
    }, true);
  }
  // 手がかりを拡大して見る → 調査メモに書く
  function clueView(id) {
    const c = T.clues[id];
    const p = PHOTOS.find((x) => x.id === c.photo);
    const spot = p && p.clues.find((x) => x.id === id); // p がないのは、写真に属さない手がかり（投稿の時刻 p_time。game-b で）
    const added = addClue(id);
    recordOpen("clue:" + id);
    // 写真①の標識をはじめて見つけたとき：拡大だけ見せて、その画面でワタルさんとの会話になる（説明の注釈は出さない。Ver.4.7〜）
    // 写真①の標識をはじめて見つけたとき：拡大だけ見せて、その画面でワタルさんとのクイズ（signTalk）→ マップで災害を選んで絞り込む（Ver.5.8 のあとで作り直し）
    if (added && S.stage === "choose" && id === T.mapUi.filters.sign.clue) return signTalk(id);
    // 写真③の誘導標識をはじめて調べたとき：標識の拡大で会話 → マップで港町マリンビルを強調（Ver.6.2 のあとで）
    if (added && c.guide && T.guideTalk) return guideTalk(id);
    // 拡大しない手がかり（inline。猫など。Ver.6.0 のあとで）：写真の画面のまま、その場所を丸で囲んで心の声で注釈を出す
    if (c.inline) return clueInline(id, added);
    const toMap = added && S.stage === "choose" && Object.values(T.mapUi.filters).some((f) => f.clue === id);
    // 写真②の海抜をはじめて調べたときは、心の声（mapUi.elevFound）を出して、タッチでマップへ（Ver.6.2 のあとで）
    const elevFound = toMap && id === T.mapUi.filters.elev.clue && T.mapUi.elevFound && T.mapUi.elevFound.length;
    let detail = "";
    // 標識は、名前の札（「避難場所 Evacuation Area」）のない平らな標識の絵（防災標識クイズと同じ。Ver.6.4 のあとで）
    if (c.sign) detail = `<div class="clue-sign-flat"><svg viewBox="-6 -6 112 152" role="img" aria-label="${esc(c.title || "")}">${signInScene(c.sign, 0, 0, 100, answerHz())}</svg></div>`;
    else if (c.plate) detail = `<div class="ts-plate-big">${plateFigure(c.plate)}</div>`;
    else if (c.guide) detail = `<div class="ts-guide-big">${guideFigure(GDIR())}</div>`;
    U.viewKey = "clue";
    K.render({
      noTop: true,
      bg: "dark",
      cls: "story-view clue-view clue-first",
      body: `${added ? "" : K.closeBtn()}
        <div class="clue-sheet">
          <!-- 「写真②」と手がかりの名前の見出しは出さない（Ver.6.3 のあとで。ユーザーの指示） -->
          <!-- 上の写真の切り抜きは出さない（Ver.6.4 のあとで。ユーザーの指示） -->
          <!-- 2回目からは、拡大した絵と説明の文（「調査メモに書いてあります」は出さない。Ver.6.4 のあとで） -->
          ${detail}
          <!-- 1回目は、説明の文・「調査メモに書きました」・「× 閉じる」を出さず、拡大した絵だけ（Ver.6.4 のあとで。ユーザーの指示。調査メモに書いたことは通知で知らせる） -->
          ${added ? "" : `<p class="clue-text">${esc(c.text)}</p>`}
        </div>`,
      // マップに使う手がかり：ボタンは出さず、説明を読み終えて下の会話の枠をタッチすると、そのままマップへ戻って反映する
      footer: elevFound
        ? ""
        : toMap
        ? `<button class="textbox ts-read-next" data-act="toMap" data-autofocus><span class="line" aria-label="${esc(T.sns.reflect)}"><span class="typed"></span><span class="untyped" aria-hidden="true">${esc(T.sns.reflect)}</span></span><span class="tap" aria-hidden="true">▼</span></button>`
        : `<button class="btn primary" data-act="back" data-autofocus>写真にもどる</button>`,
    });
    if (added) K.toast(T.sns.added);
    K.actions.back = storyView;
    // マップの照らし合わせに使う手がかりを新しく見つけたら、すぐマップに戻って反映する（Ver.4.6〜）
    const goMap = () => {
      U.viewKey = null;
      mapView();
    };
    // 「マップで、施設と照らし合わせてみよう」も1文字ずつ。出している途中で押したら、まず全文を出す（Ver.6.3 のあとで）
    const rt = typeBox(document.querySelector("#screen .ts-read-next"), T.sns.reflect);
    K.actions.toMap = goMap;
    void rt;
    // 海抜の説明のあとは、マップへゆるやかに切り替える（game-b）
    if (elevFound) sayOver(T.mapUi.elevFound, () => ((U.viewKey = null), crossfade(mapView)));
  }
  // 写真の画面のまま、タッチしたところに小さな丸（タッチの残像）を出して、心の声で注釈（c.text）を出す。注釈を閉じると丸も消える
  function clueInline(id, added) {
    const c = T.clues[id];
    if (added && c.memo) K.toast(T.sns.added);
    const photo = document.getElementById("storyPhoto");
    const spot = photo && photo.querySelector(`.clue-spot[data-arg="${id}"]`);
    if (spot) {
      spot.classList.add("got");
      spot.setAttribute("aria-label", spot.getAttribute("aria-label").replace(/（調べた）$/, "") + "（調べた）");
    }
    // タッチした位置（わからないとき〈キーボードなど〉は手がかりの範囲のまん中）
    const at = U.tapAt || (spot ? { x: parseFloat(spot.style.left) + parseFloat(spot.style.width) / 2, y: parseFloat(spot.style.top) + parseFloat(spot.style.height) / 2 } : null);
    U.tapAt = null;
    let mark = null;
    if (photo && at) {
      photo.insertAdjacentHTML("beforeend", `<span class="tap-mark" style="left:${at.x}%;top:${at.y}%" aria-hidden="true"></span>`);
      mark = photo.lastElementChild;
    }
    // 心の声（text）のあとに、会話と同じ形の lines（[話し手, 文] を並べたもの）を続けて出せる（Ver.6.0 のあとで）
    sayOver((c.text ? [c.text] : []).concat(c.lines || []), () => mark && mark.remove()); // text が空なら lines だけ（game-b で）
  }
  /* ---------- 写真①の標識の会話（Ver.4.7〜）：わかる → 穴埋め／わからない → 説明 → 同じ条件の施設を調べる ---------- */
  function signTalk(id) {
    const ST = T.signTalk;
    const c = T.clues[id];
    const p = PHOTOS.find((x) => x.id === c.photo);
    const spot = p.clues.find((x) => x.id === id);
    // 拡大した標識だけを出す（「写真①」と題は出さない。写真の切り抜きではなく、遠近感をつける前の平らな標識。Ver.6.0 のあとで）
    const zoom = `<div class="ts-sign-zoom"><svg class="ts-sign-flat" viewBox="-6 -6 112 152" role="img" aria-label="${esc(c.title)}">${signInScene(c.sign || "area", 0, 0, 100, answerHz())}</svg></div>`;
    // 後ろには、SNSの写真の画面をそのまま出す（背景の層 #bg に写しを置く。bg "snsback" のときだけ見える）
    snsBackdrop();
    const opts = { scene: T.scenes.search, bg: "snsback", cls: "ts-talk ts-sign-talk", cast: [], extra: zoom }; // 立ち絵は出さない（Ver.5.8 のあとで。標識の拡大と吹き出しだけ）
    S.signTalk = { choice: null, quiz: [] };
    logScene("signTalk");
    U.viewKey = "signTalk";
    K.toast(T.sns.added);
    // クイズのあと「ハザードマップに載っていたはずです」→ マップ（絞り込まずに）→ 説明のあと、写真①の標識の災害を選ぶ（hzPick）
    const common = () =>
      talk(ST.common, () => {
        snsBackdrop(false);
        U.viewKey = null;
        U.leadSaid = true; // ガイドのセリフは出さない
        U.hzIntro = true;
        mapView();
      }, opts);
    const explain = () => signExplain(zoom, () => talk(ST.explained, common, opts));
    const quiz = (n) => {
      if (n >= ST.quiz.length) return ST.know && ST.know.length ? talk(ST.know, common, opts) : common();
      const q = ST.quiz[n];
      pickScreen(q.blank, "me", q.options, (i) => {
        const right = i === q.answer;
        S.signTalk.quiz.push({ q: n, pick: q.options[i], right, at: now() });
        if (!right && q.explainOnWrong) return talk(q.wrong, explain, opts); // game-b：まちがえたら調べる（「わからない」と同じ説明へ）
        talk(right ? q.right : q.wrong, () => quiz(n + 1), opts);
      }, opts);
    };
    talk(ST.ask, () =>
      pickScreen(ST.prompt, "think", ST.choices.map((x) => x.label), (i) => {
        const ch = ST.choices[i];
        S.signTalk.choice = ch.id;
        logScene("signTalk:" + ch.id);
        if (ch.id === "know") return quiz(0);
        talk(ST.unknown, explain, opts);
      }, opts), opts);
  }
  // 写真③の誘導標識をはじめて調べたとき（Ver.6.2 のあとで）：signTalk と同じ形（平らな標識の拡大＋後ろにSNSの画面を暗くして）で会話。
  // マップの場面（stage choose）なら、マップに戻って港町マリンビルを強調し（U.bldgMark。そのあともずっと）、mapLines を出す。ほかの場面では写真に戻る
  function guideTalk(id) {
    const GT = T.guideTalk;
    const c = T.clues[id];
    const zoom = `<div class="ts-sign-zoom ts-guide-zoom">${guideFigure(GDIR())}</div>`;
    snsBackdrop();
    const opts = { scene: T.scenes.search, bg: "snsback", cls: "ts-talk ts-sign-talk", cast: [], extra: zoom };
    logScene("guideTalk");
    U.viewKey = "guideTalk";
    if (c.memo) K.toast(T.sns.added);
    talk(GT.lines, () => {
      snsBackdrop(false);
      U.viewKey = null;
      // 分かれ道の場面なら、地図に戻って港町マリンビルの札を強調し、forkLines（Ver.6.3 のあとで）
      if (S.stage === "fork" && GT.forkLines) {
        U.bldgMark = true;
        U.snsNav = false;
        U.current = forkView;
        forkView();
        return sayOver(GT.forkLines);
      }
      if (S.stage !== "choose") return storyView();
      U.bldgMark = true;
      U.bldgTalk = true;
      U.leadSaid = true; // ガイドのセリフは重ねない
      mapView();
    }, opts);
  }
  // SNSの写真の画面の写しを背景の層に置く（off：false で消す）。写しは押せず、id と data-act は消す
  function snsBackdrop(on = true) {
    const bg = document.getElementById("bg");
    const old = bg && bg.querySelector(".ts-sns-back");
    if (old) old.remove();
    const cur = document.querySelector("#screen .screen.story-view");
    if (!on || !bg || !cur) return;
    const c = cur.cloneNode(true);
    c.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
    c.querySelectorAll("[data-act]").forEach((el) => el.removeAttribute("data-act"));
    c.querySelectorAll(".tap-mark, .top-right, .top-menu-shade, .top-menu-list").forEach((el) => el.remove());
    c.querySelectorAll(".hint-nudge").forEach((el) => el.classList.remove("hint-nudge"));
    const wrap = document.createElement("div");
    wrap.className = "ts-sns-back";
    wrap.setAttribute("aria-hidden", "true");
    wrap.inert = true;
    wrap.appendChild(c);
    bg.appendChild(wrap);
    const from = cur.querySelector(".content");
    const to = c.querySelector(".content");
    if (from && to) to.scrollTop = from.scrollTop;
  }
  // 会話の中で選ぶ画面（下の枠に問いかけ、その上に選択肢）。who：枠の話し手（think は心の声）
  // 選ぶ画面などの吹き出しの文も1文字ずつ出す（Ver.6.3 のあとで）。吹き出しを押すと全文。戻り値の running()・finish() で途中かどうかを見る
  function typeBox(box, text) {
    if (!box) return { running: () => false, finish() {} };
    box.classList.add("typing");
    const t = K.typeVoice(box, text);
    box.addEventListener("click", (e) => {
      if (!t.running()) return;
      e.stopPropagation(); // 途中で押したときは、全文を出すだけ（次へ進まない）
      t.finish();
    });
    return t;
  }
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
        <div class="textbox ${ch ? "" : "think"} choice-prompt"${ch ? ` style="--c:${ch.color}"` : ""}>${ch ? `<span class="speaker" style="--c:${ch.color}">${esc(ch.name)}</span>` : ""}<span class="line" aria-label="${esc(prompt)}"><span class="typed"></span><span class="untyped" aria-hidden="true">${esc(prompt)}</span></span></div>`,
    });
    const box = document.querySelector("#screen .choice-prompt");
    typeBox(box, prompt);
    // 選択肢は、吹き出しの文が出きってから出す（game-b。途中で吹き出しを押して全文を出したときも、そこで出す）
    const list = document.querySelector("#screen .choice-list");
    if (box && list && box.classList.contains("typing")) {
      list.classList.add("choice-wait");
      const timer = setInterval(() => {
        if (!list.isConnected) return clearInterval(timer);
        if (box.classList.contains("typing")) return;
        clearInterval(timer);
        list.classList.remove("choice-wait");
        list.classList.add("choice-in");
      }, 50);
    }
    // 押した選択肢をオレンジに光らせてから、次へ進む（game-b。光っているあいだはほかを押せない）
    let picking = false;
    K.actions.pick = (i) => {
      if (picking) return;
      picking = true;
      const btn = document.querySelector(`#screen .choice-btn[data-arg="${i}"]`);
      if (btn) btn.classList.add("picked");
      if (list) list.classList.add("picking");
      setTimeout(() => onPick(Number(i)), T.ui.pickFlashMs || 450);
    };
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
          ${signPlates(["area"], "big", answerHz())}
          ${ST.explain.map((t) => `<p class="clue-text">${esc(t).replace(/\*\*([\s\S]+?)\*\*/g, "<b>$1</b>")}</p>`).join("")}
          ${T.signNote ? `<p class="small">${esc(T.signNote)}</p>` : ""}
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
  // 振り返りの帯の並び（SNSの写真・調べた場所）。見落としたものは空の帯（game-b）
  // hint：見落とした帯を押すと、その手がかりがあった写真を見せる（振り返りのときだけ。game-b）
  function refRows(tab, hint) {
    const M = T.memo;
    const one = (t, id) =>
      t ? `<li>${esc(t)}</li>` : hint && id ? `<li class="blank hint"><button class="ref-hint-btn" data-act="refHint" data-arg="${id}" aria-label="${esc(T.reflection.hint.aria)}"><span>${esc(T.reflection.hint.tap)}</span></button></li>` : `<li class="blank" aria-label="見つけていない"></li>`;
    const rows = (list) => `<ul class="memo-rows">${list.map((x) => (Array.isArray(x) ? one(x[0], x[1]) : one(x))).join("")}</ul>`;
    // 「写真①：」と（ ）の中の文は出さない
    const short = (t) => t.replace(/^写真[①-⑨]：/, "").replace(/（[^）]*）/g, "");
    if (tab === "photo") return rows(memoClues().map((id) => [hasClue(id) ? short(T.clues[id].memo) : "", id]));
    const v = S.visits.find((x) => x.fac === T.answer);
    const road = (r) => `${T.fork.names[r.road]}：${r.right ? M.visitRight : M.visitWrong}`;
    const ok = S.roads.find((r) => r.right);
    return rows([
      v ? `${T.facilities[v.fac].name}：${M.visitRight}` : "",
      ...S.roads.filter((r) => !r.right).map(road), // まちがえた道は、通ったときだけ
      ok ? road(ok) : "",
    ]);
  }
  // 振り返りの1ページの形（game-b。ユーザーの見本）：タブはなくし、オレンジの見出しの下に「街中の標識」のカード、「SNSの写真」の帯を1枚の紙に続けて並べる（見本どおり「調べた場所」は入れていない）
  function refPage(pop, hint) {
    const tabs = T.memo.tabs;
    const label = (id) => `<p class="ref-label">${esc((tabs.find((t) => t.id === id) || {}).label || "")}</p>`;
    return `<div class="notebook"><div class="nb-paper ref-page" style="--tc:${tabs[0].color}">
        ${label("kinds")}<div class="ref-cards"><ul class="dex-grid">${dexCards(pop, true, hint)}</ul></div>
        ${label("photo")}${refRows("photo", hint)}
      </div></div>`;
  }
  // pop：防災の知識のカードを1枚ずつ出す（振り返りで、はじめて出したとき）
  function memoContent(pop) {
    const M = T.memo;
    const tab = U.memoTab;
    const empty = `<p class="memo-empty">${esc(M.empty)}</p>`;
    let html = "";
    // game-b：振り返りのノートでは、手に入る手がかりをシナリオで出会う順に1行ずつ並べ、見落としたものは空の行のまま（何を見落としたかがわかるように）
    if (U.memoRef && tab !== "kinds") {
      html = refRows(tab);
    } else if (tab === "photo") {
      const all = memoClues();
      const got = all.filter(hasClue);
      // game-b：ボタンの絵文字（📱）と「見つけた手がかり（n/all）」の数はなくした
      // game-b：「SNSの写真を見る」のボタンもなくした（写真は下のバーから開く）
      html = `${got.length ? `<ul class="memo-ul">${got.map((id) => `<li>${esc(T.clues[id].memo)}</li>`).join("")}</ul>` : empty}`;
    } else if (tab === "town") {
      const items = [
        ...S.visits.map((v) => `<li>${esc(T.facilities[v.fac].name)}：${esc(v.right ? M.visitRight : M.visitWrong)}</li>`),
        ...S.roads.map((r) => `<li>${esc(T.fork.names[r.road])}：${esc(r.right ? M.visitRight : M.visitWrong)}</li>`),
      ];
      html = items.length ? `<ul class="memo-ul">${items.join("")}</ul>` : empty;
    } else {
      // game-b：防災の知識は、振り返りの「あなたにも役立つ防災メモ」と同じカードの並び（押すと、くわしい説明）
      html = `<ul class="dex-grid">${dexCards(pop)}</ul>`;
    }
    // game-b：上の「🎯 やること」の行はなくした
    return K.notebook(M.tabs, tab, html);
  }
  // タブを替えるときは、画面を描き直さず、ノートだけ差し替える（描き直すと画面の出てくる動きでチカチカするため。game-b）
  // ノートの紙とタブはそのまま残し、紙の中身・タブの選ばれた見た目・紙の色だけを替える（ノートを丸ごと作り直さない）
  function swapNotebook() {
    const nb = document.querySelector("#screen .notebook");
    const paper = nb && nb.querySelector(".nb-paper");
    if (!paper) return false;
    const tmp = document.createElement("div");
    tmp.innerHTML = memoContent();
    const np = tmp.querySelector(".nb-paper");
    if (!np) return false;
    paper.innerHTML = np.innerHTML;
    paper.style.setProperty("--tc", np.style.getPropertyValue("--tc"));
    paper.scrollTop = 0;
    nb.querySelectorAll(".nb-tab").forEach((t) => {
      const on = t.dataset.arg === U.memoTab;
      t.classList.toggle("on", on);
      t.setAttribute("aria-selected", on);
    });
    return true;
  }
  function memoView() {
    U.memoRef = false;
    recordOpen("memo");
    // game-b：本編の調査メモも、振り返りと同じ1ページの形（タブなし・A判で大きさ固定・見落としは空の帯）
    const page = T.reflection.memoNotebook === "page";
    const inner = page ? `<section class="ts-ref-memo ts-ref-page ts-memo-page">${refPage(null)}</section>` : memoContent();
    exRender("memo", `${K.closeBtn()}${inner}`, { overlay: true, active: "memo", cls: "memo-view" });
    K.actions.memoTab = (t) => {
      U.memoTab = t;
      if (!swapNotebook()) memoView();
    };
    K.actions.openSns = () => openStory(memoView);
    K.actions.dexOpen = (k) => dexDetail(k, memoView);

    K.actions.back = backToCurrent;
  }

  /* ---------------- 施設マップ（駅の南。施設を選ぶ） ---------------- */
  // 写真の手がかりと照らし合わせて、条件に合わない理由を返す（見つけた手がかりだけ使う）
  // 写真①の標識を見つけてから、クイズを終えるまでのあいだ（このあいだはマップで絞り込まない。Ver.5.8 のあとで）
  const signHold = () => hasClue(T.mapUi.filters.sign.clue) && !S.signQuizDone;
  // 絞り込みに使う手がかり（見つけていて、絞り込みを止めていないもの）
  const useClue = (id) => hasClue(id) && !signHold();
  function misses(k) {
    const f = T.facilities[k];
    const F = T.mapUi.filters;
    const out = [];
    if (useClue(F.sign.clue) && !signMatch(f)) out.push(F.sign.miss);
    if (useClue(F.elev.clue) && f.elevation !== T.match.elevation) out.push(F.elev.miss);
    return out;
  }
  function visitOf(k) {
    return S.visits.find((v) => v.fac === k);
  }
  // 施設の防災標識（と「施設の種類」の（津波避難ビル）などの注記）は、写真の標識（p1_sign）を調べてから見られる（Ver.4.6〜）
  const signsKnown = () => hasClue(T.mapUi.filters.sign.clue);
  // 施設の一覧と照らし合わせは、写真の手がかりを1つ見つけてから出す（Ver.4.6〜）
  // 施設マップの題・ピン・施設の一覧は、写真①の標識を調べてクイズ（signTalk）を終えるまで出さない（Ver.5.5〜）
  const pinsShown = () => signsKnown();
  const listShown = () => pinsShown() && Object.values(T.mapUi.filters).some((f) => useClue(f.clue));
  // 行けるのは、写真の手がかりで1つに絞りこめた施設（正解の浜通り公民館）だけ（Ver.4.8〜）
  const canGo = (k) => matchCount() === 1 && !misses(k).length && k === T.answer && !pickWrong(); // game-b：正解の施設だけ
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
        ${canGo(k) ? `<button class="btn primary ts-go" data-act="go">${esc(M.go)}</button>` : `<p class="small ts-go-locked">${esc(M.goLocked)}</p>`}
      </div>`;
  }
  // 写真①の標識の条件（Ver.5.8 のあとで）：プレイヤーが選んだ災害（S.hzPick）にすべて対応している避難場所。
  // 正しく選べば2か所。多く選ぶと消えすぎ、少なく選ぶと残る（まちがえても、選んだとおりに絞り込む）
  const hzPicked = () => S.hzPick || T.match.hazards;
  // game-b：選んだ災害と、施設の標識の○が「ちょうど同じ」ときだけ当てはまる（それまでは、選んだ災害をすべて含めば当てはまった。選び足りなくても正解に着けたため）
  const sameHz = (a, b) => a.length === b.length && a.every((h) => b.includes(h));
  const signMatch = (f) => f.signs.includes("area") && sameHz(hzPicked(), f.emergency);
  // 選んだ災害が写真①の標識とちがうとき（game-b）。絞り込みを見せたあと、選び直す画面をもう一度出す
  const pickWrong = () => !!S.hzPick && !sameHz(S.hzPick, T.match.hazards);
  const matchCount = () => FAC.filter((k) => !misses(k).length).length;
  // 照らし合わせの欄。写真①の標識は「指定緊急避難場所 → 対応する災害」の2段で絞り込む（Ver.4.7〜。demo のときはアニメーション）
  function filterBox(demo) {
    const M = T.mapUi;
    const D2 = M.demo;
    const on = Object.values(M.filters).filter((f) => useClue(f.clue));
    if (!on.length) return `<p class="ts-filter none">${esc(M.filterNone)}</p>`;
    const n1 = FAC.filter((k) => T.facilities[k].emergency.length).length;
    const n2 = FAC.filter((k) => signMatch(T.facilities[k])).length;
    const cnt = () => ""; // 「○か所」の札は出さない（Ver.6.4 のあとで。ユーザーの指示。文言は D2.count に残す）
    const sign = useClue(M.filters.sign.clue)
      ? `<div class="tf-steps">
          <p class="tf-step s1"><span class="tf-check">✔</span><span class="tf-l">${esc(D2.step1)}</span>${cnt(n1)}</p>
          <div class="tf-step s2"><p><span class="tf-check">✔</span><span class="tf-l">${esc(D2.step2)}</span>${cnt(n2)}</p>${hzTable(hzPicked())}
            ${S.hzPick && (matchCount() !== 1 || pickWrong()) ? `<button class="btn ts-hz-redo" data-act="hzRedo">${esc(M.hzPick.redo)}</button>` : ""}</div>
        </div>`
      : "";
    const chips = on.filter((f) => f !== M.filters.sign).map((f) => `<span class="tf-chip">✔ ${esc(f.label)}</span>`).join("");
    return `<div class="ts-filter ${demo ? "ts-demo" : ""}"><p class="tf-title">${esc(sign ? D2.title : M.filterTitle)}</p>${sign}${chips}</div>`;
  }
  // 絞り込みの動きのあいだはほかの操作を止め、終わったら（またはタッチしたら）ひとこと
  // 写真①の標識の場所が対応する災害を選ぶ（Ver.5.8 のあとで）。マップの上に、さっきの標識と災害のボタンを出す。選んだとおりに絞り込む
  // redo：選び直し（Ver.5.8 のあとで。1つに絞りこめないときに、照らし合わせの欄のボタンから。前に選んだ災害を選んだ状態で出す）
  // force：選び直さないといけないとき（選んだ災害がちがったとき。game-b）。「選び直さずにもどる」を出さない
  function hzPick(redo, force) {
    const M = T.mapUi;
    const scr = document.getElementById("screen");
    if (!scr || U.viewKey !== "map") return redo ? null : (U.hzAsked = false);
    const picked = new Set(redo && S.hzPick ? S.hzPick : []);
    scr.insertAdjacentHTML(
      "beforeend",
      `<div class="ts-voice ts-hz-pick" role="dialog" aria-label="${esc(M.hzPick.prompt)}">
        <div class="ts-hz-card">
          ${signPlates(["area"], "big", answerHz())}
          <div class="ts-hz-btns" role="group" aria-label="${esc(M.hzPick.prompt)}">
            ${T.hazards.map((h) => `<button class="ts-hz-btn" data-hz="${h.id}" aria-pressed="${picked.has(h.id)}"><span>${esc(h.name).replace(/(・|大規模な)/g, "$1<wbr>")}</span></button>`).join("")}
          </div>
          <button class="btn primary ts-hz-ok"${picked.size ? "" : " disabled"}>${esc(M.hzPick.ok)}</button>
          ${redo && !force ? `<button class="btn ts-hz-cancel">${esc(M.hzPick.cancel)}</button>` : ""}
        </div>
        <div class="textbox think ts-hz-prompt"><span class="line" aria-label="${esc(M.hzPick.prompt)}"><span class="typed"></span><span class="untyped" aria-hidden="true">${esc(M.hzPick.prompt)}</span></span></div>
      </div>`
    );
    const el = scr.querySelector(".ts-hz-pick");
    typeBox(el.querySelector(".ts-hz-prompt"), M.hzPick.prompt);
    const ok = el.querySelector(".ts-hz-ok");
    el.querySelectorAll(".ts-hz-btn").forEach((b) =>
      b.addEventListener("click", () => {
        const id = b.dataset.hz;
        if (picked.has(id)) picked.delete(id);
        else picked.add(id);
        b.setAttribute("aria-pressed", picked.has(id));
        ok.disabled = !picked.size;
      })
    );
    ok.addEventListener("click", () => {
      if (!picked.size) return;
      S.hzPick = T.hazards.map((h) => h.id).filter((h) => picked.has(h)); // 表の順にそろえる
      S.signQuizDone = true; // ここから絞り込む
      logScene((redo ? "hzRedo:" : "hzPick:") + S.hzPick.join(","));
      if (!sameHz(S.hzPick, T.match.hazards)) S.hzMiss = true; // game-b：口コミの分岐に使う
      el.remove();
      // 選び直したときも、絞り込みのアニメーションを最初から見せる
      U.dimShown.sign = false;
      U.oneShown = false;
      U.goReady = false;
      U.mapSel = null;
      U.demo = true;
      mapView();
    });
    const cancel = el.querySelector(".ts-hz-cancel");
    if (cancel) cancel.addEventListener("click", () => el.remove());
  }
  // 1つに絞りこめて「よし、行ってみよう」と言ったあと、スクロールしなくても押せる場所に出す「ここへ行く」（Ver.5.8 のあとで）
  function goFloat() {
    if (!U.goReady || matchCount() !== 1) return "";
    const k = FAC.find((x) => !misses(x).length);
    if (!canGo(k)) return "";
    const M = T.mapUi;
    return `<div class="ts-go-float"><button class="btn primary big ts-go" data-act="goNow">${esc(T.facilities[k].name)}へ行く</button></div>`;
  }
  // 手がかりのどちらか一方だけを使っているときに、1回だけ心の声で「あともう少し手がかりがあれば…」
  function moreVoice() {
    const F = T.mapUi.filters;
    const used = [F.sign.clue, F.elev.clue].filter((c) => useClue(c)).length;
    if (used !== 1 || U.moreSaid || !T.mapUi.moreVoice || U.viewKey !== "map") return;
    U.moreSaid = true;
    sayOver(T.mapUi.moreVoice);
  }
  function afterDemo(ms, text, next) {
    const scr = document.getElementById("screen");
    scr.insertAdjacentHTML("beforeend", `<div class="ts-block" aria-hidden="true"></div>`);
    const blk = scr.querySelector(".ts-block");
    let done = false;
    const fin = () => {
      if (done) return;
      done = true;
      clearTimeout(t);
      if (blk.isConnected) blk.remove();
      if (U.viewKey === "map" && blk.ownerDocument.contains(scr)) sayOver(text, next, "me");
    };
    const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setTimeout(fin, reduce ? 0 : ms);
    blk.addEventListener("click", fin);
  }
  const PIN_IN_MS = 1600; // 絞り込みの前に、ピンと施設名が出てくる時間（style.css の .ts-demo-sheet の遅れと合わせる）
  function mapView() {
    S.place = "map";
    const M = T.mapUi;
    const demo = !!U.demo;
    U.demo = false;
    // 新しく使えるようになった条件だけ、候補が薄くなる動きを見せる
    // ピンを出す前（標識のクイズの前）に見つけた手がかりは、ピンが出てから一緒に絞り込む
    const fresh = pinsShown() ? Object.entries(M.filters).filter(([key, f]) => useClue(f.clue) && !U.dimShown[key]) : [];
    const animate = fresh.length > 0 && U.viewKey !== "map";
    fresh.forEach(([key]) => (U.dimShown[key] = true));
    // 施設の一覧（カード）は Ver.5.8 のあとでなくした（標識はマップの名前の札の下に出す）。作り方は残しておく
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
         <div class="ts-map-head"><p class="map-title">${pinsShown() ? esc(M.title) : ""}</p>${timeChip()}</div>
         <div class="map-box">${townMap(animate)}</div>
         ${elevLegend()}
         ${listShown() ? filterBox(demo) : ""}
         ${U.mapSel ? facCard(U.mapSel) : ""}
       </div>`,
      { self: mapView, hint: M.lead, cls: "map-view" + (U.mapIntro ? " ts-map-intro" : "") + (demo ? " ts-demo-sheet" : ""), bubble: goFloat() }
    );
    // 絞り込んだ結果のひとこと（写真①の標識のアニメーションのあと。または候補が1つになったとき。1つになったときは1回だけ）
    const n = matchCount();
    // game-b：選んだ災害がちがったら、絞り込みを見せたあと「もう一度よく見てみよう」→ 選び直す画面へ（ちがう施設が1つだけ残っても、行けない）
    if (demo && pickWrong()) {
      afterDemo(3600 + PIN_IN_MS, n === 0 ? [M.demo.none, M.demo.wrong] : [M.demo.wrong], () => hzPick(true, true));
      return;
    }
    const sayOne = n === 1 && !U.oneShown;
    // 標識で絞り込んだあとに、写真②の海抜で絞り込んだとき（Ver.6.2 のあとで）：「3.0mって書いてあるから…」→ 1つなら「…！場所が一つに絞られたぞ」…
    const elevNow = !demo && animate && fresh.some(([key]) => key === "elev");
    if (demo || (animate && (sayOne || elevNow))) {
      if (n === 1) U.oneShown = true;
      if (demo) {
        // ピンと施設名が出きってから、照らし合わせの欄までスクロールして絞り込みを見せる（Ver.5.5〜）
        setTimeout(() => {
          const box = document.querySelector("#screen .ts-demo-sheet .ts-filter");
          if (box) box.scrollIntoView({ block: "start", behavior: "smooth" });
        }, PIN_IN_MS);
      }
      // 手がかり（標識・海抜）のどちらか一方だけで絞り込んだときは「あともう少し手がかりがあれば…」（心の声。1回だけ。Ver.6.0 のあとで）
      const more = () => moreVoice();
      // 1つに絞りこめたら「よし、行ってみよう」→ すぐ押せる場所に「ここへ行く」を出す（Ver.5.8 のあとで）
      const ready = () =>
        sayOver(M.goVoice, () => {
          U.goReady = true;
          U.leadSaid = true; // 描き直したときにガイドのセリフを重ねない
          U.mapSel = FAC.find((k) => !misses(k).length);
          mapView();
        }, "me");
      // 海抜のときは「よし、行ってみよう」を言わずに、すぐ「ここへ行く」を出す
      const goNow = () => {
        U.goReady = true;
        U.leadSaid = true;
        U.mapSel = FAC.find((k) => !misses(k).length);
        mapView();
      };
      if (elevNow) afterDemo(1500, [["me", M.elevVoice, { low: true }], ...(n === 1 ? M.elevOne || [] : [])], n === 1 ? goNow : n > 1 ? more : null);
      else afterDemo(demo ? 3600 + PIN_IN_MS : 1500, n === 1 ? M.demo.one : n === 0 ? M.demo.none : fill(M.demo.some, { n }), n === 1 ? ready : n > 1 ? more : null);
    } else if (U.bldgTalk && !animate) {
      // 写真③の誘導標識のあと（Ver.6.2 のあとで）：港町マリンビルを強調したマップで、ひとこと
      U.bldgTalk = false;
      sayOver(T.guideTalk.mapLines);
    } else if (signHold() && U.hzIntro && !U.hzAsked) {
      // クイズのあとマップに移ったら（Ver.5.8 のあとで）：ピンが出てから説明のセリフ → 写真①の標識の場所が対応する災害を選ぶ → 選んだとおりに絞り込む
      U.hzAsked = true;
      const blk = document.getElementById("screen");
      setTimeout(() => {
        if (U.viewKey !== "map" || !blk.isConnected) return (U.hzAsked = false);
        sayOver(M.hzTalk, hzPick, "me");
      }, 1000);
    } else if (!pinsShown() && elevShown() && !U.elevSaid) {
      // 標識より先に海抜を見つけてマップに戻ったとき（Ver.5.8 のあとで）：海抜の地図でひとこと。ガイドの文は出さない
      U.elevSaid = true;
      U.leadSaid = true;
      sayOver([["me", M.elevVoice, { low: true }]], moreVoice);
    } else if (!U.mapIntro && !U.leadSaid) {
      // ガイドの文は、はじめてマップに戻ったときに1回だけセリフで出し、そのあとはヒントボタン（💡）から見る（Ver.5.3〜）
      // Ver.6.3 のあとで、マップに戻ったときには出さないようにした（ユーザーの指示。ヒントボタン💡からは今までどおり見られる）
      U.leadSaid = true;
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
    a.go = () => U.mapSel && canGo(U.mapSel) && goFacility(U.mapSel);
    a.hzRedo = () => hzPick(true);
    a.goNow = () => {
      const k = FAC.find((x) => !misses(x).length);
      if (U.goReady && matchCount() === 1 && canGo(k)) goFacility(k);
    };
    a.back = null;
  }

  /* ---------------- 施設の近くへ移動（Ver.4.8〜：行けるのは絞りこめた正解の施設だけ。施設の背景や見比べは出さない） ---------------- */
  function goFacility(k) {
    const f = T.facilities[k];
    S.time += T.timeCost.facility;
    S.place = k;
    S.visits.push({ fac: k, right: k === T.answer, at: now() });
    logScene("fac:" + k);
    U.viewKey = null;
    setScene("ts-fac", K.hasImage(sceneFile("arrive")) ? sceneArt("arrive") : "", []); // 背景は写真②の場所の絵（Ver.6.6 のあとで。backgrounds.arrive）
    // 場面の曲を小さくして足音を鳴らし、鳴らし終わってから会話を出す（Ver.6.3 のあとで。足音のあいだは人物と吹き出しを隠す：最初の行の wait）
    const SN = T.sounds;
    const ms = SN.walk ? SN.walkMs || 3000 : 0;
    if (ms) {
      K.duckMusic(SN.walkDuck == null ? 0.3 : SN.walkDuck);
      const step = K.playSe(SN.walk, 0.9);
      setTimeout(() => {
        if (step) step.pause();
        K.duckMusic(1);
      }, ms);
    }
    // { photo: 写真の番号 } は、標識などを重ねた SNSの写真の絵にする（photoHtml）
    const lines = T.arrive.right.map((l, i) => {
      const o = Object.assign({}, l[2]);
      if (i === 0 && ms) o.wait = ms;
      if (typeof o.photo === "number") {
        o.photoHtml = photoSvg(PHOTOS[o.photo - 1]);
        delete o.photo;
      }
      return [l[0], l[1], o];
    });
    // 場所の名前（placeTop）は出さない（Ver.6.3 のあとで）
    talk(lines, () => (T.arrive.toFork ? K.transition(T.arrive.toFork, forkStart) : forkStart()), talkOpts(""));
  }
  /* ---------------- 分かれ道（2択） ---------------- */
  function forkStart() {
    S.stage = "fork";
    logScene("fork");
    forkView();
    // 地図を出したときの会話（Ver.6.3 のあとで）
    // 続けて、写真③の誘導標識を見つけていれば思い出す会話（fork.recall）、まだなら「もう一度SNSの写真を…」（fork.notYet）のあと「やること」を変える
    const more = guideFound() ? T.fork.recall : T.fork.notYet;
    const after = () => {
      if (!guideFound()) {
        S.forkLook = true;
        U.snsNav = true; // 下のバーの「SNSの写真」を矢印で示す（押すまで。Ver.6.3 のあとで）
        forkView();
      }
    };
    const lines = (T.fork.talk || []).concat(more || []);
    if (lines.length) sayOver(lines, after);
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
         ${Fk.lead ? K.thinkBubble(Fk.lead) : ""}
         <div class="map-box">${forkMap()}</div>
         ${Fk.note ? `<p class="small">${esc(Fk.note)}</p>` : ""}
         ${Fk.hint ? `<p class="pt-info">${esc(Fk.hint)}</p>` : ""}
         ${Fk.decide ? `<button class="btn primary ts-decide-btn" data-act="decide">${esc(Fk.decide)}</button>` : `<div class="ts-road-btns">${btn("straight")}${btn("tower")}</div>`}
         ${Fk.photoBtn ? `<div class="ts-fork-photos">${photoButtons([3])}</div>` : ""}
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
    // 「進む道を決める」→「どちらに進もう？」で道A・道Bを選ぶ（Ver.6.3 のあとで）
    a.decide = () => {
      const ov = document.createElement("div");
      ov.className = "modal";
      ov.innerHTML = `<div class="modal-box ts-road-pick" role="dialog" aria-modal="true">
          <p class="modal-title">${esc(Fk.pickTitle)}</p>
          <div class="ts-road-btns">${["straight", "tower"].map((id) => btn(id).replace('data-act="hot"', `data-m="${id}"`)).join("")}</div>
          <div class="row"><button class="btn" data-m="no">${esc(Fk.pickCancel)}</button></div>
        </div>`;
      document.body.appendChild(ov);
      ov.querySelector("[data-m]").focus();
      ov.addEventListener("click", (e) => {
        const m = e.target.closest("[data-m]");
        if (!m) return;
        ov.remove();
        if (m.dataset.m !== "no") chooseRoad(m.dataset.m);
      });
    };
    a.photoN = (n) => openStory(forkView, Number(n) - 1);
    a.back = null;
  }
  const guideFound = () => S.clues.some((id) => T.clues[id] && T.clues[id].guide);
  // 分かれ道のまわりの地図（Ver.5.8 のあとで、ユーザーの道の地図の絵〈1000×1000〉の上に、施設・現在地・道の札を重ねる。標識の場所は出さない）
  function forkMap() {
    const Fk = T.fork;
    const M = Fk.map;
    const road = (id, m) =>
      `<g class="ts-road tap" data-act="hot" data-arg="${id}" role="button" tabindex="0" aria-label="${esc(Fk.names[id])}">
        <path class="hit" d="${m.d}"/><path class="rd" d="${m.d}"/><path class="rd-blink" d="${m.blink || m.d}"/>
        <g class="rd-label"><rect x="${m.label.x - 62}" y="${m.label.y - 34}" width="124" height="64" rx="32"/><text x="${m.label.x}" y="${m.label.y + 12}" text-anchor="middle">${esc(Fk.names[id])}</text></g></g>`;
    // 施設はピンと名前の札（施設マップと同じ書き方。Ver.6.3 のあとで。それまでは四角と名前）。
    // ピンの先は施設の四角（x・y・w・h）のまん中より少し下、札はその下。津波避難ビルの標識は、写真③の誘導標識を調べたあとだけ札の下に出す
    const place = (p) => {
      const name = T.facilities[p.id].name;
      const tx = p.x + p.w / 2;
      const ty = p.y + p.h / 2 + 20;
      const lx = p.lx || tx;
      const ly = ty + 46;
      const w = name.length * 33 + 56;
      const lh = 62;
      const bldg = p.bldg && guideFound();
      const S2 = 56;
      const sign = bldg
        ? `<rect x="${lx - S2 / 2 - 3}" y="${ly + lh / 2 + 5}" width="${S2 + 6}" height="${S2 + 6}" rx="6" fill="#fff"/><svg x="${lx - S2 / 2}" y="${ly + lh / 2 + 8}" width="${S2}" height="${S2}" viewBox="0 0 100 100">${pictoInner("tsunamiBldg")}</svg>`
        : "";
      return `<g class="ts-fk-place${U.bldgMark && p.id === T.guideTalk.mark ? " ts-bldg-mark" : ""}">
        <path class="tp-drop" transform="translate(${tx} ${ty})" d="M0 0 L-27 -41 A33 33 0 1 1 27 -41 Z"/><circle class="tp-dot" cx="${tx}" cy="${ty - 61}" r="15"/>
        <rect class="tp-label" x="${lx - w / 2}" y="${ly - lh / 2}" width="${w}" height="${lh}" rx="28"/>
        <text class="tp-name" x="${lx}" y="${ly + 10}" text-anchor="middle">${esc(name)}</text>${sign}</g>`;
    };
    const h = M.here;
    return `<svg class="map-svg ts-fork-map ts-fork-img" viewBox="0 0 1000 1000" role="img" aria-label="${esc(Fk.mapTitle)}（架空の模式図）">
      <image href="${BGD.dir + M.image}" width="1000" height="1000"/>
      ${road("straight", M.straight)}${road("tower", M.tower_road)}
      ${M.places.map(place).join("")}
      <g class="ts-here"><circle cx="${h.x}" cy="${h.y}" r="30"/><circle cx="${h.x}" cy="${h.y}" r="11" fill="#fff"/>
        <text x="${h.x - 40}" y="${h.y - 38}" text-anchor="end">${esc(Fk.here)}</text></g>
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
    if (right) {
      // 道A（正解）：背景はSNSの写真（T.straight.photo の番号。標識などを重ねた絵）。Ver.6.4 のあとで。それまでは背景なし
      // 会話のあと、文字だけの画面（toBench）は、書いてあるときだけはさむ（今は空。そのまま再会へ）
      // straight.bg に背景の名前（backgrounds の arrive など）を書くと、その絵を背景にする（Ver.6.6 のあとで。写真より先）
      const bgk = T.straight.bg && BGD[T.straight.bg] && K.hasImage(sceneFile(T.straight.bg)) ? T.straight.bg : null;
      const sp = !bgk && T.straight.photo && PHOTOS[T.straight.photo - 1];
      const art = bgk ? sceneArt(bgk) : !sp ? "" : `<svg class="town-art" viewBox="0 0 360 640" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${K.hasImage(sp.image) ? `<image href="${esc(sp.image)}" x="0" y="0" width="360" height="640" preserveAspectRatio="xMidYMid slice"/>` : photoArt(sp.id)}${photoOverlay(sp)}</svg>`;
      setScene("ts-road-a" + (bgk ? "-" + bgk : sp ? "-p" + sp.id : ""), art, []);
      const extra = placeTop(T.straight.name, "");
      // { photo: 写真の番号 } は標識などを重ねた SNSの写真の絵に。{ hide: true } の行から立ち絵を消す（Ver.6.4 のあとで）
      const lines = T.straight.right.map((l) => {
        const o = Object.assign({}, l[2]);
        if (typeof o.photo === "number") {
          o.photoHtml = photoSvg(PHOTOS[o.photo - 1]);
          delete o.photo;
        }
        return [l[0], l[1], o];
      });
      // 道Aへ進むときも足音を鳴らし、鳴らし終わってから会話を出す（Ver.6.9 のあとで。公民館へ行くときと同じ）
      const SN = T.sounds;
      const ms = SN.walk ? SN.walkMs || 3000 : 0;
      if (ms && lines.length) {
        K.duckMusic(SN.walkDuck == null ? 0.3 : SN.walkDuck);
        const step = K.playSe(SN.walk, 0.9);
        setTimeout(() => {
          if (step) step.pause();
          K.duckMusic(1);
        }, ms);
        lines[0][2].wait = Math.max(lines[0][2].wait || 0, ms);
      }
      const cut = lines.findIndex((l) => l[2].hide);
      const segs = cut < 0 ? [{ cast: CAST, lines }] : [{ cast: CAST, lines: lines.slice(0, cut) }, { cast: [], lines: lines.slice(cut) }];
      return talkSegments(segs.filter((g) => g.lines.length), () => (T.straight.toBench ? K.transition(T.straight.toBench, toGreenway) : toGreenway()), talkOpts(extra));
    }
    // 道B（まちがい）：景色の背景と写真④との見比べは出さない（Ver.4.8〜）
    // game-b：背景を、深い緑の森の絵（forestArt。ゲームで描いた仮の絵）に
    setScene("ts-road-b", forestArt(), []);
    const extra = placeTop(T.tower.name, "");
    addWrong("road:tower");
    talk(T.tower.wrong, () => (needRescue() ? rescue() : K.transition(T.tower.back, forkView)), talkOpts(extra));
  }

  /* ---------------- 浜通り緑道 ---------------- */
  // 浜通り緑道に着いたら、そのままコウキを見つけて再会（Ver.4.7〜。ベンチを探す謎解きはなくした。Ver.4.9〜 写真⑤もなくした）
  // Ver.6.4 のあとで：道Aの会話のあとは、調査の曲を少しずつ止め、足音を鳴らしながら画面を暗くして、再会の場面がふわっと出てくる
  // （再会の場面の曲は、あとで決める。今は曲なし）
  function toGreenway() {
    S.stage = "bench";
    S.place = "bench";
    logScene("bench");
    const SN = T.sounds;
    const ms = SN.walk ? SN.walkMs || 3000 : 0;
    K.musicOff();
    // 再会の場面の曲は、場面が明るくなり始めるころから（Ver.6.9 のあとで。鳴らし始めはタップのうちにする）
    if (SN.reunion) K.playMusic(SN.reunion, SN.reunionVolume, Math.max(700, ms - 1000));
    if (ms) {
      const step = K.playSe(SN.walk, 0.9);
      setTimeout(() => step && step.pause(), ms);
    }
    let foot = null;
    blackout(
      () => {
        foundKoki();
        foot = document.querySelector("#screen .footer");
        if (foot) foot.classList.add("ts-wait");
      },
      ms,
      () => foot && foot.classList.replace("ts-wait", "ts-appear")
    );
  }
  // 画面をいったん暗くして（約0.6秒）、暗いまま待ち、次の場面を描いてからふわっと明るくする（Ver.6.4 のあとで）
  // total：暗くし始めてから明るくし始めるまで（足音の長さに合わせる。足音は明るくなる途中で止まる）
  // label：暗いあいだに、まん中に出す文字（「後日」など）
  function blackout(next, total, done, label) {
    const app = document.getElementById("app");
    const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!app || reduce) {
      next();
      if (done) done();
      return;
    }
    const f = document.createElement("div");
    f.className = "ts-fade ts-black";
    f.setAttribute("aria-hidden", "true");
    if (label) f.innerHTML = `<p class="ts-black-text">${esc(label)}</p>`;
    app.appendChild(f);
    void f.offsetWidth;
    f.classList.add("in");
    setTimeout(() => {
      next();
      f.classList.add("out");
      setTimeout(() => {
        f.remove();
        if (done) done();
      }, 1300);
    }, Math.max(700, (total || 0) - 1000));
  }

  /* ---------------- 2回間違えたとき：コウキから電話（救済） ---------------- */
  function rescue() {
    const R = T.rescue;
    S.called = true;
    logScene("rescue");
    U.viewKey = null;
    K.loopSe(T.sounds.ring); // 「（着信音）」から、電話に出るまでバイブの音（Ver.5.2〜）
    talk(
      [["sys", "（着信音）"], ["wataru", R.ring]],
      () => {
        K.render({
          scene: T.scenes.call,
          bg: "town-dim",
          cls: "ts-call-ring",
          body: callPhone(R, R.ringing, false, true), // コウキからの電話もスマホの画面（Ver.5.0〜）
          footer: `<button class="btn primary big" data-act="go" data-autofocus>${esc(R.answer)}</button>`,
        });
        K.actions.go = () => {
          K.stopLoopSe();
          talk(
            R.lines,
            () => {
              K.render({
                scene: T.scenes.call,
                bg: "town-dim",
                body: `<div class="mission big ts-mission"><span class="mission-tag">依頼更新</span><p class="mission-title">${esc(T.tasks.called)}</p></div>`,
                footer: `<button class="btn primary" data-act="go" data-autofocus>${esc(R.go)}</button>`,
              });
              K.playSe((window.INN_GAME || {}).missionSe); // 依頼更新のカードも同じ音（Ver.5.5〜）
              K.actions.go = () =>
                K.transition(R.move, () => {
                  S.time += T.timeCost.move;
                  toGreenway();
                });
            },
            { scene: T.scenes.call, bg: "town-dim", cls: "ts-call-talk", cast: [], extra: callPhone(R, T.call.talking) }
          );
        };
      },
      talkOpts()
    );
  }

  /* ---------------- 再会 → エンディング → 口コミ → 振り返り ---------------- */
  function foundKoki() {
    S.found = true;
    S.stage = "met";
    S.ending = S.called ? "normal" : "good";
    S.rank = reviewRank();
    logScene("found");
    logScene("rank:" + S.rank + ":" + reviewScore());
    U.viewKey = null;
    setScene("ts-bench-koki", sceneArt("bench", true), []);
    const lines = [...T.found, ...(S.ending === "good" ? T.reunionGood : T.reunionNormal)];
    // { noKoki: true } の行（はじめの「あっ、あそこにいるのって…」）はコウキの姿を出さない（Ver.6.4 のあとで）
    const cut = lines.findIndex((l) => !(l[2] && l[2].noKoki));
    const segs = [
      { cast: ["wataru"], lines: lines.slice(0, Math.max(0, cut)) },
      { cast: ["koki", "wataru"], lines: lines.slice(Math.max(0, cut)) }, // game-b：コウキが左、ワタルが右
    ].filter((g) => g.lines.length);
    talkSegments(segs, T.later ? afterReunion : endCard, { scene: T.scenes.ending, bg: "town" });
  }
  // Ver.6.4 のあとで：再会の会話のあとはエンディングのカードを出さず、画面を暗くして「後日」の文字を出し、口コミ（スマホに通知が届く場面）へ
  // （T.later を空にすると、今までどおりエンディングのカード endCard）
  // 口コミはエンディングごと（Ver.6.8 のあとで。innReview に good・normal がなければ、そのまま1つ）
  // game-b：口コミは「まちがいの点」で3つに分ける（標識クイズのまちがい＝1点・「わからない」＝0.5点、災害・道のまちがい＝0.5点〈T.reviewWeight〉。
  // ① 標識クイズ ② 写真①の標識の災害を選ぶ（一度でもちがえば×）③ 分かれ道（道Bを選んだら×）。
  // 口コミの文は 0点 → good、0.5〜1点 → normal、1.5点以上 → bad。くぎりは T.reviewRank）
  function reviewScore() {
    const st = S.signTalk || {};
    const quiz = st.choice === "know" ? ((st.quiz || []).some((q) => !q.right) ? 1 : 0) : st.choice ? 0.5 : 0;
    const W = T.reviewWeight || { hz: 0.5, road: 0.5 };
    const hz = S.hzMiss ? W.hz : 0;
    const road = S.roads.some((r) => !r.right) ? W.road : 0;
    return quiz + hz + road;
  }
  function reviewRank() {
    const n = reviewScore();
    const R = T.reviewRank || { good: 0.5, normal: 1.5 };
    return n <= R.good ? "good" : n <= R.normal ? "normal" : "bad";
  }
  // 星は5から、まちがいの点をそのまま引く（0.5点なら★4.5。game-b）。文は rank（good／normal／bad）で選ぶ
  function reviewOf() {
    const R = T.innReview;
    const r = (R && R[S.rank || S.ending]) || (R && R[S.ending]) || (R && R.good) || R;
    return S.rank ? Object.assign({}, r, { stars: 5 - reviewScore() }) : r;
  }
  function afterReunion() {
    // 再会の曲を止め、口コミの画面が出てきたら、タイトルからの曲（ロビーの曲）を流す（Ver.6.9 のあとで。blackout が次の画面を描くのは 1600ミリ秒後）
    K.musicOff();
    if (T.sounds.laterBgm) K.bgmOn(1600);
    blackout(
      () => {
        logScene("review");
        K.innReview(reviewOf(), reflection, { scene: T.scenes.ending, bg: "lobby" }); // 後ろは民宿のロビー（Ver.6.4 のあとで）
      },
      2600,
      null,
      T.later
    );
  }
  function endCard() {
    const E = T.endings;
    const e = E[S.ending];
    K.render({
      scene: T.scenes.ending,
      bg: "town",
      body: `<div class="end-card ${S.ending}"><div class="end-badge">${esc(e.badge)}</div><h1>『${esc(E.title)}』</h1><p>${esc(e.text)}</p>
        ${SHOW_TIME ? `<p class="end-time">⏱ ${esc(fill(E.time, { n: S.time }))}</p>` : ""}</div>`,
      footer: `<button class="btn primary big" data-act="go" data-autofocus>${esc(E.toReflection)}</button>`,
    });
    K.actions.go = () => {
      logScene("review");
      K.innReview(reviewOf(), reflection, { scene: T.scenes.ending, bg: "town" });
    };
  }
  /* ---------------- 調査メモの防災ページ（Ver.6.7 のあとで） ----------------
   * 振り返りに、見つけた標識や表示を写真のカードにして並べる。シナリオをまたいで集める（記録は InnKit.dexAdd。「はじめから」で消す）。
   * 並べる順は scenarios.js の dex.slots、カードの中身は reflection.cards。押すと、くわしい説明（reflection.sections の card が同じもの）。
   * まだ集めていないカード・中身のない枠は「？」のまま。 */
  const dexKeyOf = (clueId) => Object.keys(T.reflection.cards || {}).find((k) => T.reflection.cards[k].clue === clueId);
  // 手がかりを見つけたときに、カードを集める。はじめて集めたカードは、この回の振り返りで NEW を付ける
  function dexCollect(clueId) {
    const k = dexKeyOf(clueId);
    if (!k || !K.dexAdd) return;
    if (K.dexAdd(k)) (S.dexNew || (S.dexNew = [])).push(k);
  }
  // カードの絵（ゲームの標識の絵をそのまま使う）
  function dexArt(k) {
    const sec = T.reflection.sections.find((s) => s.card === k && s.plate);
    if (k === "tsunami:area") return `<svg class="dex-sign" viewBox="-6 -6 112 152" aria-hidden="true">${signInScene("area", 0, 0, 100, answerHz())}</svg>`;
    if (k === "tsunami:elev") return plateFigure(sec ? sec.plate : "3.0");
    if (k === "tsunami:guide") return guideFigure(GDIR());
    return "";
  }
  // pop：カードを1枚ずつ出す（振り返りをはじめて出したとき。Ver.6.9 のあとで）
  // カードの並び（振り返りと、調査メモの防災の知識で使う。game-b）
  // thisPlay：今回の回で見つけた手がかりのカードだけを出す（1ページの形の調査メモ・振り返り。ほかの回で集めたカードは「？」のまま。game-b）
  function dexCards(pop, thisPlay, hint) {
    const X = K.dex();
    const C = T.reflection.cards || {};
    // game-b：このシナリオで手に入る枠だけを出す（ほかのシナリオの分・中身のない枠は、今はまだ出さない）
    return (X.slots || [])
      .filter((k) => k && C[k])
      .map((k) => {
        const own = k && C[k];
        // 1枚ずつ、少しずつ遅らせて出す。集めたカードが出るときは音も（K.playSe の delay）
        const popAt = (found) => {
          if (!pop) return "";
          const t = 300 + pop.i++ * (T.sounds.dexPopMs || 260);
          if (found && T.sounds.dexPop) K.playSe(T.sounds.dexPop, 0.7, t);
          return ` class="dex-pop" style="--pop:${t}ms"`;
        };
        if (thisPlay && hint && !hasClue(own.clue))
          return `<li${popAt()}><button type="button" class="dex-card locked hint" data-act="refHint" data-arg="${esc(own.clue)}" aria-label="${esc(T.reflection.hint.aria)}"><span class="dex-q" aria-hidden="true">？</span></button></li>`;
        if (thisPlay ? !hasClue(own.clue) : !K.dexHas(k)) return `<li${popAt()}><span class="dex-card locked" role="img" aria-label="${esc(X.locked)}"><span class="dex-q" aria-hidden="true">？</span></span></li>`;
        const isNew = (S.dexNew || []).includes(k);
        return `<li${popAt(true)}><button type="button" class="dex-card" data-act="dexOpen" data-arg="${esc(k)}" aria-label="${esc(own.name)}">
            <span class="dex-art">${dexArt(k)}</span>${isNew ? `<span class="dex-new">${esc(X.newMark)}</span>` : ""}</button></li>`;
      })
      .join("");
  }
  function dexPage(pop) {
    const X = K.dex();
    const cards = dexCards(pop);
    return `<section class="reflect dex-section">
        <div class="notebook">
          ${X.tab ? `<div class="nb-tabs"><span class="nb-tab on" style="--tc:#c9eeec">${esc(X.tab)}</span></div>` : ""}
          <div class="nb-paper dex-paper" style="--tc:#c9eeec">
            ${X.lead ? `<p class="dex-lead">${esc(X.lead)}</p>` : ""}
            <ul class="dex-grid">${cards}</ul>
          </div>
        </div>
      </section>`;
  }
  // カードを押したとき：くわしい説明
  // ret：「もどる」で戻る画面（調査メモから開いたとき。なければ振り返り）
  function dexDetail(k, ret) {
    const R = T.reflection;
    const X = K.dex();
    const card = R.cards[k];
    const secs = R.sections.filter((s) => s.card === k);
    K.render({
      scene: T.scenes.reflection,
      bg: "paper",
      body: `
        <h2 class="reflect-title">${esc(card.name)}</h2>
        <div class="dex-detail-art">${dexArt(k)}</div>
        ${secs
          .map((s) => {
            let fig = "";
            if (s.visual) fig = signPlates(s.visual, s.hz ? "big" : "pair", s.hz ? answerHz() : null, s.hz ? T.facilities[T.answer].name : null); // 災害の種類の表つきの標識には、施設の名前も（game-b）
            return `<section class="reflect"><h3>${esc(s.head)}</h3>${fig}${s.body.map((p) => `<p>${esc(p)}</p>`).join("")}</section>`;
          })
          .join("")}
        ${card.nearby && R.nearby && window.NearbyShelters ? `<section class="reflect ns-section"><h3>${esc(R.nearby.title)}</h3><div class="ns-root"></div></section>` : ""}`,
      footer: `<div class="row"><button class="btn primary" data-act="dexBack" data-autofocus>${esc(X.back)}</button></div>`,
    });
    K.actions.dexBack = ret || (() => reflection(k));
    // あなたの近くの避難場所・避難所（Ver.6.7〜。Ver.6.7 のあとで災害ごとに、避難場所のカードの中に）
    const nsRoot = document.querySelector("#screen .ns-root");
    if (nsRoot) window.NearbyShelters.mount(nsRoot, R.nearby);
  }

  // 振り返りのヒント（game-b）：見落とした手がかりを押すと、その写真を出して、手がかりのあった場所を光らせる
  function refHint(id) {
    const H = T.reflection.hint;
    const c = T.clues[id];
    const p = c && PHOTOS[c.photo - 1];
    const spot = p && p.clues.find((x) => x.id === id);
    if (!spot) return;
    logScene("refHint:" + id);
    K.render({
      scene: T.scenes.reflection,
      bg: "paper",
      body: `<div class="ref-hint-view">
          <p class="ref-hint-lead">${esc(fill(H.lead, { n: "①②③④⑤"[p.id - 1] }))}</p>
          <div class="ref-hint-photo">${photoSvg(p)}<span class="ref-hint-ring" style="left:${spot.x}%;top:${spot.y}%;width:${spot.w}%;height:${spot.h}%" aria-hidden="true"></span></div>
        </div>`,
      footer: `<div class="row"><button class="btn primary" data-act="refBack" data-autofocus>${esc(H.back)}</button></div>`,
    });
    K.actions.refBack = () => reflection("hint");
  }
  // from：カードのくわしい説明から戻ったときのカード（そのカードが見えるところまでスクロールする）
  function reflection(from) {
    logScene("reflection");
    if (!S.finishedAt) {
      S.finishedAt = now();
      saveLog();
    }
    const R = T.reflection;
    // 前のバージョンで見つけた手がかりも、カードに入れておく
    S.clues.forEach(dexCollect);
    // game-b（試し）：防災メモのところに、本編の調査メモのノートを置く。はじめは「防災の知識」のタブを開き、ほかのタブも見られる
    const first = typeof from !== "string";
    U.memoRef = true; // 調査メモのノートを、振り返りの形（見落としは空の行）で出す
    if (R.memoNotebook && first) U.memoTab = "kinds";
    const dexHtml = R.memoNotebook === "page" ? `<section class="reflect dex-section ts-ref-memo ts-ref-page">${refPage(first ? { i: 0 } : null, !!R.hint)}</section>` : R.memoNotebook ? `<section class="reflect dex-section ts-ref-memo">${memoContent(first && U.memoTab === "kinds" ? { i: 0 } : null)}</section>` : dexPage(first ? { i: 0 } : null);
    K.render({
      scene: T.scenes.reflection,
      bg: "paper",
      body: `
        ${R.showTitle ? `<h2 class="reflect-title">${esc(R.title)}</h2>` : R.pageTitle ? `<h2 class="reflect-title">${esc(R.pageTitle)}</h2>` : ""}
        ${dexHtml}
        <section class="reflect"><h3>${esc(R.linksTitle)}</h3>
          <ul class="ts-links">${R.links.map((l) => `<li><a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.label)}</a></li>`).join("")}</ul>
        </section>
        ${T.signNote ? `<p class="small">${esc(T.signNote)}</p>` : ""}
        <p class="small">${esc(R.realNote)}</p>`,
      footer: `<div class="row"><button class="btn primary" data-act="toMenu" data-autofocus>${esc(R.next || "次へ")}</button></div>`,
    });
    K.actions.toMenu = K.scenarioMenu; // 依頼一覧へ（口コミの星がカードに出る。Ver.6.7 のあとで）
    K.actions.dexOpen = (k) => dexDetail(k);
    K.actions.refHint = (id) => refHint(id);
    K.actions.memoTab = (t) => {
      U.memoTab = t;
      if (!swapNotebook()) reflection("tab");
    };

    if (typeof from === "string") {
      const el = document.querySelector(`#screen .dex-card[data-arg="${from}"]`);
      if (el) el.scrollIntoView({ block: "center" });
    }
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
          <button class="btn" data-d="pos">位置合わせモード</button>
          <button class="btn primary" data-d="close" data-m="no">閉じる</button>
        </div>
      </div>`;
    document.body.appendChild(ov);
    ov.addEventListener("click", (e) => {
      const d = e.target.closest("[data-d]");
      if (!d) return;
      if (d.dataset.d === "pos") {
        ov.remove();
        K.openPosAdjust();
      }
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
  Object.values(T.characters).forEach((c) => {
    K.probeImage(c.portrait);
    Object.values(c.faces || {}).forEach(K.probeImage); // 表情の画像（先に読み込んでおく）
  });
  ["fork", "bench", "arrive"].forEach((k) => BGD[k] && K.probeImage(BGD.dir + BGD[k].file));

  /* ---------- 標識の図記号（JIS Z 8210 を参考にした簡略化したイメージ） ---------- */
  function runner(x, y, s) {
    return `<g transform="translate(${x} ${y}) scale(${s})" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" fill="none">
      <circle cx="6" cy="-31" r="7.5" fill="#fff" stroke="none"/>
      <path d="M3 -20 L-4 4"/><path d="M1 -16 L14 -22 M1 -16 L-12 -6"/><path d="M-4 4 L9 14 L7 28 M-4 4 L-14 17 L-27 17"/></g>`;
  }
  const WAVE = `<path d="M6 92 C4 70 18 54 37 56 C48 57 53 64 51 71 C47 64 37 64 33 72 C30 80 34 87 41 89 L42 92 Z" fill="#fff"/>`;
  // 図記号の画像（Ver.5.8 のあとで。ユーザーが用意した JIS Z 8210 の図記号の画像を切り出して、くっきりさせたもの。assets/signs/）
  // 画像がある図記号は、ゲームで描いた簡略化した絵の代わりに画像を出す
  const SIGN_IMG = { area: "area.png", shelter: "shelter.png" };
  const HZ_IMG = { flood: "hz-flood.png", tsunami: "hz-tsunami.png", debris: "hz-debris.png", slope: "hz-slope.png", fire: "hz-fire.png" };
  const signImg = (file) => `<image href="assets/signs/${file}" width="100" height="100" preserveAspectRatio="none"/>`;
  function pictoInner(kind) {
    if (SIGN_IMG[kind]) return signImg(SIGN_IMG[kind]);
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
    if (HZ_IMG[id]) return signImg(HZ_IMG[id]);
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
  // place：標識のいちばん下に書く施設の名前（game-b：振り返りだけ。本物の標識のように、線の下に施設名）
  function signFigure(kind, small, hz, place) {
    const s = T.signs[kind];
    const table = kind === "area" && hz ? hzTable(hz) : "";
    return `<figure class="ts-sign ${small ? "small" : ""} ${table ? "with-hz" : ""}${place ? " with-place" : ""}" role="img" aria-label="${esc(s.name)}の標識（${esc(s.desc)}${hz && kind === "area" ? "。" + esc(hzLabel(hz)) : ""}${place ? "。" + esc(place) : ""}）">
        <span class="ts-sign-main"><svg viewBox="0 0 100 100" aria-hidden="true">${pictoInner(kind)}</svg>
        <figcaption><b>${esc(s.name)}</b><small>${esc(s.en)}</small></figcaption></span>${table}${place ? `<span class="ts-sign-place">${esc(place)}</span>` : ""}
      </figure>`;
  }
  // hz：避難場所の標識に付ける「対応する災害」（省くと表なし）。place：施設の名前（省くと出さない）
  function signPlates(kinds, size, hz, place) {
    return `<span class="ts-signs ${size || ""}">${kinds.map((s) => signFigure(s, false, size === "mini" ? null : hz, place)).join("")}</span>`;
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
  // 海抜表示（その地点の地面の高さ）。景色の中と、拡大表示で共通。
  // 海抜表示（game-b：ユーザーの見本〈実際の電柱の「津波注意／ここの地盤は 海抜 ○m」の札〉に合わせた白い札。幅 100×高さ PLATE_H）
  // 上に津波注意の図記号（assets/signs/tsunami-warn.png。ユーザーの絵）と「津波注意」、青い地に「ここの地盤は 海抜 ○m」、下に町の名前
  const PLATE_H = 150;
  const PLATE_BLUE = "#1f5f86";
  const PLATE_FONT = "'Hiragino Sans','Hiragino Kaku Gothic ProN','Noto Sans JP','Yu Gothic',sans-serif";
  function plateBoard(value, icon) {
    const v = String(value);
    const vw = v.length > 3 ? 46 : 38; // 数字の幅
    const ruby = (x, y, t, fill) => `<text x="${x}" y="${y}" font-size="3.6" font-weight="700" fill="${fill}" text-anchor="middle">${t}</text>`;
    return `<g font-family="${PLATE_FONT}">
      <rect x="0.6" y="0.6" width="98.8" height="${PLATE_H - 1.2}" rx="9" fill="#fff" stroke="#b9b9b9" stroke-width="1.2"/>
      ${icon ? `<image href="assets/signs/tsunami-warn.png" x="5" y="11.5" width="19" height="17.4"/>` : ""}
      ${ruby(33.5, 11.5, "つ", "#111")}${ruby(45, 11.5, "なみ", "#111")}${ruby(62, 11.5, "ちゅう", "#111")}${ruby(83, 11.5, "い", "#111")}
      <text x="26" y="28" font-size="17" font-weight="800" fill="#111" textLength="69" lengthAdjust="spacingAndGlyphs">津波注意</text>
      <text x="26" y="35.5" font-size="6.2" font-weight="600" fill="#111" textLength="69" lengthAdjust="spacingAndGlyphs">Tsunami Hazard Zone</text>
      <rect x="5" y="40" width="90" height="76" rx="6" fill="${PLATE_BLUE}"/>
      ${ruby(48, 47.5, "じ ばん", "#fff")}
      <text x="12" y="57" font-size="9.4" font-weight="700" fill="#fff" textLength="62" lengthAdjust="spacingAndGlyphs">ここの地盤は</text>
      ${ruby(19.5, 74, "かい ばつ", "#fff")}
      <text x="9" y="90" font-size="12.5" font-weight="700" fill="#fff" textLength="22" lengthAdjust="spacingAndGlyphs">海抜</text>
      <text x="33" y="92" font-family="Arial, Helvetica, sans-serif" font-size="33" font-weight="bold" fill="#fff" textLength="${vw}" lengthAdjust="spacingAndGlyphs">${esc(v)}</text>
      <text x="${34 + vw}" y="92" font-family="Arial, Helvetica, sans-serif" font-size="20" font-weight="bold" fill="#fff">m</text>
      <text x="50" y="108" font-size="7" font-weight="600" fill="#fff" text-anchor="middle" textLength="56" lengthAdjust="spacingAndGlyphs">Above Sea Level</text>
      ${ruby(50, 127, "はな もり まち", PLATE_BLUE)}
      <text x="50" y="140" font-size="12" font-weight="800" fill="${PLATE_BLUE}" text-anchor="middle">${esc(T.plateTown || "花守町")}</text>
    </g>`;
  }
  function plateInner(value) {
    return plateBoard(value, true);
  }
  function plateFigure(value) {
    // 強調の枠（game-b）：上＝津波注意、下＝海抜 ○m。ふだんは隠し、.ts-plate-big に hl-top・hl-bottom をつけると出る
    return `<svg viewBox="-2 -2 104 ${PLATE_H + 4}" role="img" aria-label="海抜 ${esc(value)}m の表示"><g>${plateInner(value)}</g>
      <rect class="plate-hl plate-hl-top" x="2" y="3" width="96" height="35.5" rx="5"/>
      <rect class="plate-hl plate-hl-bottom" x="6.5" y="64" width="87" height="33" rx="5"/></svg>`;
  }
  function plateInScene(value, x, y, w) {
    return `<g transform="translate(${x} ${y}) scale(${w / 100})">${plateInner(value)}</g>`;
  }
  // 写真③の誘導標識の矢印の向き（data-tsunami.js の guideSign.arrow。Ver.6.2 のあとで左に）
  const GDIR = () => T.guideSign.arrow || "right";
  // 津波避難ビル（Ver.5.8 のあとで。それまではタワー）への誘導標識（図記号＋名称＋矢印＋距離）。dir：right / left / up
  // Ver.6.3 のあとで、左・右はユーザーの用意した津波避難ビルの誘導標識の絵（assets/signs/guide-bldg-right.png。444×224。
  // 左は左右を反転した guide-bldg-left.png）を使う（下の名称と距離の札は Ver.6.3 のあとで一度足して、なくした）。まっすぐ（up）は今までのゲームの絵
  const GUIDE_IMG_H = (224 * 260) / 444;
  // 縦長の誘導標識（Ver.6.6 のあとで。guideSign.layout が "vertical" のとき）：上から矢印・距離・図記号。幅 260×高さ GUIDE_V_H
  const GUIDE_V_H = 566;
  const guideV = () => T.guideSign.layout === "vertical";
  const guideH = (dir) => (dir === "up" ? 100 : guideV() ? GUIDE_V_H : GUIDE_IMG_H);
  function guideVertical(dir) {
    const G = T.guideSign;
    const C = "#0ca15e"; // 標識の絵の緑（game-b：図記号の絵を JIS の絵にしたので、その緑にそろえた。それまでは #2f6f58）
    // 矢印（左向き。右のときは左右を反転）
    const arrow = `<path d="M20 100 L105 18 H142 L74 84 H240 V116 H74 L142 182 H105 Z" fill="${C}"${dir === "right" ? ` transform="translate(260 0) scale(-1 1)"` : ""}/>`;
    const dist = G.dist ? `<text x="130" y="272" text-anchor="middle" font-size="74" font-weight="900" fill="#1d1d1d" font-family="Arial, Helvetica, sans-serif" textLength="${Math.min(220, G.dist.length * 44)}" lengthAdjust="spacingAndGlyphs">${esc(G.dist)}</text>` : "";
    // 図記号は、ユーザーの津波避難ビルの誘導標識の絵（guide-bldg-right.png）の左半分を切り出して使う
    const picto = `<rect x="10" y="308" width="240" height="242" fill="#fff" stroke="#555" stroke-width="3"/>
      <svg x="20" y="318" width="220" height="222" viewBox="0 0 222 224" preserveAspectRatio="none"><image href="assets/signs/guide-bldg-right.png" width="444" height="224"/></svg>`;
    return `<rect x="-1" y="-1" width="262" height="${GUIDE_V_H + 2}" rx="8" fill="#bbb"/><rect width="260" height="${GUIDE_V_H}" rx="7" fill="#fff"/>${arrow}${dist}${picto}`;
  }
  function guideInner(dir) {
    const G = T.guideSign;
    if (dir !== "up" && guideV()) return guideVertical(dir);
    if (dir !== "up")
      return `<rect x="-1" y="-1" width="262" height="${GUIDE_IMG_H + 2}" fill="#bbb"/>
      <image href="assets/signs/guide-bldg-${dir === "left" ? "left" : "right"}.png" width="260" height="${GUIDE_IMG_H}"/>`;
    const arrow =
      dir === "up"
        ? `<path d="M226 70 V30 M212 44 L226 28 L240 44" stroke="#fff" stroke-width="9" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
        : dir === "left"
          ? `<path d="M246 50 H206 M220 36 L204 50 L220 64" stroke="#fff" stroke-width="9" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
          : `<path d="M204 50 H244 M230 36 L246 50 L230 64" stroke="#fff" stroke-width="9" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
    return `<rect width="260" height="100" rx="6" fill="${GREEN}"/>
      <g transform="translate(8 8) scale(.84)"><rect x="-3" y="-3" width="106" height="106" rx="4" fill="#fff"/>${pictoInner(G.picto || "tsunami")}</g>
      <text x="150" y="44" text-anchor="middle" font-size="20" font-weight="bold" fill="#fff" textLength="${Math.min(100, G.name.length * 20)}" lengthAdjust="spacingAndGlyphs">${esc(G.name)}</text>
      <text x="150" y="62" text-anchor="middle" font-size="10" fill="#fff" textLength="${Math.min(100, G.en.length * 5.5)}" lengthAdjust="spacingAndGlyphs">${esc(G.en)}</text>
      <text x="148" y="88" text-anchor="middle" font-size="18" font-weight="bold" fill="#fff">${esc(dir === "up" ? "150m" : G.dist)}</text>${arrow}`;
  }
  function guideFigure(dir) {
    return `<svg${dir !== "up" && guideV() ? ` class="guide-v"` : ""} viewBox="-4 -4 268 ${guideH(dir) + 8}" role="img" aria-label="${esc(T.guideSign.name)}への誘導標識（矢印は${dir === "up" ? "まっすぐ" : dir === "left" ? "左" : "右"}）">${guideInner(dir)}</svg>`;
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

  // 重ねる標識に遠近感をつける（Ver.5.8 のあとで）。SVG の中では 3D の変形が使えないので、
  // 標識をいったん canvas に描き、1ピクセルずつの縦の列に分けて、列ごとに高さを変えて描き直した絵（data URL）を重ねる。
  // l・r：左端・右端の高さ（大きいほうが元の高さ）、hf：目の高さ（標識の上から下を 0〜1）。列の横の位置も遠近に合わせてずらす
  const PERSP_CACHE = {};
  const persImgs = {};
  function persImg(file) {
    if (!persImgs[file]) {
      const im = new Image();
      im.onload = () => perspRetry();
      im.src = "assets/signs/" + file;
      persImgs[file] = im;
    }
    const im = persImgs[file];
    return im.complete && im.naturalWidth ? im : null;
  }
  // 絵ができる前に作った画面の文字列（会話の extra など）を、行ごとに描き直しても平らな標識に戻らないよう、
  // 「あとで差し替える」印のついた絵が画面に入るたびに差し替える（game-b。冒頭のスマホの写真で平らなままだったため）
  new MutationObserver((ms) => {
    if (ms.some((m) => [...m.addedNodes].some((n) => n.nodeType === 1 && (n.matches?.("[data-persp-wait],[data-guide-wait],[data-plate-wait]") || n.querySelector?.("[data-persp-wait],[data-guide-wait],[data-plate-wait]"))))) perspRetry();
  }).observe(document.documentElement, { childList: true, subtree: true });
  function perspRetry() {
    document.querySelectorAll("[data-persp-wait]").forEach((g) => {
      const a = JSON.parse(g.getAttribute("data-persp-wait"));
      const url = perspSign(a.kind, a.hz, a.l, a.r, a.hf, a.blend);
      if (!url) return;
      g.removeAttribute("data-persp-wait");
      g.innerHTML = perspImgTag(url, a);
    });
    document.querySelectorAll("[data-guide-wait]").forEach((g) => {
      const a = JSON.parse(g.getAttribute("data-guide-wait"));
      const url = guideBlend(a.dir, a.arc, a.squeeze);
      if (!url) return;
      g.removeAttribute("data-guide-wait");
      g.innerHTML = plateImgTag(url, a);
    });
    document.querySelectorAll("[data-plate-wait]").forEach((g) => {
      const a = JSON.parse(g.getAttribute("data-plate-wait"));
      const url = plateBlend(a.value, a.taper);
      if (!url) return;
      g.removeAttribute("data-plate-wait");
      g.innerHTML = plateImgTag(url, a);
    });
  }
  function perspSign(kind, hz, l, r, hf, blend) {
    const key = [kind, hz.join(","), l, r, hf, blend ? 1 : 0].join("|");
    if (PERSP_CACHE[key]) return PERSP_CACHE[key];
    const main = persImg(SIGN_IMG[kind]);
    const icons = T.hazards.map((h) => persImg(HZ_IMG[h.id]));
    if (!main || icons.some((x) => !x)) return null;
    // 平らな標識（signInScene と同じ配置。1単位＝S ピクセル。-6〜106 × -6〜146 の範囲）
    const S = 8;
    const W = 112 * S;
    const H = 152 * S;
    const flat = document.createElement("canvas");
    flat.width = W;
    flat.height = H;
    const c = flat.getContext("2d");
    c.scale(S, S);
    c.translate(6, 6);
    c.beginPath();
    c.roundRect(-5, -5, 110, 150, 5);
    c.fillStyle = "#fff";
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = "#bbb";
    c.stroke();
    c.drawImage(main, 0, 0, 100, 100);
    c.textAlign = "center";
    c.font = `bold 15px ${getComputedStyle(document.body).fontFamily}`;
    T.hazards.forEach((h, i) => {
      const cx = i * 20;
      const ok = hz.includes(h.id);
      c.drawImage(icons[i], cx + 1, 104, 18, 18);
      c.fillStyle = ok ? "#1d1d1d" : "#c0392b";
      c.fillText(ok ? "○" : "×", cx + 10, 137);
    });
    // 絵になじませる（game-b。blend）：左右の縁をクレヨンのようにわずかにがたつかせる（1行ずつ横にずらして描き直す）
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let src = flat;
    if (blend) {
      const jag = document.createElement("canvas");
      jag.width = W;
      jag.height = H;
      const jc = jag.getContext("2d");
      let jl = 0;
      let jr = 0;
      for (let y = 0; y < H; y++) {
        if (y % 8 === 0) {
          jl = (rnd() - 0.5) * 1.2 * S;
          jr = (rnd() - 0.5) * 1.2 * S;
        }
        jc.drawImage(flat, 0, y, W, 1, jl, y, W - jl + jr, 1);
      }
      src = jag;
    }
    // 遠近感：列ごとに高さを変える（高いほうの端を元の高さに）
    const out = document.createElement("canvas");
    out.width = W;
    out.height = H;
    const o = out.getContext("2d");
    const m = Math.max(l, r);
    const L = l / m;
    const R = r / m;
    const hy = hf * H;
    for (let u = 0; u < W; u++) {
      const x = (u + 0.5) / W;
      const k = (1 - x) * L + x * R; // その列の高さ（画面の上では直線的に変わる）
      const t = (x * R) / ((1 - x) * L + x * R); // その列に来る元の標識の横の位置（遠いほうが詰まる）
      const sx = Math.min(W - 1, Math.floor(t * W));
      o.drawImage(src, sx, 0, 1, H, u, hy - hy * k, 1, H * k);
    }
    if (blend) {
      o.globalCompositeOperation = "source-atop";
      // 色を少し落ちつかせる（塀の絵のくすんだ色に合わせて、うすい灰色をのせる）
      o.fillStyle = "rgba(110,110,105,.16)";
      o.fillRect(0, 0, W, H);
      // 光のむら：奥（左）と下を少し暗く、右上を少し明るく（塀の陰の向きに合わせる）
      const g = o.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, "rgba(0,0,0,.14)");
      g.addColorStop(0.45, "rgba(255,255,255,.04)");
      g.addColorStop(1, "rgba(0,0,0,.16)");
      o.fillStyle = g;
      o.fillRect(0, 0, W, H);
      // 紙のざらつき（小さな点を散らす）
      for (let i = 0; i < (W * H) / 220; i++) {
        const px = rnd() * W;
        const py = rnd() * H;
        const d = rnd();
        o.fillStyle = d < 0.5 ? `rgba(0,0,0,${0.04 + d * 0.06})` : `rgba(255,255,255,${0.04 + (d - 0.5) * 0.1})`;
        o.fillRect(px, py, S * (0.4 + rnd() * 0.6), S * (0.4 + rnd() * 0.6));
      }
      o.globalCompositeOperation = "source-over";
    }
    return (PERSP_CACHE[key] = out.toDataURL("image/png"));
  }
  // 海抜表示を写真の絵になじませる（Ver.6.4 のあとで）。canvas に描いてから、
  // ・下を細くする（taper：下の辺を上の辺の 1-taper 倍に。電柱が下で少し窄まる絵に合わせる）
  // ・左右の縁をクレヨンのようにわずかにがたつかせる
  // ・電柱の丸みの陰（左右の端を暗く）と、紙のざらつき、少し落ちついた色
  function plateBlend(value, taper) {
    const key = ["plate", value, taper].join("|");
    if (PERSP_CACHE[key]) return PERSP_CACHE[key];
    // 札の絵（plateBoard の SVG を画像にしたもの）と、津波注意の図記号を重ねて描く
    const icon = persImg("tsunami-warn.png");
    const svgKey = "board|" + value;
    if (!persImgs[svgKey]) {
      const im = new Image();
      im.onload = () => perspRetry();
      im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 ${PLATE_H}" width="400" height="${PLATE_H * 4}">${plateBoard(value, false)}</svg>`);
      persImgs[svgKey] = im;
    }
    const board = persImgs[svgKey];
    if (!icon || !board.complete || !board.naturalWidth) return null;
    const S = 6;
    const W = 100 * S;
    const H = PLATE_H * S;
    const flat = document.createElement("canvas");
    flat.width = W;
    flat.height = H;
    const c = flat.getContext("2d");
    c.scale(S, S);
    c.drawImage(board, 0, 0, 100, PLATE_H);
    c.drawImage(icon, 5, 11.5, 19, 17.4);
    // 下を細く＋縁のがたつき（1行ずつ幅を変えて描く）
    const out = document.createElement("canvas");
    out.width = W;
    out.height = H;
    const o = out.getContext("2d");
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let jl = 0;
    let jr = 0;
    for (let y = 0; y < H; y++) {
      if (y % 6 === 0) {
        jl = (rnd() - 0.5) * 1.6 * S;
        jr = (rnd() - 0.5) * 1.6 * S;
      }
      const k = 1 - taper * (y / H);
      const dw = W * k;
      const dx = (W - dw) / 2;
      o.drawImage(flat, 0, y, W, 1, dx + jl, y, dw - jl + jr, 1);
    }
    // 色を少し落ちつかせる（絵の上にうすい灰色をのせる）
    o.globalCompositeOperation = "source-atop";
    o.fillStyle = "rgba(120,120,120,.12)";
    o.fillRect(0, 0, W, H);
    // 電柱の丸みの陰：左右の端を暗く、まん中の少し右を明るく
    const g = o.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, "rgba(0,0,0,.38)");
    g.addColorStop(0.22, "rgba(0,0,0,.08)");
    g.addColorStop(0.55, "rgba(255,255,255,.06)");
    g.addColorStop(0.8, "rgba(0,0,0,.1)");
    g.addColorStop(1, "rgba(0,0,0,.4)");
    o.fillStyle = g;
    o.fillRect(0, 0, W, H);
    // 紙のざらつき（小さな点を散らす）
    for (let i = 0; i < (W * H) / 40; i++) {
      const px = rnd() * W;
      const py = rnd() * H;
      const d = rnd();
      o.fillStyle = d < 0.5 ? `rgba(0,0,0,${0.08 + d * 0.12})` : `rgba(255,255,255,${0.05 + (d - 0.5) * 0.15})`;
      o.fillRect(px, py, S * (0.6 + rnd()), S * (0.6 + rnd()));
    }
    o.globalCompositeOperation = "source-over";
    return (PERSP_CACHE[key] = out.toDataURL("image/png"));
  }
  // 縦長の誘導標識を写真の絵になじませる（game-b。海抜表示の plateBlend と同じ考え方）。canvas に描いてから、
  // ・電柱に巻きついて見えるように、横を円柱に貼ったように詰め（端ほど詰まる）、全体の横幅を squeeze 倍に
  // ・下の辺を弧に（まん中ほど下へ。arc：標識の高さに対する、まん中の下がりの割合）
  // ・左右の縁のがたつき・電柱の丸みの陰・紙のざらつき・少し落ちついた色
  // 返す絵の大きさは 幅 260×squeeze・高さ GUIDE_V_H×(1+arc) の割合
  function guideBlend(dir, arc, squeeze) {
    const key = ["guide", dir, arc, squeeze, T.guideSign.dist].join("|");
    if (PERSP_CACHE[key]) return PERSP_CACHE[key];
    const picImg = persImg("guide-bldg-right.png");
    if (!picImg) return null;
    const S = 3;
    const W = 260 * S;
    const H = GUIDE_V_H * S;
    // 平らな標識（guideVertical と同じ配置）
    const flat = document.createElement("canvas");
    flat.width = W;
    flat.height = H;
    const c = flat.getContext("2d");
    c.scale(S, S);
    const rr = (x, y, w, h, r) => {
      c.beginPath();
      c.moveTo(x + r, y);
      c.arcTo(x + w, y, x + w, y + h, r);
      c.arcTo(x + w, y + h, x, y + h, r);
      c.arcTo(x, y + h, x, y, r);
      c.arcTo(x, y, x + w, y, r);
      c.closePath();
    };
    c.fillStyle = "#bbb";
    rr(0, 0, 260, GUIDE_V_H, 8);
    c.fill();
    c.fillStyle = "#fff";
    rr(1, 1, 258, GUIDE_V_H - 2, 7);
    c.fill();
    c.save();
    if (dir === "right") {
      c.translate(260, 0);
      c.scale(-1, 1);
    }
    c.fillStyle = "#0ca15e"; // 図記号の絵の緑にそろえる（game-b）
    c.fill(new Path2D("M20 100 L105 18 H142 L74 84 H240 V116 H74 L142 182 H105 Z"));
    c.restore();
    const G = T.guideSign;
    if (G.dist) {
      c.font = "900 74px Arial, Helvetica, sans-serif";
      c.fillStyle = "#1d1d1d";
      const tw = Math.min(220, G.dist.length * 44);
      const mw = c.measureText(G.dist).width || tw;
      c.save();
      c.translate(130 - tw / 2, 272);
      c.scale(tw / mw, 1);
      c.fillText(G.dist, 0, 0);
      c.restore();
    }
    c.fillStyle = "#fff";
    c.fillRect(10, 308, 240, 242);
    c.strokeStyle = "#555";
    c.lineWidth = 3;
    c.strokeRect(10, 308, 240, 242);
    c.drawImage(picImg, 0, 0, picImg.naturalWidth * (222 / 444), picImg.naturalHeight, 20, 318, 220, 222);
    // 円柱に貼ったように横を詰め、下を弧に（1列ずつ描く）
    const OW = Math.round(W * squeeze);
    const OH = Math.round(H * (1 + arc));
    const out = document.createElement("canvas");
    out.width = OW;
    out.height = OH;
    const o = out.getContext("2d");
    const SPAN = 1.1; // 円柱の見えている角度の半分（ラジアン）。大きいほど端が詰まる
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let u = 0; u < OW; u++) {
      const t = (u + 0.5) / OW * 2 - 1; // -1〜1（出す絵の横の位置）
      const src = Math.asin(Math.max(-1, Math.min(1, t * Math.sin(SPAN)))) / SPAN; // 元の標識の横の位置（-1〜1）
      const sx = Math.min(W - 1, Math.max(0, Math.floor(((src + 1) / 2) * W)));
      const drop = H * arc * (1 - t * t); // 下の辺の下がり（まん中ほど大きい）
      const top = H * arc * 0.25 * (1 - t * t); // 上の辺も少しだけ同じ向きに
      o.drawImage(flat, sx, 0, 1, H, u, top, 1, H + drop - top);
    }
    // 縁のがたつき（左右の端を少し削る）
    o.globalCompositeOperation = "destination-out";
    for (let y = 0; y < OH; y += 6) {
      o.fillRect(0, y, rnd() * 1.4 * S, 6);
      o.fillRect(OW - rnd() * 1.4 * S, y, 2 * S, 6);
    }
    // 色を少し落ちつかせ、電柱の丸みの陰、紙のざらつき
    o.globalCompositeOperation = "source-atop";
    o.fillStyle = "rgba(120,120,120,.12)";
    o.fillRect(0, 0, OW, OH);
    const g = o.createLinearGradient(0, 0, OW, 0);
    g.addColorStop(0, "rgba(0,0,0,.38)");
    g.addColorStop(0.22, "rgba(0,0,0,.08)");
    g.addColorStop(0.55, "rgba(255,255,255,.06)");
    g.addColorStop(0.8, "rgba(0,0,0,.1)");
    g.addColorStop(1, "rgba(0,0,0,.4)");
    o.fillStyle = g;
    o.fillRect(0, 0, OW, OH);
    for (let i = 0; i < (OW * OH) / 40; i++) {
      const px = rnd() * OW;
      const py = rnd() * OH;
      const d = rnd();
      o.fillStyle = d < 0.5 ? `rgba(0,0,0,${0.08 + d * 0.12})` : `rgba(255,255,255,${0.05 + (d - 0.5) * 0.15})`;
      o.fillRect(px, py, S * (0.6 + rnd()), S * (0.6 + rnd()));
    }
    o.globalCompositeOperation = "source-over";
    return (PERSP_CACHE[key] = out.toDataURL("image/png"));
  }
  // 遠近感をつけた標識の絵。blend のときは、塀に貼ってあるように、右下へうすい影を落とす
  const perspImgTag = (url, a) =>
    `${a.blend ? `<filter id="persp-shadow" x="-10%" y="-10%" width="130%" height="130%"><feDropShadow dx="${a.w * 0.012}" dy="${a.w * 0.018}" stdDeviation="${a.w * 0.012}" flood-color="#2a2a2a" flood-opacity=".35"/></filter>` : ""}<image href="${url}" x="${a.x}" y="${a.y}" width="${a.w}" height="${a.h}" preserveAspectRatio="none"${a.blend ? ` filter="url(#persp-shadow)"` : ""}/>`;
  const plateImgTag = (url, a) => `<image href="${url}" x="${a.x}" y="${a.y}" width="${a.w}" height="${a.h}" preserveAspectRatio="none"/>`;
  /* ---------- SNSの写真（縦長 360×640）。画像があれば画像＋重ねる絵 ---------- */
  function photoOverlay(p) {
    const o = (K.hasImage(p.image) ? p.imgOverlay : p.overlay) || {};
    const X = (v) => (v / 100) * 360;
    const Y = (v) => (v / 100) * 640;
    let s = "";
    if (o.sign) {
      const sg = o.sign;
      let inner = signInScene(sg.kind, X(sg.x), Y(sg.y), X(sg.w), answerHz());
      // 遠近感（Ver.5.8 のあとで）：persp があると、左右の高さを変えて壁に貼ってあるように見せる
      let wait = "";
      if (sg.persp && SIGN_IMG[sg.kind]) {
        const k = X(sg.w) / 100;
        const box = { x: X(sg.x) - 6 * k, y: Y(sg.y) - 6 * k, w: 112 * k, h: 152 * k };
        const hf = Math.max(0, Math.min(1, (Y(sg.persp.hy) - box.y) / box.h));
        const a = { kind: sg.kind, hz: answerHz(), l: sg.persp.l, r: sg.persp.r, hf, blend: !!sg.blend, ...box };
        const url = perspSign(a.kind, a.hz, a.l, a.r, a.hf, a.blend);
        if (url) inner = perspImgTag(url, a);
        else wait = ` data-persp-wait='${JSON.stringify(a)}'`; // 図記号の画像を読みこむまでは平らな標識。読みこんだら差し替える
      }
      s += `<g data-ov="sign"${wait}>${inner}</g>`;
    }
    if (o.plate) {
      // 絵になじませる（Ver.6.4 のあとで）：taper があると、下を細くし、電柱の丸みの陰と紙のざらつきをつけた絵を重ねる
      const pl = o.plate;
      let inner = plateInScene(pl.value, X(pl.x), Y(pl.y), X(pl.w));
      let wait = "";
      if (pl.taper != null) {
        const a = { value: pl.value, taper: pl.taper, x: X(pl.x), y: Y(pl.y), w: X(pl.w), h: (X(pl.w) * PLATE_H) / 100 };
        const url = plateBlend(a.value, a.taper);
        if (url) inner = plateImgTag(url, a);
        else wait = ` data-plate-wait='${JSON.stringify(a)}'`;
      }
      // rot：少し傾ける（度。プラスで右〈時計回り〉。電柱の絵の傾きに合わせる）
      const pw = X(pl.w);
      const rot = pl.rot ? ` transform="rotate(${pl.rot} ${X(pl.x) + pw / 2} ${Y(pl.y) + (pw * PLATE_H) / 100 / 2})"` : "";
      s += `<g${rot}><g data-ov="plate"${wait}>${inner}</g></g>`;
    }
    if (o.guide && o.guide.board) {
      // 絵の標識を板ごと隠して、その中に誘導標識を置く
      const g = o.guide;
      const gw = X(g.w) * 0.94;
      const gh = (gw * guideH(GDIR())) / 260;
      s += `<g data-ov="guide"><rect x="${X(g.x)}" y="${Y(g.y)}" width="${X(g.w)}" height="${Y(g.h)}" rx="4" fill="#f2f1ec" stroke="#c9c6bd" stroke-width="1.5"/>`;
      s += guideInScene(GDIR(), X(g.x) + (X(g.w) - gw) / 2, Y(g.y) + (Y(g.h) - gh) / 2, gw) + `</g>`;
    } else if (o.guide && o.guide.blend && guideV() && GDIR() !== "up") {
      // 絵になじませる（game-b）：blend = { arc, squeeze } で、下を弧に・横幅を詰め、電柱の丸みの陰とざらつきをつけた絵を重ねる（まん中の位置は今までと同じ）
      const g = o.guide;
      const bl = g.blend;
      const sq = bl.squeeze || 1;
      const w = X(g.w) * sq;
      const a = { dir: GDIR(), arc: bl.arc || 0, squeeze: sq, x: X(g.x) + (X(g.w) - w) / 2, y: Y(g.y), w, h: ((X(g.w) * GUIDE_V_H) / 260) * (1 + (bl.arc || 0)) };
      const url = guideBlend(a.dir, a.arc, a.squeeze);
      s += url ? `<g data-ov="guide">${plateImgTag(url, a)}</g>` : `<g data-ov="guide" data-guide-wait='${JSON.stringify(a)}'>${guideInScene(GDIR(), X(g.x), Y(g.y), X(g.w))}</g>`;
    } else if (o.guide) s += `<g data-ov="guide">${guideInScene(GDIR(), X(o.guide.x), Y(o.guide.y), X(o.guide.w))}</g>`;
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
    return "";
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

  function sceneInner(key, k, koki) {
    const file = sceneFile(key, k);
    // 背景の画像を少し拡大するときは backgrounds の zoom（倍率）と focus（拡大のまん中。枠に対する％）（game-b。再会の場面の背景）
    const bz = (BGD[key] && BGD[key].zoom) || 1;
    const bf = (BGD[key] && BGD[key].focus) || { x: 50, y: 50 };
    const bx = AX(bf.x) * (1 - bz);
    const by = AY(bf.y) - (AY(bf.y) + 50) * bz;
    const img = K.hasImage(file) ? `<image href="${esc(file)}" x="${bx}" y="${by}" width="${360 * bz}" height="${740 * bz}" preserveAspectRatio="xMidYMid slice"/>` : "";
    let art = "";
    let over = "";
    if (key === "fork") {
      if (!img) art = photoArt(3).replace(cat(178, 420, 0.8, "walk"), "");
      const g = BGD.fork.guide;
      over = guideInScene(GDIR(), AX(g.x), AY(g.y), AX(g.w));
    } else if (key === "bench") {
      if (!img)
        art = `<rect y="-50" width="360" height="740" fill="#cfe6f2"/><rect y="200" width="360" height="490" fill="#a3c98e"/><path d="M120 690 Q170 400 200 200 H230 Q240 400 300 690 Z" fill="#d9ccb4"/>
          <rect x="0" y="340" width="26" height="70" fill="#c33"/><rect x="28" y="400" width="66" height="10" rx="3" fill="#3f6fb5"/><rect x="28" y="384" width="66" height="8" rx="3" fill="#3f6fb5"/><path d="M34 410 v20 M88 410 v20" stroke="#555" stroke-width="5"/>
          <rect x="140" y="130" width="14" height="200" fill="#7a5a3a"/><ellipse cx="148" cy="130" rx="74" ry="26" fill="#4f7a45"/><ellipse cx="170" cy="96" rx="56" ry="20" fill="#5c8a50"/>
          <rect x="150" y="340" width="70" height="10" rx="3" fill="#a47a52"/><rect x="150" y="322" width="70" height="8" rx="3" fill="#a47a52"/><rect x="224" y="336" width="18" height="18" rx="3" fill="#c27a4a"/><circle cx="228" cy="330" r="7" fill="#9b8fd6"/><circle cx="238" cy="328" r="7" fill="#8aa0e0"/><path d="M156 350 v22 M214 350 v22" stroke="#555" stroke-width="5"/>
          <rect x="268" y="470" width="78" height="16" rx="3" fill="#b8b2a4"/><path d="M276 486 v14 M338 486 v14" stroke="#9a958c" stroke-width="8"/><ellipse cx="306" cy="530" rx="60" ry="16" fill="#e7a0b8"/>`;
      // 画像があるときは、コウキと猫の簡単な絵を重ねない（会話の立ち絵で出すため。Ver.5.8 のあとで背景の画像を置いた）
      if (koki && !img) {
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
  // 道Bを進んだ先の背景（game-b）：濃い緑のベタ塗り（一度、森の木を描いたが、ユーザーの指示でベタ塗りに）
  function forestArt() {
    return `${ART_HEAD}<rect x="-20" y="-50" width="400" height="740" fill="#1f3d2b"/></svg>`;
  }
  // 画像を使っているかで場面の名前を変え、画像が後から読み込まれても描き直されるようにする
  function setScene(key, art, list) {
    K.setTownScene(key + (art.includes("<image") ? "-img" : ""), art, list);
  }

  /* ---------- 施設マップ（Ver.5.2〜：ユーザーの地図の絵の上に、ピンと名前の札を重ねる。1000×1000） ---------- */
  function townMap(animate) {
    const M = T.mapUi;
    // 写真①の標識より先に写真②の海抜を見つけたときも、海抜で色分けした地図にする（ピンはまだ出さない。Ver.5.8 のあとで）
    if (!pinsShown()) {
      const pre = elevShown();
      const fadePre = pre && U.elevFade !== true;
      if (fadePre) U.elevFade = true;
      U.elevFadeNow = fadePre;
      // 写真③の誘導標識を先に調べたときは、強調する施設（港町マリンビル）の札だけ出す（Ver.6.2 のあとで）
      const mk = U.bldgMark && T.guideTalk && T.guideTalk.mark;
      const only = mk ? `<g class="ts-pin ts-bldg-mark match" aria-label="${esc(T.facilities[mk].name)}">${pinInner(mk)}</g>` : "";
      return mapSvg(only, pre, fadePre);
    }
    const pins = FAC.map((k, idx) => {
      const f = T.facilities[k];
      const ms = misses(k);
      const v = visitOf(k);
      return `<g class="ts-pin ${U.bldgMark && k === T.guideTalk.mark ? "ts-bldg-mark" : ""} ${U.mapSel === k ? "sel" : ""} ${ms.length ? "dim" : "match"} ${animate && ms.length ? "dim-new" : ""} ${v ? "visited" : ""}" data-act="sel" data-arg="${k}" role="button" tabindex="0" aria-label="${esc(f.name)}" style="--d:${(0.3 + idx * 0.12).toFixed(2)}s">${pinInner(k)}</g>`;
    }).join("");
    // 写真②の海抜で絞り込むときから、海抜で色分けした地図に変える（Ver.5.8 のあとで。絞り込む動きのときは、ふわっと切り替える）
    const elev = useClue(M.filters.elev.clue);
    const elevNew = elev && animate && U.elevFade !== true;
    if (elevNew) U.elevFade = true;
    U.elevFadeNow = elevNew; // 凡例も一緒にふわっと出す
    return mapSvg(pins, elev, elevNew);
  }
  // ピンを出す前に、海抜で色分けした地図を出すか（写真②の海抜を見つけていて、「この範囲かな」の場面ではないとき）
  const elevShown = () => !!T.mapUi.elevImage && hasClue(T.mapUi.filters.elev.clue) && !U.mapIntro;
  // 海抜で色分けした地図の凡例（Ver.5.8 のあとで。色分けの地図を出しているときだけ、地図のすぐ下に）
  function elevLegend() {
    const M = T.mapUi;
    const L = M.elevLegend;
    if (!L || !M.elevImage || !(pinsShown() ? useClue(M.filters.elev.clue) : elevShown())) return "";
    return `<div class="ts-elev-legend ${U.elevFadeNow ? "fade-in" : ""}"><span class="el-title">${esc(L.title)}</span>
      ${L.items.map((it) => `<span class="el-item"><i style="background:${it.color}"></i>${esc(it.label)}</span>`).join("")}</div>`;
  }
  // ピン1つの中身（施設の x・y＝ピンの先、lx・ly＝札の中心。位置合わせモードでも描き直す）
  function pinInner(k) {
    const f = T.facilities[k];
    const v = visitOf(k);
    const w = 260;
    const h = 86;
    return `<rect class="tp-hit" x="${f.lx - w / 2}" y="${f.ly - h / 2}" width="${w}" height="${h}"/><circle class="tp-hit tp-hit-pin" cx="${f.x}" cy="${f.y - 70}" r="64"/>
        <path class="tp-drop" transform="translate(${f.x} ${f.y})" d="M0 0 L-33 -50 A40 40 0 1 1 33 -50 Z"/>
        ${v ? `<text class="tp-check" x="${f.x}" y="${f.y - 60}" text-anchor="middle">✓</text>` : `<circle class="tp-dot" cx="${f.x}" cy="${f.y - 74}" r="19"/>`}
        <rect class="tp-label" x="${f.lx - w / 2}" y="${f.ly - h / 2}" width="${w}" height="${h}" rx="34"/>
        <text class="tp-name" x="${f.lx}" y="${f.ly + 10}" text-anchor="middle">${esc(f.name)}</text>${pinSigns(f, h)}`;
  }
  // 名前の札の下に、その施設の標識を小さく並べる（Ver.5.8 のあとで追加。施設の一覧と同じ標識）
  function pinSigns(f, h) {
    if (!signsKnown() || !f.signs.length) return "";
    const S2 = 56; // 標識1つの大きさ（地図 1000×1000 に対して）
    const gap = 8;
    const all = f.signs.length * S2 + (f.signs.length - 1) * gap;
    const y = f.ly + h / 2 + 8;
    return `<g class="tp-signs">${f.signs
      .map((k, n) => {
        const x = f.lx - all / 2 + n * (S2 + gap);
        return `<rect x="${x - 3}" y="${y - 3}" width="${S2 + 6}" height="${S2 + 6}" rx="6" fill="#fff"/><svg x="${x}" y="${y}" width="${S2}" height="${S2}" viewBox="0 0 100 100">${pictoInner(k)}</svg>`;
      })
      .join("")}</g>`;
  }
  function mapSvg(pins, elev, fade) {
    const E = T.mapUi.elevImage;
    return `<svg class="map-svg ts-map ts-map-img" viewBox="0 0 1000 1000" role="img" aria-label="花守町の避難施設マップ（架空の地図）">
      <image href="${esc((U.mapIntro && T.mapUi.rangeImage) || T.mapUi.image)}" x="0" y="0" width="1000" height="1000"/>
      ${elev && E ? `<image class="ts-elev-map ${fade ? "fade-in" : ""}" href="${esc(E)}" x="0" y="0" width="1000" height="1000"/>` : ""}
      ${elev && E && T.mapUi.elevLowImage ? `<image class="ts-elev-low" href="${esc(T.mapUi.elevLowImage)}" x="0" y="0" width="1000" height="1000"/>` : ""}
      ${pins}
    </svg>`;
  }

  /* ---------------- 位置合わせモード（開発用。Ver.5.5〜。script.js の posAdjust に、施設マップと SNSの写真を足す） ---------------- */
  if (K.posTargets) {
    const r1 = (v) => Math.round(v * 10) / 10;
    // 施設マップ：ピンを押すとピンの先（x・y）、名前の札を押すと札（lx・ly）を動かす
    K.posTargets.push({
      area: "#screen .ts-map-img .ts-pin",
      pick(e) {
        const g = e.target.closest("#screen .ts-map-img .ts-pin");
        if (!g) return null;
        const k = g.dataset.arg;
        const f = T.facilities[k];
        const label = !!e.target.closest(".tp-label, .tp-name, rect.tp-hit:not(.tp-hit-pin)");
        const kx = label ? "lx" : "x";
        const ky = label ? "ly" : "y";
        let st = null;
        const redraw = () => document.querySelectorAll(`#screen .ts-pin[data-arg="${k}"]`).forEach((el) => (el.innerHTML = pinInner(k)));
        return {
          key: "pin:" + k + ":" + kx,
          title: `施設マップ：${f.name}（${label ? "名前の札" : "ピンの先"}）`,
          code: () => `x: ${f.x}, y: ${f.y}, lx: ${f.lx}, ly: ${f.ly}`,
          note: `data-tsunami.js の facilities.${k} の x・y（ピンの先）と lx・ly（札の中心）を書きかえてください（1000×1000 に対する数値）。ピンを押すとピン、札を押すと札が動きます。`,
          begin() {
            const svg = g.ownerSVGElement.getBoundingClientRect();
            st = { x: f[kx], y: f[ky], s: 1000 / svg.width };
          },
          drag(dx, dy) {
            f[kx] = Math.round(st.x + dx * st.s);
            f[ky] = Math.round(st.y + dy * st.s);
            redraw();
          },
          sliders: [],
          select(on) {
            document.querySelectorAll(`#screen .ts-pin[data-arg="${k}"]`).forEach((el) => el.classList.toggle("pos-sel", on));
          },
        };
      },
    });
    // SNSの写真：調べる範囲（clues の x・y・w・h）と、重ねた絵（標識・海抜表示・誘導標識）。写真の上ならどこをドラッグしても、選んでいるものが動く
    const snsItem = (p, kind, id) => {
      const photo = document.getElementById("storyPhoto");
      const img = K.hasImage(p.image);
      const setName = img ? "imgOverlay" : "overlay";
      const o = kind === "ov" ? (p[setName] || {})[id] : p.clues.find((c) => c.id === id);
      if (!o) return null;
      const keys = ["x", "y", "w"].concat(o.h !== undefined ? ["h"] : []);
      const redraw = () => {
        if (kind === "clue") {
          const b = photo && photo.querySelector(`.clue-spot[data-arg="${id}"]`);
          if (b) Object.assign(b.style, { left: o.x + "%", top: o.y + "%", width: o.w + "%", height: o.h + "%" });
        } else if (photo) {
          const svg = photo.querySelector("svg.story-svg");
          if (svg) svg.outerHTML = photoSvg(p);
          photo.querySelector(`[data-ov="${id}"]`)?.classList.add("pos-sel");
        }
      };
      const ovName = { sign: "避難場所の標識", plate: "海抜表示", guide: "誘導標識" };
      let st = null;
      const sess = {
        key: `sns:${p.id}:${kind}:${id}`,
        title: `写真${"①②③④⑤"[p.id - 1]}：${kind === "clue" ? `調べる範囲「${o.label}」` : `重ねた絵「${ovName[id] || id}」`}`,
        code: () => `{ ${keys.map((k) => `${k}: ${o[k]}`).join(", ")} }`,
        note:
          kind === "clue"
            ? `data-tsunami.js の sns.photos（写真${p.id}）の clues の「${o.id}」の x・y・w・h を書きかえてください（写真の幅・高さに対する％）。`
            : `data-tsunami.js の sns.photos（写真${p.id}）の ${setName}.${id} の数値を書きかえてください（写真の幅・高さに対する％。${img ? "画像があるとき" : "仮の絵のとき"}の重ね絵）。`,
        begin() {
          const r = photo.getBoundingClientRect();
          st = { x: o.x, y: o.y, w: r.width, h: r.height };
        },
        drag(dx, dy) {
          o.x = r1(st.x + (dx / st.w) * 100);
          o.y = r1(st.y + (dy / st.h) * 100);
          redraw();
        },
        sliders: keys
          .filter((k) => k === "w" || k === "h")
          .map((k) => ({
            label: k === "w" ? "幅" : "高さ",
            min: 2,
            max: 100,
            step: 0.5,
            get: () => o[k],
            set: (v) => {
              o[k] = v;
              redraw();
            },
          })),
        select(on) {
          if (!photo) return;
          const el = kind === "clue" ? photo.querySelector(`.clue-spot[data-arg="${id}"]`) : photo.querySelector(`[data-ov="${id}"]`);
          if (el) el.classList.toggle("pos-sel", on);
        },
      };
      // 同じ写真の中の、ほかに動かせるもの（パネルのボタンで選びなおす）
      const ovs = Object.keys(p[setName] || {});
      sess.items = p.clues
        .map((c) => ({ label: "範囲：" + c.label, on: kind === "clue" && c.id === id, pick: () => snsItem(p, "clue", c.id) }))
        .concat(ovs.map((n) => ({ label: "絵：" + (ovName[n] || n), on: kind === "ov" && n === id, pick: () => snsItem(p, "ov", n) })));
      return sess;
    };
    K.posTargets.push({
      area: "#storyPhoto",
      pick(e, cur) {
        const photo = e.target.closest("#storyPhoto");
        if (!photo) return null;
        const p = PHOTOS[U.story];
        // 今選んでいるものが同じ写真のものなら、そのまま動かす
        if (cur && String(cur.key).startsWith(`sns:${p.id}:`)) return cur;
        const spot = e.target.closest(".clue-spot");
        if (spot) return snsItem(p, "clue", spot.dataset.arg);
        const ov = e.target.closest("[data-ov]");
        if (ov) return snsItem(p, "ov", ov.dataset.ov);
        return p.clues[0] ? snsItem(p, "clue", p.clues[0].id) : null;
      },
    });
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
    reflection, // 振り返りの画面をすぐ出す（Ver.6.7〜。近くの避難場所の確認用）
  };
})();

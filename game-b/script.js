/* =========================================================
 * 雨の日の観光プランナー — ゲーム進行・共通部品（Ver.3.0）
 * テキスト・施設・営業時間・地図・判定条件は data.js（GAME_DATA）にあります。
 * このファイルは災害の種類に依存しない共通の進行役です。
 *
 * 画面の構成
 *  #bg     … 背景レイヤー（ロビーの背景画像と調べられる場所）。画面が変わっても作り直さない
 *  #screen … 前面の画面（やること・資料・会話ウィンドウ・下部ボタン）。画面ごとに描き直す
 *  #toast / #viewer … 通知と写真の拡大表示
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
  let CHARS = D.characters; // 会話に出る人物（ほかのシナリオでは人物を追加して使う）
  let ext = null; // ほかのシナリオ（洪水編など）を遊んでいるときの情報 {id, state, finished, dev}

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
      knownWishes: Object.keys(D.wishes).filter((k) => D.wishes[k].initial), // 調査メモ（お客様）に出ている希望
      wishLog: [], // {id, source, round, at}
      knownFacts: [], // 調査メモ（観光地・その他）に出ている情報
      factLog: [], // {id, source, round, at}
      firstSeen: {}, // 初回発見の演出を見たか（pamphlet / notice / reservation / phone）
      skipped: [], // スキップしたもの {what: "talk" | "tutorial", at}（Ver.3.7〜）
      tutorial: "map", // 最初の調査のチュートリアル：map → mapOpen → plan → planSlot → planPin → planAdd → planEnd → pamphlet → close → memo → memoOpen → done（map・mapOpen は Ver.3.7〜、plan〜 は Ver.3.8〜。Ver.3.8 でマップ → プラン → パンフレットの順にした）
      searchedReviews: [], // {spot, round, at}
      viewedPhotos: 0,
      viewedWeatherArticle: false,
      viewedBosaiSite: false,
      hazardDiscovered: null, // {at, round, openedCountBefore}
      visitorHeard: false, // 近所のおじいさんの話を聞いたか（Ver.4.4〜。お知らせの写真の拡大 viewedNoticePhoto は廃止）
      visitorChoice: null, // おじいさんへの返事："warn"（前兆かもしれないと呼びかけた）／"ignore"（風の音だと思った）
      basicIssues: [], // 提出前の基本条件チェックで見つかった問題
      safetyChecks: [], // {round, plan, pass, issues, at}
      firstPlan: null,
      firstSafety: null,
      finalPlan: null,
      finalSafety: null,
      openedAfterFail: [], // 安全チェック不合格のあとに確認した資料
      playerName: "", // 名前の入力画面で決めた主人公の名前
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
      current: null, // いま開いている探索画面（マップ・メモを閉じたときの戻り先）
      viewKey: null,
      pam: "list", // パンフレット：list / 施設ID
      phonePage: "home",
      tlPlace: null, // たびログで選んでいる施設
      tlDropdown: false,
      talkWho: null,
      memoTab: "guest",
      memoOpen: {}, // 調査メモ（観光地）の開閉
      mapMode: "tourist",
      mapPin: null,
      legendKey: null,
      planMemo: false, // プラン作成画面で調査メモを表示中か
      introHint: true,
      introVoiceDone: false, // 「ほかにも、…」を会話の枠で読んだか（読んだあとは上に1行で出す。Ver.3.7〜）
      voiceDone: {}, // 読み終えた（タッチで消した）心の声
      voiceTimer: null,
      autoTimer: null, // 自動で次へ進むときのタイマー（パンフレットの表紙など）
      tutSpot: null, // チュートリアルで詳細を見た観光地（調査メモで開いて見せる）
    };
  }

  function now() {
    return new Date().toISOString();
  }

  function logScene(id) {
    if (gameState) gameState.sceneLog.push({ scene: id, round: gameState.round, at: now() });
  }

  /* ---------------- ユーティリティ ---------------- */
  // 主人公の名前（名前の入力画面で決める。文章中の {なまえ} を置きかえる）
  const NAME_KEY = "amePlanner.playerName";
  // 一人称を選ぶ仕組みは Ver.4.3 でなくした。前に保存した一人称は「はじめから」で消すためにキーだけ残す
  const FP_KEY = "amePlanner.firstPerson";
  let playerName = "";

  try {
    playerName = localStorage.getItem(NAME_KEY) || "";
  } catch (err) {}
  // {なまえ} を置きかえる（1文字ずつ表示する会話でも置きかえた文字を出すため。Ver.3.9〜）
  function fillName(s) {
    return String(s).replace(/\{なまえ\}/g, playerName);
  }
  // 主人公の吹き出しの名前は、名札に書いた名前（game-b で。まだ名前がないときは data.js の me.name「わたし」）
  {
    const me = D.characters.me;
    const fallback = me.name;
    Object.defineProperty(me, "name", { get: () => playerName || fallback, configurable: true });
  }
  function esc(s) {
    return fillName(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function avatar(who, extra) {
    const c = CHARS[who];
    if (!c || !c.icon) return "";
    return `<span class="avatar ${extra || ""}" style="--c:${c.color}" aria-hidden="true">${esc(c.icon)}</span>`;
  }
  /* --- 本番の素材があるか確かめる（Ver.4.3〜） ---
   * 起動時に画像を読み込んでみて、読めたものだけ本番の画像を使う。読めないもの（まだ置いていない素材）は仮の絵を出す。
   * まだ置いていない画像は、開発者ツールに「見つからない」と1回ずつ出るが、動作には影響しない。 */
  const imgOk = new Map(); // パス → true（読めた）／false（ない・確認中）
  function probeImage(path) {
    if (!path || imgOk.has(path)) return;
    imgOk.set(path, false);
    const im = new Image();
    im.onload = () => imgOk.set(path, true);
    im.src = path;
  }
  function hasImage(path) {
    return !!path && imgOk.get(path) === true;
  }
  function spotPhotoPath(spot, index) {
    return D.assets.spotPhoto.replace("{id}", spot).replace("{n}", index);
  }
  Object.values(D.characters).forEach((c) => {
    probeImage(c.portrait);
    Object.values(c.faces || {}).forEach(probeImage); // 表情の画像（Ver.5.5〜）
  });
  Object.keys(D.spots).forEach((id) => [0, 1].forEach((n) => probeImage(spotPhotoPath(id, n)))); // 0：パンフレット用／1：口コミ用（Ver.4.8〜 2枚）
  [D.assets.cover, D.assets.signs].forEach(probeImage);

  // 立ち絵（画像がなければ仮の立ち絵）
  // 立ち絵は、会話でタップするたびに描き直すので decoding="sync"（Ver.5.6〜。async だとスマホで一瞬消えてチカチカする）
  // face：表情（Ver.5.5〜。characters.○○.faces = { sad: "画像", happy: "画像" }。会話の行の3つ目に { face: "happy" }）
  function portrait(who, speaking, face) {
    const c = CHARS[who];
    if (!c) return "";
    const cls = `portrait ${speaking ? "speaking" : ""}`;
    const fit = portraitFit(c);
    const fp = face && c.faces && c.faces[face];
    if (fp && imgOk.get(fp) !== false) return `<img class="${cls}" src="${esc(fp)}" alt="${esc(c.name)}" decoding="sync" data-who="${esc(who)}" style="${fit}">`;
    if (c.portrait && imgOk.get(c.portrait) !== false) return `<img class="${cls}" src="${esc(c.portrait)}" alt="${esc(c.name)}" decoding="sync" data-who="${esc(who)}" style="${fit}">`;
    return `<div class="${cls} ph" data-who="${esc(who)}" style="--c:${c.color};${fit}" aria-label="${esc(c.name)}（仮の立ち絵）">
        <span class="ph-head"></span><span class="ph-body"></span>
        <span class="ph-name">${esc(c.name)}</span><span class="ph-tag">立ち絵（仮）</span>
      </div>`;
  }
  // 立ち絵の人ごとの微調整（Ver.5.5〜。characters.○○.adjust = { scale, x, y }。x・y は立ち絵の幅・高さに対する％。位置合わせモードで数値を確かめる）
  // 書いていない値は、style.css の .portrait の共通の値（全員の会話中の位置）のまま
  // inLandslide：土砂災害編のあいだは、characters.○○.adjustLandslide があればそちらを使う（game-b で。母はミサキ・ユイと同じ大きさに）
  let inLandslide = false;
  function portraitFit(c) {
    const a = (inLandslide && c.adjustLandslide) || c.adjust || {};
    // ox：2人並ぶとき（絵の左右を切るとき）に、絵のどこを残すか（％。50 でまん中。Ver.6.9 のあとで。人物が絵のまん中にいないときに）
    return [a.scale !== undefined ? `--ps:${a.scale}` : "", a.x !== undefined ? `--px:${a.x}%` : "", a.y !== undefined ? `--py:${a.y}%` : "", a.ox !== undefined ? `--ox:${a.ox}%` : ""].filter(Boolean).join(";");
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
  function opened(key) {
    return gameState.openedMaterials.some((m) => m.key === key);
  }

  /* --- 調査メモへの追加（重複しない。新しく追加したときだけ通知） --- */
  function reveal(ids, source) {
    const added = ids.filter((id) => !knows(id));
    added.forEach((id) => {
      gameState.knownWishes.push(id);
      gameState.wishLog.push({ id, source, round: gameState.round, at: now() });
    });
    // 「調査メモに追加しました」の通知は出さない（game-b で、ユーザーの指示で。文言 D.memo.added は残す）
    return added;
  }
  function addFacts(ids, source) {
    const added = ids.filter((id) => !gameState.knownFacts.includes(id));
    added.forEach((id) => {
      gameState.knownFacts.push(id);
      gameState.factLog.push({ id, source, round: gameState.round, at: now() });
    });
    // 「調査メモに追加しました」の通知は出さない（game-b で、ユーザーの指示で。文言 D.memo.added は残す）
    return added;
  }
  // 観光地の情報（ID → 表示文）
  function spotFactText(id) {
    const [spot, kind, n] = id.split(":");
    const s = SPOTS[spot];
    if (kind === "brief") return s.brief;
    if (kind === "hours") return `${s.hoursLabel || "営業"}：${s.hours.map((h) => SLOTS[h].label).join("・")}`;
    if (kind === "district") return `場所：${s.district}`;
    if (kind === "detail") return s.detail[+n];
    if (kind === "act") {
      const a = s.activities[+n];
      return `${a.name}：${a.slots.map((h) => SLOTS[h].label).join("・")}のみ`;
    }
    if (kind === "review") return D.reviews.memo[spot];
    return "";
  }

  /* --- 営業時間アイコン --- */
  function hoursIcons(hours, label) {
    return `<span class="hours">${label ? `<span class="hours-label">${esc(label)}</span>` : ""}${SLOT_KEYS.map(
      (s) => `<span class="h ${hours.includes(s) ? "on" : "off"}" title="${esc(SLOTS[s].label)}${hours.includes(s) ? "：営業" : "：時間外"}">${SLOTS[s].icon ? `<span aria-hidden="true">${SLOTS[s].icon}</span>` : ""}${esc(SLOTS[s].label)}</span>`
    ).join("")}</span>`;
  }

  /* --- 仮の写真（施設ごとの色と形のイラスト。本番の写真に差し替える） --- */
  const ART_COLORS = {
    garden: ["#b7d7ae", "#5c996d", "#e0efbf"],
    clockCafe: ["#e6c9b6", "#ce8f81", "#ffd87a"],
    glass: ["#9dc5d6", "#477c98", "#f6b9a0"],
    museum: ["#aabdab", "#789b73", "#f4e5c3"],
    kominka: ["#d6b9a0", "#9c8063", "#f4d9a4"],
    shrine: ["#bfcba7", "#728866", "#cf9d76"],
  };
  const artCache = new Map();
  function art(spot, index) {
    const key = spot + index;
    if (artCache.has(key)) return artCache.get(key);
    const [a, b, c] = ART_COLORS[spot] || ["#ddd", "#999", "#eee"];
    const v = index % 3;
    const shapes = {
      garden: `<path d="M0 150L70 85 145 150 210 75 320 170V260H0Z" fill="${b}" opacity=".45"/><path d="M0 225 Q50 130 80 235T170 210T280 170L320 255Z" fill="${b}"/><circle cx="${70 + v * 80}" cy="115" r="43" fill="${c}" opacity=".85"/>`,
      clockCafe: `<rect x="30" y="80" width="260" height="150" rx="14" fill="${b}"/><rect x="${55 + v * 20}" y="110" width="110" height="90" fill="${c}"/><circle cx="220" cy="135" r="40" fill="${c}"/><path d="M220 100v35h25" stroke="${b}" stroke-width="7" fill="none"/>`,
      glass: `<path d="M0 200L90 110 160 170 225 90 320 195V260H0Z" fill="${b}" opacity=".6"/><path d="M${120 + v * 20} 80l-35 110h125L${175 + v * 20} 80Z" fill="${b}" opacity=".85"/><ellipse cx="${148 + v * 20}" cy="80" rx="28" ry="9" fill="${c}"/>`,
      museum: `<rect x="35" y="78" width="250" height="155" fill="${c}"/><path d="M35 120h250M100 78v155M220 78v155" stroke="${b}" stroke-width="8"/><circle cx="${140 + v * 30}" cy="170" r="40" fill="${b}" opacity=".7"/>`,
      kominka: `<rect x="35" y="105" width="245" height="130" fill="${c}"/><path d="M15 115L155 35l150 80Z" fill="${b}"/><rect x="${110 + v * 30}" y="138" width="60" height="97" fill="${b}"/>`,
      shrine: `<path d="M0 210Q60 120 140 205T320 170V260H0Z" fill="${b}" opacity=".5"/><path d="M90 228V108h140v120" stroke="${b}" stroke-width="12" fill="none"/><path d="M80 105H240" stroke="${b}" stroke-width="20"/><circle cx="${200 + v * 30}" cy="95" r="40" fill="${c}"/>`,
    }[spot] || "";
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 260"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${c}"/></linearGradient></defs><rect width="320" height="260" fill="url(#g)"/><g transform="translate(${-v * 70} ${v * 12}) scale(${1 + v * 0.25})">${shapes}</g>${v === 2 ? `<rect width="320" height="260" fill="${c}" opacity=".18"/>` : ""}<rect y="240" width="320" height="20" fill="${b}" opacity=".35"/></svg>`;
    const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    artCache.set(key, url);
    return url;
  }
  // 観光地の写真：本番の写真（D.assets.spotPhoto）があればそれを、なければ仮の絵を出す。label は仮の絵のときだけ出す
  function photoSrc(spot, index) {
    const p = spotPhotoPath(spot, index);
    return hasImage(p) ? p : art(spot, index);
  }
  function photo(spot, index, cls, label) {
    const real = hasImage(spotPhotoPath(spot, index));
    return `<span class="photo ${cls || ""}"><img src="${photoSrc(spot, index)}" alt="${esc(SPOTS[spot].name)}の写真${real ? "" : "（仮）"}" decoding="sync">${label && !real ? `<span class="photo-tag">${esc(label)}</span>` : ""}</span>`;
  }

  /* ---------------- 判定（Ver.2.2 から変更なし） ---------------- */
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
      if (cond.riskyRoads.includes(s.road)) issues.push({ slot, spot: id, type: "road" });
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

  /* ---------------- 画面の土台 ---------------- */
  // 背景レイヤー（ロビー画像は最初に1回だけ作る）
  app.innerHTML = `
    <div id="bg" class="bg bg-title" aria-hidden="false">
      <div class="lobby-scene" id="lobbyScene">
        <img class="lobby-img" src="${esc(D.lobby.bg)}" alt="" decoding="async" fetchpriority="high">
        <div class="hotspots" id="lobbyHotspots"></div>
      </div>
      <div class="town-scene" id="townScene"></div>
      <div class="bg-shade"></div>
    </div>
    <div id="screen"></div>
    <div id="viewer" class="viewer" hidden></div>
    <div id="toast" class="toast" role="status" aria-live="polite" hidden></div>`;
  const bgEl = document.getElementById("bg");
  const screenEl = document.getElementById("screen");
  const toastEl = document.getElementById("toast");
  const viewerEl = document.getElementById("viewer");

  // 調べられる場所のボタン（ロビー・町の背景で共通）。x・y は背景画像に対する％
  // figures があるときは、ラベルの代わりに立ち絵の画像を置く（x・y は足元の中央、w は幅）
  function hotspotsHtml(list) {
    return list
      .map((h) =>
        h.figures
          ? `<button class="hot hot-figures ${h.cls || ""}" data-act="hot" data-arg="${h.id}" aria-label="${esc(h.label)}" style="left:${h.x}%;top:${h.y}%;width:${h.w}%;--fig-gap:${h.gap || 0}%">
                ${h.figures.map((src) => `<img src="${esc(src)}" alt="" decoding="sync" draggable="false">`).join("")}</button>`
          : `<button class="hot ${h.cls || ""}${h.w && h.h ? " hot-box" : ""}" data-act="hot" data-arg="${h.id}" aria-label="${esc(h.label)}" style="left:${h.x}%;top:${h.y}%;--ax:${h.ax === undefined ? 0.5 : h.ax}${h.w && h.h ? `;width:${h.w}%;height:${h.h}%` : ""}">
                <span class="hot-ring" aria-hidden="true"></span><span class="hot-label">${esc(h.label)}</span><span class="hot-check" aria-hidden="true">✓</span></button>`
      )
      .join("");
  }
  // ロビーの調べられる場所をシナリオごとに入れ替える（同じ内容なら作り直さない）
  function setLobbyHotspots(list) {
    const el = document.getElementById("lobbyHotspots");
    const html = hotspotsHtml(list);
    if (el.dataset.html !== html) {
      el.innerHTML = html;
      el.dataset.html = html;
    }
  }
  // 町の背景（洪水編など。art は背景のSVG、hotspots は調べられる場所）
  function setTownScene(key, art, list) {
    const el = document.getElementById("townScene");
    const sig = key + "|" + list.map((h) => h.id + (h.cls ? "." + h.cls : "")).join(",");
    if (el.dataset.sig === sig) return;
    el.dataset.sig = sig;
    el.innerHTML = `${art}<div class="hotspots">${hotspotsHtml(list)}</div>`;
  }
  setLobbyHotspots(D.lobby.hotspots);

  // bg：title / lobby / lobby-dim / lobby-night / lobby-morning / paper / dark など
  function setBg(bg) {
    const lobby = /^lobby/.test(bg);
    const town = /^town/.test(bg);
    bgEl.className = `bg bg-${bg}${lobby ? " show-lobby" : ""}${town ? " show-town" : ""}`;
  }

  function updateHotspots() {
    const map = { notice: "notice", ledger: "reservation", pamphlet: "pamphlet", guests: "talk" };
    bgEl.querySelectorAll(".hot").forEach((b) => b.classList.toggle("done", opened(map[b.dataset.arg])));
  }

  function taskText() {
    return gameState && gameState.round === 2 ? D.explore.taskRetry : D.explore.task;
  }

  /* ---------- 今だけ（画面の確認用。Ver.5.1〜）：「◀ 前の画面」で、ひとつ前に描いた画面に戻る ----------
   * 画面を描くたびに、その画面の見た目・操作・進行状態を覚えておき、戻るときに元に戻す。
   * 確認が終わったら TEMP_BACK を false にする（ボタンが消え、ブラウザの「戻る」も元の動きに戻る）。 */
  const TEMP_BACK = false; // Ver.5.8 のあとで、ユーザーの指示で一旦なくした（true に戻すとまた出る）
  const backStack = [];
  let backCur = null;
  const cloneSafe = (o) => {
    try {
      return structuredClone(o);
    } catch (err) {
      return null;
    }
  };
  function backTargets() {
    return [gameState, ui].concat(ext && ext.snap ? ext.snap() : []).filter((o) => o && typeof o === "object");
  }
  function backRemember(bg) {
    if (!TEMP_BACK) return;
    if (backCur) {
      backCur.html = screenEl.innerHTML;
      backCur.bgHtml = bgEl.innerHTML;
      backCur.scrolls = {};
      screenEl.querySelectorAll("[data-scroll]").forEach((el) => (backCur.scrolls[el.dataset.scroll] = el.scrollTop));
      backStack.push(backCur);
      if (backStack.length > 300) backStack.shift();
    }
    backCur = { bg, ext, CHARS, gameState, ui, targets: backTargets().map((o) => [o, cloneSafe(o)]) };
  }
  function backAfterRender() {
    if (backCur) backCur.actions = actions;
  }
  function goPrev() {
    document.querySelectorAll(".modal, .ts-fade, .ts-xfade").forEach((el) => el.remove());
    if (!viewerEl.hidden) closeViewer();
    const prev = backStack.pop();
    if (!prev) return toast("これ以上は戻れません", true);
    ext = prev.ext;
    CHARS = prev.CHARS;
    gameState = prev.gameState;
    ui = prev.ui;
    prev.targets.forEach(([o, c]) => {
      if (!c) return;
      Object.keys(o).forEach((k) => delete o[k]);
      Object.assign(o, cloneSafe(c));
    });
    setBg(prev.bg);
    bgEl.innerHTML = prev.bgHtml;
    screenEl.innerHTML = prev.html;
    // 1文字ずつ表示している途中だった会話は、全文を出した状態に
    screenEl.querySelectorAll(".textbox.typing").forEach((b) => {
      const t = b.querySelector(".typed");
      const u = b.querySelector(".untyped");
      if (t && u) {
        t.textContent += u.textContent;
        u.textContent = "";
      }
      b.classList.remove("typing");
    });
    screenEl.querySelectorAll(".talk-btn.wait").forEach((b) => {
      b.classList.remove("wait");
      b.removeAttribute("tabindex");
    });
    screenEl.querySelectorAll(".footer.ts-wait").forEach((f) => f.classList.remove("ts-wait"));
    screenEl.querySelectorAll("[data-scroll]").forEach((el) => {
      if (prev.scrolls && prev.scrolls[el.dataset.scroll] !== undefined) el.scrollTop = prev.scrolls[el.dataset.scroll];
    });
    actions = prev.actions || {};
    backCur = prev;
    toastEl.hidden = true;
  }
  if (TEMP_BACK) {
    const b = document.createElement("button");
    b.className = "temp-back";
    b.type = "button";
    b.textContent = "◀ 前の画面";
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      goPrev();
    });
    app.appendChild(b);
  }

  let menuExtra = []; // メニューの上に足す項目（{ label, act }。画面ごと。Ver.6.2 のあとで。依頼一覧の「名前を書き換える」）
  function render({ scene, task, bg, body, footer, noTop, keepScroll, cls, topLeft, menu }) {
    menuExtra = menu || [];
    backRemember(bg || "paper");
    actions = {};
    // スクロール位置を保つ（同じ画面の中での操作のとき）
    const scrolls = {};
    if (keepScroll) screenEl.querySelectorAll("[data-scroll]").forEach((el) => (scrolls[el.dataset.scroll] = el.scrollTop));
    setBg(bg || "paper");
    // 右上はメニューのボタン（☰）1つ（Ver.6.0 のあとで。それまでの DEV・⟲ のボタンはメニューの中へ）
    const tools = `<span class="top-right"><button class="icon-btn menu-btn" data-act="menu" aria-label="${esc(D.ui.menu.label)}" aria-haspopup="true" aria-expanded="false"><span aria-hidden="true">☰</span></button></span>`;
    let top = "";
    if (task) {
      top = `<header class="taskbar"><div class="task"><b>${esc(D.explore.taskLabel)}</b>${esc(task)}</div>${tools}</header>`;
    } else if (!noTop) {
      top = `<header class="topbar">${topLeft || `<span class="scene-label">${esc(scene || "")}</span>`}${tools}</header>`;
    }
    screenEl.innerHTML = `
      <div class="screen ${cls || ""}">
        ${top}
        <main class="content" id="content" data-scroll="content">${body}</main>
        ${footer ? `<footer class="footer">${footer}</footer>` : ""}
      </div>`;
    actions.askTitle = askTitle;
    actions.dev = ext && ext.dev ? ext.dev : openDev;
    actions.menu = toggleMenu;
    backAfterRender();
    if (keepScroll) {
      screenEl.querySelectorAll("[data-scroll]").forEach((el) => {
        if (scrolls[el.dataset.scroll] !== undefined) el.scrollTop = scrolls[el.dataset.scroll];
      });
    } else {
      const first = screenEl.querySelector("[data-autofocus]");
      if (first) first.focus({ preventScroll: true });
    }
  }

  // どの画面でも同じ動きをする操作（game-b）。画面ごとの actions になければこちらを使う
  const commonActs = {
    // 地図の青葉峠の ⚠️：押すと「土砂災害の前兆現象が確認された」をそばに出す・もう一度で隠す（描き直さない）
    passWarn: () => {
      const btn = screenEl.querySelector(".mp-warn");
      const pop = screenEl.querySelector(".mp-warn-pop");
      if (!btn || !pop) return;
      pop.hidden = !pop.hidden;
      btn.setAttribute("aria-expanded", String(!pop.hidden));
    },
  };
  // クリック／タップの共通処理（背景レイヤーの調べられる場所も含む）
  app.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (!el || el.disabled || el.getAttribute("aria-disabled") === "true") return;
    const fn = actions[el.dataset.act] || commonActs[el.dataset.act];
    if (fn) {
      e.preventDefault();
      fn(el.dataset.arg);
    }
  });
  // キーボード：Enter / Space で会話を進める、Esc で閉じる
  document.addEventListener("keydown", (e) => {
    if (document.querySelector(".modal")) return;
    if (e.key === "Escape") {
      if (!viewerEl.hidden) return closeViewer();
      if (actions.back) actions.back();
      return;
    }
    if (e.key !== "Enter" && e.key !== " ") return;
    // ボタン以外の操作できる要素（地図のピン・パンフレットの表紙）も Enter / Space で反応させる
    const ae = document.activeElement;
    if (ae && ae.dataset && ae.dataset.act && ae.tagName !== "BUTTON") {
      e.preventDefault();
      ae.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      return;
    }
    const tag = ae && ae.tagName;
    if (tag === "BUTTON" || tag === "A" || tag === "TEXTAREA") return; // ボタンは標準動作
    const nx = screenEl.querySelector('[data-act="next"], [data-act="found"]');
    if (nx) {
      e.preventDefault();
      nx.click();
    }
  });

  // ブラウザの「戻る」でゲームから離れないようにする（戻る＝画面内の「戻る・閉じる」）
  function trapHistory() {
    try {
      history.pushState({ amePlanner: true }, "");
    } catch (e) {}
  }
  window.addEventListener("popstate", () => {
    if (TEMP_BACK) {
      trapHistory();
      return goPrev(); // 今だけ：ブラウザの「戻る」も、ひとつ前の画面へ
    }
    if (!gameState && !ext) return;
    trapHistory();
    const modal = document.querySelector(".modal");
    if (modal) return modal.querySelector('[data-m="no"], [data-m="yes"]').click();
    if (!viewerEl.hidden) return closeViewer();
    if (actions.back) return actions.back();
    askTitle();
  });
  window.addEventListener("beforeunload", (e) => {
    const playing = ext ? !ext.finished() : gameState && !gameState.finishedAt;
    if (playing && !DEV) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  // 通知（調査メモに追加したときなど）
  let toastTimer = 0;
  // other：洪水編・津波編から呼ばれたとき true（土砂災害編だけ位置を変えられるようにする。Ver.3.1〜）
  function toast(text, other) {
    toastEl.classList.toggle("toast-landslide", !other);
    // （メモへの追加は画面を描き直す前に呼ばれることがあるので、描き直したあとで位置を決める）
    toastEl.style.bottom = "";
    setTimeout(placeToast, 0);
    toastEl.textContent = text;
    toastEl.hidden = false;
    toastEl.classList.remove("show");
    void toastEl.offsetWidth;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toastEl.hidden = true), 2200);
  }

  // 画面の下に心の声の枠が出ているときは、お知らせをその上に出す（重ならないように。Ver.3.7〜）
  function placeToast() {
    const vb = toastEl.classList.contains("toast-landslide") && screenEl.querySelector(".voice-wrap .voice-box");
    const host = toastEl.parentElement;
    toastEl.style.bottom = vb && host ? `${host.getBoundingClientRect().bottom - vb.getBoundingClientRect().top + 10}px` : "";
  }

  // 写真の拡大表示
  function openViewer(spot, index) {
    gameState.viewedPhotos++;
    viewerEl.innerHTML = `<div class="viewer-box" role="dialog" aria-modal="true" aria-label="写真の拡大">
        <img src="${photoSrc(spot, index)}" alt="${esc(SPOTS[spot].name)}の写真${hasImage(spotPhotoPath(spot, index)) ? "" : "（仮）"}">
        <button class="pill light" data-v="close">${esc(D.reviews.viewerClose)}</button>
      </div>`;
    viewerEl.hidden = false;
    viewerEl.querySelector("button").focus();
  }
  function closeViewer() {
    viewerEl.hidden = true;
    viewerEl.innerHTML = ""; // 拡大画像をメモリに残さない
  }
  viewerEl.addEventListener("click", (e) => {
    if (e.target === viewerEl || e.target.closest('[data-v="close"]')) closeViewer();
  });

  // 確認ダイアログ（共通）。no を省略するとボタン1つ
  // 上の帯（DEV・タイトルへ戻るボタンの左）にボタンを足す
  function addTopButton(html) {
    const tr = screenEl.querySelector(".top-right");
    if (tr) tr.insertAdjacentHTML("afterbegin", html);
  }

  function confirmModal({ title, body, yes, no, yesClass, onYes, center }) {
    const ov = document.createElement("div");
    ov.className = "modal";
    ov.innerHTML = `
      <div class="modal-box${center ? " modal-centered" : ""}" role="dialog" aria-modal="true">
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
  // lines: [[who, text], ...] / opts: {scene, bg, cast, extra, cls}
  // 3つ目に { button: "話しかける" } を書いた行は、文章をタップしても進まず、そのボタンを押すと次へ進む（Ver.3.1〜）
  function dialogue(lines, done, opts) {
    opts = opts || {};
    // 文章を1文字ずつ表示する（土砂災害編のみ。Ver.3.6〜）。ほかの編は InnKit から instant:true で呼ぶ。
    // 動きを減らす設定の端末では、最初から全文を出す。
    const typeOn = !opts.instant && !(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
    let i = 0;
    const show = () => {
      const idx = i; // この行の番号（前の画面に戻ったときも、この行の次へ進むように）
      const [who, rawText, lineOpt] = lines[i];
      const raw = fillName(rawText);
      const btn = lineOpt && lineOpt.button;
      // この行でBGMを止める（[話す人, 文章, { bgm: "off" }]。Ver.5.2〜）
      if (lineOpt && lineOpt.bgm === "off") bgm.off();
      // この行から場面の曲を流す（[話す人, 文章, { music: "曲のファイル" }]）。music: "off" で少しずつ止める（Ver.5.2〜）
      if (lineOpt && lineOpt.music === "off") bgm.musicOff();
      else if (lineOpt && lineOpt.music === "stop") bgm.musicOff(true); // すぐ止める（Ver.5.5〜）
      else if (lineOpt && lineOpt.music) bgm.music(lineOpt.music);
      // bgm: "on" で、タイトルからの曲（止めたところの続き）に戻す
      if (lineOpt && lineOpt.bgm === "on") bgm.on();
      // この行で効果音を1回鳴らす（[話す人, 文章, { se: "音のファイル" }]。ドアの開け閉めなど。Ver.5.2〜）
      if (lineOpt && lineOpt.se) {
        const a = bgm.se(lineOpt.se, lineOpt.seVolume);
        // seMs：長い音を、鳴らしはじめて何ミリ秒かで少しずつ小さくして止める（game-b。地鳴りの音など）
        if (a && lineOpt.seMs > 0) {
          setTimeout(() => {
            const v0 = a.volume, t0 = Date.now(), FADE = 800;
            const tick = () => {
              const k = Math.min(1, (Date.now() - t0) / FADE);
              try { a.volume = Math.max(0, v0 * (1 - k)); } catch (e) {}
              if (k < 1) requestAnimationFrame(tick); else a.pause();
            };
            tick();
            setTimeout(() => a.pause(), FADE + 100); // スマホ（iPhone）は音量を変えられないので、時間で必ず止める
          }, lineOpt.seMs);
        }
      }
      // se2：同じ行で、もう1つ効果音を重ねて鳴らす（game-b。地鳴りに木が倒れる音を混ぜるなど）。se2Delay ミリ秒遅らせる
      if (lineOpt && lineOpt.se2) bgm.se(lineOpt.se2, lineOpt.se2Volume, lineOpt.se2Delay || 0);
      const ch = CHARS[who];
      const speaking = who === "think" ? "me" : who;
      // { face: "happy" } の行は、話している人をその表情の絵にする（Ver.5.5〜）
      // { faces: { wataru: "sad" } } の行は、話していない人もその表情の絵にする（Ver.6.4 のあとで。話していないあいだも表情を続けるとき）
      const faceOf = (w) => (lineOpt && w === speaking && lineOpt.face) || (lineOpt && lineOpt.faces && lineOpt.faces[w]) || null;
      const cast = (opts.cast || ["mom"]).map((w) => portrait(w, w === speaking, faceOf(w))).join("");
      // 前の画面に出ていた人物（新しく出てくる人物を見分けるため。Ver.5.8〜）
      const before = new Set(Array.from(screenEl.querySelectorAll(".cast [data-who]")).map((el) => el.dataset.who));
      const cls = who === "sys" ? "narration" : who === "think" ? "think" : "";
      const chars = Array.from(String(raw));
      // まだ出ていない文字は見えない状態で置いておき、文字が増えても枠の高さ（＝立ち絵の位置）が変わらないようにする
      const lineHtml = typeOn
        ? `<span class="line" aria-label="${esc(raw)}"><span class="typed"></span><span class="untyped" aria-hidden="true">${esc(raw)}</span></span>`
        : `<span class="line">${esc(raw)}</span>`;
      render({
        scene: opts.scene,
        bg: opts.bg || "lobby",
        cls: "talk-screen " + (opts.cls || ""),
        body: `
          ${opts.extra ? `<div class="talk-extra">${opts.extra}</div>` : ""}
          <div class="cast">${cast}</div>`,
        footer: btn
          ? `
          <button class="btn primary talk-btn${typeOn ? " wait" : ""}" data-act="talkGo"${typeOn ? ' tabindex="-1"' : " data-autofocus"}>${esc(btn)}</button>
          <button class="textbox has-btn ${cls}${typeOn ? " typing" : ""}" data-act="next"${ch.name && who !== "think" ? ` style="--c:${ch.color}"` : ""}>
            ${ch.name && who !== "think" ? `<span class="speaker" style="--c:${ch.color}">${esc(ch.name)}</span>` : ""}
            ${lineHtml}
          </button>`
          : `
          <button class="textbox ${cls}${typeOn ? " typing" : ""}" data-act="next" data-autofocus${ch.name && who !== "think" ? ` style="--c:${ch.color}"` : ""}>
            ${ch.name && who !== "think" ? `<span class="speaker" style="--c:${ch.color}">${esc(ch.name)}</span>` : ""}
            ${lineHtml}
            <span class="tap" aria-hidden="true">▼</span>
          </button>`,
      });
      // { photo: "画像のファイル" } の行は、その写真を画面のまん中に重ねて見せる（津波編の写真②など。Ver.6.3 のあとで）
      // photoHtml：画像の代わりに絵（SVG など）をそのまま入れる（津波編は標識などを重ねた写真）
      if (lineOpt && (lineOpt.photo || lineOpt.photoHtml)) {
        const content = screenEl.querySelector(".content");
        const pic = lineOpt.photoHtml || `<img src="${esc(lineOpt.photo)}" alt="">`;
        if (content) content.insertAdjacentHTML("beforeend", `<div class="talk-photo-wrap" aria-hidden="true"><div class="talk-photo">${pic}</div></div>`);
      }
      // { recall: "画像のファイル" } の行は、その絵を画面に重ねて、思い出しているように見せる（Ver.6.0 のあとで）
      if (lineOpt && lineOpt.recall) {
        const content = screenEl.querySelector(".content");
        if (content) content.insertAdjacentHTML("beforeend", `<div class="recall-wrap" aria-hidden="true"><div class="recall"><img src="${esc(lineOpt.recall)}" alt=""></div></div>`);
      }
      const box = screenEl.querySelector(".footer .textbox");
      const typedEl = box && box.querySelector(".typed");
      const untypedEl = box && box.querySelector(".untyped");
      let n = 0;
      let timer = null;
      const finish = () => {
        clearInterval(timer);
        timer = null;
        if (typedEl) {
          typedEl.textContent = raw;
          untypedEl.textContent = "";
        }
        if (box) box.classList.remove("typing");
        // 「話しかける」などのボタンは、文章が出切ってから出す
        const tb = screenEl.querySelector(".talk-btn.wait");
        if (tb) {
          tb.classList.remove("wait");
          tb.removeAttribute("tabindex");
          tb.focus({ preventScroll: true });
        }
      };
      // { wait: ミリ秒 } の行は、その時間だけ人物と吹き出しを隠してから出す（ドアの音のあとに間を置くなど。Ver.5.5〜）
      // 人物が出きってから吹き出しを出す（人物のあと LINE_GAP ミリ秒）
      const LINE_GAP = 400;
      const waitMs = (lineOpt && lineOpt.wait) || 0;
      // 新しく人物が出てくる行（会話の始まりなど）：人物が出きってから吹き出しを出す（全部の会話。Ver.5.8〜）
      const newcomers = waitMs ? [] : Array.from(screenEl.querySelectorAll(".cast [data-who]")).filter((el) => !before.has(el.dataset.who));
      // { boxDelay: ミリ秒 } の行は、画面（標識の拡大など）を先に出し、その時間がたってから吹き出しを出す（Ver.5.8 のあとで追加）
      const boxDelay = (!waitMs && lineOpt && lineOpt.boxDelay) || 0;
      const boxMs = waitMs ? waitMs + LINE_GAP : boxDelay || (newcomers.length ? LINE_GAP : 0);
      if (newcomers.length || boxDelay) {
        const footEl = screenEl.querySelector(".footer");
        newcomers.forEach((el) => el.classList.add("line-appear"));
        if (footEl) {
          footEl.classList.add("line-wait");
          setTimeout(() => footEl.classList.replace("line-wait", "line-appear"), boxMs);
        }
      }
      if (waitMs) {
        const castEl = screenEl.querySelector(".cast");
        const footEl = screenEl.querySelector(".footer");
        [castEl, footEl].forEach((el) => el && el.classList.add("line-wait"));
        setTimeout(() => castEl && castEl.classList.replace("line-wait", "line-appear"), waitMs);
        setTimeout(() => footEl && footEl.classList.replace("line-wait", "line-appear"), boxMs);
      }
      if (typeOn && typedEl) setTimeout(() => {
        if (!typedEl.isConnected) return;
        timer = setInterval(() => {
          if (!typedEl.isConnected) return clearInterval(timer); // 途中で別の画面に変わったとき
          if (box.closest(".ts-wait, .line-wait")) return; // 吹き出しを隠しているあいだは文字を進めない（Ver.5.5〜）
          n++;
          if (n >= chars.length) return finish();
          typedEl.textContent = chars.slice(0, n).join("");
          untypedEl.textContent = chars.slice(n).join("");
        }, 45);
      }, boxMs);
      const go = () => {
        clearInterval(timer);
        timer = null;
        i = idx + 1;
        if (i >= lines.length) done();
        else show();
      };
      // 文字を出している途中にタップしたら、まず全文を出す
      // スキップ（opts.skip があるときだけ。最初の会話用。Ver.3.7〜）：上の帯に「会話をスキップ」を出す
      if (opts.skip) {
        addTopButton(`<button class="icon-btn skip-btn" data-act="skipTalk">${esc(D.ui.skipTalk)}</button>`);
        actions.skipTalk = () =>
          confirmModal({
            title: D.ui.skipTalkTitle,
            body: `<p>${esc(D.ui.skipTalkBody)}</p>`,
            yes: D.ui.skipYes,
            no: D.ui.skipNo,
            onYes: () => {
              clearInterval(timer);
              if (gameState) gameState.skipped.push({ what: "talk", at: now() });
              opts.skip();
            },
          });
      }
      actions.next = () => {
        if (timer) return finish();
        if (btn) return; // ボタンのある行は、ボタンを押したときだけ進む
        go();
      };
      actions.talkGo = () => {
        if (timer) return finish();
        go();
      };
      // { auto: ミリ秒 } の行は、その時間がたつと自動で次へ進む（タップでは進まない。Ver.5.5〜）
      if (lineOpt && lineOpt.auto) {
        actions.next = () => {};
        if (box) box.classList.add("auto-line");
        // { nobox: true } なら吹き出しを出さない（電話が切れた「―――」の行など）
        if (lineOpt.nobox && box) box.closest(".footer").classList.add("line-nobox");
        setTimeout(() => {
          if (box && box.isConnected) go();
        }, lineOpt.auto);
      }
    };
    show();
  }

  // 区切りごとに登場人物が変わる会話 segments: [{cast, lines}]
  function dialogueSegments(segments, done, opts) {
    let k = 0;
    const step = () => {
      if (k >= segments.length) return done();
      const my = k;
      const seg = segments[k++];
      dialogue(
        seg.lines,
        () => {
          k = my + 1;
          step();
        },
        Object.assign({}, opts, { cast: seg.cast })
      );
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
  // 見つけたときのメッセージ（タップで次へ）
  // 見つけたときのひとことを閉じる：画面は描き直さず、ひとことだけ消す（game-b で。描き直すと背景が一瞬消えて見えたため）
  function closeFound(key) {
    gameState.firstSeen[key] = true;
    const b = screenEl.querySelector(".found-bubble");
    if (b) b.remove();
  }
  function foundBubble(text) {
    return `<button class="found-bubble" data-act="found" data-autofocus><span>${esc(text)}</span><span class="tap">▼</span></button>`;
  }

  /* ---------------- タイトル ---------------- */
  // スタート画面（Ver.3.9〜）：はじめて遊ぶときは、はじめの物語 → 名前の入力 → 最初の依頼へ続けて進む（Ver.5.0〜）。
  // 2回目からは依頼一覧（scenarioMenu）へ。依頼一覧は scenarios.js
  const INTRO_KEY = "amePlanner.introSeen";
  function introSeen() {
    try {
      return localStorage.getItem(INTRO_KEY) === "1";
    } catch (err) {
      return false;
    }
  }
  function markIntroSeen() {
    try {
      localStorage.setItem(INTRO_KEY, "1");
    } catch (err) {}
  }
  // 調査メモの防災ページで集めたカード（Ver.6.7 のあとで。シナリオをまたいで集める）。「はじめから」で消す
  const DEX_KEY = "amePlanner.dex";
  function dexList() {
    try {
      const v = JSON.parse(localStorage.getItem(DEX_KEY) || "[]");
      return Array.isArray(v) ? v : [];
    } catch (err) {
      return [];
    }
  }
  // 新しく集めたときだけ true
  function dexAdd(id) {
    const l = dexList();
    if (l.includes(id)) return false;
    l.push(id);
    try {
      localStorage.setItem(DEX_KEY, JSON.stringify(l));
    } catch (err) {}
    return true;
  }
  // 最後まで遊んだ依頼の記録（Ver.4.5〜）。依頼一覧で、次の依頼を解放するのに使う。
  // 記録がなくても、その依頼の行動ログに最後まで遊んだものがあれば終えたことにする（前のバージョンで遊んだ人のため）。
  const CLEAR_KEY = "amePlanner.cleared";
  function clearedList() {
    try {
      const v = JSON.parse(localStorage.getItem(CLEAR_KEY) || "[]");
      return Array.isArray(v) ? v : [];
    } catch (err) {
      return [];
    }
  }
  function scenarioLogKey(id) {
    if (id === D.meta.scenarioId) return LOG_KEY;
    const d = [window.FLOOD_DATA, window.TSUNAMI_DATA].find((x) => x && x.meta && x.meta.scenarioId === id);
    return d ? d.meta.logKey : null;
  }
  function isCleared(id) {
    if (clearedList().includes(id)) return true;
    const key = scenarioLogKey(id);
    if (!key) return false;
    try {
      return (JSON.parse(localStorage.getItem(key) || "[]") || []).some((l) => l && l.finishedAt);
    } catch (err) {
      return false;
    }
  }
  // 口コミの星（Ver.6.7 のあとで）：依頼ごとに、いちばん多かった星の数を覚えて、依頼一覧のカードに出す。「はじめから」で消す
  const STARS_KEY = "amePlanner.reviewStars";
  // 始めたことのある依頼（game-b。依頼一覧の「NEW」を、一度始めたら出さないため。「はじめから」で消す）
  const PLAYED_KEY = "amePlanner.played";
  function playedList() {
    try {
      const v = JSON.parse(localStorage.getItem(PLAYED_KEY) || "[]");
      return Array.isArray(v) ? v : [];
    } catch (err) {
      return [];
    }
  }
  function markPlayed(id) {
    const v = playedList();
    if (!id || v.includes(id)) return;
    v.push(id);
    try {
      localStorage.setItem(PLAYED_KEY, JSON.stringify(v));
    } catch (err) {}
  }
  // 星の並び（game-b：半分の星も描く。n は 0.5 きざみ。左半分だけ色のついた星 .star-half）
  function starRow(n) {
    n = Math.max(0, Math.min(5, Math.round(n * 2) / 2));
    const full = Math.floor(n);
    const half = n - full ? 1 : 0;
    return `${"★".repeat(full)}${half ? `<i class="star-half">★</i>` : ""}<span>${"★".repeat(5 - full - half)}</span>`;
  }
  const clampStars = (n) => Math.max(0.5, Math.min(5, Math.round((n == null ? 5 : n) * 2) / 2));
  function starsMap() {
    try {
      const v = JSON.parse(localStorage.getItem(STARS_KEY) || "{}");
      return v && typeof v === "object" ? v : {};
    } catch (err) {
      return {};
    }
  }
  // 星がふえたら、次に依頼一覧を出したときに、きらりんの音と光る動き（Ver.6.9 のあとで。scenarios.js の starsSe）
  let starsFresh = null;
  function saveStars(id, n) {
    const m = starsMap();
    if (!id || (m[id] || 0) >= n) return;
    m[id] = n;
    starsFresh = id;
    try {
      localStorage.setItem(STARS_KEY, JSON.stringify(m));
    } catch (err) {}
  }
  function markCleared(id) {
    const list = clearedList();
    if (!id || list.includes(id)) return;
    list.push(id);
    try {
      localStorage.setItem(CLEAR_KEY, JSON.stringify(list));
    } catch (err) {}
  }
  /* ---------- BGM（Ver.5.2〜）：タイトル〜はじめの物語〜名札〜依頼一覧で流し、依頼が始まると止める ----------
   * スマホのブラウザは、タップの前には音を鳴らせないので、鳴らせなかったときは次のタップで流し始める */
  const bgm = (() => {
    let audio = null;
    let want = false;
    let fadeT = null;
    // 音を消すボタン（Ver.5.2〜）。BGM を流す場面でだけ右上に出す。消したかどうかはこのブラウザに覚えておく
    const BGM_BTN = false; // 音を消すボタンを出すか（Ver.5.8 のあとで、ユーザーの指示で全部の画面でなくした。また使うときは true）
    const MUTE_KEY = "amePlanner.bgmMuted";
    let muted = false;
    try {
      // Ver.5.8 のあとで、音を消すボタンはなくした（BGM_BTN）。ボタンがないあいだは、前に消していても流す
      // Ver.6.0 のあとで、右上のメニューでミュートできるようにしたので、消したかどうかをまた覚えておく
      muted = localStorage.getItem(MUTE_KEY) === "1";
    } catch (err) {}
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "bgm-btn";
    btn.hidden = true;
    const paint = () => {
      // アイコン（Ver.5.3〜。ユーザーが用意した絵。assets/ui/bgm-on.svg・bgm-off.svg）
      btn.innerHTML = `<img src="assets/ui/${muted ? "bgm-off" : "bgm-on"}.svg" alt="">`;
      btn.setAttribute("aria-pressed", String(!muted));
      btn.setAttribute("aria-label", muted ? "BGMを流す" : "BGMを消す");
      btn.classList.toggle("off", muted);
    };
    paint();
    // ミュートを切り替える（BGM のボタンと右上のメニューから。Ver.6.0 のあとでメニューからも）。曲も効果音も止める
    function setMuted(v) {
      muted = !!v;
      try {
        localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
      } catch (err) {}
      paint();
      if (muted) {
        if (audio) audio.pause();
        stopLoop();
        if (musicA) musicA.pause();
      } else {
        tryPlay();
        if (musicA) musicA.play().catch(() => {});
      }
    }
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      setMuted(!muted);
    });
    // ボタンは、タイトルからの曲か場面の曲（回想・調査中など）を流しているあいだだけ出す
    const syncBtn = () => (btn.hidden = !BGM_BTN || !(want || musicA));
    app.appendChild(btn);
    const conf = () => (window.INN_GAME && window.INN_GAME.bgm) || {};
    const vol = () => (typeof conf().volume === "number" ? conf().volume : 0.5);
    const retry = () => {
      if (want) tryPlay();
    };
    function tryPlay() {
      if (!audio || !want || muted || document.hidden) return;
      const p = audio.play();
      if (p && p.catch)
        p.catch(() => {
          document.addEventListener("pointerdown", retry, { once: true, capture: true });
          document.addEventListener("keydown", retry, { once: true, capture: true });
        });
    }
    // delay：何ミリ秒たってから音を出すか（Ver.6.9 のあとで。津波編の「後日」のあと、口コミの画面が出てから流すときに。鳴らし始めはタップのうちにする）
    function on(delay) {
      const src = conf().peaceful;
      if (!src) return;
      if (!audio) {
        audio = new Audio(src);
        audio.loop = true;
        audio.preload = "auto";
      }
      clearInterval(fadeT);
      bgmFadeEnd = 0;
      audio.volume = vol();
      if (want && !audio.paused) return syncBtn();
      want = true;
      syncBtn();
      // 場面の曲が小さくなって止まりきるまで待ってから流す（曲が重ならないように。Ver.5.5〜）
      const wait = Math.max(musicFadeEnd, Date.now() + (delay || 0)) - Date.now();
      if (wait > 0 && !muted && !document.hidden) playLater(audio, wait, () => want && !muted && !document.hidden, retryLater);
      else tryPlay();
    }
    function retryLater() {
      document.addEventListener("pointerdown", retry, { once: true, capture: true });
      document.addEventListener("keydown", retry, { once: true, capture: true });
    }
    // 曲が小さくなって止まりきる時刻（Ver.5.5〜）。次の曲は、前の曲が止まりきってから流す
    const FADE_MS = 850;
    let bgmFadeEnd = 0;
    let musicFadeEnd = 0;
    // 少し待ってから鳴らす（Ver.5.5〜 スマホ対応）。
    // スマホ（特に iPhone）は、タップから時間がたってからの再生を止めてしまうので、タップのうちに音を消した状態で鳴らし始め、
    // 前の曲が止まりきったら、鳴らし始めた位置に戻して音を出す。ok() が false なら鳴らさない
    function playLater(a, wait, ok, onFail) {
      if (wait <= 0) {
        const p = a.play();
        if (p && p.catch) p.catch(() => onFail && onFail());
        return;
      }
      const pos = a.currentTime || 0;
      a.muted = true;
      const p = a.play();
      if (p && p.catch) p.catch(() => {});
      setTimeout(() => {
        if (!ok()) {
          a.pause();
          a.muted = false;
          return;
        }
        try {
          a.currentTime = pos;
        } catch (err) {}
        a.muted = false;
        if (a.paused) {
          const q = a.play();
          if (q && q.catch) q.catch(() => onFail && onFail());
        }
      }, wait);
    }
    // 少しずつ音を小さくして止める（約0.8秒）。iPhone は音量を変えられないので、時間がたったら必ず止める（Ver.5.5〜）
    function fadeOut(a, from, done) {
      let k = 0;
      const t = setInterval(() => {
        k++;
        if (k >= 10 || (done && done.cancel)) {
          clearInterval(t);
          if (!(done && done.cancel)) {
            a.pause();
            a.volume = from;
          }
          if (done && done.end) done.end();
        } else a.volume = Math.max(0, from * (1 - k / 10));
      }, 80);
      return t;
    }
    // 少しずつ音を小さくして止める（約0.8秒）
    function off() {
      want = false;
      syncBtn();
      if (!audio || audio.paused) return;
      clearInterval(fadeT);
      bgmFadeEnd = Date.now() + FADE_MS;
      fadeT = fadeOut(audio, vol(), { end: () => (bgmFadeEnd = 0) });
    }
    // ほかのアプリやタブに切り替えたら止め、戻ったら続きから
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        if (audio) audio.pause();
        if (musicA) musicA.pause();
      } else {
        if (want) tryPlay();
        if (musicA && !muted) musicA.play().catch(() => {});
      }
    });
    // 効果音（Ver.5.2〜）。BGM をオフにしているときは鳴らさない
    // delay：何ミリ秒たってから鳴らすか（Ver.6.9 のあとで。画面に物が出てくるのに合わせるときに。鳴らし始めはタップのうちにする：playLater）
    function se(src, volume, delay) {
      if (!src || muted) return;
      try {
        const a = new Audio(src);
        a.volume = typeof volume === "number" ? volume : 0.8;
        if (delay > 0) {
          playLater(a, delay, () => !muted && !document.hidden);
          return a;
        }
        const p = a.play();
        if (p && p.catch) p.catch(() => {});
        return a; // 途中で止めるとき用（津波編の足音など。Ver.6.3 のあとで）
      } catch (err) {}
    }
    // 場面の曲を一時的に小さくする（level：0〜1。1 で元に戻す。津波編の足音のあいだなど。Ver.6.3 のあとで）。
    // スマホ（iPhone）は音量を変えられないので、そのときは小さくならない
    let duckBase = null;
    function duck(level) {
      const a = musicA;
      if (!a) return (duckBase = null);
      if (level >= 1) {
        if (duckBase !== null) a.volume = duckBase;
        duckBase = null;
        return;
      }
      if (duckBase === null) duckBase = a.volume;
      a.volume = duckBase * level;
    }
    // くり返し鳴らす効果音（着信中のバイブの音など。Ver.5.2〜）。stopLoop で止める
    let loopA = null;
    function loop(src, volume) {
      stopLoop();
      if (!src || muted) return;
      try {
        loopA = new Audio(src);
        loopA.loop = true;
        loopA.volume = typeof volume === "number" ? volume : 0.8;
        const p = loopA.play();
        if (p && p.catch) p.catch(() => {});
      } catch (err) {}
    }
    function stopLoop() {
      if (!loopA) return;
      loopA.pause();
      loopA = null;
    }
    // 場面の曲（回想の途中など。Ver.5.2〜）。会話の行の3つ目に { music: "曲のファイル" } で流し始め、musicOff で少しずつ止める
    let musicA = null;
    const fading = new Set(); // 小さくしている途中の場面の曲
    // delay：押してから何ミリ秒たってから音を出すか（Ver.6.6 のあとで。画面が切り替わりきってから流すときに。鳴らし始めはタップのうちにする）
    function music(src, volume, delay) {
      // 流している場面の曲はすぐ止める（小さくしている途中の曲は、そのまま止まりきるのを待つ）
      if (musicA) musicA.pause();
      musicA = null;
      duckBase = null;
      if (!src) return syncBtn();
      const a = new Audio(src);
      musicA = a;
      a.loop = true;
      a.volume = typeof volume === "number" ? volume : vol();
      syncBtn();
      // 前の曲（タイトルからの曲・場面の曲）が止まりきってから流す（曲が重ならないように。Ver.5.5〜）
      if (muted || document.hidden) return;
      const wait = Math.max(bgmFadeEnd, musicFadeEnd, Date.now() + (delay || 0)) - Date.now();
      // 鳴らせなかったとき（スマホでタップの前など）は、次のタップで流し始める
      const fail = () => {
        const go = () => {
          if (musicA === a && !muted && !document.hidden) a.play().catch(() => {});
        };
        document.addEventListener("pointerdown", go, { once: true, capture: true });
      };
      playLater(a, wait, () => musicA === a && !muted && !document.hidden, fail);
    }
    function musicOff(now) {
      const a = musicA;
      musicA = null;
      syncBtn();
      if (now) {
        // すぐ止める（小さくしている途中の曲も）
        fading.forEach((f) => f.pause());
        fading.clear();
        musicFadeEnd = 0;
        if (a) a.pause();
        return;
      }
      if (!a) return;
      if (a.paused) return a.pause();
      fading.add(a);
      musicFadeEnd = Date.now() + FADE_MS;
      fadeOut(a, a.volume, { end: () => fading.delete(a) });
    }
    return { on, off, se, loop, stopLoop, music, musicOff, duck, setMuted, isMuted: () => muted };
  })();

  function resetTop() {
    bgm.stopLoop();
    bgm.musicOff(true);
    gameState = null;
    ext = null;
    CHARS = D.characters;
    closeViewer();
  }
  function title() {
    resetTop();
    bgm.on();
    const G = window.INN_GAME;
    render({
      noTop: true,
      bg: "title",
      cls: "start-screen",
      body: `
        <div class="title-wrap start-wrap">
          ${
            // タイトルロゴ（Ver.5.4〜。scenarios.js の logo）。ないときは今までの文字の題
            G.logo
              ? `<h1 class="title-logo"><img src="${esc(G.logo)}" alt="${esc(G.title)}"></h1>${G.subtitle ? `<p class="subtitle">${esc(G.subtitle)}</p>` : ""}`
              : `<div class="title-plate">
            <h1>${esc(G.title)}</h1>
            ${G.subtitle ? `<p class="subtitle">${esc(G.subtitle)}</p>` : ""}
          </div>`
          }
          ${
            introSeen()
              ? `<div class="start-btns">
            <button class="btn primary big start-btn" data-act="continue" data-autofocus>${esc(G.continueBtn)}</button>
            <button class="btn big start-btn sub" data-act="restart">${esc(G.restartBtn)}</button>
          </div>`
              : `<button class="btn primary big start-btn" data-act="start" data-autofocus>${esc(G.startBtn)}</button>`
          }
        </div>`,
      // 架空の情報であることは、画面の下に小さく出す（Ver.4.9〜）
      footer: `<p class="disclaimer">${esc(G.disclaimer)}</p><p class="ver">ver ${esc(D.meta.version)}</p>`,
    });
    actions.start = () => (introSeen() ? scenarioMenu() : beginFirstPlay());
    actions.continue = scenarioMenu;
    // はじめから（Ver.4.1〜）：警告のあと、このブラウザの記録をすべて消して、はじめの物語から始める
    actions.restart = () =>
      confirmModal({
        title: G.restartTitle,
        body: `<p class="modal-center">${esc(G.restartBody)}</p>`,
        center: true, // 題と文をまん中ぞろえ（game-b で）
        yes: G.restartYes,
        no: G.restartNo,
        yesClass: "danger",
        onYes: () => {
          resetAllRecords();
          beginFirstPlay();
        },
      });
  }
  // 名前・一人称・はじめの物語を見た記録・終えた依頼の記録・3シナリオの行動ログを消す
  function resetAllRecords() {
    const keys = [NAME_KEY, FP_KEY, INTRO_KEY, CLEAR_KEY, LOG_KEY, DEX_KEY, STARS_KEY, PLAYED_KEY];
    [window.FLOOD_DATA, window.TSUNAMI_DATA].forEach((d) => d && d.meta && d.meta.logKey && keys.push(d.meta.logKey));
    keys.forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch (err) {}
    });
    playerName = "";
  }
  // はじめて遊ぶとき：最初の依頼を、はじめの物語つきで始める
  function beginFirstPlay() {
    // はじめの物語 → 名前の入力 → お母さんのひとことは、最初の依頼がどれでも同じ。そのあと firstScenario を始める（Ver.5.0〜）
    startGame({ intro: true });
  }

  // 依頼一覧（シナリオを選ぶ）
  // 依頼の解放（Ver.4.5〜）：after の依頼を終えるまで遊べない。?dev=1 のときは全部遊べる。
  // その依頼自体をもう終えている（前のバージョンで遊んだ）ときも遊べる
  function locked(c) {
    return !!(c.after && !DEV && !isCleared(c.after) && !isCleared(c.id));
  }
  // 依頼一覧の、依頼者の顔（立ち絵の顔のまわりを丸く切り抜く。Ver.4.9〜）
  function caseFaces(faces) {
    // 丸の地の色（game-b）：その人の吹き出しの色（characters.○○.color。土砂災害編は data.js、津波編は data-tsunami.js）
    const colorOf = (f) => {
      const c = (f.who && (D.characters[f.who] || ((window.TSUNAMI_DATA || {}).characters || {})[f.who])) || null;
      return c && c.color ? c.color : "";
    };
    const one = (f) => {
      const k = f.k || 3.0; // 顔の幅が丸の大きさに合うくらいの拡大（game-b：顔ごとに k で変えられる。大きいほど顔が大きく写る）
      const h = (k * 2000) / 1200; // 立ち絵は 1200×2000
      const fc = colorOf(f);
      return `<span class="case-face"${fc ? ` style="--fc:${esc(fc)}"` : ""}><img src="${esc(f.src)}" alt="" style="width:calc(var(--s) * ${k});left:calc(var(--s) * ${(0.5 - (f.x / 100) * k).toFixed(3)});top:calc(var(--s) * ${(0.5 - (f.y / 100) * h).toFixed(3)})"></span>`;
    };
    const fc2 = faces[1] ? colorOf(faces[1]) : ""; // 2人分のときの右の丸の地は、うしろの丸で描くため（style.css の .case-faces.n2）
    return `<span class="case-faces n${faces.length}"${fc2 ? ` style="--fc2:${esc(fc2)}"` : ""} aria-hidden="true">${faces.map(one).join("")}</span>`;
  }
  function scenarioMenu() {
    resetTop();
    bgm.on();
    const G = window.INN_GAME;
    // 「‹ もどる」の段の右に、ほかの画面と同じ位置でメニュー（☰）。「名前を書き換える」はメニューの中（Ver.6.2 のあとで。それまでは依頼一覧のいちばん上のカード）
    render({
      bg: "title",
      cls: "menu-screen",
      topLeft: `<button class="menu-back" data-act="back">${esc(G.menuBack)}</button>`,
      menu: G.renameBtn ? [{ label: G.renameBtn, act: "rename" }] : [],
      body: `
        <div class="title-wrap">
          <div class="case-list">
            ${G.scenarios
              .map((c, i) => {
                const soon = !!c.soon; // 準備中（Ver.4.6〜）
                const lock = soon || locked(c);
                const prev = lock && !soon ? G.scenarios.find((x) => x.id === c.after) : null;
                // 災害の種類（津波・土砂災害など）は、その依頼を終えるまで出さない（Ver.4.9〜）
                // game-b：最後（口コミの星）まで進んだときだけ出す。それまでは「NEW」
                const dis = ""; // game-b：災害の種類（「津波」など）は出さない（ユーザーの指示。scenarios.js の disaster は残す）
                const head = dis || c.tag ? `<span class="case-dis">${esc(dis)}${c.tag ? `<span class="case-tag">${esc(c.tag)}</span>` : ""}</span>` : "";
                return `<button class="case-card${lock ? " locked" : ""}" ${lock ? "disabled" : `data-act="pick" data-arg="${esc(c.id)}"`} ${i === 0 ? "data-autofocus" : ""}>
                  ${lock || !(c.faces && c.faces.length) ? `<span class="case-no">${lock ? "🔒" : esc(c.no)}</span>` : caseFaces(c.faces)}
                  <span class="case-body">${head}
                  <b class="case-title">${esc(c.title)}</b>${
                    !lock && starsMap()[c.id] ? `<span class="case-stars${starsFresh === c.id ? " fresh" : ""}" role="img" aria-label="${esc((G.starsLabel || "").replace("{n}", starsMap()[c.id]))}">${starRow(starsMap()[c.id])}</span>` : ""
                  }${
                    // まだ一度も始めていない依頼は、星のところに「NEW」（game-b。始めたけれど最後まで進んでいないときは、NEW も星も出さない）
                    !lock && G.newLabel && !starsMap()[c.id] && !playedList().includes(c.id) && !isCleared(c.id) ? `<span class="case-new">${esc(G.newLabel)}</span>` : ""
                  }${
                    lock && !soon ? `<span class="case-lock">${esc(G.lockedNote.replace("{title}", prev ? prev.title : ""))}</span>` : ""
                  }</span>
                </button>`;
              })
              .join("")}
          </div>
        </div>`,
      // 架空の情報であることは、画面の下に小さく出す（Ver.4.9〜）
      footer: `<p class="disclaimer">${esc(G.disclaimer)}</p><p class="ver">ver ${esc(D.meta.version)}</p>`,
    });
    actions.pick = (id) => {
      markPlayed(id);
      if (id === D.meta.scenarioId) return startGame();
      const sc = (window.InnScenarios || {})[id];
      if (sc) sc.start();
    };
    actions.back = title;
    actions.replay = beginFirstPlay;
    actions.rename = () => nameScreen({ rename: true });
    // 口コミの星がふえたとき：星が光る動きに合わせて、きらりんの音（Ver.6.9 のあとで。scenarios.js の starsSe・starsSeDelay）
    if (starsFresh && document.querySelector("#screen .case-stars.fresh")) bgm.se(G.starsSe, 0.8, G.starsSeDelay || 0);
    starsFresh = null;
  }

  let withIntro = false; // 名前の入力の前に、はじめの物語を流すか
  function startGame(opts) {
    withIntro = !!(opts && opts.intro);
    gameState = newGameState();
    ui = newUi();
    ext = null;
    CHARS = D.characters;
    setLobbyHotspots(D.lobby.hotspots);
    closeViewer();
    trapHistory();
    updateHotspots();
    if (withIntro) gameIntro();
    // 続きから（Ver.5.5〜）：名前がもう決まっていれば名札の画面は出さない（書き換えは依頼一覧から）
    else if (playerName) scene1();
    else nameScreen();
  }

  // はじめの物語（ゲーム全体のイントロ。Ver.3.9〜）→ 名前の入力（Ver.5.0〜）
  function gameIntro() {
    logScene("prologue");
    bgm.on();
    const G = window.INN_GAME;
    dialogueSegments(G.intro, nameScreen, { scene: G.introScene, bg: "lobby", skip: nameScreen });
  }
  // 名札をつけた直後のお母さんのひとこと → 最初の依頼（firstScenario）へ（Ver.5.0〜）
  function afterNameTalk() {
    inLandslide = false;
    const G = window.INN_GAME;
    const fin = () => {
      markIntroSeen();
      // 最初の依頼（scenarios.js の firstScenario。Ver.4.5〜は津波編）へ
      const first = G.firstScenario;
      markPlayed(first);
      if (first === D.meta.scenarioId) return scene1();
      const sc = (window.InnScenarios || {})[first];
      if (sc) sc.start();
      else scene1();
    };
    if (!G.afterName) return fin();
    dialogueSegments([G.afterName], fin, { scene: G.introScene, bg: "lobby" });
  }

  // 名前の入力（最初の会話の前）。Ver.4.3 から、お手伝い用の名札に名前を書く形
  // opts.rename：依頼一覧の「名前を書き換える」から（Ver.5.5〜）。つけたら依頼一覧へ戻る
  function nameScreen(opts) {
    const rename = !!(opts && opts.rename);
    const P = D.player;
    render({
      noTop: rename,
      scene: D.scenes.s1,
      bg: "lobby-dim",
      cls: "name-screen",
      body: `
        <form class="name-tag-wrap" data-name-form>
          <p class="name-lead">${esc(P.lead)}</p>
          <div class="name-tag">
            <span class="name-tag-clip" aria-hidden="true"></span>
            <label class="sr-only" for="playerName">${esc(P.title)}</label>
            <input id="playerName" class="name-tag-input" type="text" maxlength="${P.maxLength}" placeholder="${esc(P.placeholder)}" value="${esc(playerName)}" autocomplete="off" data-autofocus>
          </div>
          ${P.note ? `<p class="name-note">${esc(P.note)}</p>` : ""}
        </form>`,
      footer: `<button class="btn primary" data-act="go">${esc(P.button)}</button>${
        rename ? `<button class="btn" data-act="cancel">${esc(P.cancel || "もどる")}</button>` : ""
      }`,
    });
    if (rename) actions.cancel = scenarioMenu;
    const input = screenEl.querySelector("#playerName");
    const btn = screenEl.querySelector('[data-act="go"]');
    const tag = screenEl.querySelector(".name-tag");
    const sync = () => {
      btn.disabled = !input.value.trim();
      tag.classList.toggle("filled", !!input.value.trim());
    };
    input.addEventListener("input", sync);
    sync();
    let done = false;
    const go = () => {
      const v = input.value.trim().slice(0, P.maxLength);
      if (!v || done) return;
      done = true;
      playerName = v;
      if (gameState) gameState.playerName = v;
      try {
        localStorage.setItem(NAME_KEY, v);
      } catch (err) {}
      // 名札を胸につけるように、少し縮めて光らせる（約0.7秒）。そのあと次へ
      input.blur();
      input.readOnly = true;
      btn.disabled = true;
      tag.classList.add("pinned");
      if (P.sound) bgm.se(P.sound); // 名札をつけた音（Ver.5.4〜。data.js の player.sound）
      const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
      setTimeout(() => (rename ? scenarioMenu() : withIntro ? afterNameTalk() : scene1()), reduce ? 0 : 750);
    };
    screenEl.querySelector("[data-name-form]").addEventListener("submit", (e) => {
      e.preventDefault();
      go();
    });
    actions.go = go;
  }

  // 右上のメニュー（Ver.6.0 のあとで）：さいしょから（タイトルに戻る）・ミュート・DEV モード（?dev=1 のときだけ）
  function closeMenu() {
    const m = screenEl.querySelector(".top-menu");
    if (m) m.remove();
    const b = screenEl.querySelector(".menu-btn");
    if (b) b.setAttribute("aria-expanded", "false");
  }
  function toggleMenu() {
    if (screenEl.querySelector(".top-menu")) return closeMenu();
    const btn = screenEl.querySelector(".menu-btn");
    if (!btn) return;
    const M = D.ui.menu;
    btn.setAttribute("aria-expanded", "true");
    btn.insertAdjacentHTML(
      "afterend",
      `<div class="top-menu">
        <button class="top-menu-shade" data-act="menuClose" aria-label="${esc(M.close)}"></button>
        <div class="top-menu-list" role="menu">
          ${menuExtra.map((m) => `<button role="menuitem" data-act="menuExtra" data-arg="${esc(m.act)}">${esc(m.label)}</button>`).join("")}
          <button role="menuitem" data-act="menuTitle">${esc(M.restart)}</button>
          <button role="menuitem" data-act="menuMute">${esc(bgm.isMuted() ? M.unmute : M.mute)}</button>
          ${DEV ? `<button role="menuitem" data-act="menuDev">${esc(M.dev)}</button>` : ""}
        </div>
      </div>`
    );
    const dev = actions.dev;
    actions.menuClose = closeMenu;
    actions.menuExtra = (act) => {
      closeMenu();
      if (actions[act]) actions[act]();
    };
    actions.menuTitle = () => {
      closeMenu();
      askTitle();
    };
    actions.menuMute = () => {
      bgm.setMuted(!bgm.isMuted());
      closeMenu();
    };
    actions.menuDev = () => {
      closeMenu();
      dev();
    };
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
    inLandslide = true;
    bgm.on(); // game-b で：土砂災害編は一旦、全編ロビーの曲（タイトルからの曲）を流し続ける（それまでは bgm.off() で止めていた）
    dialogueSegments(D.intro, missionScreen, { scene: D.scenes.s1, bg: "lobby", skip: missionScreen });
  }

  // ミッションと遊び方を1つの枠にまとめた画面（Ver.3.6〜）。
  // 上にミッションの見出し、その下に遊び方を数ページ。ミッションの希望の一覧（D.mission.items）は表示しない。
  function missionScreen() {
    ui.howSeen = false; // 遊び方を最後のページまで見たか（Ver.5.5〜）
    if (D.howto.off || !D.howto.steps.length) missionCard();
    else howtoScreen(0);
    bgm.se((window.INN_GAME || {}).missionSe); // 依頼開始のカードが出たときの音（Ver.5.5〜。scenarios.js の missionSe）
  }

  // 本日のおしごとのカード（game-b）：津波編と同じ形。見出し（依頼の題）とあらすじだけのカードと、そのすぐ下の「調査をはじめる」。
  // 押すとオレンジの塗りに変わり、0.5秒見せてから画面全体を1秒かけて白くし、白いあいだにロビーを描いて0.5秒で晴らす（津波編の whiteOut と同じ）
  function missionCard() {
    const M = D.mission;
    render({
      scene: D.scenes.s1,
      bg: "lobby-dim",
      cls: "howto-screen",
      body: `<div class="ts-mission-wrap"><div class="mission big ts-mission">
          <span class="mission-tag">${esc(M.tag)}</span>
          <p class="mission-title">${esc(M.title)}</p>
          ${M.lead ? `<p class="mission-lead">${esc(M.lead)}</p>` : ""}
        </div>
        <button class="btn primary ts-mission-go" data-act="howStart" data-autofocus>${esc(D.howto.start)}</button></div>`,
    });
    actions.howStart = () => {
      const btn = document.querySelector("#screen .ts-mission-go");
      if (!btn || btn.classList.contains("pressed")) return;
      btn.classList.add("pressed");
      setTimeout(() => {
        const app = document.getElementById("app");
        const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (!app || reduce) return lobby();
        const f = document.createElement("div");
        f.className = "ts-fade ts-white";
        f.setAttribute("aria-hidden", "true");
        app.appendChild(f);
        void f.offsetWidth;
        f.classList.add("in");
        setTimeout(() => {
          lobby();
          f.classList.add("out");
          setTimeout(() => f.remove(), 600);
        }, 1000);
      }, 500);
    };
  }

  function howtoScreen(i) {
    const M = D.mission;
    const H = D.howto;
    const st = H.steps[i];
    const last = i === H.steps.length - 1;
    if (last) ui.howSeen = true;
    render({
      scene: D.scenes.s1,
      bg: "lobby-dim",
      cls: "howto-screen",
      body: `
        <div class="mission big howto">
          <div class="howto-mission">
            <span class="mission-tag">${esc(M.tag)}</span>
            <p class="mission-title">${esc(M.title)}</p>
          </div>
          <span class="mission-tag">${esc(H.tag)} ${i + 1} / ${H.steps.length}</span>
          <div class="howto-icon" aria-hidden="true">${esc(st.icon)}</div>
          <p class="mission-title">${esc(st.title)}</p>
          <p class="howto-text">${esc(st.text)}</p>
          <div class="howto-dots" aria-hidden="true">${H.steps.map((_, k) => `<span class="${k === i ? "on" : ""}"></span>`).join("")}</div>
        </div>`,
      // 下のボタン（Ver.5.5〜 津波編とそろえた）：いちばん下に「調査をはじめる」、その上にページの「次へ」（最後のページでは「もどる」）。
      // 「調査をはじめる」は、遊び方を最後のページまで見るまで押せない
      footer: `${H.steps.length > 1 ? (last ? `<button class="btn how-page" data-act="howBack">${esc(H.back)}</button>` : `<button class="btn how-page" data-act="howNext" data-autofocus>${esc(H.next)}</button>`) : ""}
        <button class="btn primary" data-act="howStart"${ui.howSeen ? " data-autofocus" : " disabled"}>${esc(H.start)}</button>`,
    });
    actions.howBack = () => howtoScreen(Math.max(0, i - 1));
    actions.howNext = () => howtoScreen(i + 1);
    actions.howStart = () => lobby();
  }

  /* ---------------- ② 資料調査（ロビー探索） ---------------- */
  function sceneName() {
    return gameState.round === 1 ? D.scenes.s2 : D.scenes.s5;
  }

  function materialName(key) {
    if (D.materials[key]) return D.materials[key].name;
    if (key === "article") return D.article.title;
    if (key === "site") return D.site.title;
    if (key.startsWith("spot:")) return SPOTS[key.slice(5)].name;
    if (key.startsWith("reviews:")) return "ここれぽ：" + SPOTS[key.slice(8)].name;
    return key;
  }

  function recordOpen(key) {
    const rec = { key, name: materialName(key), order: gameState.openedMaterials.length + 1, round: gameState.round, at: now() };
    gameState.openedMaterials.push(rec);
    if (gameState.round === 2) gameState.openedAfterFail.push(rec.key);
    updateHotspots();
  }

  // 下部の共通ボタン（マップ・調査メモ・プラン作成へ）
  function navFooter(active) {
    const N = D.explore.nav;
    return `<div class="nav-row">
        <button class="pill map-note ${active === "map" ? "on" : ""}" data-act="navMap" aria-pressed="${active === "map"}">${esc(N.map)}</button>
        <button class="pill memo-note ${active === "memo" ? "on" : ""}" data-act="navMemo" aria-pressed="${active === "memo"}">${esc(N.memo)}</button>
      </div>
      <button class="pill orange" data-act="navPlan">${esc(N.plan)}</button>`;
  }
  function bindNav() {
    actions.navMap = () => (ui.viewKey === "map" ? ui.current() : openMap());
    actions.navMemo = () => (ui.viewKey === "memo" ? ui.current() : openMemo());
    actions.navPlan = board;
  }

  // 探索中の画面を描く（key：同じ画面の中の操作ならスクロール位置を保つ）
  function exploreRender(key, body, opts) {
    opts = opts || {};
    // 前の画面で待っていた心の声は出さない。強調の状態も画面ごとに決め直す（Ver.3.7〜）
    clearTimeout(ui.voiceTimer);
    clearTimeout(ui.autoTimer);
    document.body.classList.remove("voice-wait", "tut-blink");
    const same = ui.viewKey === key;
    // 同じ画面の中で描き直すとき（スマホのページの切りかえ・選択など）は、出てくる動きをつけない（game-b で。押すたびにチカチカして見えたため）
    const family = (k) => String(k || "").split(/[-:]/)[0];
    const again = !!ui.lastKey && family(ui.lastKey) === family(key); // ui.viewKey はページを替える前に空にすることがあるので、別に覚える
    ui.lastKey = key;
    ui.viewKey = key;
    if (!opts.overlay) ui.current = opts.self;
    render({
      // 上の「やること」の帯は出さない（Ver.3.1〜。DEV・タイトルへ戻るボタンだけの帯にする）
      bg: opts.bg || "lobby-dim",
      cls: "explore " + (opts.cls || "") + (again ? " re-render" : ""),
      body: opts.raw ? body : `<div class="ex-scroll" data-scroll="ex">${body}</div>${opts.bubble || ""}`,
      footer: navFooter(opts.active),
      keepScroll: same,
    });
    bindNav();
    tutNav();
    // チュートリアル中は、上の帯に「チュートリアルをスキップ」を出す（会話のスキップとは別。Ver.3.7〜）
    if (tutStep() !== "done") {
      addTopButton(`<button class="icon-btn skip-btn" data-act="skipTutorial">${esc(D.ui.skipTutorial)}</button>`);
      actions.skipTutorial = () =>
        confirmModal({
          title: D.ui.skipTutorialTitle,
          body: `<p>${esc(D.ui.skipTutorialBody)}</p>`,
          yes: D.ui.skipYes,
          no: D.ui.skipNo,
          onYes: skipTutorial,
        });
    }
    centerPamphlet();
  }

  // パンフレット（表紙・一覧・詳細）は、開く前も後も画面全体のまん中に置く（Ver.3.6〜）。
  // 中身の欄は上の帯と下のボタンの分だけずれているので、そのずれを測って戻す
  function centerPamphlet() {
    const st = screenEl.querySelector(".pam-stage");
    if (!st) return;
    const sr = screenEl.querySelector(".screen").getBoundingClientRect();
    const cr = st.closest(".content").getBoundingClientRect(); // 表示のときに動く .ex-scroll ではなく、動かない外側で測る
    const center = sr.top + sr.height / 2;
    // 見開きの下に「一覧に戻る」（詳細ページ）の分を空け、さらにその下に会話の枠（心の声）の分を空ける。
    // 入りきらないときは上にずらす（Ver.3.7〜。会話の枠に極力かからないように）。
    // 表紙・一覧・詳細は同じ計算なので、開く前と後で位置は変わらない
    const bh = st.querySelector(".pam-center").offsetHeight;
    const below = 62; // 「一覧に戻る」ボタン（高さ約40px）＋すき間
    const voice = 144; // 会話の枠（高さ120〜126px）＋下の余白10px＋すき間
    const topLimit = cr.top + 114; // 上の「× 閉じる」と一覧の案内の文（高さ約110px）にかからない
    const bottomLimit = cr.bottom - voice;
    let top = center - bh / 2; // 画面全体のまん中
    let actionsTop = false;
    if (top + bh + below > bottomLimit) top = bottomLimit - below - bh;
    if (top < topLimit) {
      // それでも入らない小さい画面では、ボタンを見開きの上に出し、見開きはできるだけ上に置く（会話の枠に少しかかる）
      actionsTop = true;
      top = Math.max(topLimit, Math.min(center - bh / 2, bottomLimit - bh));
    }
    const shift = top - (cr.top + cr.height / 2 - bh / 2);
    st.style.setProperty("--pam-shift", `${shift}px`);
    st.classList.toggle("actions-top", actionsTop);
  }
  window.addEventListener("resize", centerPamphlet);

  // ロビーの上の文章は1行で出す。入りきらないときは文字を小さくする（Ver.3.7〜）
  function fitLeadLine() {
    const el = screenEl.querySelector(".lead-line");
    if (!el) return;
    let fs = 15;
    el.style.fontSize = fs + "px";
    while (el.scrollWidth > el.clientWidth && fs > 9) {
      fs -= 0.5;
      el.style.fontSize = fs + "px";
    }
  }
  window.addEventListener("resize", fitLeadLine);

  /* --- 最初の調査のチュートリアル（土砂災害編の1回目の調査だけ） --- */
  function tutStep() {
    return gameState && gameState.round === 1 ? gameState.tutorial || "done" : "done";
  }
  // 心の声を、会話と同じ形の枠で画面の下に出す（後ろは薄い影。枠の外のタップは下の画面に通す）。土砂災害編の調べる画面用（Ver.3.7〜）
  // 文字は会話と同じく1文字ずつ出し、出切ったら「▼」を出す。枠をタッチすると actions.voiceNext（Ver.3.7〜）
  function voiceBox(text) {
    // 心の声は名前（わたし（心の声））を出さない（Ver.4.0〜）。読み上げ用に aria-label で名前を付ける
    const ch = CHARS.think;
    return `<div class="tut-bubble voice-wrap"><button class="textbox think voice-box voice-tap typing" data-act="voiceNext" aria-label="${esc(ch.name)}：${esc(text)}">
        <span class="line" aria-label="${esc(text)}"><span class="typed"></span><span class="untyped" aria-hidden="true">${esc(text)}</span></span>
        <span class="tap" aria-hidden="true">▼</span></button></div>`;
  }
  // 枠の文字を1文字ずつ出す（会話の dialogue と同じ速さ。動きを減らす設定の端末では最初から全文）
  function typeVoice(box, text) {
    const typedEl = box.querySelector(".typed");
    const untypedEl = box.querySelector(".untyped");
    const chars = Array.from(String(text));
    let n = 0;
    let timer = null;
    const finish = () => {
      clearInterval(timer);
      timer = null;
      typedEl.textContent = text;
      untypedEl.textContent = "";
      box.classList.remove("typing");
    };
    if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) finish();
    else
      timer = setInterval(() => {
        if (!typedEl.isConnected) return clearInterval(timer);
        n++;
        if (n >= chars.length) return finish();
        typedEl.textContent = chars.slice(0, n).join("");
        untypedEl.textContent = chars.slice(n).join("");
      }, 45);
    return { running: () => !!timer, finish };
  }
  // チュートリアルで心の声を消したあと、自動でロビーに戻るときの時間（ミリ秒。Ver.3.7〜）
  // 心の声を消してから wait だけそのまま見せ、そのあと TUT_FADE_OUT かけてふんわり消して（フェードアウト）ロビーに戻る
  const TUT_AUTO_BACK = 800; // マップ・パンフレット
  const TUT_AUTO_BACK_MEMO = 1500; // 調査メモは少しゆっくり（メモの中身を見られるように）
  const TUT_FADE_OUT = 400; // 消えるのにかける時間
  function tutAutoBack(viewKey, wait, go) {
    ui.autoTimer = setTimeout(() => {
      if (ui.viewKey !== viewKey) return;
      const content = screenEl.querySelector(".content");
      if (content) {
        content.style.transition = `opacity ${TUT_FADE_OUT}ms ease`;
        content.style.opacity = "0";
      }
      ui.autoTimer = setTimeout(() => {
        if (ui.viewKey === viewKey) go();
      }, TUT_FADE_OUT);
    }, wait);
  }
  // チュートリアルなどの心の声（Ver.3.7〜）：
  // 画面を描いてから約1秒、全体が見える時間をおいて枠を出す → 1文字ずつ表示 → タッチで枠を消す。
  // 枠が出ている間は、次に押す場所の強調（tut-focus）を止め、枠を消したあとに点滅させる。
  // 一度消した心の声（key）は、同じ画面を描き直しても出さない。onDismiss があれば、点滅の代わりにそれを呼ぶ
  // text に配列を渡すと、同じ枠のまま続けて読む（タッチで次の文へ。最後の文のあとで枠を消す）
  function tutVoice(key, text, onDismiss) {
    const lines = Array.isArray(text) ? text : [text];
    const body = document.body;
    if (ui.voiceDone[key]) {
      if (!onDismiss) body.classList.add("tut-blink");
      return;
    }
    body.classList.add("voice-wait");
    const viewKey = ui.viewKey;
    ui.voiceTimer = setTimeout(() => {
      const content = screenEl.querySelector(".content");
      if (ui.viewKey !== viewKey || !content) return;
      content.insertAdjacentHTML("beforeend", voiceBox(lines[0]));
      const box = content.querySelector(".voice-box");
      placeToast();
      let li = 0;
      let typing = typeVoice(box, lines[0]);
      actions.voiceNext = () => {
        if (typing.running()) return typing.finish(); // 途中でタッチしたら、まず全文を出す
        if (++li < lines.length) {
          // 次の文を同じ枠で続けて出す
          box.querySelector(".line").setAttribute("aria-label", lines[li]);
          box.querySelector(".typed").textContent = "";
          box.querySelector(".untyped").textContent = lines[li];
          box.classList.add("typing");
          typing = typeVoice(box, lines[li]);
          return;
        }
        ui.voiceDone[key] = true;
        const vw = content.querySelector(".voice-wrap");
        if (vw) vw.remove();
        body.classList.remove("voice-wait");
        if (onDismiss) onDismiss();
        else body.classList.add("tut-blink");
        placeToast();
      };
      box.focus({ preventScroll: true });
    }, 1000);
  }
  // 下部のボタン：チュートリアル中は使うボタンだけを光らせ、ほかは押せなくする
  function tutNav() {
    const step = tutStep();
    if (step === "done") return;
    const memoStep = step === "memo" || step === "memoOpen";
    // マップの説明（Ver.3.7〜）：ロビーではマップのボタンだけ押せる。マップを開いている間はどのボタンも押せない
    const navUse = step === "map" ? "navMap" : memoStep ? "navMemo" : step === "plan" ? "navPlan" : "";
    screenEl.querySelectorAll(".footer [data-act]").forEach((b) => {
      const use = b.dataset.act === navUse;
      b.classList.toggle("tut-focus", use && (step === "memo" || step === "map" || step === "plan"));
      b.classList.toggle("tut-lock", !use);
      if (!use) b.disabled = true;
    });
    const guard = (fn) => () => (tutStep() === "done" ? fn() : null);
    if (step !== "map") actions.navMap = guard(actions.navMap);
    if (step !== "plan") actions.navPlan = guard(actions.navPlan);
    if (!memoStep) actions.navMemo = guard(actions.navMemo);
  }
  // ロビーの調べられる場所：チュートリアル中はパンフレットだけ
  function tutHotspots() {
    const step = tutStep();
    bgEl.querySelectorAll("#lobbyHotspots .hot").forEach((b) => {
      const use = step === "pamphlet" && b.dataset.arg === "pamphlet";
      b.classList.toggle("tut-focus", use);
      b.classList.toggle("tut-lock", step !== "done" && !use);
    });
  }

  function closeBtn(label) {
    return `<button class="x-btn" data-act="back" aria-label="${esc(label || "閉じる")}">× ${esc(label || "閉じる")}</button>`;
  }

  // 操作がないまま10秒たったら、ロビーの調べられる場所を光らせて案内する（game-b で。「気になる場所をタップして調べよう」のかわり）。
  // 画面のどこかを押したら光を止めて、数え直す。心の声などの枠が出ているあいだは光らせない
  const IDLE_GUIDE_MS = 10000;
  let idleT = null;
  function idleGuide() {
    clearTimeout(idleT);
    document.body.classList.remove("idle-guide");
    if (ui.viewKey !== "lobby" || tutStep() !== "done") return;
    idleT = setTimeout(() => {
      if (ui.viewKey !== "lobby") return;
      if (document.body.classList.contains("voice-wait") || screenEl.querySelector(".voice-box, .modal-box, .textbox")) return idleGuide();
      document.body.classList.add("idle-guide");
    }, IDLE_GUIDE_MS);
  }
  document.addEventListener("pointerdown", () => idleGuide(), true);
  document.addEventListener("keydown", () => idleGuide(), true);

  function lobby() {
    logScene(gameState.round === 1 ? "s2" : "s5");
    // チュートリアル：パンフレットを閉じたら調査メモへ、調査メモを閉じたら自由探索へ
    if (tutStep() === "close") gameState.tutorial = "memo";
    if (tutStep() === "mapOpen") gameState.tutorial = "map"; // マップの説明の途中で閉じたときは、マップを開くところからやり直す
    if (tutStep() === "memoOpen") {
      // 調査メモの説明が終わったら、チュートリアルはおしまい
      gameState.tutorial = "done";
      ui.introHint = true;
      ui.introVoiceDone = false;
      delete ui.voiceDone.intro;
    }
    if (/^plan./.test(tutStep())) {
      // プランの組み方の説明の途中でロビーに戻ったときは、練習で入れた観光地を外して、プラン作成を開くところからやり直す
      clearPracticePlan();
      gameState.tutorial = "plan";
    }
    const step = tutStep();
    // 地域のお知らせを読んでロビーに戻ったとき、近所のおじいさんが訪ねてくる（チュートリアルのあと・1回だけ。Ver.4.4〜）
    if (step === "done" && !gameState.visitorHeard && gameState.openedMaterials.some((m) => m.key === "notice")) {
      gameState.visitorHeard = true;
      return visitorScene();
    }
    updateHotspots();
    tutHotspots();
    const T = D.explore.tutorial;
    // チュートリアル中のセリフと「ほかにも、…」は、会話と同じ枠で画面の下に出す（Ver.3.7〜）。
    // 「ほかにも、…」はタッチすると枠が消え、同じ文章を上に1行で出す
    const round2 = gameState.round === 2;
    const voiceKey = round2 ? "" : step === "map" ? "map" : step === "pamphlet" ? "pamphlet" : step === "memo" ? "memo" : step === "plan" ? "plan" : ui.introHint && !ui.introVoiceDone ? "intro" : "";
    const lead = round2 ? D.explore.retryLead : step === "done" && ui.introHint && ui.introVoiceDone ? D.explore.lead : "";
    exploreRender(
      "lobby",
      `${lobbyLeadHtml(lead)}
       <button class="hot phone-hot phone-device ${step === "done" ? "" : "tut-lock"}" data-act="phone" aria-label="${esc(D.lobby.phone.label)}" ${step === "done" ? "" : "disabled"}><span class="hot-ring" aria-hidden="true"></span><span class="pd-screen" aria-hidden="true"><span class="pd-apps"></span><span class="pd-text">${esc(D.lobby.phone.short || D.lobby.phone.label)}</span></span></button>`,
      { bg: "lobby-explore", cls: "lobby-view", self: lobby, raw: true }
    );
    fitLeadLine();
    idleGuide();
    if (voiceKey === "intro")
      tutVoice("intro", D.explore.lead, () => {
        // 「ほかにも、…」は、枠を消したあと同じ文章を上に1行で出す
        ui.introVoiceDone = true;
        const content = screenEl.querySelector(".content");
        if (content) content.insertAdjacentHTML("afterbegin", lobbyLeadHtml(D.explore.lead));
        fitLeadLine();
      });
    // 調査メモの説明（game-b で）：開かせずに、「調査メモ」のボタンを上からの矢印で示してひとことだけ。消したらチュートリアルはおしまい
    else if (voiceKey === "memo") {
      const memoBtn = screenEl.querySelector('.footer [data-act="navMemo"]');
      if (memoBtn) {
        // 矢印は別の要素で（「調査メモ」のボタンは ::after をノートの針金に使っているので、nav-nudge の矢印は使えない）
        memoBtn.classList.add("memo-nudge-btn");
        memoBtn.insertAdjacentHTML("beforeend", '<span class="nudge-arrow" aria-hidden="true"></span>');
        memoBtn.disabled = true;
      }
      document.body.classList.add("memo-nudge"); // 矢印が見えるように、ひとことの枠を少し上げる（style.css）
      tutVoice("memo", T.memo, () => {
        document.body.classList.remove("memo-nudge");
        gameState.tutorial = "done";
        ui.introHint = true;
        ui.introVoiceDone = false;
        delete ui.voiceDone.intro;
        lobby();
      });
    } else if (voiceKey) tutVoice(voiceKey, T[voiceKey]);
    actions.hot = openHotspot;
    actions.phone = () => (tutStep() === "done" ? openPhone() : null);
    actions.back = null;
  }

  // 近所のおじいさんの訪問：話を聞く → 主人公の返事を2つから選ぶ → 返事に応じた会話 →
  // 調査メモに「青葉峠のあたりの物音」が加わり、ロビーに戻る（Ver.4.4〜）
  function visitorScene() {
    logScene("visitor");
    recordOpen("visitor");
    const V = D.visitor;
    const opts = { scene: sceneName(), bg: "lobby", cast: [] }; // game-b：おじいさんの姿は出さない（声だけ）。返事を選ぶ画面とそのあとの会話は、お母さんも出さない（ユーザーの指示）
    dialogue(V.lines, () =>
      choiceScreen(V.prompt, V.choices, (c) => {
        gameState.visitorChoice = c.id;
        logScene("visitor:" + c.id);
        dialogue(c.lines, () => {
          addFacts(["aoba_sound"], "visitor");
          lobby();
        }, opts);
      }, opts)
    );
  }

  // 会話の中で主人公の返事を選ぶ画面（下に心の声の問いかけ、その上に選択肢のボタン）
  function choiceScreen(prompt, choices, onPick, opts) {
    const cast = (opts.cast || ["mom"]).map((w) => portrait(w, false)).join("");
    render({
      scene: opts.scene,
      bg: opts.bg || "lobby",
      cls: "talk-screen choice-screen",
      body: `<div class="cast">${cast}</div>`,
      footer: `
        <div class="choice-list" role="group" aria-label="${esc(prompt)}">
          ${choices.map((c, i) => `<button class="btn choice-btn" data-act="pick" data-arg="${i}"${i === 0 ? " data-autofocus" : ""}>${esc(c.label)}</button>`).join("")}
        </div>
        <div class="textbox think choice-prompt"><span class="line">${esc(prompt)}</span></div>`,
    });
    actions.pick = (i) => onPick(choices[Number(i)]);
  }

  // （Ver.3.7 にあった「小さい画面で心の声の枠を上に出す」は、ほかの場面と同じく下に出すため Ver.3.8 でやめた。枠はタッチで消える）

  function lockCloseBtn() {
    const x = screenEl.querySelector(".x-btn");
    if (!x) return;
    x.classList.add("tut-lock");
    x.disabled = true;
  }

  // チュートリアルを飛ばして、自由に調べられる状態のロビーへ（Ver.3.7〜）
  function skipTutorial() {
    clearTimeout(ui.voiceTimer);
    clearTimeout(ui.autoTimer);
    gameState.skipped.push({ what: "tutorial", step: gameState.tutorial, at: now() });
    if (/^plan./.test(gameState.tutorial)) clearPracticePlan();
    gameState.tutorial = "done";
    ui.introHint = true;
    ui.introVoiceDone = true; // 「ほかにも、…」は会話の枠を出さず、上に1行で出す
    document.body.classList.remove("voice-wait", "tut-blink");
    ui.viewKey = null;
    lobby();
  }

  // ロビーの上の1行の文章（と、調べ方のヒント）
  function lobbyLeadHtml(lead) {
    if (!lead) return "";
    const hint = ""; // 「気になる場所をタップして調べよう」は出さない（game-b で。かわりに操作がないまま10秒で、調べられる場所を光らせる：idleGuide）
    return `<div class="lobby-lead"><p class="lead-line">${esc(lead)}</p>${hint}</div>`;
  }

  function openHotspot(id) {
    const step = tutStep();
    if (step !== "done" && !(step === "pamphlet" && id === "pamphlet")) return;
    ui.introHint = false;
    if (id === "pamphlet") return openPamphlet();
    if (id === "notice") return openNotice();
    if (id === "ledger") return openLedger();
    if (id === "guests") return openTalk();
    if (id === "window") return windowTalk();
  }
  // 窓を調べたときの短い会話（game-b：ユーザーの指示。お母さんは声だけで、姿は出さない）
  function windowTalk() {
    recordOpen("window");
    dialogue(D.lobby.windowLines, () => lobby(), { scene: sceneName(), bg: "lobby", cast: [] });
  }

  function backToLobby() {
    ui.viewKey = null;
    lobby();
  }

  /* --- パンフレット（紙のガイドブック） --- */
  function openPamphlet() {
    recordOpen("pamphlet");
    ui.pam = "list";
    if (!gameState.firstSeen.pamphlet) return pamphletCover();
    pamphletList();
  }

  // 表紙の中身（表紙の画面と、一覧で表紙をめくる動きの両方で使う）
  function coverInner() {
    const P = D.pamphlet;
    // 表紙の絵（D.assets.cover）があればそれを、なければ植物園の仮の写真と「表紙イラスト（仮）」を出す
    const cover = hasImage(D.assets.cover)
      ? `<span class="photo cover-photo"><img src="${esc(D.assets.cover)}" alt="" decoding="async"></span>`
      : `${photo("garden", 0, "cover-photo")}<span class="photo-tag">${esc(P.coverNote)}</span>`;
    return `<div class="cover-art" aria-hidden="true">${cover}</div>
         <p class="cover-sub">${esc(P.coverSub)}</p>
         <h2 class="cover-title">${esc(P.coverTitle).split(" ").map((w) => `<span>${w}</span>`).join(" ")}</h2>
         <p class="cover-tap">${esc(P.tapToOpen)}</p>`;
  }

  function pamphletCover() {
    const P = D.pamphlet;
    const tut = tutStep() === "pamphlet"; // チュートリアル中は閉じられない（Ver.3.1〜）
    exploreRender(
      "pam-cover",
      `${tut ? "" : closeBtn()}
       <div class="pam-stage"><div class="pam-center">
       <div class="book-cover" data-act="openBook" role="button" tabindex="0">${coverInner()}</div>
       </div></div>`,
      { self: pamphletCover, cls: "doc-view ls-open pam-open" } // 「この町について…」の吹き出しは Ver.3.7 で削除
    );
    // 表紙を少し見せたあと、自動で開く（Ver.3.7〜）。表紙を見開きの右側のページの位置へ動かし、
    // 一覧の画面で表紙をめくる動き（coverFlap）につなげる。タッチすればすぐ開く
    let opening = false;
    const open = () => {
      if (opening || ui.viewKey !== "pam-cover") return;
      opening = true;
      clearTimeout(ui.autoTimer);
      gameState.firstSeen.pamphlet = true;
      screenEl.querySelector(".screen").classList.add("cover-moving");
      ui.autoTimer = setTimeout(() => {
        if (ui.viewKey === "pam-cover") pamphletList({ opening: true });
      }, 420);
    };
    actions.openBook = open;
    actions.found = open;
    actions.back = tut ? null : backToLobby;
    ui.autoTimer = setTimeout(open, 1200);
  }

  // opts.opening: 表紙から開いたところ（表紙をめくる動きを見せる。Ver.3.7〜）
  function pamphletList(opts) {
    const opening = !!(opts && opts.opening);
    const P = D.pamphlet;
    const ids = Object.keys(SPOTS);
    // 一覧でわかる情報を調査メモへ（短い紹介文は Ver.3.6 から詳細ページでだけ見せるので、詳細を開いたときに追加する）
    addFacts(ids.map((id) => `${id}:hours`), "pamphlet"); // 「場所：○○地区」は調査メモに入れない（game-b で）
    const item = (id) => {
      const s = SPOTS[id];
      // 一覧では写真を出さず、すべての観光地を1つの見開きに収める（Ver.3.4〜）。
      // 見開きを横長にしたので、短い紹介文（brief）は一覧に出さず詳細ページだけに出す（Ver.3.6〜）
      return `<button class="guide-item" data-act="detail" data-arg="${id}">
          <span class="gi-name">${esc(s.name)}</span>
          ${hoursIcons(s.hours) /* game-b：一覧では「参拝」などの札を出さない（ユーザーの指示） */}
        </button>`;
    };
    // 1ページに4か所ずつ（見開きで8か所）。足りない分は空いた枠にして、どちらのページも4段に均等に並べる（game-b で、ユーザーの指示で。それまでは半分ずつ）
    const PER_PAGE = 4;
    const half = Math.max(PER_PAGE, Math.ceil(ids.length / 2));
    const pageOf = (list) => list.map(item).join("") + '<span class="guide-empty" aria-hidden="true"></span>'.repeat(Math.max(0, PER_PAGE - list.length));
    // チュートリアル中は「閉じる」を出さず、観光地を1つ開くまで戻れない（Ver.3.1〜）
    const tutList = tutStep() === "pamphlet";
    exploreRender(
      "pam-list",
      `${tutList ? "" : closeBtn()}
       ${tutList ? "" : `<p class="guide-tip">${esc(P.guide)}</p>`}
       <div class="pam-stage"><div class="pam-center">
       <div class="book${opening ? " opening" : ""}" data-scroll="book">
         <div class="page left">${pageOf(ids.slice(0, half))}<span class="page-no">2</span></div>
         <div class="page right">${pageOf(ids.slice(half))}<span class="page-no">3</span></div>
       </div>
       ${opening ? `<div class="book-cover cover-flap" aria-hidden="true">${coverInner()}</div>` : ""}
       </div></div>`,
      { self: pamphletList, cls: "doc-view ls-open pam-open" + (opening ? " pam-opening" : "") }
    );
    if (opening) {
      const flap = screenEl.querySelector(".cover-flap");
      if (flap) flap.addEventListener("animationend", () => flap.remove());
    }
    if (tutList) tutVoice("list", D.explore.tutorial.list);
    actions.detail = pamphletDetail;
    actions.back = tutList ? null : backToLobby;
  }

  function pamphletDetail(id) {
    const P = D.pamphlet;
    const s = SPOTS[id];
    if (ui.viewKey !== "pam-" + id) {
      recordOpen("spot:" + id);
      if (!gameState.viewedSpotDetails.includes(id)) gameState.viewedSpotDetails.push(id);
      addFacts([`${id}:brief`, ...s.detail.map((_, i) => `${id}:detail:${i}`), ...(s.activities || []).map((_, i) => `${id}:act:${i}`)], "spot:" + id);
    }
    // チュートリアル：詳細を見たら、パンフレットを閉じるよう案内する
    if (tutStep() === "pamphlet") gameState.tutorial = "close";
    const tut = tutStep() === "close";
    if (tut) ui.tutSpot = id;
    const acts = (s.activities || []).map((a) => `<div class="activity"><b>${esc(a.name)}</b>${hoursIcons(a.slots)}</div>`).join("");
    exploreRender(
      "pam-" + id,
      `${closeBtn()}
       <div class="pam-stage"><div class="pam-center">
       <div class="book detail" data-scroll="book">
         <div class="page left">
           ${photo(id, 0, "detail-photo", P.photoNote)}
           <h2 class="d-name">${esc(s.name)}</h2>
           <p class="small">${esc(D.roads[s.road].name)}沿い</p>
           <p class="d-brief">${esc(s.brief)}</p>
         </div>
         <div class="page right">
           ${/* 営業時間は一覧に出ているので、詳細では省く（見開きを横長にして入りきらなくなったため。Ver.3.6〜） */ ""}
           ${acts}
           <p class="d-head">${esc(P.detailTitle)}</p>
           <ul class="detail-list">${s.detail.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
         </div>
       </div>
       <div class="doc-actions">
         <button class="pill light ${tut ? "tut-lock" : ""}" data-act="list" ${tut ? "disabled" : ""}>${esc(P.backToList)}</button>
         ${/* 「パンフレットを閉じる」ボタンは右上の「× 閉じる」と同じなので出さない（Ver.3.6〜） */ ""}
       </div>
       </div></div>`,
      { self: () => pamphletDetail(id), cls: "doc-view ls-open pam-open" }
    );
    // チュートリアル：心の声を消したら、少し遅れて自動でロビーに戻る（Ver.3.7〜）
    if (tut)
      tutVoice("detail", D.explore.tutorial.detail, () => tutAutoBack("pam-" + id, TUT_AUTO_BACK, backToLobby));
    // チュートリアル中は自動で閉じるので、閉じるボタンは「一覧に戻る」と同じく暗くして押せなくする（Ver.3.8〜）
    if (tut) lockCloseBtn();
    actions.list = tut ? null : pamphletList; // チュートリアル中は一覧に戻らず、閉じて調査メモへ進む（Ver.3.1〜）
    actions.back = backToLobby;
  }

  /* --- 地域のお知らせ（回覧板） --- */
  function openNotice() {
    recordOpen("notice");
    addFacts(["notice_signs"], "notice");
    noticeView();
  }

  // 土砂災害の前兆の例（Ver.4.4〜）。本番の絵（D.assets.signs）があればそれを、なければ仮の絵（絵文字と文字の一覧）を出す
  function signsArt() {
    const N = D.notice;
    if (hasImage(D.assets.signs)) {
      return `<img class="signs-img" src="${esc(D.assets.signs)}" alt="${esc(N.signsTitle)}：${esc(N.signs.map((x) => x.text).join("、"))}" decoding="async">`;
    }
    return `<div class="signs-art">
        <ul class="signs-list">${N.signs.map((x) => `<li><span class="signs-icon" aria-hidden="true">${x.icon}</span><span>${esc(x.text)}</span></li>`).join("")}</ul>
        ${N.signsNote ? `<span class="photo-tag">${esc(N.signsNote)}</span>` : ""}
      </div>`;
  }

  function noticeView() {
    const N = D.notice;
    const first = !gameState.firstSeen.notice;
    exploreRender(
      "notice",
      `${closeBtn()}
       <div class="clipboard" data-scroll="doc">
         <div class="clip" aria-hidden="true"></div>
         <div class="sheet">
           ${/* 「回覧板｜ゲーム内の架空のお知らせ」・「花守町 地域のお知らせ」・ほかのお知らせの一覧は出さない（game-b で、ユーザーの指示で。文言は data.js に残す） */ ""}
           <div class="article">
             <p class="article-title">⚠ ${esc(N.articleTitle)}</p>
             <ul class="notice-body">${N.body.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>
             <p class="small align-r">${esc(N.from)}</p>
             <p class="signs-title">${esc(N.signsTitle)}</p>
             ${signsArt()}
           </div>
         </div>
       </div>`,
      { self: noticeView, cls: "doc-view ls-open", bubble: first ? foundBubble(N.found) : "" }
    );
    actions.found = () => closeFound("notice");
    actions.back = backToLobby;
  }

  /* --- 予約台帳 --- */
  function openLedger() {
    recordOpen("reservation");
    reveal(["breakfast"], "reservation");
    ledgerView();
  }

  function ledgerView() {
    const R = D.reservation;
    const first = !gameState.firstSeen.reservation;
    exploreRender(
      "ledger",
      `${closeBtn()}
       <div class="ledger-book">
         <div class="ledger-page">
           <p class="ledger-title">${esc(R.title)}</p>
           <p class="ledger-guest">${esc(R.guest)}</p>
           <p class="ledger-stay">${esc(R.stay)}　<span class="small">${esc(R.today)}</span></p>
           <table class="ledger-rows">
             ${R.rows.map((r) => `<tr><th>${esc(r.date)}</th><td>${esc(r.text)}</td><td class="small">${esc(r.note)}</td></tr>`).join("")}
           </table>
         </div>
       </div>`,
      { self: ledgerView, cls: "doc-view ls-open", bubble: first ? foundBubble(R.found) : "" }
    );
    actions.found = () => closeFound("reservation");
    actions.back = backToLobby;
  }

  /* --- 宿泊客との会話 --- */
  function openTalk() {
    recordOpen("talk");
    ui.talkWho = null;
    talkView();
  }

  function talkView() {
    const T = D.talk;
    ui.viewKey = "talk";
    ui.current = talkView;
    const askedIds = new Set(gameState.questionsAsked.map((q) => q.id));
    const w = ui.talkWho;
    let win;
    if (!w) {
      win = `<p class="tw-text">${esc(T.pickWho)}</p>
        <div class="tw-choices">
          ${Object.keys(T.guests)
            .map((g) => `<button class="tw-choice" data-act="who" data-arg="${g}">${esc(CHARS[g].name)}さんに聞く</button>`)
            .join("")}
          <button class="tw-choice sub" data-act="back">${esc(T.end)}</button>
        </div>`;
    } else {
      const ch = CHARS[w];
      win = `<span class="speaker" style="--c:${ch.color}">${esc(ch.name)}</span>
        <p class="tw-text">${esc(T.pickQuestion)}</p>
        <div class="tw-choices">
          ${T.guests[w].questions
            .map((q) => `<button class="tw-choice" data-act="ask" data-arg="${q.id}">${esc(q.q)}${askedIds.has(q.id) ? `<span class="badge">${esc(T.asked)}</span>` : ""}</button>`)
            .join("")}
          <button class="tw-choice sub" data-act="who" data-arg="">${esc(T.back)}</button>
        </div>`;
    }
    render({
      bg: "lobby",
      cls: "talk-screen talk-pick", // talk-pick：立ち絵をふつうの会話と同じ位置にし、選択肢の枠を下に重ねる（Ver.3.5〜）
      body: `<div class="cast">${["misaki", "yui"].map((g) => portrait(g, !w || w === g)).join("")}</div>`,
      footer: `<div class="talk-window">${win}</div>`,
    });
    actions.who = (g) => {
      ui.talkWho = g || null;
      talkView();
    };
    actions.ask = (qid) => {
      const q = T.guests[w].questions.find((x) => x.id === qid);
      gameState.questionsAsked.push({ who: w, id: q.id, q: q.q, round: gameState.round, at: now() });
      dialogue(
        [["me", q.q], ...q.a],
        () => {
          reveal(q.reveals, "talk:" + q.id);
          talkView();
        },
        { scene: sceneName(), bg: "lobby", cast: ["misaki", "yui"] }
      );
    };
    actions.back = backToLobby;
  }

  /* --- スマートフォン（天気予報・関連記事・防災情報サイト・たびログ） --- */
  function openPhone(page) {
    recordOpen("phone");
    ui.phonePage = page || "home";
    phoneView();
  }

  function phoneGo(page) {
    ui.phonePage = page;
    const key = { weather: "weather", article: "article", site: "site", reviews: "reviews" }[page];
    if (key) recordOpen(key);
    if (page === "weather") addFacts(["weather_tomorrow", "weather_week", "weather_outlook"], "weather");
    if (page === "article") {
      gameState.viewedWeatherArticle = true;
      addFacts(["article"], "article");
    }
    if (page === "site") gameState.viewedBosaiSite = true;
    ui.viewKey = null;
    phoneView();
  }

  const PHONE_PARENT = { weather: "home", reviews: "home", article: "weather", site: "article" };

  function phoneView() {
    const Ph = D.phone;
    const page = ui.phonePage;
    const first = !gameState.firstSeen.phone;
    let inner = "";
    if (page === "home") inner = phoneHome();
    else if (page === "weather") inner = phoneWeather();
    else if (page === "article") inner = phoneArticle();
    else if (page === "site") inner = phoneSite();
    else if (page === "reviews") inner = phoneReviews();
    exploreRender(
      "phone-" + page,
      phoneShell({ home: page === "home", time: Ph.time, back: Ph.back, close: Ph.close, inner, found: first ? Ph.found : "" }),
      { self: phoneView, cls: "phone-view ls-open", raw: true, bubble: "" }
    );
    actions.found = () => closeFound("phone");
    actions.app = (id) => phoneGo(id);
    actions.phoneBack = () => {
      ui.phonePage = PHONE_PARENT[ui.phonePage] || "home";
      ui.tlDropdown = false;
      ui.viewKey = null;
      phoneView();
    };
    actions.article = () => phoneGo("article");
    actions.site = () => phoneGo("site");
    actions.hazard = discoverHazard;
    actions.search = () => {
      ui.tlDropdown = !ui.tlDropdown;
      phoneView();
    };
    actions.place = (id) => {
      ui.tlPlace = id;
      ui.tlDropdown = false;
      recordOpen("reviews:" + id);
      gameState.searchedReviews.push({ spot: id, round: gameState.round, at: now() });
      addFacts([`${id}:review`], "reviews");
      ui.viewKey = null;
      phoneView();
    };
    actions.zoom = (arg) => {
      const [spot, idx] = arg.split(":");
      openViewer(spot, +idx);
    };
    actions.back = () => (page === "home" ? backToLobby() : actions.phoneBack());
  }

  // スマホの外観（ほかのシナリオでも共通）。home のときは時刻、それ以外は「戻る」
  // スマホの画面は本物のスマホの縦横比（9:19.5）で固定し、入りきらない下のほうは画面の下に隠す（game-b で。津波編の口コミの通知と同じ形）。
  // 隠れた分だけ、スマホの中の下に余白を足して、最後までスクロールして読めるようにする
  function fitPhoneScreen() {
    screenEl.querySelectorAll(".phone-frame").forEach((f) => {
      const sc = f.querySelector(".phone-screen");
      const box = f.closest(".content");
      if (!sc || !box) return;
      sc.style.paddingBottom = "";
      const hidden = Math.max(0, f.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom);
      if (hidden) sc.style.paddingBottom = Math.round(hidden + 18) + "px";
    });
  }
  new MutationObserver(fitPhoneScreen).observe(screenEl, { childList: true });
  window.addEventListener("resize", fitPhoneScreen);
  function phoneShell({ home, time, back, close, inner, found }) {
    return `${closeBtn(close)}
       <div class="phone-frame">
         <div class="phone-island" aria-hidden="true"></div>
         <div class="phone-bar">
           ${home ? `<span class="phone-time">${esc(time)}</span>` : `<button class="phone-back" data-act="phoneBack">${esc(back)}</button>`}
         </div>
         <div class="phone-screen" data-scroll="phone">${inner}</div>
       </div>
       ${found ? foundBubble(found) : ""}`;
  }
  function phoneApps(apps) {
    return `<div class="phone-home">
      ${apps
        .map((a) => `<button class="phone-app" data-act="app" data-arg="${a.id}"><span class="app-icon" style="--c:${a.color}" aria-hidden="true">${a.icon}</span><span>${esc(a.name)}</span></button>`)
        .join("")}
    </div>`;
  }

  function phoneHome() {
    return phoneApps(D.phone.apps);
  }

  function phoneWeather() {
    const W = D.weather;
    const day = (d) => `<div class="wday ${d.focus ? "focus" : ""}"><span class="d-label">${esc(d.label)}</span><span class="d-icon" aria-hidden="true">${d.icon}</span><span class="d-w">${esc(d.weather)}</span></div>`;
    return `<div class="wx">
      <p class="wx-title">${esc(W.title)}</p>
      <p class="wx-tag">${esc(W.tag)}</p>
      <p class="wx-h">${esc(W.historyTitle)}</p>
      <ul class="wx-history">${W.history.map((d) => `<li><span>${esc(d.label)}</span><span aria-hidden="true">${d.icon}</span><span>${esc(d.weather)}</span></li>`).join("")}</ul>
      <div class="wx-strip">${W.strip.map(day).join("")}</div>
      <p class="wx-h">${esc(W.dayLabel)}</p>
      <div class="wx-slots">${W.forecast
        .map((f) => `<div class="wday"><span class="d-label">${slotIcon(f.slot)}${esc(SLOTS[f.slot].label)}</span><span class="d-icon" aria-hidden="true">${f.icon}</span><span class="d-w">${esc(f.weather)}</span></div>`)
        .join("")}</div>
      <p class="wx-note">${esc(W.recent)}</p>
      <p class="wx-note warn">${esc(W.outlook)}</p>
      <p class="wx-h">${esc(W.linkTitle)}</p>
      <button class="wx-link" data-act="article">📰 ${esc(W.link)}</button>
    </div>`;
  }

  function phoneArticle() {
    const A = D.article;
    return `<div class="web">
      <p class="web-tag">${esc(A.tag)}</p>
      <h3 class="web-title">${esc(A.title)}</h3>
      ${A.body.map((p) => `<p>${esc(p)}</p>`).join("")}
      <button class="wx-link" data-act="site">🔎 ${esc(A.link)} ›</button>
    </div>`;
  }

  function phoneSite() {
    const S = D.site;
    return `<div class="web site">
      <p class="web-tag">${esc(S.tag)}</p>
      <h3 class="web-title">🏛️ ${esc(S.title)}</h3>
      <p>${esc(S.lead)}</p>
      ${S.links.map((l) => `<button class="wx-link hz" data-act="hazard" data-arg="${l.key}">⚠️ ${esc(l.label)} ›</button>`).join("")}
      ${gameState.hazardDiscovered ? `<p class="wx-note ok">${esc(S.found)}</p>` : ""}
      <p class="small">${esc(S.kikikuru)}</p>
    </div>`;
  }

  function discoverHazard() {
    if (!gameState.hazardDiscovered) {
      gameState.hazardDiscovered = { at: now(), round: gameState.round, openedCountBefore: gameState.openedMaterials.length };
      addFacts(["hazard_found"], "site");
    }
    openMap("hazard");
  }

  function phoneReviews() {
    const R = D.reviews;
    const place = ui.tlPlace;
    const dropdown = ui.tlDropdown
      ? `<div class="tl-dropdown" role="listbox">${Object.keys(SPOTS)
          .map((id) => `<button role="option" aria-selected="${id === place}" data-act="place" data-arg="${id}">${esc(SPOTS[id].name)}</button>`)
          .join("")}</div>`
      : "";
    let result = `<p class="tl-empty">${esc(R.empty)}</p>`;
    if (place) {
      const posts = R.items[place] || [];
      result = `
        <h3 class="tl-heading">${esc(R.heading.replace("{name}", SPOTS[place].name))}</h3>
        <p class="tl-sec">${esc(R.galleryTitle)}</p>
        <div class="tl-gallery">${R.gallery.map((i, n) => `<button class="tl-thumb" data-act="zoom" data-arg="${place}:${i}" aria-label="投稿写真${n + 1}を拡大">${photo(place, i)}</button>`).join("")}</div>
        <p class="tl-sec">${esc(R.postsTitle)}</p>
        <div class="tl-posts">
          ${posts
            .map(
              (p) => `<article class="tl-post">
                <div class="tl-person"><span class="tl-avatar" aria-hidden="true">${esc(p.name.slice(0, 1))}</span><div><p class="tl-name">${esc(p.name)}</p><p class="tl-date">${esc(p.date)}</p></div></div>
                <p class="tl-text">${esc(p.text)}</p>
                ${p.photos.length ? `<div class="tl-attach n${p.photos.length}">${p.photos.map((i) => `<button class="tl-att" data-act="zoom" data-arg="${place}:${i}" aria-label="添付写真を拡大">${photo(place, i)}</button>`).join("")}</div>` : ""}
              </article>`
            )
            .join("")}
        </div>
        <p class="tl-note">${esc(R.note)}</p>`;
    }
    return `<div class="tl">
      <p class="tl-brand">${esc(R.brand)}</p>
      <div class="tl-search">
        <button class="tl-select" data-act="search" aria-expanded="${ui.tlDropdown}"><span class="tl-magnify" aria-hidden="true"></span><span class="tl-selected">${esc(place ? SPOTS[place].name : R.placeholder)}</span><span aria-hidden="true">⌄</span></button>
        <button class="tl-go" data-act="search">${esc(R.searchBtn)}</button>
        ${dropdown}
      </div>
      <p class="tl-hint">${esc(R.hint)}</p>
      ${result}
    </div>`;
  }

  /* ---------------- 調査メモ（付箋付きノート） ---------------- */
  function memoPanel() {
    const M = D.memo;
    const tab = ui.memoTab;
    let content = "";
    let hint = "";
    if (tab === "guest") {
      content = M.groups
        .map((g) => {
          const items = Object.entries(D.wishes).filter(([id, w]) => w.who === g.who && knows(id));
          if (!items.length) return "";
          return `<section class="memo-sec"><h4>${g.who === "both" ? "" : avatar(g.who) + " "}${esc(g.label)}</h4><ul class="memo-ul">${items.map(([, w]) => `<li>${esc(w.text)}</li>`).join("")}</ul></section>`;
        })
        .join("");
      // game-b：遊び方の文（M.plan）は出さない。ヒントはノートの左下の「ヒント」のボタンで出す（ユーザーの指示）
    } else if (tab === "spots") {
      const rows = Object.keys(SPOTS)
        .map((id) => {
          const facts = gameState.knownFacts.filter((f) => f.startsWith(id + ":") && !f.endsWith(":district")); // ○○地区は出さない（game-b で）
          if (!facts.length) return "";
          const openRow = !!ui.memoOpen[id];
          return `<section class="memo-acc ${openRow ? "open" : ""}">
              <button class="acc-head" data-act="acc" data-arg="${id}" aria-expanded="${openRow}"><span>${esc(SPOTS[id].name)}</span><span class="acc-n">${facts.length}件 ${openRow ? "▲" : "▼"}</span></button>
              ${openRow ? `<ul class="memo-ul">${facts.map((f) => (f.endsWith(":hours") ? memoHours(id) : `<li>${esc(spotFactText(f))}</li>`)).join("")}</ul>` : ""}
            </section>`;
        })
        .join("");
      content = rows || `<p class="memo-empty">${esc(M.spotsEmpty)}</p>`;
    } else {
      const rows = M.otherGroups
        .map((g) => {
          const facts = Object.keys(D.facts).filter((f) => D.facts[f].group === g.id && gameState.knownFacts.includes(f));
          if (!facts.length) return "";
          return `<section class="memo-sec"><h4>${esc(g.label)}</h4><ul class="memo-ul">${facts.map((f) => `<li>${esc(D.facts[f].text)}</li>`).join("")}</ul></section>`;
        })
        .join("");
      content = rows || `<p class="memo-empty">${esc(M.otherEmpty)}</p>`;
    }
    // 「ヒント」のボタン（どのタブにも。チュートリアルのあいだは出さない）
    let hintHtml = "";
    if (M.hints && tutStep() === "done") {
      const h = memoHint(tab);
      hintHtml = `<button class="memo-hint-btn" data-act="memoHint" aria-expanded="false"><img src="assets/ui/hint.svg" alt="" aria-hidden="true">${esc(M.hintBtn || "ヒント")}</button><div class="memo-hint-pop" hidden><p>${esc(h.text)}</p>${h.done ? `<button class="memo-hint-go" data-act="navPlan">${esc(M.hints.go)}</button>` : ""}</div>`;
    }
    return notebook(M.tabs, tab, content).replace(/<\/div>\s*$/, hintHtml + "</div>");
  }
  // 調査メモの「ヒント」のひとこと（game-b）。タブごとに、まだ集めていない情報の取り方を1つ返す
  function memoMissing(tab) {
    const H = D.memo.hints;
    const has = (f) => gameState.knownFacts.includes(f);
    const spotAll = (id, kind) => {
      const s = SPOTS[id];
      if (kind === "review") return D.reviews.memo && D.reviews.memo[id] ? [`${id}:review`] : [];
      return [`${id}:hours`, `${id}:brief`, ...s.detail.map((_, i) => `${id}:detail:${i}`), ...(s.activities || []).map((_, i) => `${id}:act:${i}`)];
    };
    const lacks = {
      talk: () => Object.keys(D.wishes).some((id) => id !== "breakfast" && !knows(id)),
      breakfast: () => !knows("breakfast"),
      pamphlet: () => Object.keys(SPOTS).some((id) => spotAll(id).some((f) => !has(f))),
      review: () => Object.keys(SPOTS).some((id) => spotAll(id, "review").some((f) => !has(f))),
      weather: () => !has("weather_tomorrow"),
    };
    return (H[tab] || []).find((x) => (lacks[x.need] ? lacks[x.need]() : !has(x.need)));
  }
  function memoHint(tab) {
    const H = D.memo.hints;
    const m = memoMissing(tab);
    if (m) return { text: m.text };
    const rest = D.memo.tabs.filter((t) => t.id !== tab && memoMissing(t.id)).map((t) => t.label);
    if (rest.length) return { text: H.otherTab.replace("{tabs}", rest.join("」「")) };
    return { text: H.done, done: true };
  }
  // 調査メモの営業時間を、ガイドブックと同じ朝・昼・夕の札で出す（game-b：ユーザーの指示）
  function memoHours(id) {
    const s = SPOTS[id];
    return `<li class="memo-hours"><span class="mh-label">${esc(s.hoursLabel || "営業")}：</span>${hoursIcons(s.hours)}</li>`;
  }
  // 調査メモの外観（付箋付きノート）。tabs: [{id, label, color}]（ほかのシナリオでも共通）
  function notebook(tabs, tab, content) {
    return `<div class="notebook">
      <div class="nb-tabs" role="tablist">
        ${tabs.map((t) => `<button role="tab" aria-selected="${t.id === tab}" class="nb-tab ${t.id === tab ? "on" : ""}" style="--tc:${t.color}" data-act="memoTab" data-arg="${t.id}">${esc(t.label)}</button>`).join("")}
      </div>
      <div class="nb-paper" style="--tc:${tabs.find((t) => t.id === tab).color}" data-scroll="memo">${content}</div>
    </div>`;
  }
  // 調査メモの紙を A判の縦横比（1:√2）で固定し、入りきらない分は次のページへ（game-b で。土砂災害編の調査メモの画面だけ）
  const MEMO_RATIO = Math.SQRT2;
  function layoutMemo() {
    // ロビーから開く調査メモの画面と、プランの画面の中の調査メモ（game-b：プランの画面のメモも同じ縦横比に。ユーザーの指示）
    const paper = screenEl.querySelector(".memo-view .nb-paper, .plan-view .plan-center .nb-paper");
    const ex = screenEl.querySelector(".memo-view .ex-scroll, .plan-view .plan-center");
    if (!paper || !ex) return;
    const nb = paper.parentElement;
    nb.style.width = "";
    paper.style.height = "";
    // 大きさ：横幅いっぱいか、下の端までの高さに収まるほうに合わせる
    const fullW = nb.getBoundingClientRect().width;
    const availH = ex.getBoundingClientRect().bottom - paper.getBoundingClientRect().top - 10;
    // プランの画面の中では、下が切れてもよいので横幅いっぱいに大きく出す（game-b：ユーザーの指示。切れた分はスクロールで見られる）
    const inPlan = !!paper.closest(".plan-view");
    const w = inPlan ? fullW : Math.max(160, Math.min(fullW, availH / MEMO_RATIO));
    nb.style.width = w + "px";
    paper.style.height = w * MEMO_RATIO + "px";
    // ページ分け：中身を上から順に、紙の高さに入るところまでで区切る。長いまとまりは箇条書きの1行ごとに分ける（見出しは最初の1行と一緒に）
    paper.querySelectorAll(".nb-pager").forEach((el) => el.remove());
    paper.querySelectorAll("[hidden]").forEach((el) => (el.hidden = false));
    const units = [];
    Array.from(paper.children).forEach((el) => {
      const lis = Array.from(el.querySelectorAll(":scope > .memo-ul > li"));
      if (!lis.length) return units.push({ els: [el], top: el, end: el });
      const head = Array.from(el.children).filter((c) => !c.classList.contains("memo-ul"));
      units.push({ els: head.concat(lis[0]), top: head[0] || lis[0], end: lis[0], sec: el });
      lis.slice(1).forEach((li) => units.push({ els: [li], top: li, end: li, sec: el }));
    });
    const cs = getComputedStyle(paper);
    const PAGER_H = nb.querySelector(".memo-hint-btn") ? 52 : 30; // 下に「ヒント」のボタンがあるときは、その分も空ける（game-b）
    const cap = paper.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - PAGER_H;
    const pages = [[]];
    let start = null;
    units.forEach((u) => {
      const top = u.top.offsetTop;
      const bottom = u.end.offsetTop + u.end.offsetHeight;
      if (start === null) start = top;
      if (pages[pages.length - 1].length && bottom - start > cap) {
        pages.push([]);
        start = top;
      }
      pages[pages.length - 1].push(u);
    });
    const n = pages.length;
    ui.memoPage = Math.min(Math.max(ui.memoPage || 0, 0), n - 1);
    const shownSec = new Set();
    pages.forEach((list, i) =>
      list.forEach((u) => {
        u.els.forEach((el) => (el.hidden = i !== ui.memoPage));
        if (u.sec && i === ui.memoPage) shownSec.add(u.sec);
      })
    );
    units.forEach((u) => u.sec && (u.sec.hidden = !shownSec.has(u.sec)));
    // 次のページに続くまとまりは、そのページでも見出しを出す
    shownSec.forEach((sec) => Array.from(sec.children).forEach((c) => !c.classList.contains("memo-ul") && (c.hidden = false)));
    if (n > 1) {
      const M = D.memo;
      paper.insertAdjacentHTML(
        "beforeend",
        `<div class="nb-pager"><button class="nb-pg" data-act="memoPage" data-arg="-1" aria-label="${esc(M.prevPage || "前のページ")}" ${ui.memoPage === 0 ? "disabled" : ""}>‹</button><span>${ui.memoPage + 1} / ${n}</span><button class="nb-pg" data-act="memoPage" data-arg="1" aria-label="${esc(M.nextPage || "次のページ")}" ${ui.memoPage === n - 1 ? "disabled" : ""}>›</button></div>`
      );
    }
    actions.memoPage = (d) => {
      ui.memoPage = (ui.memoPage || 0) + Number(d);
      layoutMemo();
    };
  }
  window.addEventListener("resize", () => layoutMemo());
  function bindMemo(rerender) {
    actions.memoTab = (t) => {
      ui.memoTab = t;
      ui.memoPage = 0;
      swapMemo(rerender);
    };
    actions.acc = (id) => {
      ui.memoOpen[id] = !ui.memoOpen[id];
      swapMemo(rerender);
    };
    // 「💡ヒント」：押すとひとことを出す・もう一度で隠す（描き直さない。game-b）
    actions.memoHint = () => {
      const pop = screenEl.querySelector(".memo-hint-pop");
      const btn = screenEl.querySelector(".memo-hint-btn");
      if (!pop || !btn) return;
      pop.hidden = !pop.hidden;
      btn.setAttribute("aria-expanded", String(!pop.hidden));
    };
  }
  // 調査メモの中身だけを書き替える（game-b：押すたびに画面ごと描き直すと点滅して見えたため）。
  // ノートの紙はそのまま残し、タブと紙の中身だけを入れ替える。チュートリアルのあいだは今までどおり描き直す
  function swapMemo(rerender) {
    const nb = screenEl.querySelector(".notebook");
    if (!nb || tutStep() !== "done") return rerender();
    const tmp = document.createElement("div");
    tmp.innerHTML = memoPanel();
    const fresh = tmp.querySelector(".notebook");
    if (!fresh) return rerender();
    const scroller = nb.querySelector(".nb-paper");
    const top = scroller ? scroller.scrollTop : 0;
    nb.replaceChildren(...fresh.childNodes);
    Array.from(fresh.attributes).forEach((a) => nb.setAttribute(a.name, a.value));
    nb.classList.add("no-anim");
    const paper = nb.querySelector(".nb-paper");
    if (paper) paper.scrollTop = top;
    layoutMemo();
  }

  function openMemo() {
    recordOpen("memo");
    // チュートリアル：パンフレットで詳細を見た観光地を開いて見せる
    if (tutStep() === "memo") {
      gameState.tutorial = "memoOpen";
      ui.memoTab = "spots";
      if (ui.tutSpot) ui.memoOpen[ui.tutSpot] = true;
    }
    memoView();
  }
  function memoView() {
    const tut = tutStep() === "memoOpen";
    exploreRender("memo", `${closeBtn()}${memoPanel()}`, { overlay: true, active: "memo", cls: "memo-view" });
    // 心の声を消したら、続けて自動でロビーに戻る（Ver.3.7〜）。閉じるボタンは暗くして押せなくする（Ver.3.8〜）
    if (tut) lockCloseBtn();
    if (tut)
      tutVoice("memoOpen", D.explore.tutorial.memoOpen, () => tutAutoBack("memo", TUT_AUTO_BACK_MEMO, () => ui.current()));
    bindMemo(memoView);
    layoutMemo();
    actions.back = () => ui.current();
  }

  /* ---------------- マップ（観光マップ・ハザードマップ） ---------------- */
  // Ver.3.3〜：背景画像（mapLayout.image）の上に、ピン・ラベルを HTML で重ねる。
  // 位置は背景画像の px を ％ にして置くので、地図を縮小してもずれない。ピンとラベルのどちらを押しても同じ観光地を選ぶ
  // 朝・昼・夕の絵文字（game-b では空。空なら何も出さない）
  const slotIcon = (s) => (SLOTS[s].icon ? SLOTS[s].icon + " " : "");
  function mapSvg(mode, opts) {
    opts = opts || {};
    const L = D.mapLayout;
    const hz = mode === "hazard";
    const pc = (v) => `${((v / L.size) * 100).toFixed(2)}%`;
    const at = (p) => `left:${pc(p.x)};top:${pc(p.y)}`;
    const chosenSlot = (id) => SLOT_KEYS.find((s) => opts.plan && opts.plan[s] === id);
    const tag = (id) => (opts.pins ? "button" : "div");
    const tapAttr = (id, label) => (opts.pins ? ` type="button" data-act="pin" data-arg="${id}" aria-label="${esc(label)}"` : ` aria-hidden="true"`);
    const spots = Object.entries(SPOTS)
      .filter(([, s]) => s.map)
      .map(([id, s]) => {
        const p = s.map;
        const slot = chosenSlot(id);
        const sel = opts.pins && ui.mapPin === id ? "sel" : "";
        const t = tag(id);
        return `<${t} class="mp-pin ${sel}" style="${at(p)}"${tapAttr(id, p.label)}>
            <svg viewBox="0 0 178 234" aria-hidden="true"><path d="M172.6 88.6c0 46.2-83.6 140.6-83.6 140.6S5.4 134.8 5.4 88.6 42.8 5 89 5s83.6 37.4 83.6 83.6Z"/><circle cx="89" cy="86.9" r="40"/></svg>
            ${slot ? `<span class="mp-badge">${esc(SLOTS[slot].label)}</span>` : ""}
          </${t}>
          <${t} class="mp-label ${sel}" style="left:${pc(p.lx)};top:${pc(p.ly)}"${tapAttr(id, p.label)}>${esc(p.label)}</${t}>`;
      })
      .join("");
    const roadLabels = Object.entries(L.roadLabels)
      .map(([k, r]) => `<span class="mp-road" style="${at(r)}">${esc(D.roads[k].name)}</span>`)
      .join("");
    const zones = hz
      ? `<svg class="mp-zones" viewBox="0 0 ${L.size} ${L.size}" aria-hidden="true">
          ${L.zones.yellow.map((d) => `<path class="zone yellow" d="${d}"/>`).join("")}
          ${L.zones.red.map((e) => `<ellipse class="zone red" cx="${e.cx}" cy="${e.cy}" rx="${e.rx}" ry="${e.ry}"/>`).join("")}
        </svg>`
      : "";
    const shelters = hz
      ? L.shelters.map((s) => `<span class="mp-shelter" style="${at(s)}"><i>避</i>${esc(s.label)}</span>`).join("")
      : "";
    return `
    <div class="map-canvas ${hz ? "hz" : ""}" role="group" aria-label="${hz ? "架空の土砂災害ハザードマップ" : "架空の観光マップ"}">
      <img class="mp-bg" src="${esc(L.image)}" alt="" decoding="async">
      ${zones}
      ${roadLabels}
      <span class="mp-place pass" style="${at(L.pass)}">${esc(L.pass.label)}</span>${L.passWarn && ["notice_signs", "aoba_sound"].some((f) => gameState.knownFacts.includes(f)) ? `<button class="mp-place mp-warn" style="${at(L.passWarn)}" data-act="passWarn" aria-expanded="false" aria-label="注意">${esc(L.passWarn.label)}</button><span class="mp-warn-pop" style="${at(L.passWarn)}" hidden>${esc(L.passWarn.text || "")}</span>` : ""}
      <span class="mp-place station" style="${at(L.station)}">${esc(L.station.label)}</span>
      <span class="mp-place inn" style="${at(L.inn)}">${esc(L.inn.label)}</span>
      ${shelters}
      ${spots}
    </div>`;
  }

  function mapTabs() {
    const M = D.map;
    if (!gameState.hazardDiscovered) return `<p class="map-title">${esc(M.title)}</p>`;
    const hz = ui.mapMode === "hazard";
    return `<div class="map-tabs" role="tablist">
        <button role="tab" aria-selected="${!hz}" class="map-tab ${!hz ? "on" : ""}" data-act="mapMode" data-arg="tourist">${esc(M.tabTourist)}</button>
        <button role="tab" aria-selected="${hz}" class="map-tab hz ${hz ? "on" : ""}" data-act="mapMode" data-arg="hazard">⚠ ${esc(M.tabHazard)}</button>
      </div>`;
  }
  function bindMapTabs(rerender) {
    actions.mapMode = (m) => {
      ui.mapMode = m;
      ui.legendKey = null;
      recordOpen(m === "hazard" ? "hazard" : "map");
      rerender();
    };
  }

  function hazardLegend() {
    const H = D.hazard;
    const exp = ui.legendKey && H.legend[ui.legendKey];
    return `<div class="legend">${Object.entries(H.legend)
      .map(([k, l]) => `<button class="legend-btn ${ui.legendKey === k ? "on" : ""}" data-act="legend" data-arg="${k}"><span class="swatch sw-hz-${k}"></span>${esc(l.label)}</button>`)
      .join("")}</div>
      <div class="legend-exp" aria-live="polite">${exp ? `<b>${esc(exp.label)}</b><br>${esc(exp.text)}` : esc(H.note)}</div>
      <div class="note">${esc(H.caution)}</div>`;
  }

  function openMap(mode) {
    ui.mapMode = mode === "hazard" ? "hazard" : "tourist";
    ui.mapPin = null;
    ui.mapReturn = ui.viewKey && ui.viewKey.startsWith("phone") ? phoneView : ui.current || lobby;
    recordOpen(ui.mapMode === "hazard" ? "hazard" : "map");
    if (tutStep() === "map") gameState.tutorial = "mapOpen";
    mapView();
  }

  function mapView() {
    const M = D.map;
    const hz = ui.mapMode === "hazard";
    const sel = ui.mapPin && SPOTS[ui.mapPin];
    // マップの説明（Ver.3.7〜）：最初は地図だけ（道路名・民宿や駅の名前は出す）を見せ、心の声を読んだら観光地の名前とピンを出す。
    // 説明の間は閉じるボタンを出さず、ピンも押せない
    const tut = tutStep() === "mapOpen";
    const bare = tut && !ui.voiceDone.mapBg;
    exploreRender(
      "map",
      `${tut ? "" : closeBtn(M.close)}
       <div class="map-sheet" data-scroll="map">
         ${mapTabs()}
         ${hz ? `<p class="map-sub">${esc(D.hazard.title)}</p>` : ""}
         <div class="map-box${tut ? " tut-map" : ""}${bare ? " tut-bare" : ""}">${mapSvg(ui.mapMode, { pins: !tut })}
           ${sel ? `<div class="pin-pop"><b>${esc(sel.name)}</b><span class="small">${esc(D.roads[sel.road].name)}沿い</span><button class="pin-x" data-act="pinClose" aria-label="閉じる">×</button></div>` : ""}
         </div>
         ${
           hz
             ? hazardLegend()
             : `${tut ? "" : `<p class="small">${esc(M.pinHint)}</p>`}
                <div class="map-legend">${M.legend.map((l) => `<span><i class="lg-${l.cls}"></i>${esc(l.label)}</span>`).join("")}</div>
                ${/* 「主な道路と行き先」の一覧と「※ゲーム内の架空の町の地図です（仮の配置図）。」は出さない（game-b で、ユーザーの指示で） */ ""}`
         }
       </div>`,
      { overlay: true, active: "map", cls: "map-view" }
    );
    bindMapTabs(mapView);
    actions.pin = (id) => {
      ui.mapPin = ui.mapPin === id ? null : id;
      mapView();
    };
    actions.pinClose = () => {
      ui.mapPin = null;
      mapView();
    };
    actions.legend = (k) => {
      ui.legendKey = k;
      mapView();
    };
    actions.back = () => {
      ui.viewKey = null;
      (ui.mapReturn || lobby)();
    };
    actions.navMap = actions.back;
    if (tut) mapTutorial();
  }

  // マップの説明の心の声を順に出す。最後の心の声を消したら、自動でロビーに戻ってパンフレットの説明へ（Ver.3.7〜）
  function mapTutorial() {
    const T = D.explore.tutorial;
    const steps = [
      ["mapBg", () => screenEl.querySelector(".map-box")?.classList.remove("tut-bare")], // 施設名・ピンなどを出す
      [
        "mapPins", // 「観光地といえば…」と「このなかから…」は、同じ枠で続けて出す
        () => {
          gameState.tutorial = "plan"; // マップのあとは、プランの組み方の説明へ（Ver.3.8〜）
          tutAutoBack("map", TUT_AUTO_BACK, () => {
            ui.viewKey = null;
            lobby();
          });
        },
      ],
    ];
    const run = (k) => {
      if (k >= steps.length) return;
      const [key, after] = steps[k];
      if (ui.voiceDone[key]) return run(k + 1);
      tutVoice(key, key === "mapPins" ? [T.mapPins, T.mapGoal] : T[key], () => {
        if (after) after();
        run(k + 1);
      });
    };
    run(0);
  }

  /* ---------------- ③ 旅行プラン作成（Figma：やること＋朝・昼・夕＋中央にマップ／調査メモ） ---------------- */
  // プランの組み方の説明で練習として入れた観光地を外す（Ver.3.8〜）
  function clearPracticePlan() {
    ui.plan = emptyPlan();
    ui.activeSlot = SLOT_KEYS[0];
    ui.mapPin = null;
    ui.planMemo = false;
  }

  function board() {
    const retry = gameState.round === 2;
    // プランの組み方の説明（Ver.3.8〜）：plan → planSlot（時間帯）→ planPin（観光地）→ planAdd（プランに入れる）→ planEnd
    if (tutStep() === "plan") gameState.tutorial = "planSlot";
    const tutPlan = /^plan./.test(tutStep()) ? tutStep() : "";
    clearTimeout(ui.voiceTimer);
    clearTimeout(ui.autoTimer);
    document.body.classList.remove("voice-wait", "tut-blink");
    if (ui.viewKey !== "board" && !tutPlan) logScene(retry ? "s5_board" : "s3");
    const same = ui.viewKey === "board";
    ui.viewKey = "board";
    const B = D.board;
    const plan = ui.plan;
    const count = planCount(plan);
    const active = ui.activeSlot;
    const slotBtn = (s) => {
      const id = plan[s];
      const breakfast = false; // game-b：朝の枠に「🍚 朝食（予約）」を出さない（ユーザーの指示。元は s === "morning" && knows("breakfast")。文言 board.breakfastNote は残す）
      return `<button class="slot2 ${active === s ? "active" : ""} ${id ? "filled" : ""}" data-act="slot" data-arg="${s}" aria-pressed="${active === s}">
          <span class="s-label">${slotIcon(s)}${esc(SLOTS[s].label)}</span>
          <span class="s-val">${id ? esc(SPOTS[id].name) : esc(B.empty)}</span>
          ${breakfast ? `<span class="s-note">🍚 ${esc(B.breakfastNote)}</span>` : ""}
        </button>`;
    };
    let center;
    if (ui.planMemo) {
      center = memoPanel();
    } else {
      const sel = ui.mapPin;
      let pop = "";
      if (sel) {
        const s = SPOTS[sel];
        const usedIn = SLOT_KEYS.find((k) => k !== active && plan[k] === sel);
        const inActive = plan[active] === sel;
        const closed = !s.hours.includes(active);
        const full = !plan[active] && count >= (J.basic.max || J.basic.count);
        let btn;
        if (inActive) btn = `<button class="pill orange small" data-act="unassign">${esc(B.remove)}</button>`;
        else if (usedIn) btn = `<span class="pop-msg">${esc(SLOTS[usedIn].label)}${esc(B.usedIn)}</span><button class="pill light small" data-act="unassignOther" data-arg="${usedIn}">${esc(B.remove)}</button>`;
        else if (closed) btn = `<span class="pop-msg">${esc(SLOTS[active].label)}${esc(B.closed)}</span>`;
        else if (full) btn = `<span class="pop-msg">${esc(B.full)}</span>`;
        else btn = `<button class="pill orange small" data-act="assign">${esc(B.addTo.replace("{slot}", SLOTS[active].label))}</button>`;
        const acts = gameState.viewedSpotDetails.includes(sel) && s.activities
          ? s.activities.map((a) => `<span class="pc-act">${esc(a.short)}：${a.slots.map((x) => esc(SLOTS[x].label)).join("・")}</span>`).join("")
          : "";
        pop = `<div class="pin-pop plan">
            <div class="pop-top">${photo(sel, 0, "pop-photo")}<div><b>${esc(s.name)}</b>${hoursIcons(s.hours, s.hoursLabel)}${acts}</div></div>
            <div class="pop-actions">${btn}<button class="pin-x" data-act="pinClose" aria-label="${esc(B.pinClose)}">×</button></div>
          </div>`;
      }
      center = `<div class="plan-map">${mapTabs()}<div class="map-box">${mapSvg(ui.mapMode, { pins: true, plan })}</div>${pop}</div>`;
    }
    render({
      // 上の「やること」の帯は出さない（Ver.3.1〜）
      bg: "paper",
      cls: "plan-view",
      keepScroll: same,
      topLeft: `<button class="plan-back" data-act="toLobby">${esc(B.toLobby)}</button>`, // game-b：「探索に戻る」は左上の角丸の四角のボタンに（ユーザーの指示）
      body: `
        <div class="plan-row">
          <div class="plan-row-head"><span>${esc(B.planLabel)}</span></div>
          <div class="slots3">${SLOT_KEYS.map(slotBtn).join("")}</div>
          <p class="plan-hint">${esc(count >= J.basic.count ? B.ready : retry ? B.retryLead : B.howTo)}</p>
        </div>
        <div class="plan-center" data-scroll="center">${center}</div>`,
      footer: `
        <button class="pill memo-note wide ${ui.planMemo ? "on" : ""}" data-act="toggleMemo" aria-pressed="${ui.planMemo}">${esc(ui.planMemo ? B.closeMemo : B.openMemo)}</button>
        <button class="pill orange" data-act="decide">${esc(retry ? B.decideFinal : B.decide)}</button>`,
    });
    actions.slot = (s) => {
      if (ui.activeSlot === s && plan[s]) plan[s] = null; // 同じ枠をもう一度タップで空にする
      ui.activeSlot = s;
      if (tutPlan === "planSlot") gameState.tutorial = "planPin";
      board();
    };
    actions.pin = (id) => {
      ui.mapPin = ui.mapPin === id ? null : id;
      // 説明：その時間帯に入れられる観光地を選んだら次へ（営業時間外なら、ほかの観光地を選び直す）
      if (/^plan(Pin|Add)$/.test(tutPlan)) gameState.tutorial = ui.mapPin && SPOTS[ui.mapPin].hours.includes(active) ? "planAdd" : "planPin";
      board();
    };
    actions.pinClose = () => {
      ui.mapPin = null;
      board();
    };
    actions.assign = () => {
      if (tutPlan === "planAdd") gameState.tutorial = "planEnd";
      plan[active] = ui.mapPin;
      ui.mapPin = null;
      // 次の空き枠へ（2か所そろうまで）
      if (planCount(plan) < J.basic.count) {
        const nextEmpty = SLOT_KEYS.find((k) => !plan[k] && k !== active);
        if (nextEmpty) ui.activeSlot = nextEmpty;
      }
      board();
    };
    actions.unassign = () => {
      plan[active] = null;
      board();
    };
    actions.unassignOther = (s) => {
      plan[s] = null;
      ui.activeSlot = s;
      board();
    };
    actions.toggleMemo = () => {
      ui.planMemo = !ui.planMemo;
      if (ui.planMemo) recordOpen("memo");
      board();
    };
    bindMemo(board);
    bindMapTabs(board);
    if (ui.planMemo) layoutMemo(); // 調査メモの紙を A判の縦横比に（game-b）
    actions.toLobby = () => {
      ui.mapPin = null;
      backToLobby();
    };
    actions.back = actions.toLobby;
    actions.decide = () => {
      if (planCount(plan) < J.basic.count) return toast(B.needTwo); // 2か所か3か所（Ver.3.1〜）
      if (!checkBasic()) return;
      ui.viewKey = null;
      ui.mapPin = null;
      (retry ? confirmFinal : presentation)();
    };
    if (tutPlan) planTutorial(tutPlan);
  }

  // プランの組み方の説明（Ver.3.8〜）：使う場所だけ押せるようにして光らせ、心の声を出す
  function planTutorial(step) {
    const T = D.explore.tutorial;
    const scr = screenEl.querySelector(".screen");
    // 使う場所（光らせる）と、押せるけれど光らせない場所
    const focus = step === "planSlot" ? '[data-act="slot"][data-arg="noon"]' : step === "planPin" ? ".mp-pin, .mp-label" : step === "planAdd" ? '[data-act="assign"]' : "";
    const allow = step === "planAdd" ? '.mp-pin, .mp-label, [data-act="pinClose"]' : step === "planPin" ? '[data-act="pinClose"]' : "";
    scr.querySelectorAll(".plan-row [data-act], .plan-center [data-act], .footer [data-act]").forEach((b) => {
      const isFocus = focus && b.matches(focus);
      const ok = isFocus || (allow && b.matches(allow));
      b.classList.toggle("tut-focus", !!isFocus);
      b.classList.toggle("tut-lock", !ok);
      if (!ok) b.disabled = true;
    });
    actions.back = null;
    addTopButton(`<button class="icon-btn skip-btn" data-act="skipTutorial">${esc(D.ui.skipTutorial)}</button>`);
    actions.skipTutorial = () =>
      confirmModal({ title: D.ui.skipTutorialTitle, body: `<p>${esc(D.ui.skipTutorialBody)}</p>`, yes: D.ui.skipYes, no: D.ui.skipNo, onYes: skipTutorial });
    if (step === "planSlot") tutVoice("planSlot", [T.planIntro, T.planSlot]);
    else if (step === "planPin") tutVoice("planPin", T.planPin);
    else if (step === "planAdd") tutVoice("planAdd", T.planAdd.replace("{slot}", SLOTS[ui.activeSlot].label));
    else if (step === "planEnd")
      tutVoice("planEnd", [T.planDecide, T.planLater], () =>
        tutAutoBack("board", TUT_AUTO_BACK, () => {
          // 練習で入れた観光地は外して、ロビーへ戻り、パンフレットの説明へ（Ver.3.8〜）
          clearPracticePlan();
          gameState.tutorial = "pamphlet";
          ui.viewKey = null;
          lobby();
        })
      );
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

  /* ---------------- ④ 母の安全チェック（Ver.2.2 の流れを維持） ---------------- */
  function spotCard(id) {
    const s = SPOTS[id];
    return `
      <div class="spot-card">
        ${photo(id, 0, "spot-photo")}
        <div class="spot-body">
          <div class="spot-name">${esc(s.name)}</div>
        </div>
      </div>`;
  }
  function planSummary(p) {
    return `<div class="plan-summary">
        ${planEntries(p)
          .map(([s, id]) => `<div><span class="slot-label">${slotIcon(s)}${esc(SLOTS[s].label)}</span>${spotCard(id)}</div>`)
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
    dialogue(D.present.intro, () => runSafety(plan, 1), { scene: D.scenes.s4, bg: "lobby-night", cast: ["mom"], extra: planSummary(plan) });
  }

  function runSafety(plan, round) {
    const r = safetyCheck(plan);
    gameState.safetyChecks.push({ round, plan: planRecord(plan), pass: r.pass, issues: r.issues, at: now() });
    if (round === 1) gameState.firstSafety = { pass: r.pass, issues: r.issues };
    else gameState.finalSafety = { pass: r.pass, issues: r.issues };
    const P = D.present;
    const opts = { scene: round === 1 ? D.scenes.s4 : D.scenes.s5, bg: "lobby-night", cast: ["mom"] };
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
      return dialogue(lines, backToLobby, opts);
    }
    gameState.result = "BAD";
    badEnd();
  }

  function safetyPassCard(done) {
    const P = D.present;
    render({
      scene: gameState.round === 1 ? D.scenes.s4 : D.scenes.s5,
      bg: "lobby-night",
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
    dialogue(D.present.finalIntro, () => runSafety(plan, 2), { scene: D.scenes.s5, bg: "lobby-night", cast: ["mom"], extra: planSummary(plan) });
  }

  /* ---------------- ⑥ 2人への提案 → GOOD / NORMAL ---------------- */
  function propose(plan) {
    logScene("s6");
    const Pr = D.propose;
    const sat = satisfaction(plan);
    gameState.satisfaction = sat;
    const allOk = Object.values(sat).every((x) => x.ok);
    gameState.result = allOk ? "GOOD" : "NORMAL";
    const opts = { scene: D.scenes.s6, bg: "lobby-night", cast: ["misaki", "yui", "mom"] }; // 提案は当日の夜（Ver.3.1〜）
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
      dialogue(Pr.before, () => dialogue(lines, () => (allOk ? endCard("good", D.good, planSummary(plan)) : endCard("normal", D.normal, planSummary(plan))), Object.assign({}, opts, { extra: planCard, cast: [] })) /* game-b：プランのカードを出しているあいだは立ち絵を出さない（ユーザーの指示） */, opts)
    );
  }

  function endCard(kind, E, extra) {
    render({
      scene: D.scenes[kind],
      bg: "lobby-night", // 提案と同じ夜（Ver.3.1〜。以前は GOOD・NORMAL は朝）
      body: `
        <div class="end-card ${kind}">
          <div class="end-badge">${esc(E.badge)}</div>
          <h1>「${esc(E.title)}」</h1>
          <p>${esc(E.text)}</p>
          ${extra || ""}
        </div>`,
      footer: `<button class="btn primary big" data-act="go" data-autofocus>${esc(D.toReflection)}</button>`,
    });
    actions.go = () => {
      logScene("review");
      innReview(D.innReview[kind], reflection, { scene: D.scenes[kind] });
    };
  }

  /* ---------------- お客さんからの口コミ（振り返りの直前。全シナリオ共通。Ver.3.9〜） ----------------
   * R：{ name, stars, text }（各シナリオのデータの innReview）。文言は data.js の innReviewUi。
   * スマホに通知が届く → タップすると口コミが開く → 「振り返りへ」で done。 */
  function innReview(R, done, opts) {
    opts = opts || {};
    // 口コミまで進んだら、その依頼を終えたことにする（次の依頼が解放される。Ver.4.5〜）
    markCleared(ext && ext.id ? ext.id : D.meta.scenarioId);
    saveStars(ext && ext.id ? ext.id : D.meta.scenarioId, clampStars(R.stars));
    const U = D.innReviewUi;
    const app = D.phone.apps.find((a) => a.id === "reviews");
    const icon = `<span class="app-icon rv-icon" style="--c:${app.color}" aria-hidden="true">${app.icon}</span>`;
    const frame = (inner) => `
      <div class="phone-frame">
        <div class="phone-island" aria-hidden="true"></div>
        <div class="phone-bar"></div>
        <div class="phone-screen" data-scroll="phone">${inner}</div>
      </div>`;
    const base = { scene: opts.scene, bg: opts.bg || "lobby-night", cls: "phone-view review-view" };
    // 通知の画面は、スマホのロック画面の形（Ver.6.4 のあとで。ユーザーの見本に合わせた）：暗い画面に、上の段の時刻・電波・電池、大きな時計、通知
    const d = new Date();
    const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
    const lockIcon = `<span class="rv-lock-icon" aria-hidden="true"><svg viewBox="0 0 40 40"><rect x="15" y="7" width="10" height="7" rx="1.5" fill="none" stroke="#fff" stroke-width="3"/><rect x="6" y="13" width="28" height="20" rx="3" fill="#fff"/><rect x="11" y="13" width="3" height="20" fill="#2f8a2f"/><rect x="26" y="13" width="3" height="20" fill="#2f8a2f"/></svg></span>`;
    render(Object.assign({}, base, {
      cls: base.cls + " rv-lock-view",
      body: `
      <div class="phone-frame rv-lock-frame">
        <div class="phone-island" aria-hidden="true"></div>
        <div class="rv-status" aria-hidden="true"><span>${hm}</span><span class="rv-status-r"><span class="rv-signal"><i></i><i></i><i></i><i></i></span><span class="rv-battery"><i></i></span></span></div>
        <div class="phone-screen">
          <div class="rv-lock">
            <p class="rv-clock" aria-hidden="true">${hm}</p>
            ${U.lead ? `<p class="rv-lead">${esc(U.lead)}</p>` : ""}
            <button class="rv-notice" data-act="openReview" data-autofocus>
              ${lockIcon}
              <span class="rv-notice-text"><b>${esc(U.app)}</b><span>${esc(U.notice)}</span></span>
            </button>
            ${U.tap ? `<p class="rv-tap">${esc(U.tap)}</p>` : ""}
          </div>
        </div>
      </div>`,
    }));
    actions.openReview = () => {
      // 通知を押したときの音と、口コミが出てくるときの音（Ver.6.9 のあとで。data.js の innReviewUi の tapSe・openSe・openMs）
      bgm.se(U.tapSe);
      bgm.se(U.openSe, 0.8, U.openMs || 0);
      const n = clampStars(R.stars);
      render(Object.assign({}, base, {
        body: frame(`
          <div class="tl rv-open rv-kk">
            <p class="tl-brand rv-brand">${lockIcon}<span>${esc(U.app)}</span></p>
            <h3 class="tl-heading">${esc(U.heading)}</h3>
            <article class="tl-post rv-post rv-pop" style="--pop:${U.openMs || 0}ms">
              <div class="tl-person"><span class="tl-avatar" aria-hidden="true">${esc(R.name.slice(0, 1))}</span><div><p class="tl-name">${esc(R.name)}</p><p class="tl-date">${esc(U.date)}</p></div></div>
              <p class="rv-stars" aria-label="${esc(U.starsLabel.replace("{n}", n))}">${starRow(n)}</p>
              <p class="tl-text">${esc(R.text)}</p>
            </article>
          </div>`),
        footer: `<button class="btn primary big" data-act="go" data-autofocus>${esc(opts.next || D.toReflection)}</button>`,
      }));
      actions.go = done;
    };
  }

  /* ---------------- BAD END ---------------- */
  function badEnd() {
    logScene("bad");
    dialogue(D.bad.lines, () => endCard("bad", D.bad, `<p class="small">${esc(D.bad.note)}</p>`), {
      scene: D.scenes.bad,
      bg: "lobby-night",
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
    if (R.memoPage) return reflectionPage();
    const did = (k) => (k === "hazard" ? !!gameState.hazardDiscovered : k === "reviews" ? gameState.searchedReviews.length > 0 : opened(k));
    render({
      scene: D.scenes.reflection,
      bg: "paper",
      body: `
        <h2 class="reflect-title">${esc(R.title)}</h2>
        <section class="reflect yours">
          <h3>${esc(R.yourTitle)}</h3>
          <ul class="yours-list">${R.yours.map((y) => `<li class="${did(y.key) ? "done" : ""}">${did(y.key) ? "✔" : "－"} ${esc(y.label)}</li>`).join("")}</ul>
          <p class="small">${esc(R.yourNote)}</p>
        </section>
        ${R.sections
          .map((s) => `<section class="reflect"><h3>${esc(s.head)}</h3>${s.body.map((p) => `<p>${esc(p)}</p>`).join("")}</section>`)
          .join("")}
        <section class="reflect last"><h3>${esc(R.lastHead)}</h3><p>「${esc(R.last)}」</p></section>
        <p class="small">${esc(R.realNote)}</p>`,
      // いちばん下は「次へ」1つで、押すと依頼一覧（口コミの星がカードに出る）。津波編とそろえた（Ver.6.7 のあとで。それまでは「タイトルに戻る」「もう一度挑戦する」）
      footer: `<div class="row"><button class="btn primary" data-act="toMenu" data-autofocus>${esc(R.next || "次へ")}</button></div>`,
    });
    actions.toMenu = scenarioMenu;
  }

  /* ---------------- 振り返り：今回の調査メモ（game-b。津波編の1ページの形を土砂災害編に） ----------------
   * いちばん上に「今回の調査メモ」。A判の紙に、オレンジの見出しごとに帯を並べる。
   * 防災の手がかり（D.facts）・お客様の希望（D.wishes）は、手に入るものを全部並べ、見落としたものは空の帯。
   * 観光地は、プランに入れたところだけ。入りきらない分は「‹ 1 / 2 ›」でページをめくる。 */
  function reflectionPage() {
    const R = D.reflection;
    const P = R.memoPage;
    const row = (t) => `<li${t ? "" : ' class="blank" aria-label="見つけていない"'}>${esc(t)}</li>`;
    const sec = (label, items) => (items.length ? `<section class="ref-sec"><p class="ref-label">${esc(label)}</p><ul class="memo-rows">${items.map(row).join("")}</ul></section>` : "");
    const who = (w) => (w.who === "both" ? "" : (D.characters[w.who] ? D.characters[w.who].name + "さん：" : ""));
    const bosai = Object.keys(D.facts).map((f) => (gameState.knownFacts.includes(f) ? D.facts[f].text : ""));
    const guest = Object.entries(D.wishes).map(([id, w]) => (knows(id) ? who(w) + w.text : ""));
    const plan = gameState.finalPlan || gameState.firstPlan || {};
    const spots = SLOT_KEYS.filter((k) => plan[k]).map((k) => `${SLOTS[k].label}：${typeof plan[k] === "string" ? SPOTS[plan[k]].name : plan[k].name}`);
    ui.refPage = 0;
    render({
      scene: D.scenes.reflection,
      bg: "paper",
      body: `
        <h2 class="reflect-title">${esc(P.title)}</h2>
        <section class="reflect dex-section ls-ref"><div class="notebook"><div class="nb-paper ref-page" style="--tc:#c9eeec">
          ${sec(P.bosai, bosai)}${sec(P.guest, guest)}${sec(P.spots, spots)}
        </div></div></section>
        ${R.sections
          .map((s) => `<section class="reflect"><h3>${esc(s.head)}</h3>${s.body.map((p) => `<p>${esc(p)}</p>`).join("")}</section>`)
          .join("")}
        <section class="reflect last"><h3>${esc(R.lastHead)}</h3><p>「${esc(R.last)}」</p></section>
        <p class="small">${esc(R.realNote)}</p>`,
      footer: `<div class="row"><button class="btn primary" data-act="toMenu" data-autofocus>${esc(R.next || "次へ")}</button></div>`,
    });
    actions.toMenu = scenarioMenu;
    layoutRefPage();
  }
  // 紙に入るところまでで区切ってページにする（帯1本ずつ。見出しは続きのページにも出す）
  function layoutRefPage() {
    const paper = screenEl.querySelector(".ls-ref .nb-paper");
    if (!paper) return;
    paper.querySelectorAll(".nb-pager").forEach((el) => el.remove());
    paper.querySelectorAll("[hidden]").forEach((el) => (el.hidden = false));
    paper.querySelectorAll(".ref-label").forEach((el) => (el.style.marginTop = ""));
    const units = [];
    paper.querySelectorAll(":scope > .ref-sec").forEach((sec) => {
      const label = sec.querySelector(".ref-label");
      sec.querySelectorAll(".memo-rows > li").forEach((li, i) => units.push({ els: i ? [li] : [label, li], top: i ? li : label, end: li, sec, label }));
    });
    const cs = getComputedStyle(paper);
    const PAGER_H = 34;
    const cap = paper.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - PAGER_H;
    const pages = [[]];
    let start = null;
    units.forEach((u) => {
      // offsetTop で測る（画面が出てくる動きの拡大・縮小に左右されない。紙が position: relative なので紙の中の位置）
      const top = u.top.offsetTop;
      const bottom = u.end.offsetTop + u.end.offsetHeight;
      if (start === null) start = top - (u.top === u.label ? parseFloat(getComputedStyle(u.label).marginTop) || 0 : 0); // ページの頭の見出しは上の余白なしで出す
      if (pages[pages.length - 1].length && bottom - start > cap) {
        pages.push([]);
        start = top - (u.label.offsetHeight + 8); // 続きのページにも見出しを出す分
      }
      pages[pages.length - 1].push(u);
    });
    const n = pages.length;
    ui.refPage = Math.min(Math.max(ui.refPage || 0, 0), n - 1);
    const shown = new Set();
    units.forEach((u) => u.els.forEach((el) => (el.hidden = true)));
    pages[ui.refPage].forEach((u) => {
      u.els.forEach((el) => (el.hidden = false));
      shown.add(u.sec);
    });
    let firstSec = true;
    paper.querySelectorAll(":scope > .ref-sec").forEach((sec) => {
      sec.hidden = !shown.has(sec);
      if (!shown.has(sec)) return;
      const label = sec.querySelector(".ref-label");
      label.hidden = false;
      label.style.marginTop = firstSec ? "0" : ""; // ページのいちばん上の見出しは、上の余白なし
      firstSec = false;
    });
    if (n > 1) {
      const M = D.memo;
      paper.insertAdjacentHTML(
        "beforeend",
        `<div class="nb-pager"><button class="nb-pg" data-act="refPage" data-arg="-1" aria-label="${esc(M.prevPage || "前のページ")}" ${ui.refPage === 0 ? "disabled" : ""}>‹</button><span>${ui.refPage + 1} / ${n}</span><button class="nb-pg" data-act="refPage" data-arg="1" aria-label="${esc(M.nextPage || "次のページ")}" ${ui.refPage === n - 1 ? "disabled" : ""}>›</button></div>`
      );
    }
    actions.refPage = (d) => {
      ui.refPage = (ui.refPage || 0) + Number(d);
      layoutRefPage();
    };
  }
  window.addEventListener("resize", () => layoutRefPage());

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
    ["searchedReviews", (l) => (l.searchedReviews || []).map((s) => s.spot).join(" ")],
    ["viewedWeatherArticle", (l) => l.viewedWeatherArticle],
    ["viewedBosaiSite", (l) => l.viewedBosaiSite],
    ["hazardDiscovered", (l) => !!l.hazardDiscovered],
    ["hazardDiscoveredRound", (l) => (l.hazardDiscovered ? l.hazardDiscovered.round : "")],
    ["hazardDiscoveredAfterOpens", (l) => (l.hazardDiscovered ? l.hazardDiscovered.openedCountBefore : "")],
    ["basicIssues", (l) => l.basicIssues.map((b) => b.id + (b.known ? "(known)" : "(unknown)")).join(" ")],
    ["knownWishes", (l) => l.knownWishes.join(" ")],
    ["knownFacts", (l) => (l.knownFacts || []).length],
    ["visitorChoice", (l) => l.visitorChoice || ""], // Ver.4.4〜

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
          <button class="btn" data-d="pos">位置合わせモード</button>
          <button class="btn" data-d="intro">はじめの物語を未視聴に戻す</button>
          <button class="btn danger" data-d="clear">保存ログ削除</button>
          <button class="btn primary" data-d="close" data-m="no">閉じる</button>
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
      if (k === "intro") {
        try {
          localStorage.removeItem(INTRO_KEY);
        } catch (err) {}
        ov.remove();
      }
      if (k === "pos") {
        ov.remove();
        posAdjust();
      }
    });
  }

  // 位置合わせモード（開発用。?dev=1 のときだけ DEV パネルから開ける。Ver.3.0〜、Ver.5.5〜 動かせるものを追加）
  // 画面の上のものをドラッグ（とスライダー）で動かし、データに書く数値を表示する。
  // 動かした結果はデータを画面の上で書きかえただけの仮のもの。再読み込みするとファイルの値に戻る。
  // 動かせるもの（posTargets）：ロビー・町の調べられる場所／会話の立ち絵（ここ）、施設マップのピン・SNSの写真（津波編が InnKit.posTargets に足す）。
  // 1つの target は { area: CSS セレクタ（押しても画面を進めない範囲）, pick(e): 押した場所から session を返す }。
  // session は { key, title, code(), note, begin(), drag(dx, dy)〈ドラッグ開始からの画面上の px〉, sliders, items, select(on), refresh? }
  const posTargets = [];
  const r1 = (v) => Math.round(v * 10) / 10;
  posTargets.push({
    area: "#bg .hot",
    pick(e) {
      const b = e.target.closest("#bg .hot");
      if (!b) return null;
      const num = (k) => parseFloat(b.style[k]) || 0;
      const fig = b.classList.contains("hot-figures");
      const round = (v) => Math.round(v * 2) / 2;
      let st = null;
      return {
        key: b,
        title: b.dataset.arg,
        code: () => `x: ${num("left")}, y: ${num("top")}` + (fig ? `, w: ${num("width")}` : ""),
        note: `data.js の「${b.dataset.arg}」の行の数値を書きかえてください。`,
        begin() {
          const r = b.parentElement.getBoundingClientRect();
          st = { x: num("left"), y: num("top"), w: r.width, h: r.height };
        },
        drag(dx, dy) {
          b.style.left = round(st.x + (dx / st.w) * 100) + "%";
          b.style.top = round(st.y + (dy / st.h) * 100) + "%";
        },
        sliders: fig ? [{ label: "大きさ", min: 10, max: 60, step: 0.5, get: () => num("width"), set: (v) => (b.style.width = v + "%") }] : [],
        select(on) {
          b.classList.toggle("pos-sel", on);
        },
      };
    },
  });
  // 会話の立ち絵：全員の大きさ（吹き出しの裏に入れる量）と、人ごとの大きさ・位置
  const TALK_LIFT = 96; // style.css の --talk-lift の初めの値と同じ
  posTargets.push({
    area: "#screen .cast .portrait",
    pick(e) {
      const el = e.target.closest("#screen .cast .portrait[data-who]");
      if (!el) return null;
      const who = el.dataset.who;
      const c = CHARS[who];
      const app = document.getElementById("app");
      const lift = () => parseFloat(app.style.getPropertyValue("--talk-lift")) || TALK_LIFT;
      const base = (k, d) => parseFloat(getComputedStyle(el).getPropertyValue(k)) || d; // 共通の値（style.css）
      // adjust に書いていない値（大きさだけ書いた人の x・y など）は、共通の値で埋める（game-b で。それまでは x・y が NaN になっていた）
      const adj = () => {
        const a = (c.adjust = c.adjust || {});
        if (a.scale === undefined) a.scale = base("--ps", 1);
        if (a.x === undefined) a.x = base("--px", 0);
        if (a.y === undefined) a.y = base("--py", 0);
        return a;
      };
      const apply = () => {
        document.querySelectorAll(`#screen .portrait[data-who="${who}"]`).forEach((p) => p.setAttribute("style", (p.classList.contains("ph") ? `--c:${c.color};` : "") + portraitFit(c)));
      };
      const file = D.characters[who] ? "data.js" : "data-tsunami.js";
      let st = null;
      return {
        key: "portrait:" + who,
        title: `立ち絵：${c.name}`,
        code: () => {
          const a = adj();
          return `adjust: { scale: ${r1(a.scale)}, x: ${r1(a.x)}, y: ${r1(a.y)} }`;
        },
        extra: () => `全員の大きさ：style.css の --talk-lift: ${lift()}px`,
        note: `${c.name}だけの調整は ${file} の characters.${who} に adjust の行を足して（書きかえて）ください。全員の大きさは style.css の --talk-lift を書きかえてください（大きいほど大きく、下半身が吹き出しの裏に入る）。`,
        begin() {
          const r = el.getBoundingClientRect();
          const a = adj();
          st = { x: a.x, y: a.y, w: r.width / (a.scale || 1), h: r.height / (a.scale || 1) };
        },
        drag(dx, dy) {
          const a = adj();
          a.x = r1(st.x + (dx / st.w) * 100);
          a.y = r1(st.y + (dy / st.h) * 100);
          apply();
        },
        sliders: [
          { label: "全員の大きさ", min: 0, max: 300, step: 2, get: lift, set: (v) => app.style.setProperty("--talk-lift", v + "px") },
          {
            label: `${c.name}の大きさ`,
            min: 0.5,
            max: 1.6,
            step: 0.01,
            get: () => adj().scale,
            set: (v) => {
              adj().scale = v;
              apply();
            },
          },
        ],
        select(on) {
          document.querySelectorAll(`#screen .portrait[data-who="${who}"]`).forEach((p) => p.classList.toggle("pos-sel", on));
        },
      };
    },
  });
  let posPanel = null;
  function posAdjust() {
    if (posPanel) return;
    document.body.classList.add("pos-adjust");
    posPanel = document.createElement("div");
    posPanel.className = "pos-panel";
    document.body.appendChild(posPanel);
    let sel = null;
    let drag = null;
    const codeText = () => (sel ? sel.code() : "");
    const updateCode = () => {
      const code = posPanel.querySelector("code.pos-code");
      if (code) code.textContent = codeText();
      const ex = posPanel.querySelector(".pos-extra");
      if (ex && sel.extra) ex.textContent = sel.extra();
      posPanel.querySelectorAll("input[data-s]").forEach((inp) => {
        const sl = sel.sliders[inp.dataset.s];
        if (document.activeElement !== inp) inp.value = sl.get();
        inp.nextElementSibling.textContent = r1(sl.get());
      });
    };
    const draw = () => {
      if (!sel) {
        posPanel.innerHTML = `<p><b>位置合わせモード</b>：動かしたいものをドラッグしてください。</p>
          <p class="small">ロビー・町の調べられる場所／会話の立ち絵／施設マップのピンと名前の札（津波編）／SNSの写真の調べる範囲と重ねた絵（津波編）</p>
          <div class="row"><button class="btn" data-p="flip">パネルを上下に</button><button class="btn" data-p="end">終了</button></div>`;
        return;
      }
      const sliders = (sel.sliders || [])
        .map((sl, i) => `<label class="pos-size">${esc(sl.label)} <input type="range" min="${sl.min}" max="${sl.max}" step="${sl.step}" value="${sl.get()}" data-s="${i}"><span class="pos-val">${r1(sl.get())}</span></label>`)
        .join("");
      const items = (sel.items || []).length
        ? `<div class="row pos-items">${sel.items.map((it, i) => `<button class="btn ${it.on ? "primary" : ""}" data-it="${i}">${esc(it.label)}</button>`).join("")}</div>`
        : "";
      posPanel.innerHTML = `<p><b>${esc(sel.title)}</b></p>${items}<p><code class="pos-code">${esc(codeText())}</code></p>
        ${sel.extra ? `<p class="pos-extra small">${esc(sel.extra())}</p>` : ""}${sliders}
        <div class="row"><button class="btn primary" data-p="copy">数値をコピー</button><button class="btn" data-p="flip">パネルを上下に</button><button class="btn" data-p="end">終了</button></div>
        <p class="small">${esc(sel.note || "")} 再読み込みすると元に戻ります。</p>`;
    };
    const choose = (s) => {
      if (sel && sel.key !== s.key) sel.select(false);
      sel = s;
      sel.select(true);
      draw();
    };
    const onDown = (e) => {
      if (e.target.closest(".pos-panel")) return;
      let s = null;
      for (const t of posTargets) if ((s = t.pick(e, sel))) break;
      if (!s) return;
      e.preventDefault();
      e.stopPropagation();
      if (!sel || sel.key !== s.key) choose(s);
      sel.begin();
      drag = { sx: e.clientX, sy: e.clientY };
    };
    const onMove = (e) => {
      if (!drag || !sel) return;
      e.preventDefault();
      sel.drag(e.clientX - drag.sx, e.clientY - drag.sy);
      updateCode();
    };
    const onUp = () => (drag = null);
    // 位置合わせ中は、動かせるものを押しても画面を進めない
    const onClick = (e) => {
      if (e.target.closest(".pos-panel")) return;
      if (posTargets.some((t) => e.target.closest(t.area))) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointermove", onMove, { capture: true, passive: false });
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("click", onClick, true);
    posPanel.addEventListener("input", (e) => {
      const i = e.target.dataset.s;
      if (i === undefined || !sel) return;
      sel.sliders[i].set(parseFloat(e.target.value));
      updateCode();
    });
    posPanel.addEventListener("click", (e) => {
      const it = e.target.closest("[data-it]");
      if (it && sel) {
        const s = sel.items[it.dataset.it].pick();
        if (s) choose(s);
        return;
      }
      const p = e.target.closest("[data-p]");
      if (!p) return;
      if (p.dataset.p === "copy" && sel) {
        const done = () => {
          p.textContent = "コピーしました";
          setTimeout(() => (p.textContent = "数値をコピー"), 1500);
        };
        if (navigator.clipboard) navigator.clipboard.writeText(codeText()).then(done, () => {});
      }
      if (p.dataset.p === "flip") posPanel.classList.toggle("pos-bottom"); // 動かしたいものがパネルに隠れるとき
      if (p.dataset.p === "end") {
        window.removeEventListener("pointerdown", onDown, true);
        window.removeEventListener("pointermove", onMove, true);
        window.removeEventListener("pointerup", onUp, true);
        window.removeEventListener("click", onClick, true);
        if (sel) sel.select(false);
        document.body.classList.remove("pos-adjust");
        posPanel.remove();
        posPanel = null;
      }
    });
    draw();
  }

  /* ---------------- 共通部品（ほかのシナリオから使う） ----------------
   * 洪水編（flood.js）などは、ここにある部品で画面を作る。
   * 民宿ロビー・会話・立ち絵・スマホ・調査メモ・通知・確認ダイアログ・戻る操作が共通になる。 */
  window.InnKit = {
    D,
    DEV,
    dexHas: (id) => dexList().includes(id), // 調査メモの防災ページ（Ver.6.7 のあとで）
    dexAdd,
    dex: () => window.INN_GAME.dex || { slots: [] },
    scenarioMenu, // 依頼一覧（Ver.6.7 のあとで。津波編の振り返りの「次へ」から）
    posTargets, // 位置合わせモードで動かせるもの（Ver.5.5〜。津波編が施設マップ・SNSの写真を足す）
    openPosAdjust: posAdjust,
    probeImage, // 本番の画像があるか確かめる（Ver.4.5〜。津波編の背景で使用）
    hasImage,
    esc,
    avatar,
    portrait,
    render,
    setBg,
    get actions() {
      return actions;
    },
    // ほかの編の会話は、ふだんは全文を一度に出す（洪水編）。津波編は { instant: false } で1文字ずつ出す（Ver.5.5〜）
    dialogue: (lines, done, opts) => dialogue(lines, done, Object.assign({ instant: true }, opts)),
    dialogueSegments: (segments, done, opts) => dialogueSegments(segments, done, Object.assign({ instant: true }, opts)),
    transition,
    typeVoice, // 枠の中の文章を1文字ずつ出す（.typed・.untyped の枠。Ver.5.5〜 津波編の sayOver で使用）
    toast: (text) => toast(text, true),
    confirmModal,
    innReview,
    thinkBubble,
    foundBubble,
    closeBtn,
    notebook,
    phoneShell,
    phoneApps,
    setLobbyHotspots,
    setTownScene,
    trapHistory,
    title,
    askTitle,
    download,
    downloadText,
    bgmOff: () => bgm.off(),
    playSe: (src, volume, delay) => bgm.se(src, volume, delay),
    loopSe: (src, volume) => bgm.loop(src, volume),
    stopLoopSe: () => bgm.stopLoop(),
    musicOff: (now) => bgm.musicOff(now),
    duckMusic: (level) => bgm.duck(level),
    playMusic: (src, volume, delay) => bgm.music(src, volume, delay),
    bgmOn: (delay) => bgm.on(delay),
    // シナリオを始める：人物を追加し、進行状態を登録する
    begin(info, characters) {
      inLandslide = false;
      // keepBgm：はじめの会話の途中まで BGM を流し続ける（津波編。止める行は会話のデータに { bgm: "off" }。Ver.5.2〜）
      if (!(info && info.keepBgm)) bgm.off();
      bgm.stopLoop();
      bgm.musicOff(true);
      gameState = null;
      ui = null;
      ext = info;
      CHARS = Object.assign({}, D.characters, characters || {});
      closeViewer();
      trapHistory();
    },
  };

  // テスト・調整用に公開
  window.AmePlanner = {
    get state() {
      return gameState;
    },
    get ui() {
      return ui;
    },
    title,
    scenarioMenu,
    startGame,
    safetyCheck,
    satisfaction,
    toCsv,
    loadLogs,
  };

  title();
})();

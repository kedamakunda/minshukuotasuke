/* =========================================================
 * 洪水・内水氾濫エピソード「あの日、行けなかったお店」— シナリオデータ（試作）
 * 画面に出る日本語テキスト・場所・資料・地図・推理の答えはこのファイルにまとめています。
 * 進め方（共通部品の使い方）は flood.js にあります。
 * セリフは [話者ID, "本文"] の配列です。
 * 話者ID: me / think（主人公の心の声） / mom / client / local / clerk / master / sys（ナレーション）
 * ※町・お店・地図・浸水の記録・数値はすべて架空です。
 *
 * 進行は flags（フラグ）で管理します。主なフラグ：
 *  photoFound 写真を見つけた → photoShown 芳江さんに見せた（新しい記憶）
 *  oldMapSeen 昔の案内図 / recordSeen 浸水実績図 → roadSolved 通れなかった道を推理
 *  adFound 昔の広告（栗乃屋）→ heardMove 移転を聞いた → moveRead 移転の記事
 *  hzRiver・hzInland ハザードマップ2種 → regionSolved 移転先の地域を推理
 *  shopFound 花結びを確認 → reported 報告（エンディング）
 * ========================================================= */
window.FLOOD_DATA = {
  meta: {
    scenarioId: "flood",
    title: "あの日、行けなかったお店",
    subtitle: "エピソード：洪水・内水氾濫",
    version: "0.1（試作）",
    logKey: "amePlanner.flood.logs",
  },

  // 民宿の人物（me・think・mom・sys）は土砂災害編と共通。ここでは追加の人物だけ
  characters: {
    client: { name: "芳江", color: "#8a6bb8", icon: "芳", portrait: null },
    local: { name: "商店街の人", color: "#5f8a9a", icon: "商", portrait: null },
    clerk: { name: "雑貨店の店主", color: "#6f8f5a", icon: "雑", portrait: null },
    master: { name: "花結びの店主", color: "#b0703a", icon: "菓", portrait: null },
  },

  scenes: {
    intro: "1 宿泊客からの依頼",
    explore: "2 町の調査",
    ending: "依頼達成",
    reflection: "振り返り",
  },

  /* ---------- ① 依頼（自然な会話の中で） ---------- */
  intro: [
    {
      cast: ["mom"],
      lines: [
        ["sys", "雨上がりの朝。民宿「花守荘」のロビー。"],
        ["mom", "おはよう。昨日から泊まっている芳江さんが、あなたに相談があるんですって。"],
      ],
    },
    {
      cast: ["client", "mom"],
      lines: [
        ["client", "おはようございます。実はね、昔この町で、母と行こうとしていた和菓子屋さんを探しているの。"],
        ["client", "栗まんじゅうがおいしいって評判で、子どもの私はずっと楽しみにしていたのよ。"],
        ["client", "でもその日はひどい雨で……途中の道が水につかっていて、引き返すしかなかったの。"],
        ["me", "それから一度も行けなかったんですか？"],
        ["client", "ええ。そのあとすぐに引っ越してしまって。お店の名前も、場所も覚えていないの。"],
        ["client", "ただ……帰るときに、大きな時計を見た気がするのよね。"],
        ["mom", "町の中のことなら、この子が案内できますよ。"],
        ["client", "まあ、うれしい。それじゃあ、一緒に町を歩いてもらえるかしら。"],
        ["me", "はい！ 一緒に探しましょう。"],
        ["think", "手がかりは「大雨で道が水につかっていた」「大きな時計」「栗まんじゅうが名物」の3つ。町を調べてみよう。"],
      ],
    },
  ],
  introFacts: ["req_rain", "req_clock", "req_manju", "req_mother"],

  mission: {
    tag: "依頼",
    title: "あの日、行けなかったお店を探そう",
    items: [
      { label: "依頼者", text: "芳江さん（宿泊客・60代）。一緒に町を歩きます" },
      { label: "わかっていること", text: "大雨で道路が冠水していた／大きな時計が見えた／栗まんじゅうが名物の和菓子屋" },
      { label: "進め方", text: "「町マップ」で移動し、気になる場所をタップして調べよう。わかったことは調査メモに残ります" },
    ],
    button: "調査をはじめる",
  },

  /* ---------- やること（上から順に、まだ済んでいない最初のものを表示） ---------- */
  tasks: [
    { until: "photoFound", text: "町に出て、芳江さんの記憶の手がかりを探そう" },
    { until: "photoShown", text: "見つけた写真を芳江さんに見せよう" },
    { until: "roadSolved", text: "大雨の日に通れなかった「線路の下の道」を推理しよう" },
    { until: "adFound", text: "ガード下の先にあった商店街で、和菓子屋の手がかりを探そう" },
    { until: "heardMove", text: "栗乃屋があった場所を訪ねよう" },
    { until: "regionSolved", text: "栗乃屋の移転先の地域を推理しよう" },
    { until: "shopFound", text: "花守丘商店街で、栗乃屋につながるお店を探そう" },
    { until: "reported", text: "芳江さんに報告しよう" },
  ],
  // 母に相談したときのヒント（tasks の until ごと）
  hints: {
    photoFound: "地域のお知らせに、写真展のことが書いてあったわよ。桜町商店街に行ってみたら？",
    photoShown: "見つけた写真、芳江さんに見せてあげたら？ 何か思い出すかもしれないわ。",
    roadSolved: "線路の下の道は何本かあるわね。昔の案内図と、大雨の記録を見比べてみたら？ 答えが決まったら「推理する」よ。",
    adFound: "ガード下の先の商店街に行ってみたら？ 商店会の掲示板があるはずよ。",
    heardMove: "広告のお店があった場所を訪ねてみたら？",
    regionSolved: "移転の記事は読んだ？ 町の公式サイトのハザードマップも見てみるといいわ。",
    shopFound: "花守丘商店街に行ってみましょう。",
    reported: "芳江さんに知らせてあげて。",
  },

  ui: {
    nav: { map: "町マップ", memo: "調査メモ", deduce: "推理する" },
    phone: "スマホ",
    companion: "芳江さん",
    mapTitle: "花守町マップ（現在）",
    mapHint: "ピンをタップすると、その場所へ移動できます。",
    goHere: "ここへ行く",
    here: "いまここ",
    mapClose: "閉じる",
    mapNote: "架空の町の模式図です。",
    talkEnd: "話を終える",
    asked: "聞いた",
    pickTalk: "何を話そう？",
  },

  /* ---------- 場所（町マップの移動先） ----------
   * hotspots の x・y は背景に対する％（ax=0〜1 はラベルの基準位置）。show のフラグが立つと表示 */
  places: {
    inn: {
      name: "花守荘（民宿）",
      desc: "わたしの家の民宿。出発地点",
      lobby: true,
      map: { x: 150, y: 104 },
      lead: "まずは町に出て、手がかりを探してみよう。下の「町マップ」から移動できるよ。",
      hotspots: [
        { id: "notice", label: "地域のお知らせ", x: 38, y: 35 },
        { id: "client", label: "芳江さん", x: 62, y: 54 },
        { id: "mom", label: "母に相談", x: 90, y: 61, ax: 1 },
        { id: "guide", label: "町の案内", x: 27, y: 64, ax: 0.3 },
      ],
    },
    sakura: {
      name: "桜町商店街",
      desc: "駅の南口にある商店街。写真展をしている",
      art: "sakura",
      map: { x: 200, y: 200 },
      lead: "駅の南口の商店街に来た。昔の町の手がかりはあるかな？",
      hotspots: [
        { id: "exhibit", label: "昔の町並み写真展", x: 12, y: 50, ax: 0 },
        { id: "board", label: "古い町の案内板", x: 88, y: 43, ax: 1 },
        { id: "local", label: "商店街の人", x: 62, y: 66 },
      ],
    },
    old: {
      name: "桜町南通り",
      desc: "桜町ガード下の先にある、古い商店街",
      art: "old",
      show: "roadSolved",
      map: { x: 290, y: 218 },
      lead: "ここが、桜町ガード下の先にあった商店街……。和菓子屋の手がかりはあるかな？",
      hotspots: [
        { id: "adboard", label: "商店会の掲示板", x: 12, y: 50, ax: 0 },
        { id: "sign", label: "古い看板の跡", x: 70, y: 36 },
        { id: "site", label: "栗乃屋があった場所", x: 88, y: 60, ax: 1, show: "adFound" },
      ],
    },
    hill: {
      name: "花守丘商店街",
      desc: "丘の上の商店街。パン屋・茶屋・和菓子屋が並ぶ",
      art: "hill",
      show: "regionSolved",
      map: { x: 286, y: 50 },
      lead: "丘の上の商店街に来た。栗乃屋につながるお店はあるかな？",
      hotspots: [
        { id: "bakery", label: "パン屋", x: 12, y: 46, ax: 0 },
        { id: "teahouse", label: "茶屋", x: 47, y: 64 },
        { id: "hanamusubi", label: "菓子処 花結び", x: 88, y: 51, ax: 1 },
      ],
    },
  },
  // 調べられる場所の中身（資料）または会話
  spotAction: {
    notice: { doc: "notice" },
    guide: { doc: "guide" },
    client: { talk: "client" },
    mom: { talk: "mom" },
    exhibit: { doc: "exhibit" },
    board: { doc: "oldmap" },
    local: { talk: "local" },
    adboard: { doc: "ad" },
    sign: { doc: "sign" },
    site: { talk: "clerk" },
    bakery: { doc: "bakery" },
    teahouse: { doc: "teahouse" },
    hanamusubi: { talk: "master" },
  },

  /* ---------- 資料 ---------- */
  docs: {
    notice: {
      kind: "clipboard",
      tag: "回覧板",
      title: "地域のお知らせ",
      items: [
        "桜町商店街で「昔の町並み写真展」を開催中です（花守駅 南口から徒歩3分）。",
        "花守丘商店街「秋の味めぐり」今月末まで。",
        "防災行政無線の点検を行います（15日 午前10時）。",
      ],
      from: "花守町 町内会",
      found: "地域のお知らせだ。写真展……昔の町の写真が見られるかも！",
      facts: ["notice_exhibit"],
    },
    guide: {
      kind: "paper",
      tag: "花守荘のフロント",
      title: "花守町 まち歩き案内",
      items: [
        "花守荘：花守駅の北側。駅まで歩いて5分。",
        "桜町商店街：駅の南口。昔ながらのお店が残る。",
        "柳川通り：柳川沿いの通り。春は桜並木。",
        "花守丘商店街：丘の上。パン屋・茶屋・和菓子屋が並ぶ。",
      ],
      found: "町の案内だ。花守駅をはさんで、北と南に町が広がっている。",
      facts: ["guide_town", "guide_hill"],
    },
    exhibit: {
      kind: "photo",
      tag: "桜町商店会",
      title: "昔の町並み写真展",
      caption: "昭和50年代の花守駅 南口（提供：桜町商店会）",
      text: "大きな時計台と線路が写っている。奥には、線路の下へ下っていく道が見える。",
      found: "この写真……大きな時計が写っている！ 芳江さんに見せてみよう。",
      facts: ["photo"],
      flag: "photoFound",
      showButton: "この写真を芳江さんに見せる",
    },
    oldmap: {
      kind: "oldmap",
      tag: "桜町商店街の案内板",
      title: "昭和の花守町 案内図",
      text: "昭和60年ごろの町の案内図。線路の下をくぐる道は3か所ある。",
      found: "昔の町の案内図だ。今はない時計台も描かれている。",
      facts: ["oldmap"],
      flag: "oldMapSeen",
    },
    ad: {
      kind: "ad",
      tag: "桜町商店会の掲示板",
      title: "なつかしの広告（複製）",
      text: "商店会の掲示板に、昔の広告の複製が貼られている。",
      ad: { catch: "銘菓 栗まんじゅう", name: "栗乃屋", addr: "桜町南通り　時計台を目じるしに", year: "昭和55年ごろ" },
      found: "栗まんじゅうの広告だ！ お店の名前は「栗乃屋」……。",
      facts: ["ad"],
      flag: "adFound",
    },
    sign: {
      kind: "paper",
      tag: "桜町南通り",
      title: "古い看板の跡",
      items: ["建物の壁に、外した看板の跡が残っている。", "何のお店だったのかは、これだけではわからない。"],
    },
    bakery: {
      kind: "paper",
      tag: "花守丘商店街",
      title: "パン屋「こむぎ堂」",
      items: ["焼きたてのパンが並んでいる。", "和菓子は置いていないようだ。"],
    },
    teahouse: {
      kind: "paper",
      tag: "花守丘商店街",
      title: "茶屋「若葉」",
      items: ["お茶とお団子のお店。", "栗まんじゅうは見当たらない。"],
    },
  },

  /* ---------- 会話（何度でも話せる。show / hide のフラグで選択肢が変わる） ---------- */
  talks: {
    client: {
      cast: ["client"],
      lead: "芳江さんは一緒に町を歩いている。",
      options: [
        {
          id: "photo",
          q: "見つけた写真を見せる",
          show: "photoFound",
          hide: "photoShown",
          event: "showPhoto",
          primary: true,
        },
        {
          id: "report",
          q: "お店が見つかったことを伝える",
          show: "shopFound",
          event: "ending",
          primary: true,
        },
        {
          id: "again",
          q: "昔のことを、もう一度聞く",
          lines: [
            ["client", "大雨の日でね。途中の道が水につかっていて、父が引き返そうって。"],
            ["client", "帰るときに、大きな時計を見た気がするの。"],
            ["client", "栗まんじゅうが名物のお店だったはずよ。"],
          ],
        },
        {
          id: "road",
          q: "通れなかった道のことを話す",
          show: "roadSolved",
          hide: "shopFound",
          lines: [
            ["me", "芳江さんが通れなかったのは、桜町ガード下だったみたいです。"],
            ["client", "そう……あの下り坂ね。あんなに水がたまるなんて、子どもには怖かったわ。"],
            ["client", "引き返してくれた父に、今は感謝しているの。"],
          ],
        },
        {
          id: "move",
          q: "栗乃屋が移転したことを話す",
          show: "heardMove",
          hide: "shopFound",
          lines: [
            ["me", "お店は「栗乃屋」という名前で、今は別の場所に移ったそうです。"],
            ["client", "まあ、移転を……。今もどこかで続いているといいわね。"],
          ],
        },
      ],
    },
    mom: {
      cast: ["mom"],
      lead: "母はフロントで帳簿をつけている。",
      options: [{ id: "hint", q: "何か手がかりはない？", hint: true }],
    },
    local: {
      cast: ["local"],
      lead: "商店街の人が、店の前を掃除している。",
      options: [
        {
          id: "clock",
          q: "昔、このあたりに大きな時計はありましたか？",
          lines: [
            ["local", "あったよ。駅の南口に時計台がね。待ち合わせの目じるしだったんだ。"],
            ["local", "駅を建て替えたときに、取り壊されちゃったけどね。"],
          ],
          facts: ["clock"],
        },
        {
          id: "rain",
          q: "昔、大雨でこのあたりが水につかったことは？",
          lines: [
            ["local", "あったあった。線路の下をくぐる道はくぼんでいるから、水がたまりやすくてね。"],
            ["local", "昔の新聞記事なら、スマホの「花守ニュース」で読めるんじゃないかな。"],
          ],
        },
        {
          id: "south",
          q: "桜町ガード下の先には、何がありましたか？",
          show: "roadSolved",
          lines: [
            ["local", "昔は「桜町南通り」っていう商店街があってね。今もお店が少し残ってるよ。"],
          ],
        },
      ],
    },
    clerk: {
      cast: ["clerk"],
      lead: "雑貨店の店主が、店先の品物を並べている。",
      options: [
        {
          id: "kurinoya",
          q: "ここに昔、「栗乃屋」という和菓子屋はありませんでしたか？",
          lines: [
            ["clerk", "ああ、栗乃屋さん。昔は確かにここでしたよ。"],
            ["clerk", "大雨のたびに水が入ってきて、大変そうでねえ。何年か前に、別の場所へ移られました。"],
            ["me", "移転したんですか！"],
            ["clerk", "ええ。屋号も変わったそうよ。移転したときに、地元のニュースになっていたはず。"],
          ],
          facts: ["oldsite"],
          flag: "heardMove",
        },
        {
          id: "where",
          q: "移転先はどこかわかりますか？",
          show: "heardMove",
          lines: [
            ["clerk", "詳しくは知らないの。町の中だとは思うけど……。"],
            ["clerk", "スマホの「花守ニュース」で調べてみたら？"],
          ],
        },
      ],
    },
    master: {
      cast: ["master"],
      lead: "のれんの奥から、甘い香りがしてくる。",
      options: [
        {
          id: "kurinoya",
          q: "ここは、昔、桜町にあった「栗乃屋」と関係がありますか？",
          lines: [
            ["master", "はい。父の代までは、桜町南通りで「栗乃屋」という名前で営業していました。"],
            ["master", "前の店は、大雨のたびに水が入ってきましてね。長く続けられる土地を探して、ここへ移ったんです。"],
            ["master", "店の名前は「花結び」に変えましたが、栗まんじゅうは昔の作り方のままですよ。"],
            ["think", "見つかった……！ 芳江さんに伝えよう。"],
          ],
          facts: ["shop"],
          flag: "shopFound",
        },
        {
          id: "manju",
          q: "栗まんじゅうはありますか？",
          lines: [["master", "ええ、うちの看板です。ちょうど蒸し上がったところですよ。"]],
        },
      ],
    },
  },

  /* ---------- 写真を芳江さんに見せる（新しい記憶がよみがえる） ---------- */
  showPhoto: {
    cast: ["client"],
    lines: [
      ["me", "芳江さん、商店街で昔の駅前の写真を見つけました。この時計に見覚えはありますか？"],
      ["client", "あっ……この時計！ たぶん、これだわ。"],
      ["client", "そうそう、近くに線路があって、その下をくぐる道だったの。少し下り坂になっていて……。"],
      ["client", "坂の先が水につかっていたのよ。父が「これ以上は危ない」って、引き返したの。"],
      ["think", "線路の下をくぐる、下り坂の道……。昔の道の位置と、あの日の雨の記録を調べてみよう。"],
    ],
    facts: ["mem_under", "mem_water"],
    flag: "photoShown",
  },

  /* ---------- 調査メモ ---------- */
  memo: {
    tabs: [
      { id: "client", label: "芳江さん", color: "#f4cfd2" },
      { id: "town", label: "町の記録", color: "#f3ebb0" },
      { id: "bosai", label: "防災情報", color: "#c9eeec" },
    ],
    groups: {
      client: [
        { id: "request", label: "依頼のときに聞いたこと" },
        { id: "memory", label: "写真を見て思い出したこと" },
      ],
      town: [
        { id: "found", label: "見つけた資料・聞いた話" },
        { id: "deduce", label: "推理したこと" },
      ],
      bosai: [
        { id: "record", label: "過去の記録" },
        { id: "hazard", label: "ハザードマップ（現在の想定）" },
      ],
    },
    empty: "まだ何も書かれていない。",
  },
  facts: {
    req_rain: { tab: "client", group: "request", text: "大雨の日、途中の道が水につかっていて、引き返した" },
    req_clock: { tab: "client", group: "request", text: "帰るときに、大きな時計を見た気がする" },
    req_manju: { tab: "client", group: "request", text: "栗まんじゅうが名物の和菓子屋。店の名前も場所も覚えていない" },
    req_mother: { tab: "client", group: "request", text: "母に連れていってもらう約束だった" },
    mem_under: { tab: "client", group: "memory", text: "線路の下をくぐる道だった。少し下り坂になっていた" },
    mem_water: { tab: "client", group: "memory", text: "坂の先が水につかっていて、父が引き返した" },

    notice_exhibit: { tab: "town", group: "found", text: "桜町商店街で「昔の町並み写真展」をしている（地域のお知らせ）" },
    guide_town: { tab: "town", group: "found", text: "花守駅の北側に花守荘、南口に桜町商店街、川沿いに柳川通りがある（町の案内）" },
    guide_hill: { tab: "town", group: "found", text: "丘の上の花守丘商店街には、パン屋・茶屋・和菓子屋が並ぶ（町の案内）" },
    photo: { tab: "town", group: "found", text: "昔の駅前の写真：大きな時計台と線路、線路の下へ下る道が写っている" },
    clock: { tab: "town", group: "found", text: "時計台は駅の南口にあった。今は取り壊されている" },
    oldmap: { tab: "town", group: "found", text: "昔の案内図：線路の下の道は柳川地下道・桜町ガード下・花守北通路の3か所。時計台は桜町ガード下のそば" },
    ad: { tab: "town", group: "found", text: "昔の広告：桜町南通りの「栗乃屋」。名物は栗まんじゅう。「時計台を目じるしに」" },
    oldsite: { tab: "town", group: "found", text: "栗乃屋があった場所は、今は雑貨店。栗乃屋は大雨のたびに浸水し、別の場所へ移った。屋号も変わったらしい" },
    move: { tab: "town", group: "found", text: "移転の記事（2018年）：栗乃屋は浸水を経験し、移転先を決めるときに土地の特徴を調べた" },
    move_words: { tab: "town", group: "found", text: "店主のことば「川から離れれば安心、とは限りませんからね」「川があふれた場合と、雨水がたまった場合の両方を調べた」" },
    shop: { tab: "town", group: "found", text: "菓子処 花結び：栗乃屋を受け継いだ店。栗まんじゅうも昔の作り方のまま" },
    ans_road: { tab: "town", group: "deduce", text: "芳江さんが通れなかった道：桜町ガード下" },
    ans_region: { tab: "town", group: "deduce", text: "栗乃屋の移転先として有力な地域：花守丘（現地で確かめる）" },

    news1988: { tab: "bosai", group: "record", text: "1988年の大雨：柳川はあふれていないのに、雨水の排水が追いつかず、駅の南側の道路が冠水した" },
    inland_def: { tab: "bosai", group: "record", text: "川があふれなくても、街に降った雨を流しきれずに浸水することがある（内水氾濫）" },
    record: { tab: "bosai", group: "record", text: "1988年の浸水実績図：柳川地下道と桜町ガード下に冠水の記録。花守北通路には記録なし" },
    record_note: { tab: "bosai", group: "record", text: "浸水実績図は「過去に実際に浸水した場所」の記録。これからの想定とは別の資料" },
    hz_river: { tab: "bosai", group: "hazard", text: "川の氾濫による浸水想定：柳川通りは3〜5m。駅前と花守丘は、この図では区域外" },
    hz_inland: { tab: "bosai", group: "hazard", text: "市街地の雨水による浸水想定：柳川通りと駅前は0.5〜1m。花守丘は、この図では区域外" },
    hz_note: { tab: "bosai", group: "hazard", text: "「区域外」でも、絶対に安全という意味ではない" },
  },

  /* ---------- スマホ（民宿編と同じスマホ。この依頼で使うアプリ） ---------- */
  phone: {
    time: "10:12",
    back: "‹ 戻る",
    close: "スマホを閉じる",
    apps: [
      { id: "news", name: "花守ニュース", icon: "📰", color: "#e6eefb" },
      { id: "town", name: "花守町公式", icon: "🏛️", color: "#e3f1e6" },
    ],
    newsTitle: "花守ニュース",
    newsLead: "町のできごと・過去の記事",
    news: [
      {
        id: "a1988",
        date: "1988年7月14日",
        title: "駅南側で道路冠水　線路下の道が通行止めに",
        body: [
          "激しい雨が数時間続き、花守駅の南側の低い道路に水がたまった。線路の下をくぐる道の一部が通行止めとなり、車や歩行者が引き返した。",
          "柳川があふれた記録はなく、町に降った雨の排水が追いつかなかったことが原因とみられる。",
          "専門家は「川から水があふれていなくても、低い場所には雨水が集まり、道路が浸水することがある」と話している。",
        ],
        link: { label: "1988年の浸水実績図を見る", page: "record" },
        facts: ["news1988", "inland_def"],
      },
      {
        id: "memory",
        date: "2015年3月2日",
        title: "町の記憶　変わりゆく花守駅前",
        body: [
          "花守駅の南口には、かつて大きな時計台があり、待ち合わせ場所として親しまれてきた。駅の建て替えにあわせて取り壊された。",
          "線路の下をくぐる道は今も3か所ある。昔の町の案内図は、桜町商店街に残されている。",
        ],
        facts: ["clock"],
      },
      {
        id: "move",
        date: "2018年4月9日",
        title: "老舗和菓子店、新天地で再出発",
        show: "heardMove",
        isNew: true,
        body: [
          "桜町南通りで親しまれてきた和菓子店「栗乃屋」が、店舗を移して営業を続けることになった。旧店舗は大雨のたびに浸水の被害を受けてきた。",
        ],
        quote: {
          head: "店主のことば",
          text: "「次の店は、長く続けていける土地にしたかった。川から離れれば安心、とは限りませんからね。町のハザードマップで、川があふれた場合と、雨水がたまった場合の両方を調べて決めました」",
        },
        after: ["新しい店は、屋号を改めて開店する予定。"],
        link: { label: "花守町公式サイトのハザードマップへ", page: "hazard" },
        facts: ["move", "move_words"],
        flag: "moveRead",
      },
    ],
    town: {
      title: "花守町 公式サイト",
      lead: "暮らしの情報",
      links: [
        { label: "洪水・内水ハザードマップ", page: "hazard", icon: "⚠️" },
        { label: "花守町の歩み", page: "history", icon: "📖" },
      ],
    },
    history: {
      title: "花守町の歩み",
      body: [
        "昭和の中ごろ、花守駅の南側に桜町の商店街が広がりました。",
        "平成7年に花守駅が建て替えられ、南口の時計台は取り壊されました。",
        "柳川の堤防の工事は、平成の初めに行われました。",
      ],
    },
    record: {
      title: "1988年 浸水実績図",
      tag: "花守町 公式サイト／過去の記録",
      note: "1988年7月の大雨で、実際に冠水した場所の記録です。これから起きる浸水の想定ではありません。",
      pick: "A・B・C の地点をタップすると、当時の記録を確認できます。",
      points: {
        A: "柳川地下道：冠水の記録あり（深さ約50cm）",
        B: "桜町ガード下：冠水の記録あり（深さ約80cm・通行止め）",
        C: "花守北通路：この記録図では冠水の記録なし",
      },
      facts: ["record", "record_note"],
      flag: "recordSeen",
    },
    hazard: {
      title: "洪水・内水ハザードマップ",
      tag: "花守町 公式サイト／現在の想定",
      lead: "同じ町でも、「川の氾濫」と「市街地に降った雨」では、浸水が想定される場所がちがいます。",
      tabs: { river: "川の氾濫", inland: "市街地の雨水" },
      pick: "A・B・C の地点をタップすると、想定される浸水の深さを確認できます。",
      points: {
        river: { A: "柳川通り：3〜5m", B: "花守駅前：この図では区域外", C: "花守丘：この図では区域外" },
        inland: { A: "柳川通り：0.5〜1m", B: "花守駅前：0.5〜1m（線路下の道や低い道路）", C: "花守丘：この図では区域外" },
      },
      legend: {
        river: [
          { cls: "r3", label: "3〜5m" },
          { cls: "r1", label: "0.5〜3m" },
        ],
        inland: [{ cls: "i1", label: "0.5〜1m" }],
      },
      note: "地図の色は、決められた条件の雨が降ったときに想定される浸水です。過去に実際に浸水した場所ではありません。「区域外」も、絶対に安全という意味ではありません。",
      facts: { river: ["hz_river", "hz_note"], inland: ["hz_inland", "hz_note"] },
      flags: { river: "hzRiver", inland: "hzInland" },
    },
  },

  /* ---------- 地図（架空の町の模式図。viewBox 0 0 340 330） ---------- */
  mapLayout: {
    river: "M44 0 C66 70 30 150 54 220 S70 290 60 330",
    railY: 150,
    station: { x: 176, y: 150, label: "花守駅" },
    roads: [
      { d: "M86 0 L92 330", name: "柳川通り", lx: 96, ly: 316, anchor: "start" },
      { d: "M0 80 L340 80", name: "北通り", lx: 6, ly: 74, anchor: "start" },
      { d: "M0 262 L340 262", name: "南通り", lx: 6, ly: 256, anchor: "start" },
      { d: "M176 156 L176 262", name: "", lx: 0, ly: 0 },
      { d: "M108 80 L108 262", name: "", lx: 0, ly: 0 },
      { d: "M236 80 L236 262", name: "", lx: 0, ly: 0 },
      { d: "M300 66 L300 262", name: "", lx: 0, ly: 0 },
      { d: "M236 214 L340 214", name: "桜町南通り", lx: 300, ly: 232, anchor: "middle" },
      { d: "M176 200 L236 200", name: "", lx: 0, ly: 0 },
    ],
    hill: { cx: 286, cy: 44, label: "花守丘" },
    districts: [
      { name: "北町", x: 160, y: 40 },
      { name: "桜町", x: 200, y: 300 },
      { name: "柳川", x: 22, y: 190 },
    ],
    underpasses: {
      A: { x: 108, y: 150, name: "柳川地下道" },
      B: { x: 236, y: 150, name: "桜町ガード下" },
      C: { x: 300, y: 150, name: "花守北通路" },
    },
    clockTower: { x: 214, y: 176, label: "時計台" },
    oldShops: [258, 274, 290, 306, 322],
    regions: {
      A: { x: 92, y: 206, name: "柳川通り" },
      B: { x: 200, y: 182, name: "花守駅前" },
      C: { x: 286, y: 50, name: "花守丘" },
    },
    record: [
      { cx: 108, cy: 152, rx: 14, ry: 20 },
      { cx: 236, cy: 156, rx: 16, ry: 24 },
      { cx: 214, cy: 192, rx: 22, ry: 10 },
    ],
    river3: "M0 0 L60 0 C82 70 46 150 70 220 S86 290 76 330 L0 330 Z",
    river1: "M60 0 L118 0 L124 330 L76 330 C86 290 70 220 70 220 C46 150 82 70 60 0 Z",
    inland: [
      { cx: 92, cy: 210, rx: 20, ry: 58 },
      { cx: 108, cy: 150, rx: 13, ry: 16 },
      { cx: 236, cy: 152, rx: 15, ry: 20 },
      { cx: 204, cy: 186, rx: 36, ry: 18 },
      { cx: 270, cy: 214, rx: 30, ry: 9 },
    ],
  },

  /* ---------- 推理（地図上の地点をタップして答える） ---------- */
  deduce: {
    none: "今は推理できることがない。町を歩いて、手がかりを集めよう。",
    pickHint: "地図の地点（A・B・C）をタップして選ぼう。",
    picked: "選んだ地点",
    decide: "この地点に決める",
    needPick: "地図の地点を選んでから決めよう。",
    toExplore: "‹ 調査に戻る",
    openPhone: "スマホで調べる",
    openMemo: "調査メモを見る",
    closeMemo: "地図に戻す",
    wrongTitle: "ちょっと待って",
    wrongYes: "もう一度考える",
    road: {
      title: "大雨の日、芳江さんが通れなかった道は？",
      lead: "芳江さんの記憶・昔の案内図・浸水実績図を照らし合わせよう。",
      unlock: "photoShown",
      need: ["oldMapSeen", "recordSeen"],
      needHint: "まだ確かめていない資料がある。昔の案内図と、1988年の浸水実績図を見てから決めよう。",
      map: "old",
      layer: { flag: "recordSeen", label: "1988年の冠水記録を重ねる" },
      answer: "B",
      wrong: {
        A: "柳川地下道にも冠水の記録はある。でも、芳江さんは帰るときに大きな時計を見ている。時計台はどこにあった？",
        C: "花守北通路には、1988年の冠水の記録がない。",
      },
      correct: [
        ["think", "時計台のそばで、線路の下へ下る道。1988年の冠水の記録もある。"],
        ["think", "芳江さんが通れなかったのは「桜町ガード下」だ！"],
        ["think", "ガード下の先には、昔の商店街「桜町南通り」がある。町マップから行ってみよう。"],
      ],
      facts: ["ans_road"],
      flag: "roadSolved",
    },
    region: {
      title: "栗乃屋の移転先として、有力な地域は？",
      lead: "移転の記事の店主のことばと、2種類のハザードマップを比べよう。",
      unlock: "moveRead",
      need: ["hzRiver", "hzInland"],
      needHint: "川の氾濫と市街地の雨水、両方のハザードマップを確かめてから決めよう。",
      map: "now",
      layers: [
        { id: "river", flag: "hzRiver", label: "川の氾濫" },
        { id: "inland", flag: "hzInland", label: "市街地の雨水" },
      ],
      answer: "C",
      wrong: {
        A: "柳川通りは、川があふれた場合に3〜5mの浸水が想定されている。",
        B: "駅前は、川の氾濫の地図では区域外。でも、市街地の雨水の地図ではどうだった？ 店主は「川から離れれば安心、とは限らない」と話していた。",
      },
      correct: [
        ["think", "花守丘は、川の氾濫の地図でも、市街地の雨水の地図でも、浸水の想定区域の外だ。"],
        ["think", "「両方を調べて決めた」という店主のことばとも合う。"],
        ["think", "でも、地図だけでは本当にそこへ移ったのかはわからない。花守丘商店街へ行って確かめよう。"],
      ],
      facts: ["ans_region"],
      flag: "regionSolved",
    },
  },

  /* ---------- エンディング ---------- */
  ending: {
    segments: [
      {
        cast: ["client"],
        lines: [
          ["me", "芳江さん、見つかりました！ 栗乃屋さんは、今は「菓子処 花結び」として続いています。"],
          ["client", "まあ……本当に？"],
        ],
      },
      {
        cast: ["client", "master"],
        lines: [
          ["master", "いらっしゃいませ。栗まんじゅう、ちょうど蒸し上がったところですよ。"],
          ["client", "……いただきます。"],
          ["sys", "芳江さんは、栗まんじゅうをゆっくりと味わった。"],
          ["client", "やさしい甘さ……。母が楽しみにしていたのは、この味だったのね。"],
          ["client", "お母さん、やっと食べられたよ。"],
          ["client", "ありがとう。あなたが一緒に探してくれたおかげよ。"],
        ],
      },
    ],
    badge: "依頼達成",
    title: "あの日、行けなかったお店",
    text: "芳江さんは、子どもの頃に行けなかったお店の栗まんじゅうを、数十年ぶりに味わうことができました。",
    toReflection: "振り返りへ",
  },

  /* ---------- 振り返り ---------- */
  reflection: {
    title: "振り返り",
    yourTitle: "今回あなたが調べたこと",
    yours: [
      { flag: "photoShown", label: "昔の写真を見せた" },
      { flag: "oldMapSeen", label: "昔の案内図" },
      { fact: "news1988", label: "1988年の大雨の記事" },
      { flag: "recordSeen", label: "浸水実績図" },
      { flag: "moveRead", label: "移転の記事" },
      { flag: "hzRiver", label: "川の氾濫の想定" },
      { flag: "hzInland", label: "市街地の雨水の想定" },
      { flag: "shopFound", label: "現地でお店を確かめた" },
    ],
    yourNote: "推理で選び直した回数：{n}回",
    sections: [
      {
        head: "川があふれなくても浸水する（内水氾濫）",
        body: [
          "短い時間に強い雨が降ると、下水道や水路で雨水を流しきれず、街の中が浸水することがあります。これを内水氾濫といいます。",
          "線路や道路の下をくぐる道（アンダーパス）は周りより低く、水がたまりやすい場所です。冠水した道に、車や徒歩で入るのは危険です。",
        ],
      },
      {
        head: "「浸水実績図」と「ハザードマップ」は別の資料",
        body: [
          "浸水実績図は、過去に実際に浸水した場所の記録です。ハザードマップは、決められた条件の雨が降ったときに浸水が想定される場所を示します。",
          "過去に浸水していない場所でも、これから浸水しないとは限りません。",
        ],
      },
      {
        head: "洪水と内水では、浸水が想定される場所がちがう",
        body: [
          "川の氾濫（洪水）の地図では区域外だった駅前も、市街地の雨水（内水）の地図では浸水が想定されていました。",
          "住む場所や出かける先を考えるときは、1種類の地図だけでなく、両方を確かめましょう。",
        ],
      },
      {
        head: "「区域外」でも油断しない",
        body: [
          "ハザードマップの区域外は「絶対に安全」という意味ではありません。大雨のときは気象情報や町の情報を確かめ、低い場所や冠水した道に近づかないようにしましょう。",
        ],
      },
    ],
    lastHead: "今回のひとこと",
    last: "冠水した道に出会ったら、引き返す勇気を。",
    realNote: "この作品の町・お店・浸水の記録・地図の数値はすべて架空です。実際の浸水の想定は、市区町村のハザードマップなどで確かめましょう。",
    toTitle: "タイトルへ",
    retry: "もう一度遊ぶ",
  },
};

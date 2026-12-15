/* =========================================================
 *  近くの指定緊急避難場所（Ver.6.7〜。津波編の振り返りで使う）
 *  ・プレイヤーがボタンを押したときだけ、端末の位置情報（Geolocation）を使う。位置は保存しない。
 *  ・避難場所は国土地理院の「指定緊急避難場所データ」のタイル（skhb05＝津波。ズーム10だけある）を、
 *    地図は国土地理院の淡色地図のタイルを読みこむ。読みこむタイルから、だいたいの地域は国土地理院に伝わる。
 *  ・外部のライブラリは使わず、タイルを並べるだけの小さな地図（ドラッグで移動・＋－で拡大縮小）。
 *  使い方：NearbyShelters.mount(要素, 文言)
 * ========================================================= */
(function () {
  "use strict";
  const TILE = "https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png";
  const DATA = "https://cyberjapandata.gsi.go.jp/xyz/{layer}/10/{x}/{y}.geojson"; // skhb01〜08＝指定緊急避難場所（災害ごと）、sih＝指定避難所
  const MIN_Z = 9; // 遠くの場所しかないときも地図に入るように、小さめまで（Ver.6.7 のあとで。それまでは 12）
  const MAX_Z = 18;

  const esc = (s) =>
    String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const fill = (s, o) => String(s).replace(/\{(\w+)\}/g, (_, k) => (o[k] == null ? "" : o[k]));

  // 緯度経度 ⇔ 世界の画素（ズーム z。ウェブメルカトル）
  function toPx(lat, lon, z) {
    const n = 256 * Math.pow(2, z);
    const s = Math.sin((lat * Math.PI) / 180);
    return { x: ((lon + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
  }
  function toLatLon(x, y, z) {
    const n = 256 * Math.pow(2, z);
    const lon = (x / n) * 360 - 180;
    const t = Math.PI - (2 * Math.PI * y) / n;
    return { lat: (180 / Math.PI) * Math.atan(Math.sinh(t)), lon };
  }
  // 2点の直線距離（メートル）
  function dist(a, b) {
    const R = 6371000;
    const r = Math.PI / 180;
    const dLat = (b.lat - a.lat) * r;
    const dLon = (b.lon - a.lon) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  const fmtDist = (m) => (m < 950 ? `${Math.round(m / 10) * 10}m` : `${(m / 1000).toFixed(1)}km`);

  // 現在地のまわり（ズーム10のタイル 3×3）の場所を読みこむ。データのないタイル（404）は空として扱う
  // keep：残す条件（properties を受けとって true なら残す。避難場所を、選んだ災害すべてに対応するものに絞るのに使う）
  const cache = {};
  async function loadSites(pos, layer, keep) {
    const c = toPx(pos.lat, pos.lon, 10);
    const tx = Math.floor(c.x / 256);
    const ty = Math.floor(c.y / 256);
    const ck = `${layer}|${tx}|${ty}`;
    if (!cache[ck]) {
      const jobs = [];
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          jobs.push(
            fetch(fill(DATA, { layer, x: tx + dx, y: ty + dy }))
              .then((r) => (r.ok ? r.json() : { features: [] }))
              .catch(() => null)
          );
      const res = await Promise.all(jobs);
      if (res.every((r) => r === null)) throw new Error("network");
      cache[ck] = res;
    }
    const seen = new Set();
    const out = [];
    cache[ck].forEach((r) =>
      ((r && r.features) || []).forEach((f) => {
        if (!f.geometry || f.geometry.type !== "Point") return;
        const [lon, lat] = f.geometry.coordinates;
        const p = f.properties || {};
        if (keep && !keep(p)) return;
        const key = `${p.name}|${lat}|${lon}`;
        if (seen.has(key)) return;
        seen.add(key);
        out.push({ name: p.name || "", address: p.address || "", lat, lon, d: dist(pos, { lat, lon }) });
      })
    );
    return out.sort((a, b) => a.d - b.d);
  }

  function getPosition() {
    return new Promise((ok, ng) => {
      if (!navigator.geolocation) return ng({ code: "none" });
      navigator.geolocation.getCurrentPosition(
        (p) => ok({ lat: p.coords.latitude, lon: p.coords.longitude }),
        (e) => ng(e),
        { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 }
      );
    });
  }

  // 小さな地図
  function makeMap(box, me, sites, L) {
    let z = 15;
    let c = toPx(me.lat, me.lon, z); // 地図のまん中（世界の画素）
    let sel = -1;
    box.innerHTML = `<div class="ns-map" role="img" aria-label="${esc(L.mapLabel)}">
        <div class="ns-tiles"></div><div class="ns-pins"></div>
        <div class="ns-zoom"><button type="button" class="ns-zin" aria-label="拡大">＋</button><button type="button" class="ns-zout" aria-label="縮小">－</button><button type="button" class="ns-zme" aria-label="${esc(L.recenter)}">◎</button></div>
        <a class="ns-credit" href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener noreferrer">${esc(L.credit)}</a>
      </div>`;
    const map = box.querySelector(".ns-map");
    const tiles = map.querySelector(".ns-tiles");
    const pins = map.querySelector(".ns-pins");
    let raf = 0;
    function draw() {
      raf = 0;
      const W = map.clientWidth;
      const H = map.clientHeight;
      const left = c.x - W / 2;
      const top = c.y - H / 2;
      const n = Math.pow(2, z);
      let html = "";
      for (let tx = Math.floor(left / 256); tx <= Math.floor((left + W) / 256); tx++)
        for (let ty = Math.floor(top / 256); ty <= Math.floor((top + H) / 256); ty++) {
          if (ty < 0 || ty >= n) continue;
          const x = ((tx % n) + n) % n;
          html += `<img alt="" draggable="false" src="${fill(TILE, { z, x, y: ty })}" style="left:${Math.round(tx * 256 - left)}px;top:${Math.round(ty * 256 - top)}px">`;
        }
      tiles.innerHTML = html;
      const at = (p) => {
        const q = toPx(p.lat, p.lon, z);
        return `left:${Math.round(q.x - left)}px;top:${Math.round(q.y - top)}px`;
      };
      // 見えている範囲（と少し外側）のピンだけ描く
      const inView = (p) => {
        const q = toPx(p.lat, p.lon, z);
        return q.x > left - 40 && q.x < left + W + 40 && q.y > top - 40 && q.y < top + H + 60;
      };
      pins.innerHTML =
        sites
          .map((s, i) => (inView(s) || i === sel ? `<button type="button" class="ns-pin ${i === sel ? "sel" : ""}" data-i="${i}" style="${at(s)}" aria-label="${esc(s.name)}"><span></span></button>` : ""))
          .join("") + `<span class="ns-me" style="${at(me)}" aria-label="${esc(L.here)}"></span>`;
      if (sel >= 0) {
        const s = sites[sel];
        pins.insertAdjacentHTML("beforeend", `<span class="ns-tip" style="${at(s)}">${esc(s.name)}<small>${esc(fmtDist(s.d))}</small></span>`);
      }
    }
    const redraw = () => raf || (raf = requestAnimationFrame(draw));
    function zoomTo(nz) {
      nz = Math.max(MIN_Z, Math.min(MAX_Z, nz));
      if (nz === z) return;
      const ll = toLatLon(c.x, c.y, z);
      z = nz;
      c = toPx(ll.lat, ll.lon, z);
      redraw();
    }
    map.querySelector(".ns-zin").onclick = () => zoomTo(z + 1);
    map.querySelector(".ns-zout").onclick = () => zoomTo(z - 1);
    map.querySelector(".ns-zme").onclick = () => {
      c = toPx(me.lat, me.lon, z);
      redraw();
    };
    // ドラッグで移動（少ししか動いていなければ、ピンのタップとして扱う）
    let drag = null;
    map.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".ns-zoom, .ns-credit")) return;
      drag = { x: e.clientX, y: e.clientY, cx: c.x, cy: c.y, moved: false, pin: e.target.closest(".ns-pin") };
      map.setPointerCapture(e.pointerId);
    });
    map.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 6) return;
      drag.moved = true;
      c = { x: drag.cx - dx, y: drag.cy - dy };
      redraw();
    });
    const end = () => {
      if (drag && !drag.moved && drag.pin) select(Number(drag.pin.dataset.i), false);
      drag = null;
    };
    map.addEventListener("pointerup", end);
    map.addEventListener("pointercancel", () => (drag = null));
    function select(i, center) {
      sel = i;
      if (center && sites[i]) c = toPx(sites[i].lat, sites[i].lon, z);
      redraw();
      box.dispatchEvent(new CustomEvent("ns-select", { detail: i }));
    }
    draw();
    window.addEventListener("resize", redraw);
    // 出す場所を入れかえる（地図の位置と拡大はそのまま）
    // 現在地と出す場所がすべて地図に入るように、まん中と拡大を合わせる（Ver.6.7 のあとで）
    function setSites(list) {
      sites = list;
      sel = -1;
      if (list.length) {
        const pts = [me].concat(list);
        const W = map.clientWidth - 60;
        const H = map.clientHeight - 70;
        let nz = MIN_Z;
        for (let t = 16; t >= MIN_Z; t--) {
          const q = pts.map((p) => toPx(p.lat, p.lon, t));
          const xs = q.map((v) => v.x);
          const ys = q.map((v) => v.y);
          if (Math.max(...xs) - Math.min(...xs) <= W && Math.max(...ys) - Math.min(...ys) <= H) {
            nz = t;
            break;
          }
        }
        z = nz;
        const q = pts.map((p) => toPx(p.lat, p.lon, z));
        const xs = q.map((v) => v.x);
        const ys = q.map((v) => v.y);
        // ピンは先が場所なので、上に少し余白をとる
        c = { x: (Math.max(...xs) + Math.min(...xs)) / 2, y: (Math.max(...ys) + Math.min(...ys)) / 2 - 12 };
      }
      redraw();
    }
    return { select, setSites };
  }

  // L.kinds：[{ id: "area"（避難場所）| "shelter"（避難所）, name, layer? }]、L.hazards：[{ n: 1〜8, name }]（国土地理院の災害の番号）
  function mount(el, L) {
    const hz = L.hazards || [];
    let kind = "area";
    const picked = new Set(L.defaultHazards || []);
    let me = null;
    let map = null;
    let token = 0;
    el.innerHTML = `<p class="ns-lead">${esc(L.lead)}</p>
      <p class="small ns-privacy">${esc(L.privacy)}</p>
      <button type="button" class="btn primary ns-start">${esc(L.button)}</button>
      <div class="ns-body" aria-live="polite"></div>`;
    const body = el.querySelector(".ns-body");
    const btn = el.querySelector(".ns-start");

    // 選ぶところ（避難場所／避難所、避難場所なら災害の種類）・地図・一覧を描く
    function frame() {
      body.innerHTML = `
        <div class="ns-kinds" role="group">${(L.kinds || [])
          .map((k) => `<button type="button" class="ns-kind" data-k="${k.id}" aria-pressed="${k.id === kind}">${esc(k.name)}</button>`)
          .join("")}</div>
        <div class="ns-pick"${kind === "area" ? "" : " hidden"}>
          <p class="ns-pick-lead">${esc(L.pickLead)}</p>
          <div class="ts-hz-btns ns-hz-btns" role="group" aria-label="${esc(L.pickLead)}">${hz
            .map((h) => `<button type="button" class="ts-hz-btn" data-n="${h.n}" aria-pressed="${picked.has(h.n)}"><span>${esc(h.name).replace(/(・|大規模な)/g, "$1<wbr>")}</span></button>`)
            .join("")}</div>
        </div>
        ${kind === "shelter" && L.shelterNote ? `<p class="small ns-kind-note">${esc(L.shelterNote)}</p>` : ""}
        <div class="ns-mapbox"></div>
        <div class="ns-result"></div>
        <p class="small">${esc(L.distNote)}</p>
        <p class="small">${esc(L.dataNote)}</p>
        ${L.portal ? `<p class="small"><a href="${esc(L.portal.url)}" target="_blank" rel="noopener noreferrer">${esc(L.portal.label)}</a></p>` : ""}`;
      body.querySelectorAll(".ns-kind").forEach(
        (b) =>
          (b.onclick = () => {
            if (b.dataset.k === kind) return;
            kind = b.dataset.k;
            frame();
            show();
          })
      );
      body.querySelectorAll(".ns-hz-btns .ts-hz-btn").forEach(
        (b) =>
          (b.onclick = () => {
            const n = Number(b.dataset.n);
            picked.has(n) ? picked.delete(n) : picked.add(n);
            b.setAttribute("aria-pressed", picked.has(n));
            show();
          })
      );
      map = makeMap(body.querySelector(".ns-mapbox"), me, [], L);
      body.querySelector(".ns-mapbox").addEventListener("ns-select", (e) =>
        body.querySelectorAll(".ns-list button").forEach((b) => b.classList.toggle("sel", Number(b.dataset.i) === e.detail))
      );
    }

    // 今の選び方で場所を読みこんで、地図と一覧を入れかえる
    async function show() {
      const out = body.querySelector(".ns-result");
      const my = ++token;
      let layer;
      let keep = null;
      let label;
      if (kind === "shelter") {
        layer = "sih";
        label = L.shelterName;
      } else {
        const ns = hz.filter((h) => picked.has(h.n)).map((h) => h.n);
        if (!ns.length) {
          map.setSites([]);
          out.innerHTML = `<p class="ns-msg">${esc(L.pickNone)}</p>`;
          return;
        }
        layer = `skhb${String(ns[0]).padStart(2, "0")}`;
        keep = (p) => ns.every((n) => Number(p[`disaster${n}`]) === 1);
        label = hz.filter((h) => picked.has(h.n)).map((h) => `「${h.name}」`).join("");
      }
      out.innerHTML = `<p class="ns-msg">${esc(L.loading)}</p>`;
      let sites;
      try {
        sites = await loadSites(me, layer, keep);
      } catch (e) {
        if (my !== token) return;
        map.setSites([]);
        out.innerHTML = `<p class="ns-msg err">${esc(L.netError)}</p>`;
        return;
      }
      if (my !== token) return; // あとから選び直していたら、古い結果は捨てる
      const near = sites.slice(0, L.count || 5);
      map.setSites(near);
      out.innerHTML = near.length
        ? `<p class="ns-list-title">${esc(fill(kind === "shelter" ? L.listTitleShelter : L.listTitle, { hz: label }))}</p><ol class="ns-list">${near
            .map((s, i) => `<li><button type="button" data-i="${i}"><b>${esc(s.name)}</b><span class="ns-d">${esc(fmtDist(s.d))}</span><small>${esc(s.address)}</small></button></li>`)
            .join("")}</ol>`
        : `<p class="ns-msg">${esc(fill(kind === "shelter" ? L.noneShelter : L.none, { hz: label }))}</p>`;
      out.querySelectorAll(".ns-list button").forEach((b) => (b.onclick = () => map.select(Number(b.dataset.i), true)));
    }

    btn.onclick = async () => {
      btn.disabled = true;
      body.innerHTML = `<p class="ns-msg">${esc(L.locating)}</p>`;
      try {
        me = await getPosition();
      } catch (e) {
        btn.disabled = false;
        const msg = e && e.code === 1 ? L.denied : e && e.code === "none" ? L.unsupported : L.failed;
        body.innerHTML = `<p class="ns-msg err">${esc(msg)}</p>`;
        return;
      }
      btn.style.display = "none"; // .btn の display が hidden 属性より強いので、直接消す
      frame();
      show();
    };
  }

  window.NearbyShelters = { mount, _loadSites: loadSites };
})();

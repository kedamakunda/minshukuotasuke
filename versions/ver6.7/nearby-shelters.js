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
  const DATA = "https://cyberjapandata.gsi.go.jp/xyz/{layer}/10/{x}/{y}.geojson";
  const MIN_Z = 12;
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

  // 現在地のまわり（ズーム10のタイル 3×3）の避難場所を読みこむ。データのないタイル（404）は空として扱う
  async function loadSites(pos, layer) {
    const c = toPx(pos.lat, pos.lon, 10);
    const tx = Math.floor(c.x / 256);
    const ty = Math.floor(c.y / 256);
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
    const seen = new Set();
    const out = [];
    res.forEach((r) =>
      ((r && r.features) || []).forEach((f) => {
        if (!f.geometry || f.geometry.type !== "Point") return;
        const [lon, lat] = f.geometry.coordinates;
        const p = f.properties || {};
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
    return { select };
  }

  function mount(el, L) {
    const layer = L.layer || "skhb05";
    el.innerHTML = `<p class="ns-lead">${esc(L.lead)}</p>
      <p class="small ns-privacy">${esc(L.privacy)}</p>
      <button type="button" class="btn primary ns-start">${esc(L.button)}</button>
      <div class="ns-body" aria-live="polite"></div>`;
    const body = el.querySelector(".ns-body");
    const btn = el.querySelector(".ns-start");
    btn.onclick = async () => {
      btn.disabled = true;
      body.innerHTML = `<p class="ns-msg">${esc(L.locating)}</p>`;
      let me;
      try {
        me = await getPosition();
      } catch (e) {
        btn.disabled = false;
        const msg = e && e.code === 1 ? L.denied : e && e.code === "none" ? L.unsupported : L.failed;
        body.innerHTML = `<p class="ns-msg err">${esc(msg)}</p>`;
        return;
      }
      body.innerHTML = `<p class="ns-msg">${esc(L.loading)}</p>`;
      let sites;
      try {
        sites = await loadSites(me, layer);
      } catch (e) {
        btn.disabled = false;
        body.innerHTML = `<p class="ns-msg err">${esc(L.netError)}</p>`;
        return;
      }
      btn.style.display = "none"; // .btn の display が hidden 属性より強いので、直接消す
      const near = sites.slice(0, L.count || 5);
      body.innerHTML = `<div class="ns-mapbox"></div>
        ${
          near.length
            ? `<p class="ns-list-title">${esc(L.listTitle)}</p><ol class="ns-list">${near
                .map((s, i) => `<li><button type="button" data-i="${i}"><b>${esc(s.name)}</b><span class="ns-d">${esc(fmtDist(s.d))}</span><small>${esc(s.address)}</small></button></li>`)
                .join("")}</ol>`
            : `<p class="ns-msg">${esc(L.none)}</p>`
        }
        <p class="small">${esc(L.distNote)}</p>
        <p class="small">${esc(L.dataNote)}</p>
        ${L.portal ? `<p class="small"><a href="${esc(L.portal.url)}" target="_blank" rel="noopener noreferrer">${esc(L.portal.label)}</a></p>` : ""}`;
      const box = body.querySelector(".ns-mapbox");
      const m = makeMap(box, me, sites, L);
      const items = [...body.querySelectorAll(".ns-list button")];
      items.forEach((b) => (b.onclick = () => m.select(Number(b.dataset.i), true)));
      box.addEventListener("ns-select", (e) => items.forEach((b) => b.classList.toggle("sel", Number(b.dataset.i) === e.detail)));
    };
  }

  window.NearbyShelters = { mount, _loadSites: loadSites };
})();

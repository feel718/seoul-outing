// 지금 나가도 될까? — 화면 스크립트
// data/now.json(지금 상태), data/today.json(오늘 곡선), data/places.json(장소)을 읽어 그린다.
(() => {
  const LV = ["여유", "보통", "약간 붐빔", "붐빔"];
  const CATS = ["전체", "공원", "발달상권", "관광특구", "고궁·문화유산", "인구밀집지역"];
  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const lvIdx = l => Math.max(0, LV.indexOf(l));
  const color = l => css(`--l${lvIdx(l)}`);
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtPop = n => n >= 10000 ? `${+(n / 10000).toFixed(n >= 100000 ? 0 : 1)}만` : Math.round(n).toLocaleString("ko-KR");
  const badge = l => `<span class="badge b${lvIdx(l)}">${esc(l)}</span>`;

  let places = {}, now = null, today = null, cat = "전체", map, layers = {}, poly = {};

  async function load() {
    const bust = `?t=${Math.floor(Date.now() / 60000)}`;
    const [p, n, g] = await Promise.all([
      fetch("data/places.json" + bust).then(r => r.json()),
      fetch("data/now.json" + bust).then(r => r.json()),
      fetch("data/places.geojson").then(r => r.json()),
    ]);
    p.forEach(x => (places[x.code] = x));
    now = n;
    initMap(g);
    render();
    const h = location.hash.slice(1);
    if (h && places[h]) openDetail(h);
    fetch("data/today.json" + bust).then(r => r.json()).then(t => { today = t; if (!$("#sheet").hidden) openDetail(current); });
  }

  // ---------- 상단 ----------
  function header() {
    const t = now.collected_at ? new Date(now.collected_at) : null;
    $("#updated").textContent = t ? `· ${t.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })} 기준` : "";
    const ref = now.places.find(x => x.code === "POI009" && x.w) || now.places.find(x => x.w);
    if (!ref) return;
    const w = ref.w, bits = [];
    if (w.temp != null) bits.push(`${w.sky ? esc(w.sky) + " " : ""}${w.temp}°`);
    if (w.ptype && w.ptype !== "없음") bits.push(`${esc(w.ptype)}`);
    if (w.pm25_idx) bits.push(`초미세먼지 ${esc(w.pm25_idx)}`);
    const calm = now.places.filter(x => x.lvl === "여유").length;
    bits.push(`여유 ${calm}곳 / ${now.places.length}곳`);
    $("#wx").innerHTML = bits.map(b => `<span>${b}</span>`).join("");
  }

  // ---------- 지도 ----------
  function initMap(geo) {
    map = L.map("map", { zoomControl: true, attributionControl: true }).setView([37.55, 126.99], 11);
    const dark = matchMedia("(prefers-color-scheme: dark)").matches;
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18, className: dark ? "tiles-dark" : "tiles-light",
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
    const byCode = Object.fromEntries(now.places.map(x => [x.code, x]));
    L.geoJSON(geo, {
      style: f => { const x = byCode[f.properties.code]; const c = x ? color(x.lvl) : css("--axis");
        return { color: c, weight: 1, fillColor: c, fillOpacity: 0.18 }; },
      onEachFeature: (f, lyr) => { poly[f.properties.code] = lyr; lyr.on("click", () => openDetail(f.properties.code)); },
    }).addTo(map);
    for (const x of now.places) {
      const p = places[x.code]; if (!p) continue;
      const m = L.circleMarker([p.lat, p.lng], { radius: 7, weight: 2, color: css("--surface"), fillColor: color(x.lvl), fillOpacity: 1 })
        .bindTooltip(`${esc(p.name)} · ${esc(x.lvl)}`, { direction: "top", offset: [0, -6] })
        .on("click", () => openDetail(x.code)).addTo(map);
      layers[x.code] = m;
    }
  }

  // ---------- 목록 ----------
  function render() {
    header();
    $("#cats").innerHTML = CATS.map(c => `<button role="tab" aria-selected="${c === cat}" data-c="${c}">${c}</button>`).join("");
    const q = $("#q").value.trim();
    let rows = now.places.filter(x => places[x.code] && (cat === "전체" || places[x.code].category === cat)
      && (!q || places[x.code].name.includes(q) || places[x.code].eng.toLowerCase().includes(q.toLowerCase())));
    const s = $("#sort").value;
    const pop = x => (x.min + x.max) / 2;
    rows.sort(s === "score" ? (a, b) => b.score - a.score || lvIdx(a.lvl) - lvIdx(b.lvl) || places[a.code].name.localeCompare(places[b.code].name, "ko")
      : s === "calm" ? (a, b) => lvIdx(a.lvl) - lvIdx(b.lvl) || pop(a) - pop(b)
      : s === "busy" ? (a, b) => lvIdx(b.lvl) - lvIdx(a.lvl) || pop(b) - pop(a)
      : (a, b) => places[a.code].name.localeCompare(places[b.code].name, "ko"));
    $("#count").textContent = `${rows.length}곳`;
    $("#list").innerHTML = rows.map(x => {
      const p = places[x.code];
      const vs = x.vs_usual != null ? ` · 평소보다 <span class="${x.vs_usual > 0 ? "up" : "down"}">${x.vs_usual > 0 ? "+" : ""}${x.vs_usual}%</span>` : "";
      return `<li class="card" tabindex="0" data-code="${x.code}">
        <div><span class="nm">${esc(p.name)}</span> ${badge(x.lvl)}</div>
        <div class="score"><b>${x.score}</b><small>나들이 점수</small></div>
        <div class="meta">${esc(p.category)} · ${fmtPop(x.min)}~${fmtPop(x.max)}명${vs} · ${bestText(x)}</div>
      </li>`;
    }).join("");
  }

  function bestText(x) {
    if (!x.best) return "예측 없음";
    if (x.best.when === "now") return "지금이 제일 한가해요";
    if (x.best.when === "late") return "오늘은 늦었어요";
    return `${x.best.when}쯤 ${esc(x.best.lvl)}`;
  }

  // ---------- 상세 ----------
  let current = null;
  function openDetail(code) {
    const x = now.places.find(y => y.code === code), p = places[code];
    if (!x || !p) return;
    current = code;
    history.replaceState(null, "", `#${code}`);
    Object.values(poly).forEach(l => l.setStyle({ weight: 1 }));
    if (poly[code]) poly[code].setStyle({ weight: 3 });
    map.flyTo([p.lat, p.lng], Math.max(map.getZoom(), 13), { duration: 0.6 });

    const w = x.w || {};
    const ages = ["10", "20", "30", "40", "50", "60", "70"];
    const amax = Math.max(...ages.map(a => x.age[a] || 0), 1);
    const vs = x.vs_usual != null
      ? `<p>평소 같은 요일·시간보다 <b class="${x.vs_usual > 0 ? "up" : "down"}">${x.vs_usual > 0 ? "+" : ""}${x.vs_usual}%</b></p>`
      : `<p class="muted">평소 대비는 기록이 7일 쌓이면 보여드려요 (지금 ${now.usual_days}일).</p>`;
    const alts = (x.alts || []).map(c => { const y = now.places.find(z => z.code === c);
      return `<button data-code="${c}">${esc(places[c].name)} · ${esc(y.lvl)}</button>`; }).join("");
    const ev = (x.events || []).map(e => `<li>${e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.name)}</a>` : esc(e.name)} <span class="muted">${esc(e.period || "")}</span></li>`).join("");

    $("#detail").innerHTML = `
      <h2 id="d-name">${esc(p.name)}</h2>
      <div class="muted">${esc(p.category)} · ${esc(x.ptime)} 기준</div>
      <div class="big">${badge(x.lvl)} <b>${fmtPop(x.min)}~${fmtPop(x.max)}명</b> <span class="muted">나들이 점수 ${x.score}</span></div>
      <div class="reco">${x.best?.when === "late" ? "오늘 남은 낮 시간이 없어요. 내일 다시 확인해 주세요." : x.best ? (x.best.when === "now" ? "<b>지금 가세요.</b> 앞으로 12시간 중 지금이 제일 한가해요." : `<b>${x.best.when}쯤</b> 가면 ${badge(x.best.lvl)} 예상이에요.`) : "예측 정보가 없어요."}</div>
      ${vs}
      <h3>오늘 인구 흐름 <span class="muted">실선은 실측, 점선은 서울시 예측</span></h3>
      <div id="chart"></div>
      <h3>날씨·공기</h3>
      <div class="grid2">
        <div class="kv"><small>기온</small>${w.temp ?? "-"}° <span class="muted">(${w.tmin ?? "-"}~${w.tmax ?? "-"})</span></div>
        <div class="kv"><small>하늘·강수</small>${esc(w.sky || "-")} · ${esc(w.ptype || "-")}</div>
        <div class="kv"><small>초미세먼지</small>${esc(w.pm25_idx || "-")} ${w.pm25 != null ? `(${w.pm25}㎍/㎥)` : ""}</div>
        <div class="kv"><small>해 지는 시간</small>${esc(w.sunset || "-")}</div>
      </div>
      <h3>지금 여기 있는 사람</h3>
      <div class="ages">${ages.map(a => `<div><span>${a === "70" ? "70대+" : a + "대"}</span><i style="width:${(x.age[a] || 0) / amax * 100}%"></i><span class="muted">${x.age[a] ?? "-"}%</span></div>`).join("")}</div>
      <p class="muted">이 지역 거주자 ${x.resident ?? "-"}% · 남성 ${x.male ?? "-"}%</p>
      <h3>가는 길</h3>
      <div class="grid2">
        <div class="kv"><small>주변 도로</small>${esc(x.road?.idx || "-")} ${x.road?.spd ? `(${x.road.spd}km/h)` : ""}</div>
        <div class="kv"><small>따릉이 남은 자전거</small>${x.bike ? `${x.bike.bikes}대 / ${x.bike.spots}곳` : "-"}</div>
        <div class="kv"><small>최근 30분 지하철 하차</small>${x.subway30 != null ? `약 ${fmtPop(x.subway30)}명` : "-"}</div>
        <div class="kv"><small>상권 결제</small>${esc(x.cm?.lvl || "-")}</div>
      </div>
      ${ev ? `<h3>주변 행사</h3><ul class="events">${ev}</ul>` : ""}
      ${alts ? `<h3>같은 종류인데 지금 덜 붐비는 곳</h3><div class="alts">${alts}</div>` : ""}
    `;
    $("#sheet").hidden = false;
    $("#detail").querySelectorAll(".alts button").forEach(b => b.onclick = () => openDetail(b.dataset.code));
    drawChart(x);
  }

  // ---------- 차트: 오늘 실측(실선) + 앞으로 12시간 예측(점선, 범위 띠) ----------
  function drawChart(x) {
    const el = $("#chart");
    const obs = (today?.series?.[x.code] || []).map(([t, v, l]) => ({ t: hm(t), v, l }));
    const base = new Date(x.ptime.replace(" ", "T") + ":00+09:00");
    const nowH = base.getHours() + base.getMinutes() / 60;
    const fc = (x.fcst || []).map(([t, l, a, b]) => {
      const d = new Date(t.replace(" ", "T") + ":00+09:00");
      return { t: (d - base) / 3.6e6 + nowH, v: (a + b) / 2, a, b, l, label: t.slice(11, 16) };
    });
    if (!obs.length) obs.push({ t: nowH, v: (x.min + x.max) / 2, l: lvIdx(x.lvl) });
    const W = 400, H = 190, m = { l: 36, r: 10, t: 10, b: 24 };
    const t0 = Math.min(0, ...obs.map(o => o.t)), t1 = Math.max(nowH + 1, ...fc.map(f => f.t));
    const vmax = Math.max(...obs.map(o => o.v), ...fc.map(f => f.b), 1) * 1.08;
    const X = t => m.l + (t - t0) / (t1 - t0) * (W - m.l - m.r), Y = v => H - m.b - v / vmax * (H - m.t - m.b);
    const ticksY = niceTicks(vmax), ticksX = [];
    for (let h = Math.ceil(t0 / 6) * 6; h <= t1; h += 6) ticksX.push(h);
    const line = pts => pts.map((p, i) => `${i ? "L" : "M"}${X(p.t).toFixed(1)} ${Y(p.v).toFixed(1)}`).join("");
    const band = fc.length ? `M${fc.map(f => `${X(f.t).toFixed(1)} ${Y(f.b).toFixed(1)}`).join("L")}L${fc.slice().reverse().map(f => `${X(f.t).toFixed(1)} ${Y(f.a).toFixed(1)}`).join("L")}Z` : "";
    const last = obs[obs.length - 1];
    const fcLine = fc.length ? [{ t: last.t, v: last.v }, ...fc] : [];
    el.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(places[x.code].name)} 오늘 인구 흐름">
      ${ticksY.map(v => `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--grid)"/><text x="${m.l - 6}" y="${Y(v) + 4}" text-anchor="end">${v ? fmtPop(v) : "0"}</text>`).join("")}
      ${ticksX.map(h => `<text x="${X(h)}" y="${H - 6}" text-anchor="middle">${String(((h % 24) + 24) % 24).padStart(2, "0")}시</text>`).join("")}
      <line x1="${X(nowH)}" x2="${X(nowH)}" y1="${m.t}" y2="${H - m.b}" stroke="var(--axis)" stroke-dasharray="3 3"/>
      <text x="${X(nowH) + 4}" y="${m.t + 10}" style="fill:var(--ink)">지금</text>
      ${band ? `<path d="${band}" fill="var(--accent)" fill-opacity=".12"/>` : ""}
      ${fcLine.length ? `<path d="${line(fcLine)}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-dasharray="5 4"/>` : ""}
      <path d="${line(obs)}" fill="none" stroke="var(--accent)" stroke-width="2"/>
      ${fc.map(f => `<circle cx="${X(f.t)}" cy="${Y(f.v)}" r="4" fill="${color(f.l)}" stroke="var(--surface)" stroke-width="2"/>`).join("")}
      <circle cx="${X(last.t)}" cy="${Y(last.v)}" r="5" fill="${color(x.lvl)}" stroke="var(--surface)" stroke-width="2"/>
      <rect id="hit" x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="transparent"/>
    </svg>`;
    const pts = [...obs.map(o => ({ ...o, kind: "실측", lab: lab(o.t), lv: LV[o.l] })), ...fc.map(f => ({ ...f, kind: "예측", lab: f.label, lv: f.l }))];
    const svg = el.querySelector("svg"), tip = $("#tip");
    const move = e => {
      const r = svg.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * W;
      let best = pts[0];
      for (const p of pts) if (Math.abs(X(p.t) - px) < Math.abs(X(best.t) - px)) best = p;
      tip.hidden = false;
      tip.innerHTML = `${best.lab} ${best.kind} · ${best.kind === "예측" ? `${fmtPop(best.a)}~${fmtPop(best.b)}` : "약 " + fmtPop(best.v)}명${best.lv ? " · " + esc(best.lv) : ""}`;
      tip.style.left = Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 8) + "px";
      tip.style.top = e.clientY - 34 + "px";
    };
    svg.addEventListener("pointermove", move);
    svg.addEventListener("pointerleave", () => (tip.hidden = true));
  }
  const hm = s => +s.slice(0, 2) + +s.slice(3, 5) / 60;
  const lab = t => `${String(Math.floor(t)).padStart(2, "0")}:${String(Math.round((t % 1) * 60)).padStart(2, "0")}`;
  function niceTicks(max) {
    const step0 = max / 4, mag = 10 ** Math.floor(Math.log10(step0));
    const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(s => s >= step0);
    const out = []; for (let v = 0; v <= max; v += step) out.push(v); return out;
  }

  // ---------- 이벤트 ----------
  $("#cats").addEventListener("click", e => { const c = e.target.dataset.c; if (c) { cat = c; render(); } });
  $("#q").addEventListener("input", render);
  $("#sort").addEventListener("change", render);
  $("#list").addEventListener("click", e => { const li = e.target.closest(".card"); if (li) openDetail(li.dataset.code); });
  $("#list").addEventListener("keydown", e => { if (e.key === "Enter") { const li = e.target.closest(".card"); if (li) openDetail(li.dataset.code); } });
  $("#close").onclick = () => { $("#sheet").hidden = true; history.replaceState(null, "", location.pathname); };
  document.addEventListener("keydown", e => { if (e.key === "Escape") $("#close").click(); });

  load().catch(err => { $("#list").innerHTML = `<li class="card">데이터를 불러오지 못했어요. 잠시 뒤 새로고침해 주세요.</li>`; console.error(err); });
  setInterval(() => load().catch(() => {}), 10 * 60 * 1000);
})();

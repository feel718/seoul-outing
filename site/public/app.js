// 서울 나들이 타이밍 — 화면 스크립트
// data/now.json(지금 상태), data/today.json(오늘 곡선), data/places.json(장소)을 읽어 네 화면을 그린다.
(() => {
  const LV = ["여유", "보통", "약간 붐빔", "붐빔"];
  const SHORT = ["여유", "보통", "약간", "붐빔"];
  const CATS = ["전체", "공원", "고궁·문화유산", "관광특구", "발달상권", "인구밀집지역"];
  const ICON = {
    "공원": '<svg viewBox="0 0 24 24"><path d="M12 2 6 11h3l-4 6h6v5h2v-5h6l-4-6h3z"/></svg>',
    "고궁·문화유산": '<svg viewBox="0 0 24 24"><path d="M12 3 2 8h20zM4 10h16v2H4zm1 3h2v6H5zm4 0h2v6H9zm4 0h2v6h-2zm4 0h2v6h-2zM3 20h18v2H3z"/></svg>',
    "관광특구": '<svg viewBox="0 0 24 24"><path d="M9 4 7.2 6H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-3.2L15 4zm3 4.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9z"/></svg>',
    "발달상권": '<svg viewBox="0 0 24 24"><path d="M7 7V6a5 5 0 0 1 10 0v1h3l-1 15H5L4 7zm2 0h6V6a3 3 0 0 0-6 0z"/></svg>',
    "인구밀집지역": '<svg viewBox="0 0 24 24"><path d="M8 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zm8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8 13c-3 0-7 1.5-7 4.5V20h14v-2.5C15 14.5 11 13 8 13zm8 0c-.6 0-1.2 0-1.8.1 1.6 1 2.8 2.5 2.8 4.4V20h6v-2.5c0-3-4-4.5-7-4.5z"/></svg>',
  };
  const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const lvIdx = l => Math.max(0, LV.indexOf(l));
  const color = l => css(`--l${lvIdx(l)}`);
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtPop = n => n >= 10000 ? `${+(n / 10000).toFixed(n >= 100000 ? 0 : 1)}만` : Math.round(n).toLocaleString("ko-KR");
  const badge = l => `<span class="badge b${lvIdx(l)}">${esc(l)}</span>`;
  const mid = x => (x.min + x.max) / 2;
  // 데이터는 10분마다 GitHub Pages에 올라간다. 다른 주소(예: pages.dev)에 화면만 올려도 같은 데이터를 읽게 한다
  const DATA = location.hostname.endsWith("github.io") || location.hostname === "localhost" ? "data/" : "https://feel718.github.io/seoul-outing/data/";

  let places = {}, now = null, today = null, cat = "전체", ttCat = "공원", map, base = {}, markers = {}, poly = {}, current = null;

  async function load() {
    const bust = `?t=${Math.floor(Date.now() / 60000)}`;
    const [p, n] = await Promise.all([
      fetch(DATA + "places.json" + bust).then(r => r.json()),
      fetch(DATA + "now.json" + bust).then(r => r.json()),
    ]);
    p.forEach(x => (places[x.code] = x));
    now = n;
    now.places = now.places.filter(x => places[x.code]);
    if (!map) await initMap();
    paintMap();
    renderAll();
    fetch(DATA + "today.json" + bust).then(r => r.json()).then(t => { today = t; if (current) openDetail(current, false); });
  }

  // ---------- 라우팅: #/now, #/timetable, #/insight, #/about, #/place/POI068 ----------
  function route() {
    const h = location.hash.replace(/^#\/?/, "") || "now";
    const [page, arg] = h.split("/");
    const name = ["now", "timetable", "insight", "about"].includes(page) ? page : "now";
    document.querySelectorAll(".page").forEach(s => (s.hidden = s.id !== `page-${name}`));
    document.querySelectorAll("[data-route]").forEach(a => a.classList.toggle("on", a.dataset.route === name));
    if (name === "now" && map) setTimeout(() => map.invalidateSize(), 50);
    if (page === "place" && arg && now) { document.getElementById("page-now").hidden = false; openDetail(arg, true); }
    else if (page !== "place") closeDetail(false);
  }
  addEventListener("hashchange", route);

  function renderAll() {
    renderHero();
    renderList();
    renderTimetable();
    renderInsight();
    route();
  }

  // ---------- 첫 화면 ----------
  function renderHero() {
    const t = now.collected_at ? new Date(now.collected_at) : new Date();
    const when = t.toLocaleString("ko-KR", { month: "long", day: "numeric", weekday: "short", hour: "numeric", minute: "2-digit" });
    $("#updated").textContent = `${t.toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" })} 기준`;
    $("#hero-date").textContent = `${when} 기준`;
    const cnt = [0, 0, 0, 0]; now.places.forEach(x => cnt[lvIdx(x.lvl)]++);
    const busiest = now.places.slice().sort((a, b) => lvIdx(b.lvl) - lvIdx(a.lvl) || mid(b) - mid(a))[0];
    $("#hero-title").innerHTML = `지금 서울, 여유로운 곳 <em>${cnt[0]}곳</em>`;
    $("#hero-sub").textContent = `121곳 중 붐빔 ${cnt[3]}곳, 약간 붐빔 ${cnt[2]}곳. 가장 붐비는 곳은 ${places[busiest.code].name}이에요.`;
    const ref = now.places.find(x => x.code === "POI009" && x.w) || now.places.find(x => x.w);
    const bits = [];
    if (ref?.w) {
      const w = ref.w;
      if (w.temp != null) bits.push(`${w.sky ? esc(w.sky) + " · " : ""}${w.temp}°`);
      if (w.ptype && w.ptype !== "없음") bits.push(esc(w.ptype));
      if (w.pm25_idx) bits.push(`초미세먼지 ${esc(w.pm25_idx)}`);
      if (w.sunset) bits.push(`해 지는 시간 ${esc(w.sunset)}`);
    }
    $("#wx").innerHTML = bits.map(b => `<span>${b}</span>`).join("");
    const outdoor = ["공원", "고궁·문화유산", "관광특구", "발달상권"];
    const picks = now.places.filter(x => outdoor.includes(places[x.code].category) && mid(x) >= 1000)
      .sort((a, b) => b.score - a.score || mid(b) - mid(a)).filter((x, i, arr) =>
        arr.findIndex(y => places[y.code].category === places[x.code].category) === i).slice(0, 3);
    $("#picks").innerHTML = picks.map((x, i) => `<div class="pick" tabindex="0" data-code="${x.code}">
      <span class="rank">지금 가기 좋은 ${esc(places[x.code].category)}</span>
      <span class="nm">${esc(places[x.code].name)}</span>
      <span>${badge(x.lvl)} <b>${x.score}</b><span class="muted">점</span></span>
      <span class="why">${bestText(x)}</span></div>`).join("");
  }

  // ---------- 지도 ----------
  async function initMap() {
    map = L.map("map", { zoomControl: true }).setView([37.555, 126.99], 11);
    // 브이월드(국토교통부) 배경지도: 한글 지명. 키는 feel718.github.io 도메인에만 묶여 있다.
    const VW = "D9DC0B73-5F93-4D99-8F9E-60FC2FD41A81";
    const vw = (layer, ext, extra = {}) => L.tileLayer(`https://api.vworld.kr/req/wmts/1.0.0/${VW}/${layer}/{z}/{y}/{x}.${ext}`,
      { minZoom: 6, maxZoom: 19, attribution: '&copy; <a href="https://www.vworld.kr" target="_blank" rel="noopener">브이월드</a>', ...extra });
    const fallback = {
      street: () => L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }),
      satellite: () => L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
        maxZoom: 19, attribution: "Imagery &copy; Esri" }),
    };
    base.street = vw("Base", "png");
    base.satellite = L.layerGroup([vw("Satellite", "jpeg"), vw("Hybrid", "png")]);
    // 브이월드가 막히거나 느리면(오류 타일이 계속 나면) OSM·Esri로 바꿔 끼운다
    for (const k of ["street", "satellite"]) {
      let errs = 0;
      const onErr = () => { if (++errs === 6) { const on = map.hasLayer(base[k]); map.removeLayer(base[k]); base[k] = fallback[k](); if (on) base[k].addTo(map); } };
      (base[k].getLayers ? base[k].getLayers() : [base[k]]).forEach(l => l.on("tileerror", onErr));
    }
    const saved = localStorage.getItem("basemap") === "satellite" ? "satellite" : "street";
    setBase(saved);
    document.querySelectorAll(".basemap button").forEach(b => (b.onclick = () => setBase(b.dataset.base)));
    const geo = await fetch(DATA + "places.geojson").then(r => r.json());
    L.geoJSON(geo, {
      onEachFeature: (f, lyr) => { poly[f.properties.code] = lyr; lyr.on("click", () => go(f.properties.code)); },
    }).addTo(map);
    for (const code in places) {
      const p = places[code];
      markers[code] = L.circleMarker([p.lat, p.lng], { radius: 8, weight: 2.5, color: "#ffffff", fillOpacity: 1 })
        .on("click", () => go(code)).addTo(map);
    }
  }
  function setBase(k) {
    Object.values(base).forEach(l => map.removeLayer(l));
    base[k].addTo(map);
    Object.values(base).forEach(l => l.bringToBack?.());
    document.querySelectorAll(".basemap button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.base === k)));
    localStorage.setItem("basemap", k);
  }
  function paintMap() {
    const by = Object.fromEntries(now.places.map(x => [x.code, x]));
    for (const code in markers) {
      const x = by[code], c = x ? color(x.lvl) : "#9aa7ba";
      markers[code].setStyle({ fillColor: c }).bindTooltip(`${esc(places[code].name)} · ${x ? esc(x.lvl) : "정보 없음"}`, { direction: "top", offset: [0, -8] });
      poly[code]?.setStyle({ color: c, weight: code === current ? 3 : 1.5, fillColor: c, fillOpacity: 0.22 });
    }
  }

  // ---------- 목록 ----------
  function chipHtml(list, sel) {
    return list.map(c => `<button role="tab" aria-selected="${c === sel}" data-c="${c}">${ICON[c] || ""}${c}</button>`).join("");
  }
  function renderList() {
    $("#cats").innerHTML = chipHtml(CATS, cat);
    const q = $("#q").value.trim().toLowerCase();
    let rows = now.places.filter(x => (cat === "전체" || places[x.code].category === cat)
      && (!q || places[x.code].name.toLowerCase().includes(q) || places[x.code].eng.toLowerCase().includes(q)));
    const s = $("#sort").value;
    rows.sort(s === "score" ? (a, b) => b.score - a.score || lvIdx(a.lvl) - lvIdx(b.lvl) || places[a.code].name.localeCompare(places[b.code].name, "ko")
      : s === "calm" ? (a, b) => lvIdx(a.lvl) - lvIdx(b.lvl) || mid(a) - mid(b)
      : s === "busy" ? (a, b) => lvIdx(b.lvl) - lvIdx(a.lvl) || mid(b) - mid(a)
      : (a, b) => places[a.code].name.localeCompare(places[b.code].name, "ko"));
    $("#count").textContent = `${rows.length}곳`;
    $("#list").innerHTML = rows.map(x => {
      const p = places[x.code];
      const vs = x.vs_usual != null ? ` · 평소보다 <span class="${x.vs_usual > 0 ? "up" : "down"}">${x.vs_usual > 0 ? "+" : ""}${x.vs_usual}%</span>` : "";
      return `<li class="card" tabindex="0" data-code="${x.code}">
        <span class="ic">${ICON[p.category] || ""}</span>
        <div><span class="nm">${esc(p.name)}</span> ${badge(x.lvl)}</div>
        <div class="score"><b>${x.score}</b><small>나들이 점수</small></div>
        <div class="meta">${fmtPop(x.min)}~${fmtPop(x.max)}명${vs} · ${bestText(x)}</div>
      </li>`;
    }).join("") || `<li class="muted">찾는 장소가 없어요.</li>`;
  }
  function bestText(x) {
    if (!x.best) return "예측 없음";
    if (x.best.when === "now") return "지금이 제일 한가해요";
    if (x.best.when === "late") return "오늘 낮 시간은 끝났어요";
    return `${x.best.when}쯤 ${esc(x.best.lvl)}`;
  }

  // ---------- 시간표 ----------
  function renderTimetable() {
    $("#tt-cats").innerHTML = chipHtml(CATS.slice(1), ttCat);
    const rows = now.places.filter(x => places[x.code].category === ttCat)
      .sort((a, b) => places[a.code].name.localeCompare(places[b.code].name, "ko"));
    const hours = (rows.find(r => r.fcst?.length)?.fcst || []).map(f => f[0]);
    const head = `<tr><th class="pl">장소</th><th>지금</th>${hours.map(h => `<th>${+h.slice(11, 13)}시</th>`).join("")}</tr>`;
    const body = rows.map(x => {
      const fc = Object.fromEntries((x.fcst || []).map(f => [f[0], f]));
      const bestT = x.best && x.best.when !== "now" && x.best.when !== "late" ? x.best.when : null;
      return `<tr><th class="pl" data-code="${x.code}" title="${esc(places[x.code].name)}">${esc(places[x.code].name)}</th>
        <td class="c${lvIdx(x.lvl)}${x.best?.when === "now" ? " best" : ""}" title="지금 ${esc(x.lvl)}">${SHORT[lvIdx(x.lvl)]}</td>
        ${hours.map(h => { const f = fc[h]; if (!f) return "<td></td>";
          return `<td class="c${lvIdx(f[1])}${bestT === h.slice(11, 16) ? " best" : ""}" title="${h.slice(11, 16)} ${esc(f[1])} · ${fmtPop(f[2])}~${fmtPop(f[3])}명">${SHORT[lvIdx(f[1])]}</td>`; }).join("")}</tr>`;
    }).join("");
    $("#tt").innerHTML = head + body;
  }

  // ---------- 인사이트 ----------
  function renderInsight() {
    const P = now.places;
    const cards = [];
    // 1) 분류별 혼잡 구성
    const cats = CATS.slice(1).map(c => { const r = P.filter(x => places[x.code].category === c); const n = [0, 0, 0, 0]; r.forEach(x => n[lvIdx(x.lvl)]++); return { c, n, t: r.length }; });
    cards.push(`<div class="icard"><h2>분류별로 보면</h2><p class="lead">지금 각 분류에서 붐비는 곳이 얼마나 되는지예요.</p>
      <div class="stack">${cats.map(r => `<div class="srow"><span>${r.c} <span class="muted">${r.t}</span></span>
        <div class="sbar">${r.n.map((k, i) => k ? `<i class="l${i}" style="flex:${k}" title="${LV[i]} ${k}곳"></i>` : "").join("")}</div></div>`).join("")}</div>
      <div class="legend"><span><i class="dot l0"></i>여유</span><span><i class="dot l1"></i>보통</span><span><i class="dot l2"></i>약간 붐빔</span><span><i class="dot l3"></i>붐빔</span></div></div>`);
    // 2) 사람이 가장 많은 곳
    const top = P.slice().sort((a, b) => mid(b) - mid(a)).slice(0, 10), tmax = mid(top[0]);
    cards.push(`<div class="icard"><h2>지금 사람이 가장 많은 곳</h2><p class="lead">인구 추정 범위의 가운데 값이에요. 막대 색은 혼잡도예요.</p>
      <div class="bars">${top.map(x => `<div class="bar" data-code="${x.code}"><span>${esc(places[x.code].name)}</span><i style="width:${mid(x) / tmax * 100}%;background:${color(x.lvl)}"></i><span>${fmtPop(mid(x))}명</span></div>`).join("")}</div></div>`);
    // 3) 앞으로 12시간, 붐비는 곳 수
    const hrs = {}; P.forEach(x => (x.fcst || []).forEach(f => { hrs[f[0]] ??= 0; if (lvIdx(f[1]) >= 2) hrs[f[0]]++; }));
    const hk = Object.keys(hrs).sort(), hmax = Math.max(1, ...Object.values(hrs));
    const peak = hk.reduce((a, b) => (hrs[b] > hrs[a] ? b : a), hk[0]);
    cards.push(`<div class="icard"><h2>오늘 서울이 가장 붐빌 시간</h2><p class="lead">서울시 예측에서 '약간 붐빔' 이상인 곳의 수예요.${peak ? ` <b>${+peak.slice(11, 13)}시</b>에 ${hrs[peak]}곳으로 가장 많아요.` : ""}</p>
      <div class="bars">${hk.map(h => `<div class="bar"><span>${+h.slice(11, 13)}시</span><i style="width:${hrs[h] / hmax * 100}%;background:${h === peak ? "var(--l2)" : "var(--brand)"}"></i><span>${hrs[h]}곳</span></div>`).join("")}</div></div>`);
    // 4) 2030이 많은 곳
    const young = P.filter(x => mid(x) >= 3000).map(x => ({ x, v: (x.age["20"] || 0) + (x.age["30"] || 0) })).sort((a, b) => b.v - a.v).slice(0, 8);
    cards.push(`<div class="icard"><h2>20·30대가 많이 모인 곳</h2><p class="lead">지금 있는 사람 중 20·30대 비율이에요. 3천 명 이상인 곳만 봤어요.</p>
      <div class="bars">${young.map(({ x, v }) => `<div class="bar" data-code="${x.code}"><span>${esc(places[x.code].name)}</span><i style="width:${v}%;background:var(--brand)"></i><span>${v.toFixed(0)}%</span></div>`).join("")}</div></div>`);
    // 5) 외부 방문객이 많은 곳
    const visit = P.filter(x => x.resident != null && mid(x) >= 3000).map(x => ({ x, v: 100 - x.resident })).sort((a, b) => b.v - a.v).slice(0, 8);
    cards.push(`<div class="icard"><h2>멀리서 찾아온 사람이 많은 곳</h2><p class="lead">그 동네에 살지 않는 방문객 비율이에요.</p>
      <div class="bars">${visit.map(({ x, v }) => `<div class="bar" data-code="${x.code}"><span>${esc(places[x.code].name)}</span><i style="width:${v}%;background:var(--leaf)"></i><span>${v.toFixed(0)}%</span></div>`).join("")}</div></div>`);
    // 6) 수집 현황
    const left = Math.max(0, 7 - (now.usual_days || 0));
    cards.push(`<div class="icard"><h2>기록 쌓는 중</h2><p class="lead">서울시는 지난 기록을 남겨주지 않아서 10분마다 직접 모으고 있어요.</p>
      <div class="stat">${now.usual_days || 0}일째</div>
      <p class="muted">${left ? `${left}일 더 쌓이면 '평소보다 몇 % 많은지'가 켜져요.` : "평소 대비가 켜졌어요."}</p></div>`);
    $("#insight").innerHTML = cards.join("");
  }

  // ---------- 상세 ----------
  function go(code) { location.hash = `#/place/${code}`; }
  function closeDetail(push = true) {
    if ($("#sheet").hidden) return;
    $("#sheet").hidden = true; current = null; if (map) paintMap();
    if (push && location.hash.startsWith("#/place")) history.replaceState(null, "", "#/now");
  }
  function openDetail(code, fly = true) {
    const x = now.places.find(y => y.code === code), p = places[code];
    if (!x || !p) return;
    current = code;
    paintMap();
    if (fly) map.flyTo([p.lat, p.lng], Math.max(map.getZoom(), 14), { duration: 0.6 });

    const w = x.w || {};
    const ages = ["10", "20", "30", "40", "50", "60", "70"];
    const amax = Math.max(...ages.map(a => x.age[a] || 0), 1);
    const vs = x.vs_usual != null
      ? `<p>평소 같은 요일·시간보다 <b class="${x.vs_usual > 0 ? "up" : "down"}">${x.vs_usual > 0 ? "+" : ""}${x.vs_usual}%</b></p>`
      : `<p class="muted">평소 대비는 기록이 7일 쌓이면 보여드려요 (지금 ${now.usual_days}일).</p>`;
    const alts = (x.alts || []).map(c => { const y = now.places.find(z => z.code === c);
      return y ? `<button data-code="${c}">${esc(places[c].name)} · ${esc(y.lvl)}</button>` : ""; }).join("");
    const ev = (x.events || []).map(e => `<li>${e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.name)}</a>` : esc(e.name)} <span class="muted">${esc(e.period || "")}</span></li>`).join("");
    const reco = x.best?.when === "late" ? "오늘 남은 낮 시간이 없어요. 내일 다시 확인해 주세요."
      : !x.best ? "예측 정보가 없어요."
      : x.best.when === "now" ? "<b>지금 가세요.</b> 오늘 남은 시간 중 지금이 제일 한가해요."
      : `<b>${x.best.when}쯤</b> 가면 ${badge(x.best.lvl)} 예상이에요.`;

    $("#detail").innerHTML = `
      <div class="muted">${ICON[p.category] ? `<span class="ic" style="display:inline-grid;width:24px;height:24px;border-radius:7px;vertical-align:-6px;margin-right:6px">${ICON[p.category]}</span>` : ""}${esc(p.category)} · ${esc(x.ptime)} 기준</div>
      <h2 id="d-name">${esc(p.name)}</h2>
      <div class="big">${badge(x.lvl)} <b>${fmtPop(x.min)}~${fmtPop(x.max)}명</b> <span class="muted">나들이 점수 ${x.score}</span></div>
      <div class="reco">${reco}</div>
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
      <p class="muted">이 동네 주민 ${x.resident ?? "-"}% · 남성 ${x.male ?? "-"}%</p>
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
    $("#sheet").scrollTop = 0;
    $("#detail").querySelectorAll(".alts button").forEach(b => (b.onclick = () => go(b.dataset.code)));
    drawChart(x);
  }

  // ---------- 차트: 오늘 실측(실선) + 앞으로 12시간 예측(점선, 범위 띠) ----------
  function drawChart(x) {
    const el = $("#chart");
    const obs = (today?.series?.[x.code] || []).map(([t, v, l]) => ({ t: hm(t), v, l }));
    const baseT = new Date(x.ptime.replace(" ", "T") + ":00+09:00");
    const nowH = baseT.getHours() + baseT.getMinutes() / 60;
    const fc = (x.fcst || []).map(([t, l, a, b]) => {
      const d = new Date(t.replace(" ", "T") + ":00+09:00");
      return { t: (d - baseT) / 3.6e6 + nowH, v: (a + b) / 2, a, b, l, label: t.slice(11, 16) };
    });
    if (!obs.length) obs.push({ t: nowH, v: mid(x), l: lvIdx(x.lvl) });
    const W = 400, H = 190, m = { l: 40, r: 10, t: 12, b: 24 };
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
      <text x="${X(nowH) + 4}" y="${m.t + 8}" style="fill:var(--ink)">지금</text>
      ${band ? `<path d="${band}" fill="var(--accent)" fill-opacity=".12"/>` : ""}
      ${fcLine.length ? `<path d="${line(fcLine)}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-dasharray="5 4"/>` : ""}
      <path d="${line(obs)}" fill="none" stroke="var(--accent)" stroke-width="2"/>
      ${fc.map(f => `<circle cx="${X(f.t)}" cy="${Y(f.v)}" r="4" fill="${color(f.l)}" stroke="var(--surface)" stroke-width="2"/>`).join("")}
      <circle cx="${X(last.t)}" cy="${Y(last.v)}" r="5" fill="${color(x.lvl)}" stroke="var(--surface)" stroke-width="2"/>
      <rect x="${m.l}" y="${m.t}" width="${W - m.l - m.r}" height="${H - m.t - m.b}" fill="transparent"/>
    </svg>`;
    const pts = [...obs.map(o => ({ ...o, kind: "실측", lab: lab(o.t), lv: LV[o.l] })), ...fc.map(f => ({ ...f, kind: "예측", lab: f.label, lv: f.l }))];
    const svg = el.querySelector("svg"), tip = $("#tip");
    svg.addEventListener("pointermove", e => {
      const r = svg.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * W;
      let best = pts[0];
      for (const p of pts) if (Math.abs(X(p.t) - px) < Math.abs(X(best.t) - px)) best = p;
      tip.hidden = false;
      tip.innerHTML = `${best.lab} ${best.kind} · ${best.kind === "예측" ? `${fmtPop(best.a)}~${fmtPop(best.b)}` : "약 " + fmtPop(best.v)}명${best.lv ? " · " + esc(best.lv) : ""}`;
      tip.style.left = Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 8) + "px";
      tip.style.top = e.clientY - 34 + "px";
    });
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
  $("#cats").addEventListener("click", e => { const b = e.target.closest("button"); if (b) { cat = b.dataset.c; renderList(); } });
  $("#tt-cats").addEventListener("click", e => { const b = e.target.closest("button"); if (b) { ttCat = b.dataset.c; renderTimetable(); } });
  $("#q").addEventListener("input", renderList);
  $("#sort").addEventListener("change", renderList);
  const openFrom = e => { const el = e.target.closest("[data-code]"); if (el) go(el.dataset.code); };
  ["#list", "#picks", "#tt", "#insight"].forEach(s => $(s).addEventListener("click", openFrom));
  ["#list", "#picks"].forEach(s => $(s).addEventListener("keydown", e => { if (e.key === "Enter") openFrom(e); }));
  $("#close").onclick = () => closeDetail();
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeDetail(); });

  load().catch(err => { $("#hero-title").textContent = "데이터를 불러오지 못했어요. 잠시 뒤 새로고침해 주세요."; console.error(err); });
  setInterval(() => load().catch(() => {}), 10 * 60 * 1000);
})();

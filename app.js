/* Limmys swim vest returns dashboards. Reads a private Google Sheet with the viewer's own sign-in. No data in this repo. */
(() => {
"use strict";
const C = window.DASH_CONFIG;
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const pct = (a, b) => (b ? Math.round(1000 * a / b) / 10 : null);
const fmt = n => (n == null || n === "" || isNaN(n) ? "–" : Number(n).toLocaleString("en-GB"));
const fp = n => (n == null || isNaN(n) ? "–" : `${n}%`);
const SZ = ["S", "M", "L"];
const sizeSort = (a, b) => (SZ.indexOf(a) + 1 || 9) - (SZ.indexOf(b) + 1 || 9) || String(a).localeCompare(b);
const DEV = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has("dev");

let DATA = {}, TOKEN = null;
const charts = {};

/* ---------------- data ---------------- */
function toObjects(values) {
  if (!values || !values.length) return [];
  const h = values[0].map(String);
  return values.slice(1).filter(r => r.some(v => v !== "" && v != null)).map(r => {
    const o = {};
    h.forEach((k, i) => { const v = r[i]; o[k] = v === undefined ? "" : v; });
    return o;
  });
}
const T = name => DATA[name] || [];
const num = v => (v === "" || v == null ? 0 : +v);

async function loadData() {
  $("#loading").classList.remove("hidden");
  try {
    let raw;
    if (window.EMBEDDED_DATA) {
      raw = window.EMBEDDED_DATA;
    } else if (DEV) {
      raw = await (await fetch("../dev/dev-data.json")).json();
    } else {
      const qs = C.TABS.map(t => "ranges=" + encodeURIComponent(t)).join("&");
      const r = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${C.SHEET_ID}/values:batchGet?${qs}&valueRenderOption=UNFORMATTED_VALUE`,
        { headers: { Authorization: "Bearer " + TOKEN } });
      if (r.status === 401) { TOKEN = null; showGate("Your sign-in expired. Please sign in again."); return; }
      if (!r.ok) { showGate(r.status === 403 || r.status === 404 ? "This Google account cannot open the data sheet. Ask Adam to share it with you." : "Could not load the sheet (" + r.status + ")."); return; }
      const j = await r.json();
      raw = {};
      j.valueRanges.forEach((vr, i) => { raw[C.TABS[i]] = vr.values || []; });
    }
    DATA = {};
    for (const [k, v] of Object.entries(raw)) DATA[k] = k === "Analysis" ? v : toObjects(v);
    prep();
    $("#gate").classList.add("hidden"); $("#app").classList.remove("hidden");
    $("#signOutBtn").classList.toggle("hidden", DEV || !!window.EMBEDDED_DATA);
    route();
  } finally { $("#loading").classList.add("hidden"); }
}

let THUMB = {}, LINES = [], ORDERS = [], RET = [];
function prep() {
  THUMB = {};
  T("Dash_Thumbs").forEach(r => { THUMB[r.line + "|" + r.colour] = r.image_url; });
  LINES = T("Dash_Lines_Daily").map(r => ({ ...r, order_lines: num(r.order_lines), units: num(r.units), refunded_units: num(r.refunded_units),
    returned_units: num(r.returned_units), lines_refunded: num(r.lines_refunded), date: String(r.date).slice(0, 10), size: String(r.size) }));
  ORDERS = T("Dash_Orders_Daily").map(r => ({ ...r, orders: num(r.orders), units: num(r.units), refunded_units: num(r.refunded_units),
    returned_units: num(r.returned_units), date: String(r.date).slice(0, 10) }));
  RET = T("Returns_Units_Coded").map(r => ({ ...r, days: num(r.days_to_return), size: String(r.size), return_month: String(r.return_month),
    purchase_month: String(r.purchase_month), stock: /^LIM/.test(r.sku_type) ? "new" : (/^legacy/.test(r.sku_type) ? "legacy" : "other"),
    themeList: String(r.themes || "").split(";").filter(Boolean) }));
}

/* ---------------- auth ---------------- */
let tokenClient = null;
function initAuth() {
  if (DEV || window.EMBEDDED_DATA) { $("#gate").classList.add("hidden"); loadData(); return; }
  const ready = () => {
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: C.CLIENT_ID, scope: C.SCOPE,
      callback: resp => { if (resp.error) { showGate("Sign-in was cancelled."); return; } TOKEN = resp.access_token; loadData(); }
    });
  };
  const wait = () => (window.google && google.accounts && google.accounts.oauth2 ? ready() : setTimeout(wait, 150));
  wait();
  $("#signInBtn").onclick = () => {
    if (C.CLIENT_ID.startsWith("PASTE")) { showGate("Sign-in is not switched on yet (client ID missing)."); return; }
    tokenClient ? tokenClient.requestAccessToken({ prompt: "" }) : showGate("Google sign-in is still loading, try again in a second.");
  };
  $("#signOutBtn").onclick = () => { if (TOKEN) google.accounts.oauth2.revoke(TOKEN, () => {}); TOKEN = null; DATA = {}; showGate("Signed out."); };
}
function showGate(msg) {
  $("#app").classList.add("hidden"); $("#gate").classList.remove("hidden"); $("#signOutBtn").classList.add("hidden");
  $("#gateMsg").textContent = msg || "";
}

/* ---------------- theme + charts ---------------- */
const cssv = n => getComputedStyle($(".viz-root")).getPropertyValue(n).trim();
const S = i => cssv("--series-" + i);
$("#themeBtn").onclick = () => {
  const dark = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === "dark"
    : matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = dark ? "light" : "dark";
  route();
};

function chart(id, type, labels, datasets, opt = {}) {
  const el = document.getElementById(id);
  if (!el) return;
  if (charts[id]) charts[id].destroy();
  const grid = cssv("--grid"), ink = cssv("--text-secondary"), surf = cssv("--surface-1");
  const horizontal = opt.horizontal;
  const isLine = type === "line";
  datasets = datasets.map((d, i) => ({
    borderRadius: isLine ? 0 : 4, borderSkipped: "start", borderWidth: isLine ? 2 : 0, borderColor: isLine ? d.color : surf,
    backgroundColor: d.color, pointRadius: isLine ? (labels.length > 30 ? 0 : 3) : 0, pointHoverRadius: 5, tension: 0.25,
    categoryPercentage: 0.72, barPercentage: 0.9, maxBarThickness: 46, spanGaps: false, ...d
  }));
  const valueAxis = {
    beginAtZero: true, grid: { color: grid, drawTicks: false }, border: { display: false },
    ticks: { color: ink, padding: 6, callback: v => (opt.percent ? v + "%" : Number(v).toLocaleString("en-GB")) },
    stacked: !!opt.stacked, max: opt.max
  };
  const catAxis = { grid: { display: false }, border: { color: cssv("--axis") }, ticks: { color: ink, autoSkip: true, maxRotation: 0 }, stacked: !!opt.stacked };
  charts[id] = new Chart(el, {
    type, data: { labels, datasets },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false, indexAxis: horizontal ? "y" : "x",
      interaction: { mode: isLine ? "index" : "nearest", intersect: !isLine, axis: horizontal ? "y" : "x" },
      scales: horizontal ? { x: valueAxis, y: catAxis } : { x: catAxis, y: valueAxis },
      plugins: {
        legend: { display: datasets.length > 1, position: "top", align: "start", labels: { color: ink, usePointStyle: true, pointStyle: "rectRounded", boxWidth: 10, boxHeight: 10 } },
        tooltip: { callbacks: { label: c => {
          const v = c.parsed[horizontal ? "x" : "y"];
          const extra = opt.n ? ` (n=${fmt(opt.n[c.datasetIndex]?.[c.dataIndex])})` : "";
          return ` ${c.dataset.label}: ${opt.percent ? v + "%" : fmt(v)}${extra}`;
        } } }
      }
    }
  });
  // table view (relief for low-contrast colours and for anyone who prefers numbers)
  const card = el.closest(".card");
  if (card && !card.querySelector(".tbtn")) {
    const b = document.createElement("button"); b.className = "ghost tbtn"; b.textContent = "Table";
    card.querySelector(".card-head").appendChild(b);
    b.onclick = () => {
      const box = card.querySelector(".chart-box"), tv = card.querySelector(".tview");
      if (tv) { tv.remove(); box.classList.remove("hidden"); b.textContent = "Table"; return; }
      const ds = charts[id].data.datasets;
      const html = `<div class="tview tscroll"><table class="t"><tr><th></th>${ds.map(d => `<th class="n">${esc(d.label)}</th>`).join("")}</tr>` +
        charts[id].data.labels.map((l, i) => `<tr><td>${esc(l)}</td>${ds.map((d, j) => `<td class="n">${opt.percent ? fp(d.data[i]) : fmt(d.data[i])}${opt.n && opt.n[j] ? ` <span class="muted">(${fmt(opt.n[j][i])})</span>` : ""}</td>`).join("")}</tr>`).join("") + "</table></div>";
      box.classList.add("hidden"); box.insertAdjacentHTML("afterend", html); b.textContent = "Chart";
    };
  }
}
const card = (id, title, sub, w = "", takeaway = "", tall = false) =>
  `<div class="card ${w}"><div class="card-head"><div><h3>${esc(title)}</h3>${sub ? `<div class="sub">${sub}</div>` : ""}</div></div>
   <div class="chart-box ${tall ? "tall" : ""}"><canvas id="${id}"></canvas></div>${takeaway ? `<div class="takeaway">${takeaway}</div>` : ""}</div>`;
const htmlCard = (title, sub, body, w = "") =>
  `<div class="card ${w}"><div class="card-head"><div><h3>${esc(title)}</h3>${sub ? `<div class="sub">${sub}</div>` : ""}</div></div>${body}</div>`;
const kpi = (label, value, hint = "") => `<div class="kpi"><div class="label">${esc(label)}</div><div class="value">${value}</div>${hint ? `<div class="hint">${hint}</div>` : ""}</div>`;
const thumb = (line, colour) => THUMB[line + "|" + colour] ? `<img class="thumb" loading="lazy" src="${esc(THUMB[line + "|" + colour])}" alt="${esc(colour)}">` : "";

/* ---------------- filters ---------------- */
const F = { from: "2026-01-01", to: "2026-11-25", market: "All EU", basket: "All", line: "All", stock: "All", colour: "All", size: "All", sku: "All",
            rmarket: "All", rline: "All", rcolour: "All", rsize: "All", rstock: "All", rfrom: "2025-05", rto: "2026-11" };
const uniq = (arr, k) => [...new Set(arr.map(r => r[k]).filter(v => v !== "" && v != null))].sort();
function sel(key, label, options) {
  return `<label>${esc(label)}<select data-f="${key}">${options.map(o => `<option ${String(F[key]) === String(o) ? "selected" : ""}>${esc(o)}</option>`).join("")}</select></label>`;
}
function orderFilters(opts = {}) {
  const markets = ["All EU", ...uniq(LINES, "market")];
  const presets = `<label>Period<select data-preset>
     <option value="">Custom</option><option value="2026-01-01|2026-11-25">2026 to date</option><option value="2026-04-01|2026-07-31">Peak season (Apr–Jul)</option>
     <option value="2026-05-22|2026-11-25">Since size chart change</option><option value="2026-01-01|2026-05-21">Before size chart change</option>
     <option value="2026-08-27|2026-11-25">Last 90 days</option></select></label>`;
  let h = presets + `<label>From<input type="date" data-f="from" value="${F.from}" min="2026-01-01" max="2026-11-25"></label>
    <label>To<input type="date" data-f="to" value="${F.to}" min="2026-01-01" max="2026-11-25"></label>` +
    sel("market", "Country", markets) +
    sel("basket", "Order type", ["All", "single", "multi, same size", "multi, different sizes"]) +
    sel("line", "Style", ["All", ...uniq(LINES, "line").filter(l => l !== "Other")]);
  if (!opts.noStock) h += sel("stock", "Old / new SKU", ["All", "new", "legacy"]);
  h += sel("colour", "Colour", ["All", ...uniq(LINES.filter(r => F.line === "All" || r.line === F.line), "colour")]) +
    sel("size", "Size", ["All", ...uniq(LINES, "size").sort(sizeSort)]);
  if (!opts.noSku) h += sel("sku", "SKU", ["All", ...uniq(LINES.filter(r => (F.colour === "All" || r.colour === F.colour) && (F.size === "All" || r.size === F.size)), "sku")]);
  h += `<div class="note">EU store orders by purchase date, 1 Jan to 25 Nov 2026. Orders from the last 4 to 6 weeks can still be returned.</div>`;
  return h;
}
function returnFilters() {
  const months = uniq(RET, "return_month");
  return sel("rmarket", "Country", ["All", ...uniq(RET, "market")]) + sel("rline", "Style", ["All", ...uniq(RET, "line")]) +
    sel("rstock", "Old / new SKU", ["All", "new", "legacy"]) + sel("rcolour", "Colour", ["All", ...uniq(RET, "colour")]) +
    sel("rsize", "Size", ["All", ...uniq(RET, "size").sort(sizeSort)]) +
    sel("rfrom", "Returned from", months) + sel("rto", "Returned to", months) +
    `<div class="note">Every returned unit: US, UK, DE summer 2025 and summer 2026 (22 May to 21 Nov), other EU markets for 12 months.</div>`;
}
function bindFilters() {
  document.querySelectorAll("[data-f]").forEach(el => el.onchange = () => {
    F[el.dataset.f] = el.value;
    if (el.dataset.f === "line") F.colour = "All";
    if (["colour", "size", "line"].includes(el.dataset.f)) F.sku = "All";
    route(true);
  });
  const p = $("[data-preset]");
  if (p) p.onchange = () => { if (!p.value) return; [F.from, F.to] = p.value.split("|"); route(true); };
}
const lineMatch = (r, o = {}) => r.date >= F.from && r.date <= F.to && (o.ignoreMarket || F.market === "All EU" || r.market === F.market) &&
  (F.basket === "All" || r.basket === F.basket) && (F.line === "All" || r.line === F.line) &&
  (o.ignoreStock || F.stock === "All" || r.stock_type === F.stock) && (F.colour === "All" || r.colour === F.colour) &&
  (F.size === "All" || r.size === F.size) && (F.sku === "All" || r.sku === F.sku);
const orderMatch = (r, o = {}) => r.date >= F.from && r.date <= F.to && (o.ignoreMarket || F.market === "All EU" || r.market === F.market) &&
  (F.basket === "All" || r.basket === F.basket) && (F.line === "All" || r.line === F.line) &&
  (F.stock === "All" || r.stock_type === F.stock);
const productFilterOn = () => F.colour !== "All" || F.size !== "All" || F.sku !== "All";
const retMatch = (r, o = {}) => (o.ignoreMarket || F.rmarket === "All" || r.market === F.rmarket) && (F.rline === "All" || r.line === F.rline) &&
  (o.ignoreStock || F.rstock === "All" || r.stock === F.rstock) && (F.rcolour === "All" || r.colour === F.rcolour) &&
  (o.ignoreSize || F.rsize === "All" || r.size === F.rsize) && r.return_month >= F.rfrom && r.return_month <= F.rto;

/* group helper: returns Map key -> {sum fields} */
function group(rows, keyFn, fields) {
  const m = new Map();
  for (const r of rows) {
    const k = keyFn(r); if (k == null) continue;
    let a = m.get(k); if (!a) { a = { _n: 0 }; fields.forEach(f => a[f] = 0); m.set(k, a); }
    a._n++; fields.forEach(f => a[f] += r[f] || 0);
  }
  return m;
}
const weekOf = d => { const t = new Date(d + "T00:00:00Z"); const day = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - day); return t.toISOString().slice(0, 10); };
const nice = s => ({ "single": "Single vest", "multi, same size": "Several, same size", "multi, different sizes": "Several, different sizes",
  "new": "New (LIM) SKUs", "legacy": "Legacy SKUs", "no refund": "Kept everything", "kept some": "Kept some, returned some", "refunded all": "Returned everything" }[s] || s);
const prettyCode = s => String(s).toLowerCase().replace(/_/g, " ").replace(/^apparel /, "").replace(/^\w/, c => c.toUpperCase());
const THEME_NAME = { size_too_small: "Too small", size_too_big: "Too big", size_unclear: "Unsure which size", changed_mind_other: "Changed mind / not needed",
  buoyancy_safety: "Buoyancy / safety worry", comfort_chafe: "Comfort / chafing", late_delivery: "Late delivery", bulky_stiff: "Bulky or stiff",
  defect_zip_buckle: "Zip or buckle fault", certification: "Certification question", bracketing_multi_order: "Ordered several sizes", child_dislike: "Child did not like it",
  price_value: "Price / value", defect_tear_seam: "Tear or seam", used_or_dirty: "Arrived used or dirty", smell: "Smell", wrong_or_missing_item: "Wrong or missing item",
  colour_look_different: "Colour looks different", quality_feel: "Quality feel", armholes_shoulders_crotch: "Armholes / shoulders / crotch fit",
  wrong_size_received: "Wrong size received", listing_vs_label_mismatch: "Listing and label disagree", colour_dye: "Colour or dye issue",
  production_date_old: "Old production date", unclassified: "Other comment", non_informative: "No useful detail" };
const tn = t => THEME_NAME[t] || t;

/* ---------------- views ---------------- */
const VIEWS = [
  ["analysis", "Analysis"], ["explorer", "Orders & returns"], ["oldnew", "Old vs new SKUs"], ["reasons", "Return reasons"],
  ["season", "Seasonality"], ["behaviour", "Customer behaviour"], ["integrity", "Product integrity"], ["size", "Size"],
  ["platform", "Platforms"], ["competitors", "Competitors"], ["reviews", "Our reviews"]
];
$("#nav").innerHTML = VIEWS.map(([k, l]) => `<button data-v="${k}">${l}</button>`).join("");
$("#nav").onclick = e => { const b = e.target.closest("button"); if (b) { location.hash = b.dataset.v; } };
window.addEventListener("hashchange", () => route());
function route(keepScroll) {
  if (!LINES.length && !RET.length) return;
  const v = (location.hash.slice(1) || "analysis");
  document.querySelectorAll("#nav button").forEach(b => b.classList.toggle("active", b.dataset.v === v));
  Object.values(charts).forEach(c => c.destroy()); for (const k in charts) delete charts[k];
  const y = scrollY;
  (R[v] || R.analysis)();
  bindFilters();
  if (keepScroll) scrollTo(0, y);
}
const R = {};
const setView = (filtersHtml, html) => { $("#filters").innerHTML = filtersHtml || ""; $("#view").innerHTML = html; };

/* ---- 1. Analysis ---- */
function fixListHtml() {
  const a = T("Dash_Text").filter(r => r.kind === "action");
  if (!a.length) return "";
  const rows = a.map((r, i) => { const [prio, owner, secs] = String(r.key).split("|");
    return `<tr><td class="n">${i + 1}</td><td><span class="pill p-${esc(prio.toLowerCase())}">${esc(prio)}</span></td><td><b>${esc(r.title)}</b><div class="muted">${esc(r.text)}</div></td><td>${esc(owner)}</td><td>${esc(secs)}</td></tr>`; }).join("");
  return htmlCard("Suggested fix list", "Everything above in one list, highest priority first.", `<div class="tscroll" style="max-height:none"><table class="t"><tr><th class="n">#</th><th>Priority</th><th>Fix</th><th>Owner</th><th>Sections</th></tr>${rows}</table></div>`, "w12");
}
function summaryHtml() {
  const s = T("Dash_Text").filter(r => r.kind === "summary");
  if (!s.length) return "";
  return htmlCard("Summary: how it all fits together", "", `<div class="sumgrid">${s.map(r => `<div class="sum"><h4>${esc(r.title)}</h4><p>${esc(r.text)}</p></div>`).join("")}</div>`, "w12 summary-card");
}
R.analysis = () => {
  const rows = T("Analysis");
  const secs = [];
  rows.slice(7).forEach(r => {
    const [s, f, m, v, c, src, w] = r.map(x => (x == null ? "" : x));
    if (!s) return;
    let sec = secs.find(x => x.name === s); if (!sec) { sec = { name: s, items: [] }; secs.push(sec); }
    sec.items.push({ f, m, v, c, src, w });
  });
  const intro = rows.slice(1, 5).map(r => `<li>${esc(r[1])}</li>`).join("");
  const chartFor = {
    "1. Overall": "a1", "2. Ordering more than one vest": "a2", "3. Which size parents keep": "a3", "4. Sizing by size and stock generation": "a4",
    "5. Did the May 2026 size chart change help?": "a5", "6. Germany: sizing or ordering behaviour?": "a6", "7. Seasonality": "a7", "8. Return reasons (12 months)": "a8"
  };
  const hasFixList = T("Dash_Text").some(r => r.kind === "action");
  const body = secs.filter(sec => !(hasFixList && /^11\./.test(sec.name))).map(sec => {
    const items = sec.items.map(it => `<div class="finding">${it.f ? `<div class="f">${esc(it.f)}</div>` : ""}
       ${it.m && !/^Priority/.test(it.m) ? `<div class="m">${esc(it.m)}</div>` : ""}
       ${it.v !== "" ? `<div class="vals">${esc(it.v)}${it.c !== "" ? ` <span>vs</span> ${esc(it.c)}` : ""}</div>` : ""}
       ${/^Priority/.test(it.m) ? `<span class="pill">${esc(it.m)}</span>` : ""}
       ${it.w ? `<div class="w muted">${esc(it.w)}</div>` : ""}</div>`).join("");
    const cid = chartFor[sec.name];
    const ins = T("Dash_Text").filter(r => r.kind === "insight" && r.key === sec.name);
    const part = (k, label, cls) => { const r = ins.find(x => x.title === k); return r ? `<div class="ins ${cls}"><div class="ins-l">${label}</div><div>${esc(r.text)}</div></div>` : ""; };
    const insHtml = ins.length ? `<div class="insights">${part("finding", "Key finding", "k")}${part("explanation", "Likely explanation", "e")}${part("action", "Action", "a")}</div>` : "";
    return `<div class="card ${cid ? "" : "w12"}"><div class="card-head"><div><h3>${esc(sec.name)}</h3></div></div>${insHtml}<details class="figs" ${insHtml ? "" : "open"}><summary>The figures</summary>${items}</details></div>` +
      (cid ? `<div class="card"><div class="card-head"><div><h3>${esc(sec.name)}: the data</h3><div class="sub" id="${cid}s"></div></div></div><div class="chart-box"><canvas id="${cid}"></canvas></div></div>` : "");
  }).join("");
  setView("", `<h2 class="view-title">Analysis</h2><p class="lede">Plain-language findings with the figures behind them${window.EMBEDDED_DATA ? " (a snapshot of the data sheet's Analysis tab)" : ", live from the Analysis tab of the data sheet"}. The charts next to each section are drawn from the underlying data.</p>
    <div class="card w12" style="margin-bottom:14px"><h3>How to read this</h3><ul class="muted" style="line-height:1.6;margin:8px 0 0">${intro}</ul></div>
    <div class="grid">${body}${fixListHtml()}${summaryHtml()}</div>`);
  const ob = T("Order_Baskets");
  const mk = ["DE", "ES", "SE", "NL", "BE", "PL", "IT", "UK", "FR", "IE"];
  const tot = mk.map(m => ob.find(r => r.cut === "Classic only | market x year" && r.market === m));
  chart("a1", "bar", mk, [{ label: "% of Classic orders refunded", data: tot.map(r => r ? +r.pct_orders_refunded : null), color: S(1) }],
    { percent: true, n: [tot.map(r => r && r.orders)] });
  $("#a1s").textContent = "Share of 2026 Classic orders with any refund, by country (EU store).";
  const bk = ["single vest", "multi, same size", "multi, different sizes"];
  const bkr = m => bk.map(b => ob.find(r => r.cut === "Classic only | market x year x basket" && r.market === m && r.group === b));
  chart("a2", "bar", bk.map(b => nice(b === "single vest" ? "single" : b)), ["DE", "UK"].map((m, i) => ({ label: m, data: bkr(m).map(r => r ? +r.pct_orders_refunded : null), color: S(i + 1) })),
    { percent: true, n: ["DE", "UK"].map(m => bkr(m).map(r => r && r.orders)) });
  $("#a2s").textContent = "% of Classic orders refunded, by what was in the basket.";
  const ms = T("MultiSize_Kept_Refunded").filter(r => r.market === "DE" && r.line === "Classic" && r.outcome === "kept some, refunded some");
  const combos = ["S+M", "M+L", "S+L"];
  const keptS = combos.map(c => ms.filter(r => r.sizes_ordered === c && r.sizes_kept === c.split("+")[0]).reduce((a, r) => a + num(r.orders), 0));
  const keptL = combos.map(c => ms.filter(r => r.sizes_ordered === c && r.sizes_kept === c.split("+")[1]).reduce((a, r) => a + num(r.orders), 0));
  chart("a3", "bar", combos, [{ label: "Kept the smaller size", data: keptS, color: S(1) }, { label: "Kept the larger size", data: keptL, color: S(2) }]);
  $("#a3s").textContent = "Germany, Classic: orders with two sizes where one was returned. Which one stayed?";
  const sv = LINES.filter(r => r.market === "DE" && r.line === "Classic" && r.basket === "single");
  const rate = (st) => SZ.map(z => { const a = sv.filter(r => r.size === z && r.stock_type === st); return pct(a.reduce((s, r) => s + r.lines_refunded, 0), a.reduce((s, r) => s + r.order_lines, 0)); });
  const nn = (st) => SZ.map(z => sv.filter(r => r.size === z && r.stock_type === st).reduce((s, r) => s + r.order_lines, 0));
  chart("a4", "bar", SZ, [{ label: "New (LIM) SKUs", data: rate("new"), color: S(1) }, { label: "Legacy SKUs", data: rate("legacy"), color: S(2) }],
    { percent: true, n: [nn("new"), nn("legacy")] });
  $("#a4s").textContent = "Germany, single-vest Classic orders: % refunded by size, new vs legacy SKUs.";
  const ty = T("Themes_YoY"); const W25 = "2025-05-22..2025-11-21", W26 = "2026-05-22..2026-11-21";
  const tv = (m, w, th) => { const r = ty.find(x => x.market === m && x.pull_window === w && x.cut === "all" && x.theme === th); return r ? +r.pct_of_base : null; };
  const labs = ["DE too big", "DE too small", "US too big", "US too small", "UK too big", "UK too small"];
  const pairs = [["DE", "size_too_big"], ["DE", "size_too_small"], ["US", "size_too_big"], ["US", "size_too_small"], ["UK", "size_too_big"], ["UK", "size_too_small"]];
  chart("a5", "bar", labs, [{ label: "Summer 2025", data: pairs.map(([m, t]) => tv(m, W25, t)), color: S(2) }, { label: "Summer 2026", data: pairs.map(([m, t]) => tv(m, W26, t)), color: S(1) }], { percent: true });
  $("#a5s").textContent = "% of informative return comments, 22 May to 21 Nov, 2025 vs 2026.";
  const beh = (m, f) => { const a = RET.filter(r => r.market === m && r.pull_window === W26); return pct(a.filter(f).length, a.length); };
  const bl = ["No comment", "Returned after 30+ days", "Resellable (graded sellable)"];
  const bf = [r => r.comment_kind === "no_comment", r => r.days > 30, r => r.disposition === "SELLABLE"];
  chart("a6", "bar", bl, ["DE", "UK", "US"].map((m, i) => ({ label: m, data: bf.map(f => beh(m, f)), color: S(i + 1) })), { percent: true });
  $("#a6s").textContent = "Returned units, summer 2026: how German returns differ.";
  const months = [...new Set(ORDERS.map(r => r.date.slice(0, 7)))].sort();
  const mrate = m => months.map(mo => { const a = ORDERS.filter(r => r.market === m && r.line === "Classic" && r.date.startsWith(mo)); return pct(a.filter(r => r.outcome !== "no refund").reduce((s, r) => s + r.orders, 0), a.reduce((s, r) => s + r.orders, 0)); });
  chart("a7", "line", months, ["DE", "UK", "FR", "IT"].map((m, i) => ({ label: m, data: mrate(m), color: S(i + 1) })), { percent: true });
  $("#a7s").textContent = "% of Classic orders refunded, by month of purchase. Recent months will still rise.";
  const rr = T("Return_Reasons_12m");
  const codes = ["APPAREL_TOO_LARGE", "APPAREL_TOO_SMALL", "UNWANTED_ITEM", "NO_REASON_GIVEN", "POOR_FIT", "NOT_AS_DESCRIBED", "DEFECTIVE"];
  chart("a8", "bar", codes.map(prettyCode), ["DE", "UK", "US"].map((m, i) => ({ label: m, data: codes.map(c => { const r = rr.find(x => x.market === m && x.reason_code === c); return r ? +r.share_of_returns_pct : 0; }), color: S(i + 1) })), { percent: true });
  $("#a8s").textContent = "% of returned units by Amazon return reason, last 12 months.";
};

/* ---- 2. Orders & returns explorer ---- */
R.explorer = () => {
  const L = LINES.filter(r => lineMatch(r));
  const useOrders = !productFilterOn();
  const O = useOrders ? ORDERS.filter(r => orderMatch(r)) : null;
  const k = useOrders
    ? { n: O.reduce((s, r) => s + r.orders, 0), nref: O.filter(r => r.outcome !== "no refund").reduce((s, r) => s + r.orders, 0) }
    : { n: L.reduce((s, r) => s + r.order_lines, 0), nref: L.reduce((s, r) => s + r.lines_refunded, 0) };
  const units = L.reduce((s, r) => s + r.units, 0), ru = L.reduce((s, r) => s + r.refunded_units, 0);
  const multi = useOrders ? pct(O.filter(r => r.basket === "multi, different sizes").reduce((s, r) => s + r.orders, 0), k.n) : null;
  setView(orderFilters(), `<h2 class="view-title">Orders & returns</h2>
    <p class="lede">Every EU order in 2026, filtered as you like. ${useOrders ? "Counts are whole orders." : "A colour, size or SKU filter is on, so counts are order lines containing that product."}</p>
    <div class="kpis">${kpi(useOrders ? "Orders" : "Order lines", fmt(k.n))}${kpi(useOrders ? "% of orders refunded" : "% of lines refunded", fp(pct(k.nref, k.n)))}
      ${kpi("Vests sold", fmt(units))}${kpi("% of vests refunded", fp(pct(ru, units)))}${useOrders ? kpi("Orders with different sizes", fp(multi)) : ""}</div>
    <div class="grid">
      ${card("e1", "Orders vs refunded orders, by week", "Bars on the same scale: how many orders were placed, and how many of them were later refunded.", "w8")}
      ${card("e2", "% refunded, by week", "Share of that week's orders with a refund.", "w4")}
      ${card("e3", "Old vs new SKUs, by size", "% of vests refunded. New = LIM SKUs; legacy = older Amazon-style SKUs.", "")}
      ${card("e4", "% refunded, by country", "", "")}
      ${htmlCard("By colour", "Thumbnail, vests sold and % refunded for new and legacy SKUs.", `<div class="gallery" id="gal"></div>`, "w12")}
      ${htmlCard("By SKU", "Sorted by vests sold.", `<div class="tscroll" id="skuT"></div>`, "w12")}
    </div>`);
  const src = useOrders ? O : L;
  const wk = group(src, r => weekOf(r.date), useOrders ? ["orders"] : ["order_lines", "lines_refunded"]);
  const wkRef = useOrders ? group(O.filter(r => r.outcome !== "no refund"), r => weekOf(r.date), ["orders"]) : null;
  const weeks = [...wk.keys()].sort();
  const tot = weeks.map(w => useOrders ? wk.get(w).orders : wk.get(w).order_lines);
  const ref = weeks.map(w => useOrders ? (wkRef.get(w)?.orders || 0) : wk.get(w).lines_refunded);
  const wl = weeks.map(w => new Date(w).toLocaleDateString("en-GB", { day: "numeric", month: "short" }));
  chart("e1", "bar", wl, [{ label: useOrders ? "Orders" : "Order lines", data: tot, color: S(1) }, { label: "Refunded", data: ref, color: S(2) }]);
  chart("e2", "line", wl, [{ label: "% refunded", data: tot.map((t, i) => pct(ref[i], t)), color: S(1) }], { percent: true });
  const L2 = LINES.filter(r => lineMatch(r, { ignoreStock: true }));
  const bySz = st => SZ.map(z => { const a = L2.filter(r => r.size === z && r.stock_type === st); return pct(a.reduce((s, r) => s + r.refunded_units, 0), a.reduce((s, r) => s + r.units, 0)); });
  const nSz = st => SZ.map(z => L2.filter(r => r.size === z && r.stock_type === st).reduce((s, r) => s + r.units, 0));
  chart("e3", "bar", SZ, [{ label: "New (LIM) SKUs", data: bySz("new"), color: S(1) }, { label: "Legacy SKUs", data: bySz("legacy"), color: S(2) }], { percent: true, n: [nSz("new"), nSz("legacy")] });
  const mk = group(useOrders ? ORDERS.filter(r => orderMatch(r, { ignoreMarket: true })) : LINES.filter(r => lineMatch(r, { ignoreMarket: true })),
    r => r.market, useOrders ? ["orders"] : ["order_lines", "lines_refunded"]);
  const mkRef = useOrders ? group(ORDERS.filter(r => orderMatch(r, { ignoreMarket: true }) && r.outcome !== "no refund"), r => r.market, ["orders"]) : null;
  const mks = [...mk.keys()].filter(m => (useOrders ? mk.get(m).orders : mk.get(m).order_lines) >= 30)
    .map(m => [m, useOrders ? pct(mkRef.get(m)?.orders || 0, mk.get(m).orders) : pct(mk.get(m).lines_refunded, mk.get(m).order_lines), useOrders ? mk.get(m).orders : mk.get(m).order_lines])
    .sort((a, b) => b[1] - a[1]);
  chart("e4", "bar", mks.map(x => x[0]), [{ label: "% refunded", data: mks.map(x => x[1]), color: S(1) }], { percent: true, n: [mks.map(x => x[2])] });
  // gallery
  const colours = [...new Set(L2.map(r => r.line + "|" + r.colour))].filter(k2 => !k2.startsWith("Other"));
  const max = 40;
  const g = colours.map(c => {
    const [line, col] = c.split("|"); const a = L2.filter(r => r.line === line && r.colour === col);
    const st = s => { const b = a.filter(r => r.stock_type === s); const u = b.reduce((x, r) => x + r.units, 0); return [u, pct(b.reduce((x, r) => x + r.refunded_units, 0), u)]; };
    const u = a.reduce((x, r) => x + r.units, 0);
    return { line, col, u, n: st("new"), l: st("legacy"), all: pct(a.reduce((x, r) => x + r.refunded_units, 0), u) };
  }).filter(x => x.u > 0).sort((a, b) => b.u - a.u);
  const meter = (lab, v, n, color) => `<div class="meter"><span>${lab}</span><div class="bar"><i style="width:${Math.min(100, (v || 0) / max * 100)}%;background:${color}"></i></div><span class="v">${n ? fp(v) : "–"}</span></div>`;
  $("#gal").innerHTML = g.map(x => `<div class="swatch">${THUMB[x.line + "|" + x.col] ? `<img loading="lazy" src="${esc(THUMB[x.line + "|" + x.col])}" alt="${esc(x.col)}">` : ""}
      <div class="name">${esc(x.col)}</div><div class="meta">${esc(x.line)} · ${fmt(x.u)} vests · ${fp(x.all)} refunded</div>
      ${meter("New", x.n[1], x.n[0], S(1))}${meter("Legacy", x.l[1], x.l[0], S(2))}<div class="meta" style="margin-top:4px">n: new ${fmt(x.n[0])}, legacy ${fmt(x.l[0])}</div></div>`).join("") || `<p class="muted">No vests match these filters.</p>`;
  const sk = group(L, r => r.sku, ["units", "refunded_units", "order_lines"]);
  const meta = {}; L.forEach(r => meta[r.sku] = r);
  const skRows = [...sk.entries()].sort((a, b) => b[1].units - a[1].units);
  $("#skuT").innerHTML = `<table class="t"><tr><th></th><th>SKU</th><th>Style</th><th>Colour</th><th>Size</th><th>Old / new</th><th class="n">Vests sold</th><th class="n">Refunded</th><th class="n">% refunded</th></tr>` +
    skRows.map(([s, a]) => { const m = meta[s]; return `<tr><td>${thumb(m.line, m.colour)}</td><td>${esc(s)}</td><td>${esc(m.line)}</td><td>${esc(m.colour)}</td><td>${esc(m.size)}</td><td>${esc(m.stock_type)}</td><td class="n">${fmt(a.units)}</td><td class="n">${fmt(a.refunded_units)}</td><td class="n">${fp(pct(a.refunded_units, a.units))}</td></tr>`; }).join("") + "</table>";
};

/* ---- 3. Old vs new ---- */
R.oldnew = () => {
  const L = LINES.filter(r => lineMatch(r, { ignoreStock: true }));
  const side = st => { const a = L.filter(r => r.stock_type === st); const u = a.reduce((s, r) => s + r.units, 0); return [u, a.reduce((s, r) => s + r.refunded_units, 0)]; };
  const [nu, nr] = side("new"), [lu, lr] = side("legacy");
  setView(orderFilters({ noStock: true }), `<h2 class="view-title">Old vs new SKUs</h2>
    <p class="lede">New LIM SKUs and legacy Amazon-style SKUs sell on the same listings. Note: legacy SKUs are still restocked, so "legacy" means the SKU, not always old physical stock.</p>
    <div class="kpis">${kpi("New SKUs: vests sold", fmt(nu))}${kpi("New SKUs: % refunded", fp(pct(nr, nu)))}${kpi("Legacy SKUs: vests sold", fmt(lu))}${kpi("Legacy SKUs: % refunded", fp(pct(lr, lu)))}</div>
    <div class="grid">
      ${card("o1", "New (LIM) SKUs: vests sold vs refunded, by week", "", "")}
      ${card("o2", "Legacy SKUs: vests sold vs refunded, by week", "", "")}
      ${card("o3", "% refunded by size", "", "w4")}
      ${card("o4", "% refunded by style", "", "w4")}
      ${card("o5", "% refunded by month of purchase", "", "w4")}
      ${card("o6", "% refunded by colour", "Colours with at least 50 vests sold in the selection.", "w12", "", true)}
    </div>`);
  const weeks = [...new Set(L.map(r => weekOf(r.date)))].sort(); const wl = weeks.map(w => new Date(w).toLocaleDateString("en-GB", { day: "numeric", month: "short" }));
  ["new", "legacy"].forEach((st, i) => {
    const g = group(L.filter(r => r.stock_type === st), r => weekOf(r.date), ["units", "refunded_units"]);
    chart(i ? "o2" : "o1", "bar", wl, [{ label: "Vests sold", data: weeks.map(w => g.get(w)?.units || 0), color: S(1) }, { label: "Refunded", data: weeks.map(w => g.get(w)?.refunded_units || 0), color: S(2) }]);
  });
  const by = (keyF, keys) => ["new", "legacy"].map((st, i) => {
    const g = group(L.filter(r => r.stock_type === st), keyF, ["units", "refunded_units"]);
    return { label: nice(st), data: keys.map(k => g.get(k) ? pct(g.get(k).refunded_units, g.get(k).units) : null), color: S(i + 1), _n: keys.map(k => g.get(k)?.units || 0) };
  });
  const d3 = by(r => r.size, SZ); chart("o3", "bar", SZ, d3, { percent: true, n: d3.map(d => d._n) });
  const st = ["Classic", "Signature"]; const d4 = by(r => r.line, st); chart("o4", "bar", st, d4, { percent: true, n: d4.map(d => d._n) });
  const months = [...new Set(L.map(r => r.date.slice(0, 7)))].sort(); const d5 = by(r => r.date.slice(0, 7), months);
  chart("o5", "line", months, d5, { percent: true, n: d5.map(d => d._n) });
  const cg = group(L, r => r.colour, ["units"]); const cols = [...cg.keys()].filter(c => cg.get(c).units >= 50 && c).sort((a, b) => cg.get(b).units - cg.get(a).units);
  const d6 = by(r => r.colour, cols); chart("o6", "bar", cols, d6, { percent: true, n: d6.map(d => d._n) });
};

/* ---- 4. Return reasons ---- */
R.reasons = () => {
  const A = RET.filter(r => retMatch(r));
  const withC = A.filter(r => r.comment_kind === "free_text");
  const days = A.map(r => r.days).sort((a, b) => a - b);
  setView(returnFilters(), `<h2 class="view-title">Return reasons</h2>
    <p class="lede">What buyers chose as the Amazon return reason, and what their own comments say. Comment themes are coded from the free text; one comment can carry several themes.</p>
    <div class="kpis">${kpi("Returned vests", fmt(A.length))}${kpi("Left a written comment", fp(pct(withC.length, A.length)))}
      ${kpi("Resellable on return", fp(pct(A.filter(r => r.disposition === "SELLABLE").length, A.length)))}${kpi("Median days to return", days.length ? days[Math.floor(days.length / 2)] : "–")}</div>
    <div class="grid">
      ${card("r1", "Amazon return reason", "% of returned vests.", "", "", true)}
      ${card("r2", "What the comments say", "% of returns with a written comment that mention each theme.", "", "", true)}
      ${card("r3", "Top reasons by size", "% of that size's returns.", "")}
      ${card("r4", "Top reasons: new vs legacy SKUs", "% of returns.", "")}
      ${card("r5", "Reason mix over time", "% of each month's returns, top four reasons.", "w12")}
    </div>`);
  const rc = group(A.map(r => ({ ...r, one: 1 })), r => r.reason_code, ["one"]);
  const codes = [...rc.keys()].sort((a, b) => rc.get(b).one - rc.get(a).one).slice(0, 12);
  chart("r1", "bar", codes.map(prettyCode), [{ label: "% of returns", data: codes.map(c => pct(rc.get(c).one, A.length)), color: S(1) }], { percent: true, horizontal: true, n: [codes.map(c => rc.get(c).one)] });
  const tc = {}; withC.forEach(r => r.themeList.forEach(t => tc[t] = (tc[t] || 0) + 1));
  const th = Object.keys(tc).filter(t => !["unclassified", "non_informative"].includes(t)).sort((a, b) => tc[b] - tc[a]).slice(0, 14);
  chart("r2", "bar", th.map(tn), [{ label: "% of commented returns", data: th.map(t => pct(tc[t], withC.length)), color: S(1) }], { percent: true, horizontal: true, n: [th.map(t => tc[t])] });
  const top5 = codes.slice(0, 5);
  const bySz = RET.filter(r => retMatch(r, { ignoreSize: true }));
  chart("r3", "bar", top5.map(prettyCode), SZ.map((z, i) => { const a = bySz.filter(r => r.size === z); return { label: z, data: top5.map(c => pct(a.filter(r => r.reason_code === c).length, a.length)), color: S(i + 1) }; }), { percent: true });
  const bySt = RET.filter(r => retMatch(r, { ignoreStock: true }));
  chart("r4", "bar", top5.map(prettyCode), ["new", "legacy"].map((s, i) => { const a = bySt.filter(r => r.stock === s); return { label: nice(s), data: top5.map(c => pct(a.filter(r => r.reason_code === c).length, a.length)), color: S(i + 1) }; }), { percent: true });
  // US/UK/DE returns cover two summer windows only; mixing in the small markets' winter months would distort the trend
  const big = A.filter(r => ["US", "UK", "DE"].includes(r.market));
  const months = [...new Set(A.map(r => r.return_month))].sort();
  chart("r5", "line", months, codes.slice(0, 4).map((c, i) => ({ label: prettyCode(c), data: months.map(m => { const a = big.filter(r => r.return_month === m); return a.length >= 20 ? pct(a.filter(r => r.reason_code === c).length, a.length) : null; }), color: S(i + 1) })), { percent: true });
  $("#r5").closest(".card").querySelector(".sub").textContent = "% of each month's returns, top four reasons. US, UK and DE only: their data covers 22 May to 21 Nov in 2025 and 2026, so the winter months are blank.";
};

/* ---- 5. Seasonality ---- */
const REGRET = r => /UNWANTED|NOT_NEEDED|NO_LONGER|BETTER_PRICE|MISORDER|ORDERED_WRONG|SWITCHEROO/.test(r.reason_code) || r.themeList.includes("changed_mind_other");
R.season = () => {
  setView(orderFilters({ noSku: true }), `<h2 class="view-title">Seasonality</h2>
    <p class="lede">When vests are bought and how the refund rate moves through the year. "Buyer's regret" = returns coded as unwanted, no longer needed, found a better price or changed mind.</p>
    <div class="grid">
      ${card("s1", "% of orders refunded, by month of purchase", "Top four EU countries (country filter not applied here). Recent months are still inside the return window.", "w8")}
      ${card("s2", "Orders by week", "Selection above.", "w4")}
      ${card("s3", "Buyer's regret share, by month of purchase", "% of returned vests bought that month that were 'changed mind' returns. Returns data covers 22 May to 21 Nov in 2025 and 2026, so winter purchase months are thin or blank.", "")}
      ${card("s4", "Days from purchase to return, by month of purchase", "Median days. Late returns cluster after holidays.", "")}
      ${htmlCard("Peak season, year on year", "Units returned vs sold, 1 Apr to 18 Jul (Titan returns summary, by return date).", `<div class="tscroll" id="peakT"></div>`, "w12")}
    </div>`);
  const months = [...new Set(ORDERS.map(r => r.date.slice(0, 7)))].sort();
  const O = ORDERS.filter(r => orderMatch(r, { ignoreMarket: true }));
  chart("s1", "line", months, ["DE", "UK", "FR", "IT"].map((m, i) => ({ label: m, color: S(i + 1), data: months.map(mo => {
    const a = O.filter(r => r.market === m && r.date.startsWith(mo)); const t = a.reduce((s, r) => s + r.orders, 0);
    return t >= 30 ? pct(a.filter(r => r.outcome !== "no refund").reduce((s, r) => s + r.orders, 0), t) : null; }) })), { percent: true });
  const O2 = ORDERS.filter(r => orderMatch(r)); const g = group(O2, r => weekOf(r.date), ["orders"]); const wk = [...g.keys()].sort();
  chart("s2", "bar", wk.map(w => new Date(w).toLocaleDateString("en-GB", { day: "numeric", month: "short" })), [{ label: "Orders", data: wk.map(w => g.get(w).orders), color: S(1) }]);
  const pm = [...new Set(RET.map(r => r.purchase_month))].filter(m => m >= "2025-04").sort();
  const mks = ["DE", "US", "UK"];
  chart("s3", "line", pm, mks.map((m, i) => ({ label: m, color: S(i + 1), data: pm.map(p => { const a = RET.filter(r => r.market === m && r.purchase_month === p); return a.length >= 30 ? pct(a.filter(REGRET).length, a.length) : null; }) })), { percent: true });
  chart("s4", "line", pm, mks.map((m, i) => ({ label: m, color: S(i + 1), data: pm.map(p => { const a = RET.filter(r => r.market === m && r.purchase_month === p).map(r => r.days).sort((x, y) => x - y); return a.length >= 30 ? a[Math.floor(a.length / 2)] : null; }) })));
  const se = T("Seasonality").filter(r => r.section === "peak season YoY");
  $("#peakT").innerHTML = `<table class="t"><tr><th>Country</th><th>Style</th><th>Period</th><th class="n">Sold</th><th class="n">Returned</th><th class="n">% returned</th></tr>` +
    se.map(r => `<tr><td>${esc(r.market)}</td><td>${esc(r.line)}</td><td>${esc(r.period)}</td><td class="n">${fmt(r.units_sold)}</td><td class="n">${fmt(r.units_returned)}</td><td class="n">${fp(r.return_rate_pct)}</td></tr>`).join("") + "</table>";
};

/* ---- 6. Customer behaviour ---- */
R.behaviour = () => {
  const O = ORDERS.filter(r => orderMatch(r));
  const tot = O.reduce((s, r) => s + r.orders, 0);
  setView(orderFilters({ noSku: true }), `<h2 class="view-title">Customer behaviour</h2>
    <p class="lede">How people order and how they return. Ordering two sizes and keeping one ("bracketing") shows up as "Kept some, returned some" on multi-size orders.</p>
    <div class="kpis">${kpi("Orders", fmt(tot))}${kpi("Single-vest orders", fp(pct(O.filter(r => r.basket === "single").reduce((s, r) => s + r.orders, 0), tot)))}
      ${kpi("Orders with different sizes", fp(pct(O.filter(r => r.basket === "multi, different sizes").reduce((s, r) => s + r.orders, 0), tot)))}
      ${kpi("Vests per order", tot ? (O.reduce((s, r) => s + r.units, 0) / tot).toFixed(2) : "–")}</div>
    <div class="grid">
      ${card("b1", "What happened to each kind of order", "% of orders. Stacked to 100%.", "w8")}
      ${card("b2", "Share of orders by type", "", "w4")}
      ${card("b3", "How long after purchase vests come back", "% of returned vests (returns data; Return reasons filters apply).", "")}
      ${card("b4", "Condition on return and comments", "% of returned vests, by country.", "")}
      ${card("b5", "Two-size orders: which size was kept", "Orders with two sizes where one was returned (Classic, 2026).", "w12")}
    </div>`);
  const bk = ["single", "multi, same size", "multi, different sizes"], oc = ["no refund", "kept some", "refunded all"];
  chart("b1", "bar", bk.map(nice), oc.map((o, i) => ({ label: nice(o), color: S(i + 1), data: bk.map(b => { const a = O.filter(r => r.basket === b); return pct(a.filter(r => r.outcome === o).reduce((s, r) => s + r.orders, 0), a.reduce((s, r) => s + r.orders, 0)); }) })), { percent: true, stacked: true, max: 100 });
  chart("b2", "bar", bk.map(nice), [{ label: "% of orders", data: bk.map(b => pct(O.filter(r => r.basket === b).reduce((s, r) => s + r.orders, 0), tot)), color: S(1) }], { percent: true });
  const A = RET.filter(r => retMatch(r));
  const buckets = [["0–7", 0, 7], ["8–14", 8, 14], ["15–30", 15, 30], ["31–60", 31, 60], ["61+", 61, 9999]];
  const groups = [["Sizing", r => /TOO_LARGE|TOO_SMALL|POOR_FIT|STYLE/.test(r.reason_code) || r.themeList.some(t => t.startsWith("size_"))], ["Buyer's regret", REGRET], ["Everything", () => true]];
  chart("b3", "bar", buckets.map(b => b[0] + " days"), groups.map(([g, f], i) => { const a = A.filter(f); return { label: g, color: S(i + 1), data: buckets.map(([, lo, hi]) => pct(a.filter(r => r.days >= lo && r.days <= hi).length, a.length)) }; }), { percent: true });
  const mk = ["DE", "UK", "US", "FR"]; const B = RET.filter(r => retMatch(r, { ignoreMarket: true }));
  const bl = ["Resellable", "Customer damaged", "No comment left"]; const bf = [r => r.disposition === "SELLABLE", r => r.disposition === "CUSTOMER_DAMAGED", r => r.comment_kind === "no_comment"];
  chart("b4", "bar", bl, mk.map((m, i) => { const a = B.filter(r => r.market === m); return { label: m, color: S(i + 1), data: bf.map(f => pct(a.filter(f).length, a.length)) }; }), { percent: true });
  const ms = T("MultiSize_Kept_Refunded").filter(r => r.line === "Classic" && r.outcome === "kept some, refunded some" && (F.market === "All EU" || r.market === F.market));
  const combos = ["S+M", "M+L", "S+L"];
  chart("b5", "bar", combos, [["Kept the smaller size", 0], ["Kept the larger size", 1]].map(([lab, idx], i) => ({ label: lab, color: S(i + 1), data: combos.map(c => ms.filter(r => r.sizes_ordered === c && r.sizes_kept === c.split("+")[idx]).reduce((s, r) => s + num(r.orders), 0)) })));
};

/* ---- 7. Product integrity ---- */
// Listing-fix suggestions live in the private sheet (Dash_Text), not in this public code.
const textRows = kind => T("Dash_Text").filter(r => r.kind === kind);
R.integrity = () => {
  const A = RET.filter(r => retMatch(r) && r.comment_kind === "free_text");
  const tc = {}; A.forEach(r => r.themeList.forEach(t => tc[t] = (tc[t] || 0) + 1));
  const skip = ["size_too_small", "size_too_big", "size_unclear", "changed_mind_other", "unclassified", "non_informative", "bracketing_multi_order", "wrong_size_received"];
  const th = Object.keys(tc).filter(t => !skip.includes(t)).sort((a, b) => tc[b] - tc[a]);
  setView(returnFilters(), `<h2 class="view-title">Product integrity</h2>
    <p class="lede">Returns that are about the product itself, not size or a change of mind. Each pain point has a suggested listing fix. Claims about the product need checking with the product team before they go live.</p>
    <div class="kpis">${kpi("Returns with a written comment", fmt(A.length))}${kpi("Mention a product issue", fp(pct(A.filter(r => r.themeList.some(t => th.includes(t))).length, A.length)))}
      ${kpi("Graded defective on return", fp(pct(RET.filter(r => retMatch(r) && r.disposition === "DEFECTIVE").length, RET.filter(r => retMatch(r)).length)))}</div>
    <div class="grid">
      ${card("p1", "Product pain points in comments", "% of returns with a written comment.", "", "", true)}
      ${card("p2", "New vs legacy SKUs", "% of each group's commented returns.", "", "", true)}
      ${htmlCard("From pain point to listing fix", "Most mentioned first, for the current filters.", `<div id="fixes"></div>`, "w12")}
    </div>`);
  chart("p1", "bar", th.map(tn), [{ label: "% of commented returns", data: th.map(t => pct(tc[t], A.length)), color: S(1) }], { percent: true, horizontal: true, n: [th.map(t => tc[t])] });
  const B = RET.filter(r => retMatch(r, { ignoreStock: true }) && r.comment_kind === "free_text");
  chart("p2", "bar", th.slice(0, 10).map(tn), ["new", "legacy"].map((s, i) => { const a = B.filter(r => r.stock === s); return { label: nice(s), color: S(i + 1), data: th.slice(0, 10).map(t => pct(a.filter(r => r.themeList.includes(t)).length, a.length)) }; }), { percent: true, horizontal: true });
  $("#fixes").innerHTML = textRows("fix").map(r => [r.key, r.title, r.text]).sort((a, b) => (tc[b[0]] || 0) - (tc[a[0]] || 0))
    .map(([k, n, f]) => `<div class="fix"><b>${esc(n)}</b><span>${esc(f)}</span><span class="muted" style="text-align:right">${fmt(tc[k] || 0)}</span></div>`).join("");
};

/* ---- 8. Size ---- */
R.size = () => {
  const L = LINES.filter(r => lineMatch(r, { ignoreStock: true }) && (F.basket !== "All" || r.basket === "single"));
  setView(orderFilters({ noSku: true }), `<h2 class="view-title">Size</h2>
    <p class="lede">Is each size running large or small? Single-vest orders show the clean refund rate per size (unless you pick another order type). Two-size orders show which size parents keep.</p>
    <div class="grid">
      ${card("z1", "% refunded by size: new vs legacy SKUs", F.basket === "All" ? "Single-vest orders only." : "Order type: " + esc(nice(F.basket)), "")}
      ${card("z2", "Comments: 'too big' share of size complaints", "Of comments saying too big or too small, the % saying too big. Above 50% = runs large.", "")}
      ${card("z3", "Two-size orders: which size was kept", "Classic 2026, orders where one size was returned.", "")}
      ${card("z4", "'Too big' vs 'too small' comments by size", "Count of returns (returns data, last 12 months, Return reasons filters).", "")}
    </div>`);
  const r = st => SZ.map(z => { const a = L.filter(x => x.size === z && x.stock_type === st); return pct(a.reduce((s, x) => s + x.lines_refunded, 0), a.reduce((s, x) => s + x.order_lines, 0)); });
  const n = st => SZ.map(z => L.filter(x => x.size === z && x.stock_type === st).reduce((s, x) => s + x.order_lines, 0));
  chart("z1", "bar", SZ, [{ label: "New (LIM) SKUs", data: r("new"), color: S(1) }, { label: "Legacy SKUs", data: r("legacy"), color: S(2) }], { percent: true, n: [n("new"), n("legacy")] });
  const sd = T("Size_Direction"); const mk = F.market === "All EU" ? "DE" : F.market;
  const sdv = st => SZ.map(z => { const x = sd.find(y => y.market === mk && y.size === z && y.stock === st); return x ? +x.big_share_of_directional_pct : null; });
  const sdn = st => SZ.map(z => { const x = sd.find(y => y.market === mk && y.size === z && y.stock === st); return x ? num(x.too_big_mentions) + num(x.too_small_mentions) : 0; });
  chart("z2", "bar", SZ, [{ label: "New (LIM) SKUs", data: sdv("new"), color: S(1) }, { label: "Legacy SKUs", data: sdv("legacy"), color: S(2) }], { percent: true, max: 100, n: [sdn("new"), sdn("legacy")] });
  charts.z2 && ($("#z2").closest(".card").querySelector(".sub").textContent = `${mk}: of comments saying too big or too small, the % saying too big. Above 50% = runs large.${["DE", "US", "UK"].includes(mk) ? "" : " (Only DE, US and UK have this cut.)"}`);
  const ms = T("MultiSize_Kept_Refunded").filter(x => x.line === "Classic" && x.outcome === "kept some, refunded some" && (F.market === "All EU" || x.market === F.market));
  const combos = ["S+M", "M+L", "S+L"];
  chart("z3", "bar", combos, [["Kept the smaller size", 0], ["Kept the larger size", 1]].map(([lab, idx], i) => ({ label: lab, color: S(i + 1), data: combos.map(c => ms.filter(x => x.sizes_ordered === c && x.sizes_kept === c.split("+")[idx]).reduce((s, x) => s + num(x.orders), 0)) })));
  const A = RET.filter(x => retMatch(x, { ignoreSize: true }));
  chart("z4", "bar", SZ, [["Too big", "size_too_big"], ["Too small", "size_too_small"]].map(([lab, t], i) => ({ label: lab, color: S(i + 1), data: SZ.map(z => A.filter(x => x.size === z && x.themeList.includes(t)).length) })));
};

/* ---- 9. Platforms ---- */
R.platform = () => {
  const rs = T("Region_Summary"), off = T("OffAmazon_Returns");
  const amz = {}; rs.forEach(r => { const a = amz[r.market] || (amz[r.market] = [0, 0]); a[0] += num(r.units_sold_12m); a[1] += num(r.units_sold_12m) * num(r.return_rate_pct) / 100; });
  const rows = Object.entries(amz).filter(([, a]) => a[0] >= 300).map(([m, a]) => ["Amazon " + m, pct(a[1], a[0]), a[0]]);
  off.filter(r => r.cut === "platform").forEach(r => rows.push([r.platform, Math.round(num(r.return_rate) * 1000) / 10, num(r.units_sold)]));
  rows.sort((a, b) => b[1] - a[1]);
  setView("", `<h2 class="view-title">Platforms</h2>
    <p class="lede">Return rates on Amazon versus Decathlon, Macy's and Walmart. Off-Amazon volumes are small and their windows and definitions differ (Base order data), so read them as a guide. Where a platform returns less, its listing may hold a lesson.</p>
    <div class="grid">
      ${card("pl1", "Return rate by platform", "% of units returned. Amazon: last 12 months, vests. Other platforms: all Base orders on record, vests and caps (Walmart).", "w12", "", true)}
      ${card("pl2", "Swim vests by size and platform", "% returned. Amazon = Classic, last 12 months.", "")}
      ${card("pl3", "Classic vs Signature by platform", "% returned.", "")}
      ${htmlCard("Top return reason per platform", "", `<div class="tscroll" id="plT"></div>`, "w12")}
    </div>`);
  chart("pl1", "bar", rows.map(r => r[0]), [{ label: "% returned", data: rows.map(r => r[1]), color: S(1) }], { percent: true, horizontal: true, n: [rows.map(r => r[2])] });
  const sizeName = { S: "Small", M: "Medium", L: "Large" };
  const plats = [["Amazon DE", m => rs.find(r => r.market === "DE" && r.line === "Classic")], ["Amazon UK", m => rs.find(r => r.market === "UK" && r.line === "Classic")], ["Amazon US", m => rs.find(r => r.market === "US" && r.line === "Classic")]];
  const ds = plats.map(([p, f], i) => ({ label: p, color: S(i + 1), data: SZ.map(z => { const r = f(); return r ? num(r["rate_" + z]) : null; }) }));
  const dec = off.filter(r => r.cut === "size" && r.platform === "Decathlon EU");
  ds.push({ label: "Decathlon EU", color: S(4), data: SZ.map(z => { const r = dec.find(x => x.size === sizeName[z]); return r ? Math.round(num(r.return_rate) * 1000) / 10 : null; }) });
  chart("pl2", "bar", SZ, ds, { percent: true });
  const fam = off.filter(r => r.cut === "family" && /Vest/.test(r.family));
  const pf = [...new Set(fam.map(r => r.platform))];
  chart("pl3", "bar", pf, ["Classic", "Signature"].map((l, i) => ({ label: l, color: S(i + 1), data: pf.map(p => { const r = fam.find(x => x.platform === p && x.family.endsWith(l)); return r ? Math.round(num(r.return_rate) * 1000) / 10 : null; }) })), { percent: true, n: ["Classic", "Signature"].map(l => pf.map(p => { const r = fam.find(x => x.platform === p && x.family.endsWith(l)); return r ? num(r.units_sold) : 0; })) });
  const reasons = {}; off.filter(r => r.cut === "sku" && r.top_reason).forEach(r => { const k = r.platform; (reasons[k] ||= {}); reasons[k][r.top_reason] = (reasons[k][r.top_reason] || 0) + num(r.returned); });
  $("#plT").innerHTML = `<table class="t"><tr><th>Platform</th><th>Most common reason</th><th class="n">Returned units</th></tr>` +
    Object.entries(reasons).map(([p, o]) => { const [k, v] = Object.entries(o).sort((a, b) => b[1] - a[1])[0]; return `<tr><td>${esc(p)}</td><td>${esc(k)}</td><td class="n">${fmt(v)}</td></tr>`; }).join("") +
    ["DE", "UK", "US"].map(m => { const r = T("Return_Reasons_12m").filter(x => x.market === m).sort((a, b) => num(b.units_returned) - num(a.units_returned))[0]; return r ? `<tr><td>Amazon ${m}</td><td>${esc(prettyCode(r.reason_code))}</td><td class="n">${fmt(r.units_returned)}</td></tr>` : ""; }).join("") + "</table>";
};

/* ---- 10. Competitors ---- */
R.competitors = () => {
  const cr = T("Competitor_Reviews");
  const mk = F.cmarket || "All";
  const A = cr.filter(r => mk === "All" || r.market === mk);
  const agg = pol => { const o = {}; A.filter(r => r.polarity === pol).forEach(r => o[r.topic] = (o[r.topic] || 0) + num(r.parent_mentions)); return Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 12); };
  const neg = agg("negative"), pos = agg("positive");
  setView(`<label>Country<select data-f="cmarket">${["All", ...uniq(cr, "market")].map(o => `<option ${o === mk ? "selected" : ""}>${o}</option>`).join("")}</select></label>
    <div class="note">Titan review topics for competing vests (summaries only, no review text). UK data is thin.</div>`,
    `<h2 class="view-title">Competitors</h2>
    <p class="lede">What shoppers dislike and like about competing vests. Dislikes are pain points Limmys can answer in its listings (without naming anyone); likes are features to make sure our listings show.</p>
    <div class="grid">
      ${card("c1", "What buyers dislike", "Review mentions across competitor vests.", "", "", true)}
      ${card("c2", "What buyers like", "Review mentions across competitor vests.", "", "", true)}
      ${htmlCard("Pain points we can answer", "Top competitor complaints and the matching Limmys point.", `<div id="ans"></div>`, "w12")}
      ${htmlCard("By competitor", "", `<div class="tscroll" id="compT"></div>`, "w12")}
    </div>`);
  chart("c1", "bar", neg.map(x => x[0]), [{ label: "Negative mentions", data: neg.map(x => x[1]), color: S(2) }], { horizontal: true });
  chart("c2", "bar", pos.map(x => x[0]), [{ label: "Positive mentions", data: pos.map(x => x[1]), color: S(1) }], { horizontal: true });
  $("#ans").innerHTML = neg.slice(0, 8).map(([t, n]) => `<div class="fix"><b>${esc(t)}</b><span>${esc((textRows("answer").find(r => r.key === t) || {}).text || "Check our listing covers this clearly.")}</span><span class="muted" style="text-align:right">${fmt(n)}</span></div>`).join("");
  const br = {}; A.forEach(r => { const k = r.market + "|" + r.brand + "|" + r.style; const b = br[k] || (br[k] = { neg: [], pos: [] }); (r.polarity === "negative" ? b.neg : b.pos).push(r.summary_no_quotes || r.topic); });
  $("#compT").innerHTML = `<table class="t"><tr><th>Country</th><th>Brand</th><th>Product</th><th>Disliked</th><th>Liked</th></tr>` +
    Object.entries(br).map(([k, b]) => { const [m, brand, style] = k.split("|"); return `<tr><td>${esc(m)}</td><td>${esc(brand)}</td><td>${esc(style)}</td><td>${esc(b.neg.slice(0, 4).join("; "))}</td><td>${esc(b.pos.slice(0, 4).join("; "))}</td></tr>`; }).join("") + "</table>";
};

/* ---- 11. Our reviews ---- */
R.reviews = () => {
  const ro = T("Reviews_Own");
  setView("", `<h2 class="view-title">Our reviews</h2>
    <p class="lede">What our own reviews praise and criticise (Titan review topics, summaries only). Star impact shows how much a topic lifts or drags the average rating.</p>
    <div class="grid">${card("v1", "Topics in our reviews", "Share of review mentions, positive vs negative.", "w12", "", true)}
    ${htmlCard("Detail", "", `<div class="tscroll" id="revT"></div>`, "w12")}</div>`);
  const topics = [...new Set(ro.map(r => r.topic))];
  chart("v1", "bar", topics, ["positive", "negative"].map((p, i) => ({ label: p === "positive" ? "Positive" : "Negative", color: S(i + 1), data: topics.map(t => { const r = ro.find(x => x.topic === t && x.polarity === p); return r ? +r.parent_share_pct : 0; }) })), { percent: true, horizontal: true });
  $("#revT").innerHTML = `<table class="t"><tr><th>Country</th><th>Product</th><th>Polarity</th><th>Topic</th><th class="n">Mentions</th><th class="n">Share</th><th class="n">Star impact</th></tr>` +
    ro.map(r => `<tr><td>${esc(r.market)}</td><td>${esc(r.asin_scope)}</td><td>${esc(r.polarity)}</td><td>${esc(r.topic)}</td><td class="n">${fmt(r.parent_mentions)}</td><td class="n">${fp(r.parent_share_pct)}</td><td class="n">${esc(r.star_impact)}</td></tr>`).join("") + "</table>";
};

F.cmarket = "All";
initAuth();
})();

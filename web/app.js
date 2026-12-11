/* Claude dashboard: fetches /api/dashboard every 30 s and draws it.
   Charts are uPlot for scales, axes and the cursor; bars are drawn by hand so
   they follow the mark specs (<= 24px, 4px rounded top, 2px gaps in stacks). */

// ---------- helpers ----------
const $ = (sel, el = document) => el.querySelector(sel);
const SVG_NS = "http://www.w3.org/2000/svg";

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "style") el.style.cssText = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

function icon(name) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(SVG_NS, "use");
  use.setAttribute("href", "#i-" + name);
  svg.append(use);
  return svg;
}

const safeUrl = u => (typeof u === "string" && /^https:\/\/[^\s"'<>]+$/.test(u) ? u : null);
const sum = a => a.reduce((s, v) => s + (v || 0), 0);
const addArrays = (...arrs) => arrs[0].map((_, i) => sum(arrs.map(a => a[i])));

// ---------- colors ----------
/** Canvas needs concrete colors: resolve a token (light-dark(), oklch, var()) to sRGB once per theme. */
const probe = $("#probe");
const pixel = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
const colorCache = new Map();

function rgbOf(expr) {
  let v = colorCache.get(expr);
  if (v) return v;
  probe.style.color = expr;
  pixel.clearRect(0, 0, 1, 1);
  pixel.fillStyle = getComputedStyle(probe).color;
  pixel.fillRect(0, 0, 1, 1);
  const [r, g, b] = pixel.getImageData(0, 0, 1, 1).data;
  v = [r, g, b];
  colorCache.set(expr, v);
  return v;
}
const css = name => `rgb(${rgbOf(`var(${name})`).join(", ")})`;
const alpha = (color, a) => `rgba(${rgbOf(color).join(", ")}, ${a})`;

// ---------- theme ----------
const root = document.documentElement;
const darkQuery = matchMedia("(prefers-color-scheme: dark)");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const THEME_REVEAL_MS = 520;
const themeKey = () => root.dataset.theme || (darkQuery.matches ? "dark" : "light");

function syncThemeControl() {
  const current = root.dataset.theme || "system";
  document.querySelectorAll("#theme input").forEach(i => (i.checked = i.value === current));
}

function redraw() {
  colorCache.clear();
  if (state.data) render(state.data);
}

/** Switch theme; with View Transitions, the new theme grows out of the control as a circle. */
function setTheme(theme, origin) {
  const apply = () => {
    if (theme === "system") delete root.dataset.theme;
    else root.dataset.theme = theme;
    try {
      if (theme === "system") localStorage.removeItem("theme");
      else localStorage.setItem("theme", theme);
    } catch (e) {
      console.warn("theme not saved", e);
    }
    redraw();
  };
  if (!document.startViewTransition || reduceMotion.matches || !origin) return apply();
  const r = origin.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  document.startViewTransition(apply).ready.then(() => {
    root.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: THEME_REVEAL_MS, easing: "cubic-bezier(0.16, 1, 0.3, 1)", pseudoElement: "::view-transition-new(root)" },
    );
  });
}

// ---------- formatting ----------
const DAY = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" });
const HM = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const WHEN = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const SPAN_DAYS = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const SPAN_HOURS = new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });
const SPAN_YEAR = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
const RANGE_WORDS = { "24h": "24 hours", "7d": "7 days", "30d": "30 days", "90d": "90 days", "1y": "year" };

const fmt = {
  int: n => (n == null ? "–" : Math.round(n).toLocaleString()),
  compact(n) {
    if (n == null) return "–";
    const a = Math.abs(n);
    if (a >= 1e9) return (n / 1e9).toFixed(a >= 1e10 ? 0 : 1) + "B";
    if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e7 ? 0 : 1) + "M";
    if (a >= 1e4) return (n / 1e3).toFixed(0) + "K";
    if (a >= 1e3) return (n / 1e3).toFixed(1) + "K";
    return Number.isInteger(n) ? String(n) : n.toFixed(1);
  },
  usd(n) {
    if (n == null) return "–";
    if (n === 0) return "$0";
    if (n >= 1000) return "$" + Math.round(n).toLocaleString();
    if (n >= 10) return "$" + n.toFixed(0);
    return "$" + n.toFixed(2);
  },
  usd2: n => (n == null ? "–" : "$" + n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })),
  pct: (r, d = 0) => (r == null ? "–" : (r * 100).toFixed(d) + "%"),
  pct100: (p, d = 0) => (p == null ? "–" : p.toFixed(d) + "%"),
  hours(x) {
    if (x == null) return "–";
    if (x < 1) return Math.round(x * 60) + "m";
    if (x < 48) return x.toFixed(1) + "h";
    return (x / 24).toFixed(1) + "d";
  },
  dur(ms) {
    if (ms == null) return "–";
    const m = Math.round(ms / 60000);
    if (m < 60) return m + "m";
    const hh = Math.floor(m / 60);
    if (hh < 48) return hh + "h " + (m % 60) + "m";
    return Math.floor(hh / 24) + "d " + (hh % 24) + "h";
  },
  ago(t) {
    if (!t) return "never";
    const s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 60) return Math.round(s) + "s ago";
    if (s < 3600) return Math.round(s / 60) + "m ago";
    if (s < 172800) return Math.round(s / 3600) + "h ago";
    return Math.round(s / 86400) + "d ago";
  },
  until(t) {
    if (!t) return "";
    const ms = t - Date.now();
    return ms <= 0 ? "Reset" : "Resets in " + fmt.dur(ms);
  },
  when: t => (t ? WHEN.format(new Date(t)) : "–"),
};

function bucketLabel(t, d) {
  const dt = new Date(t);
  if (d.unit === "hour") {
    const s = DAY.format(dt) + ", " + HM.format(dt);
    return d.step > 1 ? s + "–" + HM.format(new Date(t + d.step * 3600e3)) : s;
  }
  if (d.unit === "day") return DAY.format(dt);
  return "Week of " + DAY.format(dt);
}

function scopeText(d) {
  const f = d.range === "24h" ? SPAN_HOURS : d.range === "1y" ? SPAN_YEAR : SPAN_DAYS;
  return f.formatRange(new Date(d.start), new Date(d.now));
}

// ---------- colors: fixed per entity, never by rank ----------
const MODEL_SLOT = { "Opus 5.5": 1, "Fable 5.2": 2, "Fable 5.1": 3, "Haiku 5.5": 4, "Sonnet 5.5": 5, "Opus 5": 6 };
const slot = n => css("--s" + n);
const modelColor = m => (MODEL_SLOT[m] ? slot(MODEL_SLOT[m]) : css("--other"));

/** Keep the six known models; fold the rest into "Other" (summed). */
function foldModels(byModel, models) {
  const known = models.filter(m => MODEL_SLOT[m]).sort((a, b) => MODEL_SLOT[a] - MODEL_SLOT[b]);
  const rest = models.filter(m => !MODEL_SLOT[m]);
  const series = known.map(m => ({ label: m, color: modelColor(m), values: byModel[m] }));
  if (rest.length) series.push({ label: "Other", color: css("--other"), values: addArrays(...rest.map(m => byModel[m])) });
  return series;
}

// ---------- tooltip and toast ----------
const tipEl = $("#tip");
function showTip(title, rows, x, y, total) {
  const kids = [
    h("div", { class: "t" }, title),
    ...rows.map(r => h("div", { class: "r" }, h("i", { style: `background:${r.color}` }), h("b", null, r.value), h("span", null, r.label))),
  ];
  if (total) kids.push(h("div", { class: "r total" }, h("i"), h("b", null, total.value), h("span", null, total.label)));
  tipEl.replaceChildren(...kids);
  tipEl.hidden = false;
  const w = tipEl.offsetWidth, hh = tipEl.offsetHeight;
  let left = x + 14, top = y + 14;
  if (left + w > innerWidth - 8) left = x - w - 14;
  if (top + hh > innerHeight - 8) top = y - hh - 14;
  tipEl.style.left = Math.max(8, left) + "px";
  tipEl.style.top = Math.max(8, top) + "px";
}
const hideTip = () => (tipEl.hidden = true);

const TOAST_MS = 2200;
function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.hidden = true), TOAST_MS);
}

// ---------- time chart ----------
function niceTop(v) {
  if (!(v > 0)) return 1;
  const mag = 10 ** Math.floor(Math.log10(v));
  for (const f of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (f * mag >= v * 1.02) return f * mag;
  return 10 * mag;
}

const HOUR_SPLITS = [1 / 60, 15 / 60, 1, 4, 24, 168, 720, 8760];
const HOUR_TICKS = new Map([[1 / 60, "1m"], [15 / 60, "15m"], [1, "1h"], [4, "4h"], [24, "1d"], [168, "7d"], [720, "30d"], [8760, "1y"]]);

function logRange(u) {
  let lo = Infinity, hi = 0;
  for (let k = 1; k < u.data.length; k++) for (const v of u.data[k]) if (v > 0) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  if (!isFinite(lo)) return [1 / 60, 24];
  const below = HOUR_SPLITS.filter(v => v <= lo), above = HOUR_SPLITS.filter(v => v >= hi);
  return [below.length ? below[below.length - 1] : lo / 2, above.length ? above[0] : hi * 2];
}

function roundTop(ctx, x, y, w, hgt, r) {
  ctx.moveTo(x, y + hgt);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + hgt);
  ctx.closePath();
}

class TimeChart {
  constructor(el, height, opts = {}) {
    this.el = el;
    this.height = height;
    this.sync = opts.sync !== false;
    this.hidden = new Set();
    this.hovered = false;
    el.addEventListener("pointerenter", () => (this.hovered = true));
    el.addEventListener("pointerleave", () => {
      this.hovered = false;
      hideTip();
      if (this.band) this.band.style.display = "none";
    });
    new ResizeObserver(() => this.resize()).observe(el);
  }

  resize() {
    if (!this.u) return;
    const w = this.el.clientWidth;
    if (w && w !== this.u.width) this.u.setSize({ width: w, height: this.height });
  }

  set(spec) {
    this.spec = spec;
    const sig = JSON.stringify([spec.kind, spec.series.map(s => s.label + s.color), spec.yRange, spec.step, themeKey(), spec.x.length]);
    const data = [spec.x.map(t => t / 1000), ...spec.series.map(s => s.values.map(v => (v == null ? null : v)))];
    if (this.u && sig === this.sig) {
      this.u.setData(data);
      return;
    }
    if (this.u) this.u.destroy();
    this.sig = sig;
    this.el.replaceChildren();
    if (!spec.x.length) {
      this.u = null;
      this.el.append(h("div", { class: "empty" }, spec.empty || "No data in this range yet"));
      return;
    }
    this.u = new uPlot(this.options(spec), data, this.el);
    this.band = h("div", { class: "hoverband" });
    this.u.over.append(this.band);
    spec.series.forEach((s, i) => this.hidden.has(s.label) && this.u.setSeries(i + 1, { show: false }));
  }

  toggle(label) {
    const i = this.spec.series.findIndex(s => s.label === label);
    if (i < 0 || !this.u) return;
    if (this.hidden.has(label)) this.hidden.delete(label);
    else this.hidden.add(label);
    this.u.setSeries(i + 1, { show: !this.hidden.has(label) });
  }

  options(spec) {
    const bars = spec.kind === "bars";
    const pts = spec.kind === "points";
    const ink2 = css("--ink-2"), grid = css("--grid"), axis = css("--axis"), surface = css("--surface");
    const font = `500 11px ${getComputedStyle(document.body).fontFamily}`;
    const half = bars && spec.step ? spec.step / 2000 : 0;
    const self = this;
    return {
      width: this.el.clientWidth || 600,
      height: this.height,
      padding: [10, 8, 0, 4],
      legend: { show: false },
      select: { show: false },
      cursor: {
        sync: this.sync ? { key: "time", setSeries: false } : undefined,
        x: !bars && !pts, y: false,
        drag: { x: false, y: false, setScale: false },
        points: bars ? { show: false } : { size: pts ? 12 : 9, width: 2, stroke: () => surface, fill: (u, i) => spec.series[i - 1].color },
      },
      scales: {
        x: { time: true, range: (u, min, max) => (spec.xRange ? [spec.xRange[0] / 1000, spec.xRange[1] / 1000] : min == null ? [0, 1] : [min - half, max + half]) },
        y: pts ? { distr: 3, log: 10, range: (u) => logRange(u) } : {
          range: (u) => {
            if (spec.yRange) return spec.yRange;
            let top = 0;
            const n = u.data[0].length;
            for (let i = 0; i < n; i++) {
              let t = 0;
              for (let k = 1; k < u.data.length; k++) {
                if (!u.series[k].show) continue;
                const v = u.data[k][i] || 0;
                t = bars ? t + v : Math.max(t, v);
              }
              top = Math.max(top, t);
            }
            return [0, niceTop(top)];
          },
        },
      },
      axes: [
        { stroke: ink2, font, grid: { show: false }, ticks: { stroke: axis, width: 1, size: 4 }, border: { show: true, stroke: axis, width: 1 }, space: 64 },
        { stroke: ink2, font, size: 52, space: 28, grid: { stroke: grid, width: 1 }, ticks: { show: false }, values: (u, vals) => vals.map(v => spec.yFmt(v)),
          splits: pts ? (u, ai, min, max) => HOUR_SPLITS.filter(v => v >= min * 0.999 && v <= max * 1.001) : undefined,
          filter: pts ? (u, splits) => splits : undefined },
      ],
      series: [
        {},
        ...spec.series.map(s => ({
          label: s.label,
          stroke: s.color,
          width: 2,
          fill: spec.kind === "area" ? alpha(s.color, 0.1) : undefined,
          paths: bars || pts ? () => null : undefined,
          points: pts ? { show: true, size: 11, width: 2, stroke: surface, fill: s.color } : { show: false },
          spanGaps: !!spec.spanGaps,
        })),
      ],
      hooks: {
        draw: bars ? [u => self.drawBars(u)] : [],
        setCursor: [u => self.cursor(u)],
      },
    };
  }

  drawBars(u) {
    const { ctx } = u;
    const dpr = devicePixelRatio || 1;
    const xs = u.data[0];
    const n = xs.length;
    if (!n) return;
    const pxStep = n > 1 ? Math.abs(u.valToPos(xs[1], "x", true) - u.valToPos(xs[0], "x", true)) : u.bbox.width / 3;
    const bw = Math.max(dpr, Math.min(24 * dpr, pxStep * 0.72));
    this.barWidth = bw / dpr;
    const gap = 2 * dpr, r = 4 * dpr;
    ctx.save();
    ctx.beginPath();
    ctx.rect(u.bbox.left, u.bbox.top, u.bbox.width, u.bbox.height);
    ctx.clip();
    for (let i = 0; i < n; i++) {
      const cx = u.valToPos(xs[i], "x", true);
      let top = -1;
      for (let k = 1; k < u.data.length; k++) if (u.series[k].show && (u.data[k][i] || 0) > 0) top = k;
      let base = 0;
      for (let k = 1; k < u.data.length; k++) {
        if (!u.series[k].show) continue;
        const v = u.data[k][i] || 0;
        if (v <= 0) continue;
        const yb = u.valToPos(base, "y", true) - (base > 0 ? gap : 0);
        let yt = u.valToPos(base + v, "y", true);
        if (yb - yt < dpr) yt = yb - dpr;
        ctx.fillStyle = this.spec.series[k - 1].color;
        ctx.beginPath();
        roundTop(ctx, cx - bw / 2, yt, bw, yb - yt, k === top ? Math.min(r, (yb - yt), bw / 2) : 0);
        ctx.fill();
        base += v;
      }
    }
    ctx.restore();
  }

  cursor(u) {
    if (!this.hovered) return;
    const i = u.cursor.idx;
    if (i == null || u.cursor.left < 0) {
      hideTip();
      if (this.band) this.band.style.display = "none";
      return;
    }
    const spec = this.spec;
    if (spec.kind === "bars" && this.band) {
      const w = (this.barWidth || 12) + 8;
      this.band.style.display = "block";
      this.band.style.left = u.valToPos(u.data[0][i], "x") - w / 2 + "px";
      this.band.style.width = w + "px";
    }
    const order = spec.kind === "bars" ? [...spec.series.keys()].reverse() : [...spec.series.keys()];
    const rows = order
      .filter(k => u.series[k + 1].show)
      .map(k => ({ color: spec.series[k].color, label: spec.series[k].label, raw: u.data[k + 1][i] }))
      .filter(r => !((spec.spanGaps || spec.kind === "points") && r.raw == null))
      .map(r => ({ ...r, value: r.raw == null ? "–" : spec.yFmt(r.raw, true) }));
    const t = u.data[0][i] * 1000;
    let title = spec.label ? spec.label(t) : fmt.when(t);
    if (spec.names) title = `${spec.names[i]} · merged ${fmt.when(t)}`;
    if (!rows.length) return hideTip();
    const total = spec.kind === "bars" && rows.length > 1 ? { label: "total", value: spec.yFmt(sum(rows.map(r => r.raw)), true) } : null;
    const rect = u.over.getBoundingClientRect();
    showTip(title, rows, rect.left + u.cursor.left, rect.top + u.cursor.top, total);
  }
}

// ---------- cards ----------
const cards = [];

function card(span, title, sub, aside) {
  const subEl = h("p", { class: "card-sub" }, sub || "");
  const el = h("article", { class: span ? `card span-${span}` : "card" },
    h("header", { class: "card-head" }, h("div", { class: "titles" }, h("h3", { class: "card-title" }, title), subEl), aside));
  return { el, subEl };
}

/** Rebuild children of `wrap` and give focus back to the control that had it (by data-focus-key). */
function replaceKeepingFocus(wrap, ...kids) {
  const key = wrap.contains(document.activeElement) ? document.activeElement.dataset.focusKey : null;
  wrap.replaceChildren(...kids);
  if (key) wrap.querySelector(`[data-focus-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}

/** A time-series card: build(d) returns the chart spec, or null to show the empty note. */
function chartCard({ span = 6, title, sub, height = 180, build, sync = true }) {
  const viewBtn = h("button", { class: "icon-btn", type: "button", "aria-pressed": "false" });
  const c = card(span, title, "", viewBtn);
  const legend = h("div", { class: "legend" });
  const chartEl = h("div", { class: "chart", style: `min-height:${height}px` });
  const tableEl = h("div", { class: "tablewrap scroll", hidden: true });
  c.el.append(legend, chartEl, tableEl);
  const chart = new TimeChart(chartEl, height, { sync });
  let lastSpec = null, legendSig = "";
  const setView = asTable => {
    tableEl.hidden = !asTable;
    chartEl.hidden = asTable;
    legend.hidden = asTable;
    viewBtn.setAttribute("aria-pressed", String(asTable));
    viewBtn.replaceChildren(icon(asTable ? "chart" : "table"), h("span", null, asTable ? "Chart" : "Table"));
    viewBtn.title = asTable ? "Show as a chart" : "Show as a table";
    if (asTable && lastSpec) renderTable(lastSpec);
  };
  setView(false);
  viewBtn.addEventListener("click", () => setView(tableEl.hidden));
  function renderTable(spec) {
    const head = h("tr", null, h("th", { scope: "col" }, "Time"), spec.series.map(s => h("th", { class: "num", scope: "col" }, s.label)));
    const rows = spec.x.map((t, i) => h("tr", null, h("td", null, spec.label ? spec.label(t) : fmt.when(t)),
      spec.series.map(s => h("td", { class: "num" }, s.values[i] == null ? "–" : spec.yFmt(s.values[i], true)))));
    tableEl.replaceChildren(h("table", null, h("thead", null, head), h("tbody", null, rows.reverse())));
  }
  cards.push(d => {
    const spec = build(d);
    c.subEl.textContent = typeof sub === "function" ? sub(d, spec) : sub || "";
    if (!spec) return;
    lastSpec = spec;
    const multi = spec.series.length > 1;
    const sig = multi ? spec.series.map(s => s.label + s.color).join("|") + spec.kind : "";
    if (sig !== legendSig) {
      legendSig = sig;
      replaceKeepingFocus(legend, ...(multi ? spec.series.map(s => h("button", {
        type: "button", class: "legend-item", "aria-pressed": String(!chart.hidden.has(s.label)), "data-focus-key": s.label,
        onclick: e => { chart.toggle(s.label); e.currentTarget.setAttribute("aria-pressed", String(!chart.hidden.has(s.label))); },
      }, h("i", { class: spec.kind === "bars" ? "sw" : "sw line", style: `background:${s.color}` }), s.label)) : []));
    }
    chart.set(spec);
    if (!tableEl.hidden) renderTable(spec);
  });
  return c.el;
}

function barsCard({ span = 3, title, sub, rows: getRows, value = fmt.int, empty = "Nothing in this range" }) {
  const c = card(span, title, "");
  const body = h("div", { class: "card-body" });
  c.el.append(body);
  cards.push(d => {
    const rows = getRows(d) || [];
    c.subEl.textContent = typeof sub === "function" ? sub(d) : sub || "";
    if (!rows.length) return body.replaceChildren(h("div", { class: "empty" }, empty));
    const max = Math.max(...rows.map(r => r.n), 1);
    body.replaceChildren(h("div", { class: "bars" }, rows.map(r => [
      h("span", { class: "lbl", title: r.label }, r.label),
      h("span", { class: "track" }, h("b", { style: `width:${(100 * r.n) / max}%;${r.color ? "background:" + r.color : ""}` })),
      h("span", { class: "num" }, value(r.n), r.extra ? h("small", null, r.extra) : null),
    ])));
  });
  return c.el;
}

function tableCard({ span = 6, title, sub, cols, rows: getRows, onRow, rowKey, sortKey, maxHeight = true, empty = "Nothing in this range" }) {
  const c = card(span, title, "");
  const wrap = h("div", { class: "tablewrap card-body" + (maxHeight ? " scroll" : "") });
  c.el.append(wrap);
  let sort = { key: sortKey, asc: false }, last = [];
  function render() {
    const rows = [...last];
    if (sort.key) {
      const col = cols.find(x => x.key === sort.key);
      const get = col.sortValue || (r => r[col.key]);
      rows.sort((a, b) => {
        const va = get(a), vb = get(b);
        const cmp = va == null ? 1 : vb == null ? -1 : va < vb ? -1 : va > vb ? 1 : 0;
        return sort.asc ? cmp : -cmp;
      });
    }
    if (!rows.length) return wrap.replaceChildren(h("div", { class: "empty" }, empty));
    const head = h("tr", null, cols.map(col => {
      const active = sort.key === col.key;
      return h("th", { class: col.num ? "num" : null, scope: "col", "aria-sort": active ? (sort.asc ? "ascending" : "descending") : null },
        col.sort === false ? col.label : h("button", {
          type: "button", class: "sort", "data-focus-key": "sort:" + col.key,
          onclick: () => { sort = { key: col.key, asc: active ? !sort.asc : false }; render(); },
        }, col.label));
    }));
    const body = rows.map(r => h("tr", { class: onRow ? "clickable" : null, onclick: onRow ? e => !e.target.closest("a") && onRow(r) : null },
      cols.map(col => h("td", { class: [col.num ? "num" : "", col.cls || ""].join(" ").trim() || null, title: col.title ? col.title(r) : null },
        col.action && onRow
          ? h("button", { type: "button", class: "cell-btn", "data-focus-key": "row:" + rowKey(r) }, col.render ? col.render(r) : r[col.key])
          : col.render ? col.render(r) : col.fmt ? col.fmt(r[col.key]) : r[col.key] ?? "–"))));
    replaceKeepingFocus(wrap, h("table", null, h("thead", null, head), h("tbody", null, body)));
  }
  cards.push(d => {
    last = getRows(d) || [];
    c.subEl.textContent = typeof sub === "function" ? sub(d) : sub || "";
    render();
  });
  return c.el;
}

function link(url, text) {
  const u = safeUrl(url);
  return u ? h("a", { href: u, target: "_blank", rel: "noopener noreferrer" }, text) : text;
}

function heatCard({ span = 6 }) {
  const c = card(span, "When you prompt", "Prompts by weekday and hour, local time");
  const grid = h("div", { class: "heat", role: "img" });
  const ramp = h("div", { class: "ramp", "aria-hidden": "true" });
  c.el.append(grid, ramp);
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const steps = [100, 200, 300, 400, 500, 600, 700];
  const hour = n => String(n).padStart(2, "0");
  cards.push(d => {
    const m = d.breakdowns.heatmap;
    const max = Math.max(1, ...m.flat());
    const color = v => (v ? css("--seq-" + steps[Math.min(6, Math.floor((v / max) * 6.999))]) : css("--empty"));
    let peak = { v: 0, di: 0, hr: 0 };
    const kids = [h("span")];
    for (let hr = 0; hr < 24; hr++) kids.push(h("span", { class: "hr" }, hr % 6 === 0 ? hour(hr) : ""));
    m.forEach((row, di) => {
      kids.push(h("span", null, days[di]));
      row.forEach((v, hr) => {
        if (v > peak.v) peak = { v, di, hr };
        const cell = h("span", { class: "cell", style: `background:${color(v)}` });
        cell.addEventListener("pointermove", e => showTip(`${days[di]} ${hour(hr)}:00–${hour(hr + 1)}:00`,
          [{ color: color(v), value: fmt.int(v), label: "prompts" }], e.clientX, e.clientY));
        cell.addEventListener("pointerleave", hideTip);
        kids.push(cell);
      });
    });
    grid.setAttribute("aria-label", peak.v
      ? `Prompts by weekday and hour. Busiest hour: ${days[peak.di]} ${hour(peak.hr)}:00 with ${peak.v} prompts.`
      : "No prompts in this range.");
    grid.replaceChildren(...kids);
    ramp.replaceChildren("Fewer", ...steps.map(s => h("i", { style: `background:${css("--seq-" + s)}` })), `More (max ${max})`);
  });
  return c.el;
}

// ---------- KPI tiles ----------
const SPARK_H = 30;
function sparkline(values, color, { zero = true } = {}) {
  const vals = values.map(v => (v == null ? null : v));
  const nums = vals.filter(v => v != null);
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 100 ${SPARK_H}`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  if (nums.length < 2) return svg;
  const max = Math.max(...nums), min = zero ? Math.min(0, ...nums) : Math.min(...nums);
  const pts = vals.map((v, i) => (v == null ? null : [(i / (vals.length - 1)) * 100, SPARK_H - 2 - ((v - min) / (max - min || 1)) * (SPARK_H - 4)]));
  const d = pts.filter(Boolean).map((p, i) => (i ? "L" : "M") + p[0].toFixed(2) + " " + p[1].toFixed(2)).join(" ");
  const first = pts.find(Boolean), lastp = [...pts].reverse().find(Boolean);
  const area = document.createElementNS(SVG_NS, "path");
  area.setAttribute("d", `${d} L${lastp[0]} ${SPARK_H} L${first[0]} ${SPARK_H} Z`);
  area.setAttribute("fill", alpha(color, 0.12));
  const line = document.createElementNS(SVG_NS, "path");
  line.setAttribute("d", d);
  line.setAttribute("fill", "none");
  line.setAttribute("stroke", color);
  line.setAttribute("stroke-width", "1.5");
  line.setAttribute("vector-effect", "non-scaling-stroke");
  line.setAttribute("stroke-linejoin", "round");
  svg.append(area, line);
  return svg;
}

const KPIS = [
  { key: "cost", label: "API-equivalent cost", f: fmt.usd, spark: d => addArrays(...Object.values(d.series.cost_by_model), d.x.map(() => 0)) },
  { key: "tokens", label: "Tokens", f: fmt.compact, spark: d => addArrays(d.series.tokens.input, d.series.tokens.output, d.series.tokens.cache_read, d.series.tokens.cache_write) },
  { key: "output", label: "Output tokens", f: fmt.compact, spark: d => d.series.tokens.output },
  { key: "cache_hit", label: "Cache hit rate", f: v => fmt.pct(v, 1), pts: true, spark: d => d.series.cache_hit },
  { key: "sessions", label: "Sessions", f: fmt.int, spark: d => d.series.sessions },
  { key: "prompts", label: "Prompts", f: fmt.int, spark: d => d.series.prompts },
  { key: "busy_hours", label: "Agent working time", f: fmt.hours, spark: d => d.series.busy_hours },
  { key: "tool_calls", label: "Tool calls", f: fmt.compact, sub: k => fmt.pct(k.tool_error_rate, 1) + " failed", spark: d => addArrays(d.series.tool_calls, d.series.subagent_tool_calls) },
  { key: "prs_merged", label: "PRs merged", f: fmt.int, sub: k => k.prs_opened + " opened", spark: d => addArrays(d.series.prs_merged_claude, d.series.prs_merged_other) },
  { key: "ttm_median_h", label: "Median time to merge", f: fmt.hours, sub: k => "ready to merge " + fmt.hours(k.ready_to_merge_median_h), spark: d => d.series.ttm_median_h },
  { key: "reviews_given", label: "Reviews given", f: fmt.int, sub: k => "first review on mine " + fmt.hours(k.first_review_median_h), spark: d => d.series.reviews_given },
  { key: "artifacts", label: "Artifact publishes", f: fmt.int, sub: k => k.artifacts_distinct + " artifacts", spark: d => addArrays(d.series.artifacts_new, d.series.artifacts_updated) },
];

const KPI_GROUPS = [
  { title: "Spend", keys: ["cost", "tokens", "output", "cache_hit"] },
  { title: "Work", keys: ["sessions", "prompts", "busy_hours", "tool_calls"] },
  { title: "Shipping", keys: ["prs_merged", "ttm_median_h", "reviews_given", "artifacts"] },
];

function deltaEl(k, cur, prev, words) {
  if (cur == null || prev == null) return null;
  let dir, text;
  if (k.pts) {
    const diff = (cur - prev) * 100;
    dir = diff >= 0 ? "up" : "down";
    text = `${Math.abs(diff).toFixed(1)} pts`;
  } else if (prev > 0) {
    const ch = (cur - prev) / prev;
    dir = ch >= 0 ? "up" : "down";
    text = `${Math.abs(ch * 100).toFixed(0)}%`;
  } else if (cur > 0) {
    dir = "new";
    text = "new";
  } else return null;
  return h("span", { class: "delta", "data-dir": dir, title: `Previous ${words}: ${k.f(prev)}` },
    dir === "new" ? null : h("span", { class: "sr-only" }, dir === "up" ? "up " : "down "), text);
}

function kpiSection() {
  const byKey = new Map(KPIS.map(k => [k.key, k]));
  const cells = [];
  const groups = KPI_GROUPS.map(g => h("div", { class: "card kpi-group" },
    h("h3", null, g.title),
    h("div", { class: "kpi-grid" }, g.keys.map(key => {
      const k = byKey.get(key);
      const cell = { k, value: h("div", { class: "kpi-value" }), meta: h("div", { class: "kpi-meta" }), spark: h("div", { class: "kpi-spark" }) };
      cells.push(cell);
      return h("div", { class: "kpi" }, h("div", { class: "kpi-label" }, k.label), cell.value, cell.meta, cell.spark);
    }))));
  cards.push(d => {
    const words = RANGE_WORDS[d.range] || d.range;
    const color = css("--s1");
    for (const { k, value, meta, spark } of cells) {
      const cur = d.kpis[k.key];
      value.textContent = k.f(cur);
      const sub = k.sub ? k.sub(d.kpis) : "";
      meta.replaceChildren(...[deltaEl(k, cur, d.previous[k.key], words), sub ? h("span", null, sub) : null].filter(Boolean));
      spark.replaceChildren(sparkline(k.spark(d), color, { zero: !k.pts }));
    }
  });
  return h("div", { class: "kpis" }, groups);
}

// ---------- seats ----------
const seatName = n => (n === 1 ? "Seat 1 · home" : "Seat " + n);
const LIMIT_NAMES = { "5h": "5-hour window", "7d": "Weekly, all models" };
const limitName = kind => LIMIT_NAMES[kind] || `Weekly, ${kind}`;

function statusOf(p) {
  if (p >= 90) return ["critical", "near limit"];
  if (p >= 70) return ["warning", "high"];
  return ["ok", "ok"];
}

function meter({ name, pct, value, status, foot, fill, ticks = true }) {
  const clamped = Math.min(100, Math.max(0, pct || 0));
  return h("div", { class: "meter" },
    h("span", { class: "meter-name" }, name),
    h("span", { class: "meter-val" }, h("b", null, value), status ? h("span", { class: "status", "data-status": status[0] }, status[1]) : null),
    h("span", { class: ticks ? "meter-bar ticks" : "meter-bar", role: "meter", "aria-valuenow": Math.round(clamped), "aria-valuemin": 0, "aria-valuemax": 100, "aria-label": `${name}: ${value}` },
      h("b", { style: `--p:${clamped}%;--fill:${fill}` })),
    foot ? h("span", { class: "meter-foot" }, foot) : null);
}

function seatCards() {
  const wrap = h("div", { class: "seats" });
  cards.push(d => {
    const seats = d.seats.current;
    if (!seats.length) {
      return wrap.replaceChildren(h("div", { class: "card" }, h("div", { class: "empty" },
        "No quota readings yet. They appear once Claude Code's status line or claude-usage writes its cache.")));
    }
    wrap.replaceChildren(...seats.map(s => {
      const c = card(null, seatName(s.n), [s.email, s.role].filter(Boolean).join(" · "),
        h("span", { class: "card-aside" }, s.updated ? "Read " + fmt.ago(s.updated) : "No reading yet"));
      const meters = s.limits.map(l => {
        const status = statusOf(l.percent);
        return meter({ name: limitName(l.kind), pct: l.percent, value: fmt.pct100(l.percent), status, foot: fmt.until(l.resets_at),
          fill: `var(--${status[0] === "ok" ? "good" : status[0]})` });
      });
      const e = s.extra;
      if (e) {
        meters.push(meter({ name: "Extra usage this month", pct: e.limit ? (100 * e.used) / e.limit : 0, ticks: false,
          value: e.limit ? `${fmt.usd2(e.used)} of ${fmt.usd2(e.limit)}` : `${fmt.usd2(e.used)} spent`,
          foot: e.limit ? "" : "No cap set", fill: `var(--s${Math.min(s.n, 8)})` }));
      }
      c.el.append(h("div", { class: "meters" }, meters));
      return c.el;
    }));
  });
  return wrap;
}

/** One line per seat for limit `kind` (or per seat and model limit when kind is "model"). */
function seatSpec(d, pick, yFmt, yRange) {
  const lines = [];
  for (const [n, kinds] of Object.entries(d.seats.samples)) {
    for (const [kind, pts] of Object.entries(kinds)) {
      const which = pick(kind);
      if (!which) continue;
      lines.push({ label: which === true ? seatName(+n) : `${seatName(+n)} · ${kind}`, n: +n, pts });
    }
  }
  return lineSpec(lines, yFmt, yRange, [d.start, d.now]);
}

function lineSpec(lines, yFmt, yRange, xRange) {
  const xs = [...new Set(lines.flatMap(l => l.pts.map(p => p[0])))].sort((a, b) => a - b);
  const series = lines.map((l, i) => {
    const m = new Map(l.pts.map(p => [p[0], p[1]]));
    return { label: l.label, color: l.color || slot(Math.min(8, l.slot || l.n || i + 1)), values: xs.map(t => (m.has(t) ? m.get(t) : null)) };
  });
  // Quota history only exists while the dashboard runs: start the axis at the first reading.
  if (xRange && xs.length) xRange = [Math.max(xRange[0], xs[0] - 60e3), xRange[1]];
  return { kind: "lines", x: xs, series, yFmt, yRange, xRange, spanGaps: true, empty: "Collecting. The history fills in while the dashboard runs." };
}

// ---------- layout ----------
function section(id, title, note, ...kids) {
  const noteEl = h("p", { class: "section-note" });
  const el = h("section", { id, "aria-labelledby": id + "-h" },
    h("div", { class: "section-head" }, h("h2", { id: id + "-h" }, title), noteEl), ...kids);
  if (typeof note === "function") cards.push(d => (noteEl.textContent = note(d) || ""));
  else if (note) noteEl.textContent = note;
  return el;
}

function build() {
  const yInt = (v, full) => (full ? fmt.int(v) : fmt.compact(v));
  const yUsd = (v, full) => (full ? fmt.usd2(v) : fmt.usd(v));
  const yTok = (v, full) => (full ? fmt.int(v) : fmt.compact(v));
  const yPct = (v, full) => fmt.pct100(v, full ? 1 : 0);
  const stepMs = d => (d.unit === "hour" ? d.step * 3600e3 : d.unit === "day" ? 86400e3 : 7 * 86400e3);
  const bars = (d, series, yFmt) => ({ kind: "bars", x: d.x, step: stepMs(d), label: t => bucketLabel(t, d), series, yFmt });
  const series1 = (d, label, values) => bars(d, [{ label, color: slot(1), values }], yInt);
  const prLink = r => link(r.url, `${r.repo.split("/").pop()}#${r.number} ${r.title}`);

  $("#main").append(
    section("overview", "Overview", d => `Change is against the previous ${RANGE_WORDS[d.range] || d.range}.`, kpiSection()),

    section("seats", "Seats", d => (d.seats.since ? `History since ${fmt.when(d.seats.since)}` : "No history yet"),
      seatCards(),
      h("div", { class: "grid" },
        chartCard({ span: 6, title: "5-hour window used", sub: "Per seat. Resets every five hours.", height: 160,
          build: d => seatSpec(d, k => k === "5h", yPct, [0, 100]) }),
        chartCard({ span: 6, title: "Weekly limit used", sub: "Per seat, all models.", height: 160,
          build: d => seatSpec(d, k => k === "7d", yPct, [0, 100]) }),
        chartCard({ span: 6, title: "Model weekly limits", sub: "Per seat, for models with their own limit.", height: 160,
          build: d => seatSpec(d, k => k !== "5h" && k !== "7d" && "model", yPct, [0, 100]) }),
        chartCard({ span: 6, title: "Extra usage spent this month", sub: "Billed beyond the plan, per seat.", height: 160,
          build: d => lineSpec(Object.entries(d.seats.extra).map(([n, pts]) => ({ label: seatName(+n), n: +n, pts: pts.map(p => [p[0], p[1]]) })), yUsd, null, [d.start, d.now]) }),
      )),

    section("tokens", "Tokens and cost", null, h("div", { class: "grid" },
      chartCard({ span: 8, title: "API-equivalent cost by model", height: 236,
        sub: d => `What these tokens would cost at API list prices: ${fmt.usd2(d.kpis.cost)} in this range.`,
        build: d => bars(d, foldModels(d.series.cost_by_model, d.series.models), yUsd) }),
      tableCard({ span: 4, title: "Models", sub: "Select a column to sort.", sortKey: "cost",
        rows: d => d.breakdowns.models,
        cols: [
          { key: "model", label: "Model", render: r => h("span", null, h("i", { class: "swatch", style: `background:${modelColor(r.model)}` }), r.model) },
          { key: "cost", label: "Cost", num: true, fmt: fmt.usd },
          { key: "output", label: "Output", num: true, fmt: fmt.compact },
          { key: "cache_read", label: "Cache read", num: true, fmt: fmt.compact },
          { key: "messages", label: "Calls", num: true, fmt: fmt.int },
        ] }),
      chartCard({ span: 6, title: "Output tokens by model", sub: "Includes thinking tokens.",
        build: d => bars(d, foldModels(d.series.output_by_model, d.series.models), yTok) }),
      chartCard({ span: 6, title: "Prompt tokens",
        sub: d => `Cache hit rate ${fmt.pct(d.kpis.cache_hit, 1)}: the share of prompt tokens read from cache.`,
        build: d => bars(d, [
          { label: "Cache read", color: slot(1), values: d.series.tokens.cache_read },
          { label: "Cache write", color: slot(2), values: d.series.tokens.cache_write },
          { label: "Uncached input", color: slot(3), values: d.series.tokens.input },
        ], yTok) }),
    )),

    section("activity", "Activity", null, h("div", { class: "grid" },
      chartCard({ span: 4, title: "Active sessions", sub: "Sessions with a main-thread response.", build: d => series1(d, "Sessions", d.series.sessions) }),
      chartCard({ span: 4, title: "Prompts", sub: "Typed prompts and slash commands, from prompt history.",
        build: d => bars(d, [{ label: "Prompts", color: slot(1), values: d.series.prompts }, { label: "Slash commands", color: slot(2), values: d.series.commands }], yInt) }),
      chartCard({ span: 4, title: "Agent working time", sub: "Hours the agent spent on turns.",
        build: d => ({ ...series1(d, "Hours", d.series.busy_hours), yFmt: v => fmt.hours(v) }) }),
      heatCard({ span: 6 }),
      tableCard({ span: 6, title: "Projects", sub: "Top 12 by working folder. Select a column to sort.", sortKey: "cost", maxHeight: false,
        rows: d => d.breakdowns.projects.slice(0, 12),
        cols: [
          { key: "project", label: "Project", cls: "title" },
          { key: "sessions", label: "Sessions", num: true, fmt: fmt.int },
          { key: "busy_hours", label: "Agent time", num: true, fmt: fmt.hours },
          { key: "output", label: "Output", num: true, fmt: fmt.compact },
          { key: "cost", label: "Cost", num: true, fmt: fmt.usd },
        ] }),
      tableCard({ span: 12, title: "Sessions", sub: "Most recent first. Select a session to copy its resume command.", sortKey: "last",
        rows: d => d.tables.sessions,
        rowKey: r => r.session_id,
        onRow: r => {
          const cmd = `claude --resume ${r.session_id}`;
          if (!navigator.clipboard) return toast(cmd);
          navigator.clipboard.writeText(cmd).then(() => toast("Copied: " + cmd), () => toast("Could not copy. Run: " + cmd));
        },
        cols: [
          { key: "title", label: "Session", cls: "title", action: true, render: r => r.title || r.session_id.slice(0, 8), title: r => `Copy claude --resume ${r.session_id}` },
          { key: "project", label: "Project" },
          { key: "account", label: "Seat", render: r => (r.account ? String(r.account) : "?") },
          { key: "started", label: "Started", fmt: fmt.when },
          { key: "last", label: "Last active", fmt: fmt.ago },
          { key: "busy", label: "Agent time", num: true, fmt: v => fmt.dur(v) },
          { key: "cost", label: "Cost", num: true, fmt: fmt.usd },
          { key: "output", label: "Output", num: true, fmt: fmt.compact },
          { key: "tools", label: "Tools", num: true, fmt: fmt.int },
          { key: "context", label: "Peak context", num: true, fmt: fmt.compact },
          { key: "compactions", label: "Compactions", num: true, fmt: fmt.int },
          { key: "models", label: "Models", sort: false, render: r => r.models.join(" + ") },
        ] }),
    )),

    section("tools", "Tools", null, h("div", { class: "grid" },
      chartCard({ span: 6, title: "Tool calls",
        sub: d => `${fmt.int(sum(d.series.tool_errors))} failed (${fmt.pct(d.kpis.tool_error_rate, 1)}).`,
        build: d => bars(d, [{ label: "Main thread", color: slot(1), values: d.series.tool_calls }, { label: "Subagents", color: slot(2), values: d.series.subagent_tool_calls }], yInt) }),
      barsCard({ span: 6, title: "Top tools", sub: "Calls, with the share that failed.",
        rows: d => d.breakdowns.tools.map(r => ({ label: r.label.replace(/^mcp__/, "mcp:"), n: r.n, extra: r.errors ? fmt.pct(r.errors / r.n, 1) + " failed" : "" })) }),
      barsCard({ span: 3, title: "Shell commands", sub: "First command of each Bash call.", rows: d => d.breakdowns.bash.map(r => ({ label: r.label, n: r.n })) }),
      barsCard({ span: 3, title: "Skills", rows: d => d.breakdowns.skills.map(r => ({ label: r.label, n: r.n })) }),
      barsCard({ span: 3, title: "MCP servers", rows: d => d.breakdowns.mcp.map(r => ({ label: r.label, n: r.n, extra: r.errors ? fmt.pct(r.errors / r.n, 0) + " failed" : "" })) }),
      barsCard({ span: 3, title: "Subagents", sub: "Agent calls by type.", rows: d => d.breakdowns.agents.map(r => ({ label: r.label, n: r.n })) }),
    )),

    section("prs", "Pull requests", d => (d.filters && state.project ? `Repo ${state.project}` : ""), h("div", { class: "grid" },
      chartCard({ span: 6, title: "PRs merged", sub: d => `${fmt.int(d.kpis.prs_merged)} merged and ${fmt.int(d.kpis.prs_opened)} opened in this range.`,
        build: d => bars(d, [{ label: "Says Claude Code", color: slot(1), values: d.series.prs_merged_claude }, { label: "Other", color: css("--other"), values: d.series.prs_merged_other }], yInt) }),
      chartCard({ span: 6, title: "Time to merge",
        sub: d => `One dot per merged PR: hours from opened to merged, log scale. Median ${fmt.hours(d.kpis.ttm_median_h)}.`,
        build: d => {
          const p = d.series.ttm_points;
          return { kind: "points", x: p.map(r => r[0]), xRange: [d.start, d.now], names: p.map(r => r[3]), yFmt: (v, full) => (full ? fmt.hours(v) : HOUR_TICKS.get(v) || fmt.hours(v)), empty: "No merged PRs in this range",
            series: [
              { label: "Says Claude Code", color: slot(1), values: p.map(r => (r[2] ? r[1] : null)) },
              { label: "Other", color: css("--other"), values: p.map(r => (r[2] ? null : r[1])) },
            ] };
        } }),
      barsCard({ span: 4, title: "Time to merge, spread", sub: "Opened to merged, my PRs merged in this range.", rows: d => d.series.ttm_histogram.map(r => ({ label: r.label, n: r.n })) }),
      chartCard({ span: 4, title: "Reviews given", sub: "Other people's PRs I first reviewed.", build: d => series1(d, "Reviews", d.series.reviews_given) }),
      chartCard({ span: 4, title: "Org PRs merged per week", sync: false,
        sub: d => {
          const w = d.org.weeks;
          if (!d.org.org) return "Set github_org in the config to chart this.";
          const last = w.length > 1 ? w[w.length - 2] : w[0];
          return last ? `${d.org.org}: ${fmt.pct(last.merged ? last.merged_claude / last.merged : null)} said Generated with Claude Code last full week.` : d.org.org;
        },
        build: d => ({ kind: "bars", x: d.org.weeks.map(w => w.week), step: 7 * 86400e3, label: t => "Week of " + DAY.format(new Date(t)), yFmt: yInt,
          empty: "No org data yet",
          series: [
            { label: "Says Claude Code", color: slot(1), values: d.org.weeks.map(w => w.merged_claude) },
            { label: "Other", color: css("--other"), values: d.org.weeks.map(w => w.merged - w.merged_claude) },
          ] }) }),
      tableCard({ span: 6, title: "My open PRs", sub: d => `${d.tables.open_prs.length} open`, sortKey: "created",
        rows: d => d.tables.open_prs,
        cols: [
          { key: "title", label: "PR", cls: "title", render: prLink, title: r => r.title },
          { key: "draft", label: "State", render: r => h("span", { class: "pill" }, r.draft ? "draft" : "ready") },
          { key: "created", label: "Age", num: true, fmt: t => fmt.dur(Date.now() - t), sortValue: r => -r.created },
          { key: "reviews", label: "Reviews", num: true, fmt: fmt.int },
          { key: "additions", label: "+/−", num: true, render: r => `+${fmt.compact(r.additions)} −${fmt.compact(r.deletions)}` },
        ] }),
      tableCard({ span: 6, title: "Merged in this range", sortKey: "merged",
        rows: d => d.tables.merged_prs,
        cols: [
          { key: "title", label: "PR", cls: "title", render: prLink, title: r => r.title },
          { key: "merged", label: "Merged", fmt: fmt.when },
          { key: "ttm", label: "Open to merge", num: true, render: r => fmt.dur(r.merged - r.created), sortValue: r => r.merged - r.created },
          { key: "claude", label: "Claude Code", render: r => (r.claude ? "yes" : "no") },
        ] }),
    )),

    section("artifacts", "Artifacts", null, h("div", { class: "grid" },
      chartCard({ span: 6, title: "Artifact publishes", sub: "From Artifact tool calls and publish-artifact runs in Claude Code.",
        build: d => bars(d, [{ label: "New", color: slot(1), values: d.series.artifacts_new }, { label: "Update", color: slot(2), values: d.series.artifacts_updated }], yInt) }),
      tableCard({ span: 6, title: "Artifacts", sortKey: "last",
        rows: d => d.tables.artifacts,
        cols: [
          { key: "path", label: "Artifact", cls: "title", render: r => link(r.url, (r.path ? r.path.split("/").pop() : "") || r.url.split("/").pop()), title: r => r.session_title || "" },
          { key: "session_title", label: "Session", cls: "title", render: r => r.session_title || "–" },
          { key: "publishes", label: "Publishes", num: true, fmt: fmt.int },
          { key: "last", label: "Last", fmt: fmt.ago },
        ] }),
    )),
  );
}

/** Highlight the section in view. Chrome does this in CSS (scroll-target-group); elsewhere, an observer. */
function initNav() {
  if (CSS.supports("scroll-target-group: auto")) return;
  const links = new Map([...document.querySelectorAll(".sections a")].map(a => [a.hash.slice(1), a]));
  const io = new IntersectionObserver(entries => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      links.forEach((a, id) => (id === e.target.id ? a.setAttribute("aria-current", "location") : a.removeAttribute("aria-current")));
    }
  }, { rootMargin: "-20% 0px -70% 0px" });
  links.forEach((_, id) => document.getElementById(id) && io.observe(document.getElementById(id)));
}

// ---------- footer ----------
function renderFooter(d) {
  const tasks = Object.entries(d.status || {}).map(([name, st]) => h("span", { class: "task", "data-state": st.error ? "error" : st.last_ok ? "ok" : "wait" },
    `${name}: `, st.error ? `failed ${fmt.ago(st.last_error * 1000)} (${st.error})` : st.last_ok ? `ok ${fmt.ago(st.last_ok * 1000)}` : "waiting"));
  const hl = d.health;
  $("#footer").replaceChildren(
    h("div", { class: "tasks" }, tasks),
    h("p", null, `Transcripts since ${fmt.when(hl.first_message)}, prompts since ${fmt.when(hl.first_prompt)}. `,
      `${fmt.int(hl.rows.messages)} responses, ${fmt.int(hl.rows.tool_calls)} tool calls, ${fmt.int(hl.rows.prs)} PRs. `,
      `Store ${fmt.compact(hl.db_bytes)}B. Query ${d.query_ms} ms.`),
  );
}

// ---------- state, fetch, refresh ----------
const params = new URLSearchParams(location.search);
const state = { range: params.get("range") || "7d", account: params.get("account") || "", project: params.get("project") || "", data: null, fetchedAt: 0, failing: false };
const FETCH_TIMEOUT_MS = 20e3;
const REFRESH_MS = 30e3;
const STALE_MS = 90e3;

function syncControls() {
  document.querySelectorAll("#range button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v === state.range)));
}

function fillSelect(sel, options, value) {
  const sig = JSON.stringify([options, value]);
  if (sel.dataset.sig === sig) return;
  sel.dataset.sig = sig;
  const keep = sel.firstElementChild;
  sel.replaceChildren(keep, ...options.map(([v, label]) => h("option", { value: v }, label)));
  if (value && !options.some(([v]) => v === value)) sel.append(h("option", { value }, value));
  sel.value = value;
}

function render(d) {
  fillSelect($("#account"), d.filters.accounts.map(a => [String(a.n), seatName(a.n)]), state.account);
  fillSelect($("#project"), d.filters.projects.map(p => [p, p]), state.project);
  $("#scope-range").textContent = scopeText(d);
  for (const fn of cards) {
    try { fn(d); } catch (e) { console.error(e); }
  }
  renderFooter(d);
}

let inflight = null;
async function load() {
  if (inflight) inflight.abort();
  const ctrl = (inflight = new AbortController());
  const q = new URLSearchParams({ range: state.range });
  if (state.account) q.set("account", state.account);
  if (state.project) q.set("project", state.project);
  document.body.classList.add("loading");
  try {
    const res = await fetch("/api/dashboard?" + q, { signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(FETCH_TIMEOUT_MS)]) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const d = await res.json();
    state.data = d;
    state.fetchedAt = Date.now();
    state.failing = false;
    render(d);
  } catch (e) {
    if (ctrl.signal.aborted) return;
    state.failing = true;
    console.warn("dashboard fetch failed", { query: q.toString(), error: e.name === "TimeoutError" ? "timed out" : e.message });
  } finally {
    if (inflight === ctrl) {
      document.body.classList.remove("loading");
      tickLive();
    }
  }
}

function tickLive() {
  const el = $("#live");
  if (state.failing) {
    el.dataset.state = "down";
    el.textContent = "Server unreachable, retrying";
  } else if (state.fetchedAt) {
    el.dataset.state = Date.now() - state.fetchedAt > STALE_MS ? "stale" : "live";
    el.textContent = "Updated " + fmt.ago(state.fetchedAt);
  }
}

function setFilter(key, value) {
  state[key] = value;
  const q = new URLSearchParams();
  if (state.range !== "7d") q.set("range", state.range);
  if (state.account) q.set("account", state.account);
  if (state.project) q.set("project", state.project);
  history.replaceState(null, "", (q.toString() ? "?" + q : location.pathname) + location.hash);
  syncControls();
  load();
}

$("#range").addEventListener("click", e => e.target.dataset.v && setFilter("range", e.target.dataset.v));
$("#account").addEventListener("change", e => setFilter("account", e.target.value));
$("#project").addEventListener("change", e => setFilter("project", e.target.value));
$("#theme").addEventListener("change", e => setTheme(e.target.value, e.target.closest("label")));
darkQuery.addEventListener("change", () => !root.dataset.theme && redraw());
document.addEventListener("visibilitychange", () => !document.hidden && Date.now() - state.fetchedAt > 15e3 && load());
setInterval(() => !document.hidden && load(), REFRESH_MS);
setInterval(tickLive, 1000);

build();
syncControls();
syncThemeControl();
initNav();
Promise.race([document.fonts.load(`500 11px "Hanken Grotesk"`), new Promise(r => setTimeout(r, 1500))]).finally(load);

"use strict";

/* ============================================================
   Grafikët e përbashkët (SVG, pa varësi).
     Charts.line(el, { points:[{ts,pct}], label, unit, max, reference })
     Charts.bars(el, { rows:[{label, values:[a,b]}], series:[{name,color}], format })
   Çdo grafik ka: kursor me vlerën, përshkrim për lexuesit e ekranit dhe
   «Shiko si tabelë». Ngjyrat: --chart-1 (reale), --chart-2 (të simuluara).
   ============================================================ */
const Charts = (window.Charts = (() => {
  const esc = (t) => UI.esc(I18n.t(String(t)));
  const nice = (v) => { const p = Math.pow(10, Math.floor(Math.log10(v || 1))); return [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= v) || v; };

  function frame(el, head, rows) {
    el.classList.add("chart");
    el.insertAdjacentHTML("beforeend", `<div class="chart-tip" hidden></div>
      <details class="chart-table"><summary>Shiko si tabelë</summary><div class="table-scroll"><table class="tbl"><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>
      <tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div></details>`);
    return el.querySelector(".chart-tip");
  }
  function hover(el, tip, xs, text) {
    const svg = el.querySelector("svg"), cursor = svg.querySelector(".chart-cursor");
    const show = (i) => {
      const W = svg.viewBox.baseVal.width, box = svg.getBoundingClientRect(), k = box.width / W;
      cursor.setAttribute("x1", xs[i]); cursor.setAttribute("x2", xs[i]); cursor.style.opacity = 1;
      tip.hidden = false; tip.innerHTML = text(i);
      tip.style.left = Math.max(4, Math.min(box.width - tip.offsetWidth - 4, xs[i] * k - tip.offsetWidth / 2)) + "px";
    };
    const hide = () => { tip.hidden = true; cursor.style.opacity = 0; };
    svg.onpointermove = (e) => {
      const b = svg.getBoundingClientRect(), x = ((e.clientX - b.left) / b.width) * svg.viewBox.baseVal.width;
      show(xs.reduce((m, v, i) => (Math.abs(v - x) < Math.abs(xs[m] - x) ? i : m), 0));
    };
    svg.onpointerleave = hide;
    let at = 0;
    svg.onkeydown = (e) => { if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return; e.preventDefault(); at = Math.max(0, Math.min(xs.length - 1, at + (e.key === "ArrowRight" ? 1 : -1))); show(at); };
    svg.onblur = hide;
  }

  function line(el, { points, label, unit = "%", max = 100, reference = null, height = 170, time = (ts) => UI.hm(ts), dashedFrom = null }) {
    el.innerHTML = "";
    const W = Math.max(280, el.clientWidth || 480), HH = height, L = 34, R = 12, T = 12, B = 24;
    const x = (i) => L + (points.length > 1 ? (i / (points.length - 1)) * (W - L - R) : (W - L - R) / 2);
    const y = (v) => T + (1 - Math.min(max, v) / max) * (HH - T - B);
    const xs = points.map((_, i) => x(i));
    const path = (a, b) => points.slice(a, b).map((p, i) => `${i ? "L" : "M"}${x(a + i).toFixed(1)} ${y(p.pct).toFixed(1)}`).join("");
    const cut = dashedFrom ?? points.length;
    const every = Math.max(1, Math.ceil(points.length / Math.floor((W - L) / 62)));
    el.innerHTML = `<svg viewBox="0 0 ${W} ${HH}" role="img" tabindex="0" aria-label="${esc(label)}">
      ${[0, max / 2, max].map((v) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 7}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join("")}
      ${points.map((p, i) => (i % every ? "" : `<text x="${xs[i]}" y="${HH - 6}" text-anchor="${i ? "middle" : "start"}">${esc(time(p.ts))}</text>`)).join("")}
      <path class="area" d="${path(0)}L${xs.at(-1)} ${y(0)}L${xs[0]} ${y(0)}Z"/>
      <path class="ln" d="${path(0, cut)}"/>${cut < points.length ? `<path class="ln est" d="${path(Math.max(0, cut - 1))}"/>` : ""}
      ${reference ? `<line class="ref" x1="${L}" x2="${W - R}" y1="${y(reference.value)}" y2="${y(reference.value)}"/><text class="ref-t" x="${W - R}" y="${y(reference.value) - 5}" text-anchor="end">${esc(reference.name)} ${reference.value}${unit}</text>` : ""}
      <line class="chart-cursor" y1="${T}" y2="${HH - B}"/><circle class="dot" cx="${xs.at(-1)}" cy="${y(points.at(-1).pct)}" r="4.5"/></svg>`;
    const tip = frame(el, ["Koha", label], points.map((p) => [time(p.ts), p.pct + unit]));
    hover(el, tip, xs, (i) => `<b>${points[i].pct}${unit}</b> ${esc(time(points[i].ts))}`);
  }

  function bars(el, { rows, series, label, format = (v) => v, height = 190 }) {
    el.innerHTML = "";
    const total = (r) => r.values.reduce((a, b) => a + b, 0), top = nice(Math.max(1, ...rows.map(total)));
    const W = Math.max(280, el.clientWidth || 480), HH = height, L = 44, R = 8, T = 12, B = 24;
    const band = (W - L - R) / rows.length, bw = Math.min(24, band * 0.66), y = (v) => T + (1 - v / top) * (HH - T - B);
    const xs = rows.map((_, i) => L + band * (i + 0.5)), every = Math.max(1, Math.ceil(rows.length / Math.floor((W - L) / 46)));
    el.innerHTML = `${series.length > 1 ? `<div class="chart-legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join("")}</div>` : ""}
      <svg viewBox="0 0 ${W} ${HH}" role="img" tabindex="0" aria-label="${esc(label)}">
      ${[0, top / 2, top].map((v) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 7}" y="${y(v) + 4}" text-anchor="end">${esc(format(v))}</text>`).join("")}
      ${rows.map((r, i) => {
        let base = 0;
        const shown = r.values.map((v, k) => [v, k]).filter(([v]) => v > 0);
        return shown.map(([v, k], n) => {
          const y1 = y(base + v), h = Math.max(1, y(base) - y1 - (n ? 2 : 0)), last = n === shown.length - 1, q = last ? Math.min(4, bw / 2, h) : 0, x0 = xs[i] - bw / 2;
          base += v;
          return `<path fill="${series[k].color}" d="M${x0} ${y1 + h}V${y1 + q}Q${x0} ${y1} ${x0 + q} ${y1}H${x0 + bw - q}Q${x0 + bw} ${y1} ${x0 + bw} ${y1 + q}V${y1 + h}Z"/>`;
        }).join("");
      }).join("")}
      ${rows.map((r, i) => (i % every ? "" : `<text x="${xs[i]}" y="${HH - 6}" text-anchor="middle">${esc(r.label)}</text>`)).join("")}
      <line class="chart-cursor" y1="${T}" y2="${HH - B}"/></svg>`;
    const tip = frame(el, ["Koha", ...series.map((s) => s.name)], rows.map((r) => [r.label, ...r.values.map(format)]));
    hover(el, tip, xs, (i) => `<b>${esc(rows[i].label)}</b>${series.map((s, k) => `<br><i style="background:${s.color}"></i>${esc(s.name)}: ${esc(format(rows[i].values[k]))}`).join("")}`);
  }
  return { line, bars };
})());

"use strict";

/* ============================================================
   Lista e vendeve — pamja e tretë e hartës (nga ParkSmart3D).
   Vendet e katit aktual si butona, sipas korsive, me filtër sipas gjendjes.
   Ngjarjet live ndryshojnë vetëm ngjyrat: rrëshqitja dhe fokusi ruhen.
   ============================================================ */
const SpotList = (window.SpotList = (() => {
  const FILTERS = { all: "Të gjitha", free: "Të lira", occupied: "Të zëna", reserved: "Të rezervuara" };
  const LABEL = { free: "i lirë", occupied: "i zënë", reserved: "i rezervuar", unknown: "pa sinjal" };
  let filter = "all";

  function render(stage, o) {
    const lot = LOTS[o.lotId];
    const sig = `${o.lotId}:${o.level}`;
    stage.classList.add("islist");
    if (stage.dataset.list !== sig || !stage.querySelector(".spot-list")) {
      stage.dataset.list = sig;
      const lanes = [];
      for (let k = lot.aisles - 1; k >= 0; k--) {
        const r = ParkGeo.laneRange(lot, k, o.level);
        let cells = "";
        for (let n = r.from; n <= r.to; n++) cells += `<button type="button" data-key="${lot.id}-P${n}">P${n}${{ ev: " ⚡", accessible: " ♿" }[Data.features[`${lot.id}-P${n}`]] || ""}</button>`;
        lanes.push(`<section><h4>Korsia ${ParkGeo.laneNo(lot, k)}</h4><div class="spot-cells">${cells}</div></section>`);
      }
      stage.innerHTML = `<div class="spot-list">
        <div class="chips">${Object.entries(FILTERS).map(([id, name]) => `<button type="button" class="chip" data-filter="${id}">${name} <b></b></button>`).join("")}</div>
        ${lanes.join("")}<p class="muted small spot-none" hidden>Asnjë vend nuk përputhet me filtrat.</p></div>`;
    }
    const box = stage.querySelector(".spot-list");
    const count = { all: 0, free: 0, occupied: 0, reserved: 0, unknown: 0 };
    let shown = 0;
    box.querySelectorAll("[data-key]").forEach((b) => {
      const key = b.dataset.key, s = o.states[key] || { status: "unknown" };
      count.all++; count[s.status]++;
      b.className = `s-${s.mine || s.myRes ? "mine" : s.status}${key === o.selected ? " sel" : ""}`;
      b.setAttribute("aria-pressed", String(key === o.selected));
      const label = I18n.t(`${key}: ${s.mine ? "vetura ime" : LABEL[s.status]}`);
      if (b.getAttribute("aria-label") !== label) { b.setAttribute("aria-label", label); b.title = label; }
      b.hidden = filter !== "all" && s.status !== filter;
      if (!b.hidden) shown++;
      b.onclick = () => o.onSelect(key);
    });
    box.querySelectorAll("section").forEach((x) => (x.hidden = !x.querySelector("[data-key]:not([hidden])")));
    box.querySelector(".spot-none").hidden = shown > 0;
    box.querySelectorAll("[data-filter]").forEach((b) => {
      const id = b.dataset.filter;
      b.classList.toggle("on", id === filter);
      b.setAttribute("aria-pressed", String(id === filter));
      b.lastElementChild.textContent = count[id];
      b.onclick = () => { filter = id; render(stage, o); };
    });
  }
  return { render };
})());

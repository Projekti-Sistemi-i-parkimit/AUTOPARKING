"use strict";

/* ============================================================
   Ekrani LCD 16×2 i maketës (Parking 1) — pasqyra e tij në faqe.

   Harta 2D dhe skena 3D e vizatojnë LCD-në me të NJËJTAT tekste si firmware-i
   (arduino/parkimi-8-sensore): dy ekranet e zakonshme që ndërrohen vetë
   (numërimi i vendeve → harta e vendeve) dhe njoftimet e shkurtra për
   hyrjen, daljen, QR-kodin, rezervimin dhe pagesën.

   Shenjat e hartës së vendeve (shkronjat e posaçme të LCD-së):
     ▢ i lirë     ■ i zënë, QR i skanuar     ▣ i zënë, pa QR
     R i rezervuar     x pa sinjal nga sensori

   Përdorimi:
     ParkLcd.idle(states)                → [rreshti1, rreshti2]
     ParkLcd.message("reserved", 3)      → ["P3 I REZERVUAR", "Ndërro vendin!"]
     ParkLcd.cells("Tani ▢ ■ R")         → 16 qeliza për vizatim
   states = { "A-P1": { status, verified }, … } si te Viewer.states().
   ============================================================ */

const ParkLcd = (() => {
  const COLS = 16, SPOTS = 6;
  const FREE = "▢", FULL = "■", WARN = "▣";

  // Numërimi i 6 vendeve të maketës nga gjendja live e faqes.
  function summary(states = {}) {
    const out = { free: 0, occupied: 0, reserved: 0, known: 0, marks: [], firstFree: 0 };
    for (let i = 1; i <= SPOTS; i++) {
      const s = states[`A-P${i}`] || {};
      let mark = "x";
      if (s.status === "free") { out.free++; mark = FREE; if (!out.firstFree) out.firstFree = i; }
      else if (s.status === "reserved") { out.reserved++; mark = "R"; }
      else if (s.status === "occupied") { out.occupied++; mark = s.verified ? FULL : WARN; }
      if (mark !== "x") out.known++;
      out.marks.push(mark);
    }
    return out;
  }

  // Ekrani i zakonshëm: 6 s numërimi, 4 s harta e vendeve (si në firmware).
  function idle(states, now = Date.now()) {
    const s = summary(states);
    if (!s.known) return ["  AUTOPARKING", "Maketa jo aktive"];
    if (Math.floor(now / 1000) % 10 < 6) {
      return [`Vende:${SPOTS}  Lira:${s.free}`, `Zëna:${s.occupied}  Rezerv:${s.reserved}`];
    }
    return ["Vend 1 2 3 4 5 6", "Tani " + s.marks.join(" ")];
  }

  // Njoftimet e shkurtra. n = numri i vendit (1–6) kur ka; states për sugjerimin
  // e vendit te mirëseardhja.
  function message(kind, n, states) {
    const p = n ? `P${n}` : "";
    switch (kind) {
      case "entry": {
        const s = summary(states);
        if (s.firstFree) return ["Mirë se vini!", `Parko te: P${s.firstFree}`];
        return s.reserved ? ["Mirë se vini!", "Vetëm rezervime"] : ["PLOT! S'ka vend", "Ju lutem prisni"];
      }
      case "exit": return ["Rrugë të mbarë!", "Mirupafshim!"];
      case "full": return ["PLOT! S'ka vend", "Ju lutem prisni"];
      case "denied": return ["NDAL! PA QR-KOD", n ? `Skano vendin ${p}` : "Skano QR-kodin"];
      case "unpaid": return ["NDAL! PA PAGESË", n ? `Paguaj: vendi ${p}` : "Paguaj faturën"];
      case "reserved": return [n ? `${p} I REZERVUAR` : "VEND I REZERVUAR", "Ndërro vendin!"];
      case "scan": return [`QR OK: vendi ${p}`, "Dalja e lejuar"];
      case "paid": return [`Pagesa OK: ${p}`, "Dalja e lejuar"];
      case "due": return [`${p}: pa pagesë`, "Paguaj faturën"];
      case "new": return ["Rezervim i ri", `Vendi ${p}`];
      default: return null;
    }
  }

  // Një rresht → saktësisht 16 qeliza (LCD-ja e vërtetë e pret tekstin e gjatë).
  const cells = (line) => Array.from(String(line ?? "")).concat(Array(COLS).fill(" ")).slice(0, COLS);

  return { COLS, SPOTS, FREE, FULL, WARN, summary, idle, message, cells };
})();

window.ParkLcd = ParkLcd;

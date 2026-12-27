"use strict";

// Fatura PDF e një parkimi të përfunduar. Kthen Buffer. Të dyja gjuhët janë
// këtu (PDF-ja s'kalon nga i18n.js). Shuma dhe statusi vijnë gati nga
// services/history.js: ky skedar vetëm i shkruan.

const PDFDocument = require("pdfkit");

const TEXT = {
  sq: {
    title: "FATURË PARKIMI", no: "Fatura nr.", made: "Gjeneruar më", customer: "Klienti", name: "Emri", phone: "Telefoni", plate: "Targa",
    parking: "Parkimi", id: "ID e parkimit", sector: "Sektori", spot: "Vendi", entry: "Hyrja", exit: "Dalja", from: "Rezervuar prej", duration: "Kohëzgjatja",
    desc: "Përshkrimi", hours: "Orë", unit: "Çmimi/orë", amount: "Shuma", line: { session: "Parkim me kohë reale", reservation: "Rezervim i papërdorur" },
    rule: "Çdo orë e nisur faturohet e plotë.", total: "TOTALI", paid: "E PAGUAR", unpaid: "E PAPAGUAR", paidAt: "Paguar më", due: "Për të paguar",
    method: { card: "kartelë bankare", ebanking: "e-banking", cash: "kesh te sporteli" }, visitor: "Vizitor", h: "orë", min: "min",
    demo: "Pagesat online në AutoParking janë demonstruese (simulim): nuk është bërë transfer i vërtetë parash.",
    legal: "Dokument informues i projektit AutoParking. Nuk është faturë fiskale.",
    lots: null,
  },
  en: {
    title: "PARKING INVOICE", no: "Invoice no.", made: "Generated on", customer: "Customer", name: "Name", phone: "Phone", plate: "Plate",
    parking: "Parking", id: "Parking ID", sector: "Sector", spot: "Spot", entry: "Entry", exit: "Exit", from: "Reserved from", duration: "Duration",
    desc: "Description", hours: "Hours", unit: "Price/hour", amount: "Amount", line: { session: "Parking by actual time", reservation: "Unused reservation" },
    rule: "Every started hour is billed in full.", total: "TOTAL", paid: "PAID", unpaid: "UNPAID", paidAt: "Paid on", due: "Amount due",
    method: { card: "bank card", ebanking: "e-banking", cash: "cash at the desk" }, visitor: "Visitor", h: "h", min: "min",
    demo: "Online payments in AutoParking are demonstrations (simulated): no real money was transferred.",
    legal: "Informational document of the AutoParking project. Not a fiscal invoice.",
    lots: { physical: "Physical model", indoor: "Indoor garage", outdoor: "Outdoor car park", building: "Multi-storey building" },
  },
};

// Shkronjat standarde të PDF-së mbulojnë WinAnsi (ë, ç, š, ž, €). Çdo gjë tjetër
// kthehet te shkronja bazë (ć → c), që emri të mos dalë me shenja të prishura.
const WIN = /[\u0020-\u007e\u00a0-\u00ff€ŠšŽžŒœŸ–—‘’“”•…]/;
const safe = (s) => [...String(s ?? "").normalize("NFC")].map((c) =>
  WIN.test(c) ? c : ({ đ: "d", Đ: "D", ł: "l", Ł: "L", ı: "i" }[c] || c.normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\u0020-\u007e]/g, "?"))).join("");

function invoicePdf({ row, customer, lot, lang = "sq", timeZone, now = Date.now() }) {
  const t = TEXT[lang];
  const fmt = new Intl.DateTimeFormat("en-GB", { timeZone, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const when = (ts) => { const p = Object.fromEntries(fmt.formatToParts(ts).map((x) => [x.type, x.value])); return `${p.day}.${p.month}.${p.year} ${p.hour}:${p.minute}`; };
  const money = (cents) => `${(cents / 100).toFixed(2)} €`;
  const span = (ms) => { const m = Math.max(1, Math.round(ms / 60_000)); return m >= 60 ? `${Math.floor(m / 60)} ${t.h} ${m % 60} ${t.min}` : `${m} ${t.min}`; };
  // E paguar VETËM kur s'ka mbetur asgjë për t'u paguar
  const paid = row.payment_status === "paid" && row.due_cents === 0;

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 50, info: { Title: `${t.title} ${row.invoice_no}`, Author: "AutoParking" } });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c)).on("end", () => resolve(Buffer.concat(chunks))).on("error", reject);

    const L = 50, R = 545, INK = "#14213a", DIM = "#5b6b85", BLUE = "#1677e6", LINE = "#d5deeb";
    const put = (s, x, y, { size = 10, bold = false, color = INK, ...o } = {}) =>
      doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(size).fillColor(color).text(safe(s), x, y, { lineBreak: false, ...o });
    const rule = (y) => doc.moveTo(L, y).lineTo(R, y).lineWidth(1).strokeColor(LINE).stroke();

    doc.roundedRect(L, 48, 38, 38, 9).fill(BLUE);
    put("P", L, 56, { size: 24, bold: true, color: "#fff", width: 38, align: "center" });
    put("AutoParking", 98, 57, { size: 20, bold: true });
    put(t.title, 300, 50, { size: 14, bold: true, width: R - 300, align: "right" });
    put(`${t.no} ${row.invoice_no}`, 300, 70, { width: R - 300, align: "right" });
    rule(104);

    const rows = (x, title, list) => {
      put(title, x, 122, { size: 12, bold: true });
      list.filter(Boolean).forEach(([k, v], i) => {
        const y = 144 + i * 18;
        put(k, x, y, { color: DIM });
        put(v, x + 92, y, { width: 150, height: 12, ellipsis: true, lineBreak: true });
      });
    };
    rows(L, t.customer, [[t.name, customer.name || t.visitor], [t.phone, customer.phone], [t.plate, row.plate], [t.made, when(now)]]);
    rows(303, t.parking, [
      [t.id, row.id.toUpperCase()],
      [t.sector, `${row.sector} · ${lot.name}`], ["", t.lots ? t.lots[lot.kind] : lot.title], [t.spot, row.key],
      row.entry_at != null ? [t.entry, when(row.entry_at)] : [t.from, when(row.date)],
      row.exit_at != null && [t.exit, when(row.exit_at)],
      row.entry_at != null && [t.duration, span(row.duration_ms)],
    ]);

    let y = 296;
    doc.rect(L, y, R - L, 24).fill("#eef4fc");
    const cells = (at, a, b, c, d, o) => {
      put(a, L + 10, at, o); put(b, 300, at, { ...o, width: 60, align: "right" });
      put(c, 370, at, { ...o, width: 80, align: "right" }); put(d, 460, at, { ...o, width: 75, align: "right" });
    };
    cells(y + 7, t.desc, t.hours, t.unit, t.amount, { bold: true });
    cells(y + 34, t.line[row.kind === "session" || row.entry_at != null ? "session" : "reservation"], row.hours ?? "–", row.unit_cents != null ? money(row.unit_cents) : "–", money(row.amount_cents));
    put(t.rule, L + 10, y + 50, { size: 8.5, color: DIM });
    y += 72; rule(y);
    put(t.total, 300, y + 14, { size: 13, bold: true });
    put(money(row.amount_cents), 400, y + 14, { size: 13, bold: true, width: 135, align: "right" });

    y += 50;
    const color = paid ? "#12805c" : "#c22f43";
    doc.roundedRect(L, y, 130, 30, 7).lineWidth(1.5).strokeColor(color).stroke();
    put(paid ? t.paid : t.unpaid, L, y + 9, { size: 13, bold: true, color, width: 130, align: "center" });
    if (paid) put(`${t.paidAt} ${when(row.paid_at)}${t.method[row.pay_method] ? ` · ${t.method[row.pay_method]}` : ""}`, 195, y + 10);
    else put(`${t.due}: ${money(row.due_cents)}`, 195, y + 10, { bold: true });

    rule(752);
    if (row.pay_method !== "cash") put(t.demo, L, 762, { size: 8.5, color: DIM });
    put(t.legal, L, 775, { size: 8.5, color: DIM });
    doc.end();
  });
}

module.exports = { invoicePdf };

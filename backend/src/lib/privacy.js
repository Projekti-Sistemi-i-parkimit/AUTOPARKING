"use strict";

// Privatësia: jashtë panelit të adminit targat dhe emrat dalin të maskuar.
//   "01-234-AB" → "01-•••-AB"   ·   "Arta Krasniqi" → "A•••"
const PUBLIC_NAMES = new Set(["Vizitor", "Simulim"]);

function maskPlate(p) {
  const s = String(p || "");
  if (!s || s === "-") return s;
  const parts = s.split("-");
  if (parts.length < 2) return s[0] + "•••";
  return [parts[0], ...parts.slice(1, -1).map((x) => "•".repeat(x.length)), parts.length > 2 ? parts.at(-1) : "•••"].join("-");
}
const maskName = (n) => (!n || PUBLIC_NAMES.has(n) ? n : `${String(n).trim()[0] || ""}•••`);

module.exports = { maskPlate, maskName };

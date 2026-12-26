"use strict";

// Nxjerr tekstet e dukshme nga kodi: çdo varg dhe çdo pjesë teksti/atributi
// brenda shablloneve HTML. ${…} zëvendësohet me {0}, {1}, … si te fjalori.
const fs = require("node:fs");
const path = require("node:path");
const acorn = require("acorn");
const walk = require("acorn-walk");

const ROOT = path.join(__dirname, "..", "..");
const DIRS = ["frontend/public/js", "frontend/shared/js", "frontend/admin/js",
  "backend/src/routes", "backend/src/services", "backend/src/middleware", "backend/src/lib"];
// lcd.js: pasqyra e LCD-së fizike mbetet shqip · assistant.js: i ka të dyja gjuhët brenda
const SKIP = /^(i18n.*|lcd|assistant)\.js$/;

const clean = (s) => s.replace(/&nbsp;/g, "\u00a0").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
function pieces(s) {
  if (!/<\/?[a-z]/i.test(s)) return [s];
  const attrs = [...s.matchAll(/(?:title|placeholder|aria-label|alt)="([^"]*)"/g)].map((m) => m[1]);
  return [...attrs, ...s.split(/<[^>]*>/).map((x) => x.replace(/<.*$/s, ""))];
}

function collect() {
  const found = new Map();
  const add = (where, raw) => {
    for (const piece of pieces(raw)) {
      let i = 0;
      const text = clean(piece).replace(/\u0001/g, () => `{${i++}}`);
      if (/\p{L}{2}/u.test(text.replace(/\{\d+\}/g, "")) && !found.has(text)) found.set(text, where);
    }
  };
  for (const dir of DIRS) for (const name of fs.readdirSync(path.join(ROOT, dir))) {
    if (!name.endsWith(".js") || SKIP.test(name)) continue;
    const src = fs.readFileSync(path.join(ROOT, dir, name), "utf8");
    const ast = acorn.parse(src, { ecmaVersion: "latest", sourceType: /^(import|export) /m.test(src) ? "module" : "script", locations: true });
    const at = (n) => `${name}:${n.loc.start.line}`;
    walk.simple(ast, {
      Literal(n) { if (typeof n.value === "string") add(at(n), n.value); },
      TemplateLiteral(n) { add(at(n), n.quasis.map((q) => q.value.cooked).join("\u0001")); },
    });
  }
  for (const site of ["public", "admin"]) {
    add(`${site}/index.html`, fs.readFileSync(path.join(ROOT, "frontend", site, "index.html"), "utf8").replace(/<script[\s\S]*?<\/script>|<!--[\s\S]*?-->/g, ""));
  }
  return found;
}

// Ngarkon i18n.js si në shfletues, me aq DOM sa i duhet
function loadI18n(lang) {
  const vm = require("node:vm");
  const window = { confirm() {}, alert() {} };
  const document = { documentElement: {}, title: "", body: { nodeType: 0 }, querySelectorAll: () => [], createTreeWalker() {} };
  const context = vm.createContext({
    window, document, URLSearchParams, location: { search: `?lang=${lang}` }, localStorage: { getItem: () => null, setItem() {} },
    MutationObserver: class { observe() {} }, NodeFilter: {}, console,
  });
  for (const f of ["i18n-en.js", "i18n.js"]) vm.runInContext(fs.readFileSync(path.join(ROOT, "frontend/shared/js", f), "utf8"), context);
  return { I18n: window.I18n, dictionary: window.I18N_EN };
}

module.exports = { collect, loadI18n };

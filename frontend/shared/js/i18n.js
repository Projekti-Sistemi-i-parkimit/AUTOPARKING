"use strict";

/* ============================================================
   Gjuha e faqes: shqip (burimi) ose anglisht.

   Tekstet në kod shkruhen vetëm SHQIP. Kur zgjidhet anglishtja, ky skedar i
   përkthen sapo futen në faqe (edhe mesazhet e serverit), sipas fjalorit te
   i18n-en.js. Kështu nuk ka dy kopje të faqeve për t'u mirëmbajtur.

     I18n.t("I lirë")          → "Free"            (për canvas, confirm, titull…)
     I18n.set("en")            → ruan gjuhën dhe rifreskon faqen
     ?lang=en në adresë        → hap faqen direkt në atë gjuhë

   Çelësat me {0}, {1} janë shabllone: "{0} vende të lira" përputhet me
   "53 vende të lira". Te përkthimi, {0|spot|spots} zgjedh njëjësin/shumësin.
   Për të lënë një element të papërkthyer: translate="no".
   ============================================================ */
const I18n = (window.I18n = (() => {
  const LANGS = ["sq", "en"];
  const ATTRS = ["title", "placeholder", "aria-label", "alt"];
  const HAS_WORD = /\p{L}{2}/u;

  function initial() {
    const asked = new URLSearchParams(location.search).get("lang");
    if (LANGS.includes(asked)) { try { localStorage.setItem("pi_lang", asked); } catch { /* pa ruajtje */ } return asked; }
    try { const saved = localStorage.getItem("pi_lang"); if (LANGS.includes(saved)) return saved; } catch { /* pa ruajtje */ }
    return "sq";
  }
  const lang = initial();
  document.documentElement.lang = lang;

  /* ---------- Fjalori ---------- */
  const exact = new Map();
  const patterns = [];
  const quote = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const [sq, en] of Object.entries((lang === "en" && window.I18N_EN) || {})) {
    if (!/\{\d+\}/.test(sq)) { exact.set(sq, en); continue; }
    const order = [];
    const src = sq.split(/(\{\d+\})/).map((p) => {
      const m = p.match(/^\{(\d+)\}$/);
      if (!m) return quote(p);
      order.push(+m[1]);
      return "(.*?)";
    }).join("");
    patterns.push({ re: new RegExp(`^${src}$`, "s"), order, en, weight: sq.replace(/\{\d+\}/g, "").length });
  }
  patterns.sort((a, b) => b.weight - a.weight); // shablloni më i saktë i pari

  const cache = new Map();
  function lookup(s, depth) {
    if (!HAS_WORD.test(s)) return s;
    const hit = exact.get(s);
    if (hit !== undefined) return hit;
    if (cache.has(s)) return cache.get(s);
    let out = s;
    // Shenjat anash ("✓ Rezervo", "· pa orar ·") mbeten, përkthehet vetëm teksti
    const mark = s.match(/^([✓·–—●•]\s+)?(.*?)(\s+[·–—●→])?$/su);
    if (mark[1] || mark[3]) out = (mark[1] || "") + translate(mark[2], depth + 1) + (mark[3] || "");
    else if (depth < 5) {
      const p = patterns.find((x) => x.re.test(s));
      if (p) {
        const m = s.match(p.re), arg = {};
        p.order.forEach((id, i) => { arg[id] = m[i + 1]; });
        out = p.en.replace(/\{(\d+)(?:\|([^|}]*)\|([^}]*))?\}/g, (_, id, one, many) =>
          one !== undefined ? (arg[id].trim() === "1" ? one : many) : translate(arg[id], depth + 1));
      } else {
        // Tekst i përbërë ("Parking 2 · Garazhi i mbyllur"): pjesë-pjesë
        for (const sep of [" · ", " — ", " – ", ": ", " / ", ", "]) {
          if (!s.includes(sep)) continue;
          out = s.split(sep).map((x) => translate(x, depth + 1)).join(sep);
          break;
        }
      }
    }
    if (cache.size > 4000) cache.clear();
    cache.set(s, out);
    return out;
  }
  // Ruan hapësirat anash; brenda tekstit i njehson (si shfletuesi).
  function translate(text, depth = 0) {
    const m = String(text).match(/^(\s*)([\s\S]*?)(\s*)$/);
    return m[2] ? m[1] + lookup(m[2].replace(/\s+/g, " "), depth) + m[3] : String(text);
  }
  const t = lang === "sq" ? (s) => s : (s) => translate(s);

  /* ---------- Përkthimi i faqes ---------- */
  const done = new WeakMap(); // nyja → teksti që vendosëm ne (mos e përkthe dy herë)
  const skip = (el) => !el || /^(SCRIPT|STYLE|TEXTAREA)$/.test(el.tagName) || !!el.closest?.('[translate="no"]');

  function textNode(n) {
    if (done.get(n) === n.data || skip(n.parentElement)) return;
    const out = t(n.data);
    if (out !== n.data) n.data = out;
    done.set(n, out);
  }
  function attributes(el) {
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (!v) continue;
      const seen = done.get(el) || {};
      if (seen[a] === v) continue;
      const out = t(v);
      done.set(el, { ...seen, [a]: out });
      if (out !== v) el.setAttribute(a, out);
    }
  }
  function tree(root) {
    if (root.nodeType === 3) return textNode(root);
    if (root.nodeType !== 1 || skip(root)) return;
    attributes(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) n.nodeType === 3 ? textNode(n) : skip(n) || attributes(n);
  }

  function set(next) {
    if (!LANGS.includes(next) || next === lang) return;
    try { localStorage.setItem("pi_lang", next); } catch { /* pa ruajtje */ }
    const url = new URL(location.href);
    url.searchParams.delete("lang");
    // pa ruajtje lokale gjuha mbahet te adresa
    let saved = null;
    try { saved = localStorage.getItem("pi_lang"); } catch { /* pa ruajtje */ }
    if (saved !== next) url.searchParams.set("lang", next);
    history.replaceState(null, "", url);
    location.reload();
  }

  // Butonat SQ | EN: çdo element me data-lang
  function bindSwitch() {
    document.querySelectorAll("[data-lang]").forEach((b) => {
      const on = b.dataset.lang === lang;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
      b.onclick = () => set(b.dataset.lang);
    });
  }

  bindSwitch();
  if (lang !== "sq") {
    document.title = t(document.title);
    tree(document.body);
    // Vrojtuesi punon para se shfletuesi të vizatojë, prandaj shqipja s'duket fare
    new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === "characterData") textNode(m.target);
        else if (m.type === "attributes") { if (!skip(m.target)) attributes(m.target); }
        else m.addedNodes.forEach(tree);
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    for (const fn of ["confirm", "alert"]) {
      const native = window[fn].bind(window);
      window[fn] = (msg) => native(t(String(msg ?? "")));
    }
  }

  return { lang, t, set, bindSwitch, known: (s) => t(s) !== s };
})());

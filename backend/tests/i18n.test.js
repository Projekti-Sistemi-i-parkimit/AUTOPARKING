"use strict";

// Gjuha angleze: fjalori mbulon tekstet e kodit dhe shabllonet punojnë.
const test = require("node:test");
const assert = require("node:assert/strict");
const { collect, loadI18n } = require("./i18n-strings");

const { I18n, dictionary } = loadI18n("en");

test("çdo tekst shqip i kodit ka përkthim anglisht", () => {
  // Mesazhe vetëm për konsolën ose shembuj teknikë
  const ignore = /^(Mostra e zënies dështoi:|Trungjet dhe degët|Kurorat dhe shkurret|Gjethet|Barishtet dekorative|Toka e mbjellë|Lulet|Pamja 3D s'u ngarkua:|Modeli 3D i veturës s'u ngarkua — .*|Modeli i veturës s'u ngarkua:|[23] = .*)$/;
  const albanian = /[ëçËÇ]|\b(vend|vendi|vende|kati|nga|deri|dhe|pa|veturat?|parkimi|rezervim\w*|fatura?|targa|hap|mbyll|kthehu|shiko)\b/i;
  const missing = [...collect()].filter(([s]) => albanian.test(s) && dictionary[s] === undefined && !ignore.test(s)
    && !/\b(SELECT|INSERT|UPDATE|DELETE)\b/.test(s) && !/^[a-z0-9_./#-]+$/.test(s) && !/UI\.toast|gl_FragColor/.test(s));
  assert.deepEqual(missing.map(([s, where]) => `${where}: ${s}`), []);
});

test("shabllonet kanë të njëjtat {0}, {1} në të dy gjuhët", () => {
  const ids = (s) => [...new Set([...s.matchAll(/\{(\d+)/g)].map((m) => m[1]))].sort().join();
  const bad = Object.entries(dictionary).filter(([sq, en]) => ids(sq) !== ids(en));
  assert.deepEqual(bad, []);
});

test("përkthen tekste me vlera, njëjës/shumës dhe pjesë të përbëra", () => {
  assert.equal(I18n.t("Parking 2  ·  53 vende të lira"), "Parking 2 · 53 free spots");
  assert.equal(I18n.t("1 vende të lira"), "1 free spot");
  assert.equal(I18n.t("Barriera e hyrjes: u hap"), "Barrier (entry): opened");
  assert.equal(I18n.t("Ec drejt, kalo një korsi dhe te Korsia 2 kthehu djathtas"), "Go straight, pass one lane and turn right at Lane 2");
  assert.equal(I18n.t("Vendi B-P70 është i 10-ti në anën e majtë"), "Spot B-P70 is number 10 on the left side");
  assert.equal(I18n.t("✓ Rezervo B-P9"), "✓ Reserve B-P9");
  assert.equal(I18n.t("26 Dec, 11:45 · pa orar ·"), "26 Dec, 11:45 · no exit time ·");
  assert.equal(I18n.t(" Rezervo "), " Reserve ");
});

test("targat, kodet dhe numrat nuk preken; shqipja mbetet burimi", () => {
  for (const s of ["01-234-AB", "B-P12", "12:30", "1.00 €", "Arta Krasniqi"]) assert.equal(I18n.t(s), s);
  assert.equal(loadI18n("sq").I18n.t("Rezervo"), "Rezervo");
});

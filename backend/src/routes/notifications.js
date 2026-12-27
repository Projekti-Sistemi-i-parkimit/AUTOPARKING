"use strict";

const { Router } = require("express");
const { HttpError } = require("../middleware/errors");
const { optionalVisitor } = require("../middleware/auth");
const { hashToken } = require("../lib/tokens");
const { pushEndpoint } = require("../services/notifier");

// Njoftimet në pajisje (Web Push): GET /api/push/key · POST /api/push/subscribe · /unsubscribe
// Pajtimi lidhet me llogarinë (Bearer) dhe/ose me rezervimet, token-in e të
// cilave e mban pajisja. Targa nuk pranohet: tjetri do të merrte njoftimet e tua.
module.exports = function notificationRoutes(db, notifier) {
  const router = Router();

  router.get("/push/key", (req, res) => res.json({ key: notifier.publicKey() }));

  router.post("/push/subscribe", optionalVisitor(db), (req, res) => {
    const { endpoint, keys = {}, lang, tokens = [] } = req.body || {};
    const ok = (s, n) => typeof s === "string" && new RegExp(`^[A-Za-z0-9_-]{${n}}=*$`).test(s);
    if (!ok(keys?.p256dh, 87) || !ok(keys?.auth, 22)) throw new HttpError(400, "Çelësat e njoftimeve s'janë të vlefshëm");
    if (!Array.isArray(tokens) || tokens.length > 20) throw new HttpError(400, "Shumë rezervime njëherësh");
    notifier.subscribe({
      endpoint: pushEndpoint(endpoint), p256dh: keys.p256dh, auth: keys.auth, lang: lang === "en" ? "en" : "sq",
      visitorId: req.visitor?.id ?? null, tokenHashes: tokens.map((x) => hashToken(String(x))),
    });
    res.status(201).json({ ok: true });
  });

  router.post("/push/unsubscribe", (req, res) => {
    notifier.unsubscribe(pushEndpoint((req.body || {}).endpoint));
    res.json({ ok: true });
  });
  return router;
};

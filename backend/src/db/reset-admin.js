"use strict";

// "E harrova fjalëkalimin e adminit" — kthen panelin te HYRJA E PARË.
//
// Përdorimi (me serverin e mbyllur), nga dosja backend/:
//   npm run admin:reset
//
// Fshin fjalëkalimet e adminëve të ruajtur në databazë dhe sesionet e hapura.
// Herën tjetër që hapet paneli (http://localhost:3100) ai pyet sërish për
// emrin e përdoruesit dhe fjalëkalimin e ri. Të dhënat e parkingut (vendet,
// rezervimet, faturat, historiku) NUK preken.

const config = require("../config");
const { createDb } = require("./index");
const { ENV_MANAGED_HASH } = require("./seed");

function resetAdmins(db) {
  return db.transaction(() => {
    const sessions = db.prepare("DELETE FROM admin_sessions").run().changes;
    // Rreshti i adminit të environment-it mbetet (pa fjalëkalim në databazë);
    // llogaritë e tjera fshihen.
    const kept = db
      .prepare("UPDATE admin_users SET password_hash = ?, must_change_password = 0 WHERE username = ?")
      .run(ENV_MANAGED_HASH, config.adminUsername || "").changes;
    const removed = db.prepare("DELETE FROM admin_users WHERE password_hash != ?").run(ENV_MANAGED_HASH).changes;
    db.prepare("INSERT INTO audit_log (action, details) VALUES ('admin_reset', ?)").run(
      JSON.stringify({ removed, kept })
    );
    return { sessions, removed, kept };
  })();
}

if (require.main === module) {
  const db = createDb(config.dbPath);
  const r = resetAdmins(db);
  db.close();
  console.log("✔ Llogaritë e adminit u rivendosën.");
  console.log(`  ${r.removed} llogari të fshira, ${r.sessions} sesione të mbyllura.`);
  console.log("  Nise serverin dhe hap panelin e adminit — do të të pyesë për emrin dhe fjalëkalimin e ri.");
}

module.exports = { resetAdmins };

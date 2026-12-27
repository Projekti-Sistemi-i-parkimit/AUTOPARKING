"use strict";

const fs = require("fs");
const path = require("path");
const Database = require("better-sqlite3");

// Arkitektura HIBRIDE e parkingjeve (sektorëve):
// - Sektori A = "Parking 1": prototipi FIZIK me Arduino + 6 × HC-SR04.
//   Statusi vjen nga sensorët; pa sinjal = "unknown" (offline).
// - Sektorët B, C, D = "Parking 2/3/4": parkingje VIRTUALE (harta 3D) —
//   menaxhohen nga aplikacioni (rezervime, "Parkova këtu", QR, admin),
//   PA asnjë varësi nga hardueri. Gjendja fillestare e tyre është "free".
//     B: garazh i mbyllur, 120 vende     C: parking i jashtëm, 72 vende
//     D: ndërtesë me 4 kate × 48 vende  (P1–P48 = Kati 1, P49–P96 = Kati 2, …)
//
// Numri i vendeve NUK shkruhet këtu: merret nga planimetria e përbashkët
// (frontend/shared/js/lots.js) — i njëjti skedar që vizaton hartat 2D/3D.
// Kështu serveri dhe hartat s'mund të dalin kurrë nga sinkroni.
const { LOTS, ParkGeo } = require("../../../frontend/shared/js/lots.js");

const range = (n) => Array.from({ length: n }, (_, i) => `P${i + 1}`);
const SECTORS = Object.fromEntries(
  Object.values(LOTS).map((lot) => [
    lot.id,
    { spots: range(ParkGeo.total(lot)), hasSensor: lot.kind === "physical" },
  ])
);

function createDb(dbPath) {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  // Migrimi para skemës: skema e re ka indekse mbi kolona që tabelat e
  // vjetra s'i kanë ende — rindërtimi duhet të ndodhë i pari.
  migrate(db);
  db.exec(fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8"));
  migrate(db); // databazë e re: kolonat që s'janë te skema bazë
  seedSpots(db);
  return db;
}

// Migrime idempotente për databazat ekzistuese (CREATE TABLE IF NOT EXISTS
// nuk i shton kolonat e reja në tabelat e vjetra).
function migrate(db) {
  const columns = (table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  // Shton një kolonë vetëm nëse tabela ekziston dhe kolona mungon.
  const addColumn = (table, name, ddl) => {
    const cols = columns(table);
    if (cols.length && !cols.includes(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${ddl}`);
  };

  addColumn("admin_users", "must_change_password", "INTEGER NOT NULL DEFAULT 0");

  // Rezervimet: skema e vjetër (spot_id UNIQUE, until NOT NULL, pa statuse)
  // rindërtohet duke RUAJTUR të gjitha rreshtat ekzistues. Rreshtat e vjetër
  // marrin starts_at = created_at dhe status 'reserved'.
  const resCols = columns("reservations");
  if (resCols.length && !resCols.includes("starts_at")) {
    db.exec(`
      BEGIN;
      CREATE TABLE reservations_new (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        spot_id        INTEGER NOT NULL REFERENCES spots(id) ON DELETE CASCADE,
        visitor_name   TEXT NOT NULL,
        plate          TEXT NOT NULL,
        created_at     INTEGER NOT NULL,
        starts_at      INTEGER NOT NULL,
        until          INTEGER,
        status         TEXT NOT NULL DEFAULT 'reserved'
                       CHECK (status IN ('reserved','active','completed','cancelled','expired')),
        qr_token_hash  TEXT UNIQUE,
        checked_in_at  INTEGER,
        checked_out_at INTEGER
      );
      INSERT INTO reservations_new (id, spot_id, visitor_name, plate, created_at, starts_at, until)
        SELECT id, spot_id, visitor_name, plate, created_at, created_at, until FROM reservations;
      DROP TABLE reservations;
      ALTER TABLE reservations_new RENAME TO reservations;
      CREATE INDEX IF NOT EXISTS idx_res_spot ON reservations(spot_id, status);
      CREATE INDEX IF NOT EXISTS idx_res_plate ON reservations(plate, status);
      COMMIT;
    `);
  }

  // Llogaritë e vizitorëve (emër opsional + telefon + targë) dhe verifikimi
  // i vendit me QR — kolona të reja në tabelat ekzistuese.
  addColumn("reservations", "phone", "TEXT");
  addColumn("reservations", "visitor_id", "INTEGER");
  // Fatura dhe pagesa e rezervimit (rreshtat e vjetër mbeten pa shumë = pa pagesë)
  addColumn("reservations", "amount_cents", "INTEGER");
  addColumn("reservations", "invoice_no", "TEXT");
  addColumn("reservations", "paid_at", "INTEGER");
  addColumn("reservations", "pay_method", "TEXT");
  // Prej kur matet koha e pagesës (NULL = rezervim i vjetër, matet prej hyrjes)
  addColumn("reservations", "billed_from", "INTEGER");
  addColumn("parking_sessions", "phone", "TEXT");
  addColumn("parking_sessions", "visitor_id", "INTEGER");
  addColumn("parking_sessions", "verified_at", "INTEGER");
  // Pagesa e qëndrimit pa rezervim (parkingjet online)
  addColumn("parking_sessions", "amount_cents", "INTEGER");
  addColumn("parking_sessions", "paid_at", "INTEGER");
  addColumn("parking_sessions", "pay_method", "TEXT");
  addColumn("qr_scans", "visitor_id", "INTEGER");
  addColumn("qr_scans", "session_id", "INTEGER");
  addColumn("qr_scans", "scanned_ms", "INTEGER");
  addColumn("visitor_tokens", "visitor_id", "INTEGER REFERENCES visitors(id) ON DELETE CASCADE");

  // Historiku: cili rezervim e pagoi këtë qëndrim. Rreshtat e vjetër lidhen një
  // herë të vetme, sipas vendit dhe orës reale të hyrjes (qëndrimet e një vendi
  // s'mbivendosen kurrë). Kolona dhe lidhja bëhen bashkë ose fare.
  const sesCols = columns("parking_sessions");
  if (sesCols.length && !sesCols.includes("reservation_id")) {
    db.transaction(() => {
      addColumn("parking_sessions", "reservation_id", "INTEGER");
      if (columns("reservations").length) db.exec(`
        UPDATE parking_sessions SET reservation_id = (
          SELECT r.id FROM reservations r
          WHERE r.spot_id = parking_sessions.spot_id AND r.checked_in_at >= parking_sessions.started_at
            AND (parking_sessions.ended_at IS NULL OR r.checked_in_at < parking_sessions.ended_at)
          ORDER BY r.checked_in_at LIMIT 1)
        WHERE COALESCE(phone, '') != 'sim'`);
    })();
  }
  if (sesCols.length) db.exec("CREATE INDEX IF NOT EXISTS idx_sessions_visitor_all ON parking_sessions(visitor_id, started_at)");

  // Ngjarjet e portës: CHECK-u i vjetër lejonte vetëm 'entry'/'exit'. SQLite
  // s'e ndryshon dot një CHECK — tabela rindërtohet duke ruajtur rreshtat.
  const gate = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'gate_events'").get();
  if (gate && !gate.sql.includes("'denied'")) {
    db.exec(`
      BEGIN;
      CREATE TABLE gate_events_new (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        type        TEXT NOT NULL CHECK (type IN ('entry','exit','denied','full')),
        plate       TEXT,
        details     TEXT,
        source      TEXT NOT NULL DEFAULT 'bridge',
        created_at  TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO gate_events_new (id, type, plate, source, created_at)
        SELECT id, type, plate, source, created_at FROM gate_events;
      DROP TABLE gate_events;
      ALTER TABLE gate_events_new RENAME TO gate_events;
      COMMIT;
    `);
  }
}

// Krijon vendet, gjendjet fillestare dhe kodet QR nëse mungojnë (idempotente).
function seedSpots(db) {
  const insertSpot = db.prepare(
    "INSERT OR IGNORE INTO spots (spot_key, sector, label, has_sensor) VALUES (?, ?, ?, ?)"
  );
  // Vendet me sensor nisin "unknown" (derisa të flasë Arduino); vendet online
  // nisin "free" — ato s'kanë sensorë dhe menaxhohen nga aplikacioni.
  const insertStatus = db.prepare(
    `INSERT OR IGNORE INTO spot_status (spot_id, status)
     SELECT id, CASE WHEN has_sensor = 1 THEN 'unknown' ELSE 'free' END
     FROM spots WHERE spot_key = ?`
  );
  const insertQr = db.prepare(
    "INSERT OR IGNORE INTO qr_codes (spot_id, code) SELECT id, spot_key FROM spots WHERE spot_key = ?"
  );
  db.transaction(() => {
    for (const [sector, def] of Object.entries(SECTORS)) {
      for (const label of def.spots) {
        const key = `${sector}-${label}`;
        insertSpot.run(key, sector, label, def.hasSensor ? 1 : 0);
        insertStatus.run(key);
        insertQr.run(key);
      }
    }
    // Migrim idempotent për databazat ekzistuese: sektorët online nuk mund
    // të jenë "pa sinjal" — ata s'kanë sensorë. "unknown" i trashëguar → "free".
    db.prepare(
      `UPDATE spot_status SET status = 'free', updated_at = datetime('now')
       WHERE status = 'unknown'
         AND spot_id IN (SELECT id FROM spots WHERE has_sensor = 0)`
    ).run();
  })();
}

module.exports = { createDb, SECTORS };
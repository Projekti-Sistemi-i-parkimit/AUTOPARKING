PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- =====================================================================
-- SKEMA "PARKING" — pronar: Erdi (koordino para çdo ndryshimi)
-- Identifikuesi stabil ndërmjet komponentëve është spots.spot_key
-- në formatin "<sektor>-<etiketë>", p.sh. "A-P1".
-- =====================================================================

CREATE TABLE IF NOT EXISTS spots (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  spot_key    TEXT NOT NULL UNIQUE,
  sector      TEXT NOT NULL,
  label       TEXT NOT NULL,
  has_sensor  INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Gjendja aktuale e çdo vendi (një rresht për vend).
CREATE TABLE IF NOT EXISTS spot_status (
  spot_id     INTEGER PRIMARY KEY REFERENCES spots(id) ON DELETE CASCADE,
  status      TEXT NOT NULL DEFAULT 'unknown' CHECK (status IN ('free','occupied','unknown')),
  distance_cm REAL,
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Historiku i matjeve nga sensorët.
CREATE TABLE IF NOT EXISTS sensor_readings (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  spot_id     INTEGER NOT NULL REFERENCES spots(id) ON DELETE CASCADE,
  distance_cm REAL,
  status      TEXT NOT NULL CHECK (status IN ('free','occupied','unknown')),
  sensor_ok   INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_readings_spot ON sensor_readings(spot_id, id DESC);

-- Qëndrimet në parking (hapen kur vendi zihet, mbyllen kur lirohet).
CREATE TABLE IF NOT EXISTS parking_sessions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  spot_id       INTEGER NOT NULL REFERENCES spots(id) ON DELETE CASCADE,
  visitor_name  TEXT NOT NULL DEFAULT 'Vizitor',
  plate         TEXT NOT NULL DEFAULT '-',
  started_at    INTEGER NOT NULL,            -- epoch ms (përputhet me frontend-in)
  planned_until INTEGER,
  ended_at      INTEGER,
  phone         TEXT,                        -- telefoni i shoferit (nga llogaria)
  visitor_id    INTEGER,                     -- llogaria e vizitorit (visitors.id) ose NULL
  -- Koha kur shoferi e IDENTIFIKOI vendin (skanoi QR-në e vendit ose bëri
  -- check-in me rezervim). NULL = vetura është aty, por askush s'e ka
  -- skanuar kodin — barriera e daljes NUK hapet për të (shih firmware-in).
  verified_at   INTEGER
);
CREATE INDEX IF NOT EXISTS idx_sessions_open ON parking_sessions(spot_id) WHERE ended_at IS NULL;

-- Rezervimet: me orar daljeje (until) OSE pa orar (until NULL — "nuk e di
-- ende kur do të dal"). Lejohen disa rezervime për vend nëse intervalet nuk
-- mbivendosen. QR-ja e rezervimit ruhet vetëm si hash i token-it.
CREATE TABLE IF NOT EXISTS reservations (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  spot_id        INTEGER NOT NULL REFERENCES spots(id) ON DELETE CASCADE,
  visitor_name   TEXT NOT NULL,
  plate          TEXT NOT NULL,
  created_at     INTEGER NOT NULL,           -- epoch ms
  starts_at      INTEGER NOT NULL,           -- epoch ms (hyrja e planifikuar)
  until          INTEGER,                    -- epoch ms ose NULL = pa orar daljeje
  status         TEXT NOT NULL DEFAULT 'reserved'
                 CHECK (status IN ('reserved','active','completed','cancelled','expired')),
  qr_token_hash  TEXT UNIQUE,                -- hash-i i token-it të QR-së (kurrë token-i)
  checked_in_at  INTEGER,                    -- hyrja REALE (epoch ms)
  checked_out_at INTEGER,                    -- dalja REALE (epoch ms)
  phone          TEXT,                       -- numri i telefonit i rezervuesit
  visitor_id     INTEGER,                    -- llogaria e vizitorit (visitors.id)
  -- FATURA e rezervimit: shuma llogaritet në krijim; QR-ja e rezervimit hap
  -- faturën dhe pagesën online. Pa pagesë (paid_at NULL) rampa nuk hapet.
  amount_cents   INTEGER,                    -- shuma në cent (NULL/0 = pa pagesë)
  invoice_no     TEXT,                       -- p.sh. "F-2026-00042"
  paid_at        INTEGER,                    -- epoch ms i pagesës (NULL = e papaguar)
  pay_method     TEXT                        -- card | ebanking | cash
);
CREATE INDEX IF NOT EXISTS idx_res_spot ON reservations(spot_id, status);
CREATE INDEX IF NOT EXISTS idx_res_plate ON reservations(plate, status);

-- Ngjarjet e portës: hyrje, dalje, dalje e REFUZUAR (vendi s'e ka skanuar
-- QR-në) dhe hyrje e refuzuar sepse parkingu është plot.
CREATE TABLE IF NOT EXISTS gate_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  type        TEXT NOT NULL CHECK (type IN ('entry','exit','denied','full')),
  plate       TEXT,
  details     TEXT,                          -- p.sh. vendi që shkaktoi refuzimin ("A-P3")
  source      TEXT NOT NULL DEFAULT 'bridge',
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Gjendja aktuale e barrierës (një rresht i vetëm, id = 1).
CREATE TABLE IF NOT EXISTS barrier_state (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  status      TEXT NOT NULL DEFAULT 'closed' CHECK (status IN ('open','closed','error')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT OR IGNORE INTO barrier_state (id, status) VALUES (1, 'closed');

CREATE TABLE IF NOT EXISTS barrier_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  status      TEXT NOT NULL CHECK (status IN ('open','closed','error')),
  reason      TEXT,
  source      TEXT NOT NULL DEFAULT 'bridge',
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- =====================================================================
-- SKEMA "QR" — pronare: Isra (koordino para çdo ndryshimi)
-- =====================================================================

CREATE TABLE IF NOT EXISTS qr_codes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  spot_id     INTEGER NOT NULL UNIQUE REFERENCES spots(id) ON DELETE CASCADE,
  code        TEXT NOT NULL UNIQUE,          -- vlera e koduar në QR (fillimisht = spot_key)
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Skanimet e QR ("Gjeje veturën time"): ruan ku ka parkuar një targë.
CREATE TABLE IF NOT EXISTS qr_scans (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  spot_id     INTEGER NOT NULL REFERENCES spots(id) ON DELETE CASCADE,
  plate       TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  visitor_id  INTEGER,                       -- llogaria që skanoi (ose NULL)
  session_id  INTEGER,                       -- qëndrimi me të cilin u lidh skanimi (NULL = në pritje)
  scanned_ms  INTEGER                        -- epoch ms i skanimit (për lidhjen me sensorin)
);
CREATE INDEX IF NOT EXISTS idx_qr_scans_plate ON qr_scans(plate, id DESC);

-- =====================================================================
-- SKEMA "AUTH" — pronar: Emir
-- =====================================================================

CREATE TABLE IF NOT EXISTS admin_users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,               -- scrypt: salt:hash (hex), ose 'env-managed'
  role          TEXT NOT NULL DEFAULT 'operator' CHECK (role IN ('admin','operator')),
  -- 1 = fjalëkalimi fillestar duhet ndryshuar në hyrjen e parë
  must_change_password INTEGER NOT NULL DEFAULT 0,
  last_login    TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Çelësat API për urën e Arduino-s. Ruhet VETËM hash-i SHA-256, kurrë çelësi i plotë.
CREATE TABLE IF NOT EXISTS api_keys (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  key_hash    TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at  TEXT,
  is_active   INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS audit_log (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_user_id INTEGER REFERENCES admin_users(id) ON DELETE SET NULL,
  action        TEXT NOT NULL,
  details       TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Sesionet e adminëve (token-i ruhet vetëm si hash).
CREATE TABLE IF NOT EXISTS admin_sessions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_user_id INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  token_hash    TEXT NOT NULL UNIQUE,
  expires_at    TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Llogaritë e vizitorëve: emri (opsional), numri i telefonit (unik) dhe
-- targa e veturës së parazgjedhur. Regjistrohen një herë — pajisja mban
-- token-in dhe përdoruesi njihet automatikisht në çdo vizitë.
CREATE TABLE IF NOT EXISTS visitors (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL DEFAULT '',
  phone       TEXT NOT NULL UNIQUE,
  plate       TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Token-ët e vizitorëve (një për pajisje/hyrje; ruhet vetëm hash-i).
-- name/plate mbahen për përputhshmëri me rreshtat e vjetër; burimi i së
-- vërtetës është tabela visitors (visitor_id).
CREATE TABLE IF NOT EXISTS visitor_tokens (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash  TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  plate       TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  visitor_id  INTEGER REFERENCES visitors(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_sessions_visitor ON parking_sessions(visitor_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_res_visitor ON reservations(visitor_id, status);

-- Cilësime të vogla të serverit që duhet t'i mbijetojnë rinisjes (çelës → vlerë
-- JSON), p.sh. gjendja e simulimit të trafikut të parkingjeve online.
CREATE TABLE IF NOT EXISTS settings (
  key    TEXT PRIMARY KEY,
  value  TEXT NOT NULL
);


-- ---------- Inteligjenca: histori zënieje, përdorimi, llojet e vendeve ----------
-- Mostër e zënies çdo 5 minuta (baza e parashikimit dhe e grafikëve).
-- simulated = sa nga të zënat ishin vetura të simuluara në atë çast.
CREATE TABLE IF NOT EXISTS occupancy_samples (
  ts         INTEGER NOT NULL,
  sector     TEXT NOT NULL,
  occupied   INTEGER NOT NULL,
  reserved   INTEGER NOT NULL DEFAULT 0,
  known      INTEGER NOT NULL,
  simulated  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (sector, ts)
) WITHOUT ROWID;

-- Hyrje/dalje për orë (hour = koha e fillimit të orës në ms)
CREATE TABLE IF NOT EXISTS usage_hourly (
  hour       INTEGER NOT NULL,
  sector     TEXT NOT NULL,
  simulated  INTEGER NOT NULL,
  arrivals   INTEGER NOT NULL DEFAULT 0,
  departures INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (sector, hour, simulated)
) WITHOUT ROWID;

-- Sa herë është përdorur çdo vend (harta e nxehtësisë)
CREATE TABLE IF NOT EXISTS spot_usage (
  spot_id    INTEGER NOT NULL REFERENCES spots(id) ON DELETE CASCADE,
  simulated  INTEGER NOT NULL,
  arrivals   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (spot_id, simulated)
) WITHOUT ROWID;

-- Vende të posaçme: 'accessible' (aftësi të kufizuara) ose 'ev' (karikim)
CREATE TABLE IF NOT EXISTS spot_features (
  spot_id    INTEGER PRIMARY KEY REFERENCES spots(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('accessible','ev'))
);
CREATE INDEX IF NOT EXISTS idx_sessions_started ON parking_sessions(started_at);

# Databaza

SQLite, një skedar i vetëm: `backend/data/parking.db`. **Nuk është në Git**, sepse përmban targa, emra dhe
hash-e fjalëkalimesh. Krijohet vetë në nisjen e parë, me të 390 vendet dhe asnjë të dhënë personale.

| Burimi | Çfarë bën |
|---|---|
| [`backend/src/db/schema.sql`](../backend/src/db/schema.sql) | Struktura e plotë e tabelave |
| [`backend/src/db/index.js`](../backend/src/db/index.js) | Krijimi, migrimet dhe mbushja e vendeve |
| [`frontend/shared/js/lots.js`](../frontend/shared/js/lots.js) | Sa vende, korsi dhe kate ka çdo parking |

| Tabelat | Përmbajtja |
|---|---|
| `spots`, `spot_status`, `spot_features`, `qr_codes` | Vendet, gjendja, lloji (EV, aftësi të kufizuara) dhe kodet |
| `sensor_readings` | Matjet e sensorëve HC-SR04 |
| `parking_sessions`, `reservations` | Qëndrimet, rezervimet, faturat dhe pagesat. `parking_sessions.reservation_id` = rezervimi që e pagoi qëndrimin |
| `reservation_extensions` | Çdo «+1 orë»: nga cila orë daljeje në cilën |
| `notifications`, `push_subscriptions`, `push_links` | Njoftimet e krijuara dhe pajisjet që i marrin |
| `waitlist` | Lista e pritjes; oferta është një rresht te `reservations` me `hold = 1` |
| `gate_events`, `barrier_state`, `barrier_events`, `qr_scans` | Hyrjet, daljet, barrierat, skanimet |
| `occupancy_samples`, `usage_hourly`, `spot_usage` | Historia për grafikët dhe parashikimin |
| `visitors`, `visitor_tokens` | Llogaritë opsionale të shoferëve |
| `admin_users`, `admin_sessions`, `api_keys`, `audit_log`, `settings` | Administrimi; fjalëkalimet dhe token-ët vetëm si hash |

**Nga e para:** ndal serverin, zhvendos dosjen `backend/data` diku tjetër dhe nise përsëri.
**Kopje rezervë:** ndal serverin dhe kopjo dosjen `backend/data`. Mos e publiko.

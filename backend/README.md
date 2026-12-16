# Backend — AutoParking

REST API + komunikim në kohë reale (SSE) për sistemin e monitorimit të parkimit.
Teknologjitë: **Node.js (Express) + SQLite (better-sqlite3)** — sipas arkitekturës së README-së kryesore.

## Nisja lokale

Kërkohet Node.js 20+.

```bash
cp .env.example .env        # NË RRËNJË të repo-s — vendos ADMIN_PASSWORD etj.
cd backend
npm install
npm run seed                # krijon adminin + çelësin API të urës (shfaqet VETËM një herë)
npm start                   # faqja publike :3000 + paneli i adminit :3100
```

Një proces, dy serverë, e njëjta databazë (shih `src/server.js` dhe `src/sites.js`):

| Serveri | Adresa | Shërben |
|---|---|---|
| Publik (`PORT`) | `http://localhost:3000/` | `frontend/public` + API-ja publike |
| Admin (`ADMIN_PORT`) | `http://localhost:3100/` | `frontend/admin` + `/api/admin/*` + Swagger (`/api/docs`, `/api/openapi.json`) |

- Me dy porta, serveri publik **nuk i ka** `/api/admin/*` as dokumentimin e API-së; paneli pranon
  lidhje vetëm nga `127.0.0.1` (`ADMIN_BIND`).
- Me një portë të vetme (`ADMIN_PORT=off`, ose në Render) API-ja e adminit mbetet te serveri
  publik, e mbrojtur me kyçje, dhe paneli hapet veçmas: `API_URL=https://… npm run admin`
  (`src/admin-gateway.js` — shërben panelin dhe ia përcjell `/api/*` serverit kryesor).

Gjatë zhvillimit: `npm run dev` (rinis automatikisht në ndryshime).

## Testet

```bash
npm test
```

127 teste me `node:test` (pa varësi shtesë): vendet, sensorët, hyrje/dalje, barriera,
QR, autentikimi/RBAC, çelësat API, rezervimet, faturat dhe pagesat, SSE, ndarja
faqe publike / panel admini, rregullat e maketës (`physical-rules.test.js`), planimetria
e 390 vendeve me rrugët deri te çdo vend (`layout.test.js`) dhe trafiku i simuluar
(`simulator.test.js`).

## Vendet e parkimit

Sa vende, korsi dhe kate ka secili parking caktohet në **një skedar të vetëm**,
`frontend/shared/js/lots.js` — e lexojnë si faqet (harta 3D/2D, paneli) ashtu edhe serveri.
Në nisje `src/db/index.js` shton në databazë vendet që mungojnë (çelësat `B-P1 … B-P120` etj.);
vendet ekzistuese dhe historiku nuk preken. Tani: Parking 1 = 6 (maketa, me sensorë),
Parking 2 = 120, Parking 3 = 72, Parking 4 = 192 (48 për kat).

`GET /api/state` kthen gjendjen e të gjitha vendeve, rezervimet në fuqi dhe **të gjitha
qëndrimet aktive** (plus 100 të fundit të mbyllura); `GET /api/spots` është me faqe
(`limit` deri në 200).

## Trafiku i simuluar (`src/services/simulator.js`)

Që parkingjet e mëdha virtuale të mos rrinë bosh, serveri mund të mbajë vetë një zënie të
caktuar në Parking 2–4: çdo 5 sekonda veturat e simuluara vijnë (më dendur pranë hyrjes) dhe
ikin, rreth përqindjes së synuar.

- **Nuk prek kurrë** vendet me sensor (Parking 1), vendet me rezervim në fuqi ose të ardhshëm
  dhe veturat e vërteta: largon vetëm veturat e veta (qëndrimet me `phone = 'sim'`, emri «Simulim»,
  targa `08-…`/`09-…`).
- Ndizet/ndalet nga paneli (*Vendet e Parkimit → Simulimi i trafikut*) ose me API:
  `GET /api/admin/simulator` dhe `POST /api/admin/simulator { "action": "start" | "stop" | "clear", "target_pct": 10–95 }`
  (admin dhe operator; regjistrohet në audit log). `stop` i lë veturat ku janë, `clear` i largon të gjitha.
- Zgjedhja ruhet në databazë (tabela `settings`) dhe vazhdon pas rinisjes. Pa zgjedhje të ruajtur vlen
  variabla `SIMULATE_TRAFFIC` (p.sh. `70`). Parazgjedhja: i ndalur.
- Një shofer i vërtetë që provon të parkojë në vendin e një veture të simuluar merr 409 (vend i zënë),
  njësoj si për çdo veturë tjetër.

## Variablat e mjedisit (.env)

| Variabla | Përshkrimi | Default |
|---|---|---|
| `PORT` | Porta e faqes publike | `3000` |
| `ADMIN_PORT` | Porta e panelit të adminit; `off` = nuk niset | `3100` (në Render `off`) |
| `ADMIN_BIND` | Nga ku pranon lidhje paneli | `127.0.0.1` |
| `API_URL` | Vetëm për `npm run admin`: serveri kryesor | — |
| `PUBLIC_BASE_URL` | URL-ja publike për kodet QR | — |
| `RESERVATION_RATE_CENTS` / `RESERVATION_OPEN_CENTS` | Tarifa e rezervimit (cent) | `100` / `300` |
| `DB_PATH` | Skedari SQLite | `./data/parking.db` |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | Admini bootstrap (verifikohet nga env në kohë hyrjeje) | — |
| `BRIDGE_API_KEY` | Çelësi i urës; bosh = gjenerohet nga seed | — |
| `SESSION_TTL_HOURS` | Kohëzgjatja e sesionit të adminit | `12` |
| `OCC_THRESHOLD_CM` | Pragu "i zënë" | `3` |
| `MAX_RANGE_CM` | Rrezja maksimale "i lirë" | `10` |
| `SENSOR_OFFLINE_S` | Sekondat e heshtjes së urës para se vendet me sensor të dalin OFFLINE | `45` |
| `SIMULATE_TRAFFIC` | Trafiku i simuluar në Parking 2–4: bosh/`0`/`off` = i ndalur; `10`–`95` = % e zënies | — (i ndalur) |

`.env` jeton në **rrënjën e repo-s** (jo në `backend/`) dhe nuk futet kurrë në Git;
përdor `.env.example` në rrënjë si shabllon. I njëjti skedar lexohet nga backend-i
dhe nga Docker Compose, kështu që emërtimet janë gjithmonë të njëjta.

## Autentikimi

- **Hyrja e parë** (`GET/POST /api/admin/setup`): derisa databaza s'ka asnjë admin me fjalëkalim të vetin,
  paneli e pyet përdoruesin për emrin dhe fjalëkalimin (ruhet si hash scrypt). Lejohet vetëm nga kompjuteri
  i serverit (lidhje loopback, pa proxy) dhe vetëm një herë — në një server publik s'mund të përdoret nga
  interneti. `npm run admin:reset` e kthen panelin te hyrja e parë.
- **Adminët** (`/api/admin/*`): `POST /api/admin/login` → Bearer token (sesion në DB, ruhet si hash,
  skadon pas `SESSION_TTL_HOURS`). Rolet: `admin` (menaxhon përdoruesit, çelësat, audit log-un)
  dhe `operator` (qasje bazë). Veprimet regjistrohen në `audit_log`. Dy burime kredencialesh:
  - **Admini bootstrap** nga environment-i (`ADMIN_USERNAME` / `ADMIN_PASSWORD`) — databaza mban
    vetëm identitetin (sentinel `env-managed`), pa asnjë hash fjalëkalimi.
  - **Adminët e ekipit** — krijohen me `npm run seed:admins` (në Docker:
    `docker compose exec backend node src/db/seed-admins.js`). Secili merr fjalëkalim fillestar
    të rastësishëm 8-shifror që shfaqet **vetëm një herë** në stdout; në DB ruhet vetëm hash-i
    **scrypt**. Në hyrjen e parë serveri detyron ndryshimin e fjalëkalimit
    (`POST /api/admin/password` — derisa të ndryshohet, çdo rrugë tjetër kthen 403).
  - Mbrojtje brute-force: pas 10 përpjekjesh të dështuara nga e njëjta IP brenda 15 minutash,
    login-i kthen 429.
- **Ura e Arduino-s** (`POST /api/sensor|/api/events|/api/barrier`): header `x-api-key`.
  Në DB ruhet vetëm hash-i SHA-256 i çelësit; çelësi i plotë shfaqet vetëm në krijim.
- **Vizitorët** (`/api/login`, `/api/reserve`): token i thjeshtë për rezervime — kontrata
  ekzistuese e frontend-it.

## Në kohë reale (SSE)

`GET /api/realtime` — në frontend:

```js
const es = new EventSource("/api/realtime");  // rilidhje automatike
es.addEventListener("spot_update", (e) => console.log(JSON.parse(e.data)));
```

Ngjarjet: `spot_update`, `stats`, `gate_event`, `barrier_update`, `reservation`, `qr_scan`.
Dërgohen vetëm kur ka ndryshim real (dedupe në server).

## Ura e Arduino-s

Paneli i adminit (Web Serial, `frontend/admin/js/serial.js`) lexon serialin dhe
dërgon `POST /api/sensor` me `x-api-key`. Formati:

```json
{ "spots": [ { "key": "A-P1", "cm": 2.1 }, { "key": "A-P2", "status": "free" } ] }
```

Nëse dërgohet vetëm `cm`, statusi klasifikohet në server sipas pragjeve (≤3cm e zënë, ≤10cm e lirë,
ndryshe/pa echo `unknown`). Identifikuesi stabil ndërmjet komponentëve është `spot_key` (`A-P1`).

## Databaza

SQLite, krijohet automatikisht në nisje. Tri grupe tabelash me pronësi:

- **parking** (Erdi): `spots`, `spot_status`, `sensor_readings`, `parking_sessions`,
  `reservations`, `gate_events`, `barrier_state`, `barrier_events`
- **qr** (Isra): `qr_codes`, `qr_scans`
- **auth** (Emir): `admin_users`, `api_keys`, `audit_log`, `admin_sessions`, `visitor_tokens`

Skema: `src/db/schema.sql`. Ndryshimet në grupet e të tjerëve koordinohen paraprakisht.

## Deploy (koordinohet me Blendin)

1. Server me Node.js 20+ (ose një PaaS si Railway/Render/Fly.io).
2. `npm ci && npm run seed && npm start` me `.env` të konfiguruar (mos e përdor `.env` e zhvillimit).
3. SQLite ruhet në `DB_PATH` — sigurohu që disku të jetë i qëndrueshëm (volume).
4. Vendos HTTPS përpara (reverse proxy), sepse token-ët udhëtojnë në header.
5. Për QR nga telefonat, faqja publike duhet të jetë e arritshme në rrjet/publik —
   vendos `PUBLIC_BASE_URL` (në Render mjafton `RENDER_EXTERNAL_URL`).
6. Paneli i adminit nuk deployohet te adresa publike: hapet veçmas me
   `API_URL=<adresa publike> npm run admin` (shih README-në kryesore, "Deployment në Render").
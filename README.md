<div align="center">

# AutoParking · ParkSmart 3D

**Sistem inteligjent parkimi: sensorë realë, hartë 3D live, rezervime dhe qendër kontrolli.**

![Node.js](https://img.shields.io/badge/Node.js-22+-339933?logo=nodedotjs&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-databaza-003B57?logo=sqlite&logoColor=white)
![three.js](https://img.shields.io/badge/three.js-3D-000000?logo=threedotjs&logoColor=white)
![Arduino](https://img.shields.io/badge/Arduino-Uno%20R3-00979D?logo=arduino&logoColor=white)
![Testet](https://img.shields.io/badge/teste-151-46cf92)

_Modulet STC dhe SEW • Viti akademik 2026–2027 • Mentore: Prof. Ass. Dr. Aferdita Ibrahimi_

[Shqip](#-nisja-e-shpejtë) · [English](#-english)

</div>

![Ballina](docs/images/ballina.jpg)

| Harta 3D                              | Fatura me kohëmatës                                            |
| ------------------------------------- | -------------------------------------------------------------- |
| ![Harta 3D](docs/images/harta-3d.jpg) | ![Fatura](docs/images/fatura.jpg)                              |
| **Paneli i adminit**                  | **Telefoni**                                                   |
| ![Admini](docs/images/admin.jpg)      | <img src="docs/images/telefon.jpg" alt="Telefoni" width="230"> |

## ⚡ Nisja e shpejtë

Duhen [Git](https://git-scm.com) dhe [Node.js 22 ose më i ri](https://nodejs.org).

```bash
git clone -b isramiftari --single-branch https://github.com/Projekti-Sistemi-i-parkimit/AUTOPARKING.git
cd AUTOPARKING
```

- **Windows:** dopio-klik mbi `start_app.bat`. Herën e parë instalon varësitë dhe hap `.env` në Notepad; ruaje dhe mbylle.
- **Linux / macOS:** `cp .env.example .env`, pastaj `cd backend && npm ci && npm start`.

|                                                       | Adresa                       |
| ----------------------------------------------------- | ---------------------------- |
| Faqja e shoferëve                                     | http://localhost:3000        |
| Paneli i adminit (herën e parë krijon vetë llogarinë) | http://localhost:3100        |

Databaza me 390 vendet krijohet vetë në nisjen e parë. Parkingjet 2–4 mbushen me vetura kur ndez
**Simulimin e trafikut** te _Vendet e parkimit_. Hapat e plotë, Docker dhe Render: [Instalimi dhe nisja](#-instalimi-dhe-nisja).

## 📖 Përmbledhje

| Parkingu      | Lloji                         | Vende | Si funksionon                                          |
| ------------- | ----------------------------- | :---: | ------------------------------------------------------ |
| **Parking 1** | Maketa **fizike** me Arduino  |   6   | 8 sensorë HC-SR04, LCD, dy barriera, QR-kode te vendet |
| **Parking 2** | Garazh i mbyllur (virtual)    |  120  | Rezervime dhe parkim online                            |
| **Parking 3** | Parking i jashtëm (virtual)   |  72   | Rezervime dhe parkim online                            |
| **Parking 4** | Ndërtesë me 4 kate (virtuale) |  192  | 48 vende për kat, katet lidhen me rampë                |

Gjithsej **390 vende**. Numri i tyre caktohet në një skedar të vetëm,
[`frontend/shared/js/lots.js`](frontend/shared/js/lots.js); serveri i shton vetë vendet e reja në databazë.

## ✨ Funksionalitetet

**Shoferi**

- Hartë 3D live: vetura hyn nga barriera dhe parkon kur vendi zihet; ditë, muzg dhe natë. Edhe hartë 2D.
- «Gjej vendin më të afërt»: zgjedh vendin e lirë dhe tregon rrugën deri aty.
- Rezervim vetëm me targë, faturë me QR, pagesë demonstruese, kohëmatës live prej rezervimit.
- «Gjej veturën» me rrugë të animuar, «Vozit» me W A S D, asistent me pyetje të lira.
- Parashikimi i zënies te ballina: 12 orët e ardhshme, kulmi dhe gabimi i matur, nga mostrat reale (duhen 3 ditë histori).
- «Historiku im» (`#/history`, vetëm me llogari): parkimet, totalet, filtrat dhe fatura PDF. Targa vetëm nuk mjafton.
- Njoftim rreth 10 min para daljes së planifikuar (në faqe dhe Web Push, edhe me faqen e mbyllur) dhe «+1 orë» pa pagesë shtesë. Faqja instalohet si aplikacion (PWA).
- Lista e pritjes: kur parkingu është plot, vendi i liruar mbahet 10 minuta për të parin në radhë (kërkon llogari).
- Vende me karikim elektrik dhe për persona me aftësi të kufizuara.
- Shqip dhe anglisht, temë e errët dhe e çelët.

**Admini (server më vete)**

- Përmbledhja: gjendja e çdo parkingu dhe kati, hyrje-daljet e fundit, sensorët dhe barrierat.
- Rezervimet dhe faturat: të arkëtuara, të papaguara, pagesë kesh.
- Vendet, vizitorët, QR-kodet, simulimi i trafikut, përdoruesit, çelësat API dhe audit log.

**Ekrani i hyrjes (`#/display`)**

- Për TV, monitor ose projektor: `http://localhost:3000/#/display`, pa kyçje. Tasti `F` = ekran i plotë.
- Vendet e lira, çdo parking, lëvizjet e fundit, sensorët dhe barrierat, live me SSE. Asnjë targë apo emër.
- Kur bie lidhja e tregon qartë dhe rilidhet vetë.

**Maketa (Arduino Uno)**

- 6 vende me sensorë, sensor hyrjeje dhe daljeje, 2 servo, LCD 16×2.
- Barriera e daljes hapet vetëm kur është skanuar QR-ja e vendit. Vendin e rezervuar e verifikon vetëm rezervuesi.

### Reale dhe e simuluar

| Reale                                                      | E simuluar                            |
| ---------------------------------------------------------- | ------------------------------------- |
| Sensorët, barrierat dhe LCD-ja, kur Arduino është i lidhur | Trafiku te Parking 2–4                |
| Rezervimet, faturat, koha, llogaritja e çmimit             | Vetë pagesa: asnjë kartelë nuk preket |
| Rruga deri te vendi dhe vendi më i afërt                   |                                       |

Të dhënat e simuluara numërohen gjithmonë veç nga ato reale.

## 🇬🇧 English

AutoParking is a smart parking system: a physical Arduino model with ultrasonic sensors plus three virtual car
parks (390 spots), shown on a live 3D map with reservations, invoices, a nearest-spot finder and an admin panel.

1. Install [Git](https://git-scm.com) and [Node.js 22+](https://nodejs.org), then clone the branch as shown above.
2. Windows: run `start_app.bat`. Linux/macOS: `cp .env.example .env`, then `cd backend && npm ci && npm start`.
3. Open http://localhost:3000/?lang=en for drivers and
   http://localhost:3100 for the admin panel, where you create the account on first use.

The SQLite database is created automatically. Payments and traffic in
Parking 2–4 are simulated. Hardware wiring: [`docs/HARDWARE.md`](docs/HARDWARE.md).

## 🏗️ Arkitektura

```mermaid
flowchart LR
    S[8 × HC-SR04] --> A[Arduino Uno<br/>parkimi-8-sensore]
    A --> L[LCD 16×2 + 2 servo]
    A <-- USB Serial 115200 --> U[Ura Web Serial<br/>Admin → Lidhja Arduino]
    U <--> API[Backend / API<br/>Node.js + Express]
    API --> DB[(SQLite)]
    API -- SSE live --> W[Webfaqja 3D]
    T[Telefoni: skanon QR] --> W
```

| Shtresa          | Përgjegjësia                                                               | Teknologjia                                   |
| ---------------- | -------------------------------------------------------------------------- | --------------------------------------------- |
| Sensorët         | Distanca për çdo vend + prania te barrierat                                | 8 × HC-SR04                                   |
| Mikrokontrolleri | Filtrimi, LCD, barrierat, rregulli i QR-së                                 | Arduino Uno, C/C++                            |
| Ura              | Sensorët → server; skanimet e QR-së → Arduino                              | Web Serial API (Chrome/Edge)                  |
| Backend/API      | Gjendjet, llogaritë, rezervimet, skanimet, SSE                             | Node.js, Express                              |
| Databaza         | Vendet, matjet, qëndrimet, rezervimet, vizitorët                           | SQLite (better-sqlite3)                       |
| Faqja publike    | Harta 3D/2D, QR, rezervimet, faturat (shoferët)                            | HTML / CSS / JavaScript, three.js (lokalisht) |
| Paneli i adminit | Vendet, faturat, sensorët, ura e Arduino-s, barrierat — **server më vete** | HTML / CSS / JavaScript                       |

> ℹ️ Arduino Uno **nuk ka Wi-Fi**, prandaj flet me webfaqen përmes USB-së: faqja _Lidhja Arduino_
> e panelit të adminit duhet të jetë e hapur në kompjuterin ku është lidhur maketa.

### Dy serverë: faqja publike dhe paneli i adminit

Paneli i adminit **nuk është pjesë e faqes publike** — nuk ka buton, lidhje apo skedar të tij atje.
Ai shërbehet nga një server më vete:

|                      | Adresa lokale                          | Kush e hap                          | Çfarë shërben                                              |
| -------------------- | -------------------------------------- | ----------------------------------- | ---------------------------------------------------------- |
| **Faqja publike**    | `http://localhost:3000` (`PORT`)       | shoferët, telefonat                 | `frontend/public` + API-ja publike                         |
| **Paneli i adminit** | `http://localhost:3100` (`ADMIN_PORT`) | vetëm stafi, vetëm nga ky kompjuter | `frontend/admin` + API-ja e adminit + dokumentimi i API-së |

- Lokalisht dhe në Docker të dy serverët nisen bashkë (një proces, një databazë). Porta publike
  **nuk i ka** rrugët `/api/admin/*` as `/api/docs`; paneli pranon lidhje vetëm nga `127.0.0.1`.
- Në cloud me një portë të vetme (Render) niset vetëm faqja publike. Paneli hapet veçmas, në
  kompjuterin e operatorit, me **`start_admin_online.bat`** (ose `API_URL=https://… npm run admin`):
  ai shërben panelin te `http://localhost:3200` dhe ia përcjell thirrjet serverit në cloud.
  API-ja e adminit atje mbetet e mbrojtur me kyçje dhe sesione.

## 🔌 Pajisjet dhe pinet

Lista e komponentëve, **tabela e pineve**, ushqimi elektrik, ngarkimi i kodit dhe protokolli serial:
➡️ [`docs/HARDWARE.md`](docs/HARDWARE.md)

> ⚠️ **D0/D1 janë linja e USB-së.** Tabela e pineve e projektit e vë sensorin e hyrjes në D0/D1; ashtu maketa
> punon vetëm e pavarur (LCD + barrierat), **pa QR-kode dhe pa rezervime**, sepse Arduino s'flet dot me webfaqen.
> Që gjithçka të funksionojë zhvendosen vetëm **3 tela**: Hyrje-Trig D0 → A0 (bashkë me Trig-un e Daljes),
> Hyrje-Echo D1 → D12, P6-Trig D12 → D2 (bashkë me Trig-un e P1). Firmware-i e njeh vetë në ndezje cilën lidhje
> ka përpara dhe e shkruan në LCD (`Pinet: USB + QR` / `Pinet si në foto`). Detajet te dokumenti i harduerit.

## 📐 Logjika e zbulimit të zënies

| Matja                            | Gjendja                                          |
| -------------------------------- | ------------------------------------------------ |
| ≤ 3 cm                           | 🔴 **E zënë**                                    |
| ≥ 4 cm (ose asgjë brenda rrezes) | 🟢 **E lirë**                                    |
| Sensori s'përgjigjet             | ⚪ **Pa sinjal** (nuk interpretohet si "e lirë") |

Filtrimi (mediana e 3 matjeve, histerezë, vonesë 0.6 s) bëhet në Arduino; i njëjti rezultat shfaqet
në LCD dhe në webfaqe. Pragjet kalibrohen te konstantet në fillim të firmware-it.

## 📂 Struktura e repo-s

```text
.
├── arduino/
│   └── parkimi-8-sensore/   # Firmware v3: 8 sensorë, 2 servo, LCD, rregulli i QR-së dhe i rezervimeve
│       ├── parkimi-8-sensore.ino
│       └── LcdI2C.h         # Drejtuesi i LCD-së (pa librari shtesë)
├── backend/
│   ├── src/
│   │   ├── server.js        # Nis dy serverët: faqja publike (PORT) + paneli i adminit (ADMIN_PORT)
│   │   ├── admin-gateway.js # Paneli i adminit më vete, i lidhur me serverin në cloud (API_URL)
│   │   ├── app.js           # Aplikacioni publik + ai i adminit (e njëjta databazë)
│   │   ├── sites.js         # Cila dosje e frontend-it shërbehet nga cili server
│   │   ├── services/        # parking.js (rregullat e parkimit), simulator.js (trafiku i simuluar)
│   │   ├── routes/ db/ middleware/ realtime/ docs/
│   └── tests/               # Testet e automatizuara (node --test)
├── frontend/
│   ├── public/              # FAQJA PUBLIKE (shoferët) — porta 3000
│   │   ├── index.html       # Korniza (menyja anësore, skedat Parking 1–4)
│   │   ├── js/app.js        # Pamjet: ballina, harta, QR, gjej veturën, rezervo, fatura
│   │   ├── js/forecast.js   # Ballina: parashikimi i zënies (SVG)
│   │   ├── js/display.js    # Ekrani i hyrjes #/display
│   │   ├── js/history.js    # Historiku im #/history
│   │   ├── js/notify.js     # Njoftimet dhe «+1 orë»
│   │   ├── js/waitlist.js   # Lista e pritjes
│   │   ├── css/             # forecast.css, display.css, history.css
│   │   ├── js/map2d.js      # Harta 2D
│   │   ├── js/scene3d.js    # Skena 3D (three.js) — e njëjta për të 4 parkingjet
│   │   ├── js/traffic3d.js  # Veturat që hyjnë e dalin live në 3D
│   │   ├── js/site3d.js     # Mjedisi 3D i ParkSmart3D: garazhi, parkingu i jashtëm, ndërtesa
│   │   ├── js/vegetation3d.js # Pemët dhe shkurret
│   │   ├── js/stage3d.js    # Pamjet, zmadhimi, drita dhe ekrani i plotë te harta 3D
│   │   ├── js/city3d.js, bays3d.js, maket3d.js   # Qyteti përreth, vendet, maketa 3D
│   │   ├── sw.js, offline.html   # Faqja kur s'ka lidhje me serverin
│   │   ├── js/lcd.js        # Pasqyra e LCD-së së maketës (i njëjti tekst si në LCD-në e vërtetë)
│   │   ├── vendor/three/    # three.js (lokalisht, pa internet)
│   │   └── assets/models/   # Modeli 3D i veturës
│   ├── admin/               # PANELI I ADMINIT — server më vete, porta 3100
│   │   ├── index.html       # Faqja e hyrjes + korniza e panelit
│   │   ├── js/main.js       # Kyçja, menyja, përditësimet live
│   │   ├── js/admin.js      # Seksionet + fleta e QR-kodeve
│   │   ├── js/serial.js     # Ura USB ⇄ webfaqe (Arduino)
│   │   ├── js/api-admin.js  # Thirrjet e API-së së adminit dhe të urës
│   │   └── css/admin.css
│   └── shared/              # E përbashkët për të dyja faqet
│       ├── css/             # styles.css (komponentët) + parksmart.css (dizajni, 3D, printimi)
│       ├── js/i18n.js       # Gjuha SQ | EN; fjalori te i18n-en.js
│       ├── js/              # api.js (klienti i API-së), core.js (UI, tema),
│       │                    # lots.js (4 parkingjet: sa vende, korsi e kate ka secili — burimi i vetëm)
│       └── vendor/          # Gjeneruesi i QR-ve
├── devops/                  # Monitorimi lokal (Prometheus + Grafana)
├── docs/LICENCAT.md         # Kreditet e modeleve 3D dhe bibliotekave
├── docs/DATABAZA.md         # Tabelat dhe si krijohet databaza
├── docs/HARDWARE.md         # Pinet, ushqimi, protokolli, lista e provës së maketës
├── docs/raporti/            # Raporti i projektit v4 (ndarja e detyrave, Word), raporti i pajisjeve, diagramet
├── CONTRIBUTING.md          # Rregullat e punës me Git (degët, commit-et, PR-të)
├── Tedhenatperkodarduino.PNG  # Tabela e pineve e projektit (fotoja)
├── start_app.bat            # Nisja me një klik (Windows) — hap faqen kryesore
├── start_admin_online.bat   # Paneli i adminit i lidhur me serverin online (cloud)
└── README.md
```

## 🚀 Instalimi dhe nisja

### 0. Çfarë duhet në kompjuter

| Mjeti                                        | Për çfarë                          | Lidhja                               |
| -------------------------------------------- | ---------------------------------- | ------------------------------------ |
| **Git**                                      | Marrja dhe ruajtja e kodit         | <https://git-scm.com>                |
| **Node.js 22+**                              | Nisja e serverit (pa Docker)       | <https://nodejs.org>                 |
| **Chrome ose Edge**                          | Lidhja me Arduino (Web Serial API) | —                                    |
| **Arduino IDE** _(vetëm për maketën fizike)_ | Ngarkimi i firmware-it             | <https://www.arduino.cc/en/software> |
| **Docker** _(opsionale)_                     | Nisja me një komandë (shih 3a)     | <https://www.docker.com>             |

### 1. Merr kodin

```bash
git clone -b isramiftari --single-branch https://github.com/Projekti-Sistemi-i-parkimit/AUTOPARKING.git
cd AUTOPARKING
```

Pas bashkimit në `main`, pjesa `-b isramiftari --single-branch` nuk duhet më.

**Çfarë NUK vjen me Git (e krijon ose e merr ti):**

| Skedar / dosje          | Pse nuk është në Git            | Si e merr                                                                                                                                                                           |
| ----------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.env`                  | përmban fjalëkalime dhe sekrete | `cp .env.example .env` (ose `start_app.bat` e krijon vetë). Lokalisht mund të mbetet siç është: llogaria e adminit krijohet te paneli. Për Docker dhe Render duhet `ADMIN_PASSWORD` |
| `backend/node_modules/` | varësitë e Node.js              | `npm install` nga `backend/` (`start_app.bat` e bën vetë)                                                                                                                           |
| `backend/data/`         | databaza lokale SQLite          | krijohet vetë në nisjen e parë; struktura: [`docs/DATABAZA.md`](docs/DATABAZA.md)                                                                                                   |

> Repo-ja është publike: **mos vendos kurrë** fjalëkalime, çelësa API ose `.env` te kodi dhe te commit-et.

### 2. Ngarko kodin në Arduino

1. Hap `arduino/parkimi-8-sensore/parkimi-8-sensore.ino` në Arduino IDE, zgjidh **Board: Arduino Uno** dhe portën.
   Nuk duhet instaluar asnjë librari: drejtuesi i LCD-së (`LcdI2C.h`) është në të njëjtën dosje, kurse `Servo`
   vjen me Arduino IDE.
2. Ngarko (Upload). LCD-ja tregon në nisje cilën lidhje pinesh gjeti dhe sa sensorë përgjigjen
   (`Pinet: USB + QR / Sensorët: 8/8 OK`).
3. Për kontroll: _Paneli i adminit → Lidhja Arduino_ tregon live distancën e çdo sensori (ose Serial Monitor
   në **115200 baud**).

Hapat e plotë dhe pinet: [`docs/HARDWARE.md`](docs/HARDWARE.md).

### 3a. Nisja me Docker (e rekomanduar)

I gjithë sistemi (backend + frontend + databaza) niset me një komandë të vetme:

```bash
cp .env.example .env      # vendos ADMIN_PASSWORD (e detyrueshme) etj.
docker compose up -d --build
docker compose logs backend   # çelësi API i urës shfaqet VETËM një herë këtu — ruaje!
```

- Faqja kryesore: `http://localhost:3000` (porta ndryshohet me `PORT` në `.env`)
- Paneli i adminit: `http://localhost:3100` (`ADMIN_PORT`) — i hapur vetëm nga ky kompjuter
- Ndalja: `docker compose down` — **të dhënat RUHEN** në volumin `parking_data`
- ⚠️ **MOS** përdor `docker compose down -v` në operim normal — kjo **fshin databazën**!

**Arkitektura Docker:** një kontejner — backend-i Node (imazh `node:22-slim`,
përdorues pa privilegje, healthcheck në `/api/health`, `restart: unless-stopped`)
shërben faqen publike në portën 3000 dhe panelin e adminit në portën 3100 (e lidhur
vetëm në `127.0.0.1`), dhe mban databazën SQLite në volumin e qëndrueshëm
`parking_data` (`/data/parking.db`). Ura e Arduino-s punon në shfletuesin e operatorit
(Web Serial), prandaj kontejneri s'ka nevojë për qasje USB. Inicializimi i databazës
dhe seed-i (admini + çelësi API) ekzekutohen automatikisht në nisje dhe janë idempotentë.

| Variabla (.env)                                 | Default           | Përshkrimi                                                                                                                                                                |
| ----------------------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                                          | `3000`            | Porta e faqes publike                                                                                                                                                     |
| `ADMIN_PORT`                                    | `3100`            | Porta e panelit të adminit (server më vete); `off` = nuk niset (në Render vetvetiu)                                                                                       |
| `ADMIN_BIND`                                    | `127.0.0.1`       | Nga ku pranon lidhje paneli — default vetëm nga ky kompjuter                                                                                                              |
| `API_URL`                                       | (bosh)            | Vetëm për `npm run admin`: serveri kryesor me të cilin lidhet paneli                                                                                                      |
| `ADMIN_USERNAME`                                | `admin`           | Admini fillestar                                                                                                                                                          |
| `ADMIN_PASSWORD`                                | — (e detyrueshme) | Fjalëkalimi i adminit fillestar                                                                                                                                           |
| `BRIDGE_API_KEY`                                | (gjenerohet)      | Çelësi API i urës; bosh = gjenerohet në nisjen e parë                                                                                                                     |
| `SESSION_TTL_HOURS`                             | `12`              | Kohëzgjatja e sesionit të adminit                                                                                                                                         |
| `PUBLIC_BASE_URL`                               | (bosh)            | URL-ja publike në prodhim (`https://autoparking.onrender.com`) — përdoret në kodet QR; bosh = `RENDER_EXTERNAL_URL` (në Render) ose adresa e shfletuesit                  |
| `RESERVATION_RATE_CENTS`                        | `100`             | Tarifa për orë, në cent; `0` = falas                                                                                                                                    |
| `OCC_THRESHOLD_CM` / `MAX_RANGE_CM`             | `3` / `10`        | Pragjet e klasifikimit (cm)                                                                                                                                               |
| `SENSOR_OFFLINE_S`                              | `45`              | Sekondat e heshtjes së Arduino-s para se vendet me sensor të shënohen OFFLINE                                                                                             |
| `SIMULATE_TRAFFIC`                              | (bosh)            | Trafiku i simuluar në Parking 2–4: bosh/`0`/`off` = i ndalur; numër `10`–`95` = niset vetë me kaq % zënie. Zgjedhja e adminit në panel ruhet në databazë dhe ka përparësi |
| `TIME_ZONE`                                     | `Europe/Belgrade` | Zona kohore e orëve në faturat PDF |
| `NOTIFY_BEFORE_MIN`                             | `10`              | Sa minuta para daljes së planifikuar dërgohet njoftimi |
| `WAITLIST_OFFER_MIN`                            | `10`              | Sa minuta mbahet vendi për të parin në listën e pritjes |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`        | (krijohen vetë)   | Çelësat Web Push; bosh = krijohen një herë dhe ruhen në databazë |
| `GRAFANA_ADMIN_USER` / `GRAFANA_ADMIN_PASSWORD` | `admin` / `admin` | Vetëm për profilin lokal `monitoring`                                                                                                                                     |

### 3b. Nisja pa Docker (zhvillim lokal)

**Windows, me një klik:** dopio-klik mbi **`start_app.bat`** — instalon varësitë herën e parë,
nis serverin dhe hap vetë **faqen kryesore** në shfletues. Adresa e panelit të adminit shfaqet
në dritaren e zezë.

Me dorë:

```bash
cp .env.example .env      # NË RRËNJË të repo-s — burimi i vetëm i konfigurimit
cd backend
npm install
npm run seed              # gjeneron çelësin API të urës (shfaqet vetëm një herë)
npm start                 # faqja publike :3000 + paneli i adminit :3100
```

Kredencialet e adminit bootstrap lexohen nga environment-i (`ADMIN_USERNAME` /
`ADMIN_PASSWORD` në `.env` e rrënjës lokalisht, ose Render → Environment në prodhim).

**Adminët e ekipit** (emir, erblin, isra, erdi, loresa, blendi) krijohen një herë me:

```bash
npm run seed:admins                                        # lokalisht (nga backend/)
docker compose exec backend node src/db/seed-admins.js     # në Docker
```

Fjalëkalimet fillestare (8 shifra, të rastësishme) shfaqen **vetëm një herë** në
terminal — shpërndaji privatisht; në databazë ruhet vetëm hash-i scrypt. Në hyrjen
e parë secili detyrohet ta ndryshojë fjalëkalimin. Në Render ekzekutohet e njëjta
komandë një herë nga **Render → Shell** (databaza në Persistent Disk e ruan).

### 3c. Monitorimi lokal (opsional — Prometheus + Grafana)

```bash
docker compose --profile monitoring up -d
```

Prometheus: `http://localhost:9090` · Grafana: `http://localhost:3001` (vetëm
në 127.0.0.1, nuk deployohen në Render). Detajet: [`devops/README.md`](devops/README.md).

### 3d. Deployment në Render

Render **nuk e lexon** skedarin lokal `.env` — variablat vendosen te
**Render → Service → Environment**. Të nevojshmet:

| Variabla në Render                                                          | Vlera                                                                                                                                                                                                                |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ADMIN_USERNAME`                                                            | emri i adminit (p.sh. `admin`)                                                                                                                                                                                       |
| `ADMIN_PASSWORD`                                                            | **e detyrueshme** — fjalëkalim real, min. 8 karaktere (placeholder-ët refuzohen)                                                                                                                                     |
| `PUBLIC_BASE_URL`                                                           | `https://autoparking.onrender.com` — që kodet QR (vendet e Parking 1 dhe faturat) të hapen nga telefonat. Nëse mungon, përdoret vetë `RENDER_EXTERNAL_URL` e Render-it                                               |
| `RESERVATION_RATE_CENTS`                                                    | opsionale — tarifa për orë (default 100 cent)                                                                                                                                                                        |
| `BRIDGE_API_KEY`                                                            | opsionale — vendose vetëm nëse do çelës të caktuar; bosh = gjenerohet në nisjen e parë (shfaqet një herë në logje)                                                                                                   |
| `SESSION_TTL_HOURS`, `OCC_THRESHOLD_CM`, `MAX_RANGE_CM`, `SENSOR_OFFLINE_S` | opsionale — vetëm nëse do të ndryshosh default-et                                                                                                                                                                    |
| `SIMULATE_TRAFFIC`                                                          | opsionale — p.sh. `70`: parkingjet virtuale mbushen vetë deri në 70 % me vetura të simuluara sa herë niset serveri (e dobishme kur databaza rikrijohet në çdo rideploy). Pa të, simulimi ndizet nga paneli i adminit |

Shënime:

- `PORT` e cakton vetë Render-i — mos e vendos manualisht.
- `GRAFANA_*` nuk vendosen në Render (monitorimi është vetëm lokal).
- Databaza SQLite në Render kërkon **Persistent Disk**; monto diskun dhe vendos
  `DB_PATH` te rruga e tij (p.sh. `/data/parking.db`), përndryshe të dhënat
  humbasin në çdo rideploy.
- Sekretet nuk ekspozohen në frontend apo në përgjigjet e API-së — frontend-i
  statik shërbehet nga i njëjti backend dhe s'ka nevojë për variabla të veta.
- **Paneli i adminit nuk është në adresën publike.** Render-i ka vetëm një portë,
  prandaj atje niset vetëm faqja e shoferëve. Paneli hapet në kompjuterin e operatorit
  me **`start_admin_online.bat`** (ose `API_URL=https://autoparking.onrender.com npm run admin`
  nga `backend/`): `http://localhost:3200`, i lidhur me serverin në cloud. Kush do,
  mund ta ngrejë edhe si shërbim të dytë në Render (Start Command `npm run admin`,
  variabla `API_URL` = adresa e shërbimit kryesor).
- **Një databazë, një adresë:** rezervimet, faturat dhe QR-kodet jetojnë në
  databazën e serverit ku u krijuan. Që QR-ja e faturës të hapet nga telefoni,
  rezervimi duhet bërë te adresa publike (`https://autoparking.onrender.com`),
  jo te `localhost`. Edhe kompjuteri me Arduino-n lidhet me të njëjtin server:
  `start_admin_online.bat` → _Lidhja Arduino → Lidh USB_ (Chrome/Edge).
- Pas çdo ndryshimi të kodit duhet **rideploy** (push në degën që ndjek Render-i
  ose _Manual Deploy_), përndryshe adresa publike vazhdon të shërbejë versionin e vjetër.

### 4. Hap webfaqen

- **Faqja kryesore:** `http://localhost:3000` (me `start_app.bat` hapet vetë).
- **Paneli i adminit:** `http://localhost:3100` — server më vete; faqja kryesore nuk ka asnjë lidhje te ai.
  - **Hyrja e parë:** paneli të pyet vetë për emrin e përdoruesit dhe fjalëkalimin (min. 8 karaktere) —
    s'ka fjalëkalim të paracaktuar. Herën tjetër kyçesh me to. Kjo lejohet vetëm nga kompjuteri ku punon
    serveri dhe vetëm një herë; në serverin online (Render) vlejnë `ADMIN_USERNAME` / `ADMIN_PASSWORD`.
  - **E harrove fjalëkalimin?** Mbylle serverin, pastaj `cd backend && npm run admin:reset` — paneli kthehet
    te hyrja e parë (të dhënat e parkingut nuk preken).
  - `ADMIN_USERNAME` / `ADMIN_PASSWORD` nga `.env` mbeten të vlefshme si mënyrë e dytë kyçjeje.
- Dokumentimi i API-së: `http://localhost:3100/api/docs` (te serveri i adminit).
- Lidhja me Arduino: _Paneli i adminit → Lidhja Arduino → Lidh USB_ (Chrome/Edge) dhe vendos çelësin API të urës.
- Pa maketë? _Lidhja Arduino → Fillo demon_ simulon sensorët e Parking 1 (shënohet qartë si DEMO).
- Parkingjet virtuale bosh? _Paneli i adminit → Vendet e Parkimit → Simulimi i trafikut_: zgjidh zënien
  (p.sh. 75 %) dhe shtyp **«Nis simulimin»** — Parking 2–4 mbushen dhe veturat vijnë e ikin vetë, kështu që
  gjetja e vendit bëhet si në një parking të vërtetë. **«Ndalo»** i lë veturat ku janë; **«Largo veturat e
  simuluara»** i heq të gjitha. Veturat e vërteta, rezervimet dhe maketa nuk preken.

### Puna me Git (ekipi)

Rregullat e plota: [`CONTRIBUTING.md`](CONTRIBUTING.md). Përmbledhja:

```bash
git pull                                  # para çdo pune: merr versionin më të fundit
git checkout -b emri/veçoria              # p.sh. isra/qr-faqja — puna bëhet në degën tënde
# ... ndrysho, provo ...
cd backend && npm test                    # të gjitha testet duhet të kalojnë
cd ..
git add <skedarët e tu>                   # mos shto .env, backend/data/ ose node_modules/
git commit -m "Çfarë u bë dhe pse"        # commit-e të vogla, mesazh i qartë
git push -u origin emri/veçoria
```

Pastaj hap **Pull Request** drejt `main` dhe të paktën një anëtar tjetër e rishikon para se të bashkohet.
Mos bëj kurrë `push --force` në `main` ose në degën e dikujt tjetër.

## 📱 QR-kodet dhe «Gjej veturën»

Sistemi ka **dy lloje QR-kodesh**:

| Ku                            | Çfarë është QR-ja                                                         | Rregulli i rampës                                                                                                                 |
| ----------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **Parking 1** (maketa fizike) | QR-ja e **vendit** (A-P1 … A-P6), e printuar dhe e ngjitur te vendi       | pa skanim dhe verifikim barriera e daljes **nuk hapet**                                                                           |
| **Parking 2–4** (online)      | QR-ja e **faturës** së rezervimit — hap faturën dhe pagesën online        | hyrja e lirë; pagesa bëhet **në dalje** («Po largohem» / check-out)                                                                 |
| Rezervim te Parking 1         | QR-ja e **vendit** e skanuar nga rezervuesi + QR-ja e faturës për pagesën | vendin e rezervuar e verifikon **vetëm rezervuesi**; të tjerët refuzohen («ndërro vendin»). Pa pagesë barriera e daljes nuk hapet |

**Një herë, nga admini — printimi i 6 QR-kodeve të Parking 1**

1. _Paneli i adminit → QR-kodet (Parking 1)_. Në adresën publike (`https://autoparking.onrender.com`) kodet janë gati;
   lokalisht telefoni dhe kompjuteri duhet të jenë në të njëjtin Wi-Fi.
2. Vetëm lokalisht: te «Adresa që hapin telefonat» shtyp **Përdor http://192.168.x.x:3000** (jo `localhost` — telefonat s'e hapin).
3. **Printo 6 QR-kodet** → një faqe A4 → prej dhe ngjit secilin kod te vendi i vet (A-P1 … A-P6).

**Çdo herë, nga shoferi**

1. Parkon dhe skanon QR-kodin e vendit me kamerën e telefonit.
2. Herën e parë shkruan vetëm targën (telefoni dhe emri opsionalë); më pas njihet vetë dhe vetëm konfirmon
   «A je me këtë veturë?» → **«Po, ruaje vendin»**.
3. Kur kthehet: hap webfaqen → **«Gjej veturën»** → harta e çon me rrugë të vizatuar deri te vendi.
4. Në dalje: barriera hapet vetëm për veturat që e kanë skanuar kodin. Pa skanim, LCD-ja shkruan
   `NDAL! PA QR-KOD / Skano vendin P3` dhe barriera mbetet e mbyllur derisa të skanohet kodi.

**Rezervimi, fatura dhe pagesa (të 4 parkingjet)**

1. Kliko një vend të lirë → «Rezervo» (shoferi i njohur vetëm konfirmon «Po, rezervo»). Formulari tregon tarifën,
   p.sh. `1.00 €/orë` (`RESERVATION_RATE_CENTS`, ose për çdo parking me `PUT /api/admin/pricing/{parkingu}`). Koha e pagesës fillon **sapo të rezervosh** (ose në orën
   e zgjedhur) dhe ecën deri në dalje: çdo orë e nisur llogaritet e plotë, minimumi 1 orë. Pasi të ketë filluar, rezervimi
   anulohet vetëm me «Paguaj dhe anulo»; më parë anulohet falas. Kush nuk vjen, e ka faturën e kohës sa u mbajt vendi. Pas pagesës ka 15 minuta për të dalë; pastaj paguhen orët shtesë.
2. Del **fatura** (p.sh. `F-2026-00042`) me shënimin **«Paguhet në dalje»** dhe me **QR-në e faturës** — e skanon me
   telefon, e sheh kur të duash dhe e paguan në fund (kartelë ose e-banking). Fatura printohet / ruhet si PDF.
3. **Paguhet në fund:** te Parking 2–4 hyn pa paguar; kur shtyp «Po largohem» del shuma, paguan dhe vendi lirohet.
   **Pa pagesë** vendi nuk lirohet, rezervimi nuk mbyllet dhe rampa e daljes nuk hapet (as duke ndërruar vend). Te maketa barriera e daljes hapet pasi të paguhet fatura.
4. Faturat e mia janë te _QR Parking → Faturat e mia_; admini i sheh te _Rezervimet · Faturat_ (totalet e
   arkëtuara / të papaguara) dhe mund ta shënojë një faturë **«Pagoi kesh»**.

> Pagesa online është **demonstruese (simulim)**: nuk lidhet me bankë dhe nuk kërkon/ruan të dhëna kartele.

**Rezervimi te maketa (Parking 1).** Maketa s'ka drita te çdo vend që ta tregojnë rezervimin, prandaj rregulli
zbatohet me QR-kodin e vendit:

1. Vendi i rezervuar del me `R` në LCD (`Vende:6  Lira:3 / Zëna:2  Rezerv:1`) dhe portokalli në hartë; nuk
   numërohet si i lirë.
2. **Rezervuesi** parkon dhe e skanon QR-kodin e vendit → verifikohet dhe barriera e daljes i hapet.
3. **Kushdo tjetër** që parkon aty dhe e skanon QR-kodin **nuk mund të verifikohet**. Në telefon i shfaqet
   «**Vendi A-P3 është i rezervuar — ndërro vendin e parkimit**» bashkë me vendet e lira dhe distancën e tyre nga
   hyrja; LCD-ja shkruan `P3 I REZERVUAR / Ndërro vendin!` dhe admini e sheh ngjarjen te barrierat. Shoferi e
   zhvendos veturën te një vend i lirë dhe skanon QR-kodin e atij vendi.
4. Sensori vetëm e sheh që vendi u zu — **nuk e di kush parkoi**; prandaj vetura në një vend të rezervuar mbetet
   e paverifikuar (`!` në LCD, «pa QR» në panel) derisa ta skanojë rezervuesi.
5. Me faturë **të papaguar**, rezervuesi që skanon merr `P3: pa pagesë / Paguaj faturën` dhe në dalje
   `NDAL! PA PAGESË / Paguaj: vendi P3`; sapo paguhet fatura (`Pagesa OK: P3`) barriera hapet.

Në Parking 2–4 (virtualë) parkimi bëhet me **«Parko këtu»** në hartë ose me modalitetin **«Vozit»** — aty nuk ka
QR te vendet (adresa e vjetër e QR-së së një vendi tregon vetëm faturën/rezervimin).

> QR-kodi **nuk e detekton veturën** — ai lidh shoferin me vendin. Zënien e detektojnë sensorët.

## 🧪 Testimi

Testet e automatizuara të backend-it (**195 teste**: hyrja e parë e adminit, ndarja faqe publike / panel admini,
faturat dhe pagesat e rezervimeve, përdorimi pa regjistrim, rezervimet te maketa, dy barrierat, autentikimi,
sensorët, llogaritë e vizitorëve, skanimi i QR-së dhe verifikimi për barrierën, rezervimet, SSE, databaza,
kufizimi i login-it; rregullat e maketës — vendi i rezervuar e refuzon skanimin e të tjerëve
(`physical-rules.test.js`); planimetria e 390 vendeve dhe rrugët deri te çdo vend, edhe nëpër rampë
(`layout.test.js`); trafiku i simuluar (`simulator.test.js`); rekomandimi, parashikimi, privatësia dhe siguria
(`intelligence.test.js`); parashikimi te ballina (`forecast.test.js`) dhe ekrani i hyrjes (`display.test.js`); historiku dhe faturat PDF (`history.test.js`); njoftimet dhe zgjatja (`notifications.test.js`); lista e pritjes (`waitlist.test.js`); përkthimi anglisht (`i18n.test.js`)):

```bash
cd backend && npm test
```

Testet manuale të sistemit të plotë:

| Testi                                         | Rezultati i pritshëm                                                                                                                 |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Vendi i lirë                                  | Paraqitet i lirë në hartë; LCD: `Lira` rritet                                                                                        |
| Vendi i zënë                                  | Paraqitet i zënë; LCD: `Zëna` rritet, në hartën e LCD-së `!` derisa të skanohet QR-ja                                                |
| Skanimi i QR-së                               | LCD: `QR OK: vendi P3`; harta e LCD-së kalon nga `!` në `■`; në webfaqe «QR ✓»                                                       |
| Dalje pa skanim                               | Barriera e daljes mbetet e mbyllur; LCD: `NDAL! PA QR-KOD / Skano vendin P3`                                                         |
| Dalje pas skanimit                            | Barriera e daljes hapet; LCD: `Rrugë të mbarë!`                                                                                      |
| Skanim në vend të rezervuar nga dikush tjetër | Telefoni: «Vendi është i rezervuar — ndërro vendin e parkimit»; LCD: `P3 I REZERVUAR / Ndërro vendin!`; vetura mbetet e paverifikuar |
| Rezervim i ri te maketa                       | LCD: `Rezervim i ri / Vendi P3`; `Rezerv` rritet dhe `Lira` zbret                                                                    |
| Parkingu plot                                 | Barriera e hyrjes mbetet e mbyllur; LCD: `PLOT! S'ka vend`                                                                           |
| Pragu i distancës (rreth 3 cm)                | Klasifikimi përputhet me konfigurimin                                                                                                |
| Pa echo                                       | Shfaqet paralajmërim teknik                                                                                                          |
| USB i shkëputur                               | Aplikacioni njofton humbjen e lidhjes                                                                                                |
| QR Code                                       | Vendi identifikohet dhe ruhet                                                                                                        |
| Ndërrimi i sektorit                           | Harta filtrohet sipas sektorit                                                                                                       |
| Statistikat                                   | Numrat përditësohen saktë                                                                                                            |
| Databaza                                      | Ndryshimi ruhet dhe lexohet saktë                                                                                                    |

Rezultatet dhe fotografitë e testeve ruhen në [`docs/`](docs/).

## 🗓️ Plani i realizimit

- [ ] 1. Planifikimi (role, pajisje, skema e pinave, dizajni)
- [ ] 2. Testimi i sensorëve (2 ekzistues, pastaj 8)
- [ ] 3. Modeli fizik (bazë, vija, vende, sensorë, LED)
- [ ] 4. Arduino dhe USB (kodi C/C++, format serial i qëndrueshëm)
- [ ] 5. Frontend-i (hartë, sektorë, statistika, QR)
- [ ] 6. Backend dhe databaza
- [ ] 7. Testimi i përgjithshëm
- [ ] 8. Raporti dhe prezantimi

## 👥 Ekipi

| Anëtari                         | Roli                                                                                | Përgjegjësitë kryesore                                                                                   |
| ------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| **Erblin Baliqi** (koordinator) | Koordinimi, gjithë pjesa fizike, chatbot-i i faqes kryesore                         | Afatet, bordi i projektit, Arduino C/C++, skema e lidhjeve, modeli fizik, tabela LED, chatbot-i (E1–E12) |
| **Blend Arifi**                 | Simulatori, diagramet, research, analiza dhe modeli i biznesit, analiza e rreziqeve | Simulatori i Arduinos, diagramet e projektit, analizat (B1–B6)                                           |
| **Emir Daku**                   | API, kohë reale, auth, Git                                                          | Backend/API, SSE, autentikimi, endpoint-et për chatbot-in, Git dhe deploy (M1–M7)                        |
| **Erdi Latifi**                 | Databaza e parkimit, statistikat, admin i të dhënave                                | Skema `parking`, statistikat, të dhënat DEMO, admin CRUD, backup (D1–D6)                                 |
| **Isra Miftari**                | Webfaqja, QR dhe databaza e QR, komponentët UI                                      | Harta, filtrimi dhe statistikat, QR për çdo vend, skema `qr`, menaxheri i QR (I1–I7)                     |
| **Loresa Demiri**               | Testimi, dokumentimi, prezantimi                                                    | Plani i testimit, QA, dokumentimi, prezantimi, kontrolli i gjuhës (L1–L6)                                |

**Mentore:** Prof. Ass. Dr. Aferdita Ibrahimi

Ndarja e plotë e detyrave (numrat E/B/M/D/I/L, dorëzimet dhe degët e GitHub) është në
[`docs/raporti/Raporti_i_projektit_v4_ndarja_e_detyrave.docx`](docs/raporti/Raporti_i_projektit_v4_ndarja_e_detyrave.docx).

## ⚠️ Kufizimet dhe zhvillimet e ardhshme

- Maketa ka 6 vende; sensorët ultrasonikë janë të ndjeshëm ndaj këndit dhe sipërfaqes së objektit.
- Arduino Uno s'ka Wi-Fi: rregulli i QR-së kërkon që ura USB (_Lidhja Arduino_) të jetë e hapur në kompjuter.
  Një version me ESP32 do ta bënte maketën të pavarur.
- Te dalja ka një sensor të vetëm, ndaj veturat njihen sipas radhës së largimit nga vendet (jo me kamerë/targë).
- Maketa s'ka drita te çdo vend për të treguar rezervimin: rregulli zbatohet me QR-kodin (rezervuesi verifikohet,
  të tjerët marrin njoftimin «ndërro vendin») dhe me `R` në LCD.
- Firmware-i v3 kompilohet për Arduino Uno dhe është provuar me simulues, por **jo ende në maketën e vërtetë** —
  lista e provës hap pas hapi është te [`docs/HARDWARE.md`](docs/HARDWARE.md#9-lista-e-provës-në-maketën-e-vërtetë).
- Veturat e simulimit të trafikut (Parking 2–4) janë vetëm për demonstrim: quhen «Simulim» dhe kanë targa me
  kode rajoni që s'ekzistojnë (`08-…`, `09-…`), që të mos ngatërrohen me vetura të vërteta.
- Kush e di targën e plotë mund ta gjejë ku është vetura, sepse «Gjej veturën» punon pa regjistrim.
- Njoftimet matin kohën në server: nëse hostimi falas e fle serverin, ato vonohen derisa të zgjohet. Web Push kërkon HTTPS
  (ose `localhost`), dhe në iPhone faqen e shtuar në ekranin kryesor.
- Zgjerim i mundshëm: kamerë ANPR, pagesë me bankë, maketë me ESP32.

## 📄 Licenca

Projekti shpërndahet nën licencën **MIT**. Modelet 3D dhe bibliotekat kanë licencat e tyre: [`docs/LICENCAT.md`](docs/LICENCAT.md).

---

<div align="center">

Realizuar nga ekipi i moduleve STC dhe SEW • 2026–2027

</div>

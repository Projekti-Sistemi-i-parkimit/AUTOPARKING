<div align="center">

# 🅿️ AutoParking — Sistem Inteligjent për Monitorimin dhe Menaxhimin e Parkimit

**Prototip IoT + Web për zbulimin e vendeve të lira, orientimin e shoferëve dhe gjetjen e veturës së parkuar.**

![Arduino](https://img.shields.io/badge/Arduino-Uno%20R3-00979D?logo=arduino&logoColor=white)
![C++](https://img.shields.io/badge/C%2FC%2B%2B-firmware-00599C?logo=cplusplus&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-backend-339933?logo=nodedotjs&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-database-003B57?logo=sqlite&logoColor=white)
![HTML5](https://img.shields.io/badge/Frontend-HTML%2FCSS%2FJS-E34F26?logo=html5&logoColor=white)
![Status](https://img.shields.io/badge/statusi-në%20zhvillim-yellow)
![License](https://img.shields.io/badge/licenca-MIT-blue)

*Modulet STC dhe SEW • Viti akademik 2026–2027 • Mentore: Prof. Ass. Dr. Aferdita Ibrahimi*

</div>

<!-- Shto këtu një screenshot ose GIF të dashboard-it dhe një foto të modelit fizik -->
<!-- ![Demo](docs/images/demo.gif) -->

---

## 📑 Përmbajtja

- [Përmbledhje](#-përmbledhje)
- [Funksionalitetet](#-funksionalitetet)
- [Arkitektura](#-arkitektura)
- [Pajisjet](#-pajisjet-hardware)
- [Skema e pinave](#-skema-e-pinave)
- [Logjika e zbulimit](#-logjika-e-zbulimit-të-zënies)
- [Struktura e repo-s](#-struktura-e-repo-s)
- [Instalimi dhe nisja](#-instalimi-dhe-nisja)
- [QR Code](#-qr-code--gjeje-veturën-time)
- [Testimi](#-testimi)
- [Plani i realizimit](#-plani-i-realizimit)
- [Ekipi](#-ekipi)
- [Kufizimet dhe zhvillimet e ardhshme](#-kufizimet-dhe-zhvillimet-e-ardhshme)
- [Licenca](#-licenca)

---

## 📖 Përmbledhje

**AutoParking 3D** është një sistem i plotë parkimi me **katër parkingje** në një webfaqe të vetme:

| Parkingu | Lloji | Vende | Si funksionon |
|---|---|:---:|---|
| **Parking 1** | Maketa **fizike** me Arduino | 6 | Sensorët HC-SR04 lexojnë vendet live; LCD + 2 barriera (hyrje/dalje); QR-kode të printuara; rezervimet shfaqen në LCD me «R» |
| **Parking 2** | Garazh i mbyllur (virtual) | 120 | 4 korsi × 30 vende. Rezervime dhe parkim online; QR-ja = fatura dhe pagesa e rezervimit |
| **Parking 3** | Parking i jashtëm (virtual) | 72 | 3 korsi × 24 vende. Rezervime dhe parkim online; QR-ja = fatura dhe pagesa e rezervimit |
| **Parking 4** | Ndërtesë me 4 kate (virtuale) | 192 | 48 vende për kat (2 korsi), katet lidhen me rampë. Rezervime dhe parkim online |

Gjithsej **390 vende**. Parkingjet virtuale janë të mëdha me qëllim: sistemi simulon një parking të vërtetë, ku
gjetja e një vendi të lirë nuk është e lehtë — pikërisht për këtë shërben aplikacioni. Numri i vendeve të çdo
parkingu caktohet në një skedar të vetëm, [`frontend/shared/js/lots.js`](frontend/shared/js/lots.js) (kolonat,
korsitë, katet); serveri i shton vetë vendet që mungojnë në databazë kur niset.

**Online:** <https://autoparking.onrender.com> — hapet nga telefoni dhe kompjuteri (edhe ura me Arduino-n
punon nga kjo adresë, në Chrome/Edge).

Të katër parkingjet shfaqen në **hartë 3D** (three.js) ose **hartë 2D** (planimetri SVG) me gjendje në kohë
reale, dhe për secilin vend funksionon e njëjta rrjedhë: *skano QR-kodin → ruaje vendin → «Gjej veturën» të çon
me rrugë të vizatuar deri te vetura*. **Regjistrimi nuk është i detyrueshëm** — mjafton targa e veturës.

## ✨ Funksionalitetet

**Webfaqja (dizajni ParkSmart — temë e errët neon + temë e çelët)**
- 🗺️ Harta 3D e çdo parkingu — **njësoj në të katër parkingjet**: vendet me ngjyra live, veturat, tabelat e
  korsive («KORSIA 2 · P31–P60»), barriera, LCD-ja e maketës, katet dhe rampa e Parking 4. Kamera e kornizon
  vetë parkingun në çdo ekran (kompjuter dhe telefon), dhe skena përshtat cilësinë sipas pajisjes
- 🧩 Harta 2D: çdo vend i plotë dhe i lexueshëm në çdo ekran — **e gjelbër = i lirë, e kuqe = i zënë**,
  portokalli = i rezervuar, blu = vetura ime; rrugët me shigjeta, HYRJA/DALJA me barrierat dhe LCD-ja e maketës
- 🧭 «Gjej veturën»: rruga nga hyrja deri te vendi (në 3D dhe në 2D) + udhëzime me fjalë
  («Ec drejt, kalo 2 korsi dhe te Korsia 3 kthehu djathtas · Vendi B-P70 është i 10-ti në anën e majtë»)
- 🚗 Modaliteti «Vozit» në të 4 parkingjet: vozit me W A S D (në telefon me butonat në ekran) nga hyrja,
  zgjidh vendin në «telefon» dhe ndiq shigjetat deri aty — në Parking 4 edhe nëpër rampë deri te kati i vendit.
  Në fund «Parko këtu» (te maketa: «Skano QR-në e vendit»)
- 👤 **Pa regjistrim të detyrueshëm**: mjafton targa — pajisja e mban mend dhe herën tjetër pyet vetëm
  «A je me të njëjtën veturë?». Telefoni dhe emri janë opsionalë (me telefon njihesh edhe në pajisje të tjera);
  targa ndryshohet me «Veturë tjetër»
- 🕒 Rezervim **me një prekje** në të 4 parkingjet (edhe te maketa fizike): kliko vendin → «Po, rezervo».
  Orari është opsional (parazgjedhja: tani, pa orar daljeje); QR-kod i rezervimit; anulim me një prekje
- 📱 QR-kode për çdo vend: fleta **«6 QR për printim»** për Parking 1 (një faqe A4)
- 🛠️ Paneli i adminit: vendet, llogaritë, rezervimet, sensorët, ura e Arduino-s, barrierat, audit log.
  **«Vendet e Parkimit»** është bërë për 390 vende: kërkim sipas vendit, targës ose emrit, filtra sipas
  parkingut / katit / korsisë / gjendjes, tabelë me faqe ose **hartë live** e të gjitha vendeve, dhe detajet e
  çdo vendi me një klik. Përmbledhja tregon zënien edhe për çdo kat të Parking 4
- 🚦 **Simulimi i trafikut** (Parking 2–4): admini e ndez me një buton dhe zgjedh sa të mbushet parkingu
  (10–95 %); veturat e simuluara vijnë e ikin vetë, më dendur pranë hyrjes — si në një parking të vërtetë.
  Nuk prek kurrë maketën (Parking 1), rezervimet dhe veturat e vërteta. I ndalur si parazgjedhje
- 🤖 Asistent i thjeshtë (vendet e lira, vendi më i afërt, ku është vetura)

**Maketa fizike (Arduino Uno)**
- 6 vende me sensorë + sensor hyrjeje + sensor daljeje (8 × HC-SR04), 2 servo, LCD 16×2 I2C
- **LCD-ja i njofton klientët**: `Vende:6  Lira:2 / Zëna:3  Rezerv:1`, harta e 6 vendeve dhe njoftimet
  (`Mirë se vini! / Parko te: P2`, `QR OK: vendi P3`, `NDAL! PA QR-KOD`, `P3 I REZERVUAR / Ndërro vendin!` …)
- Barriera e hyrjes hapet vetëm kur ka vend të lirë
- **Barriera e daljes NUK hapet për veturën që s'e ka skanuar QR-kodin e vendit ku ishte parkuar**
- **Vendi i rezervuar verifikohet vetëm nga rezervuesi**: kushdo tjetër që parkon aty dhe e skanon QR-në
  merr njoftimin «Vendi është i rezervuar — ndërro vendin e parkimit»
- Firmware-i e njeh vetë lidhjen e pineve në ndezje dhe s'kërkon asnjë librari shtesë për LCD-në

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

| Shtresa | Përgjegjësia | Teknologjia |
|---|---|---|
| Sensorët | Distanca për çdo vend + prania te barrierat | 8 × HC-SR04 |
| Mikrokontrolleri | Filtrimi, LCD, barrierat, rregulli i QR-së | Arduino Uno, C/C++ |
| Ura | Sensorët → server; skanimet e QR-së → Arduino | Web Serial API (Chrome/Edge) |
| Backend/API | Gjendjet, llogaritë, rezervimet, skanimet, SSE | Node.js, Express |
| Databaza | Vendet, matjet, qëndrimet, rezervimet, vizitorët | SQLite (better-sqlite3) |
| Faqja publike | Harta 3D/2D, QR, rezervimet, faturat (shoferët) | HTML / CSS / JavaScript, three.js (lokalisht) |
| Paneli i adminit | Vendet, faturat, sensorët, ura e Arduino-s, barrierat — **server më vete** | HTML / CSS / JavaScript |

> ℹ️ Arduino Uno **nuk ka Wi-Fi**, prandaj flet me webfaqen përmes USB-së: faqja *Lidhja Arduino*
> e panelit të adminit duhet të jetë e hapur në kompjuterin ku është lidhur maketa.

### Dy serverë: faqja publike dhe paneli i adminit

Paneli i adminit **nuk është pjesë e faqes publike** — nuk ka buton, lidhje apo skedar të tij atje.
Ai shërbehet nga një server më vete:

| | Adresa lokale | Kush e hap | Çfarë shërben |
|---|---|---|---|
| **Faqja publike** | `http://localhost:3000` (`PORT`) | shoferët, telefonat | `frontend/public` + API-ja publike |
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

| Matja | Gjendja |
|---|---|
| ≤ 3 cm | 🔴 **E zënë** |
| ≥ 4 cm (ose asgjë brenda rrezes) | 🟢 **E lirë** |
| Sensori s'përgjigjet | ⚪ **Pa sinjal** (nuk interpretohet si "e lirë") |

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
│   │   ├── js/map2d.js      # Harta 2D
│   │   ├── js/scene3d.js    # Skena 3D (three.js) — e njëjta për të 4 parkingjet
│   │   ├── js/demo.js       # Demonstrimi kinematografik + sensorët realë (#/demo)
│   │   ├── js/advisor.js    # «Ku të parkoj?»: rekomandimi, parashikimi, kujtesat
│   │   ├── js/traffic3d.js  # Veturat që hyjnë e dalin live në 3D
│   │   ├── js/site3d.js     # Mjedisi 3D i ParkSmart3D: garazhi, parkingu i jashtëm, ndërtesa
│   │   ├── js/vegetation3d.js # Pemët dhe shkurret
│   │   ├── js/listview.js   # Lista e vendeve (pamja e tretë)
│   │   ├── js/assistant.js  # Asistenti shqip/anglisht
│   │   ├── sw.js, offline.html, manifest.webmanifest   # Aplikacion i instalueshëm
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
├── plani-3d/                # Plani 3D i hershëm (PHP/XAMPP, ish-dosja «finalparking») — ruhet si
│                            # referencë; NUK nevojitet për nisjen e aplikacionit
├── devops/                  # Monitorimi lokal (Prometheus + Grafana)
├── docs/HARDWARE.md         # Pinet, ushqimi, protokolli, lista e provës së maketës
├── docs/raporti/            # Raporti i projektit v4 (ndarja e detyrave, Word), raporti i pajisjeve, diagramet
├── CONTRIBUTING.md          # Rregullat e punës me Git (degët, commit-et, PR-të)
├── Tedhenatperkodarduino.PNG  # Tabela e pineve e projektit (fotoja)
├── start_app.bat            # Nisja me një klik (Windows) — hap faqen kryesore
├── start_admin_online.bat   # Paneli i adminit i lidhur me serverin online (cloud)
└── README.md
```

## 🚀 Instalimi dhe nisja

### Kërkesat
- [Arduino IDE](https://www.arduino.cc/en/software) (ose PlatformIO)
- [Docker](https://www.docker.com/) + Docker Compose **ose** [Node.js](https://nodejs.org/) 20+
- Shfletues i bazuar në Chromium (Chrome / Edge) për **Web Serial API**

### 0. Çfarë duhet në kompjuter
| Mjeti | Për çfarë | Lidhja |
|---|---|---|
| **Git** | Marrja dhe ruajtja e kodit | <https://git-scm.com> |
| **Node.js 20+** | Nisja e serverit (pa Docker) | <https://nodejs.org> |
| **Chrome ose Edge** | Lidhja me Arduino (Web Serial API) | — |
| **Arduino IDE** *(vetëm për maketën fizike)* | Ngarkimi i firmware-it | <https://www.arduino.cc/en/software> |
| **Docker** *(opsionale)* | Nisja me një komandë (shih 3a) | <https://www.docker.com> |

### 1. Merr kodin
```bash
git clone https://github.com/Projekti-Sistemi-i-parkimit/AUTOPARKING.git
cd AUTOPARKING
git checkout erblin/snapshot-projekti-lokal
```
Dega `erblin/snapshot-projekti-lokal` është versioni aktual i projektit (kopja e gjendjes së tanishme).
Derisa të bashkohet në `main`, puna vazhdon nga kjo degë. Pas klonimit, ti ke të njëjtin kod si çdo anëtar tjetër.

**Çfarë NUK vjen me Git (e krijon ose e merr ti):**

| Skedar / dosje | Pse nuk është në Git | Si e merr |
|---|---|---|
| `.env` | përmban fjalëkalime dhe sekrete | `cp .env.example .env` (ose `start_app.bat` e krijon vetë). Vendos `ADMIN_PASSWORD` (min. 8 karaktere). Vlerat e tjera sekrete i jep koordinatori Erblin privatisht |
| `backend/node_modules/` | varësitë e Node.js | `npm install` nga `backend/` (`start_app.bat` e bën vetë) |
| `backend/data/` | databaza lokale SQLite | krijohet vetë me `npm run seed` |

> Repo-ja është publike: **mos vendos kurrë** fjalëkalime, çelësa API ose `.env` te kodi dhe te commit-et.

### 2. Ngarko kodin në Arduino
1. Hap `arduino/parkimi-8-sensore/parkimi-8-sensore.ino` në Arduino IDE, zgjidh **Board: Arduino Uno** dhe portën.
   Nuk duhet instaluar asnjë librari: drejtuesi i LCD-së (`LcdI2C.h`) është në të njëjtën dosje, kurse `Servo`
   vjen me Arduino IDE.
2. Ngarko (Upload). LCD-ja tregon në nisje cilën lidhje pinesh gjeti dhe sa sensorë përgjigjen
   (`Pinet: USB + QR / Sensorët: 8/8 OK`).
3. Për kontroll: *Paneli i adminit → Lidhja Arduino* tregon live distancën e çdo sensori (ose Serial Monitor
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

| Variabla (.env) | Default | Përshkrimi |
|---|---|---|
| `PORT` | `3000` | Porta e faqes publike |
| `ADMIN_PORT` | `3100` | Porta e panelit të adminit (server më vete); `off` = nuk niset (në Render vetvetiu) |
| `ADMIN_BIND` | `127.0.0.1` | Nga ku pranon lidhje paneli — default vetëm nga ky kompjuter |
| `API_URL` | (bosh) | Vetëm për `npm run admin`: serveri kryesor me të cilin lidhet paneli |
| `ADMIN_USERNAME` | `admin` | Admini fillestar |
| `ADMIN_PASSWORD` | — (e detyrueshme) | Fjalëkalimi i adminit fillestar |
| `BRIDGE_API_KEY` | (gjenerohet) | Çelësi API i urës; bosh = gjenerohet në nisjen e parë |
| `SESSION_TTL_HOURS` | `12` | Kohëzgjatja e sesionit të adminit |
| `PUBLIC_BASE_URL` | (bosh) | URL-ja publike në prodhim (`https://autoparking.onrender.com`) — përdoret në kodet QR; bosh = `RENDER_EXTERNAL_URL` (në Render) ose adresa e shfletuesit |
| `RESERVATION_RATE_CENTS` | `100` | Tarifa e rezervimit për orë, në cent (rezervim me orar daljeje) |
| `RESERVATION_OPEN_CENTS` | `300` | Tarifa fikse në cent për rezervimin «pa orar daljeje»; të dyja `0` = rezervime falas |
| `OCC_THRESHOLD_CM` / `MAX_RANGE_CM` | `3` / `10` | Pragjet e klasifikimit (cm) |
| `SENSOR_OFFLINE_S` | `45` | Sekondat e heshtjes së Arduino-s para se vendet me sensor të shënohen OFFLINE |
| `SIMULATE_TRAFFIC` | (bosh) | Trafiku i simuluar në Parking 2–4: bosh/`0`/`off` = i ndalur; numër `10`–`95` = niset vetë me kaq % zënie. Zgjedhja e adminit në panel ruhet në databazë dhe ka përparësi |
| `GRAFANA_ADMIN_USER` / `GRAFANA_ADMIN_PASSWORD` | `admin` / `admin` | Vetëm për profilin lokal `monitoring` |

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

| Variabla në Render | Vlera |
|---|---|
| `ADMIN_USERNAME` | emri i adminit (p.sh. `admin`) |
| `ADMIN_PASSWORD` | **e detyrueshme** — fjalëkalim real, min. 8 karaktere (placeholder-ët refuzohen) |
| `PUBLIC_BASE_URL` | `https://autoparking.onrender.com` — që kodet QR (vendet e Parking 1 dhe faturat) të hapen nga telefonat. Nëse mungon, përdoret vetë `RENDER_EXTERNAL_URL` e Render-it |
| `RESERVATION_RATE_CENTS`, `RESERVATION_OPEN_CENTS` | opsionale — tarifa e rezervimit (default 100 cent/orë dhe 300 cent pa orar) |
| `BRIDGE_API_KEY` | opsionale — vendose vetëm nëse do çelës të caktuar; bosh = gjenerohet në nisjen e parë (shfaqet një herë në logje) |
| `SESSION_TTL_HOURS`, `OCC_THRESHOLD_CM`, `MAX_RANGE_CM`, `SENSOR_OFFLINE_S` | opsionale — vetëm nëse do të ndryshosh default-et |
| `SIMULATE_TRAFFIC` | opsionale — p.sh. `70`: parkingjet virtuale mbushen vetë deri në 70 % me vetura të simuluara sa herë niset serveri (e dobishme kur databaza rikrijohet në çdo rideploy). Pa të, simulimi ndizet nga paneli i adminit |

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
  `start_admin_online.bat` → *Lidhja Arduino → Lidh USB* (Chrome/Edge).
- Pas çdo ndryshimi të kodit duhet **rideploy** (push në degën që ndjek Render-i
  ose *Manual Deploy*), përndryshe adresa publike vazhdon të shërbejë versionin e vjetër.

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
- Lidhja me Arduino: *Paneli i adminit → Lidhja Arduino → Lidh USB* (Chrome/Edge) dhe vendos çelësin API të urës.
- Pa maketë? *Lidhja Arduino → Fillo demon* simulon sensorët e Parking 1 (shënohet qartë si DEMO).
- Parkingjet virtuale bosh? *Paneli i adminit → Vendet e Parkimit → Simulimi i trafikut*: zgjidh zënien
  (p.sh. 75 %) dhe shtyp **«Nis simulimin»** — Parking 2–4 mbushen dhe veturat vijnë e ikin vetë, kështu që
  gjetja e vendit bëhet si në një parking të vërtetë. **«Ndalo»** i lë veturat ku janë; **«Largo veturat e
  simuluara»** i heq të gjitha. Veturat e vërteta, rezervimet dhe maketa nuk preken.

### Puna me Git (ekipi)

Rregullat e plota: [`CONTRIBUTING.md`](CONTRIBUTING.md). Përmbledhja:

```bash
git pull                                  # para çdo pune: merr versionin më të fundit
git checkout -b emri/veçoria              # p.sh. isra/qr-faqja — puna bëhet në degën tënde
# ... ndrysho, provo ...
cd backend && npm test                    # të 127 testet duhet të kalojnë
cd ..
git add <skedarët e tu>                   # mos shto .env, backend/data/ ose node_modules/
git commit -m "Çfarë u bë dhe pse"        # commit-e të vogla, mesazh i qartë
git push -u origin emri/veçoria
```
Pastaj hap **Pull Request** drejt `main` dhe të paktën një anëtar tjetër e rishikon para se të bashkohet.
Mos bëj kurrë `push --force` në `main` ose në degën e dikujt tjetër.

## 📱 QR-kodet dhe «Gjej veturën»

Sistemi ka **dy lloje QR-kodesh**:

| Ku | Çfarë është QR-ja | Rregulli i rampës |
|---|---|---|
| **Parking 1** (maketa fizike) | QR-ja e **vendit** (A-P1 … A-P6), e printuar dhe e ngjitur te vendi | pa skanim dhe verifikim barriera e daljes **nuk hapet** |
| **Parking 2–4** (online) | QR-ja e **faturës** së rezervimit — hap faturën dhe pagesën online | pa pagesë rampa **nuk hapet** («Parko këtu» / check-in refuzohen) |
| Rezervim te Parking 1 | QR-ja e **vendit** e skanuar nga rezervuesi + QR-ja e faturës për pagesën | vendin e rezervuar e verifikon **vetëm rezervuesi**; të tjerët refuzohen («ndërro vendin»). Pa pagesë barriera e daljes nuk hapet |

**Një herë, nga admini — printimi i 6 QR-kodeve të Parking 1**
1. *Paneli i adminit → QR-kodet (Parking 1)*. Në adresën publike (`https://autoparking.onrender.com`) kodet janë gati;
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
1. Kliko një vend të lirë → «Rezervo» (shoferi i njohur vetëm konfirmon «Po, rezervo»). Formulari tregon çmimin:
   `1.00 €` për orë kur jep orar daljeje, ose `3.00 €` fikse «pa orar daljeje» (tarifa ndryshohet me
   `RESERVATION_RATE_CENTS` / `RESERVATION_OPEN_CENTS`).
2. Del **fatura** (p.sh. `F-2026-00042`) me butonin **«Paguaj tani»** dhe me **QR-në e faturës** — e skanon me
   telefon, sheh faturën dhe e paguan online (kartelë ose e-banking). Fatura printohet / ruhet si PDF.
3. **Pa pagesë rampa nuk hapet:** te Parking 2–4 «Parko këtu» dhe «Mbërrita» refuzohen derisa të paguhet fatura.
4. Faturat e mia janë te *QR Parking → Faturat e mia*; admini i sheh te *Rezervimet · Faturat* (totalet e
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

Testet e automatizuara të backend-it (**127 teste**: hyrja e parë e adminit, ndarja faqe publike / panel admini,
faturat dhe pagesat e rezervimeve, përdorimi pa regjistrim, rezervimet te maketa, dy barrierat, autentikimi,
sensorët, llogaritë e vizitorëve, skanimi i QR-së dhe verifikimi për barrierën, rezervimet, SSE, databaza,
kufizimi i login-it; rregullat e maketës — vendi i rezervuar e refuzon skanimin e të tjerëve
(`physical-rules.test.js`); planimetria e 390 vendeve dhe rrugët deri te çdo vend, edhe nëpër rampë
(`layout.test.js`); trafiku i simuluar (`simulator.test.js`)):

```bash
cd backend && npm test
```

Testet manuale të sistemit të plotë:

| Testi | Rezultati i pritshëm |
|---|---|
| Vendi i lirë | Paraqitet i lirë në hartë; LCD: `Lira` rritet |
| Vendi i zënë | Paraqitet i zënë; LCD: `Zëna` rritet, në hartën e LCD-së `!` derisa të skanohet QR-ja |
| Skanimi i QR-së | LCD: `QR OK: vendi P3`; harta e LCD-së kalon nga `!` në `■`; në webfaqe «QR ✓» |
| Dalje pa skanim | Barriera e daljes mbetet e mbyllur; LCD: `NDAL! PA QR-KOD / Skano vendin P3` |
| Dalje pas skanimit | Barriera e daljes hapet; LCD: `Rrugë të mbarë!` |
| Skanim në vend të rezervuar nga dikush tjetër | Telefoni: «Vendi është i rezervuar — ndërro vendin e parkimit»; LCD: `P3 I REZERVUAR / Ndërro vendin!`; vetura mbetet e paverifikuar |
| Rezervim i ri te maketa | LCD: `Rezervim i ri / Vendi P3`; `Rezerv` rritet dhe `Lira` zbret |
| Parkingu plot | Barriera e hyrjes mbetet e mbyllur; LCD: `PLOT! S'ka vend` |
| Pragu i distancës (rreth 3 cm) | Klasifikimi përputhet me konfigurimin |
| Pa echo | Shfaqet paralajmërim teknik |
| USB i shkëputur | Aplikacioni njofton humbjen e lidhjes |
| QR Code | Vendi identifikohet dhe ruhet |
| Ndërrimi i sektorit | Harta filtrohet sipas sektorit |
| Statistikat | Numrat përditësohen saktë |
| Databaza | Ndryshimi ruhet dhe lexohet saktë |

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

| Anëtari | Roli | Përgjegjësitë kryesore |
|---|---|---|
| **Erblin Baliqi** (koordinator) | Koordinimi, gjithë pjesa fizike, chatbot-i i faqes kryesore | Afatet, bordi i projektit, Arduino C/C++, skema e lidhjeve, modeli fizik, tabela LED, chatbot-i (E1–E12) |
| **Blend Arifi** | Simulatori, diagramet, research, analiza dhe modeli i biznesit, analiza e rreziqeve | Simulatori i Arduinos, diagramet e projektit, analizat (B1–B6) |
| **Emir Daku** | API, kohë reale, auth, Git | Backend/API, SSE, autentikimi, endpoint-et për chatbot-in, Git dhe deploy (M1–M7) |
| **Erdi Latifi** | Databaza e parkimit, statistikat, admin i të dhënave | Skema `parking`, statistikat, të dhënat DEMO, admin CRUD, backup (D1–D6) |
| **Isra Miftari** | Webfaqja, QR dhe databaza e QR, komponentët UI | Harta, filtrimi dhe statistikat, QR për çdo vend, skema `qr`, menaxheri i QR (I1–I7) |
| **Loresa Demiri** | Testimi, dokumentimi, prezantimi | Plani i testimit, QA, dokumentimi, prezantimi, kontrolli i gjuhës (L1–L6) |

**Mentore:** Prof. Ass. Dr. Aferdita Ibrahimi

Ndarja e plotë e detyrave (numrat E/B/M/D/I/L, dorëzimet dhe degët e GitHub) është në
[`docs/raporti/Raporti_i_projektit_v4_ndarja_e_detyrave.docx`](docs/raporti/Raporti_i_projektit_v4_ndarja_e_detyrave.docx).

## ⚠️ Kufizimet dhe zhvillimet e ardhshme

- Maketa ka 6 vende; sensorët ultrasonikë janë të ndjeshëm ndaj këndit dhe sipërfaqes së objektit.
- Arduino Uno s'ka Wi-Fi: rregulli i QR-së kërkon që ura USB (*Lidhja Arduino*) të jetë e hapur në kompjuter.
  Një version me ESP32 do ta bënte maketën të pavarur.
- Te dalja ka një sensor të vetëm, ndaj veturat njihen sipas radhës së largimit nga vendet (jo me kamerë/targë).
- Maketa s'ka drita te çdo vend për të treguar rezervimin: rregulli zbatohet me QR-kodin (rezervuesi verifikohet,
  të tjerët marrin njoftimin «ndërro vendin») dhe me `R` në LCD.
- Firmware-i v3 kompilohet për Arduino Uno dhe është provuar me simulues, por **jo ende në maketën e vërtetë** —
  lista e provës hap pas hapi është te [`docs/HARDWARE.md`](docs/HARDWARE.md#9-lista-e-provës-në-maketën-e-vërtetë).
- Veturat e simulimit të trafikut (Parking 2–4) janë vetëm për demonstrim: quhen «Simulim» dhe kanë targa me
  kode rajoni që s'ekzistojnë (`08-…`, `09-…`), që të mos ngatërrohen me vetura të vërteta.
- Zgjerim i mundshëm: historik dhe grafikë analitikë, njoftime për skadimin e rezervimit.

## 📄 Licenca

Projekti shpërndahet nën licencën **MIT**. Shiko skedarin [`LICENSE`](LICENSE) për detaje.

---

<div align="center">

Realizuar me  nga ekipi i moduleve STC dhe SEW • 2026–2027

</div>

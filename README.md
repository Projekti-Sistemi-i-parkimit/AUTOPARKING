<div align="center">

# AutoParking · ParkSmart 3D

**Sistem inteligjent parkimi: sensorë realë, hartë 3D live, rezervime, fatura dhe monitorim.**

[![CI](https://github.com/Projekti-Sistemi-i-parkimit/AUTOPARKING/actions/workflows/ci.yml/badge.svg)](https://github.com/Projekti-Sistemi-i-parkimit/AUTOPARKING/actions/workflows/ci.yml)
![Node.js](https://img.shields.io/badge/Node.js-22+-339933?logo=nodedotjs&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-003B57?logo=sqlite&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)
![Arduino](https://img.shields.io/badge/Arduino-Uno-00979D?logo=arduino&logoColor=white)

**[Faqja online](https://autoparking.onrender.com)** · **[Ekrani për TV](https://autoparking.onrender.com/#/display)** · [English](#english)

_Modulet STC dhe SEW · 2026–2027 · Mentore: Prof. Ass. Dr. Aferdita Ibrahimi_

</div>

![Ballina](docs/images/ballina.jpg)

| Harta 3D | Paneli i adminit | Telefoni |
| --- | --- | --- |
| ![Harta 3D](docs/images/harta-3d.jpg) | ![Admini](docs/images/admin.jpg) | <img src="docs/images/telefon.jpg" alt="Telefoni" width="200"> |

## Përmbajtja

1. [Çfarë bën](#çfarë-bën)
2. [Arkitektura](#arkitektura)
3. [Çfarë duhet](#çfarë-duhet)
4. [Nisja me npm](#nisja-me-npm)
5. [Portet](#portet)
6. [Fjalëkalimet](#fjalëkalimet)
7. [Nisja me Docker](#nisja-me-docker)
8. [Monitorimi](#monitorimi)
9. [Paneli i adminit për serverin online](#paneli-i-adminit-për-serverin-online)
10. [Render](#render)
11. [Testet](#testet)
12. [Zgjidhja e problemeve](#zgjidhja-e-problemeve)
13. [Ekipi](#ekipi)

## Çfarë bën

| Parkingu | Lloji | Vende |
| --- | --- | :---: |
| **Parking 1** | Maketa fizike me Arduino, 8 sensorë, LCD dhe 2 barriera | 6 |
| **Parking 2** | Garazh i mbyllur (virtual) | 120 |
| **Parking 3** | Parking i jashtëm (virtual) | 72 |
| **Parking 4** | Ndërtesë me 4 kate (virtuale) | 192 |

**Shoferi:** hartë live 3D/2D, vendi më i afërt, rezervim me targë, «Gjej veturën», historiku dhe fatura PDF, njoftim para mbarimit, «+1 orë», lista e pritjes, parashikimi i zënies. Shqip dhe anglisht.

**Admini:** gjendja e parkingjeve, rezervimet dhe faturat, sensorët, barrierat, QR-kodet, simulimi i trafikut, audit log.

**Ekrani i hyrjes** (`#/display`): vendet e lira live për TV ose projektor, pa kyçje dhe pa të dhëna personale.

> Pagesat dhe trafiku te Parking 2–4 janë **simulim**. Asnjë kartelë nuk preket.

## Arkitektura

```mermaid
flowchart LR
    S[8 sensorë HC-SR04] --> A[Arduino Uno]
    A <-- USB --> P[Paneli i adminit<br/>Web Serial]
    P <--> API[Backend<br/>Node.js + Express]
    API --> DB[(SQLite)]
    API -- SSE live --> W[Faqja dhe ekrani për TV]
    API -- /metrics --> PR[Prometheus]
    PR --> G[Grafana]
```

| Dosja | Përmbajtja |
| --- | --- |
| `backend/` | API-ja, databaza dhe testet |
| `frontend/public/` | Faqja e shoferëve dhe ekrani për TV |
| `frontend/admin/` | Paneli i adminit |
| `frontend/shared/` | Kodi i përbashkët, gjuhët dhe `lots.js` (numri i vendeve) |
| `arduino/` | Firmware-i i maketës |
| `devops/` | Prometheus dhe Grafana |
| `docs/` | Dokumentet dhe raporti |

## Çfarë duhet

| Mjeti | Kur duhet |
| --- | --- |
| [Git](https://git-scm.com) | Gjithmonë |
| [Node.js 22+](https://nodejs.org) | Për nisjen me npm |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | Për Docker dhe monitorimin |
| Chrome ose Edge | Për lidhjen me Arduino |
| [Arduino IDE](https://www.arduino.cc/en/software) | Vetëm për ngarkimin e firmware-it |

```bash
git clone https://github.com/Projekti-Sistemi-i-parkimit/AUTOPARKING.git
cd AUTOPARKING
```

## Nisja me npm

**macOS / Linux**

```bash
cp .env.example .env
cd backend
npm install
npm start
```

**Windows:** dopio-klik mbi `start_app.bat`. Ose në PowerShell:

```powershell
Copy-Item .env.example .env
cd backend
npm install
npm start
```

Hap <http://localhost:3000\>. Databaza krijohet vetë te `backend/data/parking.db`. Ndalja: `Ctrl+C`.

**Parkingjet janë bosh?** Hap panelin <http://localhost:3100\> → _Vendet e Parkimit_ → _Simulimi i trafikut_ → **Nis simulimin**.

## Portet

| Porta | Shërbimi | Adresa | Si ndizet |
| :---: | --- | --- | --- |
| **3000** | Faqja e shoferëve | <http://localhost:3000\> | npm ose Docker |
| **3000** | Ekrani për TV | <http://localhost:3000/\#/display\> | npm ose Docker |
| **3100** | Paneli i adminit | <http://localhost:3100\> | npm ose Docker |
| **3100** | Dokumentimi i API-së | <http://localhost:3100/api/docs\> | npm ose Docker |
| **3001** | Grafana | <http://localhost:3001\> | Docker, `monitoring` |
| **9090** | Prometheus | <http://localhost:9090\> | Docker, `monitoring` |
| **3200** | Paneli për serverin online | <http://localhost:3200\> | `npm run admin` |

Portat 3000 dhe 3100 ndryshohen me `PORT` dhe `ADMIN_PORT` te `.env`.

## Fjalëkalimet

Janë **katër të ndara**. Mos i ngatërro:

| Ku | Përdoruesi | Fjalëkalimi |
| --- | --- | --- |
| Paneli lokal me npm (3100) | e zgjedh vetë | E krijon në hapjen e parë të panelit |
| Paneli lokal me Docker (3100) | `ADMIN_USERNAME` | `ADMIN_PASSWORD` te `.env` (i detyrueshëm) |
| Paneli online (3200) | `ADMIN_USERNAME` | `ADMIN_PASSWORD` te Render → Environment |
| Grafana (3001) | `GRAFANA_ADMIN_USER` | `GRAFANA_ADMIN_PASSWORD` te `.env` |

Fjalëkalimi i adminit duhet të ketë të paktën 8 karaktere. Vlerat si `admin` ose `changeme` refuzohen.

### Gjenero dhe ruaj ADMIN_PASSWORD

Ekzekutoji nga rrënja e projektit. Vlera e vjetër te `.env` zëvendësohet.

**macOS / Linux**

```bash
[ -f .env ] || cp .env.example .env
PASS=$(openssl rand -hex 16)
perl -pi -e "s/^ADMIN_PASSWORD=.*/ADMIN_PASSWORD=$PASS/" .env
grep '^ADMIN_PASSWORD=' .env
```

**Windows (PowerShell)**

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
$b = New-Object byte[] 16
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
$pass = -join ($b | ForEach-Object { $_.ToString('x2') })
$f = Join-Path (Get-Location).Path '.env'
$t = [IO.File]::ReadAllText($f) -replace '(?m)^ADMIN_PASSWORD=[^\r\n]*', "ADMIN_PASSWORD=$pass"
[IO.File]::WriteAllText($f, $t)
"ADMIN_PASSWORD=$pass"
```

**Vetëm gjenero, pa e ruajtur** (njësoj në çdo sistem):

```bash
node -e "console.log(require('crypto').randomBytes(16).toString('hex'))"
```

Për Grafana-n bëj të njëjtën gjë te rreshti `GRAFANA_ADMIN_PASSWORD`, **para** nisjes së parë.

### E harrova fjalëkalimin

| Rasti | Zgjidhja |
| --- | --- |
| Paneli me npm | Ndale serverin, `cd backend`, `npm run admin:reset`, nise përsëri |
| Paneli me Docker | Ndrysho `ADMIN_PASSWORD` te `.env`, pastaj `docker compose up -d` |
| Paneli online | Ndrysho `ADMIN_PASSWORD` te Render → Environment |
| Grafana | `docker exec -it parkimi-grafana grafana cli admin reset-admin-password FJALEKALIMI-I-RI` |

> [!WARNING]
> Repo-ja është publike. Mos bëj kurrë commit `.env`, fjalëkalime ose çelësa API.

## Nisja me Docker

Hap Docker Desktop, vendos [`ADMIN_PASSWORD`](#gjenero-dhe-ruaj-admin_password) dhe ndale `npm start`, sepse përdorin të njëjtat porta.

```bash
docker compose up -d --build
```

| Veprimi | Komanda |
| --- | --- |
| Gjendja | `docker compose ps` |
| Logjet | `docker compose logs -f backend` |
| Pas çdo `git pull` | `docker compose up -d --build` |
| Ndalja (të dhënat ruhen) | `docker compose down` |

> [!CAUTION]
> `docker compose down -v` **e fshin databazën**.

Docker dhe npm kanë databaza të ndara: llogaritë dhe historiku i njërës nuk duken te tjetra.

## Monitorimi

Prometheus lexon metrikat e **serverit online** (`autoparking.onrender.com/metrics`) çdo 15 sekonda, dhe Grafana i shfaq në 13 dashboard-e.

**Vetëm monitorimi** (punon bashkë me `npm start`):

```bash
docker compose --profile monitoring up -d --no-deps prometheus grafana
```

**Faqja dhe monitorimi bashkë:**

```bash
docker compose --profile monitoring up -d --build
```

Edhe për monitorimin duhet `ADMIN_PASSWORD` te `.env`, sepse Docker e kontrollon gjithë konfigurimin.

1. <http://localhost:9090/targets\>: `parkimi-render` duhet të jetë **UP**.
2. <http://localhost:3001\> → **Dashboards** → _Të gjitha parkingjet - Live_.

Ndalja: `docker compose --profile monitoring stop prometheus grafana`

Për të monitoruar faqen lokale në Docker, te `devops/prometheus/prometheus.yml` vendos `scheme: http` dhe `backend:3000`. Detajet: [`devops/README.md`](devops/README.md).

## Paneli i adminit për serverin online

Render ka vetëm një portë publike, prandaj paneli hapet nga kompjuteri yt dhe lidhet me serverin online.

**macOS / Linux**

```bash
cd backend
ADMIN_PORT=3200 API_URL=https://autoparking.onrender.com npm run admin
```

**Windows:** dopio-klik mbi `start_admin_online.bat`.

Hap <http://localhost:3200\>. Ndryshimet aty vlejnë **menjëherë online**. Maketa lidhet nga _Lidhja Arduino → Lidh USB_ (Chrome ose Edge).

## Render

| Variabla | Vlera |
| --- | --- |
| `ADMIN_USERNAME`, `ADMIN_PASSWORD` | Kyçja e adminit online |
| `PUBLIC_BASE_URL` | `https://autoparking.onrender.com`, për QR-kodet |
| `SIMULATE_TRAFFIC` | Opsionale, `10`–`95`: përqindja e zënies së simuluar |
| `DB_PATH` | `/data/parking.db`, kur ka Persistent Disk te `/data` |

Pa Persistent Disk, llogaritë, rezervimet dhe historiku **fshihen** në çdo deploy ose rinisje. Të gjitha variablat shpjegohen te [`.env.example`](.env.example).

## Testet

```bash
cd backend
npm test
```

**196 teste** automatike. CI-ja i ekzekuton në çdo Pull Request dhe ndërton imazhin Docker. Testet manuale: [`docs/QR-DHE-TESTIMI.md`](docs/QR-DHE-TESTIMI.md).

## Zgjidhja e problemeve

| Problemi | Zgjidhja |
| --- | --- |
| «Hyrja e adminit është e ÇAKTIVIZUAR» | Me npm s'është gabim: krijo llogarinë te <http://localhost:3100>. Me Docker vendos `ADMIN_PASSWORD` |
| Porta 3000 ose 3100 është e zënë | Ndale `npm start` ose Docker; të dyja bashkë nuk punojnë |
| `Vendos ADMIN_PASSWORD në skedarin .env` | [Gjenero fjalëkalimin](#gjenero-dhe-ruaj-admin_password) |
| Shoh versionin e vjetër | Rinise serverin dhe rifresko me `Cmd+Shift+R` / `Ctrl+Shift+R` |
| Parking 1 «Pa sinjal» | Normale pa Arduino. Provë: paneli → _Lidhja Arduino_ → **Fillo demon** |
| Parashikimi «Po mblidhen të dhëna» | Duhen të dhëna nga 3 ditë të ndryshme |
| Njoftimet nuk vijnë | Duhet HTTPS ose `localhost`; në iPhone shtoje faqen në ekranin kryesor |
| Faqja online hapet ngadalë | Plani falas fle pas 15 minutash; prit rreth 1 minutë |

## Dokumentet

| Dokumenti | Për çfarë |
| --- | --- |
| [`docs/HARDWARE.md`](docs/HARDWARE.md) | Pinet, ushqimi, firmware-i, prova e maketës |
| [`docs/DATABAZA.md`](docs/DATABAZA.md) | Tabelat |
| [`docs/QR-DHE-TESTIMI.md`](docs/QR-DHE-TESTIMI.md) | QR-kodet, rezervimet, pagesat, testet manuale |
| [`backend/README.md`](backend/README.md) | API-ja |
| [`devops/README.md`](devops/README.md) | Metrikat, dashboard-et, alarmet |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Degët, commit-et, Pull Request-et |

## Kufizimet

- Firmware-i është provuar me simulues, ende jo në maketën e vërtetë.
- Arduino Uno s'ka Wi-Fi: paneli duhet të jetë i hapur në kompjuterin ku është lidhur me USB.
- Kyçja e shoferit është telefon dhe targë, pa kod verifikimi. Kush e di targën, mund ta gjejë veturën.
- Në planin falas të Render-it, njoftimet vonohen derisa serveri të zgjohet.

## Ekipi

| Anëtari | Roli |
| --- | --- |
| **Erblin Baliqi** (koordinator) | Maketa, Arduino, chatbot-i |
| **Blend Arifi** | Simulatori, diagramet, analizat |
| **Emir Daku** | Backend, API, autentikimi, Git dhe deploy |
| **Erdi Latifi** | Databaza dhe statistikat |
| **Isra Miftari** | Faqja, QR-kodet, komponentët UI |
| **Loresa Demiri** | Testimi, dokumentimi, prezantimi |

## English

AutoParking is a smart parking system: an Arduino model with ultrasonic sensors plus three virtual car parks (390 spots), with a live 3D map, reservations, PDF invoices, a TV display and an admin panel.

```bash
git clone https://github.com/Projekti-Sistemi-i-parkimit/AUTOPARKING.git
cd AUTOPARKING && cp .env.example .env
cd backend && npm install && npm start
```

Site: <http://localhost:3000/\?lang\=en\> · Admin: <http://localhost:3100\> (create the account on first use). Payments and traffic in Parking 2–4 are simulated.

## Licenca

**MIT.** Modelet 3D dhe bibliotekat kanë licencat e veta, disa vetëm për përdorim jokomercial: [`docs/LICENCAT.md`](docs/LICENCAT.md).

# QR-kodet, rezervimet dhe testet manuale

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

Testet e automatizuara të backend-it (**196 teste**: hyrja e parë e adminit, ndarja faqe publike / panel admini,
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

Rezultatet dhe fotografitë e testeve ruhen në [`docs/`](.).


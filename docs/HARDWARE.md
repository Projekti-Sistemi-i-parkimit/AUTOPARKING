# Hardueri — Arduino Uno, 8 × HC-SR04, 2 × Servo, LCD 16×2 (I2C)

Firmware (versioni 3): [`arduino/parkimi-8-sensore/parkimi-8-sensore.ino`](../arduino/parkimi-8-sensore/parkimi-8-sensore.ino)
· drejtuesi i LCD-së: [`LcdI2C.h`](../arduino/parkimi-8-sensore/LcdI2C.h) (në të njëjtën dosje)

| Komponenti | Sasia | Roli |
|---|---|---|
| Arduino Uno | 1 | mikrokontrolleri |
| HC-SR04 | 8 | 6 vende (P1–P6) + sensori i hyrjes + sensori i daljes |
| Servo SG90 | 2 | barriera e hyrjes + barriera e daljes |
| LCD 16×2 me modul I2C | 1 | sa vende ka, sa janë të lira / të zëna / të rezervuara + njoftimet |
| Breadboard, kabllo, burim 5 V ≥ 2 A | – | ushqimi dhe lidhjet |

## 1. Çfarë bën maketa

1. **LCD-ja i njofton klientët** gjatë gjithë kohës. Dy ekrane ndërrohen vetë:

   ```text
   Vende:6  Lira:2          Vend 1 2 3 4 5 6
   Zëna:3  Rezerv:1         Tani ■ □ ! R □ ■
   ```

   `□` vend i lirë · `■` i zënë, QR-ja e skanuar · `!` i zënë **pa** QR · `R` i rezervuar në webfaqe ·
   `x` sensori i vendit s'përgjigjet. Vendet e rezervuara nuk numërohen si të lira:
   **Vende = Lira + Zëna + Rezerv**.
2. **Hyrja:** vetura para sensorit të hyrjes → barriera hapet kur ka vend dhe LCD-ja e drejton shoferin:
   `Mirë se vini! / Parko te: P2`. Kur kanë mbetur vetëm vende të rezervuara: `Mirë se vini! / Vetëm rezervime`.
   Kur parkingu është plot barriera mbetet e mbyllur: `PLOT! S'ka vend / Ju lutem prisni`.
3. **Parkimi:** sapo sensori i vendit e sheh veturën, LCD-ja kujton: `Vendi P3 / Skano QR-kodin!`.
4. **QR-kodet:** te çdo vend është ngjitur QR-kodi i tij (printohen te *Admin → QR-kodet (Parking 1)*).
   Shoferi e skanon me telefon dhe shtyp «Ruaje — parkova këtu». Webfaqja e verifikon dhe ura USB ia dërgon
   Arduino-s komandën `S<n>` → `QR OK: vendi P3 / Dalja e lejuar`.
5. **Dalja:** vetura e lë vendin dhe afrohet te sensori i daljes.
   - vendi i saj ishte **i verifikuar me QR** → barriera hapet: `Rrugë të mbarë! / Mirupafshim!`;
   - vendi u la **pa e skanuar QR-kodin** → barriera **nuk hapet**: `NDAL! PA QR-KOD / Skano vendin P3`.
     Hapet sapo shoferi e skanon kodin (edhe duke qëndruar te barriera, ose duke e shkruar kodin e vendit te
     *QR Parking* në webfaqe), ose kur admini shtyp *Hap barrierën*.
6. **Rezervimet:** maketa s'ka LED te çdo vend, prandaj rregulli zbatohet me QR-kodin.
   - rezervimi i ri njoftohet: `Rezervim i ri / Vendi P3`; vendi del me `R` në LCD dhe s'numërohet i lirë;
   - **rezervuesi** parkon dhe e skanon QR-në e vendit → verifikohet si zakonisht;
   - **kushdo tjetër** që parkon aty dhe e skanon QR-në **refuzohet**: në telefon i del
     «Vendi A-P3 është i rezervuar — ndërro vendin e parkimit» (me listën e vendeve të lira), LCD-ja shkruan
     `P3 I REZERVUAR / Ndërro vendin!` dhe vetura mbetet e paverifikuar. Shoferi kalon te një vend i lirë dhe
     skanon QR-kodin e atij vendi;
   - rezervim me **faturë të papaguar**: rezervuesi që skanon merr `P3: pa pagesë / Paguaj faturën`; në dalje
     `NDAL! PA PAGESË / Paguaj: vendi P3` derisa të paguhet fatura (`Pagesa OK: P3 / Dalja e lejuar`).
7. **Admini** i hap barrierat me dorë nga paneli: `Dalja u hap / nga admini`, `Hyrja u hap / nga admini`.
8. **Webfaqja e pasqyron maketën:** në hartën 3D dhe 2D të Parking 1 lëvizin të dy barrierat veç e veç dhe
   shfaqet i njëjti tekst që ka LCD-ja e vërtetë.

**Si e njeh Arduino veturën te dalja?** Sensorët s'i dallojnë veturat, prandaj mbahet një listë e vendeve që
sapo u liruan («vetura në rrugë për te dalja»). Vetura që mbërrin te sensori i daljes merret si ajo e vendit që
u lirua i fundit. Një veturë që vetëm ndërron vend (lë një vend dhe zë një tjetër) hiqet nga lista, dhe një
vend që «lirohet» e zihet prapë brenda 8 sekondash llogaritet e njëjta veturë (dridhje e sensorit) — kështu
sistemi s'ngec edhe kur veturat e maketës lëvizen me dorë.

## 2. Pinet

Tabela e projektit (fotoja [`Tedhenatperkodarduino.PNG`](../Tedhenatperkodarduino.PNG)):

| Komponenti | Trig | Echo |
|---|:---:|:---:|
| HC-SR04 Hyrje | D0 | D1 |
| HC-SR04 P1 | D2 | D3 |
| HC-SR04 P2 | D4 | D5 |
| HC-SR04 P3 | D6 | D7 |
| HC-SR04 P4 | D8 | D9 |
| HC-SR04 P5 | D10 | D11 |
| HC-SR04 P6 | D12 | D13 |
| HC-SR04 Dalje | A0 | A1 |
| Servo Hyrje (sinjali) | A2 | |
| Servo Dalje (sinjali) | A3 | |
| LCD I2C | SDA = A4 | SCL = A5 |

Kjo tabelë i zë të 20 pinet e Uno-s — edhe **D0 (RX) dhe D1 (TX)**, që janë pikërisht linja e USB-së me
kompjuterin. Me një sensor në D0/D1 Arduino **nuk mund të flasë me webfaqen** (dhe as nuk programohet pa i
hequr ata dy tela), pra s'ka si ta dijë kush e ka skanuar QR-kodin.

Prandaj firmware-i njeh **dy lidhje** dhe e zgjedh vetë në ndezje:

### Lidhja «USB + QR» — e rekomanduar, gjithçka funksionon

Si tabela më lart, me **vetëm 3 tela të zhvendosur** që D0/D1 të lirohen:

| Teli | Në foto | Bëhet |
|---|:---:|:---:|
| Hyrje — Trig | D0 | **A0** (bashkë me Trig-un e Daljes) |
| Hyrje — Echo | D1 | **D12** |
| P6 — Trig | D12 | **D2** (bashkë me Trig-un e P1) |

Të gjithë telat e tjerë mbeten saktësisht si në foto. Dy palë sensorësh ndajnë një pin Trig (Echo mbetet veç
për secilin): lëshojnë impulsin njëkohësisht dhe firmware-i i mat të dy echo-t bashkë. P1 dhe P6 janë në skaje
të kundërta të maketës, ndaj nuk e pengojnë njëri-tjetrin.

### Lidhja «si në foto» — pa kompjuter

Hyrja në D0/D1, P6 në D12/D13, Dalja në A0/A1. Punon e pavarur: LCD-ja, numërimi i vendeve dhe të dy
barrierat. **Kontrolli i QR-kodit dhe rezervimet nuk janë të mundura** (s'ka lidhje me webfaqen), prandaj
barriera e daljes hapet për çdo veturë. Për ta ngarkuar kodin duhen hequr përkohësisht telat nga D0 dhe D1.

### Zgjedhja automatike

Në ndezje Arduino provon nëse sensori i hyrjes përgjigjet në D0/D1. Po → lidhja «si në foto» (USB-ja s'preket).
Jo → lidhja «USB + QR». LCD-ja e tregon në nisje cilën gjeti dhe sa sensorë përgjigjen:

```text
Pinet: USB + QR          Pinet si në foto         Sensorët: 6/8
Sensorët: 8/8 OK         Pa USB: pa QR            Kontrollo telat
```

Zgjedhja mund të fiksohet te rreshti `#define PIN_MODE` në fillim të kodit:
`0` = automatike (parazgjedhja) · `1` = gjithmonë «USB + QR» · `2` = gjithmonë «si në foto».

## 3. Ushqimi elektrik

2 servo + 8 sensorë + drita e LCD-së tërheqin më shumë se sa jep pini 5V i Arduino-s
(servoja në nisje ~500–700 mA).

- Përdor **burim të jashtëm 5 V, ≥ 2 A** për servot, sensorët dhe LCD-në.
- **GND i përbashkët**: lidhe GND-në e burimit me GND-në e Arduino-s.
- Vetëm telat e sinjalit (Trig/Echo, sinjali i servos, SDA/SCL) shkojnë te pinet e Arduino-s.
- Një kondensator 470–1000 µF mes 5 V dhe GND pranë servove zbut rëniet e tensionit.

## 4. Ngarkimi i kodit

1. Hap `arduino/parkimi-8-sensore/parkimi-8-sensore.ino` në Arduino IDE (skedari `LcdI2C.h` duhet të jetë në
   të njëjtën dosje — hapet vetë si skedë e dytë).
2. *Tools → Board: Arduino Uno* dhe zgjidh portën.
3. *Upload*. (Mbyll më parë faqen *Lidhja Arduino* — porta s'mund të përdoret nga dy programe njëherësh.)

**Nuk duhet instaluar asnjë librari për LCD-në** — drejtuesi i saj është pjesë e projektit dhe e gjen vetë
adresën I2C (0x27, 0x3F, …). `Servo` dhe `Wire` vijnë me Arduino IDE; nëse kompilimi ankohet për `Servo.h`,
instaloje nga *Tools → Manage Libraries → «Servo» (Arduino)*.

- LCD-ja ndizet por s'shfaq shkronja → rregullo potenciometrin e kontrastit në modulin I2C.
- LCD-ja e shkëputur gjatë punës rikthehet vetë sapo lidhet sërish (s'duhet rinisje).
- Nëse programi ngec për çfarëdo arsye, Arduino riniset vetë pas 4 sekondash (watchdog).

Firmware-i kompilohet pa paralajmërime për Arduino Uno në të tre variantet:

| `PIN_MODE` | Programi | Memoria (RAM) |
|---|---|---|
| `0` automatike | 17 160 bajt (53 %) | 990 bajt (48 %) |
| `1` «USB + QR» | 16 684 bajt (51 %) | 990 bajt (48 %) |
| `2` «si në foto» | 16 576 bajt (51 %) | 990 bajt (48 %) |

## 5. Lidhja me webfaqen (lidhja «USB + QR»)

1. Nise serverin (`start_app.bat`) dhe hap **panelin e adminit** — `http://localhost:3100` — në **Chrome ose Edge**
   në kompjuterin ku është lidhur Arduino. (Me serverin online: `start_admin_online.bat` → `http://localhost:3200`.)
2. Kyçu → *Lidhja Arduino* → shkruaj çelësin API të urës → **Lidh USB** (115200 baud).
3. **Mbaje atë faqe të hapur**: ajo është ura në të dy drejtimet (sensorët → server, skanimet e QR-së dhe
   rezervimet → Arduino). Faqja tregon live distancën e çdo sensori dhe gjendjen e dy barrierave.

Kur ura mungon më shumë se 15 sekonda, LCD-ja shkruan herë pas here `Web: pa lidhje / QR jo aktiv` dhe
(parazgjedhja `STRICT_OFFLINE 0`) barriera e daljes hapet lirisht, që askush të mos mbetet i bllokuar.
Me `STRICT_OFFLINE 1` daljet pa QR mbeten të bllokuara edhe pa lidhje.

## 6. Protokolli serial (115200 baud, një rresht = një mesazh)

Arduino → kompjuter (JSON):

```json
{"t":"hello","fw":"parkimi-8-sensore","v":3,"pins":"usb","lcd":39}
{"t":"spots","d":[{"s":1,"cm":4.2,"ok":1,"o":1,"v":0}, …],
 "g":[{"cm":12.3,"ok":1,"p":0},{"cm":99.9,"ok":1,"p":0}],"q":[0,1]}
{"t":"gate","e":"entry"}
{"t":"gate","e":"exit","s":3}
{"t":"gate","e":"denied","s":3}
{"t":"gate","e":"unpaid","s":3}
{"t":"gate","e":"full"}
{"t":"barrier","g":"in","s":"open"}
```

- `d` — vendet: `s` = vendi, `cm` = distanca, `ok` = sensori punon, `o` = i zënë (pas filtrimit), `v` = QR i skanuar;
- `g` — sensori i hyrjes dhe ai i daljes (`p` = veturë para barrierës);
- `q` — [vetura që hynë e s'kanë parkuar ende, vetura në rrugë për te dalja];
- `gate` — `entry` hyrje · `exit` dalje (nga vendi `s`; 0 = e panjohur) · `denied` dalja u refuzua: vendi pa QR ·
  `unpaid` dalja u refuzua: rezervim pa pagesë · `full` hyrja u refuzua: parkingu plot;
- `barrier` dërgohet veçmas për hyrjen (`"g":"in"`) dhe për daljen (`"g":"out"`); ura ia përcjell serverit me
  `POST /api/barrier { status, gate }`.

Kompjuter → Arduino (tekst):

| Komanda | Kuptimi |
|---|---|
| `S3` | QR-kodi i vendit 3 u skanua dhe u **pranua** |
| `X3` | QR-kodi i vendit 3 u skanua por u **refuzua**: vendi është i rezervuar nga dikush tjetër → `P3 I REZERVUAR / Ndërro vendin!` |
| `M101000` | cilat vende (1…6) janë të verifikuara te serveri; dërgohet çdo 4 s — edhe si «rrahje zemre» e lidhjes |
| `R012030` | rezervimet e vendeve (1…6): `0` = pa rezervim · `1` = i rezervuar, faturë e paguar · `2` = i rezervuar, faturë e **papaguar** · `3` = rezervuesi është në vend por fatura s'është paguar |
| `P3` | fatura e rezervimit të vendit 3 u pagua |
| `O` | admini hap barrierën e daljes dhe lejon veturat në pritje |
| `I` | admini hap barrierën e hyrjes |
| `C` | mbyll të dyja barrierat |
| `H` / `?` | vetëm «rrahje zemre» / dërgo sërish mesazhin `hello` |

Serveri është burimi i së vërtetës: edhe nëse një komandë `S<n>` humbet, maska `M…` e radhës e korrigjon.

## 7. Filtrimi i matjeve dhe kalibrimi

- mediana e 3 matjeve të fundit për çdo sensor;
- histerezë: vendi zihet në ≤ 3.0 cm, lirohet në ≥ 4.0 cm (`OCC_ON_MM`, `OCC_OFF_MM`);
- vetura para barrierës: ≤ 5.0 cm, largohet në ≥ 7.0 cm (`GATE_ON_MM`, `GATE_OFF_MM`);
- ndryshimi i një vendi duhet të zgjasë 0.6 s para se të pranohet (`SPOT_DEBOUNCE_MS`);
- sensor pa asnjë përgjigje 5 herë rresht → `ok:0` → webfaqja e tregon «Pa sinjal» (jo «i lirë») dhe LCD-ja
  shkruan `Kontrollo sensor` me emrin e sensorit;
- sensorët e barrierave maten më shpesh se vendet, që barriera të reagojë shpejt;
- këndet e servove: `IN_OPEN_DEG`, `IN_CLOSED_DEG`, `OUT_OPEN_DEG`, `OUT_CLOSED_DEG` (krahu lëviz butë, ~0.4 s).

Pragjet varen nga lartësia e sensorëve mbi veturat e maketës — mate distancën me dhe pa veturë
(faqja *Lidhja Arduino* i tregon cm-të live) dhe përshtati konstantet në fillim të kodit. Po i ndryshove
pragjet e vendeve, vendos të njëjtat vlera te serveri (`OCC_THRESHOLD_CM`, `MAX_RANGE_CM` në `.env`).

## 8. Rastet e veçanta te dalja

- **Dy vetura dalin njëra pas tjetrës:** Arduino ka vetëm një sensor te dalja, ndaj përdor listën e vendeve të
  liruara. Kur dy vende të paverifikuara janë liruar së fundi, LCD-ja i tregon të dyja
  (`NDAL! PA QR-KOD / Skano: P3 ose P5`) dhe skanimi i cilitdo e hap barrierën.
- **Veturë që hyn dhe del pa parkuar:** dalja i hapet (`EXIT_UNKNOWN_OPEN 1`); me `0` mbetet e mbyllur derisa ta
  hapë admini (`NDAL! / Thirr operatorin`).
- **Shofer pa QR që bllokon daljen:** admini e zgjidh me *Kontrolli i Barrierës → Hap barrierën*. Bllokimi skadon
  vetë pas 5 minutash (`LEAVER_NOQR_MS`).
- **QR i skanuar para parkimit:** vlen për 3 minuta (`PRESCAN_MS`) — vetura verifikohet sapo sensori ta shohë.

## 9. Lista e provës në maketën e vërtetë

Firmware-i është provuar me simulues (të gjitha rastet më lart), por **jo në harduerin e vërtetë** — para
prezantimit kaloji këto hapa me maketën:

| # | Prova | Rezultati i pritur |
|---|---|---|
| 1 | Ndiz Arduino-n me 3 telat e zhvendosur | LCD: `Pinet: USB + QR / Sensorët: 8/8 OK` |
| 2 | *Lidhja Arduino → Lidh USB* | faqja tregon 8 distanca live; LCD s'shkruan më `Web: pa lidhje` |
| 3 | Vendos veturë te hyrja | barriera e hyrjes hapet; `Mirë se vini! / Parko te: P…` |
| 4 | Vendos veturën te një vend | pas ~0.6 s vendi del i zënë në webfaqe; LCD: `Skano QR-kodin!`, në hartë `!` |
| 5 | Skano QR-kodin e vendit me telefon dhe ruaje | LCD: `QR OK: vendi P… / Dalja e lejuar`; në hartë `■` |
| 6 | Hiqe veturën dhe çoje te dalja | barriera e daljes hapet; `Rrugë të mbarë!` |
| 7 | Përsërit 3–6 **pa** e skanuar QR-në | barriera e daljes **mbetet e mbyllur**; `NDAL! PA QR-KOD / Skano vendin P…` |
| 8 | Me veturën te dalja, skano tani QR-në e vendit | barriera hapet menjëherë |
| 9 | Rezervo një vend në webfaqe (me një targë) | LCD: `Rezervim i ri / Vendi P…`; në hartë `R`; `Lira` zbret me 1 |
| 10 | Parko në vendin e rezervuar dhe skano me një targë **tjetër** | telefoni: «vendi është i rezervuar — ndërro vendin»; LCD: `P… I REZERVUAR / Ndërro vendin!` |
| 11 | Mbush të 6 vendet dhe afro një veturë te hyrja | barriera e hyrjes mbetet e mbyllur; `PLOT! S'ka vend` |

Nëse një sensor lexon gabim (p.sh. vendi del i zënë pa veturë), shiko cm-të live te *Lidhja Arduino* dhe
rregullo pragjet e pikës 7.

/*
 * AUTOPARKING — Parkimi 1 (maketa fizike)
 * Firmware "parkimi-8-sensore" · versioni 3 · Arduino Uno (ATmega328P)
 * ============================================================
 * Harduer:
 *   - 6 × HC-SR04 : vendet e parkimit P1 … P6  (në webfaqe: A-P1 … A-P6)
 *   - 1 × HC-SR04 : sensori i HYRJES  (para barrierës së hyrjes)
 *   - 1 × HC-SR04 : sensori i DALJES  (para barrierës së daljes)
 *   - 2 × Servo   : barriera e hyrjes + barriera e daljes (SG90)
 *   - 1 × LCD 16×2 me modul I2C (PCF8574)
 *
 * ------------------------------------------------------------
 * SI PUNON
 * ------------------------------------------------------------
 *   1. LCD-ja i njofton klientët: sa VENDE ka parkingu, sa janë të LIRA, sa
 *      të ZËNA dhe sa të REZERVUARA, plus një hartë të vogël të 6 vendeve.
 *   2. HYRJA: vetura para sensorit të hyrjes → barriera hapet kur ka vend
 *      ("Mirë se vini! / Parko te: P2"). Kur parkingu është plot mbetet e
 *      mbyllur ("PLOT! S'ka vend").
 *   3. QR-KODET: te çdo vend është ngjitur QR-kodi i tij. Shoferi parkon dhe
 *      e skanon me telefon → webfaqja e verifikon → kompjuteri (ura USB te
 *      paneli Admin → "Lidhja Arduino") i dërgon Arduino-s komandën "S<n>".
 *   4. DALJA: vetura e lë vendin dhe afrohet te sensori i daljes.
 *        - vendi i saj ishte i VERIFIKUAR me QR → barriera hapet
 *          ("Rrugë të mbarë!");
 *        - vendi u la PA e skanuar QR-kodin → barriera NUK hapet
 *          ("NDAL! PA QR-KOD / Skano vendin P3"). Hapet sapo shoferi e skanon
 *          kodin (ose e shkruan kodin e vendit në webfaqe), ose kur admini e
 *          hap me dorë nga paneli.
 *   5. REZERVIMET: vendi i rezervuar në webfaqe shfaqet në LCD me "R".
 *      Maketa s'ka LED për çdo vend, prandaj rregulli zbatohet me QR:
 *        - rezervuesi parkon dhe e skanon QR-në → verifikohet si zakonisht;
 *        - kushdo TJETËR që parkon aty dhe e skanon QR-në REFUZOHET: webfaqja
 *          i thotë "vendi është i rezervuar — ndërro vendin e parkimit" dhe
 *          LCD-ja shfaq "P3 I REZERVUAR / Ndërro vendin!" (komanda "X<n>").
 *          Vetura duhet të kalojë te një vend tjetër i lirë dhe ta skanojë
 *          QR-kodin e atij vendi. (Nëse në vend të kësaj largohet, dalja i
 *          hapet — s'ka si të verifikohet në një vend që s'është i saji.)
 *        - rezervim me faturë të PAPAGUAR: rezervuesi që e skanon QR-në merr
 *          "P3: pa pagesë"; barriera e daljes s'hapet ("NDAL! PA PAGESË")
 *          derisa fatura të paguhet ("Pagesa OK: P3").
 *
 * Si e njeh Arduino veturën te dalja? Sensorët s'i dallojnë veturat, prandaj
 * mbahet një listë e vendeve që sapo u liruan ("vetura në rrugë për te
 * dalja"). Vetura që mbërrin te sensori i daljes merret si ajo e vendit që u
 * lirua I FUNDIT. Një veturë që ndërron vend (lë një vend dhe zë një tjetër)
 * hiqet nga lista. Kështu sistemi s'ngec edhe kur veturat lëvizen me dorë.
 *
 * ------------------------------------------------------------
 * PINET
 * ------------------------------------------------------------
 * Tabela e projektit (fotoja "Tedhenatperkodarduino.PNG"):
 *
 *     Komponenti          Trig     Echo
 *     HC-SR04 Hyrje       D0       D1
 *     HC-SR04 P1          D2       D3
 *     HC-SR04 P2          D4       D5
 *     HC-SR04 P3          D6       D7
 *     HC-SR04 P4          D8       D9
 *     HC-SR04 P5          D10      D11
 *     HC-SR04 P6          D12      D13
 *     HC-SR04 Dalje       A0       A1
 *     Servo Hyrje         A2 (sinjali)
 *     Servo Dalje         A3 (sinjali)
 *     LCD I2C             SDA = A4, SCL = A5
 *
 * Kjo tabelë i zë të 20 pinet e Uno-s — edhe D0 (RX) dhe D1 (TX), që janë
 * pikërisht linja e USB-së me kompjuterin. Me një sensor në D0/D1 Arduino
 * NUK mund të flasë me webfaqen (dhe as nuk programohet pa i hequr ata dy
 * tela), pra s'ka si ta dijë kush e ka skanuar QR-kodin.
 *
 * Prandaj firmware-i njeh DY lidhje dhe e zgjedh vetë në ndezje (PIN_MODE 0):
 *
 *   LIDHJA "USB + QR"  (e rekomanduar — gjithçka funksionon)
 *     Si tabela më lart, me vetëm 3 tela të zhvendosur që D0/D1 të lirohen:
 *
 *       Hyrje Trig:  D0  → A0   (bashkë me Trig-un e Daljes)
 *       Hyrje Echo:  D1  → D12
 *       P6 Trig:     D12 → D2   (bashkë me Trig-un e P1)
 *
 *     Dy palë sensorësh ndajnë një pin Trig (Echo mbetet veç) dhe maten
 *     njëkohësisht. Të gjithë telat e tjerë mbeten SAKTËSISHT si në foto.
 *
 *   LIDHJA "SI NË FOTO"  (sensori i hyrjes në D0/D1)
 *     Punon e pavarur, pa kompjuter: LCD + të dy barrierat + numërimi i
 *     vendeve. Kontrolli i QR-kodit dhe rezervimet NUK janë të mundura (s'ka
 *     lidhje me webfaqen), prandaj barriera e daljes hapet për çdo veturë.
 *     Për ta ngarkuar kodin duhen hequr përkohësisht telat nga D0 dhe D1.
 *
 * Në ndezje Arduino provon nëse sensori i hyrjes përgjigjet në D0/D1. Po →
 * lidhja "si në foto" (USB-ja s'preket). Jo → lidhja "USB + QR". LCD-ja e
 * tregon në nisje cilën lidhje gjeti ("Pinet: USB + QR" / "Pinet si në foto").
 *
 * USHQIMI: 2 servo + 8 sensorë + LCD NUK ushqehen nga pini 5V i Arduino-s.
 * Përdor burim të jashtëm 5V (≥ 2A) me GND TË PËRBASHKËT me Arduino-n.
 *
 * BIBLIOTEKAT: asnjë për t'u instaluar. "Servo" dhe "Wire" vijnë me Arduino
 * IDE; drejtuesi i LCD-së është skedari LcdI2C.h në këtë dosje (e gjen vetë
 * adresën 0x27 / 0x3F). Nëse LCD-ja ndizet por s'shfaq shkronja, rregullo
 * potenciometrin e kontrastit në modulin I2C.
 *
 * ------------------------------------------------------------
 * PROTOKOLLI SERIAL (lidhja "USB + QR", 115200 baud, një rresht = një mesazh)
 * ------------------------------------------------------------
 *   Arduino → kompjuter (JSON):
 *     {"t":"hello","fw":"parkimi-8-sensore","v":3,"pins":"usb","lcd":39}
 *     {"t":"spots","d":[{"s":1,"cm":4.2,"ok":1,"o":1,"v":0}, …],
 *      "g":[{"cm":12.3,"ok":1,"p":0},{"cm":99.9,"ok":1,"p":0}],"q":[0,1]}
 *         d: s = vendi, cm = distanca, ok = sensori punon,
 *            o = i zënë (pas filtrimit), v = QR-ja e skanuar
 *         g: sensori i hyrjes dhe i daljes (p = veturë para barrierës)
 *         q: [vetura që hynë e s'kanë parkuar ende, vetura në rrugë për dalje]
 *     {"t":"gate","e":"entry"}            veturë hyri
 *     {"t":"gate","e":"exit","s":3}       veturë doli (nga vendi 3; 0 = e panjohur)
 *     {"t":"gate","e":"denied","s":3}     dalja u REFUZUA: vendi 3 pa QR
 *     {"t":"gate","e":"unpaid","s":3}     dalja u REFUZUA: rezervimi i vendit 3 pa pagesë
 *     {"t":"gate","e":"full"}             hyrja u refuzua: parkingu plot
 *     {"t":"barrier","g":"in"|"out","s":"open"|"closed"}
 *   Kompjuter → Arduino (tekst):
 *     S3        QR-kodi i vendit 3 u skanua dhe u pranua
 *     X3        QR-kodi i vendit 3 u skanua por u REFUZUA: vendi është i
 *               rezervuar nga dikush tjetër → "P3 I REZERVUAR / Ndërro vendin!"
 *     M101000   sinkronizim: cilat vende (1…6) janë të verifikuara; shërben
 *               edhe si "rrahje zemre" e lidhjes me webfaqen
 *     R012030   rezervimet e vendeve (1…6) në webfaqe:
 *               0 = pa rezervim · 1 = i rezervuar, faturë e paguar ·
 *               2 = i rezervuar, faturë e PAPAGUAR ·
 *               3 = rezervuesi është në vend por fatura s'është paguar
 *     P3        fatura e rezervimit të vendit 3 u pagua
 *     O         hap barrierën e daljes (admini) dhe lejo veturat në pritje
 *     I         hap barrierën e hyrjes (admini)
 *     C         mbyll të dyja barrierat
 *     H         vetëm "rrahje zemre"      ?   dërgo sërish mesazhin "hello"
 */

#include <avr/wdt.h>
#include <Servo.h>
#include "LcdI2C.h"

// ============================================================
// KONFIGURIMI
// ============================================================

// Lidhja e pineve (shih kokën e skedarit):
//   0 = AUTOMATIKE — në ndezje provohet ku është sensori i hyrjes (e rekomanduar)
//   1 = gjithmonë lidhja "USB + QR"
//   2 = gjithmonë lidhja "si në foto" (hyrja në D0/D1, pa USB)
#define PIN_MODE 0

// Adresa I2C e LCD-së: 0 = gjeje vetë (0x27, 0x3F, …)
#define LCD_ADDR 0

// Kur s'ka lidhje me webfaqen, QR-ja s'mund të kontrollohet.
//   0 = barriera e daljes hapet lirisht (askush s'mbetet i bllokuar) — parazgjedhja
//   1 = rreptë: pa lidhje, daljet pa QR mbeten të bllokuara
#define STRICT_OFFLINE 0

// Veturë te dalja që s'lidhet me asnjë vend (p.sh. hyri dhe doli pa parkuar):
//   1 = dalja hapet (parazgjedhja) · 0 = mbetet e mbyllur derisa ta hapë admini
#define EXIT_UNKNOWN_OPEN 1

#define FW_NAME    "parkimi-8-sensore"
#define FW_VERSION 3

const uint8_t N_SPOTS = 6;
const uint8_t N_SENS  = 8;  // 6 vende + hyrja + dalja
const uint8_t S_IN    = 6;  // indeksi i sensorit të hyrjes
const uint8_t S_OUT   = 7;  // indeksi i sensorit të daljes
const uint8_t NONE    = 255;

// Renditja: P1, P2, P3, P4, P5, P6, HYRJA, DALJA
//   "Si në foto" — saktësisht tabela e projektit (hyrja në D0/D1)
const uint8_t FOTO_TRIG[N_SENS] PROGMEM = {2, 4, 6, 8, 10, 12, 0, A0};
const uint8_t FOTO_ECHO[N_SENS] PROGMEM = {3, 5, 7, 9, 11, 13, 1, A1};
//   "USB + QR" — e njëjta tabelë me 3 tela të zhvendosur (D0/D1 të lira)
const uint8_t USB_TRIG[N_SENS] PROGMEM = {2, 4, 6, 8, 10, 2, A0, A0};
const uint8_t USB_ECHO[N_SENS] PROGMEM = {3, 5, 7, 9, 11, 13, 12, A1};

// "Të shtënat": cilët sensorë maten në çdo hap. Sensorët me Trig të përbashkët
// maten njëkohësisht. Sensorët e barrierave maten më shpesh — reagim i shpejtë.
const uint8_t SHOTS_USB[][2] PROGMEM = {
  {0, 5}, {S_IN, S_OUT}, {1, NONE}, {S_IN, S_OUT}, {2, NONE},
  {S_IN, S_OUT}, {3, NONE}, {S_IN, S_OUT}, {4, NONE}, {S_IN, S_OUT},
};
const uint8_t SHOTS_FOTO[][2] PROGMEM = {
  {0, NONE}, {S_IN, NONE}, {1, NONE}, {S_OUT, NONE}, {2, NONE}, {S_IN, NONE},
  {3, NONE}, {S_OUT, NONE}, {4, NONE}, {S_IN, NONE}, {5, NONE}, {S_OUT, NONE},
};

const uint8_t SERVO_IN_PIN  = A2;
const uint8_t SERVO_OUT_PIN = A3;

// Këndet e servove (ndërroji nëse krahu i barrierës lëviz në anën e kundërt)
const uint8_t IN_CLOSED_DEG  = 0;
const uint8_t IN_OPEN_DEG    = 90;
const uint8_t OUT_CLOSED_DEG = 0;
const uint8_t OUT_OPEN_DEG   = 90;
const uint8_t SERVO_STEP_DEG = 3;      // gradë për çdo cikël → krahu lëviz butë (~0.4 s)

// Pragjet e distancës, në milimetra (histerezë = zonë e vdekur kundër dridhjeve)
const uint16_t OCC_ON_MM   = 30;   // ≤ 3.0 cm → vendi i zënë
const uint16_t OCC_OFF_MM  = 40;   // ≥ 4.0 cm → vendi i lirë
const uint16_t GATE_ON_MM  = 50;   // ≤ 5.0 cm → veturë para barrierës
const uint16_t GATE_OFF_MM = 70;   // ≥ 7.0 cm → vetura u largua

// Kohët (ms)
const uint16_t SPOT_DEBOUNCE_MS = 600;    // sa duhet të zgjasë ndryshimi i një vendi
const uint16_t IN_DEBOUNCE_MS   = 250;    // prania te hyrja
const uint16_t OUT_DEBOUNCE_MS  = 400;    // prania te dalja
const uint16_t GATE_HOLD_MS     = 2500;   // barriera rri hapur pasi vetura kalon
const uint16_t FORCE_HOLD_MS    = 6000;   // hapja me dorë nga admini
const uint16_t REPARK_MS        = 8000;   // vendi u "lirua" e u zu prapë shpejt = e njëjta veturë
const uint16_t EXIT_SETTLE_MS   = 1200;   // pritja para se të lejohet një veturë e panjohur
const uint16_t EXIT_GRACE_MS    = 1500;   // vendi që lirohet deri kaq pas mbërritjes llogaritet ende
const uint32_t PRESCAN_MS       = 180000; // QR i skanuar para se sensori ta shohë veturën
const uint32_t LEAVER_OK_MS     = 90000;  // sa mbahet mend një dalje e lejuar
const uint32_t LEAVER_NOQR_MS   = 300000; // sa mbahet bllokimi i një daljeje pa QR
const uint32_t ENTRANT_TTL_MS   = 60000;  // sa pritet që vetura e hyrë të parkojë
const uint32_t LINK_TIMEOUT_MS  = 15000;  // pa mesazh nga kompjuteri → "pa lidhje"
const uint16_t STATUS_EVERY_MS  = 1000;   // gjendja i dërgohet kompjuterit së paku kaq shpesh
const uint16_t LCD_REFRESH_MS   = 150;
const uint16_t LCD_RETRY_MS     = 3000;   // LCD e shkëputur → provo sërish
const uint16_t PEND_MAX_MS      = 6000;   // informimi në pritje vjetrohet pas kaq kohe

const uint32_t ECHO_WINDOW_US = 7000;     // dritarja e matjes (~1.2 m)
const uint32_t ECHO_SETTLE_US = 60000;    // pritja që echo i matjes së kaluar të bjerë
const uint8_t  SHOT_GAP_MS    = 5;        // pauzë ndërmjet të shtënave
const uint8_t  FAULT_LIMIT    = 5;        // dështime rresht → sensori "jo në rregull"
const uint16_t MM_OUT         = 9999;     // asgjë brenda rrezes (vendi bosh)

// ============================================================
// LCD: shkronjat e personalizuara
// ============================================================
// Kodet 1…6 janë shkronja të vizatuara vetë: simbolet e hartës së vendeve
// dhe shkronjat shqipe që LCD-ja s'i ka (ë, ç, Ë).
#define G_FREE "\001"   // vend i lirë (katror bosh)
#define G_FULL "\002"   // vend i zënë, QR në rregull (katror i mbushur)
#define G_WARN "\003"   // vend i zënë PA QR (katror me "!")
#define E_     "\004"   // ë
#define C_     "\005"   // ç
#define EE     "\006"   // Ë

const uint8_t GLYPHS[6][8] PROGMEM = {
  {0b00000, 0b11111, 0b10001, 0b10001, 0b10001, 0b10001, 0b11111, 0b00000},
  {0b00000, 0b11111, 0b11111, 0b11111, 0b11111, 0b11111, 0b11111, 0b00000},
  {0b00000, 0b11111, 0b11011, 0b11011, 0b11111, 0b11011, 0b11111, 0b00000},
  {0b01010, 0b00000, 0b01110, 0b10001, 0b11111, 0b10000, 0b01110, 0b00000},
  {0b00000, 0b00000, 0b01110, 0b10000, 0b10001, 0b01110, 0b00100, 0b01100},
  {0b01010, 0b11111, 0b10000, 0b11110, 0b10000, 0b10000, 0b11111, 0b00000},
};

// ============================================================
// GJENDJA
// ============================================================
LcdI2C lcd;

bool     usbMode = true;            // true = lidhja "USB + QR" · false = "si në foto"
uint8_t  trigPin[N_SENS];
volatile uint8_t *echoReg[N_SENS];  // regjistri i portës së pinit Echo (lexim i shpejtë)
uint8_t  echoBit[N_SENS];
const uint8_t (*shotTab)[2];
uint8_t  nShots;

struct Sensor {
  uint16_t hist[3];   // 3 matjet e fundit (për medianën)
  uint8_t  hi;        // pozicioni në hist
  uint8_t  faults;    // dështime të njëpasnjëshme
  uint16_t mm;        // distanca e filtruar
  bool     ok;        // sensori përgjigjet
};
Sensor sens[N_SENS];

struct Spot {
  bool     occupied;    // gjendja e qëndrueshme (pas filtrimit)
  bool     verified;    // QR-ja e këtij vendi u skanua dhe u pranua për veturën aktuale
  bool     warned;      // vetura u njoftua "vend i rezervuar — ndërro vendin" (X)
  bool     unpaid;      // rezervuesi është në vend, por fatura s'është paguar
  bool     reserved;    // vendi është i rezervuar në webfaqe (komanda R)
  bool     prescan;     // QR u skanua para se sensori ta shohë veturën
  bool     candPending; // ka kandidaturë për ndryshim
  uint32_t candSince;
  uint32_t prescanAt;
};
Spot spot[N_SPOTS];

// Veturat që e kanë lënë vendin dhe s'kanë dalë ende ("në rrugë për te dalja").
// Renditja = renditja e largimit (e fundit në listë u largua më së voni).
struct Leaver {
  uint8_t  spot;    // 1 … 6
  bool     ok;      // true → barriera e daljes hapet për të
  bool     ver;     // vendi ishte i verifikuar me QR kur u la
  bool     warned;  // ishte njoftuar "vend i rezervuar"
  bool     unpaid;  // refuzimi vjen nga fatura e papaguar (jo nga QR-ja)
  uint32_t at;      // kur u lirua vendi
};
Leaver   leavers[N_SPOTS];
uint8_t  nLeavers = 0;

// Veturat që kaluan barrierën e hyrjes dhe s'kanë parkuar ende.
uint32_t entrantAt[N_SPOTS];
uint8_t  nEntrants = 0;

enum GateState { G_CLOSED, G_OPEN, G_HOLD };
struct Gate {
  Servo    servo;
  uint8_t  sensor;
  uint8_t  openDeg, closedDeg;
  uint8_t  pos, target;  // këndi aktual dhe ai i synuar (lëvizje e butë)
  bool     isEntry;
  uint8_t  state;
  bool     present;      // veturë para barrierës (pas filtrimit)
  bool     candPending;
  uint32_t candSince;
  uint32_t holdSince;
  uint16_t holdMs;
  // "Episodi" = një veturë që qëndron para sensorit, nga mbërritja deri në largim
  bool     episode;
  bool     counted;      // kjo veturë u llogarit tashmë (hyrje / dalje)
  uint32_t episodeAt;
  uint8_t  denyMask;     // dalja: vendet (bit 0…5) për të cilat u refuzua kjo veturë
  uint8_t  notified;     // njoftimi i dërguar për këtë veturë (0 = asnjë)
};
Gate gateIn, gateOut;

// LCD: hija e ekranit (shkruhen vetëm shkronjat që ndryshojnë) + njoftimi aktiv
char     lcdShadow[2][17];
int8_t   lcdRow = -1, lcdCol = -1;   // ku ndodhet kursori i LCD-së
char     msgL1[17], msgL2[17];
bool     msgActive = false;
uint8_t  msgKind = 0;
uint32_t msgAt = 0;
uint16_t msgMs = 0;
// Një informim që pret radhën derisa të mbarojë njoftimi i barrierës
char     pendL1[17], pendL2[17];
bool     pendActive = false;
uint32_t pendAt = 0;
uint16_t pendMs = 0;

bool     spotsChanged = true;
uint32_t lastTxMs = 0, lastLcdMs = 0, lastLcdTryMs = 0;
bool     linkSeen = false;
uint32_t lastLinkMs = 0;
char     rxBuf[20];
uint8_t  rxLen = 0;

// ============================================================
// LIDHJA ME KOMPJUTERIN (vetëm në lidhjen "USB + QR")
// ============================================================
void sendHello() {
  if (!usbMode) return;
  Serial.print(F("{\"t\":\"hello\",\"fw\":\"" FW_NAME "\",\"v\":"));
  Serial.print(FW_VERSION);
  Serial.print(F(",\"pins\":\"usb\",\"lcd\":"));
  Serial.print(lcd.ok() ? lcd.address() : 0);
  Serial.println('}');
}

// Distanca në cm me një shifër dhjetore (pa numra me presje në kod).
void printCm(uint8_t i) {
  const Sensor &s = sens[i];
  if (!s.ok) { Serial.print(F("-1")); return; }
  const uint16_t mm = s.mm > 999 ? 999 : s.mm;      // 99.9 = asgjë brenda rrezes
  Serial.print(mm / 10);
  Serial.print('.');
  Serial.print(mm % 10);
}

void sendStatus() {
  if (!usbMode) return;
  Serial.print(F("{\"t\":\"spots\",\"d\":["));
  for (uint8_t i = 0; i < N_SPOTS; i++) {
    if (i) Serial.print(',');
    Serial.print(F("{\"s\":"));
    Serial.print(i + 1);
    Serial.print(F(",\"cm\":"));
    printCm(i);
    Serial.print(F(",\"ok\":"));
    Serial.print(sens[i].ok ? 1 : 0);
    Serial.print(F(",\"o\":"));
    Serial.print(spot[i].occupied ? 1 : 0);
    Serial.print(F(",\"v\":"));
    Serial.print(spot[i].verified ? 1 : 0);
    Serial.print('}');
  }
  Serial.print(F("],\"g\":["));
  for (uint8_t k = 0; k < 2; k++) {
    const Gate &g = k ? gateOut : gateIn;
    if (k) Serial.print(',');
    Serial.print(F("{\"cm\":"));
    printCm(g.sensor);
    Serial.print(F(",\"ok\":"));
    Serial.print(sens[g.sensor].ok ? 1 : 0);
    Serial.print(F(",\"p\":"));
    Serial.print(g.present ? 1 : 0);
    Serial.print('}');
  }
  Serial.print(F("],\"q\":["));
  Serial.print(nEntrants);
  Serial.print(',');
  Serial.print(nLeavers);
  Serial.println(F("]}"));
}

void sendGate(const __FlashStringHelper *event, uint8_t spotNo) {
  if (!usbMode) return;
  Serial.print(F("{\"t\":\"gate\",\"e\":\""));
  Serial.print(event);
  Serial.print('"');
  if (spotNo) {
    Serial.print(F(",\"s\":"));
    Serial.print(spotNo);
  }
  Serial.println('}');
}

void sendBarrier(bool isEntry, bool open) {
  if (!usbMode) return;
  Serial.print(F("{\"t\":\"barrier\",\"g\":\""));
  Serial.print(isEntry ? F("in") : F("out"));
  Serial.print(F("\",\"s\":\""));
  Serial.print(open ? F("open") : F("closed"));
  Serial.println(F("\"}"));
}

// A ka lidhje të gjallë me webfaqen?
bool linkUp(uint32_t now) {
  return usbMode && linkSeen && (now - lastLinkMs < LINK_TIMEOUT_MS);
}

// A zbatohet rregulli "pa QR s'ka dalje" në këtë çast?
bool qrEnforced(uint32_t now) {
  if (!usbMode) return false;
  return STRICT_OFFLINE || linkUp(now);
}

// ============================================================
// LCD
// ============================================================
void lcdLoad() {
  for (uint8_t k = 0; k < 6; k++) lcd.createChar_P(k + 1, GLYPHS[k]);
  memset(lcdShadow, 0, sizeof(lcdShadow));   // gjithçka rivizatohet
  lcdRow = lcdCol = -1;
}

// Shkruan një rresht: dërgohen vetëm shkronjat që kanë ndryshuar.
void lcdPut(uint8_t row, const char *text) {
  bool ended = false;
  for (uint8_t c = 0; c < 16; c++) {
    char ch = ended ? ' ' : text[c];
    if (ch == '\0') { ended = true; ch = ' '; }
    if (lcdShadow[row][c] == ch) continue;
    if (lcdRow != (int8_t)row || lcdCol != (int8_t)c) lcd.setCursor(c, row);
    lcd.write((uint8_t)ch);
    lcdShadow[row][c] = ch;
    lcdRow = row;
    lcdCol = c + 1;
  }
}

// Njoftim në të dy rreshtat për "ms" milisekonda. "a" dhe "b" janë numrat që
// zënë vendin e %u në tekst (numri i vendit).
//   kind 0 = informim: nuk e mbulon një njoftim barriere që është ende në
//            ekran — pret radhën dhe shfaqet sapo ai të mbarojë
//   kind 1 = njoftim i rëndësishëm: del menjëherë
//   kind 2 = përsëritje e një njoftimi që zgjat sa kohë vetura rri para
//            barrierës: nuk i mbulon njoftimet e tjera të rëndësishme
void lcdShow(PGM_P l1, PGM_P l2, uint16_t ms, uint8_t kind, uint8_t a, uint8_t b) {
  const uint32_t now = millis();
  const bool busy = msgActive && (now - msgAt < msgMs);
  if (busy && kind == 2 && msgKind == 1) return;
  if (busy && kind == 0 && msgKind != 0) {
    snprintf_P(pendL1, sizeof(pendL1), l1, (unsigned)a, (unsigned)b);
    snprintf_P(pendL2, sizeof(pendL2), l2, (unsigned)a, (unsigned)b);
    pendActive = true;
    pendAt = now;
    pendMs = ms;
    return;
  }
  snprintf_P(msgL1, sizeof(msgL1), l1, (unsigned)a, (unsigned)b);
  snprintf_P(msgL2, sizeof(msgL2), l2, (unsigned)a, (unsigned)b);
  msgActive = true;
  msgKind = kind;
  msgAt = now;
  msgMs = ms;
}

uint8_t countOccupied() {
  uint8_t n = 0;
  for (uint8_t i = 0; i < N_SPOTS; i++) if (spot[i].occupied) n++;
  return n;
}

// Vendet bosh që janë të rezervuara në webfaqe. Rezervimet njihen vetëm sa
// kohë ka lidhje me webfaqen — pa lidhje nuk mbahet asnjë vend "peng".
bool holdsReservation(uint8_t i, uint32_t now) {
  return spot[i].reserved && !spot[i].occupied && linkUp(now);
}

uint8_t countReserved(uint32_t now) {
  uint8_t n = 0;
  for (uint8_t i = 0; i < N_SPOTS; i++) if (holdsReservation(i, now)) n++;
  return n;
}

bool anySensorFault() {
  for (uint8_t i = 0; i < N_SENS; i++) if (!sens[i].ok) return true;
  return false;
}

// Vendi i lirë (pa rezervim) që i sugjerohet veturës që hyn. "skip" = sa
// vetura janë tashmë rrugës për të parkuar — atyre iu sugjeruan vendet e para.
// Kthen 0 kur s'ka vend të lirë pa rezervim.
uint8_t suggestSpot(uint8_t skip, uint32_t now) {
  uint8_t n = 0;
  for (uint8_t i = 0; i < N_SPOTS; i++) if (!spot[i].occupied && !holdsReservation(i, now)) n++;
  if (!n) return 0;
  skip %= n;
  for (uint8_t i = 0; i < N_SPOTS; i++) {
    if (spot[i].occupied || holdsReservation(i, now)) continue;
    if (!skip--) return i + 1;
  }
  return 0;
}

// Rreshti i sensorëve me defekt, p.sh. "P3 P6 Hyr".
void faultLine(char *out) {
  uint8_t n = 0;
  for (uint8_t i = 0; i < N_SENS; i++) {
    if (sens[i].ok) continue;
    char name[4] = {'P', (char)('1' + i), '\0', '\0'};
    if (i == S_IN) strcpy_P(name, PSTR("Hyr"));
    else if (i == S_OUT) strcpy_P(name, PSTR("Dal"));
    for (uint8_t k = 0; name[k] && n < 16; k++) out[n++] = name[k];
    if (n < 16) out[n++] = ' ';
  }
  out[n] = '\0';
}

// Ekrani i zakonshëm ndërron vetë ndërmjet:
//   A) numrave    "Vende:6  Lira:4"  /  "Zëna:1  Rezerv:1"
//   B) hartës     "Vend 1 2 3 4 5 6" /  "Tani ▢ ■ R ▢ ▢ ■"
//   C) "Web: pa lidhje / QR jo aktiv"     (vetëm kur mungon lidhja me webfaqen)
//   D) "Kontrollo sensor / P3 Hyr"        (vetëm kur një sensor s'përgjigjet)
void renderLcd(uint32_t now) {
  if (!lcd.ok()) return;
  if (msgActive && (now - msgAt >= msgMs)) msgActive = false;
  if (!msgActive && pendActive) {     // informimi që priste radhën
    pendActive = false;
    if (now - pendAt < PEND_MAX_MS) {
      memcpy(msgL1, pendL1, sizeof(msgL1));
      memcpy(msgL2, pendL2, sizeof(msgL2));
      msgActive = true;
      msgKind = 0;
      msgAt = now;
      msgMs = pendMs;
    }
  }
  if (msgActive) {
    lcdPut(0, msgL1);
    lcdPut(1, msgL2);
    return;
  }

  char l1[17], l2[17];
  const bool noLink = !linkUp(now);
  const bool fault = anySensorFault();
  const uint8_t total = 10 + (noLink ? 3 : 0) + (fault ? 3 : 0);
  const uint8_t t = (now / 1000UL) % total;

  if (t < 6) {
    const uint8_t occ = countOccupied();
    const uint8_t res = countReserved(now);
    // Vendet e rezervuara nuk numërohen si të lira: Vende = Lira + Zëna + Rezerv
    snprintf_P(l1, sizeof(l1), PSTR("Vende:%u  Lira:%u"), (unsigned)N_SPOTS, (unsigned)(N_SPOTS - occ - res));
    snprintf_P(l2, sizeof(l2), PSTR("Z" E_ "na:%u  Rezerv:%u"), (unsigned)occ, (unsigned)res);
  } else if (t < 10) {
    strcpy_P(l1, PSTR("Vend 1 2 3 4 5 6"));
    strcpy_P(l2, PSTR("Tani            "));
    const bool enforce = qrEnforced(now);
    for (uint8_t i = 0; i < N_SPOTS; i++) {
      char ch;
      if (!sens[i].ok) ch = 'x';
      else if (!spot[i].occupied) ch = holdsReservation(i, now) ? 'R' : G_FREE[0];
      else ch = (spot[i].verified || !enforce) ? G_FULL[0] : G_WARN[0];
      l2[5 + 2 * i] = ch;
    }
  } else if (noLink && t < 13) {
    strcpy_P(l1, usbMode ? PSTR("Web: pa lidhje") : PSTR("Pa lidhje USB"));
    strcpy_P(l2, PSTR("QR jo aktiv"));
  } else {
    strcpy_P(l1, PSTR("Kontrollo sensor"));
    faultLine(l2);
  }
  lcdPut(0, l1);
  lcdPut(1, l2);
}

// ============================================================
// MATJA ULTRASONIKE
// ============================================================
uint16_t median3(const uint16_t *h) {
  uint16_t a = h[0], b = h[1], c = h[2], t;
  if (a > b) { t = a; a = b; b = t; }
  if (b > c) { t = b; b = c; c = t; }
  if (a > b) { t = a; a = b; b = t; }
  return b;
}

// st: 0 = sensori s'u përgjigj (i shkëputur / me defekt)
//     1 = echo u ngrit por s'ra brenda dritares (asgjë afër → vend bosh)
//     2 = matje e plotë (width = kohëzgjatja e echo-s në µs)
void storeReading(uint8_t i, uint8_t st, uint32_t width) {
  Sensor &s = sens[i];
  if (st == 0) {
    if (s.faults < 250) s.faults++;
    if (s.faults >= FAULT_LIMIT) s.ok = false;
    return;
  }
  s.faults = 0;
  s.ok = true;
  // mm = µs × 0.343 / 2  ≈  µs × 11 / 64
  const uint16_t mm = (st == 2) ? (uint16_t)((width * 11UL) >> 6) : MM_OUT;
  s.hist[s.hi] = mm;
  s.hi = (s.hi + 1) % 3;
  s.mm = median3(s.hist);
}

// Një "e shtënë": dërgon impulsin në pinin Trig të sensorit a dhe mat echo-n
// e sensorit a (dhe b, kur b ndan të njëjtin Trig) duke i vëzhguar bashkë.
void shoot(uint8_t a, uint8_t b) {
  volatile uint8_t *const ra = echoReg[a];
  const uint8_t ma = echoBit[a];
  const bool two = (b != NONE);
  volatile uint8_t *const rb = two ? echoReg[b] : ra;
  const uint8_t mb = two ? echoBit[b] : ma;

  // 1) Prit që echo-t e matjes së kaluar të bien (vendi bosh e mban echo-n të
  //    ngritur deri ~38 ms). Për një sensor të njohur si të prishur nuk pritet.
  const bool waitA = sens[a].ok, waitB = two && sens[b].ok;
  uint32_t t0 = micros();
  while (((waitA && (*ra & ma)) || (waitB && (*rb & mb))) && (micros() - t0 < ECHO_SETTLE_US)) { }
  // Echo ende lart = linjë e shkëputur (rezistenca e brendshme e mban lart)
  const bool stuckA = (*ra & ma) != 0;
  const bool stuckB = two && ((*rb & mb) != 0);

  // 2) Impulsi 10 µs
  const uint8_t trig = trigPin[a];
  digitalWrite(trig, LOW);
  delayMicroseconds(4);
  digitalWrite(trig, HIGH);
  delayMicroseconds(10);
  digitalWrite(trig, LOW);

  // 3) Vëzhgo echo-t
  uint32_t riseA = 0, riseB = 0, widthA = 0, widthB = 0;
  uint8_t stA = 0, stB = 0;
  bool doneA = stuckA, doneB = !two || stuckB;
  t0 = micros();
  uint32_t now;
  while (!(doneA && doneB) && ((now = micros()) - t0 < ECHO_WINDOW_US)) {
    if (!doneA) {
      const bool h = (*ra & ma) != 0;
      if (stA == 0) { if (h) { riseA = now; stA = 1; } }
      else if (!h) { widthA = now - riseA; stA = 2; doneA = true; }
    }
    if (!doneB) {
      const bool h = (*rb & mb) != 0;
      if (stB == 0) { if (h) { riseB = now; stB = 1; } }
      else if (!h) { widthB = now - riseB; stB = 2; doneB = true; }
    }
  }
  storeReading(a, stuckA ? 0 : stA, widthA);
  if (two) storeReading(b, stuckB ? 0 : stB, widthB);
}

void shootStep(uint8_t k) {
  shoot(pgm_read_byte(&shotTab[k][0]), pgm_read_byte(&shotTab[k][1]));
}

// ============================================================
// VETURAT NË LËVIZJE: të hyrat (ende pa parkuar) dhe ato drejt daljes
// ============================================================
void entrantPop() {
  for (uint8_t i = 1; i < nEntrants; i++) entrantAt[i - 1] = entrantAt[i];
  if (nEntrants) nEntrants--;
}

void entrantPush(uint32_t now) {
  if (nEntrants >= N_SPOTS) entrantPop();
  entrantAt[nEntrants++] = now;
}

void entrantPrune(uint32_t now) {
  while (nEntrants && (now - entrantAt[0] >= ENTRANT_TTL_MS)) entrantPop();
}

uint8_t spotBit(uint8_t spotNo) { return (uint8_t)(1 << (spotNo - 1)); }

int8_t leaverFind(uint8_t spotNo) {
  for (uint8_t i = 0; i < nLeavers; i++) if (leavers[i].spot == spotNo) return i;
  return -1;
}

void leaverRemove(uint8_t idx) {
  for (uint8_t i = idx; i + 1 < nLeavers; i++) leavers[i] = leavers[i + 1];
  if (nLeavers) nLeavers--;
}

void leaverPush(uint8_t spotNo, const Spot &p, uint32_t now) {
  const int8_t old = leaverFind(spotNo);
  if (old >= 0) leaverRemove(old);
  if (nLeavers >= N_SPOTS) leaverRemove(0);
  Leaver &l = leavers[nLeavers++];
  l.spot = spotNo;
  l.ver = p.verified;
  l.warned = p.warned;
  l.unpaid = p.unpaid && !p.verified;
  // Dalja lejohet për veturën e verifikuar me QR dhe për atë që u njoftua
  // "vend i rezervuar — ndërro vendin" (s'ka si të verifikohet aty).
  l.ok = (p.verified || p.warned) && !l.unpaid;
  l.at = now;
}

// Harrimi i veturave që s'u paraqitën te dalja. Ato që po presin te barriera
// e daljes (keep = vendet e refuzuara) nuk harrohen sa kohë janë aty.
void leaverPrune(uint32_t now, uint8_t keep) {
  for (int8_t i = nLeavers - 1; i >= 0; i--) {
    if (keep & spotBit(leavers[i].spot)) continue;
    const uint32_t ttl = leavers[i].ok ? LEAVER_OK_MS : LEAVER_NOQR_MS;
    if (now - leavers[i].at >= ttl) leaverRemove(i);
  }
}

// Një veturë zuri vend pa ardhur nga hyrja → është njëra nga ato që sapo e
// lanë një vend tjetër (ndërroi vend). S'është më "në rrugë për te dalja".
// Hiqet e fundit e PAVERIFIKUAR (rasti tipik: u largua nga një vend i
// rezervuar); nëse s'ka të tillë, e fundit. Veturat që po presin te barriera
// e daljes nuk preken — ato dihet ku janë.
void dropMover() {
  const uint8_t keep = gateOut.denyMask;
  for (int8_t i = nLeavers - 1; i >= 0; i--) {
    if (!leavers[i].ok && !(keep & spotBit(leavers[i].spot))) { leaverRemove(i); return; }
  }
  for (int8_t i = nLeavers - 1; i >= 0; i--) {
    if (!(keep & spotBit(leavers[i].spot))) { leaverRemove(i); return; }
  }
}

// ============================================================
// VENDET E PARKIMIT
// ============================================================
void onParked(uint8_t i, uint32_t now) {
  Spot &p = spot[i];
  const int8_t idx = leaverFind(i + 1);
  p.verified = false;
  p.warned = false;
  p.unpaid = false;
  if (idx >= 0 && (now - leavers[idx].at < REPARK_MS)) {
    // "U largua" dhe u kthye menjëherë: dridhje e sensorit ose e njëjta veturë
    p.verified = leavers[idx].ver;
    p.warned = leavers[idx].warned;
    p.unpaid = leavers[idx].unpaid;
    leaverRemove(idx);
  } else {
    entrantPrune(now);
    if (nEntrants) entrantPop();      // veturë e re që erdhi nga hyrja
    else dropMover();                 // veturë që ndërroi vend
    // E verifikuar vetëm nëse QR-ja u skanua pak më parë
    p.verified = p.prescan && (now - p.prescanAt < PRESCAN_MS);
  }
  p.prescan = false;

  if (!p.verified && !p.warned && !p.unpaid && qrEnforced(now)) {
    // Kujtesë: pa skanuar QR-kodin e vendit, barriera e daljes s'hapet
    if (p.reserved) lcdShow(PSTR("P%u: i rezervuar"), PSTR("Skano QR-kodin!"), 4000, 0, i + 1, 0);
    else            lcdShow(PSTR("Vendi P%u"), PSTR("Skano QR-kodin!"), 4000, 0, i + 1, 0);
  }
}

void onLeft(uint8_t i, uint32_t now) {
  Spot &p = spot[i];
  leaverPush(i + 1, p, now);
  p.verified = false;
  p.warned = false;
  p.unpaid = false;
}

void updateSpots(uint32_t now) {
  for (uint8_t i = 0; i < N_SPOTS; i++) {
    const Sensor &s = sens[i];
    Spot &p = spot[i];
    bool cand = p.occupied;
    if (s.ok) {                       // sensor me defekt → mbaj gjendjen e fundit
      if (!p.occupied && s.mm <= OCC_ON_MM) cand = true;
      else if (p.occupied && s.mm >= OCC_OFF_MM) cand = false;
    }
    if (cand == p.occupied) { p.candPending = false; continue; }
    if (!p.candPending) { p.candPending = true; p.candSince = now; continue; }
    if (now - p.candSince < SPOT_DEBOUNCE_MS) continue;

    p.candPending = false;
    p.occupied = cand;
    spotsChanged = true;
    if (cand) onParked(i, now); else onLeft(i, now);
  }
}

// Një vend po lirohet pikërisht tani (ndryshimi ende po filtrohet)?
bool anySpotLeaving() {
  for (uint8_t i = 0; i < N_SPOTS; i++) if (spot[i].occupied && spot[i].candPending) return true;
  return false;
}

// S<n>: QR-kodi i vendit i (0 … 5) u skanua dhe webfaqja e pranoi.
void onScan(uint8_t i, uint32_t now) {
  Spot &p = spot[i];
  if (p.occupied) {
    p.verified = true;
    p.warned = false;
    p.unpaid = false;
  } else {
    const int8_t idx = leaverFind(i + 1);
    if (idx >= 0 && !leavers[idx].ok) {
      leavers[idx].ok = true;         // shoferi e skanoi kodin pasi u ndal te dalja
      leavers[idx].ver = true;
      leavers[idx].unpaid = false;
    } else {
      p.prescan = true;               // skanoi para se sensori ta shohë veturën
      p.prescanAt = now;
    }
  }
  spotsChanged = true;
  lcdShow(PSTR("QR OK: vendi P%u"), PSTR("Dalja e lejuar"), 3000, 1, i + 1, 0);
}

// X<n>: QR-kodi i vendit i u skanua por u REFUZUA — vendi është i rezervuar
// nga dikush tjetër. Vetura s'verifikohet; shoferi duhet të ndërrojë vend.
void onRefused(uint8_t i) {
  Spot &p = spot[i];
  if (!p.occupied) {
    const int8_t idx = leaverFind(i + 1);
    if (idx >= 0 && !leavers[idx].ok) {
      // E la vendin e rezervuar dhe po del: s'ka pse të mbetet i bllokuar
      leavers[idx].ok = true;
      leavers[idx].warned = true;
      spotsChanged = true;
      return;
    }
  } else if (!p.verified) {
    p.warned = true;
  }
  spotsChanged = true;
  lcdShow(PSTR("P%u I REZERVUAR"), PSTR("Nd" E_ "rro vendin!"), 6000, 1, i + 1, 0);
}

// P<n>: fatura e rezervimit të vendit i (0 … 5) u pagua në webfaqe.
void onPaid(uint8_t i) {
  Spot &p = spot[i];
  if (p.occupied) {
    if (!p.unpaid) return;            // rezervuesi s'e ka skanuar ende QR-në e vendit
    p.verified = true;                // vetura është në vend → dalja lejohet
    p.unpaid = false;
  } else {
    const int8_t idx = leaverFind(i + 1);
    if (idx < 0 || leavers[idx].ok) return;
    leavers[idx].ok = true;           // pagoi pasi u ndal te barriera e daljes
    leavers[idx].unpaid = false;
  }
  spotsChanged = true;
  lcdShow(PSTR("Pagesa OK: P%u"), PSTR("Dalja e lejuar"), 3000, 1, i + 1, 0);
}

// ============================================================
// BARRIERAT
// ============================================================
void gateWrite(Gate &g, bool open) {
  g.target = open ? g.openDeg : g.closedDeg;
  sendBarrier(g.isEntry, open);
}

// Lëvizje e butë: krahu afrohet te këndi i synuar me nga pak gradë për cikël.
void servoStep(Gate &g) {
  if (g.pos == g.target) return;
  if (g.pos < g.target) g.pos = (g.target - g.pos <= SERVO_STEP_DEG) ? g.target : g.pos + SERVO_STEP_DEG;
  else                  g.pos = (g.pos - g.target <= SERVO_STEP_DEG) ? g.target : g.pos - SERVO_STEP_DEG;
  g.servo.write(g.pos);
}

void updatePresence(Gate &g, uint32_t now, uint16_t debounceMs) {
  const Sensor &s = sens[g.sensor];
  bool cand = g.present;
  if (!s.ok) cand = false;
  else if (!g.present && s.mm <= GATE_ON_MM) cand = true;
  else if (g.present && s.mm >= GATE_OFF_MM) cand = false;

  if (cand == g.present) { g.candPending = false; return; }
  if (!g.candPending) { g.candPending = true; g.candSince = now; return; }
  if (now - g.candSince < debounceMs) return;
  g.candPending = false;
  g.present = cand;
  spotsChanged = true;                // gjendja e barrierës i shkon menjëherë kompjuterit
}

// Hapja/mbyllja e "episodit": një veturë e re para sensorit nis një episod të ri.
void trackEpisode(Gate &g, uint32_t now) {
  if (!g.present) {
    g.episode = false;
    g.counted = false;
    g.denyMask = 0;
    g.notified = 0;
  } else if (!g.episode) {
    g.episode = true;
    g.counted = false;
    g.episodeAt = now;
    g.denyMask = 0;
    g.notified = 0;
  }
}

void gateOpen(Gate &g) {
  gateWrite(g, true);
  g.state = G_OPEN;
  g.holdMs = GATE_HOLD_MS;
}

// Hapje me dorë (admini): rri hapur FORCE_HOLD_MS edhe pa veturë para sensorit.
void gateForceOpen(Gate &g, uint32_t now) {
  if (g.state == G_CLOSED) gateWrite(g, true);
  g.state = G_HOLD;
  g.holdSince = now;
  g.holdMs = FORCE_HOLD_MS;
}

// Mbyllje me dorë: barriera kthehet në punën automatike.
void gateForceClose(Gate &g) {
  if (g.state != G_CLOSED) gateWrite(g, false);
  g.state = G_CLOSED;
  g.episode = false;
}

// Gjendjet "e hapur": mbyll barrierën pasi vetura të ketë kaluar.
void stepOpenStates(Gate &g, uint32_t now) {
  if (g.state == G_OPEN) {
    if (!g.present) { g.state = G_HOLD; g.holdSince = now; }
  } else if (g.state == G_HOLD) {
    if (g.present) g.state = G_OPEN;
    else if (now - g.holdSince >= g.holdMs) {
      gateWrite(g, false);
      g.state = G_CLOSED;
    }
  }
}

// ---------- HYRJA ----------
void noteEntry(uint32_t now) {
  entrantPrune(now);
  sendGate(F("entry"), 0);
  const bool anyFree = countOccupied() < N_SPOTS;
  const uint8_t s = suggestSpot(nEntrants, now);
  entrantPush(now);
  if (s)            lcdShow(PSTR("Mir" E_ " se vini!"), PSTR("Parko te: P%u"), 4000, 1, s, 0);
  else if (anyFree) lcdShow(PSTR("Mir" E_ " se vini!"), PSTR("Vet" E_ "m rezervime"), 4000, 1, 0, 0);
  else              lcdShow(PSTR("PLOT! S'ka vend"), PSTR("Ju lutem prisni"), 3000, 1, 0, 0);
}

void stepEntry(uint32_t now) {
  Gate &g = gateIn;
  trackEpisode(g, now);
  if (g.state != G_CLOSED) {
    // Barriera është e hapur: çdo veturë e re që kalon llogaritet si hyrje
    if (g.episode && !g.counted) { g.counted = true; noteEntry(now); }
    stepOpenStates(g, now);
    return;
  }
  if (!g.episode || g.counted) return;

  if (countOccupied() >= N_SPOTS) {   // parkingu plot → barriera mbetet e mbyllur
    const bool first = (g.notified != 1);
    if (first) { g.notified = 1; sendGate(F("full"), 0); }
    lcdShow(PSTR("PLOT! S'ka vend"), PSTR("Ju lutem prisni"), 1500, first ? 1 : 2, 0, 0);
    return;
  }
  gateOpen(g);
  g.counted = true;
  noteEntry(now);
}

// ---------- DALJA ----------
// A mund të jetë vetura që mbërriti te dalja ajo e këtij vendi? Vetëm nëse
// vendi u lirua para mbërritjes (me pak tolerancë për filtrat e sensorëve).
bool isCandidate(uint8_t idx, uint32_t limit) {
  return (int32_t)(leavers[idx].at - limit) <= 0;
}

int8_t newestCandidate(uint32_t limit) {
  for (int8_t i = nLeavers - 1; i >= 0; i--) if (isCandidate(i, limit)) return i;
  return -1;
}

// Njoftimi i refuzimit: vendi (ose dy vendet) që duhet skanuar / paguar.
void showDenied(const Gate &g, bool first) {
  uint8_t a = 0, b = 0;
  bool unpaid = false;
  for (int8_t i = nLeavers - 1; i >= 0; i--) {
    if (leavers[i].ok || !(g.denyMask & spotBit(leavers[i].spot))) continue;
    if (!a) { a = leavers[i].spot; unpaid = leavers[i].unpaid; }
    else if (!b) b = leavers[i].spot;
  }
  if (!a) return;
  const uint8_t kind = first ? 1 : 2;
  if (unpaid) lcdShow(PSTR("NDAL! PA PAGES" EE), PSTR("Paguaj: vendi P%u"), 1500, kind, a, 0);
  else if (b) lcdShow(PSTR("NDAL! PA QR-KOD"), PSTR("Skano: P%u ose P%u"), 1500, kind, a, b);
  else        lcdShow(PSTR("NDAL! PA QR-KOD"), PSTR("Skano vendin P%u"), 1500, kind, a, 0);
}

// Vetura del: hiqet nga lista dhe barriera hapet (nëse s'është tashmë e hapur).
// idx < 0 = veturë që s'lidhet me asnjë vend (p.sh. hyri dhe s'parkoi fare).
void exitLet(Gate &g, int8_t idx, uint32_t now) {
  uint8_t fromSpot = 0;
  if (idx >= 0) {
    fromSpot = leavers[idx].spot;
    leaverRemove(idx);
  } else {
    entrantPrune(now);
    if (nEntrants) entrantPop();
  }
  g.counted = true;
  g.denyMask = 0;
  g.notified = 0;
  if (g.state == G_CLOSED) gateOpen(g);
  sendGate(F("exit"), fromSpot);
  lcdShow(PSTR("Rrug" E_ " t" E_ " mbar" E_ "!"), PSTR("Mirupafshim!"), 3000, 1, 0, 0);
  spotsChanged = true;
}

void stepExit(uint32_t now) {
  Gate &g = gateOut;
  trackEpisode(g, now);
  if (g.state != G_CLOSED) {
    // Barriera është e hapur (veturë e lejuar ose hapje nga admini): çdo
    // veturë e re që kalon llogaritet si dalje.
    if (g.episode && !g.counted) exitLet(g, newestCandidate(now), now);
    stepOpenStates(g, now);
    return;
  }
  if (!g.episode || g.counted) return;
  if (anySpotLeaving()) return;       // një vend po lirohet tani — prit vendimin e tij

  leaverPrune(now, g.denyMask);
  const uint32_t limit = g.episodeAt + EXIT_GRACE_MS;

  if (!qrEnforced(now)) {             // pa lidhje me webfaqen: dalja e lirë
    exitLet(g, newestCandidate(limit), now);
    return;
  }

  if (g.denyMask) {
    // Kjo veturë u refuzua: hapet sapo njëri nga vendet e saj të skanohet,
    // të paguhet ose ta lejojë admini.
    bool waiting = false;
    for (int8_t i = nLeavers - 1; i >= 0; i--) {
      if (!(g.denyMask & spotBit(leavers[i].spot))) continue;
      if (leavers[i].ok) { exitLet(g, i, now); return; }
      waiting = true;
    }
    if (waiting) { showDenied(g, false); return; }
    g.denyMask = 0;                   // lista ndryshoi → vendos nga e para
  }

  const int8_t c = newestCandidate(limit);
  if (c < 0) {
    // Asnjë vend s'u lirua së fundi: veturë që hyri dhe s'parkoi, ose gjurmimi
    // humbi. Pritet pak që sensorët e vendeve të kenë kohë të reagojnë.
    if (now - g.episodeAt < EXIT_SETTLE_MS) return;
#if EXIT_UNKNOWN_OPEN
    exitLet(g, -1, now);
#else
    const bool first = (g.notified != 1);
    if (first) { g.notified = 1; sendGate(F("denied"), 0); }
    lcdShow(PSTR("NDAL!"), PSTR("Thirr operatorin"), 1500, first ? 1 : 2, 0, 0);
#endif
    return;
  }
  if (leavers[c].ok) { exitLet(g, c, now); return; }

  // Vendi u la PA QR të skanuar (ose me faturë të papaguar) → barriera mbetet
  // e mbyllur. Mbahen mend të gjitha vendet e paverifikuara që mund t'i
  // përkasin kësaj veture: skanimi i cilitdo prej tyre e hap barrierën.
  uint8_t mask = 0;
  for (uint8_t i = 0; i < nLeavers; i++) {
    if (!leavers[i].ok && isCandidate(i, limit)) mask |= spotBit(leavers[i].spot);
  }
  g.denyMask = mask;
  sendGate(leavers[c].unpaid ? F("unpaid") : F("denied"), leavers[c].spot);
  showDenied(g, true);
}

// ============================================================
// KOMANDAT NGA KOMPJUTERI
// ============================================================
// Kthen numrin e vendit (0 … 5) nga "S3", ose NONE kur s'është i vlefshëm.
uint8_t spotArg(const char *line) {
  const uint8_t n = line[1] - '0';
  return (n >= 1 && n <= N_SPOTS && line[2] == '\0') ? n - 1 : NONE;
}

void handleLine(const char *line, uint32_t now) {
  uint8_t i;
  switch (line[0]) {
    case 'S':                         // S<n> — QR-ja e vendit n u pranua
      if ((i = spotArg(line)) == NONE) return;
      onScan(i, now);
      break;
    case 'X':                         // X<n> — QR-ja e vendit n u refuzua (i rezervuar)
      if ((i = spotArg(line)) == NONE) return;
      onRefused(i);
      break;
    case 'P':                         // P<n> — fatura e rezervimit të vendit n u pagua
      if ((i = spotArg(line)) == NONE) return;
      onPaid(i);
      break;
    case 'M':                         // M<6 shifra 0/1> — vendet e verifikuara te serveri
      for (i = 0; i < N_SPOTS && line[1 + i]; i++) {
        if (line[1 + i] == '1' && spot[i].occupied && !spot[i].verified) {
          spot[i].verified = true;
          spot[i].warned = false;
          spot[i].unpaid = false;
          spotsChanged = true;
        }
      }
      break;
    case 'R':                         // R<6 shifra 0…3> — rezervimet tani
      for (i = 0; i < N_SPOTS && line[1 + i]; i++) {
        Spot &p = spot[i];
        const char c = line[1 + i];
        const bool res = (c >= '1' && c <= '3');
        if (res && !p.reserved && !p.occupied) {
          lcdShow(PSTR("Rezervim i ri"), PSTR("Vendi P%u"), 3000, 0, i + 1, 0);
        }
        p.reserved = res;
        // 3 = rezervuesi e skanoi QR-në, por fatura s'është paguar
        const bool due = (c == '3') && p.occupied && !p.verified;
        if (due && !p.unpaid) {
          lcdShow(PSTR("P%u: pa pages" E_), PSTR("Paguaj fatur" E_ "n"), 4000, 1, i + 1, 0);
        }
        p.unpaid = due;
      }
      break;
    case 'O':                         // admini: hap daljen, lejo veturat në pritje
      for (i = 0; i < nLeavers; i++) leavers[i].ok = true;
      gateForceOpen(gateOut, now);
      lcdShow(PSTR("Dalja u hap"), PSTR("nga admini"), 2500, 1, 0, 0);
      break;
    case 'I':                         // admini: hap hyrjen
      gateForceOpen(gateIn, now);
      lcdShow(PSTR("Hyrja u hap"), PSTR("nga admini"), 2500, 1, 0, 0);
      break;
    case 'C':                         // mbyll të dyja barrierat
      gateForceClose(gateIn);
      gateForceClose(gateOut);
      break;
    case '?':                         // kush je? → "hello"
      sendHello();
      break;
    case 'H':                         // vetëm "rrahje zemre"
      break;
    default:
      return;                         // rresht i panjohur — s'llogaritet si lidhje
  }
  linkSeen = true;
  lastLinkMs = now;
}

void readLink(uint32_t now) {
  if (!usbMode) return;
  while (Serial.available()) {
    const char c = Serial.read();
    if (c == '\n' || c == '\r') {
      if (rxLen) { rxBuf[rxLen] = '\0'; handleLine(rxBuf, now); }
      rxLen = 0;
    } else if (rxLen < sizeof(rxBuf) - 1) {
      rxBuf[rxLen++] = c;
    } else {
      rxLen = 0;                      // rresht tepër i gjatë → hidhet
    }
  }
}

// ============================================================
// NISJA
// ============================================================
#if PIN_MODE == 0
// A është sensori i hyrjes i lidhur në D0 (Trig) / D1 (Echo), si në foto?
// Echo i një HC-SR04 rri POSHTË në qetësi dhe ngrihet menjëherë pas impulsit
// Trig; një pin D1 i lirë (lidhja USB) rri LART nga rezistenca e brendshme.
// Prova bëhet PARA se të ndizet komunikimi serial.
bool entryOnD0D1() {
  pinMode(1, INPUT_PULLUP);
  pinMode(0, OUTPUT);
  digitalWrite(0, LOW);
  uint8_t hits = 0;
  for (uint8_t k = 0; k < 4; k++) {
    uint32_t t0 = micros();
    while (digitalRead(1) && (micros() - t0 < ECHO_SETTLE_US)) { }
    if (!digitalRead(1)) {            // diçka e mban linjën poshtë → provo impulsin
      digitalWrite(0, HIGH);
      delayMicroseconds(12);
      digitalWrite(0, LOW);
      t0 = micros();
      while (micros() - t0 < 3000UL) {
        if (digitalRead(1)) { hits++; break; }
      }
    }
    delay(45);
  }
  pinMode(0, INPUT);                  // lirohet për USB-në (nëse s'u gjet sensor)
  pinMode(1, INPUT);
  return hits >= 3;
}
#endif

void setupGate(Gate &g, uint8_t pin, uint8_t sensor, uint8_t closedDeg, uint8_t openDeg, bool isEntry) {
  g.sensor = sensor;
  g.closedDeg = closedDeg;
  g.openDeg = openDeg;
  g.pos = g.target = closedDeg;
  g.isEntry = isEntry;
  g.state = G_CLOSED;
  g.present = false;
  g.candPending = false;
  g.candSince = 0;
  g.holdSince = 0;
  g.holdMs = GATE_HOLD_MS;
  g.episode = false;
  g.counted = false;
  g.episodeAt = 0;
  g.denyMask = 0;
  g.notified = 0;
  g.servo.attach(pin);
  g.servo.write(closedDeg);           // nis e mbyllur — gjendje e njohur
}

void setup() {
  wdt_disable();

#if PIN_MODE == 1
  usbMode = true;
#elif PIN_MODE == 2
  usbMode = false;
#else
  usbMode = !entryOnD0D1();
#endif
  if (usbMode) Serial.begin(115200);

  const uint8_t *trigTab = usbMode ? USB_TRIG : FOTO_TRIG;
  const uint8_t *echoTab = usbMode ? USB_ECHO : FOTO_ECHO;
  for (uint8_t i = 0; i < N_SENS; i++) {
    trigPin[i] = pgm_read_byte(trigTab + i);
    const uint8_t echo = pgm_read_byte(echoTab + i);
    pinMode(trigPin[i], OUTPUT);
    digitalWrite(trigPin[i], LOW);
    // Rezistenca e brendshme: një tel Echo i shkëputur lexohet "lart" dhe
    // sensori raportohet si i prishur (jo si vend bosh).
    pinMode(echo, INPUT_PULLUP);
    echoReg[i] = portInputRegister(digitalPinToPort(echo));
    echoBit[i] = digitalPinToBitMask(echo);
    sens[i].hist[0] = sens[i].hist[1] = sens[i].hist[2] = MM_OUT;
    sens[i].hi = 0;
    sens[i].faults = 0;
    sens[i].mm = MM_OUT;
    sens[i].ok = true;
  }
  if (usbMode) { shotTab = SHOTS_USB;  nShots = sizeof(SHOTS_USB) / sizeof(SHOTS_USB[0]); }
  else         { shotTab = SHOTS_FOTO; nShots = sizeof(SHOTS_FOTO) / sizeof(SHOTS_FOTO[0]); }
  memset(spot, 0, sizeof(spot));

  setupGate(gateIn, SERVO_IN_PIN, S_IN, IN_CLOSED_DEG, IN_OPEN_DEG, true);
  setupGate(gateOut, SERVO_OUT_PIN, S_OUT, OUT_CLOSED_DEG, OUT_OPEN_DEG, false);

  memset(lcdShadow, 0, sizeof(lcdShadow));
  if (lcd.begin(LCD_ADDR)) {
    lcdLoad();
    lcdPut(0, "  AUTOPARKING");
    lcdPut(1, "Parkimi 1   v3.0");
  }

  // Vetë-testimi: disa rrathë matjesh. Sensorët që s'përgjigjen dalin "jo OK";
  // vendet ku ka tashmë veturë njihen menjëherë, pa njoftime.
  for (uint8_t round = 0; round < 6; round++) {
    for (uint8_t k = 0; k < nShots; k++) {
      shootStep(k);
      delay(SHOT_GAP_MS);
    }
  }
  uint8_t good = 0;
  for (uint8_t i = 0; i < N_SENS; i++) if (sens[i].ok) good++;
  for (uint8_t i = 0; i < N_SPOTS; i++) spot[i].occupied = sens[i].ok && sens[i].mm <= OCC_ON_MM;
  delay(700);                         // ekrani i nisjes mbetet i lexueshëm

  if (good == N_SENS) {
    lcdShow(usbMode ? PSTR("Pinet: USB + QR") : PSTR("Pinet si n" E_ " foto"),
            usbMode ? PSTR("Sensor" E_ "t: %u/%u OK") : PSTR("Pa USB: pa QR"), 2500, 1, good, N_SENS);
  } else {
    lcdShow(PSTR("Sensor" E_ "t: %u/%u"), PSTR("Kontrollo telat"), 3500, 1, good, N_SENS);
  }

  sendHello();
  wdt_enable(WDTO_4S);                // nëse programi ngec, Arduino riniset vetë
}

// ============================================================
// CIKLI
// ============================================================
void loop() {
  static uint8_t shot = 0;
  wdt_reset();

  shootStep(shot);
  shot = (shot + 1) % nShots;

  const uint32_t now = millis();
  readLink(now);
  updateSpots(now);
  updatePresence(gateIn, now, IN_DEBOUNCE_MS);
  updatePresence(gateOut, now, OUT_DEBOUNCE_MS);
  stepEntry(now);
  stepExit(now);
  servoStep(gateIn);
  servoStep(gateOut);

  if (now - lastLcdMs >= LCD_REFRESH_MS) {
    lastLcdMs = now;
    if (!lcd.ok() && (now - lastLcdTryMs >= LCD_RETRY_MS)) {
      lastLcdTryMs = now;
      if (lcd.alive()) lcdLoad();     // LCD-ja u rikthye → rivizato gjithçka
    }
    renderLcd(now);
  }
  if (spotsChanged || (now - lastTxMs >= STATUS_EVERY_MS)) {
    spotsChanged = false;
    lastTxMs = now;
    sendStatus();
  }
  delay(SHOT_GAP_MS);
}

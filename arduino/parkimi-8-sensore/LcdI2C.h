/*
 * LcdI2C.h — drejtues i vogël për LCD 16×2 (HD44780) me modul I2C PCF8574.
 *
 * Është pjesë e skicës "parkimi-8-sensore": NUK duhet instaluar asnjë
 * bibliotekë shtesë për LCD-në (mjaftojnë Wire dhe Servo, që vijnë me
 * Arduino IDE).
 *
 *   - E gjen vetë adresën I2C të modulit (0x27, 0x3F ose çdo adresë tjetër
 *     e PCF8574 / PCF8574A) — s'ka nevojë të ndryshohet kodi sipas modulit.
 *   - Nëse LCD-ja shkëputet, programi NUK ngec: shkrimet anashkalohen dhe
 *     lidhja provohet sërish herë pas here (shih "alive()").
 *
 * Lidhja e modulit (standardi i moduleve PCF8574 "backpack"):
 *   P0 = RS · P1 = RW · P2 = EN · P3 = drita e pasme · P4…P7 = D4…D7
 */
#ifndef LCD_I2C_H
#define LCD_I2C_H

#include <Arduino.h>
#include <Wire.h>

class LcdI2C {
 public:
  // addr = 0 → gjeje vetë adresën. Kthen true kur LCD-ja u gjet dhe u nis.
  bool begin(uint8_t addr = 0) {
    if (!_wire) {
      Wire.begin();
#if defined(WIRE_HAS_TIMEOUT)
      Wire.setWireTimeout(25000UL, true);   // autobusi I2C s'e bllokon dot programin
#endif
      _wire = true;
    }
    _fixed = addr;
    return start(true);
  }

  bool ok() const { return _ok; }
  uint8_t address() const { return _addr; }

  // Thirret herë pas here: kur LCD-ja mungon, provon ta nisë sërish.
  // Kthen true pikërisht në çastin kur lidhja u rikthye (ekrani duhet
  // rivizatuar dhe shkronjat e personalizuara duhen ngarkuar prapë).
  bool alive() {
    if (_ok) return false;
    return start(false);
  }

  void clear() { command(0x01); delayMicroseconds(2000); }

  void setCursor(uint8_t col, uint8_t row) { command(0x80 | (col + (row ? 0x40 : 0x00))); }

  void write(uint8_t ch) { send(ch, RS); }

  // Shkronjë e personalizuar (slot 0…7) nga një tabelë 8 bajtësh në PROGMEM.
  void createChar_P(uint8_t slot, const uint8_t *rows) {
    command(0x40 | ((slot & 7) << 3));
    for (uint8_t i = 0; i < 8; i++) send(pgm_read_byte(rows + i), RS);
    command(0x80);
  }

 private:
  static const uint8_t RS = 0x01, EN = 0x04, BL = 0x08;

  uint8_t _addr = 0, _fixed = 0, _last = 0;
  bool _ok = false, _wire = false;

  static bool probe(uint8_t a) {
    Wire.beginTransmission(a);
    return Wire.endTransmission() == 0;
  }

  // full = kërkim i plotë (vetëm në nisje); përndryshe vetëm adresat e
  // zakonshme, që një autobus i bllokuar të mos e ngadalësojë programin.
  static uint8_t find(bool full) {
    if (probe(0x27)) return 0x27;                       // PCF8574  (më e shpeshta)
    if (probe(0x3F)) return 0x3F;                       // PCF8574A (më e shpeshta)
    if (!full) return 0;
    for (uint8_t a = 0x20; a < 0x27; a++) if (probe(a)) return a;
    for (uint8_t a = 0x38; a < 0x3F; a++) if (probe(a)) return a;
    return 0;
  }

  // Nis kontrolluesin HD44780 në mënyrën 4-bitëshe (sekuenca e fletës teknike).
  bool start(bool full) {
    if (_fixed) _addr = probe(_fixed) ? _fixed : 0;
    else if (_last && probe(_last)) _addr = _last;
    else _addr = find(full);
    _ok = _addr != 0;
    if (!_ok) return false;
    _last = _addr;
    raw(0);                       // të gjitha linjat poshtë, drita ndezur
    delay(50);                    // LCD-ja kërkon > 40 ms pas ushqimit
    nibble(0x30); delayMicroseconds(4500);
    nibble(0x30); delayMicroseconds(4500);
    nibble(0x30); delayMicroseconds(200);
    nibble(0x20);                 // kalimi në 4 bit
    command(0x28);                // 2 rreshta, shkronja 5×8
    command(0x08);                // ekrani fikur
    clear();
    command(0x06);                // kursori ecën djathtas
    command(0x0C);                // ekrani ndezur, pa kursor
    return _ok;
  }

  void command(uint8_t value) { send(value, 0); }

  // Një bajt = dy gjysmë-bajtë; secili me impuls EN, në një transmetim të vetëm.
  void send(uint8_t value, uint8_t mode) {
    if (!_ok) return;
    const uint8_t hi = (value & 0xF0) | mode | BL;
    const uint8_t lo = ((value << 4) & 0xF0) | mode | BL;
    Wire.beginTransmission(_addr);
    Wire.write(hi); Wire.write(hi | EN); Wire.write(hi);
    Wire.write(lo); Wire.write(lo | EN); Wire.write(lo);
    if (Wire.endTransmission() != 0) _ok = false;       // LCD-ja u shkëput
  }

  void nibble(uint8_t value) {
    if (!_ok) return;
    const uint8_t d = (value & 0xF0) | BL;
    Wire.beginTransmission(_addr);
    Wire.write(d); Wire.write(d | EN); Wire.write(d);
    if (Wire.endTransmission() != 0) _ok = false;
  }

  void raw(uint8_t value) {
    Wire.beginTransmission(_addr);
    Wire.write(value | BL);
    if (Wire.endTransmission() != 0) _ok = false;
  }
};

#endif

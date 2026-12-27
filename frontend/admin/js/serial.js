"use strict";

/* ============================================================
   Ura e Arduino-s (Web Serial) + modaliteti demo.

   Firmware: arduino/parkimi-8-sensore, versioni 3 (115200 baud).
   Ura punon në të dy drejtimet:

   Arduino → webfaqe (JSON, një rresht = një mesazh)
     {"t":"hello","fw":"parkimi-8-sensore","v":3,"pins":"usb","lcd":39}
     {"t":"spots","d":[{"s":1,"cm":4.2,"ok":1,"o":1,"v":0},…],
      "g":[{"cm":30,"ok":1,"p":0},{"cm":30,"ok":1,"p":0}],"q":[0,1]}
         d = 6 vendet · g = sensori i hyrjes dhe i daljes (p = veturë para
         barrierës) · q = [vetura të hyra pa parkuar ende, vetura drejt daljes]
     {"t":"gate","e":"entry"|"exit"|"denied"|"unpaid"|"full","s":3}
     {"t":"barrier","g":"in"|"out","s":"open"|"closed"}

   webfaqe → Arduino (tekst)
     S3        QR-kodi i vendit A-P3 u skanua dhe u pranua
     X3        QR-kodi i vendit A-P3 u skanua por u REFUZUA: vendi është i
               rezervuar nga dikush tjetër → LCD "P3 I REZERVUAR / Ndërro vendin!"
     M101000   cilat vende janë të verifikuara (dërgohet çdo pak sekonda —
               shërben edhe si "rrahje zemre" që Arduino ta dijë se ka lidhje)
     R012030   rezervimet: 0 = jo · 1 = i rezervuar, faturë e paguar ·
               2 = i rezervuar, faturë e papaguar · 3 = rezervuesi është në
               vend, por fatura s'është paguar
     P3        fatura e rezervimit të vendit A-P3 u pagua
     O / I     admini hap barrierën e daljes / hyrjes
     C         mbyll të dyja barrierat

   Kështu Arduino e di cilat vetura e kanë skanuar QR-kodin e vendit dhe
   barriera e daljes NUK hapet për ato që s'e kanë skanuar.

   Demo: matje të simuluara VETËM për prezantim — shënohet qartë në UI
   dhe kurrë nuk paraqitet si lexim real harduerik.
   ============================================================ */

const SerialBridge = (() => {
  const NUM_SPOTS = 6;        // A-P1 … A-P6
  const BAUD = 115200;
  const MASK_EVERY_MS = 4000; // sinkronizimi i verifikimeve + rrahja e zemrës
  const FW_MIN = 3;           // versioni i firmware-it që i njeh komandat X dhe R 0–3

  const state = {
    port: null, reader: null, writer: null, reading: false,
    maskTimer: null,
    demoTimer: null, demoPhase: 0,
    onLog: () => {}, onStatus: () => {}, onDiag: () => {},
    pushedSig: {},              // dedupe: dërgo vetëm kur ndryshon vlera
    lastFullPush: 0,
    gates: { in: "closed", out: "closed" },
    lastBarrier: null,
    firmware: null,             // teksti për UI, p.sh. "parkimi-8-sensore v3"
    fw: null,                   // { name, version, pins, lcd }
    diag: null,                 // matja e fundit e plotë (8 sensorë) për faqen e adminit
    lastRes: null,
    lastLogSig: "",
  };

  const supported = () => "serial" in navigator;
  const isConnected = () => !!state.port;
  const isDemo = () => !!state.demoTimer;

  // Hook global (shiriti i sipërm tregon "DEMO") — i veçantë nga onStatus i
  // faqes së adminit, që rifreskimet e faqes të mos e mbishkruajnë.
  let onModeChange = () => {};
  function notifyMode() { state.onStatus(); try { onModeChange(); } catch { /* ignorohet */ } }

  /* ---------- Arduino → backend ---------- */

  // Dërgon matjet te backend-i. Kur firmware-i jep gjendjen e filtruar ("o"),
  // ajo dërgohet si status i qartë — serveri dhe LCD-ja tregojnë të njëjtën gjë.
  // Çdo 10 s dërgohen TË GJITHA (anashkalohet dedupe), që serveri të dijë se
  // Arduino është gjallë edhe kur asgjë s'ndryshon.
  async function push(readings) {
    const key = API.store.bridgeKey;
    if (!key) { state.onLog("Mungon çelësi API i urës — vendose te fusha më poshtë", "err"); return; }
    if (Date.now() - state.lastFullPush > 10_000) {
      state.pushedSig = {};
      state.lastFullPush = Date.now();
    }
    const list = [];
    for (const r of readings) {
      const sig = `${r.status || ""}:${r.cm == null ? "x" : Math.round(r.cm * 10)}`;
      if (state.pushedSig[r.key] === sig) continue;
      state.pushedSig[r.key] = sig;
      const item = { key: r.key, cm: r.cm, sensor_ok: r.ok };
      if (r.status) item.status = r.status;
      list.push(item);
    }
    if (!list.length) return;
    try {
      await API.pushSensor(list, key);
    } catch (e) {
      state.onLog(`Serveri refuzoi matjet: ${e.message}`, "err");
    }
  }

  async function forwardGate(type, details) {
    const key = API.store.bridgeKey;
    if (!key) return;
    try { await API.bridgeEvent(type, key, details); }
    catch (e) { state.onLog(`Ngjarja e barrierës dështoi: ${e.message}`, "err"); }
  }

  // Çdo barrierë raportohet veç e veç (gate: "in" = hyrja, "out" = dalja) —
  // harta e Parking 1 i lëviz të dy krahët si në maketë.
  async function forwardBarrier(gate, status) {
    if (state.gates[gate] === status && state.lastBarrier) return;
    state.gates[gate] = status;
    state.lastBarrier = `${state.gates.in}|${state.gates.out}`;
    const key = API.store.bridgeKey;
    if (!key) return;
    const reason = `${gate === "in" ? "Hyrja" : "Dalja"} — Arduino`;
    try { await API.bridgeBarrier(status, key, reason, gate); }
    catch (e) { state.onLog(`Barriera dështoi: ${e.message}`, "err"); }
  }

  const GATE_LOG = {
    entry: () => "Hyrja: veturë hyri — barriera u hap",
    exit: (s) => `Dalja: veturë doli${s ? ` (nga A-P${s})` : ""}`,
    denied: (s) => s
      ? `Dalja u REFUZUA: A-P${s} pa QR të skanuar — barriera mbetet e mbyllur`
      : "Dalja u REFUZUA: veturë që s'lidhet me asnjë vend — barriera mbetet e mbyllur",
    unpaid: (s) => `Dalja u REFUZUA: rezervimi i A-P${s} ka faturë të papaguar — barriera mbetet e mbyllur`,
    full: () => "Hyrja u refuzua: parkingu plot",
  };

  const cmOf = (x) => (x && x.ok && typeof x.cm === "number" && x.cm >= 0 ? x.cm : null);

  function ingestJson(line) {
    let msg;
    try { msg = JSON.parse(line); } catch { return false; }
    if (!msg || typeof msg.t !== "string") return false;

    if (msg.t === "hello") {
      const version = Number.isInteger(msg.v) ? msg.v : 0;
      state.fw = {
        name: String(msg.fw || "i panjohur").slice(0, 40),
        version,
        pins: typeof msg.pins === "string" ? msg.pins.slice(0, 12) : null,
        lcd: Number.isInteger(msg.lcd) ? msg.lcd : null,
      };
      state.firmware = state.fw.name + (version ? ` v${version}` : "");
      state.onLog(`Arduino u nis (firmware: ${state.firmware})`, "ok");
      if (version < FW_MIN) {
        state.onLog(`Firmware i vjetër — ngarko versionin ${FW_MIN} nga dosja arduino/parkimi-8-sensore, përndryshe rregullat e vendeve të rezervuara s'zbatohen në maketë`, "err");
      }
      if (state.fw.lcd === 0) {
        state.onLog("LCD-ja s'u gjet (I2C) — kontrollo telat SDA → A4, SCL → A5 dhe ushqimin", "err");
      }
      notifyMode();
      syncMask(); // pas rinisjes Arduino i ka harruar verifikimet
      return true;
    }
    if (msg.t === "spots" && Array.isArray(msg.d)) {
      const readings = msg.d
        .filter((x) => Number.isInteger(x.s) && x.s >= 1 && x.s <= NUM_SPOTS)
        .map((x) => {
          const ok = !!x.ok;
          const hasState = x.o === 0 || x.o === 1;
          return {
            key: `A-P${x.s}`,
            cm: cmOf(x),
            ok,
            status: !ok ? "unknown" : hasState ? (x.o ? "occupied" : "free") : null,
            verified: !!x.v,
          };
        });
      // Sensorët e barrierave (firmware v3) — vetëm për diagnostikë
      const gates = Array.isArray(msg.g)
        ? msg.g.slice(0, 2).map((x) => ({ cm: cmOf(x), ok: !!(x && x.ok), present: !!(x && x.p) }))
        : null;
      const moving = Array.isArray(msg.q) ? { in: Number(msg.q[0]) || 0, out: Number(msg.q[1]) || 0 } : null;
      if (readings.length) {
        state.diag = { readings, gates, moving, at: Date.now() };
        try { state.onDiag(state.diag); } catch { /* faqja u mbyll */ }
        let text = readings.map((r) => {
          const mark = r.status === "occupied" ? (r.verified ? "■✓" : "■?") : r.status === "free" ? "□" : "×";
          return `P${r.key.slice(3)}${mark}${r.cm == null ? "" : " " + r.cm.toFixed(1)}`;
        }).join("  ");
        if (gates && gates.length === 2) {
          const g = (name, x) => `${name}${!x.ok ? "×" : x.present ? "●" : "○"}`;
          text += `  |  ${g("Hyrja", gates[0])} ${g("Dalja", gates[1])}`;
        }
        const allOk = readings.every((r) => r.ok) && (!gates || gates.every((x) => x.ok));
        // Log-u s'mbushet me rreshta të njëjtë: shkruhet vetëm kur diçka ndryshon
        const sig = text.replace(/ \d+\.\d/g, "");
        if (sig !== state.lastLogSig) {
          state.lastLogSig = sig;
          state.onLog(text, allOk ? "ok" : "err");
        }
        push(readings);
      }
      return true;
    }
    if (msg.t === "gate" && GATE_LOG[msg.e]) {
      const s = Number.isInteger(msg.s) && msg.s >= 1 && msg.s <= NUM_SPOTS ? msg.s : 0;
      state.onLog(GATE_LOG[msg.e](s), ["denied", "unpaid", "full"].includes(msg.e) ? "err" : "ok");
      // "unpaid" ruhet te serveri si refuzim ("denied") me arsyen te detajet
      if (msg.e === "unpaid") forwardGate("denied", `A-P${s || "?"} · faturë e papaguar`);
      else forwardGate(msg.e, s ? `A-P${s}` : undefined);
      return true;
    }
    if (msg.t === "barrier" && (msg.s === "open" || msg.s === "closed")) {
      const gate = msg.g === "out" ? "out" : "in";
      state.onLog(`Barriera e ${gate === "in" ? "hyrjes" : "daljes"}: ${msg.s === "open" ? "u hap" : "u mbyll"}`, "ok");
      forwardBarrier(gate, msg.s);
      return true;
    }
    return true; // JSON i vlefshëm por tip i panjohur
  }

  function ingestLine(line) {
    if (line.startsWith("{")) ingestJson(line);
  }

  /* ---------- webfaqe → Arduino ---------- */

  async function send(cmd) {
    if (!state.writer) return false;
    try {
      await state.writer.write(new TextEncoder().encode(cmd + "\n"));
      return true;
    } catch (e) {
      state.onLog(`Dërgimi te Arduino dështoi: ${e.message}`, "err");
      return false;
    }
  }

  // Maskat nga serveri (burimi i së vërtetës):
  //   "M101000" — vendet e verifikuara me QR
  //   "R012030" — rezervimet e 6 vendeve (shfaqen me "R" në LCD):
  //               1 = i rezervuar, fatura e paguar · 2 = i rezervuar, fatura e
  //               PAPAGUAR · 3 = rezervuesi e skanoi QR-në dhe është në vend,
  //               por fatura s'është paguar (barriera e daljes s'hapet)
  //   Te maketa vetura në një vend të rezervuar NUK njihet vetë: verifikohet
  //   vetëm kur rezervuesi e skanon QR-kodin e vendit.
  function masksFrom(st, now = Date.now()) {
    let mask = "", res = "";
    for (let n = 1; n <= NUM_SPOTS; n++) {
      const key = `A-P${n}`;
      const sp = (st.spots && st.spots[key]) || {};
      mask += sp.verified ? "1" : "0";
      const r = (st.res || []).find((x) => x.key === key && (!x.start || x.start <= now));
      res += r ? (r.paid === false ? "2" : "1") : sp.due ? "3" : "0";
    }
    return { mask, res };
  }

  async function syncMask() {
    if (!state.writer) return;
    try {
      const { mask, res } = masksFrom(await API.state());
      await send("M" + mask);
      await send("R" + res);
      if (res !== state.lastRes) {
        state.lastRes = res;
        if (/[123]/.test(res)) {
          const notes = [];
          if (res.includes("2")) notes.push("2 = faturë e papaguar");
          if (res.includes("3")) notes.push("3 = rezervuesi në vend, pa pagesë");
          state.onLog(`→ Arduino: rezervimet (R${res}${notes.length ? " · " + notes.join(" · ") : ""})`, "ok");
        }
      }
    } catch { /* serveri s'u arrit — Arduino e sheh si "pa lidhje" pas pak */ }
  }

  // Thirret nga main.js për çdo ngjarje SSE që i intereson urës.
  function onServerEvent(type, data) {
    if (!state.writer || !data) return;
    const spotNo = (key) => {
      const m = typeof key === "string" && key.match(/^A-P([1-6])$/);
      return m ? m[1] : null;
    };
    if (type === "qr_scan") {
      const n = spotNo(data.key);
      if (n) {
        send("S" + n);
        state.onLog(`→ Arduino: QR i vendit ${data.key} u skanua (S${n})`, "ok");
      }
    }
    // Dikush skanoi QR-në e një vendi të rezervuar nga tjetërkush → LCD-ja i
    // thotë të ndërrojë vend; vetura NUK verifikohet.
    if (type === "qr_denied") {
      const n = spotNo(data.key);
      if (n) {
        send("X" + n);
        state.onLog(`→ Arduino: skanimi i ${data.key} u refuzua — vend i rezervuar (X${n})`, "err");
      }
    }
    // Rezervim i ri / i anuluar / i aktivizuar / i paguar te maketa → LCD-ja
    // përditësohet menjëherë
    if (type === "reservation" && (typeof data.key !== "string" || data.key.startsWith("A-"))) {
      const n = data.action === "paid" ? spotNo(data.key) : null;
      if (n) {
        // Pagesa e faturës → barriera e daljes lejohet për atë vend
        send("P" + n);
        state.onLog(`→ Arduino: fatura e vendit ${data.key} u pagua (P${n})`, "ok");
      }
      syncMask();
    }
    if (type === "barrier_update" && data.source === "admin") {
      if (data.status === "open") { send("O"); send("I"); state.onLog("→ Arduino: admini hapi barrierat (O, I)", "ok"); }
      if (data.status === "closed") { send("C"); state.onLog("→ Arduino: admini mbylli barrierat (C)", "ok"); }
    }
  }

  /* ---------- Lidhja ---------- */

  async function connect() {
    if (!supported()) throw new Error("Web Serial s'mbështetet — përdor Chrome ose Edge në desktop");
    state.port = await navigator.serial.requestPort();
    await state.port.open({ baudRate: BAUD });
    try { state.writer = state.port.writable.getWriter(); } catch { state.writer = null; }
    state.gates = { in: "closed", out: "closed" };
    state.lastBarrier = null;
    state.lastRes = null;
    state.lastLogSig = "";
    state.fw = null;
    state.firmware = null;
    notifyMode();
    state.onLog(`USB serial u lidh me ${BAUD} baud`, "ok");
    readLoop();
    state.maskTimer = setInterval(syncMask, MASK_EVERY_MS);
    // Arduino riniset kur hapet porta (≈ 2 s). Nëse s'u rinis (p.sh. porta
    // ishte hapur më parë), "?" i kërkon ta dërgojë sërish mesazhin "hello".
    setTimeout(() => { if (!state.fw) send("?"); syncMask(); }, 3000);
    setTimeout(() => {
      if (state.port && !state.fw) {
        state.onLog("Arduino s'u përgjigj. Kontrollo: (1) firmware-i parkimi-8-sensore është ngarkuar, (2) asnjë tel te pinet D0/D1, (3) Serial Monitor i Arduino IDE është i mbyllur.", "err");
      }
    }, 8000);
  }

  async function readLoop() {
    state.reading = true;
    const decoder = new TextDecoderStream();
    state.port.readable.pipeTo(decoder.writable).catch(() => {});
    const reader = decoder.readable.getReader();
    state.reader = reader;
    let buffer = "";
    try {
      while (state.reading) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        let i;
        while ((i = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, i).trim();
          buffer = buffer.slice(i + 1);
          if (line) ingestLine(line);
        }
        if (buffer.length > 4000) buffer = ""; // zhurmë (p.sh. baud i gabuar)
      }
    } catch (e) {
      if (state.reading) state.onLog(`Gabim serial: ${e.message}`, "err");
    } finally {
      try { reader.releaseLock(); } catch { /* ignorohet */ }
      const wasReading = state.reading;
      state.reading = false;
      // Leximi mbaroi (shkëputje e qëllimshme ose kabllo e hequr):
      // Parking 1 shënohet menjëherë OFFLINE — kurrë matje të shpikura.
      markAllOffline("leximi serial u ndërpre");
      if (wasReading) cleanup(); // kablloja u hoq pa shtypur "Shkëput"
    }
  }

  // Shënon të gjithë sensorët e Parking 1 si offline te backend-i.
  async function markAllOffline(reason) {
    state.pushedSig = {};
    state.diag = null;
    try { state.onDiag(null); } catch { /* faqja u mbyll */ }
    const key = API.store.bridgeKey;
    if (!key) return;
    const list = Array.from({ length: NUM_SPOTS }, (_, i) => ({ key: `A-P${i + 1}`, cm: null, sensor_ok: false }));
    try {
      await API.pushSensor(list, key);
      state.onLog(`Parking 1 u shënua OFFLINE (${reason})`, "err");
    } catch { /* serveri e kap vetë me sweeper pas pragut */ }
  }

  async function cleanup() {
    clearInterval(state.maskTimer);
    state.maskTimer = null;
    try { if (state.writer) state.writer.releaseLock(); } catch { /* ignorohet */ }
    state.writer = null;
    try { if (state.port) await state.port.close(); } catch { /* ignorohet */ }
    state.port = null; state.reader = null;
    notifyMode();
  }

  async function disconnect() {
    state.reading = false;
    try { if (state.reader) await state.reader.cancel(); } catch { /* ignorohet */ }
    await cleanup();
    state.onLog("USB serial u shkëput");
  }

  /* ---------- Modaliteti DEMO ----------
     Simulon 6 sensorët e Parking 1. Asnjëherë nuk paraqitet si harduer real:
     shënohet në log, në faqen Arduino dhe me shenjën "DEMO" në shiritin e sipërm. */
  function startDemo() {
    if (state.demoTimer) return;
    state.demoPhase = 0;
    state.onLog("Modaliteti DEMO — matje të simuluara (jo nga hardueri)", "err");
    state.demoTimer = setInterval(() => {
      const t = ++state.demoPhase;
      const readings = [];
      for (let s = 1; s <= NUM_SPOTS; s++) {
        // valë të ngadalta e të ndryshme për çdo vend: disa kalojnë pragun 3 cm
        const cm = +(4.5 + 3.2 * Math.sin(t / (9 + s * 2.3) + s * 1.3)).toFixed(1);
        readings.push({ key: `A-P${s}`, cm: Math.max(0.5, cm), ok: true });
      }
      state.onLog(`[demo] ${readings.map((r) => `${r.key}:${r.cm}cm`).join(" ")}`, "ok");
      push(readings);
    }, 1800);
    notifyMode();
  }

  function stopDemo() {
    if (!state.demoTimer) return;
    clearInterval(state.demoTimer);
    state.demoTimer = null;
    state.onLog("Demo u ndal");
    notifyMode();
  }

  return {
    supported, isConnected, isDemo, connect, disconnect, startDemo, stopDemo,
    onServerEvent, send, masksFrom,
    get firmware() { return state.firmware; },
    get fw() { return state.fw; },
    get diag() { return state.diag; },
    setHandlers({ onLog, onStatus, onDiag }) {
      if (onLog) state.onLog = onLog;
      if (onStatus) state.onStatus = onStatus;
      state.onDiag = typeof onDiag === "function" ? onDiag : () => {};
    },
    set onModeChange(fn) { onModeChange = typeof fn === "function" ? fn : () => {}; },
  };
})();

// Për testet automatike (Node): logjika e maskave pa shfletues.
if (typeof module !== "undefined" && module.exports) module.exports = { SerialBridge };

"use strict";

/* ============================================================
   Asistenti i parkingut — kupton pyetje të lira shqip dhe anglisht.

   Logjika (sinonimet, gabimet e shtypit, numri i parkingut dhe i katit,
   kodet e vendeve) vjen nga chatbot-i i ParkSmart3D; këtu punon në shfletues
   mbi gjendjen live dhe përgjigjet në gjuhën e faqes.

     Assistant.reply("sa vende te lira ka parkingu 2?") → HTML e përgjigjes
   ============================================================ */
const Assistant = (window.Assistant = (() => {
  const LEXICON = {
    parking: "parking parkingu parkingut parkingun parkingje parkingjet garazh garazhi garage lot",
    space: "vend vendi vende vendin vendet vendparkim spot spots space spaces place",
    free: "lire lira liber lirshem disponueshem bosh free available availability empty vacant",
    occupied: "zene zena nxene okupuar mbushur plot occupied taken full busy",
    reserved: "rezervuar rezervuara reserved booked",
    count: "kapacitet kapaciteti gjithsej total totali statistika statistikat gjendja statusi capacity status statistics",
    rate: "tarife tarifa cmim cmimi kushton kushtojne kosto shtrenjte euro price prices cost costs rate tariff fee much",
    booking: "rezervo rezervoj rezervim rezervimi rezervimin rezervime anuloj reserve reservation book booking cancel",
    payment: "pagese pagesa pagesen paguaj paguhet paguar fature fatura faturen bilete pay payment invoice ticket bill receipt",
    qr: "qr qrcode skano skanoj skanim kod kodi scan scanning code",
    route: "navigim navigo navigoj rruge rruga rrugen drejtim route navigate navigation directions way",
    map: "harte harta harten lista map list 2d 3d",
    floor: "kat kati katin kate katet nivel niveli floor floors level levels",
    car: "veture vetura veturen makine makina makinen kerr kerri car vehicle",
    sensor: "sensor sensori sensoret arduino iot maketa sensors",
    gate: "barriere barriera rampa rampe dalje dalja dal dil barrier gate ramp exit leave",
    lcd: "lcd ekran ekrani screen display",
    hours: "orar orari hapur mbyllet hapet hours opening open",
    nearest: "afert afer afermi rekomando rekomandon nearest closest near best recommend",
    compare: "cili cilin krahaso which compare most",
    drive: "vozit vozitje vozis drive driving",
    lang: "gjuha gjuhe gjuhen anglisht shqip language english albanian",
    hello: "pershendetje tungjatjeta tung miredita ckemi hello hi hey",
    help: "ndihme ndihma help",
  };
  for (const k in LEXICON) LEXICON[k] = LEXICON[k].split(" ");
  const NUMBERS = { nje: 1, pare: 1, dy: 2, dyte: 2, tre: 3, trete: 3, kater: 4, katert: 4, one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4 };

  const normalize = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[–−‑]/g, "-");

  // Distanca e redaktimit; ndërrimi i dy shkronjave fqinje numërohet një gabim.
  function distance(a, b) {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 0; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[a.length][b.length];
  }
  const close = (word, alias) => {
    if (alias.length < 5 || word.length < 4 || word[0] !== alias[0]) return false;
    const max = alias.length >= 8 ? 2 : 1;
    return Math.abs(word.length - alias.length) <= max && distance(word, alias) <= max;
  };

  function understand(question) {
    const text = normalize(question);
    const words = text.split(/[^a-z0-9-]+/).filter(Boolean);
    const intents = new Set();
    for (const w of words) {
      const exact = Object.keys(LEXICON).filter((k) => LEXICON[k].includes(w));
      // Gabimet e shtypit kontrollohen vetëm kur fjala s'njihet
      (exact.length ? exact : Object.keys(LEXICON).filter((k) => LEXICON[k].some((a) => close(w, a)))).forEach((k) => intents.add(k));
    }
    const num = (w) => (/^\d{1,3}$/.test(w || "") ? +w : NUMBERS[w] ?? null);
    const lots = new Set();
    let floor = null;
    words.forEach((w, i) => {
      const next = num(["i", "e"].includes(words[i + 1]) ? words[i + 2] : words[i + 1]);
      const glued = w.match(/^(?:p|parking|parkingu)-?([1-9])$/);
      if (glued) lots.add(+glued[1]);
      else if (LEXICON.parking.includes(w) && next !== null) lots.add(next);
      else if (LEXICON.floor.includes(w)) {
        if (next !== null) floor = next;
        else if (num(words[i - 1]) !== null) floor = num(words[i - 1]);
      }
    });
    // Kodet: "B-P12", "BP12", "b12"
    const spots = [...text.matchAll(/\b([a-d])-?p?-?(\d{1,3})\b/g)].map((m) => `${m[1].toUpperCase()}-P${+m[2]}`);
    const hours = text.match(/(\d+(?:[.,]\d+)?)\s*(?:ore|h|hours?)\b/);
    return { text, words, has: (...k) => k.some((x) => intents.has(x)), empty: !intents.size, lots: [...lots], floor, spots, hours: hours ? parseFloat(hours[1].replace(",", ".")) : 0 };
  }

  const count = (keys) => {
    const c = { total: keys.length, free: 0, occupied: 0, reserved: 0, unknown: 0 };
    for (const k of keys) c[Data.displayStatus(k)]++;
    return c;
  };

  function reply(question) {
    const q = understand(question);
    const en = I18n.lang === "en";
    const L = (sq, eng) => (en ? eng : sq);
    const all = Object.values(LOTS);
    const b = (x) => `<b>${UI.esc(x)}</b>`;
    const link = (href, sq, eng) => `<a href="${href}">${L(sq, eng)} →</a>`;
    const hour = UI.money(UI.tariff.rate_cents), open = UI.money(UI.tariff.open_cents);
    const summary = (lot, floor = null) => {
      const c = count(ParkGeo.keys(lot.id, floor === null ? null : floor - 1));
      const name = lot.name + (floor === null ? "" : L(`, kati ${floor}`, `, floor ${floor}`));
      if (c.unknown === c.total) return L(`${b(name)}: pa sinjal nga sensorët.`, `${b(name)}: no signal from the sensors.`);
      return L(`${b(name)}: ${b(c.free)} të lira nga ${c.total} (${c.occupied} të zëna, ${c.reserved} të rezervuara).`,
        `${b(name)}: ${b(c.free)} free out of ${c.total} (${c.occupied} occupied, ${c.reserved} reserved).`);
    };

    // 1 · Parkingje ose vende të përmendura që nuk ekzistojnë
    const wrong = q.lots.find((n) => !all.some((l) => l.n === n));
    if (wrong !== undefined) return L(`S'ka Parking ${wrong}. Parkingjet janë 1, 2, 3 dhe 4.`, `There is no Parking ${wrong}. The car parks are 1, 2, 3 and 4.`);
    const named = all.filter((l) => q.lots.includes(l.n));

    if (q.spots.length) {
      const state = { free: L("i lirë", "free"), occupied: L("i zënë", "occupied"), reserved: L("i rezervuar", "reserved"), unknown: L("pa sinjal", "no signal") };
      return q.spots.slice(0, 4).map((key) => {
        const lot = UI.lotOf(key);
        if (!lot || ParkGeo.numOf(key) < 1 || ParkGeo.numOf(key) > ParkGeo.total(lot)) return L(`Vendi ${b(key)} nuk ekziston.`, `Spot ${b(key)} does not exist.`);
        return `${b(key)} (${lot.name}, ${I18n.t(ParkGeo.floorLabel(key))}): ${state[Data.displayStatus(key)]}.`;
      }).join("<br>");
    }
    if (q.has("lang")) return L("Gjuha ndryshohet me butonat SQ | EN lart në faqe.", "Change the language with the SQ | EN buttons at the top of the page.");

    // 2 · Vetura ime
    if (q.has("car") && !q.has("free", "rate", "booking", "gate")) {
      if (!API.identity()) return L(`Shkruaj targën te «Parkimi im» ose te «Gjej veturën» dhe ta tregoj vendin. ${link("#/find", "Gjej veturën", "")}`,
        `Enter your plate under “My parking” or “Find my car” and I will show you the spot. ${link("#/find", "", "Find my car")}`);
      const p = Data.mine.parking[0];
      if (p) return L(`Vetura jote ${b(p.plate)} është te ${b(p.key)} (${UI.lotOf(p.key)?.name}, ${ParkGeo.floorLabel(p.key)}).`,
        `Your car ${b(p.plate)} is at ${b(p.key)} (${UI.lotOf(p.key)?.name}, ${I18n.t(ParkGeo.floorLabel(p.key))}).`) +
        ` ${link(`#/find?key=${encodeURIComponent(p.key)}`, "Më ço atje", "Take me there")}`;
      return L("S'kam të ruajtur asnjë vend për veturën tënde. Ruaje vendin kur të parkosh.", "I have no saved spot for your car. Save the spot when you park.");
    }

    // 3 · Vendi më i afërt në parkingun aktiv (ose në atë që u përmend)
    if (q.has("nearest")) {
      if (named.length === 1 && named[0].id !== Views.lot) return `${summary(named[0])} ${L("Hape atë parking lart për ta parë rrugën.", "Open that car park above to see the route.")}`;
      const best = Views.pickNearest();
      return best
        ? L(`Vendi i lirë më afër hyrjes është ${b(best)}. Rruga u vizatua në hartë.`, `The free spot closest to the entrance is ${b(best)}. The route is drawn on the map.`)
        : L("S'ka vende të lira në këtë parking për momentin.", "There are no free spots in this car park right now.");
    }

    // 4 · Çmimi dhe pagesa
    if (q.has("rate")) {
      if (q.hours > 0 && q.hours <= 168) {
        const cents = Math.ceil(q.hours) * UI.tariffOf((named[0] || LOTS[Views.lot]).id).rate_cents;
        return L(`Rezervimi për ${Math.ceil(q.hours)} orë kushton ${b(UI.money(cents))} (${hour} për orë).`, `A reservation for ${Math.ceil(q.hours)} h costs ${b(UI.money(cents))} (${hour} per hour).`);
      }
      return L(`Rezervimi kushton ${b(hour)} për orë me orar daljeje, ose ${b(open)} fikse pa orar.`, `A reservation costs ${b(hour)} per hour with a set exit time, or a flat ${b(open)} without one.`);
    }
    if (q.has("payment")) return L(`Fatura paguhet online sapo rezervon, ose më vonë me QR-në e saj. Pa pagesë rampa nuk hapet. Pagesat janë demonstruese. ${link("#/qr", "Faturat e mia", "")}`,
      `Pay the invoice online right after you reserve, or later with its QR code. The ramp stays closed until it is paid. Payments are a demo. ${link("#/qr", "", "My invoices")}`);

    // 5 · Barriera, QR, LCD, sensorët
    if (q.has("gate") && !q.has("free")) return L("Te Parking 1 barriera e daljes hapet vetëm kur e ke skanuar QR-kodin e vendit. Te vendet e rezervuara duhet edhe fatura e paguar.",
      "At Parking 1 the exit barrier opens only after you have scanned the QR code of your spot. Reserved spots also need a paid invoice.");
    if (q.has("qr")) return L(`Te Parking 1 çdo vend ka QR-kodin e vet: skanoje kur parkon dhe shtyp «Ruaje». Te Parking 2–4 QR-ja është fatura e rezervimit. ${link("#/qr", "Skano", "")}`,
      `At Parking 1 every spot has its own QR code: scan it when you park and press “Save”. At Parking 2–4 the QR code is your reservation invoice. ${link("#/qr", "", "Scan")}`);
    if (q.has("lcd")) return L("LCD-ja e maketës tregon sa vende janë të lira, të zëna dhe të rezervuara: ▢ i lirë, ■ i zënë me QR, ▣ i zënë pa QR, R i rezervuar.",
      "The model's LCD shows how many spots are free, occupied and reserved: ▢ free, ■ occupied with QR, ▣ occupied without QR, R reserved. Its text is in Albanian, like on the real device.");
    if (q.has("sensor")) return `${L("Parking 1 është maketa me 6 sensorë HC-SR04 dhe Arduino.", "Parking 1 is the physical model with 6 HC-SR04 sensors and an Arduino.")} ${summary(LOTS.A)}`;

    // 6 · Krahasimi: ku ka më shumë vende të lira
    const availability = q.has("free", "occupied", "reserved", "count");
    if (q.has("compare") && !named.length && !q.has("booking")) {
      const best = all.map((l) => ({ l, c: count(ParkGeo.keys(l.id)) })).sort((x, y) => y.c.free - x.c.free)[0];
      return L(`Më shumë vende të lira ka ${b(best.l.name)}: ${best.c.free} nga ${best.c.total}.`, `${b(best.l.name)} has the most free spots: ${best.c.free} out of ${best.c.total}.`);
    }

    // 7 · Rezervimi (si bëhet) — jo kur pyetet sa vende janë të rezervuara
    if (q.has("booking") && !availability) return L(`Kliko një vend të lirë në hartë dhe shtyp «Rezervo». Mjafton targa. Anulimi bëhet te rezervimi yt. ${link("#/reserve", "Rezervo", "")}`,
      `Click a free spot on the map and press “Reserve”. All you need is your plate. You can cancel from the reservation itself. ${link("#/reserve", "", "Reserve")}`);

    // 8 · Katet dhe gjendja
    if (q.floor !== null) {
      const lot = named[0] || LOTS[Views.lot];
      if (lot.floors === 1) return L(`${lot.name} ka vetëm një kat. `, `${lot.name} has only one floor. `) + summary(lot);
      if (q.floor < 1 || q.floor > lot.floors) return L(`${lot.name} ka katet 1 deri ${lot.floors}.`, `${lot.name} has floors 1 to ${lot.floors}.`);
      return summary(lot, q.floor);
    }
    if (q.has("floor")) {
      const lot = named[0] || LOTS.D;
      return lot.floors === 1 ? L(`${lot.name} ka vetëm një kat.`, `${lot.name} has only one floor.`)
        : Array.from({ length: lot.floors }, (_, i) => summary(lot, i + 1)).join("<br>");
    }
    if (q.has("route")) return L("Zgjidh një vend në hartë dhe shtyp «Trego rrugën»: vija të çon nga hyrja deri te vendi.", "Pick a spot on the map and press “Show route”: the line leads from the entrance to the spot.");
    if (q.has("drive")) return L("Në pamjen 3D shtyp «Vozit»: ngit me W A S D (ose butonat në telefon) dhe zgjidh veturën.", "In the 3D view press “Drive”: steer with W A S D (or the on-screen buttons on a phone) and pick your car.");
    if (named.length) return named.map((l) => summary(l)).join("<br>");
    if (q.has("map") && !availability) return L("Te harta zgjidh 3D, 2D ose Lista. Në të tria zgjidhet i njëjti vend.", "On the map choose 3D, 2D or List. All three let you pick the same spot.");
    if (q.has("hours")) return L("Orari i punës nuk është i regjistruar në sistem.", "Opening hours are not stored in the system.");
    if (availability || q.has("space", "parking")) return all.map((l) => summary(l)).join("<br>");
    if (q.has("hello")) return L("Përshëndetje! Si mund të të ndihmoj me parkimin?", "Hello! How can I help you with parking?");
    return q.has("help")
      ? L("Pyet për vendet e lira, një kat, një vend (p.sh. B-P12), çmimin, rezervimin, veturën tënde ose QR-kodet.", "Ask about free spots, a floor, a spot (e.g. B-P12), prices, reservations, your car or QR codes.")
      : L("Përgjigjem vetëm për parkimin. Provo «Sa vende të lira ka Parking 2?» ose «Sa kushtojnë 3 orë?».", "I only answer questions about parking. Try “How many free spots does Parking 2 have?” or “How much is 3 hours?”.");
  }

  return { reply, understand };
})());

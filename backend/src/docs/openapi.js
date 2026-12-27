"use strict";

// Specifikimi OpenAPI 3.0 — shërbehet te /api/openapi.json dhe vizualizohet
// me Swagger UI te /api/docs.

const paginatedOf = (itemRef) => ({
  type: "object",
  properties: {
    data: { type: "array", items: itemRef },
    page: { type: "integer" },
    limit: { type: "integer" },
    total: { type: "integer" },
    total_pages: { type: "integer" },
  },
});

const errorResponse = (description) => ({
  description,
  content: {
    "application/json": { schema: { $ref: "#/components/schemas/Error" } },
  },
});

const pageParams = [
  { name: "page", in: "query", schema: { type: "integer", minimum: 1 }, description: "Faqja (default 1)" },
  { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 200 }, description: "Elemente për faqe (default 50)" },
];

module.exports = {
  openapi: "3.0.3",
  info: {
    title: "AutoParking — Backend API",
    version: "1.0.0",
    description:
      "REST API për sistemin e monitorimit dhe menaxhimit të parkimit. " +
      "Ura e Arduino-s autentikohet me header `x-api-key`; administratorët me `Authorization: Bearer <token>`.",
  },
  servers: [{ url: "/" }],
  tags: [
    { name: "Vendet", description: "Vendet e parkimit dhe gjendja e tyre" },
    { name: "Sensorët" },
    { name: "Ngjarjet", description: "Hyrje/dalje dhe barriera" },
    { name: "QR" },
    { name: "Vizitorët", description: "Hyrja dhe rezervimet e vizitorëve" },
    { name: "Ura", description: "Dërgimi i të dhënave nga ura e Arduino-s (x-api-key)" },
    { name: "Admin", description: "Autentikimi dhe administrimi (Bearer token, RBAC)" },
    { name: "Në kohë reale" },
  ],
  components: {
    securitySchemes: {
      apiKey: { type: "apiKey", in: "header", name: "x-api-key" },
      bearer: { type: "http", scheme: "bearer" },
    },
    schemas: {
      Error: { type: "object", properties: { error: { type: "string" } }, required: ["error"] },
      Spot: {
        type: "object",
        properties: {
          spot_key: { type: "string", example: "A-P1" },
          sector: { type: "string", example: "A" },
          label: { type: "string", example: "P1" },
          has_sensor: { type: "integer" },
          status: { type: "string", enum: ["free", "occupied", "unknown"] },
          distance_cm: { type: "number", nullable: true },
          updated_at: { type: "string" },
        },
      },
      Reading: {
        type: "object",
        properties: {
          distance_cm: { type: "number", nullable: true },
          status: { type: "string", enum: ["free", "occupied", "unknown"] },
          sensor_ok: { type: "integer" },
          created_at: { type: "string" },
        },
      },
      GateEvent: {
        type: "object",
        properties: {
          id: { type: "integer" },
          type: { type: "string", enum: ["entry", "exit"] },
          plate: { type: "string", nullable: true },
          source: { type: "string" },
          created_at: { type: "string" },
        },
      },
      BarrierEvent: {
        type: "object",
        properties: {
          id: { type: "integer" },
          status: { type: "string", enum: ["open", "closed", "error"] },
          reason: { type: "string", nullable: true },
          source: { type: "string" },
          created_at: { type: "string" },
        },
      },
      Stats: {
        type: "object",
        properties: {
          sector: { type: "string" },
          total: { type: "integer" },
          free: { type: "integer" },
          occupied: { type: "integer" },
          unknown: { type: "integer" },
          reserved: { type: "integer" },
          occupancy_pct: { type: "integer" },
        },
      },
    },
  },
  paths: {
    "/api/health": {
      get: { tags: ["Vendet"], summary: "Kontrolli i shëndetit", responses: { 200: { description: "OK" } } },
    },
    "/api/spots": {
      get: {
        tags: ["Vendet"],
        summary: "Lista e vendeve (me filtrim dhe faqëzim)",
        description:
          "390 vende në 4 parkingje: A-P1…A-P6 (maketa me sensorë), B-P1…B-P120, C-P1…C-P72, D-P1…D-P192 " +
          "(48 për kat). Numri i vendeve caktohet te frontend/shared/js/lots.js. Deri në 200 vende për faqe (limit).",
        parameters: [
          { name: "sector", in: "query", schema: { type: "string" } },
          { name: "status", in: "query", schema: { type: "string", enum: ["free", "occupied", "unknown"] } },
          ...pageParams,
        ],
        responses: {
          200: {
            description: "Lista e faqëzuar",
            content: { "application/json": { schema: paginatedOf({ $ref: "#/components/schemas/Spot" }) } },
          },
          400: errorResponse("Parametra të pavlefshëm"),
        },
      },
    },
    "/api/spots/{key}": {
      get: {
        tags: ["Vendet"],
        summary: "Detajet e një vendi (gjendja, rezervimi, qëndrimi aktiv)",
        parameters: [{ name: "key", in: "path", required: true, schema: { type: "string" }, example: "A-P1" }],
        responses: { 200: { description: "Detajet" }, 404: errorResponse("Vendi nuk ekziston") },
      },
    },
    "/api/spots/{key}/readings": {
      get: {
        tags: ["Sensorët"],
        summary: "Historiku i matjeve të një vendi",
        parameters: [{ name: "key", in: "path", required: true, schema: { type: "string" } }, ...pageParams],
        responses: {
          200: {
            description: "Matjet e faqëzuara",
            content: { "application/json": { schema: paginatedOf({ $ref: "#/components/schemas/Reading" }) } },
          },
          404: errorResponse("Vendi nuk ekziston"),
        },
      },
    },
    "/api/sensors": {
      get: { tags: ["Sensorët"], summary: "Gjendja e sensorëve (matja e fundit për çdo vend me sensor)", responses: { 200: { description: "Lista" } } },
    },
    "/api/stats": {
      get: {
        tags: ["Vendet"],
        summary: "Statistikat e zënies",
        parameters: [{ name: "sector", in: "query", schema: { type: "string" } }],
        responses: { 200: { description: "Statistikat", content: { "application/json": { schema: { $ref: "#/components/schemas/Stats" } } } } },
      },
    },
    "/api/state": {
      get: {
        tags: ["Vendet"],
        summary: "Fotografia e plotë e gjendjes (formati i frontend-it)",
        description:
          "spots: gjendja e ÇDO vendi ({ status, cm, verified, due? }); res: rezervimet në fuqi; " +
          "sessions: TË GJITHA qëndrimet aktive + 100 të fundit të mbyllura (më të rejat të parat).",
        responses: { 200: { description: "{ spots: { \"A-P1\": {…}, … }, res: [...], sessions: [...] }" } },
      },
    },
    "/api/events": {
      get: {
        tags: ["Ngjarjet"],
        summary: "Ngjarjet e hyrjes/daljes",
        parameters: [{ name: "type", in: "query", schema: { type: "string", enum: ["entry", "exit", "denied", "full"] } }, ...pageParams],
        responses: { 200: { description: "Lista e faqëzuar", content: { "application/json": { schema: paginatedOf({ $ref: "#/components/schemas/GateEvent" }) } } } },
      },
      post: {
        tags: ["Ura"],
        summary: "Regjistron ngjarje hyrjeje/daljeje (nga ura)",
        security: [{ apiKey: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["type"],
                properties: {
                  type: { type: "string", enum: ["entry", "exit", "denied", "full"], description: "denied = dalja u refuzua (vendi pa QR të skanuar); full = parkingu plot" },
                  plate: { type: "string" },
                  details: { type: "string", example: "A-P3", description: "Vendi që lidhet me ngjarjen" },
                },
              },
            },
          },
        },
        responses: { 201: { description: "U regjistrua" }, 400: errorResponse("Kërkesë e pavlefshme"), 401: errorResponse("Çelës API i pavlefshëm") },
      },
    },
    "/api/barrier": {
      get: {
        tags: ["Ngjarjet"],
        summary: "Gjendja aktuale e barrierave (e përmbledhur + hyrja/dalja veç e veç)",
        responses: { 200: { description: "{ status, updated_at, gates: { in, out } }" } },
      },
      post: {
        tags: ["Ura"],
        summary: "Përditëson gjendjen e një barriere (gate: in = hyrja, out = dalja; pa gate = të dyja)",
        security: [{ apiKey: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["status"],
                properties: {
                  status: { type: "string", enum: ["open", "closed", "error"] },
                  gate: { type: "string", enum: ["in", "out"], description: "barriera e hyrjes ose e daljes" },
                  reason: { type: "string" },
                },
              },
            },
          },
        },
        responses: { 200: { description: "U përditësua" }, 400: errorResponse("Kërkesë e pavlefshme"), 401: errorResponse("Çelës API i pavlefshëm") },
      },
    },
    "/api/barrier/events": {
      get: {
        tags: ["Ngjarjet"],
        summary: "Historiku i ngjarjeve të barrierës",
        parameters: pageParams,
        responses: { 200: { description: "Lista e faqëzuar", content: { "application/json": { schema: paginatedOf({ $ref: "#/components/schemas/BarrierEvent" }) } } } },
      },
    },
    "/api/sensor": {
      post: {
        tags: ["Ura"],
        summary: "Dërgon matjet/gjendjet e sensorëve (nga ura e Arduino-s)",
        security: [{ apiKey: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["spots"],
                properties: {
                  spots: {
                    type: "array",
                    items: {
                      type: "object",
                      required: ["key"],
                      properties: {
                        key: { type: "string", example: "A-P1" },
                        cm: { type: "number", nullable: true },
                        sensor_ok: { type: "boolean" },
                        status: { type: "string", enum: ["free", "occupied", "unknown"], description: "Opsionale — nëse mungon, llogaritet nga distanca" },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        responses: { 200: { description: "U zbatuan matjet" }, 400: errorResponse("Kërkesë e pavlefshme"), 401: errorResponse("Çelës API i pavlefshëm") },
      },
    },
    "/api/qr/{key}": {
      get: {
        tags: ["QR"],
        summary: "Informacioni i QR-së për një vend",
        parameters: [{ name: "key", in: "path", required: true, schema: { type: "string" } }],
        responses: { 200: { description: "Informacioni" }, 404: errorResponse("Vendi nuk ekziston") },
      },
    },
    "/api/qr/scan": {
      post: {
        tags: ["QR"],
        summary: "\"Parkova këtu\": regjistron skanimin e QR-kodit të një vendi",
        description:
          "Me token vizitori targa merret nga llogaria (plate vetëm kur vetura është tjetër). " +
          "Vend me sensor (Parking 1): e VERIFIKON qëndrimin — barriera e daljes hapet vetëm për veturat e verifikuara; " +
          "nëse sensori s'e ka parë ende veturën, skanimi mbetet 3 minuta në pritje (state: pending). " +
          "Vend online (Parking 2–4): e zë vendin për këtë veturë. " +
          "VEND I REZERVUAR: vetëm rezervuesi mund ta skanojë. Kushdo tjetër merr 409 me code \"spot_reserved\" " +
          "dhe listën e vendeve të lira (free) — «vendi është i rezervuar, ndërro vendin e parkimit»; asgjë s'regjistrohet, " +
          "vetura mbetet e paverifikuar dhe LCD-ja e maketës njoftohet. I njëjti 409 kthehet edhe pa targë, " +
          "që njoftimi të dalë sapo hapet QR-ja.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { type: "object", required: ["code"], properties: { code: { type: "string", example: "A-P3" }, plate: { type: "string" } } },
            },
          },
        },
        responses: {
          201: { description: "{ ok, key, plate, sector, label, has_sensor, state: parked|pending, moved_from, reservation }" },
          400: errorResponse("Mungon targa (pa llogari) ose targë e pavlefshme"),
          402: errorResponse("Vetëm te maketa: fatura e rezervimit paguhet para daljes (code: \"unpaid\")"),
          404: errorResponse("Kodi nuk njihet"),
          409: errorResponse("Vendi është i zënë, ose i rezervuar nga dikush tjetër: { code: \"spot_reserved\", key, free: [...] }"),
        },
      },
    },
    "/api/qr/find": {
      get: {
        tags: ["QR"],
        summary: "Gjeje veturën time — vendi i fundit i skanuar për një targë",
        parameters: [{ name: "plate", in: "query", required: true, schema: { type: "string" } }],
        responses: { 200: { description: "Vendi" }, 404: errorResponse("Asnjë skanim") },
      },
    },
    "/api/login": {
      post: {
        tags: ["Vizitorët"],
        summary: "Llogaria e vizitorit: telefon + targë (+ emër opsional) → token",
        description:
          "Telefon i ri → krijohet llogaria. Telefon ekzistues + e njëjta targë → kyçje. " +
          "Telefon ekzistues me targë tjetër → 409 (targa ndryshohet me PUT /api/me).",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object", required: ["phone", "plate"],
                properties: { phone: { type: "string", example: "044123456" }, plate: { type: "string", example: "01-234-AB" }, name: { type: "string" } },
              },
            },
          },
        },
        responses: {
          201: { description: "{ token, name, phone, plate, created }" },
          400: errorResponse("Kërkesë e pavlefshme"),
          409: errorResponse("Telefoni është regjistruar me targë tjetër"),
        },
      },
    },
    "/api/me": {
      get: { tags: ["Vizitorët"], summary: "Llogaria ime (nga token-i i vizitorit)", responses: { 200: { description: "{ name, phone, plate }" }, 401: errorResponse("Pa token") } },
      put: {
        tags: ["Vizitorët"],
        summary: "Ndrysho emrin, telefonin ose targën (veturë e re)",
        requestBody: { content: { "application/json": { schema: { type: "object", properties: { name: { type: "string" }, phone: { type: "string" }, plate: { type: "string" } } } } } },
        responses: { 200: { description: "Llogaria e përditësuar" }, 409: errorResponse("Telefoni i përket një llogarie tjetër") },
      },
    },
    "/api/my/parking": {
      get: {
        tags: ["Vizitorët"],
        summary: "Ku e kam veturën: qëndrimet e mia të hapura + skanimi në pritje",
        description: "Me llogari (Bearer) ose pa regjistrim me ?plate=01-234-AB.",
        parameters: [{ name: "plate", in: "query", schema: { type: "string" }, description: "targa e mysafirit (pa llogari)" }],
        responses: { 200: { description: "{ data: [{ key, sector, label, has_sensor, plate, started_at, verified_at }], pending }" } },
      },
    },
    "/api/my/parking/{key}/leave": {
      post: {
        tags: ["Vizitorët"],
        summary: "Po largohem: liron vendin online (ose shkëput llogarinë nga vendi me sensor). Pa llogari: { plate } në trup",
        parameters: [{ name: "key", in: "path", required: true, schema: { type: "string" } }],
        responses: { 200: { description: "{ ok, key, freed }" }, 404: errorResponse("S'ke veturë në këtë vend") },
      },
    },
    "/api/my/history": {
      get: {
        tags: ["Vizitorët"],
        summary: "Historiku im i parkimeve (vetëm me llogari)",
        description:
          "Identiteti merret vetëm nga token-i; ?plate= nuk pranohet. payment_status: paid | unpaid | partial | free | separate " +
          "(separate = e pagoi një rezervim që s'e bëri kjo llogari). Kohët janë epoch ms.",
        security: [{ bearer: [] }],
        parameters: [
          { name: "from", in: "query", schema: { type: "integer" } },
          { name: "to", in: "query", schema: { type: "integer" } },
          { name: "sector", in: "query", schema: { type: "string" } },
          { name: "status", in: "query", schema: { type: "string", enum: ["active", "completed", "cancelled", "expired"] } },
          { name: "payment", in: "query", schema: { type: "string", enum: ["paid", "unpaid", "partial", "free", "separate"] } },
          ...pageParams,
        ],
        responses: {
          200: {
            description:
              "Faqëzuar: { id, kind, key, sector, plate, date, entry_at, exit_at, duration_ms, status, payment_status, " +
              "amount_cents, paid_cents, due_cents, hours, unit_cents, currency, paid_at, pay_method, invoice_no }",
          },
          400: errorResponse("Filtër i pavlefshëm"), 401: errorResponse("Pa llogari"),
        },
      },
    },
    "/api/my/history/stats": {
      get: {
        tags: ["Vizitorët"], summary: "Totalet e mia", security: [{ bearer: [] }],
        responses: { 200: { description: "{ sessions, active, completed, total_duration_ms, spent_cents, due_cents, currency }" }, 401: errorResponse("Pa llogari") },
      },
    },
    "/api/my/history/{id}": {
      get: {
        tags: ["Vizitorët"], summary: "Një parkim i imi", security: [{ bearer: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" }, example: "s12" }],
        responses: { 200: { description: "Si te lista" }, 401: errorResponse("Pa llogari"), 404: errorResponse("S'ekziston ose s'është i yti") },
      },
    },
    "/api/my/history/{id}/invoice.pdf": {
      get: {
        tags: ["Vizitorët"], summary: "Fatura PDF e një parkimi të përfunduar", security: [{ bearer: [] }],
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" }, example: "s12" },
          { name: "lang", in: "query", schema: { type: "string", enum: ["sq", "en"] } },
        ],
        responses: {
          200: { description: "application/pdf" }, 401: errorResponse("Pa llogari"),
          404: errorResponse("S'ekziston ose s'është i yti"), 409: errorResponse("Parkim aktiv ose pa pagesë: s'ka faturë"),
        },
      },
    },
    "/api/my/reservations": {
      get: {
        tags: ["Vizitorët"],
        summary: "Rezervimet e mia (me llogari, ose pa regjistrim me ?plate=)",
        parameters: [{ name: "plate", in: "query", schema: { type: "string" }, description: "targa e mysafirit (pa llogari)" }],
        responses: { 200: { description: "{ data: [...] }" }, 400: errorResponse("Pa llogari dhe pa targë") },
      },
    },
    "/api/reserve": {
      post: {
        tags: ["Vizitorët"],
        summary: "Rezervon një vend — pa regjistrim të detyrueshëm",
        description:
          "Me llogari (Bearer): të dhënat merren nga llogaria. Pa llogari: mjafton `plate` (telefoni/emri opsionalë). " +
          "Jep `end` (orar daljeje) ose `open_ended: true`; `start` mungon = tani. Vlen për të 4 parkingjet, " +
          "edhe për vendet me sensor të Parking 1 (rezervimi shfaqet në LCD-në e maketës). " +
          "Përgjigjja kthen `token` (një herë) për faqen e rezervimit dhe për anulimin pa llogari.",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["key"],
                properties: {
                  key: { type: "string" },
                  start: { type: "integer", description: "epoch ms (mungon = tani)" },
                  end: { type: "integer", description: "epoch ms" },
                  open_ended: { type: "boolean", description: "pa orar daljeje" },
                  plate: { type: "string", description: "e detyrueshme pa llogari" },
                  phone: { type: "string" },
                  name: { type: "string" },
                },
              },
            },
          },
        },
        responses: { 201: { description: "U rezervua" }, 400: errorResponse("Pa targë / orar i pavlefshëm"), 401: errorResponse("Token i pavlefshëm"), 409: errorResponse("I zënë ose i rezervuar") },
      },
    },
    "/api/reserve/{key}": {
      delete: {
        tags: ["Vizitorët"],
        summary: "Anulon rezervimin e vet",
        security: [{ bearer: [] }],
        parameters: [{ name: "key", in: "path", required: true, schema: { type: "string" } }],
        responses: { 200: { description: "U anulua" }, 403: errorResponse("Jo rezervimi juaj"), 404: errorResponse("Nuk ka rezervim") },
      },
    },
    "/api/reservation/{token}/pay": {
      post: {
        tags: ["Vizitorët"],
        summary: "Paguan online faturën e rezervimit (QR-ja e faturës)",
        description:
          "Pagesë demonstruese (simulim): nuk kërkohen dhe nuk ruhen të dhëna kartele. Idempotente. " +
          "Paguhet në fund: hyrja është e lirë, kurse check-out dhe «Po largohem» kthejnë 402 pa pagesë; te maketa " +
          "fizike vetura mbetet e paverifikuar. Nëse vetura është tashmë në vend, pagesa e verifikon qëndrimin. " +
          "`GET /api/reservation/{token}` kthen faturën te fusha `invoice` " +
          "({ no, issued_at, amount_cents, currency, hours, paid, paid_at, method }).",
        parameters: [{ name: "token", in: "path", required: true, schema: { type: "string" } }],
        requestBody: {
          content: { "application/json": { schema: { type: "object", properties: { method: { type: "string", enum: ["card", "ebanking"], default: "card" } } } } },
        },
        responses: { 200: { description: "Rezervimi me faturën e paguar" }, 404: errorResponse("Token i panjohur"), 409: errorResponse("Rezervimi është anuluar ose ka skaduar") },
      },
    },
    "/api/reservation/{token}/cancel": {
      post: {
        tags: ["Vizitorët"],
        summary: "Anulon rezervimin me token-in e tij (edhe pa llogari)",
        description:
          "Falas para se të nisë koha e pagesës. Pastaj kërkohet `method`: paguhen orët e nisura dhe rezervimi anulohet njëherësh.",
        parameters: [{ name: "token", in: "path", required: true, schema: { type: "string" } }],
        requestBody: {
          content: { "application/json": { schema: { type: "object", properties: { method: { type: "string", enum: ["card", "ebanking"] } } } } },
        },
        responses: { 200: { description: "Rezervimi (status: cancelled)" }, 402: errorResponse("Koha e pagesës ka filluar (code: \"cancel_unpaid\")"), 404: errorResponse("Token i panjohur"), 409: errorResponse("Rezervimi s'është më në pritje") },
      },
    },
    "/api/reservation/{token}/extend": {
      post: {
        tags: ["Vizitorët"],
        summary: "+1 orë për parkimin aktiv, me token-in e rezervimit (edhe pa llogari)",
        description: "Lëviz vetëm `until`; s'ka asnjë pagesë. Kërkesa e përsëritur me të njëjtin `until` s'shton orë tjetër.",
        parameters: [{ name: "token", in: "path", required: true, schema: { type: "string" } }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["until"], properties: { until: { type: "integer", description: "ora e tanishme e daljes (epoch ms)" } } } } } },
        responses: { 200: { description: "Rezervimi me `until` të ri" }, 404: errorResponse("Token i panjohur"), 409: errorResponse("code: not_active | open_ended | ended | stale | extend_conflict (me starts_at)") },
      },
    },
    "/api/my/reservations/{key}/extend": {
      post: {
        tags: ["Vizitorët"], summary: "+1 orë për parkimin tim aktiv (me llogari)", security: [{ bearer: [] }],
        parameters: [{ name: "key", in: "path", required: true, schema: { type: "string" } }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["until"], properties: { until: { type: "integer" } } } } } },
        responses: { 200: { description: "{ ok, key, until, repeated }" }, 401: errorResponse("Pa llogari"), 404: errorResponse("S'është parkimi yt"), 409: errorResponse("Si më sipër") },
      },
    },
    "/api/waitlist": {
      get: {
        tags: ["Vizitorët"], summary: "Cilët parkingje janë plot; me llogari edhe vendi im në radhë",
        responses: { 200: { description: "{ sectors: { A: { full, known, waiting } }, entry: { status: waiting|offered|expired, position, offer: { key, until } } | null, offer_minutes }" } },
      },
      post: {
        tags: ["Vizitorët"], summary: "Hyj në listën e pritjes (vetëm kur parkingu është plot)", security: [{ bearer: [] }],
        requestBody: { content: { "application/json": { schema: { type: "object", properties: { sector: { type: "string", description: "bosh = cilido parking" } } } } } },
        responses: { 201: { description: "Si GET" }, 401: errorResponse("Pa llogari"), 409: errorResponse("code: already | available | offline | limit") },
      },
      delete: {
        tags: ["Vizitorët"], summary: "Dal nga lista ose e refuzoj ofertën", security: [{ bearer: [] }],
        responses: { 200: { description: "Si GET" }, 401: errorResponse("Pa llogari"), 404: errorResponse("S'je në listë") },
      },
    },
    "/api/waitlist/accept": {
      post: {
        tags: ["Vizitorët"], summary: "Pranoj vendin e ofruar: bëhet rezervim dhe nis koha e pagesës", security: [{ bearer: [] }],
        responses: { 201: { description: "Si POST /api/reserve (me token)" }, 401: errorResponse("Pa llogari"), 409: errorResponse("code: offer_gone") },
      },
    },
    "/api/push/key": {
      get: { tags: ["Vizitorët"], summary: "Çelësi publik VAPID për njoftimet në pajisje", responses: { 200: { description: "{ key }" } } },
    },
    "/api/push/subscribe": {
      post: {
        tags: ["Vizitorët"], summary: "Regjistron pajisjen për njoftime (llogaria dhe/ose rezervimet e saj)",
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["endpoint", "keys"], properties: {
          endpoint: { type: "string" }, keys: { type: "object", properties: { p256dh: { type: "string" }, auth: { type: "string" } } },
          lang: { type: "string", enum: ["sq", "en"] }, tokens: { type: "array", maxItems: 20, items: { type: "string" } } } } } } },
        responses: { 201: { description: "{ ok }" }, 400: errorResponse("Adresë ose çelësa të pavlefshëm") },
      },
    },
    "/api/push/unsubscribe": {
      post: {
        tags: ["Vizitorët"], summary: "Heq pajisjen nga njoftimet",
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", properties: { endpoint: { type: "string" } } } } } },
        responses: { 200: { description: "{ ok }" } },
      },
    },
    "/api/forecast": {
      get: {
        tags: ["Vendet"],
        summary: "Parashikimi i zënies për 12 orët e ardhshme të një parkingu",
        description:
          "Profili sipas orës (ditë pune / fundjavë) nga mostrat reale çdo 5 minuta, plus devijimi i tanishëm. " +
          "Nën `needed_days` ditë histori kthen `ready: false` dhe `data: []` — nuk hamendësohet asgjë. " +
          "`simulated: true` = historia përmban trafik të simuluar.",
        parameters: [{ name: "sector", in: "query", required: true, schema: { type: "string" }, example: "B" }],
        responses: {
          200: {
            description:
              "{ sector, ready, days, needed_days, capacity, current_pct, current_free, simulated, method, " +
              "data: [{ ts, pct, free }], peak: { ts, pct, free }, accuracy: { samples, mae, naive_mae } | null }",
          },
          404: errorResponse("Parkingu nuk ekziston"),
        },
      },
    },
    "/api/display": {
      get: {
        tags: ["Vendet"],
        summary: "Të dhënat e ekranit të hyrjes (#/display)",
        description:
          "Publike, vetëm numra: totali, çdo parking, sensorët, barrierat dhe 8 lëvizjet e fundit sipas vendit. " +
          "Pa targa, emra, telefona ose fatura. Klienti e rilexon kur vjen një ngjarje te /api/realtime. " +
          "status: open | busy | full | closed | offline.",
        responses: {
          200: {
            description:
              "{ ts, overall, sectors: [{ sector, total, known, occupied, reserved, free, occupancy_pct, simulated, status }], " +
              "sensors: { total, online }, gates: { in, out }, activity: [{ type, key, ts, sim }] }",
          },
        },
      },
    },
    "/api/realtime": {
      get: {
        tags: ["Në kohë reale"],
        summary: "Rrjedha SSE e përditësimeve në kohë reale",
        description:
          "Server-Sent Events. Ngjarjet: `spot_update`, `stats`, `gate_event`, `barrier_update`, `reservation`, `qr_scan`. " +
          "Përdor `new EventSource('/api/realtime')` në frontend; rilidhja bëhet automatikisht.",
        responses: { 200: { description: "Rrjedha text/event-stream" } },
      },
    },
    "/api/admin/login": {
      post: {
        tags: ["Admin"],
        summary: "Hyrja e administratorit",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { type: "object", required: ["username", "password"], properties: { username: { type: "string" }, password: { type: "string" } } },
            },
          },
        },
        responses: { 200: { description: "Token + roli" }, 401: errorResponse("Kredenciale të gabuara") },
      },
    },
    "/api/admin/logout": {
      post: { tags: ["Admin"], summary: "Dalja (fshin sesionin)", security: [{ bearer: [] }], responses: { 200: { description: "OK" }, 401: errorResponse("Pa token") } },
    },
    "/api/admin/me": {
      get: { tags: ["Admin"], summary: "Profili i adminit të kyçur", security: [{ bearer: [] }], responses: { 200: { description: "Profili" }, 401: errorResponse("Pa token") } },
    },
    "/api/admin/users": {
      get: { tags: ["Admin"], summary: "Lista e administratorëve (vetëm roli admin)", security: [{ bearer: [] }], responses: { 200: { description: "Lista" }, 403: errorResponse("Pa të drejta") } },
      post: {
        tags: ["Admin"],
        summary: "Krijon administrator/operator të ri (vetëm roli admin)",
        security: [{ bearer: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["username", "password"],
                properties: { username: { type: "string" }, password: { type: "string", minLength: 8 }, role: { type: "string", enum: ["admin", "operator"] } },
              },
            },
          },
        },
        responses: { 201: { description: "U krijua" }, 409: errorResponse("Ekziston") },
      },
    },
    "/api/admin/api-keys": {
      get: { tags: ["Admin"], summary: "Lista e çelësave API (pa hash-e)", security: [{ bearer: [] }], responses: { 200: { description: "Lista" } } },
      post: {
        tags: ["Admin"],
        summary: "Krijon çelës API — vlera e plotë kthehet VETËM një herë",
        security: [{ bearer: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { type: "object", required: ["name"], properties: { name: { type: "string" }, expires_at: { type: "string", format: "date-time" } } },
            },
          },
        },
        responses: { 201: { description: "Çelësi i ri" } },
      },
    },
    "/api/admin/api-keys/{id}": {
      delete: {
        tags: ["Admin"],
        summary: "Çaktivizon një çelës API",
        security: [{ bearer: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
        responses: { 200: { description: "U çaktivizua" }, 404: errorResponse("Nuk u gjet") },
      },
    },
    "/api/admin/audit-log": {
      get: {
        tags: ["Admin"],
        summary: "Audit log-u i veprimeve administrative",
        security: [{ bearer: [] }],
        parameters: pageParams,
        responses: { 200: { description: "Lista e faqëzuar" } },
      },
    },
    "/api/admin/setup": {
      get: { tags: ["Admin"], summary: "A duhet krijuar llogaria e parë e adminit? (vetëm nga kompjuteri i serverit)", responses: { 200: { description: "{ needed }" } } },
      post: {
        tags: ["Admin"], summary: "Hyrja e parë: cakton emrin dhe fjalëkalimin e adminit (vetëm lokalisht, vetëm një herë)",
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["username", "password"], properties: { username: { type: "string" }, password: { type: "string", minLength: 8 } } } } } },
        responses: { 201: { description: "{ token, role, username, expires_at }" }, 400: { description: "Emër ose fjalëkalim i pavlefshëm" }, 403: { description: "Jo nga kompjuteri i serverit" }, 409: { description: "Llogaria ekziston tashmë" } },
      },
    },
    "/api/admin/network": {
      get: { tags: ["Admin"], summary: "Adresat e serverit në rrjetin lokal (për QR-kodet e printuara)", responses: { 200: { description: "{ lan_urls, public_base_url }" } } },
    },
    "/api/admin/visitors": {
      get: { tags: ["Admin"], summary: "Llogaritë e vizitorëve (emër, telefon, targë, ku janë parkuar)", responses: { 200: { description: "{ data: [...] }" } } },
    },
    "/api/admin/reservations": {
      get: { tags: ["Admin"], summary: "Rezervimet në fuqi me kontaktin e rezervuesit dhe gjendjen e faturës", responses: { 200: { description: "{ data: [{ id, key, …, invoice_no, amount_cents, paid, pay_method }] }" } } },
    },
    "/api/admin/invoices": {
      get: { tags: ["Admin"], summary: "Faturat e rezervimeve (100 të fundit) dhe totalet", security: [{ bearer: [] }], responses: { 200: { description: "{ data: [...], totals: { paid_cents, paid_count, due_cents, due_count, currency } }" } } },
    },
    "/api/admin/reservations/{id}/pay": {
      post: {
        tags: ["Admin"],
        summary: "Shënon faturën e rezervimit të paguar kesh (te sporteli)",
        security: [{ bearer: [] }],
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
        responses: { 200: { description: "{ ok, id, key, paid, paid_at, method: \"cash\" }" }, 404: errorResponse("Rezervimi nuk u gjet"), 409: errorResponse("Rezervimi është anuluar ose ka skaduar") },
      },
    },
    "/api/admin/simulator": {
      get: {
        tags: ["Admin"],
        summary: "Gjendja e simulimit të trafikut (Parking 2–4)",
        security: [{ bearer: [] }],
        responses: {
          200: { description: "{ running, target_pct, simulated, online: { total, occupied, free }, occupancy_pct }" },
          401: errorResponse("Pa autorizim"),
        },
      },
      post: {
        tags: ["Admin"],
        summary: "Nis / ndal simulimin e trafikut ose largon veturat e simuluara",
        description:
          "start: mbush parkingjet online deri te zënia e synuar dhe nis lëvizjen (veturat vijnë e ikin vetë çdo 5 s). " +
          "stop: ndal lëvizjen, veturat e simuluara mbeten. clear: ndal dhe largon të gjitha veturat e simuluara. " +
          "Nuk prek kurrë vendet me sensor (Parking 1), vendet me rezervim dhe veturat e shoferëve të vërtetë. " +
          "Zgjedhja ruhet në databazë; pa të vlen variabla SIMULATE_TRAFFIC. Veprimi regjistrohet në audit log.",
        security: [{ bearer: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["action"],
                properties: {
                  action: { type: "string", enum: ["start", "stop", "clear"] },
                  target_pct: { type: "integer", minimum: 10, maximum: 95, example: 75, description: "Zënia e synuar në % (vetëm me start)" },
                },
              },
            },
          },
        },
        responses: {
          200: { description: "{ running, target_pct, simulated, online: { total, occupied, free }, occupancy_pct }" },
          400: errorResponse("Veprim i panjohur ose target_pct jashtë 10–95"),
          401: errorResponse("Pa autorizim"),
        },
      },
    },
  },
};
# Udhëzuesi i prezantimit

## 10 minuta para
1. Mbyll programet e tjera. 3D-ja do memorie.
2. Hap `start_app.bat`. Faqja: http://localhost:3000 · Admini: http://localhost:3100
3. Lidh Arduino-n me USB. Te admini hap **Lidhja Arduino → Lidh USB** dhe lëre atë skedë hapur (Chrome ose Edge).
4. Te **Vendet e parkimit** kontrollo që simulimi i trafikut të jetë i ndezur.

## Rrjedha (rreth 8 minuta)
| Koha | Hap | Thuaj |
|---|---|---|
| 0:00 | Ballina | «Këto janë 390 vende, live. Veturat që hyjnë janë ngjarje të serverit.» |
| 1:00 | **Ku të parkoj?** Ndrysho përparësinë | «Çdo pikë ka arsye. Peshat shihen hapur.» |
| 2:00 | **Demo → Cikli i plotë**, ekran i plotë | Lëre të ecë vetë. Hapësira = pauzë, ← → = hapat |
| 4:00 | **Demo → Sensorët realë** | Lëviz një veturë te maketa. Vendi ndryshon në ekran |
| 5:00 | Rezervo nga telefoni ose skeda tjetër | Paguaj, dhe trego vendin që bëhet i verdhë |
| 6:00 | Admini: **Qendra e kontrollit** | Paralajmërimet, përdorimi, shëndeti teknik |
| 7:00 | **Analitika → Rikthe kohën → Luaj** | «Mund ta shohim çfarë ndodhi në orën e fundit.» |

Plani B, nëse Arduino nuk lidhet: ekrani e thotë vetë «Maketa nuk është e lidhur». Trego ciklin e plotë dhe shpjego se aty sensorët janë të simuluar.

## Çfarë është reale dhe çfarë jo
| Reale | E simuluar |
|---|---|
| Sensorët, barrierat dhe LCD-ja e maketës (kur Arduino është i lidhur) | Trafiku te Parking 2–4 |
| Rezervimet, faturat, koha dhe llogaritja e çmimit | Vetë pagesa: nuk preket asnjë kartelë |
| Rekomandimi dhe rruga më e shkurtër | Leximi i targës në demo (nuk ka kamerë ANPR) |
| Parashikimi, por vetëm pas 3 ditësh të dhënash | |

## Pyetje që mund të vijnë
**A është kjo AI?** Jo model i trajnuar. Rekomandimi është shumë e peshuar e katër faktorëve; parashikimi është mesatarja e së njëjtës orë, e korrigjuar me gjendjen e tanishme. Gabimi matet dhe shfaqet te Analitika.

**Po nëse dy veta rezervojnë njëkohësisht?** Një test dërgon 20 kërkesa njëherësh për të njëjtin vend: njëri e merr, 19 refuzohen.

**Privatësia?** Pa kyçje si staf, emrat dhe targat dalin të maskuara.

**Pse Arduino me USB?** Uno nuk ka Wi-Fi. Ura është shfletuesi (Web Serial).

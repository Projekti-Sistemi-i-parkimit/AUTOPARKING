# AutoParking · ParkSmart 3D — fillo këtu / start here

## Shqip

1. Hap `start_app.bat` (kërkon Node.js 22 ose më të ri) dhe mbaje dritaren hapur. Ctrl+C e ndal serverin.
2. Faqja e shoferëve: http://localhost:3000
3. Paneli i adminit: http://localhost:3100. Herën e parë krijon vetë llogarinë.

**Gjuha.** Butonat SQ | EN lart djathtas, te faqja dhe te paneli. Zgjedhja mbahet mend. Lidhje direkte në anglisht: http://localhost:3000/?lang=en

**Qëndrimi pa rezervim.** 15 minutat e para janë falas, pastaj paguhet tarifa për orë para daljes. Tarifa caktohet te `.env` (`RESERVATION_RATE_CENTS`).

**Rezervimi.** Koha e pagesës fillon sapo rezervon; pas kësaj anulohet vetëm me pagesë.

**Parkingjet.** Parking 1 është maketa me Arduino (6 vende); pa Arduino shfaqet «Pa sinjal». Parking 2, 3 dhe 4 janë virtuale dhe simulimi i trafikut ndizet e ndalet nga paneli. Pagesat janë demonstruese.

**Telefoni.** Serveri pranon lidhje vetëm nga ky kompjuter. Për rrjetin lokal vendos te `.env` `PUBLIC_BIND=0.0.0.0` dhe `PUBLIC_BASE_URL=http://IP-ja-e-kompjuterit:3000`. Kamera live në telefon kërkon HTTPS; leximi i QR-së nga fotografia punon edhe pa të.

**Të dhënat.** Ruhen te `backend/data/parking.db`. Mos shpërnda `.env` dhe `backend/data`.

**Tekste të reja.** Shkruaji shqip në kod dhe shto përkthimin te `frontend/shared/js/i18n-en.js`. `npm test` (te `backend`) tregon çfarë mungon.

## English

1. Open `start_app.bat` (needs Node.js 22 or newer) and keep the window open. Ctrl+C stops the server.
2. Drivers' site: http://localhost:3000/?lang=en
3. Admin panel: http://localhost:3100. You create the account on first use.

**Language.** Use the SQ | EN buttons at the top right of the site and the panel. The choice is remembered.

**Stays without a reservation.** The first 15 minutes are free, then the hourly rate is due before leaving. The rate is set in `.env` (`RESERVATION_RATE_CENTS`).

**Reservations.** The payment time starts as soon as you reserve; after that, cancelling requires payment.

**Car parks.** Parking 1 is the Arduino model (6 spots) and shows "No signal" without the Arduino. Parking 2, 3 and 4 are virtual; traffic simulation is controlled from the panel. Payments are a demo.

**Phones.** The server accepts connections from this computer only. For your local network set `PUBLIC_BIND=0.0.0.0` and `PUBLIC_BASE_URL=http://your-computer-ip:3000` in `.env`. The live camera needs HTTPS on a phone; reading a QR code from a photo works without it.

**Data.** Stored in `backend/data/parking.db`. Don't share `.env` or `backend/data`.

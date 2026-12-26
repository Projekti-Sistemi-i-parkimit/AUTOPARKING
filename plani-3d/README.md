# ParkSmart3D – përditësim faza 1
Origjinali ruhet në finalparking.zip. Modelet GLB dhe skedarët ekzistues vizualë janë ruajtur.
## XAMPP
1. Bëj eksport të databazës ekzistuese nga phpMyAdmin. Mos e fshi.
2. Nxirr ZIP në htdocs. Hap Apache dhe MySQL.
3. Për databazë të re importo database/install.sql. Për databazë ekzistuese zgjidh parksmart3d_db dhe importo vetëm database/migration.sql; skema reale nuk ishte në ZIP, ndaj verifiko kolonat kundrejt install.sql.
4. Hap http://localhost/finalparking/ParkSmart3D/index.php (përshtat folderin sipas vendosjes).
5. Testo Parking 2, zgjidh vend, rezervo, rifresko, përfundo dhe kontrollo pagesën pending. QR përdor adresën aktuale; për telefon hap faqen me IP LAN, jo localhost. CDN kërkon internet.
## Kufizime
Parking 1 është i bllokuar për rezervime dhe paraqitet unknown deri në integrim fizik. Nuk kishte kod Arduino ose protokoll; asnjë komandë fizike nuk është implementuar. Numri 6 zbatohet në pamje dhe instalim të ri, jo duke fshirë rreshta ekzistues. Statistikat ekzistuese mund të ndryshojnë nga pamja për databazë të vjetër. QR është për sesion, jo për çdo vend. Pagesa nuk konfirmohet automatikisht. API-të e vjetra pa autorizim dhe konfiguruesi publik janë çaktivizuar; skaneri i vjetër nuk është më funksional. Navigimi ekzistues është demonstrues, jo A*. Admin, ANPR, AI prediction, IoT, PWA, payment gateway, sinkronizimi granular, siguria e plotë dhe funksionet e tjera të specifikimit mbeten për implementim. Nuk ka MySQL/PDO MySQL ose browser 3D në mjedisin e testimit; vetëm PHP lint. Nuk është produkt gati për prodhim.

## Versioni i integruar
Importo install.sql për instalim të ri ose migration.sql pas backup-it për instalim ekzistues. Krijo administrator nga CMD: `C:\xampp\php\php.exe admin\create.php` (nga folderi i projektit). Paneli: admin/index.php. Adapteri i ri sensor.php pranon POST JSON {"space_code":"A01","occupied":true} me X-Device-Key të barabartë me variablën PARKSMART_DEVICE_KEY të serverit. Ky është protokoll i adapterit, jo protokolli i verifikuar i Arduino-s. Heartbeat çdo më pak se 60 sekonda. Parking 1 shfaq gjendjen fizike, por rezervimi i tij mbetet i çaktivizuar. Emergjenca ndalon rezervimet demonstrative; nuk kontrollon pajisje reale. Pagesat cash konfirmohen manualisht nga admini. Nuk ka gateway real.
Kufizime: ANPR, AI prediction, navigimi ndërmjet kateve, editori i layout-it, përkthimet e plota dhe PWA nuk janë implementuar. Navigimi ekzistues është demonstrues. Nuk është testuar me MySQL ose browser 3D në këtë mjedis. CDN kërkon internet.

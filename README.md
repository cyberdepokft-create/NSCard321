# NS Card webshop

Pokémon TCG webshop admin felülettel. A webshop a Cloudflare Pages-en fut, és ebből a repóból települ: minden új commit után a Cloudflare magától frissíti az oldalt.

## Felépítés

- `public/` – maga a weboldal (bolt, termékoldal, pénztár, admin)
- `public/store/catalog.json` – termékek és bolt beállítások. Ezt az admin írja.
- `public/store/images/` – az adminban feltöltött termékképek
- `functions/api/` – bankkártyás fizetés (Stripe) szerveroldali része

## Cloudflare Pages beállítás

- Framework preset: **None**
- Build command: *(üres)*
- Build output directory: `public`
- Bankkártyás fizetéshez: Settings → Variables and Secrets → `STRIPE_SECRET_KEY` (Secret), utána az adminban kapcsold be a Bankkártya fizetési módot.

## Admin

Cím: `/admin`. A publikáláshoz az admin Publikálás oldalán kell megadni egy GitHub tokent (Fine-grained token, csak erre a repóra, Contents: Read and write). A token csak abban a böngészőben tárolódik, ahol megadod.

Jelszócsere: az `public/assets/js/admin.js` fájlban az `AUTH.hash` értéke a `nscard-admin-v3|<felhasználónév>|<jelszó>` szöveg SHA-256 lenyomata.

### Kezdő és Haladó mód

- **Kezdő**: termékek, kategóriák, szállítás, fizetés, készlet, publikálás.
- **Haladó**: ezen felül a *Megjelenés* menü élő előnézettel (asztali és mobil nézet): kész témák és saját színek, betűtípusok és címméret, formák (sarkok, gombok, kártyák), oszlopszám, animációk egyenként, a kezdőlap szekcióinak sorrendje és láthatósága, a bolt összes szövege, valamint saját CSS.

A Megjelenés beállításai a katalógus `settings.theme` és `settings.texts` mezőjébe kerülnek, publikáláskor élesednek.

A szövegek listája a `public/assets/js/texts.js` fájlban van (a forrás a fejlesztői `texts.json`, amiből a `build_pages.py` generálja a HTML-t is).

### 4.2 újdonságok

- **Kedvencek**: szív ikon a termékeken, „Kedvencek” szűrő a terméklistán (`/products?fav=1`).
- **Nemrég megnézett** termékek a termékoldalon, **képnagyító** (lapozható, teljes képernyős), **megosztás** gomb.
- **Kuponkódok** (Beállítások → Kuponkódok): százalékos, fix összegű vagy ingyenes szállítás, minimum rendelési értékkel. A kártyás fizetésnél a szerver is ellenőrzi.
- **Oldalak** menü: ÁSZF, adatkezelési tájékoztató, szállítás és elállás, rólunk (sablonnal), az impresszum a cégadatokból készül. Ha az ÁSZF vagy az adatkezelés ki van töltve, a pénztárban kötelező elfogadni.
- **Keresőoptimalizálás**: schema.org adatok, kanonikus címek, `/sitemap.xml` (Pages Function), a termékoldal címét és megosztási képét a szerver írja be (`functions/product.js`).

### 4.3 újdonságok

- **Kategóriák**: képes csempék a kezdőlapon (az első kategória a nagy csempe – a sorrend az adminban állítható), színes fejléc a kategória oldalon, képes szűrő gombok, képes kategóriák a menüben és a keresőben. Adminban kategóriánként szín, borítókép, rövid leírás és elrejtés.
- **Kezdőlap**: „Folytasd, ahol abbahagytad” sáv, Gyakori kérdések (saját kérdések az Oldalak menüben, különben automatikus).
- **Termékoldal**: napi feladási határidő visszaszámlálással (Beállítások → Szállítás), alacsony készlet jelző, „Szólj, ha megérkezik” gomb.
- **Mobil**: rács / lista nézet váltó a terméklistán, „vissza a tetejére” gomb.
- **Alkalmazásként telepíthető** (service worker, `public/sw.js`), gyorsabb ismételt betöltés.
- **Admin**: kategóriák szerinti készlet-összesítő az Áttekintésben.

### 5.0 újdonságok
- **Rendeléskezelés** (admin → Rendelések): állapotok (új, fizetésre vár, fizetve, csomagolva, feladva, teljesítve, lemondva), csomagszám futárral, szállítólevél nyomtatás, CSV export, belső megjegyzés, történet.
- **Automatikus készlet**: minden rendelés lefoglalja a darabot (kártyás fizetésnél 45 percig, ha nem fizetnek, felszabadul); az admin és a bolt mindig az aktuális elérhető darabszámot mutatja.
- **E-mailek** (Resend): visszaigazolás utalási adatokkal, új rendelés értesítő a boltnak, feladási értesítő csomagkövetéssel, állapot e-mailek, hírlevél, „újra kapható” levelek.
- **Billingo számlázás**: egy kattintással vagy automatikusan fizetéskor (27% ÁFA vagy AAM, e-számla, kiküldés a vásárlónak).
- **Csomagautomata térkép** (Foxpost és Packeta Z-BOX), **irányítószám → település** kitöltés, számlázási adatok (cégnév, adószám).
- **Előrendelés** megjelenési dátummal, **single kártyák** (állapot NM–DMG, nyelv, kártyaszám, ritkaság, grading) szűrőkkel.
- **Vásárlói vélemények** moderálással és „ellenőrzött vásárlás” jelöléssel, csillagok a Google találatokban.
- **Megjelenési naptár**, **cikkek** (/blog), **hírlevél** feliratkozás dupla megerősítéssel.
- **Termék feedek**: `/feeds/google.xml`, `/feeds/arukereso.xml`, `/feeds/argep.xml`.

#### Bekötés (Cloudflare → nscard-webshop → Settings)
| Mi | Hol | Név |
|---|---|---|
| Adatbázis (kötelező a rendelésekhez) | Bindings → D1 database | `DB` |
| E-mail | Variables and Secrets (Secret) | `RESEND_API_KEY`, opcionális `MAIL_FROM`, `ADMIN_EMAIL` |
| Kártyás fizetés | Variables and Secrets (Secret) | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` |
| Számlázás | Variables and Secrets (Secret) | `SZAMLAZZ_AGENT_KEY` (Számlázz.hu) vagy `BILLINGO_API_KEY` |

Minden módosítás után: Deployments → Retry deployment. Adatbázis nélkül a bolt a korábbi, levelezős rendelésre vált. A szerver kód a `functions/` és `lib/` mappában van; a szerver tesztek Node alatt futnak (node:sqlite a D1 helyett).

### 5.1 újdonságok
- **Mobil admin**: kompakt publikálás gomb, felül megjelenő értesítések, ugrómenü a Beállításokban, a mentés sáv csak módosításkor jelenik meg, mobilon a cikk szerkesztő a kiválasztott cikkhez görget.
- **Rendelés követése** (`/rendeles`): a vásárló a rendelésszámmal és e-mail címmel (vagy a levélben kapott linkkel) látja az állapotot és a csomagkövetést.
- **Ajándékcsomagolás** üzenettel (Beállítások → Ajándék): az adminban külön jelölve, a nyomtatott lapon ilyenkor nincs ár és vásárlói e-mail.
- **Vásárlási limit** termékenként (`maxPerOrder`), a kosár és a szerver is betartja.
- **Kapcsolat űrlap** a szerveren át: az üzenetek az admin Közösség → Üzenetek fülön, automatikus válaszlevéllel.
- **Eladási grafikon** (30 nap) és toplista az Áttekintésben, **admin jelszó csere** (PBKDF2, a Publikálás oldalon).
- **Kereső szinonimák** (pl. „etb” ↔ „elite trainer box”, „tin” ↔ „fémdoboz”).
- **Cikkek**: 13 részletes útmutató, táblázatok (mobilon kártyákká rendeződnek), „> **Tipp:**” és „> **Fontos:**” kiemelő dobozok, lenyitható „Gyakori kérdések”, tartalomjegyzék, kapcsolódó termékek, olvasási csík. A termékoldalon az állapot, nyelv, ritkaság és grading mellett „Mit jelent?” link vezet a megfelelő cikkhez.

A cikkek a katalógus `settings.posts` listájában vannak, és az adminban (Cikkek és naptár) szerkeszthetők; a mintacikkek a `public/assets/data/starter-posts.json` fájlban is megvannak.

### 5.2: belépés és publikálás a szerveren (ajánlott)
Ha a Cloudflare-ben (nscard-webshop → Settings → Variables and Secrets, Production) beállítod:

| Név | Típus | Mi ez |
|---|---|---|
| `ADMIN_PASSWORD` | Secret | az admin jelszó (legalább 12 karakter) |
| `ADMIN_USER` | Text | felhasználónév (alapból `NSadmin`) |
| `GITHUB_TOKEN` | Secret | fine-grained token a repóhoz, *Contents: Read and write* (az admin Publikálás oldalán előre kitöltött gombbal készíthető) |

…majd Deployments → Retry deployment, akkor:
- a belépést a szerver ellenőrzi (IP-nként 10 hibás próbálkozás / 15 perc), a régi, kódba épített jelszó nem enged be;
- a publikálás a szerveren át megy (`/api/admin/github`), a token a böngészőbe nem kerül le, és csak a katalógus mappája (`public/store/`) írható;
- bármelyik eszközről belépve lehet publikálni, tokent sehol nem kell beírni;
- jelszócsere: az `ADMIN_PASSWORD` értékének cseréje + Retry deployment; ekkor minden munkamenet lejár.

Beállítás nélkül minden a régi módon működik (böngészőnként beillesztett GitHub token).

### 5.3: levelezés Gmailen (infonscard@gmail.com)
A webshop levelei a bolt Gmail címéről mennek (Gmail SMTP, `smtp.gmail.com:465`), így a feladó és a válaszcím is a Gmail cím, és az elküldött levelek a Gmail „Elküldött” mappájában is megjelennek.

| Név | Típus | Érték |
|---|---|---|
| `SMTP_USER` | Text | `infonscard@gmail.com` |
| `SMTP_PASS` | Secret | Gmail **alkalmazásjelszó** (Google-fiók → Biztonság → kétlépcsős azonosítás → Alkalmazásjelszavak) |

Levelek: rendelés visszaigazolás (utalási adatokkal, tételek képpel, szállítás/számlázás, „mi történik ezután”), új rendelés értesítő a boltnak, fizetés beérkezett, csomagolva, feladva (csomagkövetéssel), teljesítve (értékelés kérés), lemondva, újra kapható, feliratkozás megerősítés + üdvözlő levél, hírlevél (List-Unsubscribe), kapcsolat űrlap (értesítő + automatikus válasz), új vélemény. Mindegyik HTML + szöveges változatban.
A Gmail napi korlátja kb. 500 címzett: a hírlevél egyszerre legfeljebb 80 címzettnek megy ki, az újbóli Küldés a hátralévőknek folytatja.
Próbalevél: admin → Beállítások → Szolgáltatások → E-mail küldés → Próbalevél küldése.
Resend továbbra is használható (`RESEND_API_KEY`), ha nincs SMTP beállítva.

### 5.4: Számlázz.hu számlázás (Számla Agent)
A számlát a Számlázz.hu is kiállíthatja (a Billingo továbbra is választható). Fizetéskor automatikusan, vagy a rendelés adatlapján egy kattintással; a Számlázz.hu e-mailben elküldi a vásárlónak, és a NAV felé is onnan megy az adatszolgáltatás.

| Név | Típus | Érték |
|---|---|---|
| `SZAMLAZZ_AGENT_KEY` | Secret | Számla Agent kulcs: Számlázz.hu → [Vezérlőpult](https://www.szamlazz.hu/szamla/?page=dashboard) → Fiók hozzáférések → Számla Agent kulcsok → kulcs ikon |

Mentés után: Deployments → Retry deployment. Az adminban: Beállítások → Számlázás (számlázó, ÁFA, előtag, automatikus számla, e-számla, kiküldés), és a Szolgáltatások listában ellenőrizhető, hogy a kulcs működik-e.

- A tételek bruttó árból, a Számlázz.hu kerekítési szabálya szerint kerülnek a számlára (27% vagy AAM); a kupon negatív tétel, a szállítás, utánvét és ajándékcsomagolás külön sor.
- A rendelésszám a számla `rendelesSzam` mezőjébe kerül. Ha a Számlázz.hu-ban be van kapcsolva a „Rendelésszám ismétlődés tiltása” (Beállítások → Számlázás és nyugtázás beállítások), egy rendelésre biztosan nem készül két számla.
- Ha a csomag nem enged e-számlát (#free), a rendszer magától papír alapú számlát állít ki, ezt a rendelésnél jelzi.
- A Számlázz.hu számla PDF-je az admin rendelés adatlapjáról letölthető.
- A Számla Agent külön díjas szolgáltatás (a #free csomag mellett is használható), a havi díj az API-val kiállított számlák számától függ.
- Kód: `lib/szamlazz.js` (Számla Agent), `lib/invoicing.js` (számlázó választás). Teszt: `node tests/szamlazz.test.mjs`.

### 5.5: biztonság, mentés, kedvezmények
- **Ütközésvédelem az adminban:** ha ketten szerkesztenek egyszerre, a módosítások mezőszinten fésülődnek össze (az egyik a készletet, a másik az árat írja át → mindkettő megmarad). Két egyszerre felvett új termék nem írja felül egymást (a második új számot kap). A katalógus írása a beolvasott verzióhoz kötött; ha közben más publikált (409), automatikusan újra összefésül és újrapróbál. Az admin percenként (és amikor visszaváltasz a lapra) megnézi, publikált-e más, és átveszi.
- **Riasztás e-mailben** a bolt címére: nem készült el a számla, fizetés érkezett lemondott/lejárt rendelésre, eltérő befizetett összeg, a Stripe értesítés feldolgozása elakadt (ilyenkor 500-at ad, a Stripe újraküldi). Ugyanarról 6 óránként legfeljebb egy levél. Kód: `lib/alerts.js`.
- **Napi mentés:** a nap első látogatója (02:00 után) a háttérben elküldi a rendelések, üzenetek, vélemények, feliratkozók és hűségkuponok JSON mentését e-mail mellékletként (csak ha változott valami). Admin → Beállítások → Biztonsági mentés: kikapcsolás, letöltés, azonnali küldés. Kód: `lib/backup.js`. Visszaállításhoz a D1 Time Travel is használható.
- **Mennyiségi kedvezmény** (`settings.bulkDeals`): kategóriánként (vagy bármire) X darabtól Y%, vegyesen is. Termékoldalon, kosárban („még 2 db, és −10%”), pénztárban, Stripe-on, számlán és levélben is megjelenik. A csomagbontásban már kedvezményes darabok nem kapnak még egyet.
- **Napi kedvezményes csomagbontás:** a húzást a szerver végzi (`/api/pack`), IP-nként naponta az első húzás kap tokent; az 5% csak ezzel a tokennel, egyszer váltható be (lemondáskor felszabadul). A húzás 1080×1080-as képként megosztható.
- **Hűségkupon:** az első feladáskor/teljesítéskor személyes, egyszer használható `HUSEG-XXXXXX` kód megy ki a levélben (alapból 5%, 60 nap; Beállítások → Hűségkupon, 0% = ki). Csak a kapott e-mail címmel érvényes (`/api/coupon`), lemondáskor visszakerül.
- **GYIK:** ha az adminban nincs saját lista, a beállításokból (díjak, fizetés, feladás, akciók, hűségkupon, átvétel) automatikusan áll össze.
- Teszt: `node tests/functions.test.mjs`, `node tests/szamlazz.test.mjs`, `node tests/merge.test.mjs`.

### 5.6: levelezés az adminban, SEO, közösségi gombok, teljes export
- **Levelek (admin → Levelek):** a bolt Gmail fiókja az adminban. Beérkezett, elküldött, csillagozott, spam, kuka mappák (Gmail IMAP, `imap.gmail.com:993`, ugyanazzal az alkalmazásjelszóval, mint a küldés: `SMTP_USER`/`SMTP_PASS`; külön fiókhoz `IMAP_USER`/`IMAP_PASS`/`IMAP_HOST`). Keresés Gmail szintaxissal, olvasás (a levél biztonságos keretben, a távoli képek csak kattintásra), válasz / válasz mindenkinek / továbbítás, csillag, olvasatlan, spam, kuka, mellékletek letöltése. Új levél: címzett javaslat a vásárlókból, Másolat/Titkos másolat, formázás, fájl csatolása (húzással, beillesztéssel is, összesen 18 MB), sablonok (`{nev}`, `{rendeles}`, `{bolt}`, `{datum}`), aláírás, piszkozat automatikus mentése. A levél mellett a vásárló rendelései. Beállítások: aláírás szerkesztése, sablonok. Olvasatlan jelzés a menüben. Kód: `lib/imap.js`, `lib/mime.js`, `lib/mailbox.js`, `public/assets/js/admin-mail.js`. Teszt: `node tests/mail.test.mjs`.
- **Teljes export:** admin felső sáv, Publikálás és Beállítások → Biztonsági mentés: egy JSON-ban a katalógus (termékek, beállítások, oldalak, cikkek) és az adatbázis (rendelések, üzenetek, vélemények, feliratkozók, kuponok) – `GET /api/admin/export`.
- **Közösségi gombok:** Instagram, Facebook, TikTok, YouTube, Discord, X a láblécben, a menüben és a kapcsolat résznél („Kövess minket” – csak ha meg van adva link: Beállítások → Elérhetőség). Termékoldalon és cikkeknél megosztás: Facebook, Messenger, WhatsApp, Viber, X, e-mail, link másolása.
- **Szép címek:** termék `/termek/<id>-<név>`, kategória `/kategoria/<érték>`. A régi `/product?id=` és `/products?cat=` címek 301-gyel az újra visznek (régi linkek, levelek, Google). Ha a termék neve vagy webcíme változik, a régi cím is az újra visz.
- **Szerveren előre beírt SEO** (`lib/seo.js`, `functions/index.js`, `products.js`, `termek/`, `kategoria/`, `info.js`, `lib/blog.js`): cím, leírás, kanonikus cím, Open Graph/Twitter, robots (a keresés és a szűrt listák `noindex`), schema.org: OnlineStore (közösségi oldalak, elérhetőség), WebSite + keresés, Product (ár, készlet, előrendelés, EAN, szállítás, 14 napos visszaküldés, értékelés), BreadcrumbList, CollectionPage/ItemList, Blog/BlogPosting. A termék- és listaoldalak alap tartalma JS nélkül is látszik.
- **Admin → SEO és Google:** SEO pontszám, Google-találat előnézet, a kezdőlap / termékek / cikkek címe és leírása, kategóriák SEO címe és leírása, megosztási kép, Google (Search Console) és Bing ellenőrző kód, SEO ellenőrzés (hiányzó leírás, kép, EAN, túl hosszú cím, azonos nevek – „Javítás” egy kattintással), élő ellenőrzés a publikált oldalon, lépések a Google-be kerüléshez. A termékszerkesztőben: SEO cím, leírás, webcím, előnézettel.
- **Oldaltérkép:** `/sitemap.xml` szép címekkel és termékképekkel; `robots.txt` erre mutat. **IndexNow** (Bing, Yandex): publikálás után naponta egyszer automatikusan, vagy a SEO oldalon kézzel (`POST /api/admin/seo/indexnow`, kulcsfájl: `/3b8caf8dd71a66620c79c733808f84a9.txt`).
- Teszt: `node tests/seo.test.mjs` (a Pages útvonalak és a HTMLRewriter Node-os utánzata: `tests/pages-dev.mjs`, `tests/htmlrewriter-shim.mjs`).

### 5.7: vásárlói fiók és hűségpontok, elhagyott kosár, push értesítések, single kártyák, haszon kimutatás
- **Vásárlói fiók jelszó nélkül** (`/fiok`): e-mailben belépő link és 6 jegyű kód (20 percig, egyszer használható) → 90 napos munkamenet (HttpOnly süti). Rendeléseim (állapot, csomagkövetés, újrarendelés egy kattintással), Pontjaim (egyenleg, mozgások), Adataim (alapértelmezett szállítás, cím, csomagautomata, cég), értesítések, fiók törlése. A pénztár belépve kitölti az adatokat, és rendeléskor elmenti az újakat. Fejlécben fiók ikon, mobilon „Fiók” fül. Kód: `lib/account.js`, `functions/api/account/[[path]].js`, `public/assets/js/shop-account.js`.
- **Hűségpontok** (`settings.loyaltyMode = "points"`, az egyszeri hűségkupon helyett; az adminban visszaváltható): a feladáskor/teljesítéskor a termékek kedvezmények utáni árának `pointsRate`%-a jár (alapból 1%, 1 pont = 1 Ft), a levélben is jelezzük. Beváltás a pénztárban belépve, a fiók e-mail címével, `pointsMinRedeem` ponttól, a termékek `pointsMaxPercent`%-áig. Lemondáskor a jóváírt pont visszavonódik, a beváltott visszajár. Számlán „Hűségpont beváltás” sor, Stripe-on kedvezményként. Admin: Vásárlók és értesítések → pontok kézi jóváírása/levonása.
- **Elhagyott kosár emlékeztető**: a pénztárban megadott e-mail címhez elmentjük a kosarat (jelezzük, egy pipával kikapcsolható). Ha `cartReminderHours` (alapból 3) óra alatt nem rendel, egy levelet kap egy kosár-visszatöltő linkkel, igény szerint személyes `KOSAR-XXXXXX` kuponnal (`cartCouponPercent`, `cartCouponDays`). A kiküldést a bolt látogatói indítják a háttérben (legfeljebb 10 percenként, `/api/live`). Statisztika: mentett, emlékeztetett, visszahozott rendelés és forgalom. Kód: `lib/carts.js`, `functions/api/cart.js`.
- **Push értesítések** (Web Push, VAPID + aes128gcm, külső szolgáltató nélkül; a kulcspár az első használatkor az adatbázisba kerül): a vásárlók a kezdőlapi sávból, a menüből, a láblécből vagy a fiókjukból kapcsolják be (új szettek és beérkezések / akciók; iPhone-on a főképernyőre tett boltból). Admin: értesítés írása termékből egy kattintással, próba a saját eszközökre, küldés részletekben; publikálás után új vagy újra kapható terméknél felajánlja. Az admin eszközére azonnali értesítés megy új rendelésről (kártyásnál a fizetés után). Kód: `lib/push.js`, `functions/api/push.js`, `public/sw.js`.
- **Beszerzési ár és haszon** (admin → Kimutatás): a beszerzési ár csak az adatbázisban van (a nyilvános katalógusban nem), a rendeléshez a rendelés pillanatában érvényes ár mentődik. Forgalom, termékbevétel, beszerzési költség, haszon, árrés, 12 havi grafikon, legjobban fogyó termékek, kategóriák, készlet előrejelzés (napi átlag, mikor fogy el, mennyit rendelj 30 napra), beszerzési árak táblázatos szerkesztése; a termékszerkesztőben is, árréssel. Kód: `lib/report.js`, `public/assets/js/admin-report.js`.
- **Single kártya gyorsfeltöltő** (Termékek → Single kártya): keresés névvel vagy szett + sorszámmal a [TCGdex](https://tcgdex.dev) nyílt adatbázisában (kulcs nélkül), kép, szett, sorszám, ritkaság kitöltve, javasolt ár a Cardmarket trend árából mai EUR/HUF árfolyamon (ECB, Frankfurter) és állítható felárral, állapot, nyelv, gradálás, beszerzési ár; egymás után több kártya. A boltban új szűrő: ritkaság. Kód: `lib/tcg.js`, `public/assets/js/admin-singles.js`.
- Admin alkalmazásként: `public/admin.webmanifest` (iPhone-on a főképernyőre téve működik a rendelés értesítés).
- Teszt: `node tests/growth.test.mjs` (belépés, pontok, beváltás és lemondás, kosár emlékeztető, push titkosítás és VAPID aláírás ellenőrzése, haszon kimutatás, TCGdex).

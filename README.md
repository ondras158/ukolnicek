# Mise

Herní úkolníček pro partu. Každý má svůj **profil** (jméno, fotka, vztah: partnerka / partner /
kamarádka / kamarád) a může mise **plnit i zadávat** ostatním. Mise má popis, špendlík na mapě
a odměnu; splněná skončí velkou obrazovkou „MISE SPLNĚNA“.

## Jak to funguje

- **Kdo jsi:** při prvním otevření si telefon vybere profil (nebo založí nový). Pamatuje si ho
  a v patičce jde přepnout. (Nejde o zabezpečení, jen o pohodlí.)
- **Pohledy:** 🎯 *Moje mise* (co mám splnit) · 📋 *Zadané mnou* (co jsem zadal, i s postupem) ·
  👀 *Všechny*. Mapa ukazuje mise aktuálního pohledu.
- **Nová mise:** zadat může každý komukoli (i sobě jako připomínku). Šablony: 🌹 Kup kytku,
  🛒 Nákup, ☕ Přines kafe, 💘 Rande, 🍝 Vyzvedni jídlo, 📦 Vyzvedni balík, ⭐ Vlastní.
  Místo hledáním adresy, klepnutím do mapy nebo „Moje poloha“.
- **Kdo co smí:** splnit misi může ten, pro koho je; upravit (✏️), smazat a vrátit mezi aktivní
  ten, kdo ji zadal.
- **Profily (👥):** přidávat a upravovat je může každý. Smazaný profil zmizí z appky, v historii zůstane.
- **Seznam (např. nákup):** ve formuláři mise se položky přidávají jednotlivě (＋ nebo Enter; vložený
  text s čárkami se rozdělí). Hráč si je v kartě odškrtává; odškrtnuté se ukládají (☑ 3/8).
  Starší mise se seznamem v popisu fungují dál.
- **Mazání** mise ji jen skryje – v historii zůstane.

## Odměny

Záložka **🎁 Odměny** ukazuje splněné mise s odměnou: co mám dát (mise, které jsem
zadal), co čeká na mě a historii předaných. Zadavatel odklikne **🎁 Předáno** v seznamu
nebo na kartě mise (jde i zrušit) a příjemci přijde upozornění. Ukládá se `rewardGivenAt`
a `rewardGivenBy`; připomínka sama sobě odměnu nedluží. Vrácení mise mezi aktivní
předání odměny smaže.

## Společné mise

Při zadávání jde u „Pro koho“ vybrat víc profilů. Společná mise je splněná, když ji
**potvrdí aspoň dva** z účastníků (u dvou tedy oba); kdo potvrdí, dostane body. Kdo
potvrdí až po splnění („Byl/a jsem u toho“), body dostane taky. Zadavatel může misi
uznat za všechny. Do už splněné mise jde přes „Upravit“ přidat dalšího účastníka – body
se mu dopočítají. Mise ukládá `playerIds` (účastníci), `confirmedBy` (kdo potvrdil)
a pro starší verze i `playerId` (první účastník).

## Úrovně a body (XP)

Za splněné mise se sbírají body: **+10 XP** za misi, **+5 XP** když je splněná v termínu
a **+5 XP** za bleskovku (do 2 hodin od zadání). Mise zadaná jen sama sobě dává jen **+2 XP** (bez bonusů). Body dávají úroveň s hodností
(Nováček → Pochůzkář/ka → … → Mistr/Mistryně misí, nad 10. úrovní každých 350 XP další).
Úroveň a postup jsou vidět v horní liště (klepnutím přehled), u profilů i v historii.
Počítají se i starší a skryté splněné mise; uznání splnění zadavatelem se počítá stejně.
Postup na vyšší úroveň se na telefonu jednou oslaví.

## Hledání míst přes Google (volitelné)

Bez nastavení hledá pole „Hledat adresu…“ přes OpenStreetMap. S klíčem od Googlu (Places API)
najde i obchody a podniky podle názvu. Nastavení krok za krokem je na stránce `admin.html`
v části „🔎 Hledání míst přes Google“ (projekt v Google Cloud, fakturace, zapnout *Maps JavaScript API*
a *Places API (New)*, klíč omezit na adresu webu, denní limit). Klíč se uloží do `_config.googleMapsKey`.
Když Google selže, hledání se samo vrátí k OpenStreetMap.

## Historie

Stránka **`admin.html`** (např. `https://<uživatel>.github.io/ukolnicek/admin.html`, odkaz
„📜 Historie“ je i v patičce appky) ukazuje:

- souhrn pro každého hráče: splněno, aktivní, smazáno, průměrná doba splnění,
- všechny mise včetně smazaných: pro koho, kdo zadal, kdy zadáno, kdy splněno, jak dlouho to trvalo, odměna, stav,
- volbu „Staré mise zadal“ – komu patří mise z doby, kdy byl jeden zadavatel,
- filtr podle hráče a stavu.

Stránka nemá heslo – kdo zná adresu, historii uvidí.

## Aplikace na ploše a upozornění

- **Na plochu:** iPhone – v Safari *Sdílet → Přidat na plochu*; Android – v Chromu *⋮ → Nainstalovat aplikaci*.
  Appka pak běží přes celou obrazovku s vlastní ikonkou. Návod je i v appce pod 🔔.
- **Upozornění:** patří profilu – dostaneš je, když ti někdo zadá misi a když někdo splní misi, kterou jsi zadal. Na iPhonu
  fungují jen v appce spuštěné z plochy (iOS 16.4+).
- Upozornění odesílá malý bezplatný **Cloudflare Worker** (kód v `push-worker/`). Nastavení je
  krok za krokem na stránce `admin.html` v části „🔔 Upozornění na telefon“:
  vygenerovat klíč → vytvořit Worker a vložit do něj kód → nastavit Secret `VAPID_KEY`
  (a doporučeně `ALLOWED_ORIGIN`) → vložit adresu Workeru → zapnout upozornění na každém telefonu (🔔).
- Přes odesílač jde jen název a odměna mise; nic se na něm neukládá.

## Spuštění

Stránka používá JavaScriptové moduly, proto ji neotevírej dvojklikem na `index.html`:

- na webu přes GitHub Pages: **Settings → Pages**, *Deploy from a branch*, větev `main`, složka `/ (root)`,
  nebo
- lokálně: `python -m http.server` ve složce projektu a pak http://localhost:8000

Přidáním `?local` za adresu (např. `http://localhost:8000/?local`) se data ukládají jen v prohlížeči.
Hodí se na zkoušení, aniž bys zasahoval do sdílených misí.

## Sdílení přes Firebase

Projekt je napojený na Firebase (`firebase-config.js`). Mise se ukládají do kolekce **`missions`**,
proto je potřeba jednou upravit pravidla:

1. Otevři https://console.firebase.google.com → svůj projekt → **Firestore Database → Rules**.
2. Nahraď pravidla tímto a klikni **Publish**:

   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /missions/{id} {
         allow read, write: if true;
       }
     }
   }
   ```

Pokud chceš mít dál přístupná i stará data z Úkolníčku, přidej vedle stejný blok pro `/tasks/{taskId}`.

> **Pozor:** s těmito pravidly může mise číst a měnit kdokoli, kdo zná adresu stránky. Pro pár
> lidí to stačí. Údaje v `firebase-config.js` nejsou tajné.

Když `firebase-config.js` obsahuje `null`, ukládá se všechno jen v prohlížeči.

## Vývoj

- `missions.js` – typy misí, šablony, hráči, řazení, statistiky (čistá logika, testy: `npm test`)
- `map.js` – mapa (Leaflet)
- `search.js` – hledání míst (Google Places, jinak Nominatim)
- `photo.js` – zmenšení fotky
- `store.js` – úložiště (Firestore / localStorage)
- `app.js` – obrazovky a ovládání
- `admin.html`, `admin.js`, `admin.css` – historie a nastavení upozornění
- `push.js`, `sw.js`, `manifest.webmanifest`, `icons/` – aplikace na ploše a příjem upozornění
- `push-worker/` – odesílač upozornění (Cloudflare Worker). Zdroj je `webpush.js` + `handler.js`,
  `npm run build:worker` z nich vyrobí `mise-push.js`, který se vkládá do Cloudflare.

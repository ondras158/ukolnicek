# Mise

Herní úkolníček. **Zadavatel** vytváří mise (popis, špendlík na mapě, odměna)
pro jednoho nebo víc **hráčů** (partnerka, partner, kamarádka, kamarád) a ti je plní.
Splněná mise skončí velkou obrazovkou „MISE SPLNĚNA“ s odměnou.

## Jak to funguje

- **Kdo drží telefon:** při prvním otevření se vybere „Zadávám mise“ nebo konkrétní hráč.
  Volba se pamatuje v prohlížeči a v patičce jde přepnout. (Nejde o zabezpečení, jen o pohodlí.)
- **Hráči:** zadavatel je spravuje přes 👥 – jméno, fotka a vztah (partnerka / partner /
  kamarádka / kamarád). Podle vztahu se upraví texty („splnila“ / „splnil“). Fotka se zmenší
  a uloží přímo do databáze. Smazaný hráč zmizí z appky, ale v historii zůstane.
- **Nová mise:** vybereš, pro koho je, a šablonu (🌹 Kup kytku, 🛒 Nákup, ☕ Přines kafe, 💘 Rande,
  🍝 Vyzvedni jídlo, 📦 Vyzvedni balík, ⭐ Vlastní). Šablona předvyplní název, popis, typ a odměnu.
  Místo vybereš hledáním adresy, klepnutím do mapy nebo „Moje poloha“. Mise může být i bez místa.
- **Mapa:** OpenStreetMap (zdarma, bez klíče). Každý typ mise má vlastní ikonku a barvu.
  Zadavatel si nahoře přepíná **Všichni / jednotliví hráči**; ve „Všichni“ mají špendlíky písmeno hráče.
- **Hráč** vidí jen svoje mise, může si nechat navigovat a misi splnit. Zadavatel to hned uvidí.
- **Seznam (např. nákup):** když popis obsahuje položky po řádcích nebo oddělené čárkami, karta mise
  je ukáže jako odškrtávací seznam. Odškrtnuté položky se ukládají a vidí je i zadavatel (☑ 3/8).
- **Úprava:** zadavatel otevře misi a klepne na ✏️ Upravit (název, popis, typ, odměna, termín, místo i hráč).
  Když misi přehodí na jiného hráče, ten dostane upozornění jako na novou misi.
- **Mazání** mise ji jen skryje – v historii zůstane.

## Historie (pro zadavatele)

Stránka **`admin.html`** (např. `https://<uživatel>.github.io/ukolnicek/admin.html`, odkaz
„📜 Historie“ je i v patičce u zadavatele) ukazuje:

- souhrn pro každého hráče: splněno, aktivní, smazáno, průměrná doba splnění,
- všechny mise včetně smazaných: kdy zadáno, kdy splněno, jak dlouho to trvalo, odměna, stav,
- filtr podle hráče a stavu.

Stránka nemá heslo – kdo zná adresu, historii uvidí.

## Aplikace na ploše a upozornění

- **Na plochu:** iPhone – v Safari *Sdílet → Přidat na plochu*; Android – v Chromu *⋮ → Nainstalovat aplikaci*.
  Appka pak běží přes celou obrazovku s vlastní ikonkou. Návod je i v appce pod 🔔.
- **Upozornění:** hráč dostane upozornění na novou misi, zadavatel na splněnou misi. Na iPhonu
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
- `map.js` – mapa (Leaflet) a hledání adres (Nominatim)
- `photo.js` – zmenšení fotky
- `store.js` – úložiště (Firestore / localStorage)
- `app.js` – obrazovky a ovládání
- `admin.html`, `admin.js`, `admin.css` – historie a nastavení upozornění
- `push.js`, `sw.js`, `manifest.webmanifest`, `icons/` – aplikace na ploše a příjem upozornění
- `push-worker/` – odesílač upozornění (Cloudflare Worker). Zdroj je `webpush.js` + `handler.js`,
  `npm run build:worker` z nich vyrobí `mise-push.js`, který se vkládá do Cloudflare.

# Mise

Herní úkolníček pro dva. **Zadavatel** vytváří mise (popis, špendlík na mapě, odměna)
a **hráčka** je plní. Splněná mise skončí velkou obrazovkou „MISE SPLNĚNA“ s odměnou.

## Jak to funguje

- **Role:** při prvním otevření si každý telefon vybere „Jsem hráčka“ nebo „Jsem zadavatel“.
  Volba se pamatuje v prohlížeči a v patičce jde přepnout. (Nejde o zabezpečení, jen o pohodlí.)
- **Profil hráčky:** zadavatel klepne na 👤 a vyplní jméno a fotku. Fotka se zmenší a uloží
  přímo do databáze, není potřeba nic dalšího nastavovat.
- **Nová mise:** vyber šablonu (🌹 Kup kytku, 🛒 Nákup, ☕ Přines kafe, 💘 Rande, 🍝 Vyzvedni jídlo,
  📦 Vyzvedni balík, ⭐ Vlastní). Šablona předvyplní název, popis, typ a odměnu, vše jde upravit.
  Místo vybereš hledáním adresy, klepnutím do mapy („Vybrat na mapě“) nebo „Moje poloha“.
  Mise může být i bez místa a s termínem.
- **Mapa:** OpenStreetMap (zdarma, bez klíče). Každý typ mise má vlastní ikonku a barvu špendlíku.
- **Hráčka:** klepne na špendlík nebo misi v seznamu, může si nechat navigovat (otevře mapy v telefonu)
  a misi splnit. Zadavatel se to dozví hned (sdílený režim).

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

> **Pozor:** s těmito pravidly může mise číst a měnit kdokoli, kdo zná adresu stránky. Pro dva lidi
> to stačí. Údaje v `firebase-config.js` nejsou tajné.

Když `firebase-config.js` obsahuje `null`, ukládá se všechno jen v prohlížeči.

## Vývoj

- `missions.js` – typy misí, šablony, řazení (čistá logika, testy: `npm test`)
- `map.js` – mapa (Leaflet) a hledání adres (Nominatim)
- `photo.js` – zmenšení fotky
- `store.js` – úložiště (Firestore / localStorage)
- `app.js` – obrazovky a ovládání

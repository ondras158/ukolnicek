# Úkolníček

Jednoduchý seznam úkolů v prohlížeči. Může běžet ve dvou režimech:

- **Sdílený seznam** – úkoly jsou ve Firebase a všichni, kdo stránku otevřou, vidí stejný seznam. Změny se ostatním ukážou okamžitě.
- **Jen v prohlížeči** – dokud není vyplněný `firebase-config.js`, ukládají se úkoly do `localStorage` a každý má svůj vlastní seznam.

## Spuštění

Stránka používá JavaScriptové moduly, proto ji neotevírej dvojklikem na `index.html`. Spusť ji přes server:

- na webu přes GitHub Pages (níže), nebo
- lokálně: `python -m http.server` ve složce projektu a pak otevřít http://localhost:8000

## Zveřejnění na webu (GitHub Pages)

1. V repozitáři otevři **Settings → Pages**.
2. U *Source* vyber **Deploy from a branch**, pak větev `main` a složku `/ (root)`, a klikni **Save**.
3. Asi za minutu poběží stránka na `https://<uživatel>.github.io/ukolnicek/`.

## Sdílený seznam (Firebase)

Je to zdarma, stačí účet Google.

1. Otevři https://console.firebase.google.com a klikni **Create a project** (Google Analytics můžeš vypnout).
2. V menu vlevo vyber **Build → Firestore Database → Create database**. Zvol umístění (třeba `eur3`) a **Start in production mode**.
3. Na kartě **Rules** nahraď pravidla tímto a klikni **Publish**:

   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /tasks/{taskId} {
         allow read, write: if true;
       }
     }
   }
   ```

4. Vrať se na přehled projektu (ikona ozubeného kola → **Project settings**), dole v *Your apps* klikni na ikonu **</>** (Web), zadej název a klikni **Register app**.
5. Zkopíruj objekt `firebaseConfig`, který se ukáže, a vlož ho do souboru `firebase-config.js` místo `null`.
6. Commitni a pushni. Na stránce se pak nahoře ukáže „🌐 Sdílený seznam“.

> **Pozor:** s těmito pravidly může úkoly číst, přidávat a mazat kdokoli, kdo zná adresu stránky. Pro rodinu nebo kamarády to stačí. Údaje v `firebase-config.js` nejsou tajné, je normální, že jsou vidět.

## Funkce

### Domácí úkoly
- **Domácnost** – přidej členy rodiny. Každý si nahoře vybere „Já jsem“ (pamatuje si to jeho prohlížeč).
- **Opakované úkoly** – denně, každé 2–3 dny, týdně, každé 2 týdny, měsíčně. Po odškrtnutí se úkol sám objeví znovu s novým termínem.
- **Střídání** – u opakovaného úkolu zvol „🔄 Střídat se“ a po každém splnění ho dostane další člen domácnosti. Nové úkoly dostane ten, kdo jich má nejméně.
- **Běžné domácí práce** – hotový seznam (nádobí, koš, vysávání, koupelna, prádlo…). Zaškrtneš a přidají se i s opakováním, termíny se rozloží do různých dnů a práce se rozdělí mezi členy.
- **🎲 Co mám udělat?** – vybere nejnaléhavější úkol pro tebe (po termínu a na dnes mají přednost). Tlačítkem „Jiný návrh“ přejdeš na další.
- **Vrátit** – po odškrtnutí se na pár vteřin ukáže tlačítko pro vrácení, kdyby šlo o omyl.

### Obecné
- přidání úkolu s volitelným termínem a prioritou (nízká / normální / vysoká)
- odškrtnutí hotového úkolu, smazání (✕), úprava názvu dvojklikem (Enter uloží, Esc zruší)
- filtry Vše / Na dnes / Moje / Hotové a hledání podle názvu
- řazení: nedokončené nahoře, pak podle priority (vysoká úplně nahoře), pak podle termínu
- zvýraznění úkolů po termínu
- hromadné smazání hotových úkolů
- tmavý režim podle nastavení systému

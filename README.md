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

- přidání úkolu s volitelným termínem a prioritou (nízká / normální / vysoká)
- odškrtnutí hotového úkolu, smazání (✕), úprava názvu dvojklikem (Enter uloží, Esc zruší)
- filtry Vše / Aktivní / Hotové a hledání podle názvu
- řazení: nedokončené nahoře, pak podle termínu a priority
- zvýraznění úkolů po termínu
- hromadné smazání hotových úkolů
- tmavý režim podle nastavení systému

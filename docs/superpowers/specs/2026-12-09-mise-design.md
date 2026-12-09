# Úkolníček → Mise (návrh)

## Proč
Zadavatel (on) vytváří herní mise pro partnerku (hráčku). Běžné úkoly
(kytka, nákup, kafe, rande) mají vypadat a hrát se jako mise ve hře:
mapa, ikonky, odměna, obrazovka „mise splněna“. Je to dárek a legrace,
ne nástroj na správu domácnosti.

## Cíle
- Profil hráčky: jméno a fotka.
- Mise: název, popis, typ, špendlík na skutečné mapě, odměna, volitelný termín.
- Hotové šablony misí: Koupit kytku, Nákup, Přinést kafe, Rande (+ Večeře, Vyzvednout, Vlastní).
- Ikonka a barva špendlíku podle typu mise.
- Hráčka vidí mapu a seznam aktivních misí a může misi označit jako splněnou. Pak se ukáže obrazovka „MISE SPLNĚNA“ s odměnou.
- Sdílení v reálném čase přes stávající Firebase.

## Co tam nebude
- Domácnost, střídání, opakování, šablony domácích prací (odstraní se).
- Přihlašování, notifikace, víc hráčů, bodová ekonomika.
- Logo, názvy ani grafika GTA. Vzhled je vlastní: tmavý, neonový, „herní“.

## Postup (zvolený: A)
- A) Předělat Úkolníček na místě. **Zvoleno**: jedna appka, jeden odkaz.
- B) Nová stránka vedle. Zamítnuto: dvě appky.
- C) Nový projekt. Zamítnuto: víc práce, nic navíc.

## Jak to bude fungovat
- **Role:** při prvním otevření se zvolí „Zadavatel“ nebo „Hráčka“.
  Zařízení si volbu pamatuje (localStorage) a v patičce jde přepnout.
  Nejde o zabezpečení, jen o pohodlí.
- **Data:** Firestore kolekce `missions`. Profil hráčky je dokument
  `missions/_profile`. Fotka se v prohlížeči zmenší na ~256 px JPEG
  a uloží se jako data URL, takže není potřeba Firebase Storage.
  Bez Firebase konfigurace se data ukládají do localStorage (jako dosud).
- **Mapa:** Leaflet + OpenStreetMap (zdarma, bez klíče), načtené z CDN.
  Zadavatel umístí špendlík klepnutím do mapy nebo vyhledáním adresy
  (Nominatim). Tlačítko „moje poloha“.
- **Obrazovka hráčky:** HUD nahoře (fotka, jméno, počet splněných
  misí), pod ním mapa přes celou šířku se špendlíky a seznam aktivních
  misí. Po klepnutí na misi se otevře karta (popis, odměna, termín,
  „Navigovat“ odkazem na mapy a „Splnit misi“).
- **Obrazovka zadavatele:** totéž a navíc formulář nové mise (šablona →
  předvyplní název, popis, typ a odměnu), úprava profilu hráčky,
  mazání misí a seznam splněných.
- **Pravidla Firestore:** README dostane přesný text pravidla pro `missions`.

## Nechává se na stavitelovi
Přesné barvy a písmo, texty šablon, animace „mise splněna“.

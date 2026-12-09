// Vyhledávání míst: přes Google (Places API), když je v nastavení klíč, jinak přes OpenStreetMap.
// Výsledek: [{ name, address, lat, lng }]

let googlePromise = null;
let googleKeyLoaded = null;

// Načte Google Maps JavaScript API (jen knihovnu, mapa se dál kreslí přes Leaflet).
function loadGoogle(key) {
  if (googlePromise && googleKeyLoaded === key) return googlePromise;
  googleKeyLoaded = key;
  googlePromise = new Promise((resolve, reject) => {
    const cb = `__miseGoogleReady${Date.now()}`;
    const timer = setTimeout(() => reject(new Error('Google neodpovídá.')), 15000);
    window[cb] = () => {
      clearTimeout(timer);
      resolve(window.google.maps);
    };
    // Google zavolá při neplatném nebo omezeném klíči.
    window.gm_authFailure = () => {
      clearTimeout(timer);
      googlePromise = null;
      reject(new Error('Google klíč nefunguje (neplatný, omezený nebo bez zapnutého API).'));
    };
    const s = document.createElement('script');
    s.async = true;
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&loading=async&language=cs&region=CZ&callback=${cb}`;
    s.onerror = () => {
      clearTimeout(timer);
      googlePromise = null;
      reject(new Error('Google se nepodařilo načíst.'));
    };
    document.head.append(s);
  });
  return googlePromise;
}

async function googleSearch(query, key, near) {
  const maps = await loadGoogle(key);
  const { Place } = await maps.importLibrary('places');
  const request = {
    textQuery: query,
    fields: ['displayName', 'formattedAddress', 'location'],
    maxResultCount: 6,
    language: 'cs',
    region: 'cz',
  };
  if (near) request.locationBias = { center: near, radius: 30000 };
  const { places } = await Place.searchByText(request);
  return (places || []).map((p) => ({
    name: p.displayName || '',
    address: p.formattedAddress || '',
    lat: p.location.lat(),
    lng: p.location.lng(),
  }));
}

async function osmSearch(query) {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&accept-language=cs&q=${encodeURIComponent(query)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Hledání selhalo.');
  const data = await res.json();
  return data.map((r) => {
    const parts = r.display_name.split(',').map((x) => x.trim());
    return { name: parts.slice(0, 2).join(', '), address: parts.slice(2).join(', '), lat: Number(r.lat), lng: Number(r.lon) };
  });
}

// near = { lat, lng } – výsledky v okolí mají přednost (jen Google).
// strict = true → chyba Googlu se nezamaskuje náhradním hledáním (pro test v nastavení).
export async function searchPlaces(query, { googleKey, near, strict = false } = {}) {
  if (googleKey) {
    try {
      return await googleSearch(query, googleKey, near);
    } catch (err) {
      if (strict) throw err;
      console.warn('Google hledání selhalo, zkouším OpenStreetMap', err);
    }
  }
  return osmSearch(query);
}

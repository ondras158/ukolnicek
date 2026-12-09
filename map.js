// Mapa misí nad Leafletem (načten z CDN jako globální L) a OpenStreetMap.
import { typeOf, hasLocation } from './missions.js';

const DEFAULT_VIEW = [50.0755, 14.4378]; // Praha
const VIEW_KEY = 'ukolnicek.view';

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function missionIcon(type, extraClass = '', badge = '') {
  const t = typeOf(type);
  const b = badge ? `<b class="pin-badge">${escapeHtml(badge)}</b>` : '';
  return L.divIcon({
    className: '',
    html: `<div class="pin ${extraClass}" style="--c:${t.color}"><span>${t.icon}</span></div>${b}`,
    iconSize: [40, 48],
    iconAnchor: [20, 46],
  });
}

export function createMap(el) {
  if (!window.L) return null;

  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(VIEW_KEY)); } catch { /* nic */ }
  const map = L.map(el, { zoomControl: false, attributionControl: true })
    .setView(saved?.center || DEFAULT_VIEW, saved?.zoom || 13);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap',
  }).addTo(map);
  map.on('moveend', () => {
    const c = map.getCenter();
    localStorage.setItem(VIEW_KEY, JSON.stringify({ center: [c.lat, c.lng], zoom: map.getZoom() }));
  });

  const missionLayer = L.layerGroup().addTo(map);
  let pickMarker = null;
  let pickCb = null;
  let pickType = 'custom';
  let fitted = false;

  map.on('click', (e) => {
    if (!pickCb) return;
    api.setPick(e.latlng.lat, e.latlng.lng);
    pickCb(e.latlng.lat, e.latlng.lng);
  });

  const api = {
    setMissions(list, onClick, badgeFor = () => '') {
      missionLayer.clearLayers();
      const located = list.filter(hasLocation);
      located.forEach((m) => {
        L.marker([m.lat, m.lng], { icon: missionIcon(m.type, m.done ? 'done' : '', badgeFor(m)) })
          .on('click', () => onClick(m))
          .addTo(missionLayer);
      });
      if (!fitted && located.length && !saved) {
        map.fitBounds(L.latLngBounds(located.map((m) => [m.lat, m.lng])), { padding: [50, 50], maxZoom: 15 });
        fitted = true;
      }
    },
    enablePicking(cb, type = 'custom') {
      pickCb = cb;
      pickType = type;
      el.classList.toggle('picking', !!cb);
      if (!cb && pickMarker) {
        pickMarker.remove();
        pickMarker = null;
      }
    },
    setPickType(type) {
      pickType = type;
      if (pickMarker) pickMarker.setIcon(missionIcon(type, 'picked'));
    },
    setPick(lat, lng) {
      if (pickMarker) pickMarker.setLatLng([lat, lng]);
      else pickMarker = L.marker([lat, lng], { icon: missionIcon(pickType, 'picked') }).addTo(map);
    },
    focus(lat, lng, zoom = 16) {
      map.setView([lat, lng], Math.max(map.getZoom(), zoom));
    },
    invalidate() {
      map.invalidateSize();
    },
    locate() {
      return new Promise((resolve, reject) => {
        if (!navigator.geolocation) return reject(new Error('Prohlížeč neumí zjistit polohu.'));
        navigator.geolocation.getCurrentPosition(
          (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
          () => reject(new Error('Polohu se nepodařilo zjistit.')),
          { enableHighAccuracy: true, timeout: 10000 }
        );
      });
    },
  };
  return api;
}

// Vyhledání adresy přes Nominatim (OpenStreetMap). Vrací [{label, lat, lng}].
export async function searchAddress(query) {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&accept-language=cs&q=${encodeURIComponent(query)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Hledání selhalo.');
  const data = await res.json();
  return data.map((r) => ({ label: r.display_name, lat: Number(r.lat), lng: Number(r.lon) }));
}

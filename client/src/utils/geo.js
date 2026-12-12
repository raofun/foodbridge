// Free geo helpers: browser GPS, distance maths and keyless map links.

export const DHAKA_CENTER = { lat: 23.7808, lng: 90.4093 };

// Average door-to-door speed in Dhaka traffic (walking + rickshaw mix), km/h.
const CITY_SPEED_KMH = 12;

// Accepts { lat, lng } or a GeoJSON point and returns { lat, lng } or null.
export function normalizeCoords(value) {
  if (!value) return null;
  const lat = Array.isArray(value.coordinates) ? value.coordinates[1] : value.lat;
  const lng = Array.isArray(value.coordinates) ? value.coordinates[0] : value.lng;
  const latNum = Number(lat);
  const lngNum = Number(lng);
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return null;
  if (Math.abs(latNum) > 90 || Math.abs(lngNum) > 180) return null;
  return { lat: latNum, lng: lngNum };
}

export function haversineKm(a, b) {
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatDistance(km) {
  if (km === null || km === undefined || !Number.isFinite(Number(km))) return '';
  const n = Number(km);
  if (n < 1) return `${Math.max(10, Math.round((n * 1000) / 10) * 10)} m`;
  return `${n < 10 ? n.toFixed(1) : Math.round(n)} km`;
}

// Rough straight-line ETA. Labelled "approx." in the UI because roads are not straight.
export function estimateEtaMinutes(km) {
  if (!Number.isFinite(Number(km))) return null;
  return Math.max(1, Math.round((Number(km) / CITY_SPEED_KMH) * 60));
}

export function directionsUrl(coords, fallbackAddress = '') {
  const c = normalizeCoords(coords);
  if (c) return `https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lng}`;
  if (fallbackAddress) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fallbackAddress)}`;
  return null;
}

export function isGeolocationAvailable() {
  return typeof navigator !== 'undefined' && 'geolocation' in navigator;
}

export function geolocationErrorMessage(error) {
  if (!isGeolocationAvailable()) return 'This browser cannot share GPS location.';
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return 'GPS needs a secure (https) connection.';
  }
  switch (error?.code) {
    case 1: return 'Location permission was denied. Allow location access in your browser settings and try again.';
    case 2: return 'Your position could not be found. Move to an open area or turn on device location.';
    case 3: return 'Finding your location took too long. Please try again.';
    default: return error?.message || 'Could not read your location.';
  }
}

// One-off GPS fix as a promise: resolves { lat, lng, accuracy }.
export function getCurrentPosition(options = {}) {
  return new Promise((resolve, reject) => {
    if (!isGeolocationAvailable()) {
      reject(new Error(geolocationErrorMessage()));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      (err) => reject(new Error(geolocationErrorMessage(err))),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000, ...options },
    );
  });
}

// Free address search with OpenStreetMap Nominatim (max 1 request/second, no key).
// Detailed Dhaka addresses often fail, so we retry with broader versions of the text.
let lastNominatimCall = 0;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Every Nominatim call goes through here so we never exceed 1 request per second.
async function nominatim(path, { signal } = {}) {
  const elapsed = Date.now() - lastNominatimCall;
  if (elapsed < 1100) await wait(1100 - elapsed);
  lastNominatimCall = Date.now();
  const res = await fetch(`https://nominatim.openstreetmap.org/${path}`, { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error('Address search is busy right now. Try again in a moment.');
  return res.json();
}

function broaderQueries(address) {
  const cleaned = address.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').replace(/\s+,/g, ',').trim();
  const parts = cleaned.split(',').map((p) => p.trim()).filter(Boolean);
  const queries = [cleaned];
  for (let i = 1; i < parts.length && queries.length < 3; i += 1) {
    queries.push(parts.slice(i).join(', '));
  }
  return [...new Set(queries)].filter((q) => q.length >= 3);
}

export async function geocodeAddress(address, { signal } = {}) {
  const text = String(address || '').trim();
  if (!text) return null;
  for (const q of broaderQueries(text)) {
    const results = await nominatim(`search?format=jsonv2&limit=1&countrycodes=bd&q=${encodeURIComponent(q)}`, { signal });
    if (results?.[0]) {
      return { lat: Number(results[0].lat), lng: Number(results[0].lon), label: results[0].display_name, matchedQuery: q };
    }
  }
  return null;
}

// Pin → readable address (free Nominatim reverse lookup), shortened for the address box.
// e.g. "House 14, Road 27, Dhanmondi, Dhaka 1209"
export async function reverseGeocode({ lat, lng }, { signal } = {}) {
  const data = await nominatim(
    `reverse?format=jsonv2&addressdetails=1&zoom=18&accept-language=en&lat=${lat}&lon=${lng}`,
    { signal },
  );
  if (!data || data.error) return null;
  const a = data.address || {};
  const street = [a.house_number && `House ${a.house_number}`, a.road].filter(Boolean).join(', ');
  const place = a.amenity || a.shop || a.building || a.office || '';
  const area = a.neighbourhood || a.suburb || a.quarter || a.residential || '';
  const cityName = String(a.city || a.town || a.village || a.city_district || a.state_district || '').replace(/\s+District$/i, '');
  const city = [cityName, a.postcode].filter(Boolean).join(' ');
  const parts = [place, street, area, city].map((p) => String(p || '').trim()).filter(Boolean);
  const unique = parts.filter((p, i) => parts.findIndex((q) => q.toLowerCase() === p.toLowerCase()) === i);
  const label = unique.length ? unique.join(', ') : String(data.display_name || '');
  return label.slice(0, 300) || null;
}

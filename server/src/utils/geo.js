// Geo helpers for the free map / GPS feature (no paid APIs).
// Coordinates are stored in MongoDB as GeoJSON Points: [longitude, latitude].

const EARTH_RADIUS_KM = 6371;

function toNumber(value) {
  if (value === null || value === undefined || value === '') return NaN;
  return typeof value === 'number' ? value : Number(String(value).trim());
}

// Returns { lat, lng } when both values are valid coordinates, otherwise null.
export function parseCoords(lat, lng) {
  const latNum = toNumber(lat);
  const lngNum = toNumber(lng);
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return null;
  if (latNum < -90 || latNum > 90 || lngNum < -180 || lngNum > 180) return null;
  return { lat: latNum, lng: lngNum };
}

export function toGeoPoint({ lat, lng }) {
  return { type: 'Point', coordinates: [lng, lat] };
}

// Converts a stored GeoJSON point back to { lat, lng } (or null when missing).
export function fromGeoPoint(point) {
  const coords = point?.coordinates;
  if (!Array.isArray(coords) || coords.length !== 2) return null;
  return parseCoords(coords[1], coords[0]);
}

// Great-circle distance between two { lat, lng } points, in kilometres.
export function haversineKm(a, b) {
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Parses a search radius in km; clamps to a sane range. Returns null when absent/invalid.
export function parseRadiusKm(value, { min = 0.5, max = 50 } = {}) {
  const num = toNumber(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.min(max, Math.max(min, num));
}

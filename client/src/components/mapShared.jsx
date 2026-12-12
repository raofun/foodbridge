// Shared Leaflet setup: free map tiles, FoodBridge-styled markers and small map helpers.
import { useEffect } from 'react';
import L from 'leaflet';
import { useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import './mapShared.css';

// Free OpenStreetMap tiles: no API key, no billing (attribution required by the OSM licence).
// The dark look comes from a CSS filter in mapShared.css, so no paid dark-style tile service is needed.
export const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const TILE_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

export const CATEGORY_COLORS = {
  meals: '#ff5e1a',
  bakery: '#fbbf24',
  produce: '#4ade80',
  fruits: '#f472b6',
  dairy: '#93c5fd',
  packaged: '#a78bfa',
  beverages: '#2dd4bf',
  other: '#94a3b8',
};

// Custom HTML markers avoid Leaflet's default PNG icons (which break under Vite bundling).
export function pinIcon(color = '#ff5e1a', { muted = false } = {}) {
  return L.divIcon({
    className: 'fb-map-pin-wrap',
    html: `<span class="fb-map-pin${muted ? ' is-muted' : ''}" style="--pin:${color}"><span class="fb-map-pin-core"></span></span>`,
    iconSize: [28, 36],
    iconAnchor: [14, 34],
    popupAnchor: [0, -30],
  });
}

export function dotIcon(kind = 'user') {
  return L.divIcon({
    className: 'fb-map-dot-wrap',
    html: `<span class="fb-map-dot fb-map-dot--${kind}"><span class="fb-map-dot-pulse"></span></span>`,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  });
}

// Moves the map to `center` whenever `focusKey` changes (not on every render).
export function Recenter({ center, zoom, focusKey }) {
  const map = useMap();
  useEffect(() => {
    if (center) map.flyTo([center.lat, center.lng], zoom ?? map.getZoom(), { duration: 0.6 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey]);
  return null;
}

// Fits the view around all given points whenever `fitKey` changes.
export function FitBounds({ points, fitKey, maxZoom = 15 }) {
  const map = useMap();
  useEffect(() => {
    const valid = (points || []).filter(Boolean);
    if (valid.length === 0) return;
    if (valid.length === 1) {
      map.setView([valid[0].lat, valid[0].lng], maxZoom);
      return;
    }
    map.fitBounds(L.latLngBounds(valid.map((p) => [p.lat, p.lng])), { padding: [36, 36], maxZoom });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);
  return null;
}

// Re-fits the view when a moving point (e.g. the receiver) leaves the visible area.
export function KeepInView({ point, anchor }) {
  const map = useMap();
  useEffect(() => {
    if (!point) return;
    const inner = map.getBounds().pad(-0.1);
    if (inner.contains([point.lat, point.lng])) return;
    const pts = [point, anchor].filter(Boolean).map((p) => [p.lat, p.lng]);
    if (pts.length === 1) map.panTo(pts[0]);
    else map.fitBounds(L.latLngBounds(pts), { padding: [36, 36], maxZoom: 16 });
  }, [map, point?.lat, point?.lng, anchor?.lat, anchor?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

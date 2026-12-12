// Donor-side map pin picker: tap the map, drag the pin, use GPS, or look up the typed address.
import { useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, Marker, useMapEvents } from 'react-leaflet';
import { Crosshair, Search, X, Loader2 } from 'lucide-react';
import { TILE_URL, TILE_ATTRIBUTION, pinIcon, Recenter } from './mapShared.jsx';
import { DHAKA_CENTER, getCurrentPosition, geocodeAddress, reverseGeocode } from '../utils/geo.js';

function ClickToPlace({ onPick, disabled }) {
  useMapEvents({
    click(e) {
      if (!disabled) onPick({ lat: e.latlng.lat, lng: e.latlng.lng });
    },
  });
  return null;
}

const round = (n) => Math.round(n * 1e6) / 1e6;

export default function LocationPicker({ value, onChange, onAddressFound, addressQuery = '', disabled = false }) {
  const [busy, setBusy] = useState(''); // '' | 'gps' | 'search'
  const [note, setNote] = useState({ text: '', tone: '' });
  const [focusKey, setFocusKey] = useState(0);
  const lookupIdRef = useRef(0);
  const icon = useMemo(() => pinIcon('#ff5e1a'), []);

  // Looks up the street address of a dropped/dragged pin and hands it to the page.
  // Only the latest lookup counts, so fast drags don't overwrite each other.
  const lookupAddress = async (coords) => {
    if (!onAddressFound) return;
    const id = ++lookupIdRef.current;
    setNote({ text: 'Pin placed. Looking up the address…', tone: '' });
    try {
      const label = await reverseGeocode(coords);
      if (id !== lookupIdRef.current) return;
      if (!label) {
        setNote({ text: 'Pin placed. No street address found here, so please type the landmark above.', tone: '' });
        return;
      }
      const result = onAddressFound(label);
      setNote(result === 'suggested'
        ? { text: 'Pin placed. Your typed address was kept; use the suggestion below to replace it.', tone: 'ok', kind: 'suggested' }
        : { text: 'Pin placed and address filled in. Add a house number or landmark if needed.', tone: 'ok' });
    } catch {
      if (id === lookupIdRef.current) setNote({ text: 'Pin placed. Address lookup is busy, so please type the landmark above.', tone: '' });
    }
  };

  const place = (coords, { focus = false, lookup = true } = {}) => {
    const rounded = { lat: round(coords.lat), lng: round(coords.lng) };
    onChange(rounded);
    if (focus) setFocusKey((k) => k + 1);
    if (lookup) lookupAddress(rounded);
  };

  const useMyLocation = async () => {
    setBusy('gps');
    setNote({ text: 'Finding your location…', tone: '' });
    try {
      const pos = await getCurrentPosition();
      place(pos, { focus: true });
    } catch (err) {
      setNote({ text: err.message, tone: 'error' });
    } finally {
      setBusy('');
    }
  };

  const findAddress = async () => {
    if (!addressQuery.trim()) {
      setNote({ text: 'Type the pickup address above first, then search for it on the map.', tone: 'error' });
      return;
    }
    setBusy('search');
    setNote({ text: 'Searching OpenStreetMap…', tone: '' });
    try {
      const hit = await geocodeAddress(addressQuery);
      if (!hit) {
        setNote({ text: 'Address not found on the map. Tap the map or drag the pin to the exact spot instead.', tone: 'error' });
        return;
      }
      place(hit, { focus: true, lookup: false }); // the address box already has the text
      lookupIdRef.current += 1;
      setNote({ text: `Found “${hit.matchedQuery}”. Drag the pin to the exact gate or door.`, tone: 'ok' });
    } catch (err) {
      setNote({ text: err.message || 'Address search failed.', tone: 'error' });
    } finally {
      setBusy('');
    }
  };

  // Once the address box changes (e.g. the suggestion was used), that hint is out of date.
  useEffect(() => {
    setNote((n) => (n.kind === 'suggested' ? { text: '', tone: '' } : n));
  }, [addressQuery]);

  const center = value || DHAKA_CENTER;

  return (
    <div className="fb-location-picker">
      <div className="fb-location-picker-toolbar">
        <button type="button" className="fb-map-btn" onClick={useMyLocation} disabled={disabled || Boolean(busy)}>
          {busy === 'gps' ? <Loader2 size={13} className="spinning" /> : <Crosshair size={13} />}
          <span>Use my location</span>
        </button>
        <button type="button" className="fb-map-btn" onClick={findAddress} disabled={disabled || Boolean(busy)}>
          {busy === 'search' ? <Loader2 size={13} className="spinning" /> : <Search size={13} />}
          <span>Find address on map</span>
        </button>
        {value && (
          <button
            type="button"
            className="fb-map-btn"
            onClick={() => { lookupIdRef.current += 1; onChange(null); setNote({ text: 'Map pin removed.', tone: '' }); }}
            disabled={disabled || Boolean(busy)}
          >
            <X size={13} />
            <span>Remove pin</span>
          </button>
        )}
      </div>

      <div className="fb-map fb-location-picker-map">
        <MapContainer center={[center.lat, center.lng]} zoom={value ? 16 : 12} scrollWheelZoom={false}>
          <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} />
          <ClickToPlace onPick={(c) => place(c)} disabled={disabled} />
          {value && (
            <Marker
              position={[value.lat, value.lng]}
              icon={icon}
              draggable={!disabled}
              eventHandlers={{ dragend: (e) => place(e.target.getLatLng()) }}
            />
          )}
          <Recenter center={value} zoom={16} focusKey={focusKey} />
        </MapContainer>
      </div>

      <p className={`fb-map-note ${note.tone ? `is-${note.tone}` : ''}`} role="status" aria-live="polite">
        {note.text || (value
          ? `Pin set at ${value.lat.toFixed(5)}, ${value.lng.toFixed(5)}. Receivers can open directions straight to this spot.`
          : 'Optional: tap the map to pin the exact pickup spot. Receivers can then see it on the map, sort by distance and get directions.')}
      </p>
    </div>
  );
}

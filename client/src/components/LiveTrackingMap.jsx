// Live pickup tracker shared by the receiver's pickup pass and the donor's verification station.
// Receiver: shows the pickup pin, their own dot, and a "Share my live location" switch.
// Donor:    shows the pickup pin and the receiver's dot moving as GPS updates arrive.
import { useEffect, useMemo, useState } from 'react';
import { MapContainer, TileLayer, Marker, Circle, Polyline, Tooltip } from 'react-leaflet';
import { Navigation, Radio, Square, Loader2 } from 'lucide-react';
import { TILE_URL, TILE_ATTRIBUTION, pinIcon, dotIcon, FitBounds, KeepInView } from './mapShared.jsx';
import useLiveTracking from '../hooks/useLiveTracking.js';
import {
  DHAKA_CENTER, normalizeCoords, haversineKm, formatDistance, estimateEtaMinutes, directionsUrl,
} from '../utils/geo.js';

function secondsAgo(at, now) {
  if (!at) return null;
  return Math.max(0, Math.round((now - at) / 1000));
}

function formatAgo(seconds) {
  if (seconds === null) return '';
  if (seconds < 5) return 'just now';
  if (seconds < 60) return `${seconds}s ago`;
  return `${Math.round(seconds / 60)} min ago`;
}

export default function LiveTrackingMap({ claimId, pickupCoords, pickupLabel = '', mode = 'donor', travellerName = 'Receiver' }) {
  const pickup = normalizeCoords(pickupCoords);
  const { status, position, travellerOnline, sharing, message, startSharing, stopSharing } = useLiveTracking(claimId);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const traveller = normalizeCoords(position);
  const distanceKm = pickup && traveller ? haversineKm(traveller, pickup) : null;
  const eta = distanceKm !== null ? estimateEtaMinutes(distanceKm) : null;
  const ago = secondsAgo(position?.at, now);
  const isLive = travellerOnline && ago !== null && ago < 45;

  const pickupIcon = useMemo(() => pinIcon('#ff5e1a'), []);
  const travellerIcon = useMemo(() => dotIcon(isLive ? 'traveller' : 'offline'), [isLive]);
  const points = [pickup, traveller].filter(Boolean);
  const fitKey = `${pickup ? 'p' : ''}${traveller ? 't' : ''}`; // refit only when a marker appears/disappears

  const isReceiver = mode === 'receiver';
  const directions = isReceiver ? directionsUrl(pickup, pickupLabel) : null;
  const center = pickup || traveller || DHAKA_CENTER;

  let headline;
  if (status === 'ended') headline = 'Pickup verified. Live tracking has ended.';
  else if (status === 'unavailable') headline = message;
  else if (status === 'connecting') headline = message || 'Connecting to live tracking…';
  else if (isReceiver) headline = sharing ? 'Sharing your live location with the donor.' : 'Your location is private until you start sharing.';
  else if (isLive) headline = `${travellerName} is on the way.`;
  else if (traveller) headline = `${travellerName} stopped sharing. Showing last known position.`;
  else headline = `Waiting for ${travellerName} to share their live location.`;

  return (
    <div className="fb-live-tracker">
      <div className="fb-live-tracker-stats" aria-live="polite">
        <span className={`fb-live-stat ${isLive ? 'is-live' : ''}`}>
          <span className="live-dot" />
          <span>{headline}</span>
        </span>
        {distanceKm !== null && (
          <span className="fb-live-stat">
            <span>Distance</span>
            <strong>{formatDistance(distanceKm)}</strong>
          </span>
        )}
        {eta !== null && (
          <span className="fb-live-stat" title="Straight-line estimate at typical Dhaka city speed">
            <span>ETA approx.</span>
            <strong>{eta} min</strong>
          </span>
        )}
        {ago !== null && (
          <span className="fb-live-stat">
            <span>Updated</span>
            <strong>{formatAgo(ago)}</strong>
          </span>
        )}
      </div>

      <div className="fb-map fb-live-tracker-map">
        <MapContainer center={[center.lat, center.lng]} zoom={15} scrollWheelZoom={false}>
          <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} />
          <FitBounds points={points} fitKey={fitKey} maxZoom={16} />
          <KeepInView point={traveller} anchor={pickup} />
          {pickup && (
            <Marker position={[pickup.lat, pickup.lng]} icon={pickupIcon}>
              <Tooltip direction="top" offset={[0, -30]}>Pickup point</Tooltip>
            </Marker>
          )}
          {traveller && (
            <>
              {position?.accuracy ? (
                <Circle
                  center={[traveller.lat, traveller.lng]}
                  radius={Math.min(position.accuracy, 300)}
                  pathOptions={{ color: '#2dd4bf', weight: 1, fillOpacity: 0.08 }}
                />
              ) : null}
              <Marker position={[traveller.lat, traveller.lng]} icon={travellerIcon} zIndexOffset={1000}>
                <Tooltip direction="top" offset={[0, -10]}>{isReceiver ? 'You' : travellerName}</Tooltip>
              </Marker>
              {pickup && (
                <Polyline
                  positions={[[traveller.lat, traveller.lng], [pickup.lat, pickup.lng]]}
                  pathOptions={{ color: '#2dd4bf', weight: 2, dashArray: '6 8', opacity: 0.7 }}
                />
              )}
            </>
          )}
        </MapContainer>
      </div>

      {!pickup && (
        <p className="fb-map-note">The donor did not pin this pickup on the map, so only the live position is shown.</p>
      )}

      <div className="fb-location-picker-toolbar">
        {isReceiver && (status === 'ready' || status === 'connecting' || sharing) && (
          sharing ? (
            <button type="button" className="fb-map-btn is-live" onClick={() => stopSharing()}>
              <Square size={12} />
              <span>Stop sharing location</span>
            </button>
          ) : (
            <button
              type="button"
              className="fb-map-btn is-primary"
              onClick={startSharing}
              disabled={status !== 'ready'}
            >
              {status === 'connecting' ? <Loader2 size={13} className="spinning" /> : <Radio size={13} />}
              <span>Share my live location</span>
            </button>
          )
        )}
        {directions && (
          <a className="fb-map-btn" href={directions} target="_blank" rel="noopener noreferrer">
            <Navigation size={12} />
            <span>Get directions</span>
          </a>
        )}
      </div>

      {isReceiver && message && status === 'ready' && (
        <p className="fb-map-note is-error" role="alert">{message}</p>
      )}
      {isReceiver && (status === 'ready' || status === 'connecting') && (
        <p className="fb-map-note">
          Only the donor of this listing can see your position, and only while you share. Sharing stops automatically when the pickup is verified or you leave this page.
        </p>
      )}
    </div>
  );
}

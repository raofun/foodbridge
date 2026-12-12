// Community feed as a map: one pin per listing that has a pickup pin, plus the user's GPS dot.
import { useMemo } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Circle } from 'react-leaflet';
import { ArrowRight, Navigation } from 'lucide-react';
import { TILE_URL, TILE_ATTRIBUTION, CATEGORY_COLORS, pinIcon, dotIcon, FitBounds } from './mapShared.jsx';
import { DHAKA_CENTER, normalizeCoords, formatDistance, haversineKm, directionsUrl } from '../utils/geo.js';

export default function FoodMap({ listings = [], userCoords = null, isClosed = () => false, onOpenListing }) {
  const pinned = useMemo(
    () => listings
      .map((item) => ({ item, coords: normalizeCoords(item.coords || item.pickupCoords) }))
      .filter((entry) => entry.coords),
    [listings],
  );
  const unpinnedCount = listings.length - pinned.length;

  const points = useMemo(() => {
    const open = pinned.filter(({ item }) => !isClosed(item)).map((p) => p.coords);
    const base = open.length ? open : pinned.map((p) => p.coords);
    return userCoords ? [userCoords, ...base] : base;
  }, [pinned, userCoords, isClosed]);
  const fitKey = `${pinned.map((p) => p.item._id).join(',')}|${userCoords ? `${userCoords.lat},${userCoords.lng}` : ''}`;

  const userIcon = useMemo(() => dotIcon('user'), []);

  return (
    <div>
      <div className="fb-map fb-food-map">
        <MapContainer center={[DHAKA_CENTER.lat, DHAKA_CENTER.lng]} zoom={12} scrollWheelZoom>
          <TileLayer url={TILE_URL} attribution={TILE_ATTRIBUTION} />
          <FitBounds points={points} fitKey={fitKey} maxZoom={15} />

          {userCoords && (
            <>
              {userCoords.accuracy ? (
                <Circle
                  center={[userCoords.lat, userCoords.lng]}
                  radius={Math.min(userCoords.accuracy, 500)}
                  pathOptions={{ color: '#3b82f6', weight: 1, fillOpacity: 0.08 }}
                />
              ) : null}
              <Marker position={[userCoords.lat, userCoords.lng]} icon={userIcon} zIndexOffset={1000} />
            </>
          )}

          {pinned.map(({ item, coords }) => {
            const closed = isClosed(item);
            const distance = item.distanceKm ?? (userCoords ? haversineKm(userCoords, coords) : null);
            const remaining = item.remainingQuantity ?? Math.max(0, (item.quantity || 0) - (item.claimedQuantity || 0));
            const directions = directionsUrl(coords);
            return (
              <Marker
                key={item._id}
                position={[coords.lat, coords.lng]}
                icon={pinIcon(CATEGORY_COLORS[item.category] || CATEGORY_COLORS.other, { muted: closed })}
                zIndexOffset={closed ? -100 : 0}
              >
                <Popup>
                  <div className="fb-food-map-popup">
                    <strong>{item.foodName}</strong>
                    <span className="meta">
                      {closed ? 'Pickup closed' : `${remaining} ${item.portionUnit || 'portions'} left`}
                      {' · '}
                      {item.category || 'meals'}
                    </span>
                    {distance !== null && <span className="dist">{formatDistance(distance)} away</span>}
                    {item.pickupLocation && <span className="meta">{item.pickupLocation}</span>}
                    <div className="actions">
                      {!closed && onOpenListing && (
                        <button type="button" className="fb-map-btn is-primary" onClick={() => onOpenListing(item)}>
                          <span>Details</span>
                          <ArrowRight size={12} />
                        </button>
                      )}
                      {directions && (
                        <a className="fb-map-btn" href={directions} target="_blank" rel="noopener noreferrer">
                          <Navigation size={12} />
                          <span>Directions</span>
                        </a>
                      )}
                    </div>
                  </div>
                </Popup>
              </Marker>
            );
          })}
        </MapContainer>
      </div>
      <p className="fb-map-note fb-food-map-footnote">
        {pinned.length} of {listings.length} listings shown on the map
        {unpinnedCount > 0 ? ` · ${unpinnedCount} have a text address only (switch to list view to see them)` : ''}.
      </p>
    </div>
  );
}

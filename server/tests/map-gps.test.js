// Automated tests for the free real-time map / GPS feature.
// Runner: Node.js built-in test runner (node:test). Run with: npm test (in /server)
// MongoDB calls are replaced with in-memory stubs so the tests run without a database.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

process.env.JWT_SECRET = 'test_secret_for_automated_tests_0123456789abcdef';

const { default: Listing } = await import('../src/models/Listing.js');
const { parseCoords, haversineKm, fromGeoPoint, toGeoPoint, parseRadiusKm } = await import('../src/utils/geo.js');
const { buildFeedFilter } = await import('../src/utils/listingFilter.js');
const { getPublicFeed } = await import('../src/controllers/foodListingController.js');
const { savePickupSchedule } = await import('../src/controllers/pickupScheduleController.js');
const { canTrackClaim, sanitizePosition, endTracking } = await import('../src/realtime/socket.js');

function mockRes() {
  return { statusCode: 200, body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; } };
}
// Chainable stub for Listing.find(...).select().sort().limit().populate().lean()
function query(value) {
  const q = { populate: () => q, select: () => q, sort: () => q, limit: () => q, lean: () => q,
    then: (res, rej) => Promise.resolve(value).then(res, rej) };
  return q;
}
const next = (err) => { if (err) throw err; };
const hour = 60 * 60 * 1000;

const DHANMONDI = { lat: 23.7550, lng: 90.3740 };
const GULSHAN = { lat: 23.7948, lng: 90.4144 };
const UTTARA = { lat: 23.8735, lng: 90.3890 };

describe('GPS-01 Coordinate helpers', () => {
  test('ATC-GPS-01: valid latitude/longitude (numbers or strings) are accepted', () => {
    assert.deepEqual(parseCoords(23.755, 90.374), { lat: 23.755, lng: 90.374 });
    assert.deepEqual(parseCoords('23.755', '90.374'), { lat: 23.755, lng: 90.374 });
  });
  test('ATC-GPS-02: missing or out-of-range coordinates are rejected', () => {
    assert.equal(parseCoords('', 90), null);
    assert.equal(parseCoords(null, null), null);
    assert.equal(parseCoords(95, 90), null);
    assert.equal(parseCoords(23, 200), null);
    assert.equal(parseCoords('abc', '90'), null);
  });
  test('ATC-GPS-03: Dhanmondi to Gulshan-2 is about 6 km', () => {
    const km = haversineKm(DHANMONDI, GULSHAN);
    assert.ok(km > 5.5 && km < 6.5, `expected ~6 km, got ${km}`);
  });
  test('ATC-GPS-04: GeoJSON round-trip keeps [lng, lat] order', () => {
    const point = toGeoPoint(DHANMONDI);
    assert.deepEqual(point, { type: 'Point', coordinates: [90.3740, 23.7550] });
    assert.deepEqual(fromGeoPoint(point), DHANMONDI);
    assert.equal(fromGeoPoint(undefined), null);
  });
  test('ATC-GPS-05: search radius is clamped to 0.5–50 km', () => {
    assert.equal(parseRadiusKm('5'), 5);
    assert.equal(parseRadiusKm(500), 50);
    assert.equal(parseRadiusKm(0.1), 0.5);
    assert.equal(parseRadiusKm('nope'), null);
  });
});

describe('GPS-02 Near-me feed', () => {
  test('ATC-GPS-06: lat/lng/radiusKm adds a $geoWithin filter on pickupCoords', async () => {
    const filter = await buildFeedFilter({ lat: '23.755', lng: '90.374', radiusKm: '5' });
    const sphere = filter.pickupCoords?.$geoWithin?.$centerSphere;
    assert.ok(sphere, 'expected a $centerSphere filter');
    assert.deepEqual(sphere[0], [90.374, 23.755]);
    assert.ok(Math.abs(sphere[1] - 5 / 6371) < 1e-9);
  });
  test('ATC-GPS-07: no radius or invalid coordinates means no geo filter', async () => {
    assert.equal((await buildFeedFilter({ lat: '23.7', lng: '90.4' })).pickupCoords, undefined);
    assert.equal((await buildFeedFilter({ lat: 'x', lng: '90.4', radiusKm: 5 })).pickupCoords, undefined);
  });
  test('ATC-GPS-08: sort=nearest orders listings by distance and returns distanceKm', async () => {
    const future = new Date(Date.now() + 3 * hour);
    const listing = (id, coords) => ({ _id: id, foodName: id, quantity: 5, claimedQuantity: 0, status: 'available',
      pickupDeadline: future, donor: { _id: 'd1', name: 'Donor', role: 'donor' },
      ...(coords ? { pickupCoords: toGeoPoint(coords) } : {}) });
    Listing.find = () => query([listing('uttara', UTTARA), listing('no-pin', null), listing('gulshan', GULSHAN)]);
    Listing.countDocuments = async () => 3;

    const res = mockRes();
    await getPublicFeed({ query: { lat: String(DHANMONDI.lat), lng: String(DHANMONDI.lng), sort: 'nearest' } }, res, next);

    const names = res.body.listings.map((l) => l.foodName);
    assert.deepEqual(names, ['gulshan', 'uttara', 'no-pin']);
    assert.ok(res.body.listings[0].distanceKm > 5.5 && res.body.listings[0].distanceKm < 6.5);
    assert.deepEqual(res.body.listings[0].coords, GULSHAN);
    assert.equal(res.body.listings[2].distanceKm, null);
  });
});

describe('GPS-03 Pickup map pin', () => {
  const donor = { id: 'd1', role: 'donor' };
  const listingDoc = () => ({ _id: 'l1', donor: 'd1', status: 'draft', preparedAt: new Date(),
    storageDetails: 'x', foodCondition: 'fresh',
    save: async function () { return this; }, populate: async function () { return this; } });
  const body = (o = {}) => ({ pickupLocation: 'Road 27, Dhanmondi',
    pickupOpensAt: new Date(Date.now() + hour).toISOString(),
    pickupClosesAt: new Date(Date.now() + 3 * hour).toISOString(), ...o });

  test('ATC-GPS-09: a valid pin is saved as a GeoJSON point', async () => {
    const l = listingDoc(); Listing.findById = async () => l;
    const res = mockRes();
    await savePickupSchedule({ user: donor, params: { id: 'l1' }, body: body({ pickupLat: 23.755, pickupLng: 90.374 }) }, res, next);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(l.pickupCoords, { type: 'Point', coordinates: [90.374, 23.755] });
    assert.deepEqual(res.body.pickupCoords, { lat: 23.755, lng: 90.374 });
  });
  test('ATC-GPS-10: an invalid pin is rejected (400)', async () => {
    Listing.findById = async () => listingDoc();
    const res = mockRes();
    await savePickupSchedule({ user: donor, params: { id: 'l1' }, body: body({ pickupLat: 123, pickupLng: 90.374 }) }, res, next);
    assert.equal(res.statusCode, 400);
  });
  test('ATC-GPS-11: no pin keeps the text-only behaviour', async () => {
    const l = listingDoc(); Listing.findById = async () => l;
    const res = mockRes();
    await savePickupSchedule({ user: donor, params: { id: 'l1' }, body: body() }, res, next);
    assert.equal(res.statusCode, 200);
    assert.equal(l.pickupCoords, undefined);
  });
});

describe('GPS-04 Live tracking permissions', () => {
  const claim = (o = {}) => ({ _id: 'c1', receiver: 'r1', status: 'reserved', ...o });
  const listing = { _id: 'l1', donor: { _id: 'd1' } };

  test('ATC-GPS-12: the claim receiver joins as receiver', () => {
    assert.equal(canTrackClaim({ id: 'r1' }, claim(), listing), 'receiver');
  });
  test('ATC-GPS-13: the listing donor joins as donor', () => {
    assert.equal(canTrackClaim({ id: 'd1' }, claim(), listing), 'donor');
  });
  test('ATC-GPS-14: any other account is refused', () => {
    assert.equal(canTrackClaim({ id: 'stranger' }, claim(), listing), null);
    assert.equal(canTrackClaim(null, claim(), listing), null);
  });
  test('ATC-GPS-15: completed or cancelled reservations cannot be tracked', () => {
    assert.equal(canTrackClaim({ id: 'r1' }, claim({ status: 'completed' }), listing), null);
    assert.equal(canTrackClaim({ id: 'd1' }, claim({ status: 'cancelled' }), listing), null);
  });
  test('ATC-GPS-16: GPS fixes are validated before being relayed', () => {
    const pos = sanitizePosition({ lat: 23.75, lng: 90.37, accuracy: 12, heading: 400, extra: 'x' });
    assert.equal(pos.lat, 23.75);
    assert.equal(pos.accuracy, 12);
    assert.equal(pos.heading, null);
    assert.equal(pos.extra, undefined);
    assert.equal(sanitizePosition({ lat: 'bad', lng: 90 }), null);
  });
  test('ATC-GPS-17: ending tracking is safe before the socket server starts', () => {
    assert.doesNotThrow(() => endTracking('c1', 'collected'));
  });
});

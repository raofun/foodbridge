// Automated tests for FR-04, FR-05, FR-06, FR-08, FR-09 (Sahmina Islam)
// Runner: Node.js built-in test runner (node:test). Run with: npm test (in /server)
// MongoDB calls are replaced with in-memory stubs so the tests run without a database.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

process.env.JWT_SECRET = 'test_secret_for_automated_tests_0123456789abcdef';

const { default: Listing } = await import('../src/models/Listing.js');
const { default: Claim } = await import('../src/models/Claim.js');
const { saveFoodInformation } = await import('../src/controllers/foodInformationController.js');
const { createListing, deleteListing } = await import('../src/controllers/foodListingController.js');
const { savePickupSchedule } = await import('../src/controllers/pickupScheduleController.js');
const { createClaim, cancelClaim } = await import('../src/controllers/claimController.js');

function mockRes() {
  return { statusCode: 200, body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; } };
}
function query(value) {
  const q = { populate: () => q, select: () => q, lean: () => q,
    then: (res, rej) => Promise.resolve(value).then(res, rej) };
  return q;
}
const next = (err) => { if (err) throw err; };
const donor = { id: 'd1', role: 'donor' };
const hour = 60 * 60 * 1000;
const listingDoc = (over = {}) => ({ _id: 'l1', donor: 'd1', quantity: 10, claimedQuantity: 0, portionUnit: 'boxes',
  status: 'draft', save: async function () { return this; }, populate: async function () { return this; },
  deleteOne: async () => {}, ...over });

describe('FR-04 Food Information', () => {
  test('ATC-20: receiver cannot save food information (403)', async () => {
    const res = mockRes();
    await saveFoodInformation({ user: { id: 'r1', role: 'receiver' }, params: { id: 'l1' }, body: {} }, res, next);
    assert.equal(res.statusCode, 403);
  });
  test('ATC-21: missing preparation time or storage details is rejected (400)', async () => {
    Listing.findOne = async () => listingDoc();
    const res = mockRes();
    await saveFoodInformation({ user: donor, params: { id: 'l1' }, body: { foodCondition: 'fresh' } }, res, next);
    assert.equal(res.statusCode, 400);
  });
  test('ATC-22: valid food information is saved on the listing', async () => {
    const l = listingDoc(); Listing.findOne = async () => l;
    const res = mockRes();
    await saveFoodInformation({ user: donor, params: { id: 'l1' }, body: {
      preparedAt: new Date(Date.now() - hour).toISOString(), storageDetails: 'Insulated boxes', foodCondition: 'fresh' } }, res, next);
    assert.equal(res.statusCode, 200);
    assert.equal(l.storageDetails, 'Insulated boxes');
    assert.equal(l.foodCondition, 'fresh');
  });
});

describe('FR-05 Food Listing & Creation', () => {
  test('ATC-23: receiver cannot create a listing (403)', async () => {
    const res = mockRes();
    await createListing({ user: { id: 'r1', role: 'receiver' }, body: {} }, res, next);
    assert.equal(res.statusCode, 403);
  });
  test('ATC-24: quantity below 1 is rejected (400)', async () => {
    const res = mockRes();
    await createListing({ user: donor, body: { foodName: 'Biryani', quantity: 0, portionUnit: 'boxes' } }, res, next);
    assert.equal(res.statusCode, 400);
  });
  test('ATC-25: valid listing is created as a draft (201)', async () => {
    let saved;
    Listing.create = async (doc) => { saved = doc; return listingDoc(doc); };
    const res = mockRes();
    await createListing({ user: donor, body: { foodName: 'Biryani', quantity: 30, portionUnit: 'boxes', category: 'meals' } }, res, next);
    assert.equal(res.statusCode, 201);
    assert.equal(saved.status, 'draft');
    assert.equal(saved.donor, 'd1');
  });
});

describe('FR-06 Pickup Scheduling', () => {
  const body = (o = {}) => ({ pickupLocation: 'Road 27, Dhanmondi',
    pickupOpensAt: new Date(Date.now() + hour).toISOString(), pickupClosesAt: new Date(Date.now() + 3 * hour).toISOString(), ...o });
  test('ATC-26: scheduling before food information is blocked (409)', async () => {
    Listing.findById = async () => listingDoc();
    const res = mockRes();
    await savePickupSchedule({ user: donor, params: { id: 'l1' }, body: body() }, res, next);
    assert.equal(res.statusCode, 409);
  });
  test('ATC-27: closing time before opening time is rejected (400)', async () => {
    Listing.findById = async () => listingDoc({ preparedAt: new Date(), storageDetails: 'x', foodCondition: 'fresh' });
    const res = mockRes();
    await savePickupSchedule({ user: donor, params: { id: 'l1' },
      body: body({ pickupClosesAt: new Date(Date.now() + 0.5 * hour).toISOString() }) }, res, next);
    assert.equal(res.statusCode, 400);
  });
  test('ATC-28: valid schedule publishes the listing as available', async () => {
    const l = listingDoc({ preparedAt: new Date(), storageDetails: 'x', foodCondition: 'fresh' });
    Listing.findById = async () => l;
    const res = mockRes();
    await savePickupSchedule({ user: donor, params: { id: 'l1' }, body: body() }, res, next);
    assert.equal(res.statusCode, 200);
    assert.equal(l.status, 'available');
    assert.equal(l.pickupLocation, 'Road 27, Dhanmondi');
  });
});

describe('FR-08 My Listings (delete)', () => {
  test('ATC-29: donor cannot delete another donor\'s listing (403)', async () => {
    Listing.findById = async () => listingDoc({ donor: 'someone-else' });
    const res = mockRes();
    await deleteListing({ user: donor, params: { id: 'l1' } }, res, next);
    assert.equal(res.statusCode, 403);
  });
  test('ATC-30: owner deletes own listing successfully', async () => {
    let deleted = false;
    Listing.findById = async () => listingDoc({ deleteOne: async () => { deleted = true; } });
    const res = mockRes();
    await deleteListing({ user: donor, params: { id: 'l1' } }, res, next);
    assert.equal(res.statusCode, 200);
    assert.equal(deleted, true);
  });
});

describe('FR-09 Food Claiming & Reservation', () => {
  const avail = (o = {}) => listingDoc({ status: 'available', donor: 'd1',
    pickupClosesAt: new Date(Date.now() + 3 * hour), pickupDeadline: new Date(Date.now() + 3 * hour), ...o });
  test('ATC-31: donor accounts cannot claim food (403)', async () => {
    const res = mockRes();
    await createClaim({ user: donor, params: { id: 'l1' }, body: { quantity: 1 } }, res, next);
    assert.equal(res.statusCode, 403);
  });
  test('ATC-32: claiming more portions than remain is rejected (400)', async () => {
    Listing.findById = async () => avail({ claimedQuantity: 8 });
    const res = mockRes();
    await createClaim({ user: { id: 'r1', role: 'receiver' }, params: { id: 'l1' }, body: { quantity: 5 } }, res, next);
    assert.equal(res.statusCode, 400);
  });
  test('ATC-33: valid claim is reserved and listing stock is updated (201)', async () => {
    const l = avail(); Listing.findById = async () => l;
    let created;
    Claim.create = async (doc) => { created = { _id: 'c1', ...doc }; return created; };
    Claim.findById = () => query({ ...created, listing: { quantity: 10, claimedQuantity: 4 } });
    const res = mockRes();
    await createClaim({ user: { id: 'r1', role: 'receiver' }, params: { id: 'l1' }, body: { quantity: 4 } }, res, next);
    assert.equal(res.statusCode, 201);
    assert.equal(created.status, 'reserved');
    assert.equal(l.claimedQuantity, 4);
    assert.ok(created.verificationHash);
  });
  test('ATC-34: cancelling a reservation returns portions to the listing', async () => {
    const claim = { _id: 'c1', listing: 'l1', quantity: 4, status: 'reserved', save: async () => {} };
    const l = avail({ claimedQuantity: 10, status: 'claimed' });
    Claim.findOne = async () => claim;
    Listing.findById = async () => l;
    Claim.findById = () => query(null);
    const res = mockRes();
    await cancelClaim({ user: { id: 'r1', role: 'receiver' }, params: { id: 'c1' } }, res, next);
    assert.equal(claim.status, 'cancelled');
    assert.equal(l.claimedQuantity, 6);
    assert.equal(l.status, 'available');
  });
});

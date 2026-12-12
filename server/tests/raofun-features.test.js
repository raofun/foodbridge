// Automated tests for FR-01, FR-02, FR-07, FR-10, FR-11 (Raofun Azad Piel)
// Runner: Node.js built-in test runner (node:test). Run with: npm test (in /server)
// MongoDB calls are replaced with in-memory stubs so the tests run without a database.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

process.env.JWT_SECRET = 'test_secret_for_automated_tests_0123456789abcdef';

const { default: User } = await import('../src/models/User.js');
const { default: Claim } = await import('../src/models/Claim.js');
const { register, login } = await import('../src/controllers/authController.js');
const { verifyPickupDirect } = await import('../src/controllers/pickupVerificationController.js');
const { default: requireAuth } = await import('../src/middleware/requireAuth.js');
const { default: requireAdmin } = await import('../src/middleware/requireAdmin.js');
const { buildFeedFilter } = await import('../src/utils/listingFilter.js');
const vc = await import('../src/utils/verificationCode.js');
const { validatePassword } = await import('../src/utils/passwordPolicy.js');

function mockRes() {
  return {
    statusCode: 200, body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}
// Chainable stub for mongoose queries (.populate().select().lean() then await)
function query(value) {
  const q = { populate: () => q, select: () => q, lean: () => q,
    then: (res, rej) => Promise.resolve(value).then(res, rej) };
  return q;
}
const next = (err) => { if (err) throw err; };

describe('FR-01 User Registration', () => {
  const STRONG = 'Str0ng!Passw0rd';
  let created;
  beforeEach(() => {
    created = null;
    User.exists = async () => null;
    User.create = async (doc) => { created = doc; return { ...doc, id: 'u1', status: 'active' }; };
  });
  test('ATC-01: valid registration returns 201 and a JWT token', async () => {
    const res = mockRes();
    await register({ body: { name: 'Test Donor', email: 'donor@test.com', password: STRONG, role: 'donor', acceptTerms: true } }, res, next);
    assert.equal(res.statusCode, 201);
    assert.ok(res.body.token);
    assert.equal(res.body.user.role, 'donor');
    assert.ok(created.termsAcceptedAt instanceof Date);
  });
  test('ATC-02: password shorter than 12 characters is rejected with 400', async () => {
    const res = mockRes();
    await register({ body: { name: 'A', email: 'a@test.com', password: 'Sh0rt!Pass1', role: 'donor', acceptTerms: true } }, res, next);
    assert.equal(res.statusCode, 400);
  });
  test('ATC-03: duplicate email is rejected with 409', async () => {
    User.exists = async () => ({ _id: 'existing' });
    const res = mockRes();
    await register({ body: { name: 'A', email: 'dup@test.com', password: STRONG, role: 'receiver', acceptTerms: true } }, res, next);
    assert.equal(res.statusCode, 409);
  });
  test('ATC-03a: password missing a required character type is rejected with 400', async () => {
    const weak = {
      uppercase: 'str0ng!passw0rd',
      lowercase: 'STR0NG!PASSW0RD',
      number: 'Strong!Password',
      special: 'Str0ngPassw0rd1',
    };
    for (const [missing, password] of Object.entries(weak)) {
      const res = mockRes();
      await register({ body: { name: 'A', email: 'a@test.com', password, role: 'donor', acceptTerms: true } }, res, next);
      assert.equal(res.statusCode, 400, `password without ${missing} should be rejected`);
      assert.equal(created, null);
    }
  });
  test('ATC-03b: registration without accepting the terms is rejected with 400', async () => {
    const res = mockRes();
    await register({ body: { name: 'A', email: 'a@test.com', password: STRONG, role: 'donor' } }, res, next);
    assert.equal(res.statusCode, 400);
    assert.match(res.body.message, /Terms of Service/);
    assert.equal(created, null);
  });
});

describe('Password policy', () => {
  test('exactly 12 characters with every character type passes', () => {
    assert.equal(validatePassword('Abcdefgh1!xy'), null);
  });
  test('a space or non-ASCII symbol counts as a special character', () => {
    assert.equal(validatePassword('Abcdefgh1 xy'), null);
    assert.equal(validatePassword('Abcdefgh1éxy'), null);
  });
  test('missing or non-string passwords fail', () => {
    assert.ok(validatePassword(''));
    assert.ok(validatePassword(undefined));
    assert.ok(validatePassword(12345678901234));
  });
});

describe('FR-02 User Login', () => {
  let hash;
  beforeEach(async () => { hash ??= await bcrypt.hash('password123', 4); });
  const userWith = (over = {}) => ({ id: 'u1', name: 'R', email: 'r@test.com', role: 'receiver', status: 'active', passwordHash: hash, ...over });
  test('ATC-04: correct credentials return a valid JWT', async () => {
    User.findOne = () => query(userWith());
    const res = mockRes();
    await login({ body: { email: 'r@test.com', password: 'password123' } }, res, next);
    assert.equal(res.statusCode, 200);
    assert.equal(jwt.verify(res.body.token, process.env.JWT_SECRET).sub, 'u1');
  });
  test('ATC-05: wrong password is rejected with 401', async () => {
    User.findOne = () => query(userWith());
    const res = mockRes();
    await login({ body: { email: 'r@test.com', password: 'wrongpass' } }, res, next);
    assert.equal(res.statusCode, 401);
  });
  test('ATC-06: suspended account is blocked with 403', async () => {
    User.findOne = () => query(userWith({ status: 'suspended' }));
    const res = mockRes();
    await login({ body: { email: 'r@test.com', password: 'password123' } }, res, next);
    assert.equal(res.statusCode, 403);
  });
});

describe('FR-07 Search & Filtering', () => {
  test('ATC-07: "available" filter limits results to available listings', async () => {
    const f = await buildFeedFilter({ availability: 'available' });
    assert.equal(f.status, 'available');
  });
  test('ATC-08: area alias and category filters are applied', async () => {
    const f = await buildFeedFilter({ area: 'dhanmondi', category: 'meals' });
    assert.equal(f.category, 'meals');
    assert.match('House 5, Lalmatia', new RegExp(f.pickupLocation.$regex, 'i'));
  });
  test('ATC-09: keyword search matches food name, description and location', async () => {
    User.find = () => query([]);
    const f = await buildFeedFilter({ search: 'biryani' });
    const or = f.$and[0].$or;
    assert.ok(or.some((c) => c.foodName) && or.some((c) => c.description) && or.some((c) => c.pickupLocation));
  });
});

describe('FR-10 Pickup Verification & Confirmation', () => {
  test('ATC-10: generated code is 6 characters from the safe alphabet', () => {
    const code = vc.generateVerificationCode();
    assert.match(code, /^[A-HJ-NP-Z2-9]{6}$/);
  });
  test('ATC-11: code encrypts and decrypts correctly; hash is stable', () => {
    const code = vc.generateVerificationCode();
    assert.equal(vc.decryptVerificationCode(vc.encryptVerificationCode(code)), code);
    assert.equal(vc.hashVerificationCode(code), vc.hashVerificationCode(code.toLowerCase()));
  });
  test('ATC-12: invalid code format is rejected with 400', async () => {
    const res = mockRes();
    await verifyPickupDirect({ user: { id: 'd1', role: 'donor' }, body: { code: 'AB1' } }, res, next);
    assert.equal(res.statusCode, 400);
  });
  test('ATC-13: unknown code returns 404', async () => {
    Claim.findOne = () => query(null);
    const res = mockRes();
    await verifyPickupDirect({ user: { id: 'd1', role: 'donor' }, body: { code: 'ABCDEF' } }, res, next);
    assert.equal(res.statusCode, 404);
  });
  test('ATC-14: a user who is not the donor or a volunteer gets 403', async () => {
    Claim.findOne = () => query({ listing: { _id: 'l1', donor: { _id: 'd1' } } });
    const res = mockRes();
    await verifyPickupDirect({ user: { id: 'x9', role: 'receiver' }, body: { code: 'ABCDEF' } }, res, next);
    assert.equal(res.statusCode, 403);
  });
  test('ATC-15: listing owner verifies a valid code; claim is completed and secrets wiped', async () => {
    const listing = { _id: 'l1', donor: { _id: 'd1' }, quantity: 5, claimedQuantity: 5, status: 'claimed', save: async () => {} };
    const claim = { _id: 'c1', listing, quantity: 5, status: 'reserved', verificationHash: 'h', verificationCode: 'enc', save: async () => {} };
    Claim.findOne = () => query(claim);
    Claim.find = async () => [claim];
    const res = mockRes();
    await verifyPickupDirect({ user: { id: 'd1', role: 'donor' }, body: { code: 'abc-def' } }, res, next);
    assert.equal(res.statusCode, 200);
    assert.equal(claim.status, 'completed');
    assert.equal(claim.verificationHash, null);
    assert.equal(claim.verificationCode, null);
    assert.equal(listing.status, 'completed');
  });
});

describe('FR-11 Admin Management (access control)', () => {
  test('ATC-16: non-admin user is denied admin routes with 403', () => {
    const res = mockRes(); let called = false;
    requireAdmin({ user: { role: 'donor' } }, res, () => { called = true; });
    assert.equal(res.statusCode, 403); assert.equal(called, false);
  });
  test('ATC-17: admin user is allowed through', () => {
    let called = false;
    requireAdmin({ user: { role: 'admin' } }, mockRes(), () => { called = true; });
    assert.equal(called, true);
  });
  test('ATC-18: suspended user token is blocked by requireAuth with 403', async () => {
    User.findById = async () => ({ id: 'u1', role: 'donor', status: 'suspended' });
    const token = jwt.sign({ sub: 'u1' }, process.env.JWT_SECRET);
    const res = mockRes();
    await requireAuth({ headers: { authorization: `Bearer ${token}` } }, res, () => {});
    assert.equal(res.statusCode, 403);
  });
  test('ATC-19: request without a token is rejected with 401', async () => {
    const res = mockRes();
    await requireAuth({ headers: {} }, res, () => {});
    assert.equal(res.statusCode, 401);
  });
});

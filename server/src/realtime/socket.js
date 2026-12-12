// Real-time pickup tracking over Socket.IO (self-hosted, free).
//
// Flow: the receiver opens their pickup pass and turns on "Share my live location".
// Their browser sends GPS fixes (location:update) to this server, which relays them
// only to the people in that claim's room: the receiver and the listing's donor.
//
// Privacy: sharing is opt-in, only the latest position is kept (in memory, never in
// MongoDB), it expires after POSITION_TTL_MS, and it is wiped when the pickup is verified.
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import User from '../models/User.js';
import Claim from '../models/Claim.js';
import { parseCoords } from '../utils/geo.js';

const POSITION_TTL_MS = 30 * 60 * 1000;
const MIN_UPDATE_INTERVAL_MS = 2000;

let io = null;
const lastPositions = new Map(); // claimId -> { lat, lng, accuracy, heading, speed, at }

const roomFor = (claimId) => `claim:${claimId}`;
const idOf = (value) => String(value?._id || value || '');

// Who may join a claim's tracking room, and as what. Returns 'receiver' | 'donor' | null.
export function canTrackClaim(user, claim, listing) {
  if (!user || !claim || !listing) return null;
  if (claim.status !== 'reserved') return null;
  const userId = idOf(user.id || user._id);
  if (!userId) return null;
  if (userId === idOf(claim.receiver)) return 'receiver';
  if (userId === idOf(listing.donor)) return 'donor';
  return null;
}

// Validates a GPS fix sent by a browser. Returns a clean object or null.
export function sanitizePosition(payload = {}) {
  const coords = parseCoords(payload.lat, payload.lng);
  if (!coords) return null;
  const finiteOrNull = (v, min, max) => {
    const n = Number(v);
    return v !== null && v !== undefined && Number.isFinite(n) && n >= min && n <= max ? n : null;
  };
  return {
    ...coords,
    accuracy: finiteOrNull(payload.accuracy, 0, 100000),
    heading: finiteOrNull(payload.heading, 0, 360),
    speed: finiteOrNull(payload.speed, 0, 100),
    at: Date.now(),
  };
}

function freshPosition(claimId) {
  const pos = lastPositions.get(claimId);
  if (!pos) return null;
  if (Date.now() - pos.at > POSITION_TTL_MS) {
    lastPositions.delete(claimId);
    return null;
  }
  return pos;
}

// Called by the verification controller when a pickup is completed.
export function endTracking(claimId, reason = 'ended') {
  const id = String(claimId);
  lastPositions.delete(id);
  if (!io) return;
  io.to(roomFor(id)).emit('tracking:ended', { claimId: id, reason });
  io.in(roomFor(id)).socketsLeave(roomFor(id));
}

async function authenticate(socket, next) {
  try {
    const token = String(socket.handshake.auth?.token || '').replace(/^Bearer\s+/i, '');
    if (!token) return next(new Error('unauthorized'));
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(payload.sub).select('name role status').lean();
    if (!user || user.status === 'suspended') return next(new Error('unauthorized'));
    socket.data.user = { id: String(user._id), name: user.name, role: user.role };
    socket.data.roles = new Map(); // claimId -> 'receiver' | 'donor'
    socket.data.lastUpdateAt = 0;
    next();
  } catch {
    next(new Error('unauthorized'));
  }
}

function reply(ack, body) {
  if (typeof ack === 'function') ack(body);
}

function onConnection(socket) {
  socket.on('tracking:join', async (payload = {}, ack) => {
    try {
      const claimId = String(payload.claimId || '');
      if (!mongoose.isValidObjectId(claimId)) return reply(ack, { ok: false, message: 'Invalid reservation.' });

      const claim = await Claim.findById(claimId).populate('listing', 'donor').lean();
      const role = canTrackClaim(socket.data.user, claim, claim?.listing);
      if (!role) return reply(ack, { ok: false, message: 'Live tracking is not available for this reservation.' });

      socket.data.roles.set(claimId, role);
      await socket.join(roomFor(claimId));
      reply(ack, { ok: true, role, position: freshPosition(claimId) });
    } catch {
      reply(ack, { ok: false, message: 'Could not join live tracking.' });
    }
  });

  socket.on('location:update', (payload = {}, ack) => {
    const claimId = String(payload.claimId || '');
    if (socket.data.roles.get(claimId) !== 'receiver' || !socket.rooms.has(roomFor(claimId))) {
      return reply(ack, { ok: false, message: 'Not sharing for this reservation.' });
    }
    const now = Date.now();
    if (now - socket.data.lastUpdateAt < MIN_UPDATE_INTERVAL_MS) return reply(ack, { ok: true, throttled: true });

    const position = sanitizePosition(payload);
    if (!position) return reply(ack, { ok: false, message: 'Invalid GPS position.' });

    socket.data.lastUpdateAt = now;
    lastPositions.set(claimId, position);
    io.to(roomFor(claimId)).emit('location:update', { claimId, position });
    reply(ack, { ok: true });
  });

  const stopSharing = (claimId, reason) => {
    if (socket.data.roles.get(claimId) !== 'receiver') return;
    io.to(roomFor(claimId)).emit('tracking:stopped', { claimId, reason });
  };

  socket.on('tracking:stop', (payload = {}) => {
    const claimId = String(payload.claimId || '');
    if (socket.data.roles.get(claimId) !== 'receiver') return;
    lastPositions.delete(claimId);
    stopSharing(claimId, 'stopped');
  });

  socket.on('tracking:leave', (payload = {}) => {
    const claimId = String(payload.claimId || '');
    socket.data.roles.delete(claimId);
    socket.leave(roomFor(claimId));
  });

  socket.on('disconnecting', () => {
    for (const [claimId, role] of socket.data.roles) {
      if (role === 'receiver') stopSharing(claimId, 'offline');
    }
  });
}

export function attachRealtime(httpServer, { isAllowedOrigin }) {
  io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
      credentials: true,
    },
  });
  io.use(authenticate);
  io.on('connection', onConnection);
  return io;
}

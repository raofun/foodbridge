// FoodBridge Express Application
import 'dotenv/config';
import http from 'node:http';
import express from 'express';
import cors from 'cors';
import { connectDB } from './config/db.js';
import errorHandler from './middleware/errorHandler.js';
import authRoutes from './routes/auth.js';
import listingRoutes from './routes/listings.js';
import claimRoutes from './routes/claims.js';
import pickupVerificationRoutes from './routes/pickupVerification.js';
import adminRoutes from './routes/admin.js';
import { ensureDefaultAdmin } from './utils/bootstrapAdmin.js';
import { attachRealtime } from './realtime/socket.js';

const app = express();


const rawOrigin = process.env.CLIENT_ORIGIN || '';
const configuredOrigins = rawOrigin.split(',').map(o => o.trim().replace(/\/+$/, '')).filter(Boolean);

// Shared by Express (REST) and Socket.IO (live tracking)
function isAllowedOrigin(origin) {
  if (!origin) return true;

  const cleanOrigin = origin.replace(/\/+$/, '');

  return (
    configuredOrigins.length === 0 ||
    configuredOrigins.includes('*') ||
    configuredOrigins.includes(cleanOrigin) ||
    cleanOrigin.endsWith('.vercel.app') ||
    cleanOrigin.includes('localhost') ||
    cleanOrigin.includes('127.0.0.1')
  );
}

app.use(cors({
  origin: (origin, callback) => callback(null, isAllowedOrigin(origin)),
  credentials: true,
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Root & Health Check Endpoints
app.get('/', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'foodbridge-api',
    message: 'FoodBridge API is live and healthy 🌿',
    endpoints: {
      health: '/api/health',
      feed: '/api/listings/feed',
    },
  });
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'foodbridge-api' });
});

// Route Handlers
app.use('/api/auth', authRoutes);
app.use('/api/listings', listingRoutes);
app.use('/api/claims', claimRoutes);
app.use('/api', pickupVerificationRoutes);
app.use('/api/admin', adminRoutes);

// Centralized Error Handling
app.use(errorHandler);

const port = Number(process.env.PORT || 4000);

async function start() {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error('Set JWT_SECRET to a random value of at least 32 characters in server/.env.');
  }

  await connectDB();
  await ensureDefaultAdmin();
  const httpServer = http.createServer(app);
  attachRealtime(httpServer, { isAllowedOrigin });
  httpServer.listen(port, '0.0.0.0', () => console.log(`FoodBridge API running on port ${port} (0.0.0.0:${port}) with live tracking`));
}

start().catch((error) => {
  console.error('Could not start FoodBridge API:', error.message);
  process.exit(1);
});

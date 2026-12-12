// Socket.IO client for live pickup tracking. Talks to the same Express server as api.js.
import { io } from 'socket.io-client';

const TOKEN_KEY = 'foodbridge-token';

function socketBaseUrl() {
  const raw = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000/api').replace(/\/+$/, '');
  return raw.replace(/\/api$/, '');
}

let socket = null;

// One shared, lazily created connection. The token is read on every (re)connect.
export function getSocket() {
  if (!socket) {
    socket = io(socketBaseUrl(), {
      autoConnect: false,
      withCredentials: true,
      // Polling first survives Render free-tier cold starts, then upgrades to WebSocket.
      transports: ['polling', 'websocket'],
      reconnectionDelay: 2000,
      reconnectionDelayMax: 10000,
      auth: (cb) => cb({ token: localStorage.getItem(TOKEN_KEY) || '' }),
    });
  }
  if (!socket.connected && !socket.active) socket.connect();
  return socket;
}

// Emits with an acknowledgement and a timeout, resolving to the server's reply.
export function emitWithAck(event, payload, timeoutMs = 15000) {
  const s = getSocket();
  return new Promise((resolve) => {
    s.timeout(timeoutMs).emit(event, payload, (err, response) => {
      if (err) resolve({ ok: false, message: 'Live tracking server is not responding yet.' });
      else resolve(response || { ok: false });
    });
  });
}

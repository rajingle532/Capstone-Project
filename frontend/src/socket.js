import { io } from 'socket.io-client';

/**
 * Resolves the Socket.IO server URL cleanly across localhost dev, Same-Origin Nginx (/), and split Vercel+Render HTTPS hosts.
 */
export function resolveSocketUrl() {
  const explicit = (import.meta.env.VITE_SOCKET_URL || '').trim();
  if (explicit) return explicit === '/' ? '/' : explicit.replace(/\/+$/, '');
  const apiUrl = (import.meta.env.VITE_API_URL || '').trim();
  if (apiUrl) {
    return apiUrl.replace(/\/api\/?$/, '') || '/';
  }
  return 'http://localhost:5000';
}

const SOCKET_URL = resolveSocketUrl();

let socketInstance = null;

function getStoredToken() {
  try {
    return sessionStorage.getItem('token') || localStorage.getItem('token') || '';
  } catch {
    return '';
  }
}

export function getSocket() {
  if (!socketInstance) {
    socketInstance = io(SOCKET_URL === '/' ? undefined : SOCKET_URL, {
      transports: ['websocket', 'polling'],
      autoConnect: true,
      auth: (cb) => cb({ token: getStoredToken() }),
    });
  }
  return socketInstance;
}

export function refreshSocketAuth() {
  const token = getStoredToken();
  if (!socketInstance) {
    return token ? getSocket() : null;
  }
  socketInstance.auth = { token };
  if (token) {
    if (socketInstance.connected) {
      socketInstance.disconnect();
    }
    socketInstance.connect();
  } else {
    socketInstance.disconnect();
  }
  return socketInstance;
}

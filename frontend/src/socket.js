import { io } from 'socket.io-client';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || 'http://localhost:5000';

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
    socketInstance = io(SOCKET_URL, {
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

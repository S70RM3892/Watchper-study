import { io } from 'socket.io-client';
import { randomToken } from './helpers.js';

let socketInstance = null;
let session = null;

// Identifies this page to the server across reconnects. Private: never shown to other members.
export const sessionKey = randomToken(32);

// Remember which room we are in, so a dropped connection rejoins it by itself
export function setSession(info) {
  session = info ? { ...info, sessionKey } : null;
}

export function getSession() {
  return session;
}

export function getSocket() {
  if (!socketInstance) {
    socketInstance = io({
      autoConnect: true,
      transports: ['websocket', 'polling'],
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      auth: (cb) => cb(session ? { rejoin: session } : {}),
    });
  }
  return socketInstance;
}

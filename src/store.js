// Ligação ao servidor (Worker + Durable Object, ver worker/index.js) por
// WebSocket. O servidor envia sempre o estado completo do que esta pessoa vê;
// o site só mostra esse estado e pede operações.

import { voterId } from './lib/identity.js';

const ADMIN_TOKEN_KEY = 'poll-position.admin-token';
const REQUEST_TIMEOUT_MS = 10_000;
const PING_EVERY_MS = 25_000;
const PONG_TIMEOUT_MS = 10_000;

/** Erro com uma mensagem pensada para ser mostrada a quem usa o site. */
export class UserError extends Error {}

function session(action) {
  try {
    return action(sessionStorage);
  } catch {
    return null;
  }
}

export function createStore(url = defaultUrl()) {
  let view = null; // último estado recebido do servidor
  let connected = false;
  let socket = null;
  let retryDelay = 500;
  let retryTimer = null;
  let pingTimer = null;
  let pongTimer = null;
  let nextId = 1;
  const pending = new Map(); // id -> { resolve, reject, timer }
  const subscribers = new Set();
  let current = { status: 'loading' };

  function notify() {
    current = view ? { status: 'ready', connected, ...view } : { status: 'loading', connected };
    for (const subscriber of subscribers) subscriber(current);
  }

  // --------------------------------------------------------------- ligação

  function connect() {
    clearTimeout(retryTimer);
    retryTimer = null;
    const ws = new WebSocket(url);
    socket = ws;

    ws.addEventListener('open', () => {
      if (socket !== ws) return;
      retryDelay = 500;
      ws.send(
        JSON.stringify({
          t: 'hello',
          voter: voterId(),
          token: session((s) => s.getItem(ADMIN_TOKEN_KEY)) ?? undefined,
        }),
      );
      schedulePing();
    });

    ws.addEventListener('message', (event) => {
      if (socket !== ws) return;
      clearTimeout(pongTimer);
      if (event.data === 'pong') return;
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message.t === 'state') {
        view = message.state;
        connected = true;
        notify();
      } else if (message.t === 'reply') {
        const request = pending.get(message.id);
        if (!request) return;
        pending.delete(message.id);
        clearTimeout(request.timer);
        request.resolve(message);
      } else if (message.t === 'session-expired') {
        session((s) => s.removeItem(ADMIN_TOKEN_KEY));
      }
    });

    ws.addEventListener('close', () => {
      if (socket !== ws) return;
      socket = null;
      connected = false;
      clearTimeout(pingTimer);
      clearTimeout(pongTimer);
      for (const [id, request] of pending) {
        clearTimeout(request.timer);
        request.reject(new UserError('A ligação ao servidor caiu. Tenta outra vez.'));
        pending.delete(id);
      }
      notify();
      retryTimer = setTimeout(connect, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 10_000);
    });
  }

  /** Verifica de vez em quando se a ligação ainda está viva. */
  function schedulePing() {
    clearTimeout(pingTimer);
    pingTimer = setTimeout(() => {
      if (socket?.readyState !== WebSocket.OPEN) return;
      socket.send('ping');
      pongTimer = setTimeout(() => socket?.close(), PONG_TIMEOUT_MS);
      schedulePing();
    }, PING_EVERY_MS);
  }

  /** Volta a ligar já, em vez de esperar, quando a página ou a rede regressam. */
  function reconnectNow() {
    if (!socket && retryTimer) connect();
  }
  window.addEventListener('online', reconnectNow);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') reconnectNow();
  });

  function request(message) {
    if (socket?.readyState !== WebSocket.OPEN || !connected) {
      return Promise.reject(new UserError('Sem ligação ao servidor. Tenta daqui a pouco.'));
    }
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new UserError('O servidor não respondeu. Tenta outra vez.'));
      }, REQUEST_TIMEOUT_MS);
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ ...message, id }));
    });
  }

  async function op(name, ...args) {
    const reply = await request({ t: 'op', op: name, args });
    if (reply.ok) return;
    if (reply.code === 'not-admin') session((s) => s.removeItem(ADMIN_TOKEN_KEY));
    throw new UserError(reply.error ?? 'Não foi possível concluir a operação.');
  }

  // ---------------------------------------------------------------- gestor

  /** Devolve true se a password estiver certa. */
  async function adminLogin(password) {
    const reply = await request({ t: 'login', password });
    if (reply.ok) {
      session((s) => s.setItem(ADMIN_TOKEN_KEY, reply.token));
      return true;
    }
    if (reply.code === 'wrong-password') return false;
    throw new UserError(reply.error ?? 'Não foi possível verificar a password.');
  }

  function adminLogout() {
    session((s) => s.removeItem(ADMIN_TOKEN_KEY));
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ t: 'logout' }));
  }

  connect();

  return {
    getState: () => current,
    subscribe(subscriber) {
      subscribers.add(subscriber);
      return () => subscribers.delete(subscriber);
    },
    addAnswer: (questionId, text) => op('addAnswer', questionId, text),
    toggleVote: (questionId, answerId) => op('toggleVote', questionId, answerId),
    adminLogin,
    adminLogout,
    admin: {
      /** options: { kind: 'open' | 'choice', choices: string[], voteLimit: 1–3 } */
      addQuestion: (text, options = {}) => op('addQuestion', text, options),
      addChoice: (questionId, text) => op('addChoice', questionId, text),
      editQuestion: (id, text) => op('editQuestion', id, text),
      deleteQuestion: (id) => op('deleteQuestion', id),
      moveQuestion: (id, direction) => op('moveQuestion', id, direction),
      deleteAnswer: (questionId, answerId) => op('deleteAnswer', questionId, answerId),
      setVotesMode: (mode) => op('setVotesMode', mode),
      setTheme: (id) => op('setTheme', id),
      setRevealed: (id, revealed) => op('setRevealed', id, revealed),
    },
  };
}

function defaultUrl() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${location.host}/api/ws`;
}

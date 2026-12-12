// Base de dados de demonstração: guarda tudo no localStorage deste browser.
// É usada quando o site é construído sem FIREBASE_DATABASE_URL, para se poder
// experimentar a interface. Nada é partilhado com outras pessoas e as regras
// de segurança não são aplicadas (apenas a password de gestor é simulada).

import { deriveAdminKey } from '../lib/admin-key.js';
import { DEMO_PASSWORD } from './demo-password.js';

const STORAGE_KEY = 'poll-position.demo';

function load() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
  } catch {
    return {};
  }
}

function valueAt(tree, path) {
  let node = tree;
  for (const key of path.split('/').filter(Boolean)) {
    if (node === null || typeof node !== 'object') return null;
    node = node[key];
  }
  return node ?? null;
}

function setAt(tree, path, value) {
  const keys = path.split('/').filter(Boolean);
  const trail = [];
  let node = tree;
  for (const key of keys.slice(0, -1)) {
    if (node[key] === null || typeof node[key] !== 'object') node[key] = {};
    trail.push([node, key]);
    node = node[key];
  }
  const last = keys.at(-1);
  if (value === null) {
    delete node[last];
    // Tal como na Firebase, nós vazios deixam de existir.
    for (const [parent, key] of trail.reverse()) {
      if (Object.keys(parent[key]).length > 0) break;
      delete parent[key];
    }
  } else {
    node[last] = value;
  }
}

export function createLocalDb() {
  let tree = load();
  const listeners = new Set();
  const adminKey = deriveAdminKey(DEMO_PASSWORD);
  let counter = 0;

  const emit = () => {
    for (const listener of listeners) listener.onData(structuredClone(valueAt(tree, listener.path)));
  };

  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) {
      tree = load();
      emit();
    }
  });

  return {
    kind: 'demo',

    onValue(path, onData) {
      const listener = { path, onData };
      listeners.add(listener);
      queueMicrotask(() => {
        if (listeners.has(listener)) onData(structuredClone(valueAt(tree, path)));
      });
      return () => listeners.delete(listener);
    },

    async get(path) {
      if (path.startsWith('adm/') && path !== `adm/${await adminKey}`) {
        throw new Error('Permission denied');
      }
      return structuredClone(valueAt(tree, path));
    },

    async update(updates) {
      for (const [path, value] of Object.entries(updates)) setAt(tree, path, value);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(tree));
      } catch {
        // Sem localStorage os dados vivem só em memória.
      }
      emit();
    },

    newKey() {
      return `${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    },

    serverTime() {
      return Date.now();
    },

    onConnection(callback) {
      callback(true);
      return () => {};
    },
  };
}

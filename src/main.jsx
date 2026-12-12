import { render } from 'preact';

import { App } from './app.jsx';
import { createStore } from './store.js';
import './style.css';
import './themes.css';

// Definido no build (CI/CD). Sem ele, o site corre em modo de demonstração.
const databaseURL = (import.meta.env.VITE_FIREBASE_DATABASE_URL ?? '').trim();

async function start() {
  const db = databaseURL
    ? (await import('./db/firebase.js')).createFirebaseDb(databaseURL)
    : (await import('./db/local.js')).createLocalDb();
  render(<App store={createStore(db)} />, document.getElementById('app'));
}

start();

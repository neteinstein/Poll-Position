// Ligação à Firebase Realtime Database (sem autenticação: ver database.rules.mjs).

import { initializeApp } from 'firebase/app';
import { get, getDatabase, onValue, push, ref, serverTimestamp, update } from 'firebase/database';

export function createFirebaseDb(databaseURL) {
  const db = getDatabase(initializeApp({ databaseURL }));

  return {
    kind: 'firebase',

    /** Observa um caminho. Devolve a função que cancela a subscrição. */
    onValue(path, onData, onError) {
      return onValue(
        ref(db, path),
        (snapshot) => onData(snapshot.val()),
        (error) => onError?.(error),
      );
    },

    async get(path) {
      return (await get(ref(db, path))).val();
    },

    /** Escrita atómica em vários caminhos (valor null apaga). */
    update(updates) {
      return update(ref(db), updates);
    },

    newKey() {
      return push(ref(db)).key;
    },

    serverTime() {
      return serverTimestamp();
    },

    onConnection(callback) {
      return onValue(ref(db, '.info/connected'), (snapshot) => callback(snapshot.val() === true));
    },
  };
}

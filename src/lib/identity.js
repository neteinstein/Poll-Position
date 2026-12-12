// Identidade anónima de quem vota, guardada apenas neste browser.
//
// Para cada pergunta é gerado um par aleatório { pid, secret }:
//  * pid    — identificador público dos votos nessa pergunta;
//  * secret — prova de que os votos são nossos (ver database.rules.mjs).
// Usar um pid diferente por pergunta impede que os votos de uma pergunta já
// revelada permitam espreitar os de outra ainda oculta.

const STORAGE_KEY = 'poll-position.voter';

// Usado apenas se o localStorage não estiver disponível (ex.: modo privado
// restrito): a identidade dura então só até fechar a página.
const fallback = {};
let storageWorks = true;

function read() {
  if (storageWorks) {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) ?? {};
    } catch {
      storageWorks = false;
    }
  }
  return fallback;
}

function write(identities) {
  if (!storageWorks) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(identities));
  } catch {
    storageWorks = false;
    Object.assign(fallback, identities);
  }
}

export function randomHex(bytes = 16) {
  const buffer = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(buffer, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Lê sempre do localStorage, para que vários separadores do mesmo browser
 * partilhem a mesma identidade (e os mesmos 3 votos).
 */
export function identityFor(questionId) {
  const identities = read();
  if (!identities[questionId]) {
    identities[questionId] = { pid: randomHex(), secret: randomHex() };
    write(identities);
  }
  return identities[questionId];
}

/** Avisa quando outro separador altera as identidades guardadas. */
export function onIdentityChange(callback) {
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY || event.key === null) callback();
  });
}

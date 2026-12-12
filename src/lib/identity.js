// Identidade anónima de quem vota, guardada apenas neste browser.
//
// É um valor aleatório que só o servidor conhece (nunca é mostrado a mais
// ninguém): é com ele que o servidor sabe quais são os nossos votos e garante
// o limite de votos por pergunta. Vários separadores do mesmo browser
// partilham a mesma identidade (e os mesmos votos).

const STORAGE_KEY = 'poll-position.voter-id';

function randomHex(bytes) {
  const buffer = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(buffer, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Usado se o localStorage não estiver disponível: dura até fechar a página.
let fallback = null;

export function voterId() {
  try {
    let id = localStorage.getItem(STORAGE_KEY);
    if (!/^[0-9a-f]{32}$/.test(id ?? '')) {
      id = randomHex(16);
      localStorage.setItem(STORAGE_KEY, id);
    }
    return id;
  } catch {
    fallback ??= randomHex(16);
    return fallback;
  }
}

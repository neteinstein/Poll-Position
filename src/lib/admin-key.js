// Deriva a "chave de gestor" a partir da password mestra.
//
// O mesmo código corre no browser (quando o gestor escreve a password) e no
// CI/CD (para publicar as regras da base de dados), por isso o resultado tem
// de ser idêntico nos dois lados. A chave nunca é incluída no site: só existe
// nas regras da base de dados, que não são públicas.

const SALT = 'poll-position/admin-key/v1';
const ITERATIONS = 200_000;

export async function deriveAdminKey(password) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Este browser não suporta Web Crypto (é necessário HTTPS).');
  }
  const encoder = new TextEncoder();
  const material = await subtle.importKey(
    'raw',
    encoder.encode(String(password).normalize('NFKC')),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(SALT), iterations: ITERATIONS },
    material,
    256,
  );
  return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
}

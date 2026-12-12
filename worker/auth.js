// Password mestra e sessão de gestor.
//
// A password vive só no secret ADMIN_PASSWORD do Worker. Quando o gestor entra,
// recebe um "token de sessão" = HMAC-SHA256(password, texto fixo). O token
// fica no sessionStorage do separador e deixa de valer quando a password muda.

const SESSION_LABEL = 'poll-position/admin-session/v1';
const encoder = new TextEncoder();

function hex(buffer) {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Compara duas strings sem revelar, pelo tempo, onde diferem. */
function sameText(a, b) {
  const x = encoder.encode(String(a));
  const y = encoder.encode(String(b));
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

async function sessionToken(password) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return hex(await crypto.subtle.sign('HMAC', key, encoder.encode(SESSION_LABEL)));
}

export function passwordConfigured(env) {
  return typeof env.ADMIN_PASSWORD === 'string' && env.ADMIN_PASSWORD.length > 0;
}

/** Devolve o token de sessão se a password estiver certa, ou null. */
export async function login(env, password) {
  if (!passwordConfigured(env)) return null;
  const typed = String(password ?? '').normalize('NFKC');
  if (!sameText(typed, env.ADMIN_PASSWORD.normalize('NFKC'))) return null;
  return sessionToken(env.ADMIN_PASSWORD.normalize('NFKC'));
}

export async function validToken(env, token) {
  if (!passwordConfigured(env) || typeof token !== 'string' || !token) return false;
  return sameText(token, await sessionToken(env.ADMIN_PASSWORD.normalize('NFKC')));
}

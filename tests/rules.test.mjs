// Testes das regras de segurança, corridos contra o emulador da Realtime
// Database (`npm test`). Usam a API REST sem autenticação, tal como um
// visitante anónimo (ou um atacante) faria.

import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';

import { buildRules } from '../database.rules.mjs';
import { deriveAdminKey } from '../src/lib/admin-key.js';

const HOST = process.env.FIREBASE_DATABASE_EMULATOR_HOST ?? '127.0.0.1:9000';
const NS = 'poll-position-rules-test';
const url = (path) => `http://${HOST}/${path}.json?ns=${NS}`;
const OWNER = { Authorization: 'Bearer owner' };
const NOW = { '.sv': 'timestamp' };

let KEY;
let WRONG_KEY;
let nonce = 0;
const nextNonce = () => `n${++nonce}`;

async function request(method, path, body, headers = {}) {
  const res = await fetch(url(path), {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { ok: res.ok, status: res.status, body: await res.json().catch(() => null) };
}

const read = (path) => request('GET', path);
/** Escrita multi-caminho na raiz, como faz o site. */
const update = (updates) => request('PATCH', '', updates);
/** Escrita do gestor: inclui o carimbo. */
const adminUpdate = (updates, key = KEY) => update({ [`adm/${key}`]: nextNonce(), ...updates });

const allowed = async (promise, message) => {
  const res = await promise;
  assert.equal(res.ok, true, `${message ?? 'devia ser permitido'} (HTTP ${res.status})`);
  return res;
};
const denied = async (promise, message) => {
  const res = await promise;
  assert.equal(res.status, 401, `${message ?? 'devia ser recusado'} (HTTP ${res.status})`);
  return res;
};

const question = (text, extra = {}) => ({ text, order: 1, revealed: false, ...extra });
const VOTER = { pid: 'p'.repeat(32), secret: 's'.repeat(32) };
const OTHER = { pid: 'o'.repeat(32), secret: 'x'.repeat(32) };

/** Voto de um votante: carimbo + slot na mesma operação. */
const vote = (voter, qid, slot, aid, secret = voter.secret) =>
  update({
    [`auth/${qid}/${voter.pid}`]: { s: secret, n: nextNonce() },
    [`votes/${qid}/${voter.pid}/${slot}`]: aid,
  });

before(async () => {
  KEY = await deriveAdminKey('password-de-teste');
  WRONG_KEY = await deriveAdminKey('password-errada');
  const res = await request('PUT', '.settings/rules', buildRules(KEY), OWNER);
  assert.equal(res.ok, true, 'não foi possível carregar as regras no emulador');
});

beforeEach(async () => {
  await request('PUT', '', null, OWNER);
  // Estado base: uma pergunta com três respostas.
  await allowed(adminUpdate({ 'pub/questions/q1': question('Pergunta 1') }));
  for (const aid of ['a1', 'a2', 'a3', 'a4']) {
    await allowed(update({ [`pub/answers/q1/${aid}`]: { text: `Resposta ${aid}`, at: NOW } }));
  }
});

test('leitura: só /pub é público', async () => {
  await allowed(read('pub'));
  await denied(read(''));
  await denied(read('adm'));
  await denied(read('auth'));
  await denied(read('auth/q1'));
  await denied(read('votes'));
});

test('gestor: a password errada não abre nada', async () => {
  await allowed(read(`adm/${KEY}`), 'a chave certa deve conseguir ler o carimbo');
  await denied(read(`adm/${WRONG_KEY}`));
  await denied(adminUpdate({ 'pub/questions/q2': question('Intrusa') }, WRONG_KEY));
  await denied(update({ [`adm/${WRONG_KEY}`]: 'x' }));
});

test('gestor: escritas reservadas exigem o carimbo na mesma operação', async () => {
  await denied(update({ 'pub/questions/q2': question('Sem carimbo') }));
  await denied(update({ 'pub/questions/q1/text': 'Alterada' }));
  await denied(update({ 'pub/settings/votesMode': 'reveal' }));
  await denied(update({ 'pub/questions/q1': null }));
  await denied(update({ 'pub/answers/q1/a1': null }), 'só o gestor apaga respostas');
  await denied(update({ 'pub/answers/q1': null }));
  await denied(update({ pub: null }));
  await denied(update({ 'votes/q1': null }));
  await denied(update({ votes: null }));
  await denied(update({ 'auth/q1': null }));
  await denied(update({ auth: null }));

  await allowed(adminUpdate({ 'pub/questions/q2': question('Com carimbo') }));
  await allowed(adminUpdate({ 'pub/settings/votesMode': 'reveal' }));
  await allowed(adminUpdate({ 'pub/questions/q1/revealed': true }));
  await allowed(adminUpdate({ 'pub/answers/q1/a1': null }));
});

test('gestor: o carimbo tem mesmo de mudar', async () => {
  const stamp = (await read(`adm/${KEY}`)).body;
  await denied(update({ [`adm/${KEY}`]: stamp, 'pub/questions/q2': question('Carimbo repetido') }));
});

test('gestor: os dados são validados', async () => {
  await denied(adminUpdate({ 'pub/questions/q2': { text: 'Incompleta' } }));
  await denied(adminUpdate({ 'pub/questions/q2': question('') }));
  await denied(adminUpdate({ 'pub/questions/q2': question('x'.repeat(301)) }));
  await denied(adminUpdate({ 'pub/questions/q2': question('Extra', { hack: true }) }));
  await denied(adminUpdate({ 'pub/settings/votesMode': 'talvez' }));
  await denied(adminUpdate({ 'pub/settings/outra': 1 }));
});

test('gestor: só o gestor escolhe o tema', async () => {
  await denied(update({ 'pub/settings/theme': 'crowd' }));
  await allowed(adminUpdate({ 'pub/settings/theme': 'crowd' }));
  assert.equal((await read('pub/settings/theme')).body, 'crowd');
  await denied(adminUpdate({ 'pub/settings/theme': 'Não é um tema!' }));
  await denied(adminUpdate({ 'pub/settings/theme': 42 }));
  await denied(adminUpdate({ 'pub/settings/theme': { id: 'crowd' } }));
  await denied(adminUpdate({ 'pub/settings/theme': 'x'.repeat(21) }));
});

test('gestor: apagar uma pergunta limpa respostas, votos e carimbos', async () => {
  await allowed(vote(VOTER, 'q1', '0', 'a1'));
  await allowed(
    adminUpdate({
      'pub/questions/q1': null,
      'pub/answers/q1': null,
      'votes/q1': null,
      'auth/q1': null,
    }),
  );
  const pub = (await read('pub')).body;
  assert.equal(pub?.questions, undefined);
  assert.equal(pub?.answers, undefined);
  const all = (await request('GET', '', undefined, OWNER)).body;
  assert.equal(all?.votes, undefined);
  assert.equal(all?.auth, undefined);
});

test('respostas: qualquer pessoa cria, ninguém altera', async () => {
  await allowed(update({ 'pub/answers/q1/novo': { text: 'Nova resposta', at: NOW } }));
  await denied(update({ 'pub/answers/q1/novo': { text: 'Reescrita', at: NOW } }));
  await denied(update({ 'pub/answers/q1/novo/text': 'Reescrita' }));
  await denied(update({ 'pub/answers/q1/novo': null }));
});

test('respostas: validação', async () => {
  await denied(update({ 'pub/answers/naoexiste/a1': { text: 'Órfã', at: NOW } }));
  await denied(update({ 'pub/answers/q1/b1': { text: '', at: NOW } }));
  await denied(update({ 'pub/answers/q1/b1': { text: 'x'.repeat(281), at: NOW } }));
  await denied(update({ 'pub/answers/q1/b1': { text: 'Sem data' } }));
  await denied(update({ 'pub/answers/q1/b1': { text: 'Data falsa', at: 1 } }));
  await denied(update({ 'pub/answers/q1/b1': { text: 'Extra', at: NOW, votes: 99 } }));
  await denied(update({ 'pub/answers/q1/b1': { text: 42, at: NOW } }));
  await allowed(update({ 'pub/answers/q1/b1': { text: 'x'.repeat(280), at: NOW } }));
});

test('votos: no máximo 3 por pessoa e um por resposta', async () => {
  await allowed(vote(VOTER, 'q1', '0', 'a1'));
  await allowed(vote(VOTER, 'q1', '1', 'a2'));
  await denied(vote(VOTER, 'q1', '2', 'a1'), 'a mesma resposta não pode ter dois votos da mesma pessoa');
  await allowed(vote(VOTER, 'q1', '2', 'a3'));
  await denied(vote(VOTER, 'q1', '3', 'a4'), 'não existe quarto voto');
  await denied(vote(VOTER, 'q1', '10', 'a4'));
  await denied(vote(VOTER, 'q1', 'x', 'a4'));

  // Trocar um voto de sítio e retirar um voto.
  await allowed(vote(VOTER, 'q1', '2', 'a4'));
  await allowed(vote(VOTER, 'q1', '0', null));
  assert.deepEqual((await read(`votes/q1/${VOTER.pid}`)).body, [null, 'a2', 'a4']);
});

test('votos: validação', async () => {
  await denied(vote(VOTER, 'q1', '0', 'naoexiste'));
  await denied(vote(VOTER, 'naoexiste', '0', 'a1'));
  await denied(vote(VOTER, 'q1', '0', 5));
  await denied(vote(VOTER, 'q1', '0', { a1: true }));
});

test('votos: ninguém mexe nos votos dos outros', async () => {
  await allowed(vote(VOTER, 'q1', '0', 'a1'));

  // Sem carimbo.
  await denied(update({ [`votes/q1/${VOTER.pid}/0`]: 'a2' }));
  await denied(update({ [`votes/q1/${VOTER.pid}/1`]: 'a2' }));
  await denied(update({ [`votes/q1/${VOTER.pid}/0`]: null }));
  await denied(update({ [`votes/q1/${VOTER.pid}`]: null }));
  // Com o segredo errado.
  await denied(vote(VOTER, 'q1', '1', 'a2', 'segredo-errado-0000'));
  await denied(update({ [`auth/q1/${VOTER.pid}`]: { s: 'segredo-errado-0000', n: 'z' } }));
  await denied(update({ [`auth/q1/${VOTER.pid}`]: null }));
  // O carimbo de outro votante não serve.
  await denied(
    update({
      [`auth/q1/${OTHER.pid}`]: { s: OTHER.secret, n: nextNonce() },
      [`votes/q1/${VOTER.pid}/1`]: 'a2',
    }),
  );
  // O carimbo tem de mudar.
  const all = (await request('GET', `auth/q1/${VOTER.pid}`, undefined, OWNER)).body;
  await denied(
    update({ [`auth/q1/${VOTER.pid}`]: all, [`votes/q1/${VOTER.pid}/1`]: 'a2' }),
    'carimbo repetido não autoriza',
  );

  assert.deepEqual((await read(`votes/q1/${VOTER.pid}`)).body, ['a1']);
  await allowed(vote(OTHER, 'q1', '0', 'a1'));
});

test('votos: o registo do votante é validado', async () => {
  await denied(update({ [`auth/q1/${VOTER.pid}`]: { s: 'curto', n: 'a' } }));
  await denied(update({ [`auth/q1/${VOTER.pid}`]: { s: VOTER.secret } }));
  await denied(update({ [`auth/q1/${VOTER.pid}`]: { s: VOTER.secret, n: 'a', extra: 1 } }));
  await denied(update({ [`auth/naoexiste/${VOTER.pid}`]: { s: VOTER.secret, n: 'a' } }));
});

test('visibilidade: contagem pública no modo "sempre"', async () => {
  await allowed(vote(VOTER, 'q1', '0', 'a1'));
  await allowed(read('votes/q1'));
  await allowed(adminUpdate({ 'pub/settings/votesMode': 'always' }));
  await allowed(read('votes/q1'));
});

test('visibilidade: no modo "revelar" a contagem fica oculta até o gestor revelar', async () => {
  await allowed(vote(VOTER, 'q1', '0', 'a1'));
  await allowed(adminUpdate({ 'pub/settings/votesMode': 'reveal' }));

  await denied(read('votes/q1'), 'a contagem devia estar oculta');
  await denied(read('votes'));
  // Cada pessoa continua a ver (e a poder mudar) os seus próprios votos.
  assert.deepEqual((await allowed(read(`votes/q1/${VOTER.pid}`))).body, ['a1']);
  await allowed(vote(VOTER, 'q1', '1', 'a2'));

  await allowed(adminUpdate({ 'pub/questions/q1/revealed': true }));
  const votes = (await allowed(read('votes/q1'))).body;
  assert.deepEqual(votes, { [VOTER.pid]: ['a1', 'a2'] });

  await allowed(adminUpdate({ 'pub/questions/q1/revealed': false }));
  await denied(read('votes/q1'));
});

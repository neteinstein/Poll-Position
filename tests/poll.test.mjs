// Testa a lógica do servidor (worker/poll.js, ops.js, auth.js) com SQLite
// verdadeiro (node:sqlite), sem precisar do runtime da Cloudflare.

import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, test } from 'node:test';

import { login, validToken } from '../worker/auth.js';
import { runOp } from '../worker/ops.js';
import { PollState, UserError } from '../worker/poll.js';

/** Imita ctx.storage.sql.exec por cima do node:sqlite. */
function sqlOver(db) {
  return {
    exec(query, ...binds) {
      const statement = db.prepare(query);
      const reading = /^\s*SELECT/i.test(query);
      const rows = reading ? statement.all(...binds) : (statement.run(...binds), []);
      return { toArray: () => rows.map((row) => ({ ...row })) };
    },
  };
}

const ALICE = 'a'.repeat(32);
const BOB = 'b'.repeat(32);
const admin = { voter: ALICE, isAdmin: true };
const alice = { voter: ALICE, isAdmin: false };
const bob = { voter: BOB, isAdmin: false };

let db;
let poll;
let clock;

function reload() {
  poll = new PollState(sqlOver(db), () => clock++);
}

function firstQuestion(who = alice) {
  return poll.view(who).questions[0];
}

beforeEach(() => {
  db = new DatabaseSync(':memory:');
  clock = 1000;
  reload();
  runOp(poll, admin, 'addQuestion', ['  O que   melhorar? ']);
});

describe('perguntas e respostas', () => {
  test('o texto é limpo e tudo sobrevive a reiniciar o objeto', () => {
    const { id } = firstQuestion();
    runOp(poll, alice, 'addAnswer', [id, 'Mais café']);
    reload();
    const question = firstQuestion();
    assert.equal(question.text, 'O que melhorar?');
    assert.deepEqual(
      question.answers.map((a) => a.text),
      ['Mais café'],
    );
  });

  test('respostas vazias ou longas demais são recusadas', () => {
    const { id } = firstQuestion();
    assert.throws(() => runOp(poll, alice, 'addAnswer', [id, '   ']), UserError);
    assert.throws(() => runOp(poll, alice, 'addAnswer', [id, 'x'.repeat(281)]), UserError);
  });

  test('só o gestor gere perguntas, respostas e definições', () => {
    const { id } = firstQuestion();
    runOp(poll, alice, 'addAnswer', [id, 'Resposta']);
    const answerId = firstQuestion().answers[0].id;
    for (const [op, args] of [
      ['addQuestion', ['Outra']],
      ['editQuestion', [id, 'Mudada']],
      ['deleteQuestion', [id]],
      ['deleteAnswer', [id, answerId]],
      ['setVotesMode', ['reveal']],
      ['setTheme', ['neon']],
      ['setRevealed', [id, true]],
      ['moveQuestion', [id, 1]],
    ]) {
      assert.throws(() => runOp(poll, alice, op, args), { code: 'not-admin' }, op);
    }
    assert.equal(poll.view(alice).questions.length, 1);
  });

  test('o gestor reordena e apaga perguntas (com respostas e votos)', () => {
    runOp(poll, admin, 'addQuestion', ['Segunda']);
    const [first, second] = poll.view(alice).questions;
    runOp(poll, admin, 'moveQuestion', [second.id, -1]);
    assert.deepEqual(
      poll.view(alice).questions.map((q) => q.text),
      ['Segunda', 'O que melhorar?'],
    );
    runOp(poll, alice, 'addAnswer', [first.id, 'R']);
    runOp(poll, alice, 'toggleVote', [first.id, poll.view(alice).questions[1].answers[0].id]);
    runOp(poll, admin, 'deleteQuestion', [first.id]);
    reload();
    assert.deepEqual(
      poll.view(alice).questions.map((q) => q.text),
      ['Segunda'],
    );
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM votes').get().n, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM answers').get().n, 0);
  });

  test('o tema e o modo de votos são validados', () => {
    runOp(poll, admin, 'setTheme', ['neon']);
    runOp(poll, admin, 'setVotesMode', ['qualquer']);
    reload();
    assert.equal(poll.view().theme, 'neon');
    assert.equal(poll.view().votesMode, 'always');
    runOp(poll, admin, 'setTheme', ['inexistente']);
    assert.equal(poll.view().theme, 'racing');
  });
});

describe('votos', () => {
  let questionId;
  let answers;

  beforeEach(() => {
    questionId = firstQuestion().id;
    for (const text of ['A', 'B', 'C', 'D']) runOp(poll, alice, 'addAnswer', [questionId, text]);
    answers = firstQuestion().answers.map((a) => a.id);
  });

  test('cada pessoa tem 3 votos, um por resposta, e pode retirá-los', () => {
    for (const id of answers.slice(0, 3)) runOp(poll, alice, 'toggleVote', [questionId, id]);
    assert.equal(firstQuestion().votesLeft, 0);
    assert.throws(() => runOp(poll, alice, 'toggleVote', [questionId, answers[3]]), UserError);

    runOp(poll, alice, 'toggleVote', [questionId, answers[0]]); // retira
    assert.equal(firstQuestion().votesLeft, 1);
    runOp(poll, alice, 'toggleVote', [questionId, answers[3]]);
    reload();
    assert.deepEqual(
      firstQuestion()
        .answers.filter((a) => a.mine)
        .map((a) => a.text)
        .sort(),
      ['B', 'C', 'D'],
    );
    assert.equal(firstQuestion(bob).votesLeft, 3);
  });

  test('as respostas ficam ordenadas por votos', () => {
    runOp(poll, alice, 'toggleVote', [questionId, answers[2]]);
    runOp(poll, bob, 'toggleVote', [questionId, answers[2]]);
    runOp(poll, bob, 'toggleVote', [questionId, answers[1]]);
    const question = firstQuestion(bob);
    assert.deepEqual(
      question.answers.map((a) => [a.text, a.votes, a.mine]),
      [
        ['C', 2, true],
        ['B', 1, true],
        ['A', 0, false],
        ['D', 0, false],
      ],
    );
    assert.equal(question.maxVotes, 2);
  });

  test('votos ocultos: só o gestor vê a contagem, até serem revelados', () => {
    runOp(poll, admin, 'setVotesMode', ['reveal']);
    runOp(poll, bob, 'toggleVote', [questionId, answers[3]]);

    const hidden = firstQuestion(bob);
    assert.equal(hidden.votesVisible, false);
    assert.ok(hidden.answers.every((a) => a.votes === null));
    assert.equal(hidden.maxVotes, null);
    // Quem votou continua a saber onde votou.
    assert.equal(hidden.answers.find((a) => a.mine).text, 'D');

    const manager = firstQuestion(admin);
    assert.equal(manager.votesVisible, false);
    assert.equal(manager.answers.find((a) => a.text === 'D').votes, 1);
    // Mesma ordem que os participantes (por chegada), sem classificação.
    assert.deepEqual(
      manager.answers.map((a) => a.text),
      ['A', 'B', 'C', 'D'],
    );

    runOp(poll, admin, 'setRevealed', [questionId, true]);
    const revealed = firstQuestion(alice);
    assert.equal(revealed.votesVisible, true);
    assert.equal(revealed.answers[0].text, 'D');
    assert.equal(revealed.answers[0].votes, 1);
  });

  test('apagar uma resposta devolve os votos a quem a tinha votado', () => {
    for (const id of answers.slice(0, 3)) runOp(poll, alice, 'toggleVote', [questionId, id]);
    runOp(poll, admin, 'deleteAnswer', [questionId, answers[0]]);
    assert.equal(firstQuestion().votesLeft, 1);
    reload();
    assert.equal(firstQuestion().votesLeft, 1);
  });

  test('não se vota em respostas ou perguntas que não existem', () => {
    assert.throws(() => runOp(poll, alice, 'toggleVote', [questionId, 'nada']), UserError);
    assert.throws(() => runOp(poll, alice, 'toggleVote', ['nada', answers[0]]), UserError);
  });
});

describe('password de gestor', () => {
  const env = { ADMIN_PASSWORD: 'uma password longa' };

  test('a password certa dá um token válido; a errada não', async () => {
    const token = await login(env, 'uma password longa');
    assert.match(token, /^[0-9a-f]{64}$/);
    assert.equal(await validToken(env, token), true);
    assert.equal(await login(env, 'errada'), null);
    assert.equal(await validToken(env, 'f'.repeat(64)), false);
  });

  test('mudar a password invalida os tokens antigos', async () => {
    const token = await login(env, 'uma password longa');
    assert.equal(await validToken({ ADMIN_PASSWORD: 'outra password' }, token), false);
  });

  test('sem password configurada ninguém entra', async () => {
    assert.equal(await login({}, ''), null);
    assert.equal(await login({ ADMIN_PASSWORD: '' }, ''), null);
    assert.equal(await validToken({}, 'x'), false);
  });
});

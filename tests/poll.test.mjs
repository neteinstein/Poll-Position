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
      ['addQuestion', ['Outra', { kind: 'choice', choices: ['A', 'B'] }]],
      ['addChoice', [id, 'Opção']],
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

describe('perguntas com opções pré-definidas', () => {
  const choiceQuestion = (who = alice) => poll.view(who).questions.find((q) => q.kind === 'choice');
  const texts = (question) => question.answers.map((a) => a.text);
  const idOf = (question, text) => question.answers.find((a) => a.text === text).id;

  beforeEach(() => {
    runOp(poll, admin, 'addQuestion', [
      'Onde almoçamos?',
      { kind: 'choice', choices: ['  Cantina ', 'Restaurante', '', 'Take-away'] },
    ]);
  });

  test('as opções ficam pela ordem escrita e sobrevivem a reiniciar o objeto', () => {
    reload();
    const question = choiceQuestion();
    assert.equal(question.kind, 'choice');
    assert.equal(question.voteLimit, 1, 'uma pergunta de escolha tem 1 voto por omissão');
    assert.equal(question.votesLeft, 1);
    assert.deepEqual(texts(question), ['Cantina', 'Restaurante', 'Take-away']);
    // A pergunta criada sem opções continua a ser de respostas livres, com 3 votos.
    assert.deepEqual([firstQuestion().kind, firstQuestion().voteLimit], ['open', 3]);
  });

  test('os participantes só votam; o gestor pode acrescentar e apagar opções', () => {
    const { id } = choiceQuestion();
    assert.throws(() => runOp(poll, alice, 'addAnswer', [id, 'Intrusa']), UserError);
    assert.throws(() => runOp(poll, admin, 'addAnswer', [id, 'Intrusa']), UserError);
    assert.throws(() => runOp(poll, alice, 'addChoice', [id, 'Intrusa']), { code: 'not-admin' });

    runOp(poll, admin, 'addChoice', [id, ' Jejum ']);
    assert.deepEqual(texts(choiceQuestion()), ['Cantina', 'Restaurante', 'Take-away', 'Jejum']);
    assert.throws(() => runOp(poll, admin, 'addChoice', [id, 'jejum']), UserError, 'repetida');
    assert.throws(() => runOp(poll, admin, 'addChoice', [id, '  ']), UserError);
    assert.throws(() => runOp(poll, admin, 'addChoice', [id, 'x'.repeat(281)]), UserError);
    // Numa pergunta de respostas livres não há opções para acrescentar.
    assert.throws(() => runOp(poll, admin, 'addChoice', [firstQuestion().id, 'Opção']), UserError);

    runOp(poll, admin, 'deleteAnswer', [id, idOf(choiceQuestion(), 'Jejum')]);
    reload();
    assert.deepEqual(texts(choiceQuestion()), ['Cantina', 'Restaurante', 'Take-away']);
  });

  test('as opções são validadas e nada fica criado a meio', () => {
    const invalid = [
      undefined,
      [],
      ['Só uma'],
      ['Só uma', '   '],
      ['Igual', 'igual'],
      ['Curta', 'x'.repeat(281)],
      Array.from({ length: 13 }, (_, i) => `Opção ${i + 1}`),
      'não é uma lista',
    ];
    for (const choices of invalid) {
      assert.throws(
        () => runOp(poll, admin, 'addQuestion', ['Inválida', { kind: 'choice', choices }]),
        UserError,
        JSON.stringify(choices),
      );
    }
    assert.equal(poll.view().questions.length, 2);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM questions').get().n, 2);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM answers').get().n, 3);

    runOp(poll, admin, 'addQuestion', [
      'Doze',
      { kind: 'choice', choices: Array.from({ length: 12 }, (_, i) => `Opção ${i + 1}`) },
    ]);
    const twelve = poll.view().questions.at(-1);
    assert.deepEqual(texts(twelve), Array.from({ length: 12 }, (_, i) => `Opção ${i + 1}`));
    assert.throws(() => runOp(poll, admin, 'addChoice', [twelve.id, 'Mais uma']), UserError);
  });

  test('com um voto, escolher outra opção muda o voto', () => {
    const question = choiceQuestion();
    runOp(poll, alice, 'toggleVote', [question.id, idOf(question, 'Cantina')]);
    assert.equal(choiceQuestion().votesLeft, 0);
    runOp(poll, alice, 'toggleVote', [question.id, idOf(question, 'Restaurante')]);
    runOp(poll, bob, 'toggleVote', [question.id, idOf(question, 'Restaurante')]);
    reload();
    assert.deepEqual(
      choiceQuestion().answers.map((a) => [a.text, a.votes, a.mine]),
      [
        ['Restaurante', 2, true],
        ['Cantina', 0, false],
        ['Take-away', 0, false],
      ],
    );
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM votes').get().n, 2, 'um voto por pessoa');

    runOp(poll, alice, 'toggleVote', [question.id, idOf(question, 'Restaurante')]); // retira
    assert.equal(choiceQuestion().votesLeft, 1);
    assert.equal(choiceQuestion(bob).votesLeft, 0);
  });

  test('o gestor escolhe os votos por pessoa de cada pergunta', () => {
    runOp(poll, admin, 'addQuestion', [
      'Que dias?',
      { kind: 'choice', choices: ['Segunda', 'Quarta', 'Sexta'], voteLimit: 2 },
    ]);
    runOp(poll, admin, 'addQuestion', ['Nome da equipa?', { voteLimit: 1 }]);
    reload();
    const [, , days, name] = poll.view(alice).questions;
    assert.deepEqual([days.kind, days.voteLimit, days.votesLeft], ['choice', 2, 2]);
    assert.deepEqual([name.kind, name.voteLimit, name.votesLeft], ['open', 1, 1]);

    runOp(poll, alice, 'toggleVote', [days.id, idOf(days, 'Segunda')]);
    runOp(poll, alice, 'toggleVote', [days.id, idOf(days, 'Sexta')]);
    assert.throws(() => runOp(poll, alice, 'toggleVote', [days.id, idOf(days, 'Quarta')]), UserError);
    assert.equal(poll.view(alice).questions[2].votesLeft, 0);

    // Pergunta de respostas livres com um só voto: também muda de resposta.
    runOp(poll, alice, 'addAnswer', [name.id, 'Os Velozes']);
    runOp(poll, bob, 'addAnswer', [name.id, 'Box Box']);
    const [first, second] = poll.view(alice).questions[3].answers;
    runOp(poll, alice, 'toggleVote', [name.id, first.id]);
    runOp(poll, alice, 'toggleVote', [name.id, second.id]);
    assert.deepEqual(
      poll.view(alice).questions[3].answers.map((a) => [a.text, a.votes, a.mine]),
      [
        ['Box Box', 1, true],
        ['Os Velozes', 0, false],
      ],
    );
  });

  test('um número de votos inválido dá lugar ao habitual', () => {
    for (const voteLimit of [0, 4, 1.5, '2', null]) {
      runOp(poll, admin, 'addQuestion', ['Aberta', { voteLimit }]);
      runOp(poll, admin, 'addQuestion', ['Escolha', { kind: 'choice', choices: ['A', 'B'], voteLimit }]);
      const [open, choice] = poll.view().questions.slice(-2);
      assert.deepEqual([open.voteLimit, choice.voteLimit], [3, 1], JSON.stringify(voteLimit));
    }
    runOp(poll, admin, 'addQuestion', ['Tipo estranho', { kind: 'outro' }]);
    assert.equal(poll.view().questions.at(-1).kind, 'open');
  });

  test('não se contam mais votos do que opções', () => {
    runOp(poll, admin, 'addQuestion', ['Sim ou não?', { kind: 'choice', choices: ['Sim', 'Não'], voteLimit: 3 }]);
    const question = poll.view(alice).questions.at(-1);
    assert.deepEqual([question.voteLimit, question.votesLeft], [2, 2]);
  });
});

describe('dados criados por uma versão anterior', () => {
  test('uma base de dados sem as colunas novas é atualizada sem perder nada', () => {
    db = new DatabaseSync(':memory:');
    db.exec(`
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE questions (
        id TEXT PRIMARY KEY, text TEXT NOT NULL, ord INTEGER NOT NULL, revealed INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE answers (
        id TEXT PRIMARY KEY, question_id TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE TABLE votes (
        question_id TEXT NOT NULL, voter TEXT NOT NULL, answer_id TEXT NOT NULL,
        PRIMARY KEY (question_id, voter, answer_id));
      INSERT INTO settings VALUES ('theme', 'neon');
      INSERT INTO questions VALUES ('q1', 'Antiga?', 1, 1);
      INSERT INTO answers VALUES ('a1', 'q1', 'Sim', 10), ('a2', 'q1', 'Não', 20);
      INSERT INTO votes VALUES ('q1', '${ALICE}', 'a2');
    `);
    reload();
    reload(); // a atualização só acontece uma vez
    const question = firstQuestion();
    assert.equal(poll.view().theme, 'neon');
    assert.deepEqual([question.text, question.kind, question.voteLimit, question.revealed], ['Antiga?', 'open', 3, true]);
    assert.deepEqual(
      question.answers.map((a) => [a.text, a.votes, a.mine]),
      [
        ['Não', 1, true],
        ['Sim', 0, false],
      ],
    );
    assert.equal(question.votesLeft, 2);
    // E continua a funcionar como antes, incluindo perguntas novas.
    runOp(poll, alice, 'addAnswer', ['q1', 'Talvez']);
    runOp(poll, admin, 'addQuestion', ['Nova', { kind: 'choice', choices: ['A', 'B'] }]);
    reload();
    assert.deepEqual(
      poll.view().questions.map((q) => [q.text, q.kind, q.answers.length]),
      [
        ['Antiga?', 'open', 3],
        ['Nova', 'choice', 2],
      ],
    );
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

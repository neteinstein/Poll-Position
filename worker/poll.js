// Estado da sondagem: tabelas SQLite do Durable Object + uma cópia em memória.
//
// Cada operação escreve primeiro no SQLite e só depois atualiza a memória.
// Ler o estado (para o enviar a quem está ligado) nunca toca no SQLite, por
// isso as leituras de linhas só acontecem quando o objeto acorda.
//
// Recebe `sql` com a interface de ctx.storage.sql (exec(query, ...binds)),
// o que permite testar este ficheiro em Node com node:sqlite.

import { MAX_ANSWER_LENGTH, MAX_QUESTION_LENGTH, VOTES_PER_PERSON } from '../src/lib/limits.js';
import { getTheme } from '../src/lib/themes.js';

/** Erro com uma mensagem pensada para ser mostrada a quem usa o site. */
export class UserError extends Error {}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS questions (
     id TEXT PRIMARY KEY, text TEXT NOT NULL, ord INTEGER NOT NULL, revealed INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS answers (
     id TEXT PRIMARY KEY, question_id TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS votes (
     question_id TEXT NOT NULL, voter TEXT NOT NULL, answer_id TEXT NOT NULL,
     PRIMARY KEY (question_id, voter, answer_id))`,
];

function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function clean(text, max, emptyMessage, tooLongMessage) {
  const value = String(text ?? '').trim().replace(/\s+/g, ' ');
  if (!value) throw new UserError(emptyMessage);
  if (value.length > max) throw new UserError(tooLongMessage);
  return value;
}

export class PollState {
  constructor(sql, now = () => Date.now()) {
    this.sql = sql;
    this.now = now;
    for (const statement of SCHEMA) sql.exec(statement);

    this.settings = { votesMode: 'always', theme: getTheme().id };
    for (const { key, value } of sql.exec('SELECT key, value FROM settings').toArray()) {
      this.settings[key] = value;
    }
    /** @type {Map<string, {id, text, order, revealed, answers: Map, votes: Map<string, Set<string>>}>} */
    this.questions = new Map();
    for (const row of sql.exec('SELECT id, text, ord, revealed FROM questions').toArray()) {
      this.questions.set(row.id, {
        id: row.id,
        text: row.text,
        order: row.ord,
        revealed: row.revealed === 1,
        answers: new Map(),
        votes: new Map(), // voter -> Set(answerId)
      });
    }
    for (const row of sql.exec('SELECT id, question_id, text, at FROM answers').toArray()) {
      this.questions.get(row.question_id)?.answers.set(row.id, { id: row.id, text: row.text, at: row.at });
    }
    for (const row of sql.exec('SELECT question_id, voter, answer_id FROM votes').toArray()) {
      const question = this.questions.get(row.question_id);
      if (!question?.answers.has(row.answer_id)) continue;
      if (!question.votes.has(row.voter)) question.votes.set(row.voter, new Set());
      question.votes.get(row.voter).add(row.answer_id);
    }
  }

  question(id) {
    const question = this.questions.get(id);
    if (!question) throw new UserError('Esta pergunta já não existe.');
    return question;
  }

  // --------------------------------------------------------- participantes

  addAnswer(questionId, text) {
    const question = this.question(questionId);
    const value = clean(
      text,
      MAX_ANSWER_LENGTH,
      'Escreve a resposta.',
      `A resposta não pode ter mais de ${MAX_ANSWER_LENGTH} caracteres.`,
    );
    const answer = { id: newId(), text: value, at: this.now() };
    this.sql.exec(
      'INSERT INTO answers (id, question_id, text, at) VALUES (?, ?, ?, ?)',
      answer.id,
      questionId,
      answer.text,
      answer.at,
    );
    question.answers.set(answer.id, answer);
  }

  /** Dá ou retira o voto de `voter` numa resposta. O limite é garantido aqui. */
  toggleVote(voter, questionId, answerId) {
    const question = this.question(questionId);
    if (!question.answers.has(answerId)) throw new UserError('Esta resposta já não existe.');
    const mine = question.votes.get(voter) ?? new Set();

    if (mine.has(answerId)) {
      this.sql.exec(
        'DELETE FROM votes WHERE question_id = ? AND voter = ? AND answer_id = ?',
        questionId,
        voter,
        answerId,
      );
      mine.delete(answerId);
      if (mine.size === 0) question.votes.delete(voter);
      return;
    }
    if (mine.size >= VOTES_PER_PERSON) {
      throw new UserError(`Já usaste os teus ${VOTES_PER_PERSON} votos nesta pergunta.`);
    }
    this.sql.exec(
      'INSERT INTO votes (question_id, voter, answer_id) VALUES (?, ?, ?)',
      questionId,
      voter,
      answerId,
    );
    mine.add(answerId);
    question.votes.set(voter, mine);
  }

  // ---------------------------------------------------------------- gestor

  addQuestion(text) {
    const value = clean(
      text,
      MAX_QUESTION_LENGTH,
      'Escreve a pergunta.',
      `A pergunta não pode ter mais de ${MAX_QUESTION_LENGTH} caracteres.`,
    );
    const order = Math.max(0, ...[...this.questions.values()].map((q) => q.order)) + 1;
    const id = newId();
    this.sql.exec('INSERT INTO questions (id, text, ord, revealed) VALUES (?, ?, ?, 0)', id, value, order);
    this.questions.set(id, { id, text: value, order, revealed: false, answers: new Map(), votes: new Map() });
  }

  editQuestion(id, text) {
    const question = this.question(id);
    const value = clean(
      text,
      MAX_QUESTION_LENGTH,
      'Escreve a pergunta.',
      `A pergunta não pode ter mais de ${MAX_QUESTION_LENGTH} caracteres.`,
    );
    this.sql.exec('UPDATE questions SET text = ? WHERE id = ?', value, id);
    question.text = value;
  }

  deleteQuestion(id) {
    if (!this.questions.has(id)) return;
    this.sql.exec('DELETE FROM votes WHERE question_id = ?', id);
    this.sql.exec('DELETE FROM answers WHERE question_id = ?', id);
    this.sql.exec('DELETE FROM questions WHERE id = ?', id);
    this.questions.delete(id);
  }

  /** Troca a pergunta de posição com a vizinha (direction: -1 sobe, +1 desce). */
  moveQuestion(id, direction) {
    const ordered = this.orderedQuestions();
    const index = ordered.findIndex((q) => q.id === id);
    const other = ordered[index + (direction < 0 ? -1 : 1)];
    if (index < 0 || !other) return;
    const question = ordered[index];
    const [a, b] = [question.order, other.order];
    this.sql.exec('UPDATE questions SET ord = ? WHERE id = ?', b, question.id);
    this.sql.exec('UPDATE questions SET ord = ? WHERE id = ?', a, other.id);
    question.order = b;
    other.order = a;
  }

  deleteAnswer(questionId, answerId) {
    const question = this.questions.get(questionId);
    if (!question?.answers.has(answerId)) return;
    this.sql.exec('DELETE FROM votes WHERE question_id = ? AND answer_id = ?', questionId, answerId);
    this.sql.exec('DELETE FROM answers WHERE id = ?', answerId);
    question.answers.delete(answerId);
    for (const [voter, mine] of question.votes) {
      mine.delete(answerId);
      if (mine.size === 0) question.votes.delete(voter);
    }
  }

  setRevealed(id, revealed) {
    const question = this.question(id);
    this.sql.exec('UPDATE questions SET revealed = ? WHERE id = ?', revealed ? 1 : 0, id);
    question.revealed = revealed === true;
  }

  setVotesMode(mode) {
    this.setSetting('votesMode', mode === 'reveal' ? 'reveal' : 'always');
  }

  setTheme(id) {
    this.setSetting('theme', getTheme(id).id);
  }

  setSetting(key, value) {
    this.sql.exec(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
      key,
      value,
    );
    this.settings[key] = value;
  }

  // ---------------------------------------------------------------- leitura

  orderedQuestions() {
    return [...this.questions.values()].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
  }

  /**
   * O que uma pessoa vê. As contagens só seguem quando estão visíveis para
   * toda a gente, ou para o gestor (que as vê mesmo quando estão ocultas).
   */
  view({ voter = null, isAdmin = false } = {}) {
    const votesMode = this.settings.votesMode === 'reveal' ? 'reveal' : 'always';
    const questions = this.orderedQuestions().map((question) => {
      const votesVisible = votesMode === 'always' || question.revealed;
      const withCounts = votesVisible || isAdmin;
      const mine = (voter && question.votes.get(voter)) || new Set();

      const counts = new Map();
      if (withCounts) {
        for (const answers of question.votes.values()) {
          for (const answerId of answers) counts.set(answerId, (counts.get(answerId) ?? 0) + 1);
        }
      }

      const answers = [...question.answers.values()].map((answer) => ({
        id: answer.id,
        text: answer.text,
        at: answer.at,
        votes: withCounts ? (counts.get(answer.id) ?? 0) : null,
        mine: mine.has(answer.id),
      }));
      const byAge = (a, b) => a.at - b.at || (a.id < b.id ? -1 : 1);
      // Enquanto os votos estão ocultos, o gestor vê a mesma ordem que os outros.
      answers.sort(votesVisible ? (a, b) => b.votes - a.votes || byAge(a, b) : byAge);

      return {
        id: question.id,
        text: question.text,
        order: question.order,
        revealed: question.revealed,
        votesVisible,
        answers,
        maxVotes: withCounts ? Math.max(0, ...counts.values()) : null,
        votesLeft: VOTES_PER_PERSON - mine.size,
      };
    });

    return { votesMode, theme: getTheme(this.settings.theme).id, isAdmin, questions };
  }
}

// Operações que o site pode pedir ao servidor, e quem pode pedir cada uma.

import { UserError } from './poll.js';

const PARTICIPANT_OPS = {
  addAnswer: (poll, _, [questionId, text]) => poll.addAnswer(String(questionId), text),
  toggleVote: (poll, { voter }, [questionId, answerId]) =>
    poll.toggleVote(voter, String(questionId), String(answerId)),
};

const ADMIN_OPS = {
  addQuestion: (poll, _, [text, options]) => poll.addQuestion(text, options),
  addChoice: (poll, _, [questionId, text]) => poll.addChoice(String(questionId), text),
  editQuestion: (poll, _, [id, text]) => poll.editQuestion(String(id), text),
  deleteQuestion: (poll, _, [id]) => poll.deleteQuestion(String(id)),
  moveQuestion: (poll, _, [id, direction]) => poll.moveQuestion(String(id), Number(direction)),
  deleteAnswer: (poll, _, [questionId, answerId]) => poll.deleteAnswer(String(questionId), String(answerId)),
  setRevealed: (poll, _, [id, revealed]) => poll.setRevealed(String(id), revealed === true),
  setVotesMode: (poll, _, [mode]) => poll.setVotesMode(mode),
  setTheme: (poll, _, [id]) => poll.setTheme(id),
};

/**
 * Executa uma operação que altera a sondagem. `who` = { voter, isAdmin }.
 * Lança UserError com uma mensagem para mostrar, se não for permitida.
 */
export function runOp(poll, who, op, args) {
  const list = Array.isArray(args) ? args : [];
  if (Object.hasOwn(PARTICIPANT_OPS, op)) return PARTICIPANT_OPS[op](poll, who, list);
  if (Object.hasOwn(ADMIN_OPS, op)) {
    if (!who.isAdmin) {
      const error = new UserError('A sessão de gestor deixou de ser válida. Entra novamente.');
      error.code = 'not-admin';
      throw error;
    }
    return ADMIN_OPS[op](poll, who, list);
  }
  throw new UserError('Operação desconhecida.');
}

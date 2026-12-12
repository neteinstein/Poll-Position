// Estado e operações da aplicação, por cima de uma base de dados em árvore
// (src/db/firebase.js ou src/db/local.js). Ver database.rules.mjs para a
// estrutura dos dados e para o que o servidor garante.

import { deriveAdminKey } from './lib/admin-key.js';
import { identityFor, onIdentityChange, randomHex } from './lib/identity.js';
import { MAX_ANSWER_LENGTH, MAX_QUESTION_LENGTH, VOTES_PER_PERSON } from './lib/limits.js';
import { getTheme } from './lib/themes.js';

const ADMIN_SESSION_KEY = 'poll-position.admin';
const SLOTS = Array.from({ length: VOTES_PER_PERSON }, (_, i) => String(i));

/** Erro com uma mensagem pensada para ser mostrada a quem usa o site. */
export class UserError extends Error {}

export function isPermissionDenied(error) {
  return /permission[ _]denied/i.test(`${error?.code ?? ''} ${error?.message ?? ''}`);
}

/** A Firebase devolve listas quando as chaves são 0,1,2…: normaliza para pares [slot, resposta]. */
function slotEntries(value) {
  return Object.entries(value ?? {}).filter(([, answerId]) => typeof answerId === 'string');
}

function session(action) {
  try {
    return action(sessionStorage);
  } catch {
    return null;
  }
}

export function createStore(db) {
  let pub; // undefined enquanto carrega
  let loadError = null;
  let connected = true;
  let adminKey = null;
  const myVotes = new Map(); // pergunta -> { stop, value }
  const allVotes = new Map(); // pergunta -> { stop, value }  (só quando os votos estão visíveis)
  const subscribers = new Set();
  let current = { status: 'loading' };

  // ---------------------------------------------------------------- estado

  function compute() {
    if (loadError) return { status: 'error', error: loadError };
    if (pub === undefined) return { status: 'loading' };

    const votesMode = pub?.settings?.votesMode === 'reveal' ? 'reveal' : 'always';
    const questions = Object.entries(pub?.questions ?? {})
      .map(([id, question]) => {
        const rawAnswers = pub?.answers?.[id] ?? {};
        const revealed = question.revealed === true;
        const votesVisible = votesMode === 'always' || revealed;

        const mine = new Set(
          slotEntries(myVotes.get(id)?.value)
            .map(([, answerId]) => answerId)
            .filter((answerId) => answerId in rawAnswers),
        );

        let counts = null;
        const everyone = allVotes.get(id)?.value;
        if (votesVisible && everyone !== undefined) {
          counts = {};
          for (const slots of Object.values(everyone ?? {})) {
            for (const answerId of new Set(slotEntries(slots).map(([, a]) => a))) {
              if (answerId in rawAnswers) counts[answerId] = (counts[answerId] ?? 0) + 1;
            }
          }
        }

        const answers = Object.entries(rawAnswers).map(([answerId, answer]) => ({
          id: answerId,
          text: answer.text,
          at: answer.at ?? 0,
          votes: counts ? (counts[answerId] ?? 0) : null,
          mine: mine.has(answerId),
        }));
        const byAge = (a, b) => a.at - b.at || (a.id < b.id ? -1 : 1);
        answers.sort(counts ? (a, b) => b.votes - a.votes || byAge(a, b) : byAge);

        return {
          id,
          text: question.text,
          order: question.order ?? 0,
          revealed,
          votesVisible,
          answers,
          maxVotes: counts ? Math.max(0, ...Object.values(counts)) : null,
          votesLeft: VOTES_PER_PERSON - mine.size,
        };
      })
      .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));

    return {
      status: 'ready',
      mode: db.kind,
      connected,
      votesMode,
      theme: getTheme(pub?.settings?.theme).id,
      isAdmin: adminKey !== null,
      questions,
    };
  }

  function notify() {
    current = compute();
    for (const subscriber of subscribers) subscriber(current);
  }

  // ---------------------------------------------------------- subscrições

  function syncSubscriptions() {
    const questions = pub?.questions ?? {};
    const votesMode = pub?.settings?.votesMode === 'reveal' ? 'reveal' : 'always';

    for (const [id, question] of Object.entries(questions)) {
      const { pid } = identityFor(id);
      if (myVotes.has(id) && myVotes.get(id).pid !== pid) {
        // Outro separador gravou uma identidade diferente para esta pergunta.
        myVotes.get(id).stop?.();
        myVotes.delete(id);
      }
      if (!myVotes.has(id)) {
        const entry = { pid, value: undefined };
        myVotes.set(id, entry);
        entry.stop = db.onValue(
          `votes/${id}/${pid}`,
          (value) => {
            entry.value = value;
            notify();
          },
          () => {},
        );
      }

      const visible = votesMode === 'always' || question.revealed === true;
      if (visible && !allVotes.has(id)) {
        const entry = { value: undefined };
        allVotes.set(id, entry);
        entry.stop = db.onValue(
          `votes/${id}`,
          (value) => {
            entry.value = value;
            notify();
          },
          () => {
            // O servidor deixou de permitir a leitura (votos ocultados entretanto).
            if (allVotes.get(id) === entry) allVotes.delete(id);
            notify();
          },
        );
      } else if (!visible && allVotes.has(id)) {
        allVotes.get(id).stop?.();
        allVotes.delete(id);
      }
    }

    for (const map of [myVotes, allVotes]) {
      for (const [id, entry] of map) {
        if (!(id in questions)) {
          entry.stop?.();
          map.delete(id);
        }
      }
    }
  }

  onIdentityChange(() => {
    if (pub === undefined) return;
    syncSubscriptions();
    notify();
  });

  db.onValue(
    'pub',
    (value) => {
      pub = value;
      loadError = null;
      syncSubscriptions();
      notify();
    },
    (error) => {
      loadError = isPermissionDenied(error) ? 'rules' : 'unknown';
      console.error(error);
      notify();
    },
  );

  db.onConnection((isConnected) => {
    connected = isConnected;
    if (pub !== undefined) notify();
  });

  // --------------------------------------------------------- participantes

  async function addAnswer(questionId, text) {
    const clean = text.trim().replace(/\s+/g, ' ');
    if (!clean) return;
    if (clean.length > MAX_ANSWER_LENGTH) {
      throw new UserError(`A resposta não pode ter mais de ${MAX_ANSWER_LENGTH} caracteres.`);
    }
    await db.update({
      [`pub/answers/${questionId}/${db.newKey()}`]: { text: clean, at: db.serverTime() },
    });
  }

  async function toggleVote(questionId, answerId) {
    const { pid, secret } = identityFor(questionId);
    const answers = pub?.answers?.[questionId] ?? {};
    const slots = slotEntries(myVotes.get(questionId)?.value);
    const updates = { [`auth/${questionId}/${pid}`]: { s: secret, n: randomHex(8) } };

    const existing = slots.find(([, a]) => a === answerId);
    if (existing) {
      updates[`votes/${questionId}/${pid}/${existing[0]}`] = null;
    } else {
      // Um slot está livre se estiver vazio ou apontar para uma resposta entretanto apagada.
      const taken = new Set(slots.filter(([, a]) => a in answers).map(([slot]) => slot));
      const free = SLOTS.find((slot) => !taken.has(slot));
      if (free === undefined) {
        throw new UserError(`Já usaste os teus ${VOTES_PER_PERSON} votos nesta pergunta.`);
      }
      updates[`votes/${questionId}/${pid}/${free}`] = answerId;
    }
    await db.update(updates);
  }

  // ---------------------------------------------------------------- gestor

  async function adminLogin(password) {
    const key = await deriveAdminKey(password);
    try {
      await db.get(`adm/${key}`);
    } catch (error) {
      if (isPermissionDenied(error)) return false;
      throw error;
    }
    // Uma chave ao acaso tem de ser recusada; se não for, a base de dados está
    // sem regras e qualquer password "funcionaria".
    const unprotected = await db.get(`adm/${randomHex(32)}`).then(
      () => true,
      () => false,
    );
    if (unprotected) {
      throw new UserError(
        'A base de dados está sem regras de segurança. Publica as regras antes de usar o modo gestor.',
      );
    }
    adminKey = key;
    session((s) => s.setItem(ADMIN_SESSION_KEY, key));
    notify();
    return true;
  }

  function adminLogout() {
    adminKey = null;
    session((s) => s.removeItem(ADMIN_SESSION_KEY));
    notify();
  }

  /** Escrita reservada ao gestor: muda o carimbo na mesma operação. */
  async function adminUpdate(updates) {
    if (!adminKey) throw new UserError('É preciso entrar em modo gestor.');
    try {
      await db.update({ [`adm/${adminKey}`]: randomHex(8), ...updates });
    } catch (error) {
      if (isPermissionDenied(error)) {
        adminLogout();
        throw new UserError('A sessão de gestor deixou de ser válida. Entra novamente.');
      }
      throw error;
    }
  }

  function cleanQuestion(text) {
    const clean = text.trim().replace(/\s+/g, ' ');
    if (!clean) throw new UserError('Escreve a pergunta.');
    if (clean.length > MAX_QUESTION_LENGTH) {
      throw new UserError(`A pergunta não pode ter mais de ${MAX_QUESTION_LENGTH} caracteres.`);
    }
    return clean;
  }

  const admin = {
    addQuestion(text) {
      const last = Math.max(0, ...Object.values(pub?.questions ?? {}).map((q) => q.order ?? 0));
      return adminUpdate({
        [`pub/questions/${db.newKey()}`]: { text: cleanQuestion(text), order: last + 1, revealed: false },
      });
    },

    editQuestion(id, text) {
      return adminUpdate({ [`pub/questions/${id}/text`]: cleanQuestion(text) });
    },

    deleteQuestion(id) {
      return adminUpdate({
        [`pub/questions/${id}`]: null,
        [`pub/answers/${id}`]: null,
        [`votes/${id}`]: null,
        [`auth/${id}`]: null,
      });
    },

    /** Troca a pergunta de posição com a vizinha (direction: -1 sobe, +1 desce). */
    moveQuestion(id, direction) {
      const ordered = current.questions ?? [];
      const index = ordered.findIndex((q) => q.id === id);
      const other = ordered[index + direction];
      if (index < 0 || !other) return Promise.resolve();
      return adminUpdate({
        [`pub/questions/${id}/order`]: other.order,
        [`pub/questions/${other.id}/order`]: ordered[index].order,
      });
    },

    deleteAnswer(questionId, answerId) {
      return adminUpdate({ [`pub/answers/${questionId}/${answerId}`]: null });
    },

    setVotesMode(mode) {
      return adminUpdate({ 'pub/settings/votesMode': mode === 'reveal' ? 'reveal' : 'always' });
    },

    setTheme(id) {
      return adminUpdate({ 'pub/settings/theme': getTheme(id).id });
    },

    setRevealed(id, revealed) {
      return adminUpdate({ [`pub/questions/${id}/revealed`]: revealed === true });
    },
  };

  // Retoma a sessão de gestor deste separador, se a chave ainda for válida.
  const savedKey = session((s) => s.getItem(ADMIN_SESSION_KEY));
  if (savedKey) {
    db.get(`adm/${savedKey}`).then(
      () => {
        adminKey = savedKey;
        notify();
      },
      (error) => {
        if (isPermissionDenied(error)) session((s) => s.removeItem(ADMIN_SESSION_KEY));
      },
    );
  }

  return {
    getState: () => current,
    subscribe(subscriber) {
      subscribers.add(subscriber);
      return () => subscribers.delete(subscriber);
    },
    addAnswer,
    toggleVote,
    adminLogin,
    adminLogout,
    admin,
  };
}

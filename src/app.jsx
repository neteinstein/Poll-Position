import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import {
  CHOICE_DEFAULT_VOTES,
  MAX_ANSWER_LENGTH,
  MAX_CHOICES,
  MAX_QUESTION_LENGTH,
  MIN_CHOICES,
  VOTES_PER_PERSON,
} from './lib/limits.js';
import { applyTheme, cachedThemeId, getTheme, THEMES } from './lib/themes.js';
import { UserError } from './store.js';
import { ThemeMark } from './theme-mark.jsx';

function useStoreState(store) {
  const [state, setState] = useState(store.getState());
  useEffect(() => {
    setState(store.getState());
    return store.subscribe(setState);
  }, [store]);
  return state;
}

function messageFor(error) {
  if (error instanceof UserError) return error.message;
  console.error(error);
  return 'Não foi possível concluir a operação. Tenta outra vez.';
}

// ------------------------------------------------------------------ ícones

const Icon = ({ path, size = 18 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d={path} />
  </svg>
);

const ICONS = {
  up: 'M12 19V5M5 12l7-7 7 7',
  down: 'M12 5v14M5 12l7 7 7-7',
  check: 'M5 12l5 5L20 7',
  edit: 'M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  close: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z',
  eyeOff: 'M3 3l18 18M10.6 5.1A10 10 0 0112 5c6 0 10 7 10 7a17 17 0 01-3.2 3.9M6.5 6.6A17 17 0 002 12s4 7 10 7a10 10 0 004.2-.9M9.9 9.9a3 3 0 004.2 4.2',
  // Ícones de voto de cada tema (ver src/lib/themes.js).
  target: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 8a4 4 0 100 8 4 4 0 000-8zM12 12h.01',
  person: 'M12 4a4 4 0 100 8 4 4 0 000-8zM4.5 21a7.5 7.5 0 0115 0',
  star: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z',
  box: 'M5 5h14v14H5z',
  boxChecked: 'M5 5h14v14H5zM8.5 12.2l2.4 2.4 4.6-5',
  bolt: 'M13 2L4.5 13.5H11L10 22l8.5-11.5H12z',
};

// ------------------------------------------------------------------- app

export function App({ store }) {
  const state = useStoreState(store);
  const [loginOpen, setLoginOpen] = useState(false);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  /** Executa uma operação e mostra o erro, se houver. Devolve true se correu bem. */
  const run = async (action) => {
    try {
      await action();
      return true;
    } catch (error) {
      setToast({ id: Date.now(), message: messageFor(error) });
      return false;
    }
  };

  const ready = state.status === 'ready';
  // Enquanto os dados não chegam, mantém o último tema visto neste browser.
  const themeId = ready ? state.theme : cachedThemeId();

  useEffect(() => {
    applyTheme(themeId);
  }, [themeId]);

  return (
    <>
      <header class="site-header">
        <div class="wrap header-row">
          <h1 class="wordmark">
            <ThemeMark theme={themeId} />
            Poll Position
          </h1>
          {ready &&
            (state.isAdmin ? (
              <button
                class="btn btn-ghost-light"
                aria-label="Sair do modo gestor"
                onClick={() => store.adminLogout()}
              >
                Sair<span class="wide-only">do modo gestor</span>
              </button>
            ) : (
              <button class="btn btn-ghost-light" onClick={() => setLoginOpen(true)}>
                <Icon path={ICONS.lock} size={16} />
                Gestor
              </button>
            ))}
        </div>
        <div class="strip" aria-hidden="true" />
      </header>

      <main class="wrap">
        {ready && !state.connected && (
          <p class="notice" role="status">
            Sem ligação ao servidor. A tentar ligar…
          </p>
        )}

        {state.status === 'loading' && <Loading />}

        {ready && state.isAdmin && <ManagerPanel state={state} store={store} run={run} />}

        {ready && state.questions.length === 0 && (
          <div class="empty">
            <p class="empty-title">Ainda não há perguntas.</p>
            <p>
              {state.isAdmin
                ? 'Escreve a primeira pergunta no painel acima.'
                : 'Volta daqui a pouco — o gestor ainda não abriu nenhuma.'}
            </p>
          </div>
        )}

        {ready &&
          state.questions.map((question, index) => (
            <QuestionCard
              key={question.id}
              question={question}
              isFirst={index === 0}
              isLast={index === state.questions.length - 1}
              state={state}
              store={store}
              run={run}
            />
          ))}

        {ready && state.questions.length > 0 && (
          <p class="footnote">
            Cada pergunta indica quantos votos tens, no máximo um por resposta. Toca num voto teu
            para o retirar.
          </p>
        )}
      </main>

      {loginOpen && <LoginDialog store={store} onClose={() => setLoginOpen(false)} />}

      {toast && (
        <div class="toast" role="alert" key={toast.id}>
          <span>{toast.message}</span>
          <button class="icon-btn" aria-label="Fechar aviso" onClick={() => setToast(null)}>
            <Icon path={ICONS.close} size={16} />
          </button>
        </div>
      )}
    </>
  );
}

function Loading() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div class="empty" role="status">
      <p class="empty-title">A carregar…</p>
      {slow && <p>A ligação está a demorar mais do que o normal. Verifica a tua rede.</p>}
    </div>
  );
}

// ---------------------------------------------------------------- gestor

function LoginDialog({ store, onClose }) {
  const dialog = useRef(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const submit = async (event) => {
    event.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError('');
    try {
      if (await store.adminLogin(password)) {
        onClose();
        return;
      }
      setError('Password incorreta.');
    } catch (err) {
      console.error(err);
      setError(
        err instanceof UserError ? err.message : 'Não foi possível verificar a password. Tenta outra vez.',
      );
    }
    setBusy(false);
  };

  return (
    <dialog ref={dialog} class="dialog" onClose={onClose} aria-labelledby="login-title">
      <form onSubmit={submit}>
        <h2 id="login-title">Modo gestor</h2>
        <p class="muted">Introduz a password mestra para definir perguntas e gerir os votos.</p>
        <label class="field">
          <span>Password</span>
          <input
            type="password"
            autocomplete="current-password"
            value={password}
            onInput={(event) => setPassword(event.currentTarget.value)}
            aria-invalid={error ? 'true' : undefined}
            aria-describedby={error ? 'login-error' : undefined}
            autofocus
          />
        </label>
        {error && (
          <p class="field-error" id="login-error" role="alert">
            {error}
          </p>
        )}
        <div class="dialog-actions">
          <button type="button" class="btn btn-ghost" onClick={() => dialog.current?.close()}>
            Cancelar
          </button>
          <button type="submit" class="btn btn-primary" disabled={!password || busy}>
            {busy ? 'A verificar…' : 'Entrar'}
          </button>
        </div>
      </form>
    </dialog>
  );
}

function ManagerPanel({ state, store, run }) {
  const modes = [
    { value: 'always', label: 'Sempre visíveis', hint: 'Toda a gente vê a contagem em tempo real.' },
    {
      value: 'reveal',
      label: 'Só depois de revelar',
      hint: 'A contagem fica oculta até carregares em “Revelar votos” em cada pergunta.',
    },
  ];
  const activeMode = modes.find((mode) => mode.value === state.votesMode);

  return (
    <section class="card manager" aria-labelledby="manager-title">
      <h2 id="manager-title" class="manager-title">
        <span class="badge">Modo gestor</span>
      </h2>

      <fieldset class="setting">
        <legend>Visibilidade dos votos</legend>
        <div class="segmented">
          {modes.map((mode) => (
            <label key={mode.value} class={mode.value === state.votesMode ? 'selected' : ''}>
              <input
                type="radio"
                name="votes-mode"
                value={mode.value}
                checked={mode.value === state.votesMode}
                onChange={() => run(() => store.admin.setVotesMode(mode.value))}
              />
              {mode.label}
            </label>
          ))}
        </div>
        <p class="muted small">{activeMode.hint}</p>
      </fieldset>

      <fieldset class="setting">
        <legend>Tema</legend>
        <div class="theme-grid">
          {THEMES.map((theme) => (
            <label
              key={theme.id}
              class={theme.id === state.theme ? 'theme-option selected' : 'theme-option'}
            >
              <input
                type="radio"
                name="theme"
                value={theme.id}
                checked={theme.id === state.theme}
                onChange={() => run(() => store.admin.setTheme(theme.id))}
              />
              <span class="theme-chip" data-theme={theme.id}>
                <ThemeMark theme={theme.id} />
              </span>
              {theme.name}
            </label>
          ))}
        </div>
        <p class="muted small">O tema muda para toda a gente, no momento.</p>
      </fieldset>

      <NewQuestionForm store={store} run={run} />
    </section>
  );
}

const QUESTION_KINDS = [
  {
    value: 'open',
    label: 'Respostas livres',
    hint: 'Qualquer pessoa escreve respostas e vota nas que preferir.',
    placeholder: 'Ex.: O que devemos melhorar no próximo trimestre?',
  },
  {
    value: 'choice',
    label: 'Opções pré-definidas',
    hint: 'Tu defines as opções; as pessoas só votam.',
    placeholder: 'Ex.: Onde fazemos o próximo encontro?',
  },
];

const EMPTY_QUESTION = { text: '', kind: 'open', choices: ['', ''], votes: null };

function NewQuestionForm({ store, run }) {
  const [form, setForm] = useState(EMPTY_QUESTION);
  const choiceList = useRef(null);
  const focusChoice = useRef(null); // índice da opção a focar depois de redesenhar
  const { text, kind, choices } = form;
  const isChoice = kind === 'choice';
  const activeKind = QUESTION_KINDS.find((option) => option.value === kind);
  // Enquanto o gestor não escolher, vale o habitual para o tipo de pergunta.
  const votes = form.votes ?? (isChoice ? CHOICE_DEFAULT_VOTES : VOTES_PER_PERSON);
  const filled = choices.filter((choice) => choice.trim()).length;
  const canSubmit = Boolean(text.trim()) && (!isChoice || filled >= MIN_CHOICES);

  useLayoutEffect(() => {
    if (focusChoice.current === null) return;
    choiceList.current?.querySelectorAll('input')[focusChoice.current]?.focus();
    focusChoice.current = null;
  });

  const patch = (changes) => setForm((now) => ({ ...now, ...changes }));
  const setChoice = (index, value) =>
    patch({ choices: choices.map((choice, i) => (i === index ? value : choice)) });
  const addChoice = () => {
    if (choices.length >= MAX_CHOICES) return;
    focusChoice.current = choices.length;
    patch({ choices: [...choices, ''] });
  };
  const removeChoice = (index) => {
    focusChoice.current = Math.min(index, choices.length - 2);
    patch({ choices: choices.filter((_, i) => i !== index) });
  };

  /** Enter numa opção passa à seguinte (criando-a, se for a última) em vez de enviar o formulário. */
  const onChoiceKey = (event, index) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    if (index < choices.length - 1) {
      choiceList.current?.querySelectorAll('input')[index + 1]?.focus();
    } else if (choices[index].trim()) {
      addChoice();
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!canSubmit) return;
    const sent = form;
    // Limpa já o formulário; se a escrita falhar, repõe o que estava escrito.
    setForm({ ...EMPTY_QUESTION, kind, votes: form.votes });
    const options = isChoice ? { kind, choices, voteLimit: votes } : { voteLimit: votes };
    if (!(await run(() => store.admin.addQuestion(sent.text, options)))) {
      setForm((now) => (now.text ? now : sent));
    }
  };

  return (
    <form class="setting new-question" onSubmit={submit}>
      <label class="field">
        <span>Nova pergunta</span>
        <input
          type="text"
          value={text}
          maxLength={MAX_QUESTION_LENGTH}
          placeholder={activeKind.placeholder}
          onInput={(event) => patch({ text: event.currentTarget.value })}
        />
      </label>

      <fieldset class="subsetting">
        <legend>Tipo de pergunta</legend>
        <div class="segmented">
          {QUESTION_KINDS.map((option) => (
            <label key={option.value} class={option.value === kind ? 'selected' : ''}>
              <input
                type="radio"
                name="question-kind"
                value={option.value}
                checked={option.value === kind}
                onChange={() => patch({ kind: option.value })}
              />
              {option.label}
            </label>
          ))}
        </div>
        <p class="muted small">{activeKind.hint}</p>
      </fieldset>

      {isChoice && (
        <fieldset class="subsetting">
          <legend>Opções</legend>
          <ol class="choice-list" ref={choiceList}>
            {choices.map((choice, index) => (
              <li key={index} class="choice-row">
                <input
                  type="text"
                  aria-label={`Opção ${index + 1}`}
                  placeholder={`Opção ${index + 1}`}
                  value={choice}
                  maxLength={MAX_ANSWER_LENGTH}
                  enterkeyhint="next"
                  onInput={(event) => setChoice(index, event.currentTarget.value)}
                  onKeyDown={(event) => onChoiceKey(event, index)}
                />
                <button
                  type="button"
                  class="icon-btn icon-danger"
                  aria-label={`Remover a opção ${index + 1}`}
                  disabled={choices.length <= MIN_CHOICES}
                  onClick={() => removeChoice(index)}
                >
                  <Icon path={ICONS.close} size={16} />
                </button>
              </li>
            ))}
          </ol>
          {choices.length < MAX_CHOICES && (
            <button type="button" class="btn btn-ghost btn-small" onClick={addChoice}>
              <Icon path={ICONS.plus} size={16} />
              Mais uma opção
            </button>
          )}
        </fieldset>
      )}

      <fieldset class="subsetting">
        <legend>Votos por pessoa</legend>
        <div class="segmented segmented-compact">
          {Array.from({ length: VOTES_PER_PERSON }, (_, i) => i + 1).map((count) => (
            <label key={count} class={count === votes ? 'selected' : ''}>
              <input
                type="radio"
                name="question-votes"
                value={count}
                checked={count === votes}
                onChange={() => patch({ votes: count })}
              />
              {count}
            </label>
          ))}
        </div>
      </fieldset>

      <div class="form-actions">
        <button type="submit" class="btn btn-primary" disabled={!canSubmit}>
          Adicionar pergunta
        </button>
        {isChoice && Boolean(text.trim()) && filled < MIN_CHOICES && (
          <span class="muted small">Escreve pelo menos {MIN_CHOICES} opções.</span>
        )}
      </div>
    </form>
  );
}

// -------------------------------------------------------------- perguntas

function QuestionCard({ question, isFirst, isLast, state, store, run }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(question.text);
  const editInput = useRef(null);
  const { isAdmin, votesMode } = state;
  const titleId = `question-${question.id}`;

  useEffect(() => {
    if (editing) editInput.current?.focus();
  }, [editing]);

  const startEditing = () => {
    setDraft(question.text);
    setEditing(true);
  };

  const saveEdit = async (event) => {
    event.preventDefault();
    if (!draft.trim()) return;
    if (await run(() => store.admin.editQuestion(question.id, draft))) setEditing(false);
  };

  const remove = () => {
    if (window.confirm('Apagar esta pergunta, as respostas e os votos?')) {
      run(() => store.admin.deleteQuestion(question.id));
    }
  };

  return (
    <section class="card question" aria-labelledby={titleId}>
      {editing ? (
        <form class="inline-form" onSubmit={saveEdit}>
          <input
            ref={editInput}
            type="text"
            aria-label="Texto da pergunta"
            value={draft}
            maxLength={MAX_QUESTION_LENGTH}
            onInput={(event) => setDraft(event.currentTarget.value)}
          />
          <button type="submit" class="btn btn-primary" disabled={!draft.trim()}>
            Guardar
          </button>
          <button type="button" class="btn btn-ghost" onClick={() => setEditing(false)}>
            Cancelar
          </button>
        </form>
      ) : (
        <h2 id={titleId} class="question-title">
          {question.text}
        </h2>
      )}

      {isAdmin && !editing && (
        <div class="toolbar" role="group" aria-label="Gerir pergunta">
          {votesMode === 'reveal' && (
            <button
              class={question.revealed ? 'btn btn-ghost' : 'btn btn-primary'}
              onClick={() => run(() => store.admin.setRevealed(question.id, !question.revealed))}
            >
              <Icon path={question.revealed ? ICONS.eyeOff : ICONS.eye} size={16} />
              {question.revealed ? 'Ocultar votos' : 'Revelar votos'}
            </button>
          )}
          <span class="toolbar-spacer" />
          <button
            class="icon-btn"
            aria-label="Mover pergunta para cima"
            disabled={isFirst}
            onClick={() => run(() => store.admin.moveQuestion(question.id, -1))}
          >
            <Icon path={ICONS.up} />
          </button>
          <button
            class="icon-btn"
            aria-label="Mover pergunta para baixo"
            disabled={isLast}
            onClick={() => run(() => store.admin.moveQuestion(question.id, 1))}
          >
            <Icon path={ICONS.down} />
          </button>
          <button class="icon-btn" aria-label="Editar pergunta" onClick={startEditing}>
            <Icon path={ICONS.edit} />
          </button>
          <button class="icon-btn icon-danger" aria-label="Apagar pergunta" onClick={remove}>
            <Icon path={ICONS.trash} />
          </button>
        </div>
      )}

      <div class="question-meta">
        <VotesLeft left={question.votesLeft} limit={question.voteLimit} />
        {!question.votesVisible && (
          <span class="hidden-tag">
            <Icon path={ICONS.eyeOff} size={14} />
            {isAdmin
              ? 'Votos ocultos para os participantes — só tu vês a contagem'
              : 'Votos ocultos até serem revelados'}
          </span>
        )}
      </div>

      <AnswerList
        question={question}
        theme={getTheme(state.theme)}
        isAdmin={isAdmin}
        store={store}
        run={run}
      />
      {/* Numa pergunta de escolha só o gestor acrescenta opções. */}
      {(question.kind === 'open' || isAdmin) && (
        <AnswerForm question={question} store={store} run={run} />
      )}
    </section>
  );
}

function VotesLeft({ left, limit }) {
  let label = `Tens ${left} votos por usar`;
  if (left === 1) label = 'Tens 1 voto por usar';
  if (left <= 0) label = limit === 1 ? 'Usaste o teu voto' : `Usaste os teus ${limit} votos`;
  return (
    <span class="votes-left">
      <span class="dots" aria-hidden="true">
        {Array.from({ length: limit }, (_, i) => (
          <span key={i} class={i < left ? 'dot dot-on' : 'dot'} />
        ))}
      </span>
      {label}
    </span>
  );
}

/** Anima as respostas quando mudam de posição na classificação. */
function useReorderAnimation(listRef) {
  const tops = useRef(new Map());
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const next = new Map();
    for (const item of list.children) {
      const top = item.offsetTop;
      const previous = tops.current.get(item.dataset.id);
      next.set(item.dataset.id, top);
      if (!still && previous !== undefined && previous !== top) {
        item.animate(
          [{ transform: `translateY(${previous - top}px)` }, { transform: 'none' }],
          { duration: 320, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
        );
      }
    }
    tops.current = next;
  });
}

function AnswerList({ question, theme, isAdmin, store, run }) {
  const list = useRef(null);
  useReorderAnimation(list);

  const isChoice = question.kind === 'choice';
  if (question.answers.length === 0) {
    return (
      <p class="no-answers">
        {isChoice ? 'Esta pergunta ainda não tem opções.' : 'Ainda sem respostas. Escreve a primeira!'}
      </p>
    );
  }

  const counted = question.answers.some((answer) => answer.votes !== null);
  // O gestor vê a contagem mesmo com os votos ocultos, mas sem classificação:
  // a lista fica na mesma ordem que os participantes veem.
  const ranked = counted && question.votesVisible;

  return (
    <ol ref={list} class="answers">
      {question.answers.map((answer, index) => {
        const hasVotes = answer.votes > 0;
        const pole = ranked && index === 0 && hasVotes;
        const share = hasVotes ? Math.round((answer.votes / question.maxVotes) * 100) : 0;
        // Com um só voto, escolher outra resposta muda o voto: nada fica bloqueado.
        const single = question.voteLimit === 1;
        const outOfVotes = !answer.mine && question.votesLeft <= 0 && !single;
        let action = answer.mine ? 'Retirar o meu voto' : 'Votar';
        if (single && !answer.mine && question.votesLeft <= 0) action = 'Mudar o meu voto para';
        const count =
          answer.votes === null ? '' : ` (${answer.votes} ${answer.votes === 1 ? 'voto' : 'votos'})`;

        return (
          <li
            key={answer.id}
            data-id={answer.id}
            class={answer.mine ? 'answer answer-mine' : 'answer'}
          >
            {ranked && (
              <span
                class={pole ? 'position position-pole' : 'position'}
                data-rank={hasVotes ? index + 1 : undefined}
                aria-hidden="true"
              >
                {hasVotes ? theme.rank(index + 1) : '–'}
              </span>
            )}
            <div class="answer-body">
              <p class="answer-text">{answer.text}</p>
              {counted && (
                <div class="bar" aria-hidden="true">
                  <span style={{ width: `${share}%` }} />
                </div>
              )}
            </div>
            <button
              class="vote"
              aria-pressed={answer.mine ? 'true' : 'false'}
              aria-label={`${action}: ${answer.text}${count}`}
              title={outOfVotes ? 'Já usaste todos os teus votos nesta pergunta' : action}
              disabled={outOfVotes}
              onClick={() => run(() => store.toggleVote(question.id, answer.id))}
            >
              <Icon path={ICONS[answer.mine ? theme.votedIcon : theme.voteIcon]} size={16} />
              {answer.votes !== null ? (
                <span>{answer.votes}</span>
              ) : (
                <span class="vote-text">{answer.mine ? 'Votado' : 'Votar'}</span>
              )}
            </button>
            {isAdmin && (
              <button
                class="icon-btn icon-danger"
                aria-label={`Apagar ${isChoice ? 'opção' : 'resposta'}: ${answer.text}`}
                onClick={() => {
                  if (window.confirm(isChoice ? 'Apagar esta opção?' : 'Apagar esta resposta?')) {
                    run(() => store.admin.deleteAnswer(question.id, answer.id));
                  }
                }}
              >
                <Icon path={ICONS.trash} size={16} />
              </button>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function AnswerForm({ question, store, run }) {
  const [text, setText] = useState('');
  const isChoice = question.kind === 'choice';

  const submit = async (event) => {
    event.preventDefault();
    const value = text.trim();
    if (!value) return;
    // Limpa já o campo (a resposta aparece de imediato na lista); se a escrita
    // falhar, repõe o texto para não se perder.
    setText('');
    const send = isChoice ? store.admin.addChoice : store.addAnswer;
    if (!(await run(() => send(question.id, value)))) setText((now) => now || value);
  };

  return (
    <form class="inline-form answer-form" onSubmit={submit}>
      <input
        type="text"
        aria-label={`${isChoice ? 'Nova opção para' : 'A tua resposta a'}: ${question.text}`}
        placeholder={isChoice ? 'Acrescenta uma opção…' : 'Escreve a tua resposta…'}
        value={text}
        maxLength={MAX_ANSWER_LENGTH}
        onInput={(event) => setText(event.currentTarget.value)}
      />
      <button type="submit" class="btn btn-primary" disabled={!text.trim()}>
        {isChoice ? 'Adicionar' : 'Enviar'}
      </button>
    </form>
  );
}

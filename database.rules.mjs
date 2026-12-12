// Regras de segurança da Firebase Realtime Database.
//
// A base de dados é usada sem Firebase Auth, por isso a autorização assenta
// em dois "carimbos" que só quem conhece um segredo consegue alterar:
//
//  * Gestor  — /adm/<chave> só é legível/gravável se <chave> for a chave
//    derivada da password mestra. Uma escrita reservada ao gestor só é aceite
//    se, na MESMA operação, esse carimbo mudar. A chave nunca fica no site nem
//    no repositório: é injetada aqui pelo CI/CD (scripts/rules.mjs).
//
//  * Votante — /auth/<pergunta>/<pid> guarda um segredo `s` (ilegível) e um
//    contador `n`. Só quem envia o mesmo `s` pode mudar `n`, e os votos de
//    <pid> só são aceites se `n` mudar na mesma operação.
//
// Estrutura:
//   /pub/settings/votesMode            "always" | "reveal"
//   /pub/settings/theme                id do tema (src/lib/themes.js)
//   /pub/questions/<qid>               { text, order, revealed }
//   /pub/answers/<qid>/<aid>           { text, at }
//   /votes/<qid>/<pid>/<0|1|2>         <aid>      (3 slots = 3 votos por pessoa)
//   /auth/<qid>/<pid>                  { s, n }
//   /adm/<chave>                       <nonce>

import { MAX_ANSWER_LENGTH, MAX_QUESTION_LENGTH, VOTES_PER_PERSON } from './src/lib/limits.js';

const ADMIN_KEY_PATTERN = /^[0-9a-f]{64}$/;

/** Sobe `levels` níveis a partir de newData (até à raiz após a escrita). */
const newRoot = (levels) => 'newData' + '.parent()'.repeat(levels);

export function buildRules(adminKey) {
  if (!ADMIN_KEY_PATTERN.test(adminKey)) {
    throw new Error('Chave de gestor inválida (esperados 64 caracteres hexadecimais).');
  }

  // Verdadeiro se o carimbo do gestor mudar nesta operação.
  const admin = (levels) =>
    `${newRoot(levels)}.child('adm/${adminKey}').val() !== root.child('adm/${adminKey}').val()`;

  // Verdadeiro se o carimbo do votante $pid (na pergunta $qid) mudar nesta operação.
  const voterStamp = `'auth/' + $qid + '/' + $pid + '/n'`;
  const voter = (levels) =>
    `${newRoot(levels)}.child(${voterStamp}).val() !== root.child(${voterStamp}).val()`;

  const questionExists = `root.child('pub/questions/' + $qid).exists()`;

  const slots = Array.from({ length: VOTES_PER_PERSON }, (_, i) => String(i));
  // Um voto por resposta: nenhum outro slot pode ter a mesma resposta.
  const distinctVote = slots
    .map((s) => `($slot === '${s}' || newData.parent().child('${s}').val() !== newData.val())`)
    .join(' && ');

  return {
    rules: {
      '.read': false,
      '.write': false,

      adm: {
        $key: {
          '.read': `$key === '${adminKey}'`,
          '.write': `$key === '${adminKey}'`,
          '.validate': 'newData.isString() && newData.val().length <= 40',
        },
      },

      pub: {
        '.read': true,
        '.write': admin(1),

        settings: {
          votesMode: {
            '.validate': `newData.val() === 'always' || newData.val() === 'reveal'`,
          },
          // Só o formato: os temas existentes são conhecidos pelo site, por isso
          // acrescentar um tema não obriga a republicar as regras.
          theme: {
            '.validate': 'newData.isString() && newData.val().matches(/^[a-z]{2,20}$/)',
          },
          $other: { '.validate': false },
        },

        questions: {
          $qid: {
            '.validate': `newData.hasChildren(['text', 'order', 'revealed'])`,
            text: {
              '.validate': `newData.isString() && newData.val().length > 0 && newData.val().length <= ${MAX_QUESTION_LENGTH}`,
            },
            order: { '.validate': 'newData.isNumber()' },
            revealed: { '.validate': 'newData.isBoolean()' },
            $other: { '.validate': false },
          },
        },

        answers: {
          $qid: {
            $aid: {
              // Qualquer pessoa pode criar uma resposta; só o gestor a apaga.
              '.write': `!data.exists() && newData.exists() && ${questionExists}`,
              '.validate': `newData.hasChildren(['text', 'at'])`,
              text: {
                '.validate': `newData.isString() && newData.val().length > 0 && newData.val().length <= ${MAX_ANSWER_LENGTH}`,
              },
              at: { '.validate': 'newData.val() === now' },
              $other: { '.validate': false },
            },
          },
        },
      },

      votes: {
        '.write': `!newData.exists() && ${admin(1)}`,
        $qid: {
          // A contagem só é legível quando os votos estão visíveis.
          '.read': `root.child('pub/settings/votesMode').val() !== 'reveal' || root.child('pub/questions/' + $qid + '/revealed').val() === true`,
          '.write': `!newData.exists() && ${admin(2)}`,
          $pid: {
            // <pid> é aleatório e diferente em cada pergunta: conhecê-lo dá
            // acesso de leitura apenas aos próprios votos.
            '.read': true,
            $slot: {
              '.write': `$slot.matches(/^[0-${VOTES_PER_PERSON - 1}]$/) && ${questionExists} && ${voter(4)}`,
              '.validate': `newData.isString() && root.child('pub/answers/' + $qid + '/' + newData.val()).exists() && ${distinctVote}`,
            },
          },
        },
      },

      auth: {
        '.write': `!newData.exists() && ${admin(1)}`,
        $qid: {
          '.write': `!newData.exists() && ${admin(2)}`,
          $pid: {
            '.write': `newData.exists() && ${questionExists} && (!data.exists() || data.child('s').val() === newData.child('s').val())`,
            '.validate': `newData.hasChildren(['s', 'n'])`,
            s: {
              '.validate': 'newData.isString() && newData.val().length >= 16 && newData.val().length <= 64',
            },
            n: {
              '.validate': 'newData.isString() && newData.val().length > 0 && newData.val().length <= 40',
            },
            $other: { '.validate': false },
          },
        },
      },
    },
  };
}

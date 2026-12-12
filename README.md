# Poll Position

Perguntas, respostas e votos em tempo real, para usar numa reunião ou evento.

**Site:** https://poll-position.pedrovicente.pt

- **Participantes** — quem abrir o URL vê as perguntas, escreve respostas e vota nas que já
  existem. Cada pessoa tem 3 votos por pergunta (um por resposta) e pode retirá-los.
- **Gestor** — com a password mestra define as perguntas, apaga respostas e escolhe se os votos
  estão sempre visíveis ou só depois de carregar em "Revelar votos".
- **Temas** — o gestor escolhe o aspeto do site (Corrida, Alvo, Multidão, Pódio, Urna ou Néon) e
  a mudança aparece de imediato a toda a gente.
- As respostas aparecem ordenadas por votos (por ordem de chegada enquanto os votos estão ocultos).

## Como funciona

Tudo vive numa conta Cloudflare (plano gratuito):

| Peça | Onde |
| --- | --- |
| Site estático (Vite + Preact) | Assets do Worker `poll-position` |
| Servidor | Worker ([`worker/index.js`](worker/index.js)) |
| Dados | Um Durable Object com SQLite ([`worker/poll.js`](worker/poll.js)) |
| Password mestra | Secret `ADMIN_PASSWORD` do Worker |
| Domínio | `poll-position.pedrovicente.pt` (custom domain do Worker) |

Cada browser abre um WebSocket para o Durable Object, que guarda a sondagem e envia a cada
pessoa, em tempo real, só o que ela pode ver. Todas as regras são aplicadas no servidor:

- **Votos** — cada browser tem uma identificação aleatória que só o servidor conhece; o servidor
  garante os 3 votos por pergunta.
- **Votos ocultos** — enquanto não são revelados, a contagem nunca sai do servidor para os
  participantes. O gestor vê-a (sem classificação, na mesma ordem que os outros veem).
- **Gestor** — a password é comparada no servidor com o secret `ADMIN_PASSWORD`. Quem acerta
  recebe um token de sessão (válido nesse separador) que deixa de valer quando a password muda.

## Configuração (uma vez)

1. Na Cloudflare, em **Manage account → Account API tokens**, cria um token com o modelo
   **Edit Cloudflare Workers** para a conta onde está o domínio `pedrovicente.pt`.
2. No GitHub, em **Settings → Secrets and variables → Actions**, cria os secrets:

   | Nome | Valor |
   | --- | --- |
   | `CLOUDFLARE_API_TOKEN` | o token do passo 1 |
   | `CLOUDFLARE_ACCOUNT_ID` | o Account ID (aparece no painel da Cloudflare) |
   | `ADMIN_PASSWORD` | a password mestra (de preferência com 12+ caracteres) |

3. Em **Actions → Deploy → Run workflow**, corre o workflow (ou faz push para o `main`).

O primeiro deploy cria o Worker, o Durable Object e o domínio `poll-position.pedrovicente.pt`
(o certificado pode demorar alguns minutos). Para **mudar a password**, altera o secret
`ADMIN_PASSWORD` e volta a correr o workflow — ou, sem GitHub, `npx wrangler secret put
ADMIN_PASSWORD`.

Em alternativa ao GitHub Actions, podes ligar o repositório em **Workers & Pages → Create →
Import a repository** (comando de build `npm run build`, deploy `npx wrangler deploy`) e definir
`ADMIN_PASSWORD` em **Settings → Variables and Secrets** do Worker.

## Desenvolvimento

```bash
npm install
cp .dev.vars.example .dev.vars   # password de gestor local
npm run dev      # site + servidor + dados locais em http://localhost:8787
npm test         # testa a lógica do servidor (SQLite do Node)
npm run build    # gera o site em dist/
```

Os dados locais ficam em `.wrangler/` e não tocam nos dados publicados.

Para acrescentar um tema: junta-o à lista em [`src/lib/themes.js`](src/lib/themes.js), define as
cores e os motivos em [`src/themes.css`](src/themes.css) e o símbolo em
[`src/theme-mark.jsx`](src/theme-mark.jsx).

## Limites a ter em conta

- Plano gratuito da Cloudflare: 100 000 pedidos por dia ao Worker (repõe à meia-noite UTC) e,
  no Durable Object, 5 milhões de linhas lidas e 100 000 escritas por dia, 5 GB no total. Cada
  voto ou resposta é uma escrita; as leituras só acontecem quando o objeto acorda, porque o
  estado fica em memória.
- Sem logins, "uma pessoa" é um browser: quem abrir o site noutro browser ou em modo privado
  volta a ter 3 votos.
- Qualquer pessoa com o URL pode escrever respostas; o gestor pode apagá-las.

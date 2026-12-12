# Poll Position

Perguntas, respostas e votos em tempo real, para usar numa reunião ou evento.

**Site:** https://neteinstein.github.io/Poll-Position/

- **Participantes** — quem abrir o URL vê as perguntas, escreve respostas e vota nas que já
  existem. Cada pessoa tem 3 votos por pergunta (um por resposta) e pode retirá-los.
- **Gestor** — com a password mestra define as perguntas, apaga respostas e escolhe se os votos
  estão sempre visíveis ou só depois de carregar em "Revelar votos".
- **Temas** — o gestor escolhe o aspeto do site (Corrida, Alvo, Multidão, Pódio, Urna ou Néon) e
  a mudança aparece de imediato a toda a gente.
- As respostas aparecem ordenadas por votos (por ordem de chegada enquanto os votos estão ocultos).

## Como funciona

| Peça | Onde |
| --- | --- |
| Site estático (Vite + Preact) | GitHub Pages, publicado pelo workflow `Deploy` |
| Dados partilhados | Firebase Realtime Database |
| Password mestra | Secret `ADMIN_PASSWORD` do repositório |

Não há logins. O que cada pessoa pode fazer é garantido pelas regras de segurança da base de
dados ([`database.rules.mjs`](database.rules.mjs)), não pelo código do site.

A password mestra nunca aparece no repositório nem no site publicado. No deploy, o CI/CD
converte-a numa chave (PBKDF2) e grava essa chave nas regras da base de dados, que não são
públicas. Quando o gestor escreve a password, o browser calcula a mesma chave e a base de dados
confirma se está certa.

## Configuração (uma vez)

Sem base de dados configurada o site funciona em **modo de demonstração**: os dados ficam só no
browser de cada pessoa e a password de gestor é `demo`. Para o ligar a uma base de dados real:

1. Na [consola Firebase](https://console.firebase.google.com/), cria um projeto e, em
   **Build → Realtime Database**, cria a base de dados em **modo bloqueado**. Copia o URL
   (ex.: `https://o-teu-projeto-default-rtdb.europe-west1.firebasedatabase.app`).
2. Em **Definições do projeto → Contas de serviço**, gera uma nova chave privada (ficheiro JSON).
3. No GitHub, em **Settings → Secrets and variables → Actions**, cria:

   | Tipo | Nome | Valor |
   | --- | --- | --- |
   | Variable | `FIREBASE_DATABASE_URL` | o URL do passo 1 |
   | Secret | `ADMIN_PASSWORD` | a password mestra (mínimo 8 caracteres) |
   | Secret | `FIREBASE_SERVICE_ACCOUNT` | o conteúdo do JSON do passo 2 |

4. Em **Actions → Deploy → Run workflow**, corre o workflow.

Para **mudar a password**, altera o secret `ADMIN_PASSWORD` e volta a correr o workflow.

Se preferires não dar uma conta de serviço ao GitHub, publica as regras à mão: corre
`ADMIN_PASSWORD='...' npm run rules:print` e cola o resultado em
**Realtime Database → Regras** na consola Firebase (repete sempre que mudares a password ou que
o ficheiro das regras for alterado).

## Desenvolvimento

```bash
npm install
npm run dev      # site local em modo de demonstração
npm test         # testa as regras de segurança no emulador (precisa de Java)
npm run build    # gera o site em dist/
```

Para o site local usar uma base de dados real, copia `.env.example` para `.env.local` e preenche
o URL.

Para acrescentar um tema: junta-o à lista em [`src/lib/themes.js`](src/lib/themes.js), define as
cores e os motivos em [`src/themes.css`](src/themes.css) e o símbolo em
[`src/theme-mark.jsx`](src/theme-mark.jsx).

## Limites a ter em conta

- Sem logins, "uma pessoa" é um browser: quem abrir o site noutro browser ou em modo privado
  volta a ter 3 votos.
- Enquanto os votos estão ocultos, ninguém vê a contagem — nem o gestor — até serem revelados.
- Qualquer pessoa com o URL pode escrever respostas; o gestor pode apagá-las.

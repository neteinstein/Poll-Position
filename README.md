<div align="center">

# 🏁 Poll Position

### Live questions, answers and votes for your next meeting or event

Ask the room a question, let everyone write answers and vote on the best ones —
and watch the ranking change in real time.

[![Website](https://img.shields.io/badge/visit-poll--position.pedrovicente.pt-0e7490?style=for-the-badge&logo=googlechrome&logoColor=white)](https://poll-position.pedrovicente.pt)

[![Deploy](https://img.shields.io/github/actions/workflow/status/neteinstein/Poll-Position/deploy.yml?branch=main&style=flat-square&label=deploy&logo=cloudflareworkers&logoColor=white)](https://github.com/neteinstein/Poll-Position/actions/workflows/deploy.yml)
[![Last commit](https://img.shields.io/github/last-commit/neteinstein/Poll-Position?style=flat-square&color=f59e0b)](https://github.com/neteinstein/Poll-Position/commits/main)

![Preact](https://img.shields.io/badge/Preact-11-673AB8?style=flat-square&logo=preact&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare-Workers-F38020?style=flat-square&logo=cloudflare&logoColor=white)
![Durable Objects](https://img.shields.io/badge/Durable%20Objects-SQLite-003B57?style=flat-square&logo=sqlite&logoColor=white)
![Language](https://img.shields.io/badge/🇵🇹%20PT-interface-0e7490?style=flat-square)

<br />

<a href="https://poll-position.pedrovicente.pt">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/home-dark.webp" />
    <img src=".github/readme/home-light.webp" alt="A question with five answers ranked by votes, the leader marked P1" width="900" />
  </picture>
</a>

</div>

---

## ✨ What's inside

|     |                        |                                                                                  |
| --- | ---------------------- | -------------------------------------------------------------------------------- |
| 🙋  | **Participants**       | Open the link, write answers and vote — no sign-up, no app to install            |
| ☑️  | **Ready-made options** | Ask an open question, or write the options yourself and let people just vote     |
| 🗳️  | **Up to three votes**  | One per answer — the manager picks 1, 2 or 3 per question; tap again to undo     |
| 🏆  | **Live ranking**       | Answers reorder as the votes come in, with a bar for every answer                |
| 🙈  | **Hidden votes**       | Keep the count secret until you press “Revelar votos” — only the manager sees it |
| 🔐  | **Manager mode**       | One master password to add, edit, reorder and delete questions and answers       |
| 🎨  | **Six themes**         | Racing, Bullseye, Crowd, Podium, Ballot and Neon — switched live for everyone    |

## 📸 A quick tour

<table>
  <tr>
    <td width="50%"><img src=".github/readme/manager.webp" alt="Manager mode: vote visibility, theme picker, a new question with pre-defined options, and the hidden vote counts only the manager can see" /><p align="center"><b>🔐 Manager mode</b></p></td>
    <td width="50%"><img src=".github/readme/hidden-votes.webp" alt="A participant's view while votes are hidden: answers in arrival order, with only their own vote marked" /><p align="center"><b>🙈 Votes hidden until revealed</b></p></td>
  </tr>
  <tr>
    <td width="50%"><img src=".github/readme/themes.webp" alt="The Bullseye theme: dark navy header with a target, red ranking" /><p align="center"><b>🎯 One of six themes</b></p></td>
    <td width="50%" align="center"><img src=".github/readme/mobile.webp" alt="The Crowd theme on a phone, answers ranked #1 to #5" width="200" /><p align="center"><b>📱 Made for phones</b></p></td>
  </tr>
</table>

## 💡 Nice touches

- ⚡ **Real time** — every change reaches everyone over a WebSocket, no refreshing
- 🛡️ **Fair by design** — the server enforces the vote limit and never sends hidden counts to participants
- 🔁 **Reconnects on its own** — drop the Wi-Fi, come back, and you're right where you left off
- 🎨 **Themes for the occasion** — the manager picks one and the whole room changes at once
- ♿ **Accessible** — keyboard friendly, screen-reader labels, and calm when you prefer reduced motion
- 💸 **Free to run** — the site, server and data all fit in Cloudflare's free plan

## 🚀 Run it locally

You'll need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm ci
cp .dev.vars.example .dev.vars   # sets a local manager password
```

```bash
npm run dev
```

Then open <http://localhost:8787>, press **Gestor** and start a poll. 🎉

## 🛠️ Under the hood

Curious how it's built — the Durable Object, the protocol, security, deployment and limits?
It's all in **[TECH.md](TECH.md)**.

## 💛 Like what you see?

Poll Position is free. If it helped your meeting, you can say thanks with a
[donation](https://www.pedrovicente.pt/donate) — or just come and say hi:

[![LinkedIn](https://img.shields.io/badge/LinkedIn-neteinstein-0A66C2?style=flat-square&logo=linkedin&logoColor=white)](https://www.linkedin.com/in/neteinstein/)
[![X](https://img.shields.io/badge/X-@neteinstein-000000?style=flat-square&logo=x&logoColor=white)](https://www.twitter.com/neteinstein)
[![GitHub](https://img.shields.io/badge/GitHub-neteinstein-181717?style=flat-square&logo=github&logoColor=white)](https://github.com/neteinstein)
[![Medium](https://img.shields.io/badge/Medium-@neteinstein-000000?style=flat-square&logo=medium&logoColor=white)](https://medium.com/@neteinstein)

<div align="center">
<sub>Made with ☕ in Porto 🇵🇹</sub>
</div>

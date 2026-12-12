#!/usr/bin/env node
// Gera as regras da Realtime Database com a chave de gestor derivada da
// password mestra, e (opcionalmente) publica-as.
//
//   ADMIN_PASSWORD=... node scripts/rules.mjs print
//       Escreve as regras em JSON no stdout (para colar na consola Firebase).
//
//   ADMIN_PASSWORD=... FIREBASE_DATABASE_URL=... FIREBASE_SERVICE_ACCOUNT='{...}' \
//     node scripts/rules.mjs deploy
//       Publica as regras na base de dados. É o que o CI/CD faz.

import { buildRules } from '../database.rules.mjs';
import { deriveAdminKey } from '../src/lib/admin-key.js';

const MIN_PASSWORD_LENGTH = 8;

function fail(message) {
  console.error(`Erro: ${message}`);
  process.exit(1);
}

async function renderRules() {
  const password = process.env.ADMIN_PASSWORD ?? '';
  if (password.length < MIN_PASSWORD_LENGTH) {
    fail(`define ADMIN_PASSWORD com pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`);
  }
  return JSON.stringify(buildRules(await deriveAdminKey(password)), null, 2);
}

async function deploy() {
  const databaseURL = (process.env.FIREBASE_DATABASE_URL ?? '').trim();
  if (!databaseURL) fail('falta FIREBASE_DATABASE_URL.');

  let serviceAccount;
  try {
    serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT ?? '');
  } catch {
    fail('FIREBASE_SERVICE_ACCOUNT tem de conter o JSON da conta de serviço.');
  }

  const rules = await renderRules();
  const { initializeApp, cert } = await import('firebase-admin/app');
  const { getDatabase } = await import('firebase-admin/database');
  const app = initializeApp({ credential: cert(serviceAccount), databaseURL });
  try {
    await getDatabase(app).setRules(rules);
  } catch (error) {
    // Só a mensagem: o erro completo é enorme e não ajuda nos logs do CI.
    fail(`não foi possível publicar as regras. ${error.message}`);
  }
  console.log('Regras da base de dados publicadas.');
}

const command = process.argv[2];
if (command === 'print') {
  console.log(await renderRules());
} else if (command === 'deploy') {
  await deploy();
  process.exit(0);
} else {
  fail('uso: node scripts/rules.mjs <print|deploy>');
}

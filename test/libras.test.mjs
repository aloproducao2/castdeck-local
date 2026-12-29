import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { LibrasService, registerLibrasRoutes } from '../server/libras.js';

const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-libras-unit-'));
try {
  const svc = new LibrasService({ dataDir: tmpData });

  // 1. Expressões compostas + limpeza de artigos + lemmatização sem precisar de internet
  const g1 = svc.ptToGloss('Bom dia a todos, sejam bem-vindos ao vivo!');
  assert.ok(g1.tokens.includes('BOM_DIA'), 'deve reconhecer BOM_DIA: ' + g1.gloss);
  assert.ok(g1.tokens.includes('BEM_VINDO'), 'deve reconhecer BEM_VINDO: ' + g1.gloss);
  assert.ok(g1.tokens.includes('AO_VIVO'), 'deve reconhecer AO_VIVO: ' + g1.gloss);
  assert.ok(!g1.tokens.includes('A'), 'artigo "a" isolado deve ser removido em Libras: ' + g1.gloss);

  // 2. Plurais e conjugações verbais comuns + números
  const g2 = svc.ptToGloss('Nós falamos hoje 2026 com amigos');
  assert.ok(g2.tokens.includes('NÓS'), g2.gloss);
  assert.ok(g2.tokens.includes('HOJE'), g2.gloss);
  assert.ok(g2.tokens.includes('AMIGO'), g2.gloss);
  assert.ok(g2.tokens.includes('2') && g2.tokens.includes('6'), 'números viram dígitos: ' + g2.gloss);

  // 3. Datilologia para nome próprio / palavra desconhecida (incluindo palavras longas >16 letras e hífens)
  const g3 = svc.ptToGloss('Olá Kallemback');
  assert.equal(g3.tokens[0], 'OLÁ');
  assert.ok(g3.tokens.slice(1).join('') === 'KALLEMBACK', 'nome próprio deve ir para datilologia: ' + g3.gloss);

  const gLong = svc.ptToGloss('inconstitucionalidade bem-vinda segunda-feira');
  assert.ok(gLong.tokens.join('').includes('INCONSTITUCIONALIDADE'), 'palavra longa (>16 chars) não pode ser cortada: ' + gLong.gloss);
  assert.ok(gLong.tokens.includes('BEM_VINDO'), 'hífen em bem-vinda deve casar expressão composta: ' + gLong.gloss);
  assert.ok(gLong.tokens.length >= 23, 'segunda-feira não pode sumir: ' + gLong.gloss);

  // 4. API HTTP local + proteção contra path traversal
  const app = express();
  app.use(express.json());
  const api = express.Router();
  registerLibrasRoutes({ app, api, localOnly: (_req, _res, next) => next(), libras: svc, publicDir: path.resolve('public') });
  app.use('/api', api);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  try {
    const st = await (await fetch(`http://127.0.0.1:${port}/api/libras/status`)).json();
    assert.equal(st.ok, true);
    assert.equal(st.unityCached, false);

    const tr = await (await fetch(`http://127.0.0.1:${port}/api/libras/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Boa noite pessoal!', mode: 'local' }),
    })).json();
    assert.equal(tr.ok, true);
    assert.ok(tr.gloss.includes('BOA_NOITE'), tr.gloss);
    assert.ok(tr.gloss.includes('PESSOAL'), tr.gloss);

    const badPath = await fetch(`http://127.0.0.1:${port}/libras/app/..%2F..%2Fpackage.json`);
    assert.ok([400, 403, 404].includes(badPath.status), 'traversal bloqueado: ' + badPath.status);
  } finally {
    server.close();
  }

  console.log('LIBRAS_UNIT_OK');
} finally {
  fs.rmSync(tmpData, { recursive: true, force: true });
}

// Regressão da fonte OMT (Open Media Transport), 2026-12-10.
// Estático + bridge real: valida que o build instala o bridge/runtime e que
// descoberta/test-source do libomt funcionam quando as DLLs estão presentes.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

let falhou = false;
const ok = (nome, cond, info = '') => {
  if (!cond) falhou = true;
  console.log(`${cond ? 'OK   ' : 'FALHA'} ${nome}${cond ? '' : ' :: ' + String(info)}`);
};
const read = (p) => fs.readFileSync(p, 'utf8');
const studio = read('public/js/studio/studio.js');
const omtServer = read('server/omt.js');
const index = read('server/index.js');
const ingest = read('public/js/studio/ingest.js');
const build = read('build/build-exe.mjs');
const iss = read('build/installer/CastDeck.iss');

ok('OMT importado no estúdio', /import \{ createOmt \} from '\.\/omt\.js'/.test(studio));
ok('OMT instanciado no estúdio', /createOmt\(\{ api, \$, esc, toast, modal, ingest, removeSource \}\)/.test(studio));
ok('OMT escondido fora do Windows', /hw\?\.soc\?\.platform === 'win32'/.test(studio));
ok('OMT filtrado do painel de entradas', /s\.kind !== 'omt'/.test(ingest));
ok('API OMT local-only', /const omtLocalOnly = .*isLocalReq/.test(index));
ok('shutdown limpa OMT uma vez', (index.match(/omtSource\.stopAll\(\)/g) || []).length === 2);
ok('build compila/copia bridge OMT', /function buildOmtBridge/.test(build) && /castdeck-omt\.exe/.test(build));
ok('instalador inclui runtime OMT', /castdeck-omt\.exe/.test(iss) && /libomt\.dll/.test(iss));

const bridge = path.resolve('build/vendor/win-x64/castdeck-omt.exe');
if (!fs.existsSync(bridge)) {
  console.log('SKIP bridge OMT ausente (build/vendor/win-x64/castdeck-omt.exe)');
} else {
  const v = spawnSync(bridge, ['version'], { encoding: 'utf8', timeout: 5000 });
  ok('bridge responde version', v.status === 0 && /"runtime"/.test(v.stdout || ''), v.stderr || v.stdout);
  const testName = 'CastDeck OMT Teste ' + Date.now().toString().slice(-6);
  const src = spawn(bridge, ['test-source', testName, '20'], { stdio: 'ignore' });
  try {
    let found = false;
    let last = '';
    // mDNS pode demorar alguns segundos para anunciar o novo sender; tenta algumas vezes.
    for (let i = 0; i < 4 && !found; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const list = spawnSync(bridge, ['list', '2200'], { encoding: 'utf8', timeout: 7000 });
      last = list.stdout || list.stderr || '';
      found = last.includes(testName);
    }
    ok('descoberta OMT encontra o test-source', found, last);
  } finally {
    try { src.kill(); } catch { }
  }
  await new Promise((r) => setTimeout(r, 300));
}

ok('servidor expõe rotas OMT', /api\.(get|post|delete)\('\/omt\//.test(index));
ok('servidor limpa caminho quando start falha', /removeSource\(key, \{ force: true \}\)/.test(omtServer));
ok('OMT usa CPU/libx264 por padrão', /CASTDECK_OMT_ENCODER \|\| 'libx264'/.test(omtServer));
ok('descoberta OMT tem cache curto', /_listCacheAt < 2500/.test(omtServer));
ok('áudio OMT entra no PGM por padrão', /if \(si\?\.kind === 'omt'\)/.test(ingest) && /savedProgram !== true && savedProgram !== false/.test(ingest) && /setProgram\(audioId, true, \{ save: false \}\)/.test(ingest));
console.log(falhou ? '\nOMT_TEST_FAIL' : '\nOMT_TEST_OK');
process.exit(falhou ? 1 : 0);

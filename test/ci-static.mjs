// Verificação estática para o CI do GitHub.
// Não sobe servidor, não baixa binários e não precisa de rede.
// - sintaxe de todo JS/MJS/CJS ativo
// - proíbe o SPDX antigo (só a versão 3) fora de backups/vendor
// - valida os dicionários de tradução (se existirem no checkout público)
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const roots = ['server', 'public', 'build', 'native', 'src-tauri', 'android/app/src', 'crates', 'test', 'docs'];
const skip = /(^|[\\/])(node_modules|dist|vendor|tmp|backups?|target|recordings|data|scratch|android[\\/]app[\\/]build)([\\/]|$)|docs[\\/](ai|audit)([\\/]|$)/;
const jsExt = new Set(['.js', '.mjs', '.cjs']);
const allCodeExt = new Set([...jsExt, '.ts', '.tsx']);
const textExt = new Set([...allCodeExt, '.html', '.css', '.json', '.md', '.toml', '.yml', '.yaml', '.xml', '.iss']);
const errors = [];

function walk(dir, out = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (skip.test(p)) continue;
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const files = [];
for (const r of roots) {
  const abs = path.join(root, r);
  if (fs.existsSync(abs)) walk(abs, files);
}

for (const f of files) {
  const ext = path.extname(f).toLowerCase();
  if (!textExt.has(ext)) continue;
  let text;
  try { text = fs.readFileSync(f, 'utf8'); } catch { continue; }
  const oldSpdx = 'AGPL-3.0-' + 'only';
  if (text.includes(oldSpdx)) errors.push(`SPDX antigo (${oldSpdx}): ${path.relative(root, f)}`);
  // O SDK/runtime NDI não pode ser redistribuído no repositório público.
  const ndiPattern = new RegExp(['Processing\\.NDI\\.Lib', '(^|[\\\\/])libndi\\.', 'NDI SDK ' + 'License Agreement', '^grandiose\\.node$'].join('|'), 'i');
  if (ndiPattern.test(f)) errors.push(`NDI SDK proibido no repositório: ${path.relative(root, f)}`);
  if (!jsExt.has(ext)) continue;
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) errors.push(`Sintaxe: ${path.relative(root, f)}\n${(r.stderr || '').trim()}`);
}

for (const f of ['public/js/i18n/strings.json', 'landpage/js/i18n/strings.json']) {
  const abs = path.join(root, f);
  if (!fs.existsSync(abs)) continue;
  try { JSON.parse(fs.readFileSync(abs, 'utf8')); }
  catch (e) { errors.push(`JSON inválido: ${f}: ${e.message}`); }
}

for (const f of ['LICENSE', 'NOTICE', 'SOURCE-OFFER.md', 'COMMERCIAL-LICENSE.md', 'package.json']) {
  if (!fs.existsSync(path.join(root, f))) errors.push(`Arquivo legal ausente: ${f}`);
}
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
if (pkg.license !== 'AGPL-3.0-or-later') errors.push(`package.json license=${pkg.license} (esperado AGPL-3.0-or-later)`);

if (errors.length) {
  console.error(`\nCI_STATIC_FAIL (${errors.length})\n`);
  for (const e of errors) console.error('- ' + e);
  process.exit(1);
}
console.log(`CI_STATIC_OK (${files.length} arquivos verificados)`);

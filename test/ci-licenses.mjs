// Verificação de licenças das dependências npm no CI.
// Objetivo: impedir que uma dependência GPL/AGPL/LGPL ou sem licença entre
// silenciosamente no bundle. Casos de copyleft no código nativo continuam
// permitidos (ex.: FFmpeg GPLv3 e rust-airplay GPLv3), mas passam por revisão
// humana documentada em docs/audit/.
import fs from 'node:fs';
import path from 'node:path';

const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
function pkgLicense(key) {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(key, 'package.json'), 'utf8'));
    const l = p.license || (Array.isArray(p.licenses) ? p.licenses.map((x) => x.type).join(' OR ') : '');
    return String(l || '').trim();
  } catch { return ''; }
}
const ALLOW = new Set([
  'MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', '0BSD',
  'BlueOak-1.0.0', 'Unlicense', 'MPL-2.0', 'CC0-1.0', 'Zlib', 'WTFPL',
  'MIT OR WTFPL', '(MIT OR WTFPL)', 'BSD-2-Clause OR MIT OR Apache-2.0',
  '(BSD-2-Clause OR MIT OR Apache-2.0)',
]);
const REVIEW = new Map([
  // pacotes locais/workspace: licença vem do package.json do próprio projeto
  ['node_modules/grandiose', 'Apache-2.0 (local native/grandiose)'],
]);
const problems = [];
const summary = new Map();
let total = 0;
for (const [key, v] of Object.entries(lock.packages || {})) {
  if (!key.startsWith('node_modules/')) continue;
  total++;
  const lic = String(v.license || '').trim() || pkgLicense(key);
  if (REVIEW.has(key)) continue;
  if (!lic) { problems.push(`${key}@${v.version}: LICENSE MISSING`); continue; }
  const norm = lic.replace(/^\(|\)$/g, '').trim();
  summary.set(lic, (summary.get(lic) || 0) + 1);
  if (!ALLOW.has(lic) && !ALLOW.has(norm)) problems.push(`${key}@${v.version}: ${lic} (revisão humana necessária)`);
}
console.log(`npm packages: ${total}`);
console.log([...summary.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `  ${n}\t${k}`).join('\n'));
if (problems.length) {
  console.error('\nCI_LICENSES_FAIL');
  for (const p of problems) console.error(' - ' + p);
  process.exit(1);
}
console.log('\nCI_LICENSES_OK');

// Testa o download/verificação do atualizador sem instalar nada.
// Cobre o nome novo do Windows (-build2.exe), o hash SHA-256 e o caminho /dl/ do site.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Updater, buildWindowsApplyScript } from '../server/updater.js';

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'castdeck-updater-test-'));
const payload = Buffer.from('CastDeck update test payload\n'.repeat(100));
const sha256 = crypto.createHash('sha256').update(payload).digest('hex');
const artifact = {
  platform: 'windows-x64',
  file: 'downloads/9.9.9/CastDeck-9.9.9-windows-x64-build2.exe',
  size: payload.length,
  sha256,
  available: true,
};
const urls = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  urls.push(String(url));
  if (String(url).includes('/releases.json')) {
    return new Response(JSON.stringify({ releases: [{ version: '9.9.9', artifacts: [artifact] }] }), { status: 200 });
  }
  if (String(url).includes('/dl/')) return new Response(payload, { status: 200, headers: { 'Content-Length': String(payload.length) } });
  return new Response('not found', { status: 404 });
};

try {
  const up = new Updater({ dataDir: dir, target: 'windows-x64', version: '1.0.0', packaged: true });
  await up.run();
  assert.equal(up.st.state, 'ready', 'download deve terminar ready');
  assert.equal(up.st.version, '9.9.9');
  assert.equal(up.st.got, payload.length, 'deve baixar todos os bytes');
  assert.equal(await fs.readFile(up.file, 'utf8'), payload.toString(), 'conteúdo baixado deve ser preservado');
  assert.ok(urls.some((u) => u.includes('/releases.json?t=')), 'deve consultar releases.json sem cache');
  assert.ok(urls.some((u) => u.includes('/dl/9.9.9/CastDeck-9.9.9-windows-x64-build2.exe')), 'deve baixar pela rota /dl/');

  // Hash errado: não pode marcar ready.
  const bad = { ...artifact, sha256: '0'.repeat(64) };
  globalThis.fetch = async (url) => {
    if (String(url).includes('/releases.json')) return new Response(JSON.stringify({ releases: [{ version: '9.9.9', artifacts: [bad] }] }), { status: 200 });
    return new Response(payload, { status: 200 });
  };
  const up2 = new Updater({ dataDir: dir, target: 'windows-x64', version: '1.0.0', packaged: true });
  await assert.rejects(() => up2.run(), /SHA-256/);
  assert.equal(up2.st.state, 'idle');
  // Pasta update ocupada (CWD dentro dela + arquivo bloqueado): não pode falhar com EBUSY.
  const prevCwd = process.cwd();
  const up3 = new Updater({ dataDir: dir, target: 'windows-x64', version: '1.0.0', packaged: true });
  await fs.mkdir(up3.dir, { recursive: true });
  const lockedFile = path.join(up3.dir, path.basename(artifact.file));
  const fh = await fs.open(lockedFile, 'w');
  try {
    process.chdir(up3.dir);
    globalThis.fetch = async (url) => {
      if (String(url).includes('/releases.json')) return new Response(JSON.stringify({ releases: [{ version: '9.9.9', artifacts: [artifact] }] }), { status: 200 });
      return new Response(payload, { status: 200, headers: { 'Content-Length': String(payload.length) } });
    };
    await up3.run();
    assert.equal(up3.st.state, 'ready', 'download deve concluir mesmo com pasta/arquivo travado');
    assert.equal(await fs.readFile(up3.file, 'utf8'), payload.toString());
  } finally {
    process.chdir(prevCwd);
    await fh.close().catch(() => {});
  }

  // macOS DMG: fallback para release anterior com DMG enquanto o mais recente ainda compila, + SHA256SUMS.txt.
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/releases/latest')) return new Response(JSON.stringify({ tag_name: 'v9.9.10', assets: [] }), { status: 200 });
    if (u.includes('/releases?per_page=5')) {
      return new Response(JSON.stringify([
        { tag_name: 'v9.9.10', assets: [] },
        { tag_name: 'v9.9.9', assets: [{ name: 'CastDeck-9.9.9-macos-universal.dmg', size: payload.length, browser_download_url: 'https://example.invalid/dmg' }] },
      ]), { status: 200 });
    }
    if (u.includes('SHA256SUMS.txt')) return new Response(`${sha256}  CastDeck-9.9.9-macos-universal.dmg\n`, { status: 200 });
    if (u === 'https://example.invalid/dmg') return new Response(payload, { status: 200, headers: { 'Content-Length': String(payload.length) } });
    return new Response('not found', { status: 404 });
  };
  const upDmg = new Updater({ dataDir: dir, target: 'macos-dmg', version: '1.0.0', packaged: true });
  await upDmg.run();
  assert.equal(upDmg.st.state, 'ready');
  assert.equal(upDmg.st.version, '9.9.9');

  // Windows: preserva caminhos Unicode/acentuados e ativa saída de UAC quando elevado.
  const ps1 = buildWindowsApplyScript({
    src: "C:\\Users\\João\\AppData\\Local\\CastDeck\\update\\O'Brian & TV.exe",
    dst: "C:\\Program Files\\Estúdio CastDeck\\CastDeck.exe",
    launcherPid: '4321',
    appName: 'CastDeck.exe',
    elevated: true,
  });
  assert.ok(ps1.startsWith('\uFEFF'), 'script PowerShell deve começar com BOM UTF-8');
  assert.ok(ps1.includes("C:\\Users\\João\\AppData\\Local\\CastDeck\\update\\O''Brian & TV.exe"));
  assert.ok(ps1.includes('C:\\Program Files\\Estúdio CastDeck\\CastDeck.exe'));
  assert.ok(ps1.includes('$elevated = $true'));

  console.log('OK updater download/hash/build2/ebusy/dmg/unicode');
} finally {
  globalThis.fetch = realFetch;
  await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
}

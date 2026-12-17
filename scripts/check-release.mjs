// Confere o build de release (dist/) depois de `npm run build` (CI e antes de cada deploy):
// - Pocket TTS desligado: nenhum worker, URL ou repositório do Pocket no bundle (a menos que VITE_ENABLE_POCKET=true);
// - licenças e código-fonte correspondente do eSpeak NG presentes e idênticos aos do repositório;
// - link "Código-fonte desta versão" apontando para um commit (com --require-commit, falha sem ele).
//
//   npm run build && npm run check:release [-- --require-commit]
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const licenseFiles = JSON.parse(readFileSync(path.join(ROOT, 'license-files.json'), 'utf8'));
const pocketEnabled = process.env.VITE_ENABLE_POCKET === 'true';
const requireCommit = process.argv.includes('--require-commit');

const failures = [];
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FALHA'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(name);
};

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const code = walk(DIST)
  .filter((f) => /\.(js|html|css)$/.test(f))
  .map((f) => ({ f: path.relative(DIST, f), text: readFileSync(f, 'utf8') }));

const POCKET_MARKERS = ['pocket-tts-onnx', 'pocket-tts-without-voice-cloning', 'pocket.worker', 'flow_lm_main'];
const pocketHits = code.flatMap(({ f, text }) => POCKET_MARKERS.filter((m) => text.includes(m)).map((m) => `${f}: ${m}`));
if (pocketEnabled) check('Pocket TTS no bundle (VITE_ENABLE_POCKET=true)', pocketHits.length > 0);
else check('Pocket TTS fora do bundle público', pocketHits.length === 0, pocketHits.slice(0, 5).join('; '));

for (const [dest, from] of Object.entries(licenseFiles)) {
  let same = false;
  try {
    same = readFileSync(path.join(DIST, dest)).equals(readFileSync(path.join(ROOT, from)));
  } catch {
    /* ausente */
  }
  check(`dist/${dest} = ${from}`, same);
}

const repo = pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, '');
const app = code.map((c) => c.text).join('\n');
const commit = app.match(new RegExp(`${repo.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}/tree/([0-9a-f]{40})`))?.[1];
check(`versão ${pkg.version} no app`, app.includes(pkg.version));
if (requireCommit) check('link para o código-fonte do commit exato', Boolean(commit), commit ?? 'build sem commit (árvore com alterações?)');
else console.log(`info  código-fonte: ${commit ? `${repo}/tree/${commit}` : `${repo} (sem commit exato)`}`);

if (failures.length) {
  console.error(`\n${failures.length} verificação(ões) falharam.`);
  process.exit(1);
}
console.log('\nBuild de release conferido.');

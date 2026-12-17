// Baixa arquivos de terceiros usados só nos testes, que não são versionados no repositório (Etapa 5): o tokenizador
// SentencePiece do Pocket TTS (Kyutai, CC BY 4.0) — a aplicabilidade do aviso de "uso proibido" da Kyutai ainda não
// foi avaliada juridicamente, e o projeto não redistribui arquivos da Kyutai. Mesma origem, revisão fixa e SHA-256
// que o app usa (src/lib/pocket/config.ts); o teste confere o hash de novo.
//
//   npm run fixtures:fetch        (grava em .local/fixtures/, ignorado pelo Git)
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, '.local', 'fixtures');

const FILES = [
  {
    name: 'pocket-pt-tokenizer.model',
    url: 'https://huggingface.co/KevinAHM/pocket-tts-onnx/resolve/58a6d00cf13d239b6748cb0769f35c580a8f606c/onnx/portuguese/tokenizer.model',
    sha256: '3aa51309c55f114771c156aaeb86f6fc325991364aa3c38af74aecf1cbd0fade',
  },
];

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

mkdirSync(OUT, { recursive: true });
for (const f of FILES) {
  const dest = path.join(OUT, f.name);
  if (existsSync(dest) && sha256(readFileSync(dest)) === f.sha256) {
    console.log(`ok (cache) ${f.name}`);
    continue;
  }
  const res = await fetch(f.url);
  if (!res.ok) throw new Error(`${f.name}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const got = sha256(buf);
  if (got !== f.sha256) throw new Error(`${f.name}: SHA-256 ${got} ≠ ${f.sha256}`);
  writeFileSync(dest, buf);
  console.log(`baixado ${f.name} (${buf.length} bytes, SHA-256 conferido)`);
}

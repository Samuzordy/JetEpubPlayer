// Gera a saída IPA pt-BR de um build do espeak-ng para o corpus de verificação (frases sintéticas + casos difíceis).
// Usado para comparar um novo build com o anterior antes de trocá-lo (o Kokoro foi treinado com esses fonemas).
//   node scripts/espeak-ipa-corpus.mjs [vendor/espeak-ng/dist/espeak-ng.js] [saida.json]
// A referência versionada (build 0.3.5) está em src/lib/kokoro/__fixtures__/espeak-ipa-ptbr.json e é conferida por
// src/lib/kokoro/espeakReference.test.ts.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { syntheticParagraphs } from './lib/synthetic.mjs';

export function corpus() {
  const extra = readFileSync(new URL('./lib/espeak-casos.txt', import.meta.url), 'utf8').split(/\r?\n/).filter(Boolean);
  const out = [...extra];
  for (const seed of [1, 2, 3, 4, 5, 7, 11]) for (const p of syntheticParagraphs(60, seed)) out.push(...p.split(/(?<=[.!?…])\s+/));
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [modPath = 'vendor/espeak-ng/dist/espeak-ng.js', out = '.local/espeak-ipa.json'] = process.argv.slice(2);
  const { default: factory } = await import(pathToFileURL(path.resolve(modPath)).href);
  const m = await factory();
  const w = new m.eSpeakNGWorker();
  if (w.set_voice('pt-br') !== 0) throw new Error('voz pt-br indisponível');
  const entries = corpus().map((t) => {
    const { code, ipa } = w.synthesize_ipa(t);
    return [t, code, ipa];
  });
  writeFileSync(out, JSON.stringify({ source: modPath, entries }));
  console.log(`${entries.length} frases → ${out}`);
}

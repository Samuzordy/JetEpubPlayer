// O espeak-ng empacotado (vendor/espeak-ng, compilado do fonte) precisa produzir exatamente os mesmos fonemas pt-BR que
// o build anterior: o Kokoro foi treinado com eles. Referência: 1.330 frases (sintéticas + casos difíceis).
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadEspeak } from './espeak';
import type { EspeakIpa } from './phonemize';

type Reference = { entries: [text: string, code: number, ipa: string][] };
const reference = JSON.parse(readFileSync('src/lib/kokoro/__fixtures__/espeak-ipa-ptbr.json', 'utf8')) as Reference;

describe('espeak-ng empacotado × referência pt-BR', () => {
  let ipa: EspeakIpa;
  beforeAll(async () => {
    ipa = await loadEspeak();
  }, 60_000);

  it('a referência cobre o corpus completo', () => {
    expect(reference.entries.length).toBe(1330);
  });

  it('produz IPA idêntico em todas as frases', () => {
    const diffs = reference.entries.filter(([text, , expected]) => ipa(text) !== expected).map(([text]) => text);
    expect(diffs).toEqual([]);
  }, 60_000); // 1.330 frases no espeak-ng WASM: alguns segundos, mais com a suíte inteira em paralelo
});

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { POCKET_FILES } from './config';
import type { SentencePiece } from './sentencepiece';
import { skipWithoutTokenizer, tokenizer, tokenizerBytes } from './testTokenizer';

const fixture = (name: string) => new URL(`./__fixtures__/${name}`, import.meta.url);
const golden = JSON.parse(readFileSync(fixture('pocket-pt-tokens.json'), 'utf-8')) as Array<{ text: string; ids: number[] }>;

describe.skipIf(skipWithoutTokenizer)('SentencePiece (Pocket TTS, português)', () => {
  const model = tokenizerBytes ?? new Uint8Array();
  const sp = tokenizer as SentencePiece;

  it('é o tokenizador da revisão fixa (SHA-256)', () => {
    expect(createHash('sha256').update(model).digest('hex')).toBe(POCKET_FILES.tokenizer.sha256);
  });

  it('lê a especificação do modelo', () => {
    expect(sp.vocabSize).toBe(4000);
    expect(sp.spec).toMatchObject({ addDummyPrefix: true, removeExtraWhitespaces: false, byteFallback: true, modelType: 1 });
  });

  it(`reproduz os ids da biblioteca oficial em ${golden.length} textos`, () => {
    const mismatches = golden.filter((g) => JSON.stringify(sp.encode(g.text)) !== JSON.stringify(g.ids));
    expect(mismatches.map((m) => m.text)).toEqual([]);
  });

  it('decodifica de volta ao texto (inclusive emoji via byte fallback)', () => {
    for (const text of ['Eu mal podia ouvi-lo.', 'Emoji 😀 e ∑ raro', 'Ação, coração — e “aspas”.']) {
      expect(sp.decode(sp.encode(text))).toBe(text);
    }
  });

  it('preserva espaços iniciais (usados como enchimento antes do texto)', () => {
    const ids = sp.encode('        Eu');
    expect(ids.length).toBe(9);
    expect(sp.decode(ids)).toBe('        Eu');
  });
});

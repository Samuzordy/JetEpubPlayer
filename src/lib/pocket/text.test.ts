import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { POCKET_LEADING_PAD, POCKET_MAX_TOKENS_PER_CHUNK } from './config';
import { SentencePiece } from './sentencepiece';
import { chunkForPocket, ensureTerminalPunctuation, normalizeForPocket } from './text';

const sp = new SentencePiece(new Uint8Array(readFileSync(new URL('./__fixtures__/pocket-pt-tokenizer.model', import.meta.url))));
const count = (s: string) => sp.encode(s).length;
const PAD = ' '.repeat(POCKET_LEADING_PAD);
const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

describe('texto para o Pocket TTS', () => {
  it('aplica as substituições do modelo português e trata o travessão de diálogo', () => {
    expect(normalizeForPocket('—Este gosto, dizia-me José Dias — não é bonito.')).toBe('Este gosto, dizia-me José Dias, não é bonito.');
    expect(normalizeForPocket('«Oi?», disse ela (baixinho) – e saiu.')).toBe('Oi? disse ela baixinho, e saiu.');
    expect(normalizeForPocket('Ele disse “não”.')).toBe('Ele disse não.');
    expect(normalizeForPocket('Em 1857 tinha 3 irmãos.')).toBe('Em mil oitocentos e cinquenta e sete tinha três irmãos.');
  });

  it('garante pontuação final como o pipeline oficial', () => {
    expect(ensureTerminalPunctuation('Capítulo quatro')).toBe('Capítulo quatro.');
    expect(ensureTerminalPunctuation('E então,')).toBe('E então.');
    expect(ensureTerminalPunctuation('Ou então...')).toBe('Ou então...');
    expect(ensureTerminalPunctuation("Disse 'sim'")).toBe("Disse 'sim'.");
  });

  it('enchimento inicial, maiúscula e quadros após o fim de fala', () => {
    expect(chunkForPocket('capítulo quatro', count)).toEqual([{ text: `${PAD}Capítulo quatro.`, framesAfterEos: 5 }]);
    const [long] = chunkForPocket('A casa ficava no alto do morro, e de lá se via o mar inteiro.', count);
    expect(long!.framesAfterEos).toBe(3);
  });

  it('agrupa frases até o limite de tokens sem perder nem repetir palavras', () => {
    const text =
      'Minha mãe era boa criatura. Tinha medo de tudo. Ficamos calados alguns instantes, olhando o jardim molhado ' +
      'pela chuva da tarde, enquanto os vizinhos conversavam na varanda e as crianças corriam pela rua de terra, ' +
      'gritando nomes que ninguém mais lembrava. Depois veio a noite.';
    const chunks = chunkForPocket(text, count);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(count(c.text)).toBeLessThanOrEqual(POCKET_MAX_TOKENS_PER_CHUNK);
    expect(chunks.flatMap((c) => words(c.text))).toEqual(words(text));
  });

  it('frase única longa demais é dividida (vírgulas e, em último caso, palavras)', () => {
    const text = Array.from({ length: 40 }, (_, i) => `palavra${i}`).join(' ') + '.';
    const chunks = chunkForPocket(text, count);
    for (const c of chunks) expect(count(c.text)).toBeLessThanOrEqual(POCKET_MAX_TOKENS_PER_CHUNK);
    expect(chunks.flatMap((c) => words(c.text))).toEqual(words(text));
  });

  it('texto sem letras nem números não gera trechos', () => {
    expect(chunkForPocket('* * *', count)).toEqual([]);
    expect(chunkForPocket('—', count)).toEqual([]);
  });
});

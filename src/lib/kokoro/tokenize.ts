// Tokenizador do Kokoro: um token por caractere do vocabulário, com `$` (id 0) nas pontas.
// Caracteres fora do vocabulário são descartados (mesmo comportamento do normalizer do tokenizer.json).
import vocab from './vocab.json';
import { KOKORO_MAX_PHONEME_TOKENS } from './config';

const VOCAB = vocab as Record<string, number>;
const BOUNDARY = 0;

export type Tokenized = { ids: number[]; dropped: string[]; truncated: boolean };

export function tokenizePhonemes(phonemes: string): Tokenized {
  const ids: number[] = [];
  const dropped: string[] = [];
  for (const ch of phonemes) {
    const id = VOCAB[ch];
    if (id === undefined) dropped.push(ch);
    else ids.push(id);
  }
  const truncated = ids.length > KOKORO_MAX_PHONEME_TOKENS;
  return { ids: [BOUNDARY, ...ids.slice(0, KOKORO_MAX_PHONEME_TOKENS), BOUNDARY], dropped, truncated };
}

/** Linhas de 256 floats no arquivo de voz (uma por comprimento de entrada). */
export const STYLE_DIM = 256;

/** Seleciona o vetor de estilo da voz conforme o número de tokens de fonema (igual ao kokoro-js/Python). */
export function styleForLength(voice: Float32Array, idsLength: number): Float32Array {
  const rows = Math.floor(voice.length / STYLE_DIM);
  const index = Math.min(Math.max(idsLength - 2, 0), rows - 1);
  return voice.slice(index * STYLE_DIM, (index + 1) * STYLE_DIM);
}

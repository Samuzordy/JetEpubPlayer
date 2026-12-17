// Preparação do texto para o Pocket TTS (português), seguindo o pipeline oficial da Kyutai (pocket_tts v4:
// prepare_text_prompt, split_into_best_sentences e replace_characters do português), com dois acréscimos
// medidos neste projeto: números por extenso e espaços de enchimento antes de cada trecho.
// Nada aqui vem do Kokoro: o Pocket TTS recebe texto (tokens SentencePiece), não fonemas.
import { POCKET_LEADING_PAD, POCKET_MAX_TOKENS_PER_CHUNK } from './config';
import { expandNumbers } from './numbers';

/** Substituições do modelo português (config/portuguese.yaml, pocket-tts v4.0.1). */
const REPLACE: Record<string, string> = {
  '"': '',
  '“': '',
  '”': '',
  '„': '',
  '«': '',
  '»': '',
  '’': "'",
  '‘': "'",
  '(': '',
  ')': '',
  '[': '',
  ']': '',
  '–': ',',
};
const REPLACE_RE = new RegExp(`[${Object.keys(REPLACE).map((c) => `\\${c}`).join('')}]`, 'g');

const TERMINAL = '.!?…';
const WEAK = ',;:-–—';
const CLOSERS = `"'”’)]»`;

export type PocketChunk = {
  /** Texto enviado ao tokenizador, já com o enchimento inicial. */
  text: string;
  /** Quadros extras gerados depois do fim de fala detectado (pausa natural no fim do trecho). */
  framesAfterEos: number;
};

/** Normaliza o texto do livro para o modelo (sem enchimento nem divisão). */
export function normalizeForPocket(raw: string): string {
  let t = raw.normalize('NFC').replace(/[\r\n\t]+/g, ' ');
  t = expandNumbers(t);
  // Travessão de diálogo: o modelo não o viu no treino. No início da fala some; no meio vira vírgula.
  t = t.replace(/^\s*[—―]\s*/, '').replace(/\s*[—―]\s*/g, ', ');
  t = t.replace(REPLACE_RE, (c) => REPLACE[c]!);
  t = t.replace(/\s+/g, ' ').trim();
  // Aspas removidas deixam '"Oi?", disse' como 'Oi?, disse': fica só a pontuação da frase.
  t = t.replace(/([.!?…])\s*[,;:]/g, '$1');
  t = t.replace(/^[,;:\s]+/, '').replace(/\s+([,;:.!?…])/g, '$1').replace(/,(\s*,)+/g, ',');
  return t;
}

/** Garante pontuação final de frase (sem ela o modelo costuma repetir ou errar a última palavra). */
export function ensureTerminalPunctuation(text: string): string {
  let end = text.length;
  while (end > 0 && (CLOSERS.includes(text[end - 1]!) || text[end - 1] === ' ')) end--;
  const core = text.slice(0, end);
  const closers = text.slice(end).trim();
  if (!core || TERMINAL.includes(core[core.length - 1]!)) return text;
  if (WEAK.includes(core[core.length - 1]!)) {
    let c = core.length;
    while (c > 0 && (WEAK.includes(core[c - 1]!) || core[c - 1] === ' ')) c--;
    return core.slice(0, c) + '.' + closers;
  }
  return text + '.';
}

function finishChunk(text: string): PocketChunk {
  let t = text.trim();
  const first = t.charAt(0);
  if (first && first !== first.toUpperCase()) t = first.toUpperCase() + t.slice(1);
  t = ensureTerminalPunctuation(t);
  const words = t.split(/\s+/).filter(Boolean).length;
  return { text: ' '.repeat(POCKET_LEADING_PAD) + t, framesAfterEos: (words <= 4 ? 3 : 1) + 2 };
}

/** Frases (fim em . ! ? … seguido de espaço), mantendo aspas e parênteses de fechamento junto da frase. */
function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?…][)"'”’»]*)\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Divide uma frase longa demais em vírgulas/ponto e vírgula/dois-pontos e, em último caso, por palavras. */
function splitLongSentence(sentence: string, maxTokens: number, countTokens: (s: string) => number): string[] {
  const parts = sentence.split(/(?<=[,;:])\s+/).filter(Boolean);
  const out: string[] = [];
  for (const part of parts) {
    if (countTokens(part) <= maxTokens) {
      out.push(part);
      continue;
    }
    let current = '';
    for (const word of part.split(/\s+/)) {
      const candidate = current ? `${current} ${word}` : word;
      if (current && countTokens(candidate) > maxTokens) {
        out.push(current);
        current = word;
      } else current = candidate;
    }
    if (current) out.push(current);
  }
  return out;
}

/**
 * Trechos do modelo para uma unidade de narração: frases reagrupadas até o limite de tokens (o enchimento
 * inicial conta). Cada trecho é gerado a partir do estado da voz e os áudios são concatenados.
 */
export function chunkForPocket(raw: string, countTokens: (s: string) => number): PocketChunk[] {
  const text = normalizeForPocket(raw);
  if (!/[\p{L}\p{N}]/u.test(text)) return [];
  // Margem de 2 tokens para a pontuação final acrescentada e a junção com o enchimento.
  const maxTokens = POCKET_MAX_TOKENS_PER_CHUNK - POCKET_LEADING_PAD - 2;
  const pieces: Array<{ text: string; tokens: number }> = [];
  for (const sentence of splitSentences(text)) {
    const parts = countTokens(sentence) <= maxTokens ? [sentence] : splitLongSentence(sentence, maxTokens, countTokens);
    for (const p of parts) pieces.push({ text: p, tokens: countTokens(p) });
  }
  const chunks: string[] = [];
  let current = '';
  let tokens = 0;
  for (const p of pieces) {
    if (current && tokens + p.tokens > maxTokens) {
      chunks.push(current);
      current = p.text;
      tokens = p.tokens;
    } else {
      current = current ? `${current} ${p.text}` : p.text;
      tokens += p.tokens;
    }
  }
  if (current) chunks.push(current);
  return chunks.map(finishChunk);
}

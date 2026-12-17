// Unidades de narração por motor. A base é sempre a segmentação por frases (`segmentParagraphs`, ≤ 200 caracteres).
// - Web Speech: uma frase por unidade (falas longas podem ser cortadas por alguns navegadores).
// - Kokoro: frases consecutivas agrupadas em blocos maiores. O modelo faz pausas naturais entre as frases
//   de um mesmo bloco, há menos fronteiras entre áudios e falas muito curtas (pior qualidade no Kokoro) diminuem.
// Os blocos sempre começam numa frase da base; por isso a posição pode ser convertida entre motores pelo
// índice da frase (base estável para a persistência da etapa 3).
import type { Segment } from './segment';

export type Unit = {
  text: string;
  /** Índice da primeira frase da base (no capítulo). */
  first: number;
  /** Quantidade de frases da base no bloco. */
  count: number;
};

/** ~15 s de fala a 1x; com fonemas ≈ 1,2 × caracteres, fica bem abaixo do limite de 510 do modelo. */
export const KOKORO_BLOCK_MAX_CHARS = 240;
/**
 * Pocket TTS: ~10 s de fala, cerca de um trecho do modelo (até 50 tokens ≈ 130–170 caracteres com o enchimento);
 * blocos maiores são divididos no worker. Juntar frases curtas evita as falas isoladas que o modelo encerra cedo.
 */
export const POCKET_BLOCK_MAX_CHARS = 160;
/** Bloco curto (diálogos, frases soltas) pode continuar no parágrafo seguinte se terminar em pontuação final. */
const SHORT_BLOCK_CHARS = 80;
const ENDS_SENTENCE = /[.!?…]["'”’»)\]]*$/u;

export function sentenceUnits(segments: Segment[]): Unit[] {
  return segments.map((s, i) => ({ text: s.text, first: i, count: 1 }));
}

export function groupIntoBlocks(segments: Segment[], maxChars = KOKORO_BLOCK_MAX_CHARS): Unit[] {
  const units: Unit[] = [];
  let cur: Unit | null = null;
  let paragraph = -1;
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i]!;
    if (cur) {
      const fits = cur.text.length + 1 + s.text.length <= maxChars;
      const sameParagraph = s.paragraphIndex === paragraph;
      // Entre parágrafos, só junta um bloco curto que termina frase (títulos sem pontuação ficam isolados,
      // para o modelo não emendar o título na frase seguinte).
      const joinParagraph = !sameParagraph && cur.text.length < SHORT_BLOCK_CHARS && ENDS_SENTENCE.test(cur.text);
      if (fits && (sameParagraph || joinParagraph)) {
        cur.text += ' ' + s.text;
        cur.count += 1;
        paragraph = s.paragraphIndex;
        continue;
      }
      units.push(cur);
    }
    cur = { text: s.text, first: i, count: 1 };
    paragraph = s.paragraphIndex;
  }
  if (cur) units.push(cur);
  return units;
}

/** Converte o índice de uma unidade em `from` para a unidade de `to` que contém a mesma frase da base. */
export function mapUnitIndex(from: Unit[], index: number, to: Unit[]): number {
  const base = from[index]?.first ?? 0;
  let result = 0;
  for (let i = 0; i < to.length; i++) {
    if (to[i]!.first <= base) result = i;
    else break;
  }
  return result;
}

// Divide parágrafos em segmentos curtos (frases) para a síntese de voz.
// Determinístico para o mesmo texto e o mesmo ambiente. Se o algoritmo mudar,
// incrementar SEGMENTER_VERSION (posições salvas dependem dele).
export const SEGMENTER_VERSION = 1;

export type Segment = {
  text: string;
  /** Índice do parágrafo de origem dentro do capítulo. */
  paragraphIndex: number;
};

export type SegmentOptions = {
  locale?: string;
  /** Tamanho máximo aproximado de um segmento, em caracteres. */
  maxLength?: number;
  /** Permite forçar o fallback (testes / navegadores sem Intl.Segmenter). */
  useIntlSegmenter?: boolean;
};

// ~200 caracteres ≈ 10–13 s a 1x: abaixo do limite (~15 s) em que o Chrome pode cortar falas longas de vozes online.
const DEFAULT_MAX = 200;

function splitSentencesFallback(text: string): string[] {
  // Quebra após . ! ? … (com aspas/parênteses de fechamento opcionais) seguidos de espaço.
  return text.split(/(?<=[.!?…]["'”’)\]]*)\s+/u);
}

function splitSentences(text: string, locale: string | undefined, useIntl: boolean): string[] {
  if (useIntl && typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    try {
      const segmenter = new Intl.Segmenter(locale, { granularity: 'sentence' });
      return Array.from(segmenter.segment(text), (s) => s.segment);
    } catch {
      // locale inválido etc.: usa o fallback
    }
  }
  return splitSentencesFallback(text);
}

/** Quebra um trecho longo em pedaços <= maxLength, preferindo pontuação interna e depois espaços. */
export function splitLong(text: string, maxLength: number): string[] {
  if (text.length <= maxLength) return [text];
  const parts: string[] = [];
  let rest = text;
  while (rest.length > maxLength) {
    const window = rest.slice(0, maxLength + 1);
    let cut = -1;
    for (const re of [/[,;:—–](?=\s)/g, /\s/g]) {
      let m: RegExpExecArray | null;
      let last = -1;
      while ((m = re.exec(window)) !== null) {
        if (m.index >= maxLength * 0.4) last = m.index + (m[0].trim() ? 1 : 0);
      }
      if (last > 0) {
        cut = last;
        break;
      }
    }
    if (cut <= 0) cut = maxLength; // palavra gigante sem espaços
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts.filter(Boolean);
}

export function segmentParagraphs(paragraphs: string[], options: SegmentOptions = {}): Segment[] {
  const maxLength = options.maxLength ?? DEFAULT_MAX;
  const useIntl = options.useIntlSegmenter ?? true;
  const segments: Segment[] = [];
  paragraphs.forEach((paragraph, paragraphIndex) => {
    for (const sentence of splitSentences(paragraph, options.locale, useIntl)) {
      const trimmed = sentence.trim();
      if (!trimmed) continue;
      for (const piece of splitLong(trimmed, maxLength)) {
        segments.push({ text: piece, paragraphIndex });
      }
    }
  });
  return segments;
}

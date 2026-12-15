// Fonemização pt-BR para o Kokoro, reproduzindo o pipeline oficial (misaki `EspeakG2P`, lang_code 'p'):
//   phonemizer.EspeakBackend(language='pt-br', preserve_punctuation=True, with_stress=True, tie='^')
//   + troca de pares "ligados" por símbolos únicos (E2M) + remoção de ties e hífens.
// O build do espeak-ng usado aqui devolve fonemas separados por "_" (um fonema por unidade). Uma unidade
// com mais de um caractere-base equivale a um fonema "ligado" (tie) no pipeline Python.

/** Pontuação preservada (marcas padrão do phonemizer Python + parênteses, que o misaki preserva). */
const PUNCTUATION = ';:,.!?¡¿—…"«»“”()';
const PUNCT_RUN = new RegExp(`(\\s*[${PUNCTUATION.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')}]+\\s*)+`, 'gu');

/** Pares ligados → símbolo único, exatamente como no misaki (EspeakG2P.e2m). */
const E2M: [string, string][] = [
  ['aɪ', 'I'], ['aʊ', 'W'],
  ['dz', 'ʣ'], ['dʒ', 'ʤ'],
  ['eɪ', 'A'],
  ['oʊ', 'O'], ['əʊ', 'Q'],
  ['ss', 'S'],
  ['ts', 'ʦ'], ['tʃ', 'ʧ'],
  ['ɔɪ', 'Y'],
];

export type Chunk = { text: string; punctuation: boolean };

/** Separa o texto em trechos de palavras e de pontuação, preservando a ordem. */
export function splitPunctuation(text: string): Chunk[] {
  const chunks: Chunk[] = [];
  let last = 0;
  for (const m of text.matchAll(PUNCT_RUN)) {
    if (m.index > last) chunks.push({ text: text.slice(last, m.index), punctuation: false });
    chunks.push({ text: m[0], punctuation: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) chunks.push({ text: text.slice(last), punctuation: false });
  return chunks;
}

/** Converte uma unidade de fonema do espeak (ex.: "ˈeɪ", "tʃ") para a convenção do Kokoro. */
function convertUnit(unit: string): string {
  let out = unit;
  for (const [pair, symbol] of E2M) out = out.split(pair).join(symbol);
  return out;
}

/**
 * Converte a saída IPA do espeak-ng (fonemas separados por "_", palavras por espaço, orações por quebra de
 * linha) na string de fonemas do Kokoro.
 */
export function espeakIpaToKokoro(ipa: string): string {
  return ipa
    .replace(/\([a-z]{2,3}(?:-[a-z0-9]+)?\)/gi, '') // marcas de troca de idioma, ex.: "(en)" → remove-flags
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.split('_').filter(Boolean).map(convertUnit).join(''))
    .join(' ')
    .replace(/[\^-]/g, '');
}

/** Normaliza a pontuação de um trecho para o formato que o Kokoro recebeu no treino. */
function normalizePunctuation(text: string): string {
  const compact = text.replace(/\s+/g, ' ');
  const lead = compact.startsWith(' ') ? ' ' : '';
  const trail = compact.endsWith(' ') ? ' ' : '';
  const marks = compact.trim().replace(/[«]/g, '“').replace(/[»]/g, '”');
  return `${lead}${marks}${trail}`;
}

/** Função que fonemiza um trecho sem pontuação e devolve a IPA bruta do espeak-ng. */
export type EspeakIpa = (text: string) => string;

/** Texto → fonemas do Kokoro, preservando a pontuação entre os trechos fonemizados. */
export function phonemizeWith(espeak: EspeakIpa, text: string): string {
  const parts: string[] = [];
  for (const chunk of splitPunctuation(text.normalize('NFC'))) {
    if (chunk.punctuation) {
      parts.push(normalizePunctuation(chunk.text));
    } else if (chunk.text.trim()) {
      const lead = /^\s/.test(chunk.text) ? ' ' : '';
      const trail = /\s$/.test(chunk.text) ? ' ' : '';
      parts.push(lead + espeakIpaToKokoro(espeak(chunk.text.trim())) + trail);
    }
  }
  return parts.join('').replace(/ {2,}/g, ' ').trim();
}

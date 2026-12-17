// Números por extenso em português brasileiro, para o Pocket TTS (que lê mal números escritos com dígitos:
// "1857" saiu como "1557", "2057", "1987" ou "1877" em testes com Whisper). Cobre inteiros (com ou sem ponto de
// milhar), decimais com vírgula, porcentagens e ordinais com º/ª até 999. Gênero masculino por padrão.

const UNITS = [
  'zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove',
  'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove',
];
const TENS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const HUNDREDS = [
  '', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos',
];
const SCALES: Array<[singular: string, plural: string]> = [
  ['', ''],
  ['mil', 'mil'],
  ['um milhão', 'milhões'],
  ['um bilhão', 'bilhões'],
  ['um trilhão', 'trilhões'],
];

/** 0–999 por extenso. */
function below1000(n: number): string {
  if (n === 100) return 'cem';
  const h = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (h) parts.push(HUNDREDS[h]!);
  if (rest) {
    if (rest < 20) parts.push(UNITS[rest]!);
    else {
      const t = Math.floor(rest / 10);
      const u = rest % 10;
      parts.push(u ? `${TENS[t]} e ${UNITS[u]}` : TENS[t]!);
    }
  }
  return parts.join(' e ');
}

/** Inteiro não negativo por extenso (até trilhões). */
export function integerToWords(n: number): string {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`inteiro fora do intervalo: ${n}`);
  if (n === 0) return 'zero';
  const groups: number[] = [];
  for (let v = n; v > 0; v = Math.floor(v / 1000)) groups.push(v % 1000);
  if (groups.length > SCALES.length) throw new RangeError(`inteiro grande demais: ${n}`);
  const words: Array<{ text: string; value: number }> = [];
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i]!;
    if (!g) continue;
    let text: string;
    if (i === 0) text = below1000(g);
    else if (i === 1) text = g === 1 ? 'mil' : `${below1000(g)} mil`;
    else text = g === 1 ? SCALES[i]![0] : `${below1000(g)} ${SCALES[i]![1]}`;
    words.push({ text, value: g });
  }
  // "e" antes do último grupo quando ele é menor que 100 ou centena exata: "mil e vinte", "mil e duzentos",
  // mas "mil oitocentos e cinquenta e sete".
  return words
    .map((w, i) => {
      if (i === 0) return w.text;
      const last = i === words.length - 1;
      const joinE = last && (w.value < 100 || w.value % 100 === 0);
      return (joinE ? 'e ' : '') + w.text;
    })
    .join(' ');
}

const ORD_UNITS = ['', 'primeiro', 'segundo', 'terceiro', 'quarto', 'quinto', 'sexto', 'sétimo', 'oitavo', 'nono'];
const ORD_TENS = [
  '', 'décimo', 'vigésimo', 'trigésimo', 'quadragésimo', 'quinquagésimo', 'sexagésimo', 'septuagésimo', 'octogésimo', 'nonagésimo',
];
const ORD_HUNDREDS = [
  '', 'centésimo', 'ducentésimo', 'trecentésimo', 'quadringentésimo', 'quingentésimo', 'sexcentésimo', 'septingentésimo',
  'octingentésimo', 'noningentésimo',
];

/** Ordinal 1–999 por extenso (masculino ou feminino); fora disso, o cardinal. */
export function ordinalToWords(n: number, feminine = false): string {
  if (!Number.isInteger(n) || n < 1 || n > 999) return integerToWords(Math.max(0, Math.trunc(n)));
  const parts = [ORD_HUNDREDS[Math.floor(n / 100)]!, ORD_TENS[Math.floor((n % 100) / 10)]!, ORD_UNITS[n % 10]!].filter(Boolean);
  return parts.map((w) => (feminine ? w.replace(/o$/, 'a') : w)).join(' ');
}

const MAX_DIGITS_AS_NUMBER = 13; // acima disso (códigos, telefones), lê dígito a dígito

function readDigits(digits: string): string {
  return [...digits].map((d) => UNITS[Number(d)]).join(' ');
}

function readInteger(raw: string): string {
  const digits = raw.replace(/\./g, '');
  if (digits.length > MAX_DIGITS_AS_NUMBER) return readDigits(digits);
  if (digits.length > 1 && digits.startsWith('0')) return readDigits(digits); // "007", "0800"
  return integerToWords(Number(digits));
}

/**
 * Troca os números do texto por extenso. Exemplos: "1857" → "mil oitocentos e cinquenta e sete";
 * "1.000" → "mil"; "2,5" → "dois vírgula cinco"; "42%" → "quarenta e dois por cento"; "1º" → "primeiro".
 */
export function expandNumbers(text: string): string {
  return text.replace(
    /(\d{1,3}(?:\.\d{3})+(?!\d)|\d+)(?:,(\d+))?( ?%|[ºª]|°(?![CF]))?/g,
    (match, int: string, dec: string | undefined, suffix: string | undefined, offset: number, whole: string) => {
      if (/[\p{L}_]/u.test(whole[offset - 1] ?? '')) return match; // parte de palavra ou código ("A4", "mp3")
      const s = suffix?.trim();
      if ((s === 'º' || s === 'ª' || s === '°') && dec === undefined) {
        return ordinalToWords(Number(int.replace(/\./g, '')), s === 'ª');
      }
      let words = readInteger(int);
      if (dec !== undefined) {
        words += ` vírgula ${dec.length <= 2 && !dec.startsWith('0') ? integerToWords(Number(dec)) : readDigits(dec)}`;
      }
      if (s === '%') words += ' por cento';
      return words;
    },
  );
}

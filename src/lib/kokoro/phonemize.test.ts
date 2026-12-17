import { beforeAll, describe, expect, it } from 'vitest';
import { loadEspeak } from './espeak';
import { espeakIpaToKokoro, phonemizeWith, splitPunctuation, type EspeakIpa } from './phonemize';
import { styleForLength, tokenizePhonemes } from './tokenize';

describe('espeakIpaToKokoro (pós-processamento puro)', () => {
  it('remove separadores, junta pares ligados (E2M) e preserva tonicidade', () => {
    expect(espeakIpaToKokoro('ˌɛ_ɾ_æ ˈeɪ_ŋ p_ˈaʊ_l_ʊ')).toBe('ˌɛɾæ ˈAŋ pˈWlʊ');
    expect(espeakIpaToKokoro('tʃ_ˈi__æ dʒ_ˈi__æ d_ˌe_z_ˈoɪ_t_w ɔɪ')).toBe('ʧˈiæ ʤˈiæ dˌezˈoɪtw Y');
  });

  it('não junta pares que vêm de fonemas separados', () => {
    expect(espeakIpaToKokoro('t_ʃ a_ɪ')).toBe('tʃ aɪ');
  });

  it('remove marcas de troca de idioma e quebras de linha', () => {
    expect(espeakIpaToKokoro('(en)h_ˈɛ_l_oʊ(pt)\nm_ˈa_r\n')).toBe('hˈɛlO mˈar');
  });
});

describe('splitPunctuation', () => {
  it('separa palavras e pontuação na ordem', () => {
    expect(splitPunctuation('Olá, mundo! (sim)')).toEqual([
      { text: 'Olá', punctuation: false },
      { text: ', ', punctuation: true },
      { text: 'mundo', punctuation: false },
      { text: '! (', punctuation: true },
      { text: 'sim', punctuation: false },
      { text: ')', punctuation: true },
    ]);
  });
});

describe('fonemização pt-BR com espeak-ng real', () => {
  let espeak: EspeakIpa;
  beforeAll(async () => {
    espeak = await loadEspeak();
  });

  const p = (t: string) => phonemizeWith(espeak, t);

  it('blocos literários de até 240 caracteres ficam abaixo de 510 fonemas; números longos podem passar (o worker divide)', () => {
    const literario =
      'Quando chegámos à esquina, olhei para a outra rua, e vi, à distância, a mesma senhora. Ou então... Tal haveria que nem levasse meias. Mas eu as via com elas. Dali em diante, até o seminário, não vi mulher na rua.';
    expect(literario.length).toBeLessThanOrEqual(240);
    expect(tokenizePhonemes(p(literario)).truncated).toBe(false);
    expect(tokenizePhonemes(p(literario)).ids.length).toBeLessThan(400);
    const numeros = Array.from({ length: 12 }, (_, i) => `${1847 + i * 13}`).join(', ') + ' e 1999.';
    expect(tokenizePhonemes(p(numeros + ' ' + numeros)).truncated).toBe(true);
  });

  it('produz fonemas de português brasileiro (não de inglês)', () => {
    expect(p('Era uma manhã fria em São Paulo.')).toBe('ˌɛɾæ ˌumæ mɐ̃ɲˈɐ̃ frˈiæ ˈAŋ sɐ̃ʊ̃ pˈWlʊ.');
  });

  it('cobre traços típicos do pt-BR', () => {
    const out = p('tia dia leite carro rato ninho palhaço Brasil mel');
    expect(out).toContain('ʧˈiæ'); // t palatalizado
    expect(out).toContain('ʤˈiæ'); // d palatalizado
    expect(out).toContain('kˈaxʊ'); // rr como fricativa
    expect(out).toContain('xˈatʊ'); // r inicial
    expect(out).toContain('ɲ'); // nh
    expect(out).toContain('brazˈiʊ'); // l final vocalizado
  });

  it('preserva pontuação e lê números em português', () => {
    const out = p('O trem saiu às 18h30. Ela acenou, da janela!');
    expect(out).toContain('dˌezˈoɪtw'); // "dezoito" (E2M só junta ɔɪ, não oɪ)
    expect(out).toMatch(/\. .*, .*!$/);
  });

  it('gera apenas símbolos do vocabulário do Kokoro para frases comuns', () => {
    const { dropped } = tokenizePhonemes(
      p('Você já ouviu falar de ações, informações e corações? Pois é: acentos importam. Último capítulo — fim…'),
    );
    expect(dropped).toEqual([]);
  });
});

describe('tokenizePhonemes / styleForLength', () => {
  it('adiciona `$` nas pontas e descarta símbolos desconhecidos', () => {
    const t = tokenizePhonemes('ab☃');
    expect(t.ids[0]).toBe(0);
    expect(t.ids.at(-1)).toBe(0);
    expect(t.ids).toHaveLength(4);
    expect(t.dropped).toEqual(['☃']);
  });

  it('trunca no limite de contexto', () => {
    const t = tokenizePhonemes('a'.repeat(600));
    expect(t.truncated).toBe(true);
    expect(t.ids).toHaveLength(512);
  });

  it('seleciona a linha de estilo pelo número de fonemas, com limite', () => {
    const voice = new Float32Array(510 * 256).map((_, i) => Math.floor(i / 256));
    expect(styleForLength(voice, 12)[0]).toBe(10);
    expect(styleForLength(voice, 2)[0]).toBe(0);
    expect(styleForLength(voice, 9999)[0]).toBe(509);
    expect(styleForLength(voice, 12)).toHaveLength(256);
  });
});

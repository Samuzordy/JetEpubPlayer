import { describe, expect, it } from 'vitest';
import { groupIntoBlocks, KOKORO_BLOCK_MAX_CHARS, mapUnitIndex, POCKET_BLOCK_MAX_CHARS, sentenceUnits } from './blocks';
import { segmentParagraphs, type Segment } from './segment';

const seg = (paragraphIndex: number, text: string): Segment => ({ paragraphIndex, text });

const PARAGRAPHS = [
  'Convivas de boa memoria',
  '—Parece que não se machucou, disse eu.',
  '—Tanto melhor para ella. Mas é impossivel que não tenha arranhado os joelhos.',
  'Quando chegámos á esquina, olhei para a outra rua, e vi, a distancia, a mesma senhora. Ou então... Tal haveria que nem levasse meias. Mas eu as via com ellas. Dalli em deante, até o seminario, não vi mulher na rua, a quem não desejasse que cahisse também. Fiquei a pensar nisso durante toda a tarde, sem dizer palavra a ninguem, nem mesmo a minha mãe, que perguntou duas vezes se eu estava doente.',
];

describe('groupIntoBlocks (Kokoro)', () => {
  const sentences = segmentParagraphs(PARAGRAPHS, { locale: 'pt-BR' });
  const blocks = groupIntoBlocks(sentences);

  it('não perde, não repete e não reordena frases', () => {
    expect(blocks.map((b) => b.text).join(' ')).toBe(sentences.map((s) => s.text).join(' '));
    expect(blocks.reduce((n, b) => n + b.count, 0)).toBe(sentences.length);
    blocks.forEach((b, i) => {
      if (i > 0) expect(b.first).toBe(blocks[i - 1]!.first + blocks[i - 1]!.count);
    });
  });

  it('agrupa frases em blocos maiores, respeitando o limite', () => {
    expect(blocks.length).toBeLessThan(sentences.length);
    for (const b of blocks) expect(b.text.length).toBeLessThanOrEqual(KOKORO_BLOCK_MAX_CHARS);
    const avg = (xs: { text: string }[]) => xs.reduce((n, x) => n + x.text.length, 0) / xs.length;
    expect(avg(blocks)).toBeGreaterThan(avg(sentences) * 1.5);
  });

  it('título sem pontuação fica isolado; fala curta continua no parágrafo seguinte', () => {
    expect(blocks[0]!.text).toBe('Convivas de boa memoria');
    expect(blocks[1]!.text.startsWith('—Parece que não se machucou, disse eu. —Tanto melhor')).toBe(true);
  });

  it('uma frase maior que o limite fica sozinha; texto vazio não gera blocos', () => {
    const long = 'x'.repeat(236);
    const b = groupIntoBlocks([seg(0, long), seg(0, 'Curta.'), seg(0, 'Outra.')]);
    expect(b.map((u) => u.text)).toEqual([long, 'Curta. Outra.']);
    expect(groupIntoBlocks([])).toEqual([]);
  });

  it('não junta parágrafos quando o bloco já é longo', () => {
    const p1 = 'Uma frase razoavelmente longa que termina aqui, com mais de oitenta caracteres no total.';
    const b = groupIntoBlocks([seg(0, p1), seg(1, 'Outro parágrafo.')]);
    expect(b).toHaveLength(2);
  });
});

describe('mapUnitIndex (troca de motor)', () => {
  const sentences = segmentParagraphs(PARAGRAPHS, { locale: 'pt-BR' });
  const frases = sentenceUnits(sentences);
  const blocos = groupIntoBlocks(sentences);

  it('frase → bloco que a contém, e bloco → sua primeira frase', () => {
    for (let i = 0; i < frases.length; i++) {
      const b = blocos[mapUnitIndex(frases, i, blocos)]!;
      expect(i).toBeGreaterThanOrEqual(b.first);
      expect(i).toBeLessThan(b.first + b.count);
    }
    blocos.forEach((b, i) => expect(mapUnitIndex(blocos, i, frases)).toBe(b.first));
  });

  it('índice fora dos limites cai no início', () => {
    expect(mapUnitIndex(frases, 99, blocos)).toBe(0);
  });
});

describe('blocos do Pocket TTS e troca entre os três motores', () => {
  const sentences = segmentParagraphs(PARAGRAPHS, { locale: 'pt-BR' });
  const kokoro = groupIntoBlocks(sentences);
  const pocket = groupIntoBlocks(sentences, POCKET_BLOCK_MAX_CHARS);
  const web = sentenceUnits(sentences);

  it('blocos menores que os do Kokoro, sem perder nem repetir frases', () => {
    expect(pocket.map((b) => b.text).join(' ')).toBe(sentences.map((s) => s.text).join(' '));
    for (const b of pocket) expect(b.text.length).toBeLessThanOrEqual(Math.max(POCKET_BLOCK_MAX_CHARS, ...sentences.map((s) => s.text.length)));
    expect(pocket.length).toBeGreaterThanOrEqual(kokoro.length);
    expect(pocket.length).toBeLessThan(sentences.length);
  });

  it('a posição é convertida pela frase da base em qualquer direção', () => {
    for (let i = 0; i < pocket.length; i++) {
      const base = pocket[i]!.first;
      const k = mapUnitIndex(pocket, i, kokoro);
      expect(kokoro[k]!.first).toBeLessThanOrEqual(base);
      expect(kokoro[k]!.first + kokoro[k]!.count).toBeGreaterThan(base);
      expect(web[mapUnitIndex(pocket, i, web)]!.first).toBe(base);
      // ida e volta pela frase: Pocket → Web Speech → Pocket volta ao mesmo bloco
      expect(mapUnitIndex(web, mapUnitIndex(pocket, i, web), pocket)).toBe(i);
    }
  });
});

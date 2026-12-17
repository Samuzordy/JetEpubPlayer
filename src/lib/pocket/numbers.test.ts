import { describe, expect, it } from 'vitest';
import { expandNumbers, integerToWords, ordinalToWords } from './numbers';

describe('números por extenso (pt-BR)', () => {
  it.each([
    [0, 'zero'],
    [1, 'um'],
    [16, 'dezesseis'],
    [21, 'vinte e um'],
    [100, 'cem'],
    [101, 'cento e um'],
    [999, 'novecentos e noventa e nove'],
    [1000, 'mil'],
    [1001, 'mil e um'],
    [1100, 'mil e cem'],
    [1200, 'mil e duzentos'],
    [1857, 'mil oitocentos e cinquenta e sete'],
    [2026, 'dois mil e vinte e seis'],
    [21000, 'vinte e um mil'],
    [100000, 'cem mil'],
    [1000000, 'um milhão'],
    [2500000, 'dois milhões e quinhentos mil'],
    [1000001, 'um milhão e um'],
    [3200450, 'três milhões duzentos mil quatrocentos e cinquenta'],
  ])('%i → %s', (n, words) => {
    expect(integerToWords(n)).toBe(words);
  });

  it('ordinais', () => {
    expect(ordinalToWords(1)).toBe('primeiro');
    expect(ordinalToWords(2, true)).toBe('segunda');
    expect(ordinalToWords(23)).toBe('vigésimo terceiro');
    expect(ordinalToWords(100)).toBe('centésimo');
  });

  it('expande números no texto', () => {
    expect(expandNumbers('Em 1857, aos 22 anos, com 3 irmãos.')).toBe(
      'Em mil oitocentos e cinquenta e sete, aos vinte e dois anos, com três irmãos.',
    );
    expect(expandNumbers('Custou 1.000 réis e pesava 2,5 kg; 42% do total.')).toBe(
      'Custou mil réis e pesava dois vírgula cinco kg; quarenta e dois por cento do total.',
    );
    expect(expandNumbers('No 1º dia da 2ª semana.')).toBe('No primeiro dia da segunda semana.');
    expect(expandNumbers('Formato A4, arquivo mp3 e código 0800.')).toBe('Formato A4, arquivo mp3 e código zero oito zero zero.');
    expect(expandNumbers('Sem números.')).toBe('Sem números.');
  });
});

import { describe, expect, it } from 'vitest';
import { persistState, requestPersistence, storageUsage } from './persistence';
import { loadPreferences, PREFERENCES_KEY, savePreferences, type PreferenceRules, type Preferences } from './preferences';

const RULES: PreferenceRules = {
  defaults: { engine: 'kokoro', voices: { kokoro: 'pf_dora', pocket: 'alba', webspeech: '' }, rate: 1, volume: 100, sort: 'recent' },
  rates: [0.75, 1, 1.25, 1.5, 1.75, 2],
  kokoroVoices: ['pf_dora', 'pm_alex', 'pm_santa'],
  pocketVoices: ['alba', 'javert'],
};

class MemStorage {
  data = new Map<string, string>();
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) { this.data.set(k, v); }
}

describe('preferências (localStorage)', () => {
  it('sem nada salvo: padrões (Kokoro, 1x, 100%)', () => {
    expect(loadPreferences(RULES, new MemStorage())).toEqual(RULES.defaults);
  });

  it('motor, voz de cada motor, velocidade, volume e ordenação sobrevivem ao recarregamento', () => {
    const storage = new MemStorage();
    const prefs: Preferences = {
      engine: 'pocket',
      voices: { kokoro: 'pm_santa', pocket: 'javert', webspeech: 'Microsoft Maria - Portuguese (Brazil)' },
      rate: 1.75,
      volume: 35,
      sort: 'author',
    };
    expect(savePreferences(prefs, storage)).toBe(true);
    expect(loadPreferences(RULES, storage)).toEqual(prefs);
  });

  it('valores inválidos voltam ao padrão campo a campo (D04, D05)', () => {
    const storage = new MemStorage();
    storage.setItem(
      PREFERENCES_KEY,
      JSON.stringify({
        engine: 'outro',
        voices: { kokoro: 'af_heart', pocket: 'rafael', webspeech: 7 },
        rate: 3,
        volume: 250,
        sort: 'tamanho',
      }),
    );
    expect(loadPreferences(RULES, storage)).toEqual({ ...RULES.defaults, volume: 100 });
    storage.setItem(PREFERENCES_KEY, JSON.stringify({ volume: -5, rate: 2 }));
    expect(loadPreferences(RULES, storage)).toMatchObject({ volume: 0, rate: 2 });
  });

  it('JSON corrompido, storage ausente ou que lança exceção: padrões, sem quebrar', () => {
    const storage = new MemStorage();
    storage.setItem(PREFERENCES_KEY, '{nao é json');
    expect(loadPreferences(RULES, storage)).toEqual(RULES.defaults);
    expect(loadPreferences(RULES, null)).toEqual(RULES.defaults);
    const throwing = {
      getItem: () => { throw new DOMException('negado', 'SecurityError'); },
      setItem: () => { throw new DOMException('cheio', 'QuotaExceededError'); },
    };
    expect(loadPreferences(RULES, throwing)).toEqual(RULES.defaults);
    expect(savePreferences(RULES.defaults, throwing)).toBe(false);
    expect(savePreferences(RULES.defaults, null)).toBe(false);
  });
});

describe('armazenamento persistente', () => {
  it('pede persistência quando suportado e informa o resultado', async () => {
    let granted = false;
    const sm = {
      persisted: async () => granted,
      persist: async () => { granted = true; return true; },
      estimate: async () => ({ usage: 5e6, quota: 1e9 }),
    };
    expect(await persistState(sm)).toBe('not-persisted');
    expect(await requestPersistence(sm)).toBe('persisted');
    expect(await persistState(sm)).toBe('persisted');
    expect(await storageUsage(sm)).toEqual({ usage: 5e6, quota: 1e9 });
  });

  it('não suportado ou negado: sem erro', async () => {
    expect(await requestPersistence(null)).toBe('unsupported');
    expect(await storageUsage(null)).toBeNull();
    const denied = {
      persisted: async () => false,
      persist: async () => false,
      estimate: async () => { throw new Error('x'); },
    };
    expect(await requestPersistence(denied)).toBe('not-persisted');
    expect(await storageUsage(denied)).toBeNull();
  });
});

// Preferências leves no localStorage (CLAUDE.md §3): motor, voz de cada motor, velocidade, volume e ordenação
// da biblioteca.
// Valores inválidos ou de versões antigas voltam ao padrão, campo a campo. localStorage pode faltar ou lançar
// exceção (Safari em navegação privada, cota): nesse caso as preferências valem só nesta sessão.
import { isEngineKind, type EngineKind } from '../speech/engines';
import type { SortKey } from './library';

const SORT_KEYS: readonly SortKey[] = ['recent', 'title', 'author'];

export const PREFERENCES_KEY = 'epub-player:preferences:v1';

export type Preferences = {
  engine: EngineKind;
  /** Voz escolhida em cada motor. Web Speech: voiceURI, '' = automática. */
  voices: Record<EngineKind, string>;
  rate: number;
  /** 0–100. */
  volume: number;
  /** Ordenação da biblioteca. */
  sort: SortKey;
};

export type PreferenceRules = {
  defaults: Preferences;
  rates: readonly number[];
  kokoroVoices: readonly string[];
  pocketVoices: readonly string[];
};

type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function sanitizePreferences(raw: unknown, rules: PreferenceRules): Preferences {
  const d = rules.defaults;
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof Preferences, unknown>>;
  const v = (r.voices && typeof r.voices === 'object' ? r.voices : {}) as Partial<Record<EngineKind, unknown>>;
  const pick = (x: unknown, allowed: readonly string[], fallback: string) =>
    typeof x === 'string' && allowed.includes(x) ? x : fallback;
  return {
    engine: isEngineKind(r.engine) ? r.engine : d.engine,
    voices: {
      kokoro: pick(v.kokoro, rules.kokoroVoices, d.voices.kokoro),
      pocket: pick(v.pocket, rules.pocketVoices, d.voices.pocket),
      // As vozes do navegador mudam entre aparelhos: o id é validado depois, contra a lista real.
      webspeech: typeof v.webspeech === 'string' && v.webspeech.length <= 512 ? v.webspeech : d.voices.webspeech,
    },
    rate: typeof r.rate === 'number' && rules.rates.includes(r.rate) ? r.rate : d.rate,
    volume:
      typeof r.volume === 'number' && Number.isFinite(r.volume) ? Math.min(100, Math.max(0, Math.round(r.volume))) : d.volume,
    sort: typeof r.sort === 'string' && (SORT_KEYS as string[]).includes(r.sort) ? (r.sort as SortKey) : d.sort,
  };
}

function defaultStorage(): KeyValueStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // acesso pode lançar SecurityError
  }
}

export function loadPreferences(rules: PreferenceRules, storage: KeyValueStorage | null = defaultStorage()): Preferences {
  try {
    const text = storage?.getItem(PREFERENCES_KEY);
    return sanitizePreferences(text ? JSON.parse(text) : null, rules);
  } catch {
    return sanitizePreferences(null, rules);
  }
}

/** Grava as preferências. Devolve false se não foi possível (sem armazenamento ou cota). */
export function savePreferences(prefs: Preferences, storage: KeyValueStorage | null = defaultStorage()): boolean {
  try {
    if (!storage) return false;
    storage.setItem(PREFERENCES_KEY, JSON.stringify(prefs));
    return true;
  } catch {
    return false;
  }
}

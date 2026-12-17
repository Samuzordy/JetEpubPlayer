// Corte do silêncio que o Kokoro coloca no início (~200 ms) e no fim (~300–450 ms) de cada áudio gerado.
// Sem isso, a fronteira entre dois trechos soma ~500–700 ms de silêncio, quase o dobro das pausas naturais
// que o próprio modelo faz entre frases dentro de um trecho (~300 ms), e a narração parece "esperar".
// Só remove o EXCESSO de silêncio (nunca acrescenta) e nunca corta som: a detecção usa um limiar baixo,
// mantém uma margem antes do primeiro som e aplica fades curtos nas bordas cortadas.

export type PauseTargets = {
  /** Silêncio mantido antes do primeiro som (ms). */
  leadMs: number;
  /** Silêncio mantido depois do último som (ms). */
  trailMs: number;
};

/** RMS em janelas de 5 ms abaixo disto = silêncio (~ −48 dBFS). */
const SILENCE_RMS = 0.004;
const WINDOW_MS = 5;
const FADE_MS = 5;

/** Pausa de fronteira conforme o fim do texto: fim de frase/parágrafo, vírgula/travessão ou sem pontuação. */
export function pauseTargetsFor(text: string): PauseTargets {
  const end = text.trimEnd().replace(/["'”’»)\]]+$/u, '');
  if (/[.!?…:;]$/u.test(end)) return { leadMs: 40, trailMs: 280 };
  if (/[,—–-]$/u.test(end)) return { leadMs: 40, trailMs: 140 };
  return { leadMs: 40, trailMs: 200 }; // títulos e trechos sem pontuação final
}

export type TrimResult = { samples: Float32Array; removedLeadMs: number; removedTrailMs: number };

export function trimSilence(samples: Float32Array, sampleRate: number, targets: PauseTargets): TrimResult {
  const win = Math.max(1, Math.round((sampleRate * WINDOW_MS) / 1000));
  const windows = Math.ceil(samples.length / win);
  const loud = (w: number) => {
    const start = w * win;
    const end = Math.min(samples.length, start + win);
    let sum = 0;
    for (let i = start; i < end; i++) sum += samples[i]! * samples[i]!;
    return Math.sqrt(sum / Math.max(1, end - start)) >= SILENCE_RMS;
  };
  let first = 0;
  while (first < windows && !loud(first)) first++;
  if (first >= windows) return { samples, removedLeadMs: 0, removedTrailMs: 0 }; // tudo silêncio: não mexe
  let last = windows - 1;
  while (last > first && !loud(last)) last--;

  const keepLead = Math.round((sampleRate * targets.leadMs) / 1000);
  const keepTrail = Math.round((sampleRate * targets.trailMs) / 1000);
  const soundStart = first * win;
  const soundEnd = Math.min(samples.length, (last + 1) * win);
  const start = Math.max(0, soundStart - keepLead);
  const end = Math.min(samples.length, soundEnd + keepTrail);
  if (start === 0 && end === samples.length) return { samples, removedLeadMs: 0, removedTrailMs: 0 };

  const out = samples.slice(start, end);
  const fade = Math.round((sampleRate * FADE_MS) / 1000);
  if (start > 0) for (let i = 0; i < Math.min(fade, out.length); i++) out[i]! *= i / fade;
  if (end < samples.length) for (let i = 0; i < Math.min(fade, out.length); i++) out[out.length - 1 - i]! *= i / fade;
  const ms = (n: number) => Math.round((n / sampleRate) * 1000);
  return { samples: out, removedLeadMs: ms(start), removedTrailMs: ms(samples.length - end) };
}

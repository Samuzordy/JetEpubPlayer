// Painel de um motor neural local (Kokoro ou Pocket TTS): voz, processamento, carregamento sob demanda,
// erro com fallback e métricas técnicas. O que muda por motor vem em `meta`.
import type { ChangeEvent, ReactNode } from 'react';
import type { EngineState, SegmentMetrics } from '../lib/neural/NeuralEngine';
import type { LoadStage } from '../lib/neural/protocol';

export type NeuralPanelMeta = {
  /** Nome exibido ("Kokoro", "Pocket TTS"). */
  name: string;
  voices: ReadonlyArray<{ id: string; name: string }>;
  presets: ReadonlyArray<{ id: string; label: string; approxMB: number }>;
  /** Texto do primeiro uso (o que será baixado). */
  firstUse: (approxMB: number) => ReactNode;
  /** Rótulo da etapa de preparação do texto no painel de métricas ("fonemas" ou "tokens"). */
  inputLabel: string;
  /** Observação para livros fora do português. */
  languageNote: (bookLanguage: string) => string;
};

const STAGE_LABEL: Record<LoadStage, string> = {
  phonemizer: 'Carregando fonemizador (espeak-ng)',
  tokenizer: 'Carregando tokenizador',
  runtime: 'Carregando ONNX Runtime',
  model: 'Baixando modelo',
  session: 'Inicializando modelo',
  voice: 'Baixando voz',
};

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;
const fmt = (n: number, digits = 0) => n.toLocaleString('pt-BR', { maximumFractionDigits: digits, minimumFractionDigits: digits });

function summarize(metrics: SegmentMetrics[]) {
  const generated = metrics.filter((m) => m.audioSec > 0);
  if (!generated.length) return null;
  const sum = (f: (m: SegmentMetrics) => number) => generated.reduce((a, m) => a + f(m), 0);
  const genMs = sum((m) => m.phonemizeMs + m.inferenceMs);
  const audioSec = sum((m) => m.audioSec);
  return { count: generated.length, rtf: genMs / (audioSec * 1000), audioSec };
}

type Props = {
  meta: NeuralPanelMeta;
  state: EngineState;
  voiceId: string;
  onVoiceChange: (id: string) => void;
  onPresetChange: (id: string) => void;
  onLoad: () => void;
  onFallback: () => void;
  bookLanguage?: string;
  /** Troca de preset bloqueada durante a reprodução (reinicia o worker). */
  presetLocked: boolean;
  /** Trocas de trecho em que faltou áudio (Narrator). */
  underruns: number;
};

export function NeuralEnginePanel({ meta, state, voiceId, onVoiceChange, onPresetChange, onLoad, onFallback, bookLanguage, presetLocked, underruns }: Props) {
  const preset = meta.presets.find((p) => p.id === state.presetId) ?? meta.presets[0]!;
  const last = state.metrics.at(-1);
  const summary = summarize(state.metrics);
  const progress = state.progress;
  const pct = progress && progress.total > 0 ? Math.round((progress.loaded / progress.total) * 100) : undefined;
  const info = state.loadInfo;
  const buffer = state.buffer;

  return (
    <div className="engine-panel">
      <label className="field">
        Voz {meta.name}
        <select value={voiceId} onChange={(e: ChangeEvent<HTMLSelectElement>) => onVoiceChange(e.target.value)}>
          {meta.voices.map((v) => (
            <option key={v.id} value={v.id}>{v.name}</option>
          ))}
        </select>
      </label>
      <label className="field">
        Processamento
        <select
          value={state.presetId}
          onChange={(e) => onPresetChange(e.target.value)}
          disabled={presetLocked || state.status === 'loading' || meta.presets.length < 2}
        >
          {meta.presets.map((p) => (
            <option key={p.id} value={p.id}>{p.label} — modelo ~{p.approxMB} MB</option>
          ))}
        </select>
      </label>
      {bookLanguage && !bookLanguage.toLowerCase().startsWith('pt') && (
        <p className="note">{meta.languageNote(bookLanguage)}</p>
      )}

      {state.status === 'idle' && (
        <>
          <p className="note">{meta.firstUse(preset.approxMB)}</p>
          <button type="button" onClick={onLoad}>Carregar modelo {meta.name}</button>
        </>
      )}

      {state.status === 'loading' && (
        <div role="status" aria-live="polite">
          <p>{progress ? STAGE_LABEL[progress.stage] : 'Preparando…'}
            {progress && progress.loaded > 0 && ` — ${mb(progress.loaded)}${progress.total ? ` de ${mb(progress.total)}` : ''}`}
          </p>
          <progress max={100} value={pct} aria-label="Progresso do carregamento do modelo">{pct ?? ''}</progress>
        </div>
      )}

      {state.status === 'error' && (
        <div className="error" role="alert">
          <p>{meta.name} indisponível: {state.error}</p>
          <button type="button" onClick={onLoad}>Tentar novamente</button>{' '}
          <button type="button" onClick={onFallback}>Usar voz do navegador</button>
        </div>
      )}

      {state.status === 'ready' && info && (
        <p className="note">
          Modelo pronto: {info.device === 'webgpu' ? 'WebGPU' : `WASM, ${info.threads} thread(s)`} · {mb(info.modelBytes)}
          {info.modelFromCache ? ' (do cache)' : ''} · carregado em {fmt(info.totalMs / 1000, 1)} s
        </p>
      )}

      {(last || info) && (
        <details className="metrics">
          <summary>Métricas técnicas</summary>
          {info && (
            <p>
              Carregamento: total {fmt(info.totalMs)} ms ·{' '}
              {Object.entries(info.stageMs).map(([k, v]) => `${k} ${fmt(v)} ms`).join(' · ')} · isolamento de origem:{' '}
              {info.crossOriginIsolated ? 'sim' : 'não'}
            </p>
          )}
          {last && (
            <p>
              Último trecho: {last.chars} caracteres → {fmt(last.audioSec, 1)} s de áudio (gerado a {fmt(last.speed, 2)}x) · geração{' '}
              {fmt(last.phonemizeMs + last.inferenceMs)} ms ({meta.inputLabel} {fmt(last.phonemizeMs)} ms) · RTF {fmt(last.rtf, 2)} ·
              latência {fmt(last.latencyMs)} ms{last.prefetched ? ' (pré-gerado)' : ''}
              {last.trimmedMs > 0 && ` · silêncio do modelo removido: ${fmt(last.trimmedMs)} ms`}
              {last.dropped.length > 0 && ` · símbolos descartados: ${last.dropped.join(' ')}`}
            </p>
          )}
          {summary && (
            <p>
              Média de {summary.count} trecho(s): RTF {fmt(summary.rtf, 2)} ({summary.rtf < 1 ? 'mais rápido' : 'mais lento'} que
              o tempo real) · {fmt(summary.audioSec, 1)} s de áudio
            </p>
          )}
          {state.load !== undefined && (
            <p>Carga de geração na velocidade atual: {fmt(state.load * 100)}% do tempo de reprodução (acima de ~90% podem ocorrer pausas)</p>
          )}
          <p>Faltas de áudio entre trechos nesta reprodução: {underruns}</p>
          {buffer && (
            <p>
              Buffer: {buffer.readyAhead} trecho(s) prontos à frente ({fmt(buffer.readySeconds, 1)} s; alvo {fmt(buffer.targetSeconds)} s) ·{' '}
              {buffer.pending} em geração · {fmt(buffer.cachedSeconds)} s de áudio em memória (≈ {mb(buffer.cachedSeconds * 48000)})
            </p>
          )}
        </details>
      )}
    </div>
  );
}

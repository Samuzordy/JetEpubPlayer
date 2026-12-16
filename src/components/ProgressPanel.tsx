import { useEffect, useRef, useState } from 'react';
import type { PositionInfo } from '../lib/speech/Narrator';
import { formatTime } from '../lib/text/timeline';

type Props = {
  /** Lê a posição atual (chamado a cada renderização). */
  readPosition: () => PositionInfo;
  ticking: boolean;
  segmentIndex: number;
  segmentCount: number;
  rate: number;
  onSeekSegment: (segmentIndex: number) => void;
};

const pct = (x: number) => `${Math.round(x * 100)}%`;
const rateLabel = (r: number) => `${r.toLocaleString('pt-BR')}x`;

/** Barra do capítulo (navegável, por trecho), tempos estimados e progresso do livro por caracteres. */
export function ProgressPanel({ readPosition, ticking, segmentIndex, segmentCount, rate, onSeekSegment }: Props) {
  const [, setTick] = useState(0);
  const [dragValue, setDragValue] = useState<number | null>(null);
  const commitTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Atualiza os tempos 4×/s enquanto toca (a posição vem do motor; nada é simulado).
  useEffect(() => {
    if (!ticking) return;
    const id = setInterval(() => setTick((t) => t + 1), 250);
    return () => clearInterval(id);
  }, [ticking]);
  useEffect(() => () => clearTimeout(commitTimer.current), []);

  const pos = readPosition();
  const shown = dragValue ?? segmentIndex;
  const remaining = Math.max(0, pos.bookDuration - pos.bookElapsed) / rate;

  // Aplica a busca só quando o usuário para de arrastar (evita gerar áudio de cada trecho intermediário).
  function handleChange(value: number) {
    setDragValue(value);
    clearTimeout(commitTimer.current);
    commitTimer.current = setTimeout(() => {
      setDragValue(null);
      onSeekSegment(value);
    }, 300);
  }

  return (
    <div className="progress-panel">
      <label className="sr-only" htmlFor="chapter-seek">Posição no capítulo</label>
      <input
        id="chapter-seek"
        type="range"
        min={0}
        max={Math.max(0, segmentCount - 1)}
        step={1}
        value={shown}
        onChange={(e) => handleChange(Number(e.target.value))}
        aria-valuetext={`Trecho ${shown + 1} de ${segmentCount}`}
        disabled={segmentCount <= 1}
      />
      <div className="times">
        <span>{formatTime(pos.chapterElapsed)}</span>
        <span>
          Trecho {shown + 1}/{segmentCount} · {pct(pos.chapterProgress)}
        </span>
        <span title="Duração estimada do capítulo, a 1x">≈ {formatTime(pos.chapterDuration)}</span>
      </div>
      <div className="book-progress">
        <progress max={1} value={pos.bookProgress} aria-label="Progresso no livro">{pct(pos.bookProgress)}</progress>
        <span>
          Livro {pct(pos.bookProgress)} · ≈ {formatTime(remaining)} restantes a {rateLabel(rate)}
        </span>
      </div>
    </div>
  );
}

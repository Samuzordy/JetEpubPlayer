import { BackIcon, ForwardIcon, NextIcon, PauseIcon, PlayIcon, PrevIcon, StopIcon } from './icons';
type Props = {
  playing: boolean;
  canPlay: boolean;
  canStop: boolean;
  hasPrevChapter: boolean;
  hasNextChapter: boolean;
  /** Sem posição dentro do trecho (Web Speech): ±15 s é aproximado. */
  approximateSkip: boolean;
  onPlayPause: () => void;
  onStop: () => void;
  onSkip: (seconds: number) => void;
  onPrevChapter: () => void;
  onNextChapter: () => void;
};

export const SKIP_SECONDS = 15;

export function PlayerControls(p: Props) {
  const approx = p.approximateSkip ? ' (aproximado, por trecho)' : '';
  return (
    <div className="transport" role="group" aria-label="Controles de reprodução">
      <button type="button" className="icon" onClick={p.onPrevChapter} disabled={!p.hasPrevChapter} aria-label="Capítulo anterior" title="Capítulo anterior">
        <PrevIcon />
      </button>
      <button type="button" className="icon" onClick={() => p.onSkip(-SKIP_SECONDS)} aria-label={`Voltar ${SKIP_SECONDS} segundos${approx}`} title={`Voltar ${SKIP_SECONDS} s${approx}`} aria-keyshortcuts="ArrowLeft">
        <BackIcon /><small aria-hidden="true">{SKIP_SECONDS}</small>
      </button>
      <button
        type="button"
        className="icon primary"
        onClick={p.onPlayPause}
        disabled={!p.canPlay && !p.playing}
        aria-label={p.playing ? 'Pausar' : 'Reproduzir'}
        title={p.playing ? 'Pausar' : 'Reproduzir'}
        aria-keyshortcuts="Space"
      >
        {p.playing ? <PauseIcon /> : <PlayIcon />}
      </button>
      <button type="button" className="icon" onClick={() => p.onSkip(SKIP_SECONDS)} aria-label={`Avançar ${SKIP_SECONDS} segundos${approx}`} title={`Avançar ${SKIP_SECONDS} s${approx}`} aria-keyshortcuts="ArrowRight">
        <ForwardIcon /><small aria-hidden="true">{SKIP_SECONDS}</small>
      </button>
      <button type="button" className="icon" onClick={p.onNextChapter} disabled={!p.hasNextChapter} aria-label="Próximo capítulo" title="Próximo capítulo">
        <NextIcon />
      </button>
      <button type="button" className="icon stop" onClick={p.onStop} disabled={!p.canStop} aria-label="Parar" title="Parar">
        <StopIcon />
      </button>
    </div>
  );
}

// Integração com a Media Session API: título/autor/capa e botões na central de mídia, nos fones e na tela
// bloqueada (quando o navegador/SO exibe). Só tem efeito com áudio de elemento de mídia tocando (motor Kokoro);
// a Web Speech não aparece como mídia para o sistema. Tudo é opcional: navegadores sem a API ignoram.

export type MediaActions = {
  play: () => void;
  pause: () => void;
  stop: () => void;
  seekBackward: () => void;
  seekForward: () => void;
  previousTrack: () => void;
  nextTrack: () => void;
};

export type MediaInfo = {
  title: string;
  artist?: string;
  album?: string;
  artworkUrl?: string;
  artworkType?: string;
};

const session = (): MediaSession | undefined =>
  typeof navigator !== 'undefined' && 'mediaSession' in navigator ? navigator.mediaSession : undefined;

export function mediaSessionSupported(): boolean {
  return !!session();
}

/** Registra os handlers; retorna a função que os remove. */
export function bindMediaSession(actions: MediaActions): () => void {
  const ms = session();
  if (!ms) return () => {};
  const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
    ['play', () => actions.play()],
    ['pause', () => actions.pause()],
    ['stop', () => actions.stop()],
    ['seekbackward', () => actions.seekBackward()],
    ['seekforward', () => actions.seekForward()],
    ['previoustrack', () => actions.previousTrack()],
    ['nexttrack', () => actions.nextTrack()],
  ];
  for (const [action, handler] of handlers) {
    try {
      ms.setActionHandler(action, handler);
    } catch {
      // ação não suportada neste navegador
    }
  }
  return () => {
    for (const [action] of handlers) {
      try {
        ms.setActionHandler(action, null);
      } catch {
        // idem
      }
    }
  };
}

export function updateMediaMetadata(info: MediaInfo | null) {
  const ms = session();
  if (!ms || typeof MediaMetadata === 'undefined') return;
  ms.metadata = info
    ? new MediaMetadata({
        title: info.title,
        artist: info.artist ?? '',
        album: info.album ?? '',
        artwork: info.artworkUrl ? [{ src: info.artworkUrl, type: info.artworkType }] : [],
      })
    : null;
}

export function updatePlaybackState(state: MediaSessionPlaybackState) {
  const ms = session();
  if (ms) ms.playbackState = state;
}

/** Posição para a barra do sistema (capítulo atual, estimada). Valores inválidos são ignorados. */
export function updatePositionState(duration: number, position: number, rate: number) {
  const ms = session();
  if (!ms?.setPositionState) return;
  try {
    if (!(duration > 0) || !Number.isFinite(duration)) {
      ms.setPositionState();
      return;
    }
    ms.setPositionState({ duration, position: Math.min(Math.max(0, position), duration), playbackRate: rate });
  } catch {
    // alguns navegadores rejeitam estados transitórios
  }
}

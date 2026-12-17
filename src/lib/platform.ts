// Recursos do navegador que afetam os motores de narração, e avisos claros quando faltam.
// Nada aqui declara compatibilidade: só explica o que este navegador oferece e o que muda por causa disso.
import type { EngineKind } from './speech/engines';

export type PlatformInfo = {
  secureContext: boolean;
  crossOriginIsolated: boolean;
  cacheStorage: boolean;
  webgpu: boolean;
  wasm: boolean;
  workers: boolean;
  webSpeech: boolean;
  /** iPhone/iPad (inclui iPadOS que se apresenta como Mac). */
  ios: boolean;
  /** GB de RAM informados pelo navegador (Chrome/Edge); ausente no Safari e no Firefox. */
  deviceMemory?: number;
};

type Env = {
  isSecureContext?: boolean;
  crossOriginIsolated?: boolean;
  caches?: unknown;
  WebAssembly?: unknown;
  Worker?: unknown;
  speechSynthesis?: unknown;
  navigator?: { userAgent?: string; platform?: string; maxTouchPoints?: number; gpu?: unknown; deviceMemory?: number };
};

export function detectPlatform(env: Env = globalThis as unknown as Env): PlatformInfo {
  const nav = env.navigator ?? {};
  const ua = nav.userAgent ?? '';
  return {
    secureContext: env.isSecureContext === true,
    crossOriginIsolated: env.crossOriginIsolated === true,
    cacheStorage: env.caches !== undefined && env.caches !== null,
    webgpu: nav.gpu !== undefined && nav.gpu !== null,
    wasm: typeof env.WebAssembly === 'object' && env.WebAssembly !== null,
    workers: typeof env.Worker === 'function',
    webSpeech: env.speechSynthesis !== undefined && env.speechSynthesis !== null,
    ios: /iPad|iPhone|iPod/.test(ua) || (nav.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1),
    deviceMemory: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : undefined,
  };
}

export type Notice = { level: 'info' | 'warn'; text: string };

/** Avisos para o motor escolhido (e o preset, para WebGPU). */
export function platformNotices(p: PlatformInfo, engine: EngineKind, presetDevice?: 'wasm' | 'webgpu'): Notice[] {
  const out: Notice[] = [];
  if (engine === 'webspeech') {
    if (!p.webSpeech) out.push({ level: 'warn', text: 'Este navegador não oferece a voz do navegador (Web Speech API).' });
    if (p.ios) {
      out.push({
        level: 'info',
        text: 'No iPhone, a voz do navegador costuma parar com a tela bloqueada ou o Safari em segundo plano.',
      });
    }
    return out;
  }
  if (!p.wasm || !p.workers) {
    out.push({
      level: 'warn',
      text: 'Este navegador não suporta os motores neurais (WebAssembly e Web Workers). Use a voz do navegador.',
    });
    return out;
  }
  if (!p.secureContext) {
    out.push({
      level: 'warn',
      text:
        'Página aberta sem HTTPS: o modelo não fica no cache (baixa de novo a cada visita), roda numa única thread e ' +
        'sem WebGPU, e pode não acompanhar o tempo real. Abra o app por HTTPS (ou localhost).',
    });
  } else {
    if (!p.crossOriginIsolated) {
      out.push({
        level: 'warn',
        text: 'Isolamento de origem indisponível: o modelo roda numa única thread, mais devagar; podem ocorrer pausas.',
      });
    }
    if (!p.cacheStorage) {
      out.push({
        level: 'info',
        text: 'Cache do navegador indisponível (por exemplo, navegação privada): o modelo será baixado a cada visita.',
      });
    }
  }
  if (presetDevice === 'webgpu' && !p.webgpu) {
    out.push({ level: 'warn', text: 'WebGPU indisponível neste navegador. Use o processamento por CPU (WASM).' });
  }
  if (p.deviceMemory !== undefined && p.deviceMemory <= 2) {
    out.push({
      level: 'warn',
      text: `Este aparelho informa ${p.deviceMemory} GB de memória: o modelo pode não carregar. A voz do navegador é a alternativa.`,
    });
  }
  if (p.ios) {
    out.push({
      level: 'info',
      text:
        engine === 'pocket'
          ? 'Pocket TTS é experimental e não foi testado no iPhone; é provável que não acompanhe o tempo real. ' +
            'Prefira o Kokoro ou a voz do navegador.'
          : 'O Kokoro ainda não foi testado em iPhone real: o primeiro uso baixa cerca de 100 MB e a geração pode ser lenta. ' +
            'Se houver pausas, reduza a velocidade ou use a voz do navegador.',
    });
  }
  return out;
}

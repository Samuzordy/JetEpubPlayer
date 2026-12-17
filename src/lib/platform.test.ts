import { describe, expect, it } from 'vitest';
import { detectPlatform, platformNotices, type PlatformInfo } from './platform';

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';

const desktop: PlatformInfo = {
  secureContext: true,
  crossOriginIsolated: true,
  cacheStorage: true,
  webgpu: true,
  wasm: true,
  workers: true,
  webSpeech: true,
  ios: false,
};

describe('detecção de recursos', () => {
  it('iPhone e iPadOS (que se apresenta como Mac com toque)', () => {
    expect(detectPlatform({ navigator: { userAgent: IPHONE_UA } }).ios).toBe(true);
    expect(detectPlatform({ navigator: { userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 5 } }).ios).toBe(true);
    expect(detectPlatform({ navigator: { userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 0 } }).ios).toBe(false);
  });

  it('ambiente sem nada: tudo indisponível, sem exceção', () => {
    const p = detectPlatform({});
    expect(p).toMatchObject({ secureContext: false, wasm: false, workers: false, webSpeech: false, cacheStorage: false });
  });

  it('recursos presentes', () => {
    const p = detectPlatform({
      isSecureContext: true,
      crossOriginIsolated: true,
      caches: {},
      WebAssembly: {},
      Worker: function Worker() {},
      speechSynthesis: {},
      navigator: { userAgent: 'Chrome', gpu: {}, deviceMemory: 8 },
    });
    expect(p).toEqual({ ...desktop, deviceMemory: 8 });
  });
});

describe('avisos de recursos indisponíveis', () => {
  it('desktop completo: nenhum aviso', () => {
    for (const e of ['kokoro', 'pocket', 'webspeech'] as const) expect(platformNotices(desktop, e, 'wasm')).toEqual([]);
  });

  it('sem HTTPS: explica cache, threads e WebGPU', () => {
    const n = platformNotices({ ...desktop, secureContext: false, crossOriginIsolated: false }, 'kokoro');
    expect(n).toHaveLength(1);
    expect(n[0]!.text).toMatch(/sem HTTPS/);
  });

  it('sem isolamento, sem cache, sem WebGPU no preset GPU, pouca memória', () => {
    const n = platformNotices({ ...desktop, crossOriginIsolated: false, cacheStorage: false, webgpu: false, deviceMemory: 2 }, 'kokoro', 'webgpu');
    expect(n.map((x) => x.text).join(' ')).toMatch(/única thread.*baixado a cada visita.*WebGPU indisponível.*2 GB/s);
  });

  it('sem WebAssembly/Workers: só o aviso de usar a voz do navegador', () => {
    const n = platformNotices({ ...desktop, wasm: false }, 'pocket');
    expect(n).toEqual([{ level: 'warn', text: expect.stringMatching(/Use a voz do navegador/) }]);
  });

  it('iPhone: avisos específicos por motor, sem declarar compatibilidade', () => {
    const ios = { ...desktop, ios: true, webgpu: false };
    expect(platformNotices(ios, 'pocket')[0]!.text).toMatch(/não foi testado no iPhone/);
    expect(platformNotices(ios, 'kokoro')[0]!.text).toMatch(/não foi testado em iPhone real/);
    expect(platformNotices(ios, 'webspeech')[0]!.text).toMatch(/tela bloqueada/);
  });

  it('sem Web Speech: aviso no motor do navegador', () => {
    expect(platformNotices({ ...desktop, webSpeech: false }, 'webspeech')[0]!.level).toBe('warn');
  });
});

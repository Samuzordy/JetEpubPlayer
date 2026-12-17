// Cabeçalhos de segurança: produção (vercel.json) = preview (security-headers.json), e a CSP mantém o necessário
// para os modelos (WASM, workers, Hugging Face, áudio em blob:) sem abrir o resto.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (f: string) => JSON.parse(readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8'));
const headers = read('security-headers.json') as Record<string, string>;
const vercel = read('vercel.json') as { headers: { source: string; headers: { key: string; value: string }[] }[] };

const csp = Object.fromEntries(
  headers['Content-Security-Policy']!.split(';').map((d) => {
    const [name, ...values] = d.trim().split(/\s+/);
    return [name!, values];
  }),
);

describe('cabeçalhos de segurança', () => {
  it('vercel.json aplica exatamente os mesmos cabeçalhos a todas as rotas', () => {
    expect(vercel.headers).toHaveLength(1);
    expect(vercel.headers[0]!.source).toBe('/(.*)');
    expect(Object.fromEntries(vercel.headers[0]!.headers.map((h) => [h.key, h.value]))).toEqual(headers);
  });

  it('isolamento de origem para WASM multithread', () => {
    expect(headers['Cross-Origin-Opener-Policy']).toBe('same-origin');
    expect(headers['Cross-Origin-Embedder-Policy']).toBe('require-corp');
  });

  it('CSP: sem scripts inline/eval nem objetos; WASM permitido; rede só para o próprio site e o Hugging Face', () => {
    expect(csp['default-src']).toEqual(["'self'"]);
    expect(csp['script-src']).toEqual(["'self'", "'wasm-unsafe-eval'"]);
    expect(csp['script-src']).not.toContain("'unsafe-inline'");
    expect(csp['script-src']).not.toContain("'unsafe-eval'");
    expect(csp['object-src']).toEqual(["'none'"]);
    expect(csp['frame-ancestors']).toEqual(["'none'"]);
    expect(csp['base-uri']).toEqual(["'self'"]); // o EPUB.js insere <base> (mesma origem) nos capítulos
    expect(csp['connect-src']!.every((s) => s === "'self'" || /^https:\/\/(\*\.)?(huggingface\.co|hf\.co)$/.test(s))).toBe(true);
    expect(csp['media-src']).toContain('blob:'); // WAV dos motores neurais
    expect(csp['style-src']).toEqual(["'self'"]);
  });

  it('demais cabeçalhos', () => {
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['Referrer-Policy']).toBe('no-referrer');
    expect(headers['Permissions-Policy']).toMatch(/microphone=\(\)/);
  });
});

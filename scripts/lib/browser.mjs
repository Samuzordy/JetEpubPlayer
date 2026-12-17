// Infraestrutura comum aos scripts de navegador: sobe o `vite preview` (build de produção, com os cabeçalhos de
// segurança reais), abre o Chrome instalado via playwright-core e instrumenta a página.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

export const ROOT = path.resolve(import.meta.dirname, '../..');

export function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const v = process.argv[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
}

/**
 * Sobe `vite preview` (exige `npm run build` antes) e espera responder. Com `BASE_URL`, usa um deploy remoto (ex.: a
 * prévia protegida da Vercel); com `VERCEL_AUTOMATION_BYPASS_SECRET`, a primeira navegação leva o segredo de bypass
 * na URL e a Vercel grava um cookie da mesma origem (o segredo não vai para outros hosts, como o Hugging Face).
 */
export async function startPreview(port) {
  if (process.env.BASE_URL) {
    const base = new URL(process.env.BASE_URL);
    const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
    if (secret) {
      base.searchParams.set('x-vercel-protection-bypass', secret);
      base.searchParams.set('x-vercel-set-bypass-cookie', 'true');
    }
    return { url: base.toString(), stop: () => {} };
  }
  const proc = spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(port), '--strictPort'], {
    cwd: ROOT,
    stdio: 'ignore',
  });
  const url = `http://localhost:${port}/`;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(url)).ok) return { url, stop: () => proc.kill() };
    } catch {
      // ainda subindo
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  proc.kill();
  throw new Error('vite preview não respondeu (rode "npm run build" antes).');
}

/** Contadores injetados antes de qualquer script da página: blob URLs, violações de CSP, áudio. */
const INSTRUMENT = () => {
  const live = new Set();
  const w = window;
  w.__probe = { created: 0, revoked: 0, maxLive: 0, csp: [], audio: [] };
  const create = URL.createObjectURL.bind(URL);
  const revoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (obj) => {
    const u = create(obj);
    live.add(u);
    w.__probe.created += 1;
    w.__probe.maxLive = Math.max(w.__probe.maxLive, live.size);
    return u;
  };
  URL.revokeObjectURL = (u) => {
    if (live.delete(u)) w.__probe.revoked += 1;
    revoke(u);
  };
  w.__probe.live = () => live.size;
  document.addEventListener('securitypolicyviolation', (e) => w.__probe.csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  // Eventos de todos os elementos de mídia (o player neural usa um <audio> fora do DOM).
  const origPlay = HTMLMediaElement.prototype.play;
  const hooked = new WeakSet();
  HTMLMediaElement.prototype.play = function (...args) {
    if (!hooked.has(this)) {
      hooked.add(this);
      for (const type of ['playing', 'ended', 'waiting', 'pause']) {
        this.addEventListener(type, () => w.__probe.audio.push({ type, t: performance.now(), src: this.currentSrc.slice(-12) }));
      }
    }
    return origPlay.apply(this, args);
  };
};

export async function openBrowser({ headless = true } = {}) {
  const profile = mkdtempSync(path.join(tmpdir(), 'epub-player-'));
  const executablePath = process.env.CHROME_PATH;
  const ctx = await chromium.launchPersistentContext(profile, {
    ...(executablePath ? { executablePath } : { channel: 'chrome' }),
    headless,
    viewport: { width: 390, height: 844 },
    args: ['--autoplay-policy=no-user-gesture-required'],
  });
  await ctx.addInitScript(INSTRUMENT);
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  return {
    ctx,
    page,
    errors,
    probe: () => page.evaluate(() => ({ ...window.__probe, live: window.__probe.live(), audio: window.__probe.audio.length })),
    close: async () => {
      await ctx.close();
      rmSync(profile, { recursive: true, force: true });
    },
  };
}

export function reporter() {
  const results = [];
  return {
    results,
    check(name, ok, detail = '') {
      results.push({ name, ok: !!ok, detail });
      console.log(`${ok ? 'OK   ' : 'FALHA'} ${name}${detail ? ` — ${detail}` : ''}`);
    },
    summary() {
      const failed = results.filter((r) => !r.ok).length;
      console.log(`\n${results.length - failed}/${results.length} verificações OK`);
      return failed;
    },
  };
}

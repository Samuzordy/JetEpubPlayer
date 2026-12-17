// Benchmark de narração em navegador real, contra o build de produção (com CSP e COOP/COEP):
// carrega o modelo (download verificado por SHA-256 em perfil limpo), narra um livro sintético por N segundos e
// mede o 1º áudio, as junções entre trechos (faltas de áudio > 400 ms), memória, blob URLs vivas, violações de CSP
// e erros. Opcional: navegar pela biblioteca durante a narração e trocar de motor no fim.
//
//   npm run build && npm run bench:narration -- --engine kokoro --seconds 180 --rate 1 --library --switch
//   Saída JSON em .local/bench/ (fora do Git). Baixa ~100 MB (Kokoro) ou ~130 MB (Pocket TTS) por execução.
//   --voices: toca cada voz do motor neural (download e SHA-256 de cada estado de voz no 1º uso).
//   BASE_URL=https://... (e VERCEL_AUTOMATION_BYPASS_SECRET para prévias protegidas): mede um deploy remoto.
//   Pocket TTS (desligado no build público): VITE_ENABLE_POCKET=true npm run build antes de --engine pocket.
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { arg, openBrowser, reporter, ROOT, startPreview } from './lib/browser.mjs';
import { buildSyntheticEpub } from './lib/synthetic.mjs';

const engine = String(arg('engine', 'kokoro'));
const seconds = Number(arg('seconds', 120));
const rate = String(arg('rate', '1'));
const library = arg('library') === true;
const doSwitch = arg('switch') === true;
const doVoices = arg('voices') === true;
const LABEL = { kokoro: /^Kokoro/, pocket: /^Pocket TTS/, webspeech: 'Voz do navegador' };
const UNDERRUN_MS = 400;

const { url, stop } = await startPreview(Number(arg('port', 4198)));
const b = await openBrowser({ headless: arg('headed') !== true });
const { page, errors } = b;
const r = reporter();
const out = { engine, seconds, rate, library, remote: Boolean(process.env.BASE_URL), samples: [] };
const hfResponses = [];
page.on('response', (res) => {
  if (res.url().startsWith('https://huggingface.co/') || res.url().includes('.hf.co/')) hfResponses.push({ url: res.url().split('?')[0], status: res.status() });
});

const memory = () =>
  page.evaluate(async () => {
    try {
      const m = await performance.measureUserAgentSpecificMemory();
      return Math.round(m.bytes / 1048576);
    } catch {
      return null;
    }
  });

try {
  await page.goto(url);
  const file = path.join(tmpdir(), `bench-${Date.now()}.epub`);
  writeFileSync(file, await buildSyntheticEpub({ title: 'Livro de Benchmark', chapters: 8, paragraphsPerChapter: 80, seed: 11 }));
  await page.locator('input[type=file]').setInputFiles(file);
  await page.getByRole('heading', { name: 'Livro de Benchmark' }).waitFor();
  if (engine === 'pocket' && (await page.getByLabel(LABEL.pocket).count()) === 0) {
    throw new Error('Pocket TTS não está neste build: rode VITE_ENABLE_POCKET=true npm run build.');
  }
  if (engine !== 'kokoro') await page.getByLabel(LABEL[engine], { exact: engine === 'webspeech' }).check();
  await page.getByLabel('Velocidade').selectOption(rate);

  const t0 = await page.evaluate(() => performance.now());
  await page.getByRole('button', { name: 'Reproduzir' }).click();
  // 1º áudio: motores neurais = primeiro evento "playing" de um WAV (o desbloqueio inicial toca um WAV silencioso
  // curto). A voz do navegador não usa <audio>: mede até o status "Narrando" (início da fala informado pela API).
  let firstAudio;
  if (engine === 'webspeech') {
    await page.waitForFunction(() => /^Narrando/.test(document.querySelector('p.status')?.textContent ?? ''), null, { timeout: 60000 });
    firstAudio = (await page.evaluate(() => performance.now())) - t0;
  } else {
    await page.waitForFunction(() => window.__probe.audio.filter((e) => e.type === 'playing').length >= 2, null, { timeout: 600000 });
    firstAudio = await page.evaluate((t) => window.__probe.audio.filter((e) => e.type === 'playing')[1].t - t, t0);
  }
  out.firstAudioMs = Math.round(firstAudio);
  r.check(`${engine}: 1º áudio`, true, `${(firstAudio / 1000).toFixed(1)} s${engine === 'webspeech' ? ' (início da fala)' : ' (inclui download e verificação no 1º uso)'}`);

  const start = Date.now();
  let lastLib = start;
  while (Date.now() - start < seconds * 1000) {
    await page.waitForTimeout(15000);
    const p = await b.probe();
    const sample = { t: Math.round((Date.now() - start) / 1000), heapMB: null, uaMemMB: null, liveBlobs: p.live, status: await page.locator('p.status').innerText().catch(() => '') };
    sample.heapMB = await page.evaluate(() => (performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null));
    if (sample.t % 60 < 15) sample.uaMemMB = await memory();
    out.samples.push(sample);
    if (library && Date.now() - lastLib > 30000) {
      // Navega pela biblioteca (lista, capas, ordenação) com a narração tocando.
      await page.getByRole('button', { name: 'Minha biblioteca' }).click();
      await page.getByLabel('Ordenar por').selectOption('title');
      await page.waitForTimeout(1500);
      await page.getByRole('button', { name: /^Player/ }).click();
      lastLib = Date.now();
    }
  }

  const events = await page.evaluate(() => window.__probe.audio);
  // Junção = fim de um áudio ("ended") até o próximo "playing". Entre os dois o Chrome dispara "waiting" (fonte nova
  // ainda carregando) e às vezes "pause"; esses eventos fazem parte da junção.
  const gaps = [];
  let lastEnded = null;
  for (const e of events) {
    if (e.type === 'ended') lastEnded = e.t;
    else if (e.type === 'playing' && lastEnded !== null) {
      gaps.push(e.t - lastEnded);
      lastEnded = null;
    }
  }
  out.mediaEvents = events.reduce((acc, e) => ({ ...acc, [e.type]: (acc[e.type] ?? 0) + 1 }), {});
  gaps.sort((a, b2) => a - b2);
  const underruns = gaps.filter((g) => g > UNDERRUN_MS);
  out.segments = gaps.length + 1;
  out.gapMedianMs = Math.round(gaps[Math.floor(gaps.length / 2)] ?? 0);
  out.gapMaxMs = Math.round(gaps.at(-1) ?? 0);
  out.underruns = underruns.map(Math.round);
  if (engine !== 'webspeech') r.check(`${engine}: narração contínua`, underruns.length === 0, `${out.segments} trechos · junção (eventos) mediana ${out.gapMedianMs} ms, máx. ${out.gapMaxMs} ms · faltas: ${underruns.length}`);
  const heaps = out.samples.map((s) => s.heapMB).filter((x) => x !== null);
  const ua = out.samples.map((s) => s.uaMemMB).filter((x) => x !== null);
  r.check(`${engine}: memória estável`, true, `heap JS ${Math.min(...heaps)}–${Math.max(...heaps)} MB · página+workers ${ua.join(' → ')} MB`);
  const live = out.samples.map((s) => s.liveBlobs);
  r.check(`${engine}: blob URLs não crescem`, Math.max(...live) <= 6, `vivas ${Math.min(...live)}–${Math.max(...live)}`);
  r.check(`${engine}: ainda narrando no fim`, /^Narrando/.test(out.samples.at(-1)?.status ?? ''), out.samples.at(-1)?.status);

  if (doVoices && engine !== 'webspeech') {
    // Cada voz: escolher, esperar um novo áudio tocar e o status "Narrando". Falha de download ou de SHA-256 vira erro
    // visível no painel (IntegrityError), detectado aqui.
    const name = engine === 'pocket' ? 'Pocket TTS' : 'Kokoro';
    const select = page.getByLabel(`Voz ${name}`);
    const ids = await select.locator('option').evaluateAll((os) => os.map((o) => o.value));
    out.voices = [];
    for (const id of ids) {
      const before = await page.evaluate(() => window.__probe.audio.filter((e) => e.type === 'playing').length);
      const t = Date.now();
      await select.selectOption(id);
      const play = page.getByRole('button', { name: 'Reproduzir' });
      if (await play.isVisible().catch(() => false)) await play.click();
      const ok = await page
        .waitForFunction((n) => window.__probe.audio.filter((e) => e.type === 'playing').length > n && /^Narrando/.test(document.querySelector('p.status')?.textContent ?? ''), before, { timeout: 180000 })
        .then(() => true, () => false);
      const alerts = page.locator('[role=alert]');
      const err = (await alerts.count()) ? await alerts.first().innerText() : '';
      out.voices.push({ id, ok: ok && !err, seconds: Math.round((Date.now() - t) / 100) / 10, error: err || undefined });
      await page.waitForTimeout(4000);
    }
    r.check(`${engine}: todas as vozes tocam`, out.voices.every((v) => v.ok), out.voices.map((v) => `${v.id} ${v.ok ? `${v.seconds} s` : `FALHOU ${v.error ?? ''}`}`).join(' · '));
  }

  if (doSwitch) {
    // Troca repetida entre os três motores: trocar para a reprodução e descarrega o outro modelo neural; depois de
    // cada troca, Play de novo até narrar. Mede a memória com cada modelo carregado (deve haver só um por vez).
    const hasPocket = (await page.getByLabel(LABEL.pocket).count()) > 0;
    const order = (engine === 'kokoro' ? ['pocket', 'webspeech', 'kokoro'] : ['kokoro', 'webspeech', 'pocket']).filter(
      (k) => hasPocket || k !== 'pocket',
    );
    out.switches = [];
    let narrating = 0;
    for (let round = 0; round < 2; round++) {
      for (const k of order) {
        await page.getByLabel(LABEL[k], { exact: k === 'webspeech' }).check();
        const idleMB = k === 'webspeech' ? null : await memory();
        const play = page.getByRole('button', { name: 'Reproduzir' });
        if (await play.isEnabled().catch(() => false)) await play.click();
        const ok = await page
          .waitForFunction(() => /^Narrando/.test(document.querySelector('p.status')?.textContent ?? ''), null, { timeout: 120000 })
          .then(() => true, () => false);
        if (ok) narrating += 1;
        await page.waitForTimeout(5000);
        out.switches.push({ engine: k, narrating: ok, idleMB, playingMB: await memory() });
      }
    }
    r.check(
      'trocas entre os três motores (Play após cada troca)',
      narrating === order.length * 2 && errors.length === 0,
      `${narrating}/${order.length * 2} narrando · memória ao trocar (antes do Play) / tocando: ` +
        out.switches.map((x) => `${x.engine} ${x.idleMB ?? '–'}/${x.playingMB}`).join(', ') + ' MB',
    );
  }

  if (hfResponses.length) {
    const bad = hfResponses.filter((x) => x.status >= 400);
    out.huggingFace = hfResponses;
    r.check('downloads do Hugging Face', bad.length === 0, `${hfResponses.length} respostas${bad.length ? ` · erros: ${bad.map((x) => `${x.status} ${x.url}`).join(', ')}` : ''}`);
  }
  const p = await b.probe();
  r.check('sem violações de CSP', p.csp.length === 0, p.csp.slice(0, 3).join(' | '));
  r.check('sem erros no console', errors.length === 0, errors.slice(0, 3).join(' || '));
  out.csp = p.csp;
  out.errors = errors;
} catch (err) {
  r.check('execução sem exceção', false, String(err));
} finally {
  await b.close();
  stop();
}
const dir = path.join(ROOT, '.local/bench');
mkdirSync(dir, { recursive: true });
const outFile = path.join(dir, `narration-${engine}-${rate}x-${Date.now()}.json`);
writeFileSync(outFile, JSON.stringify(out, null, 2));
console.log(`Resultado: ${outFile}`);
process.exit(r.summary() ? 1 : 0);

// @vitest-environment jsdom
// Etapa 4: EPUB como conteúdo hostil (ZIP bombs, scripts, HTML ativo, recursos externos, XHTML malformado).
import JSZip from 'jszip';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FIXTURE_FILES } from '../../test/fixtureEpub';
import { parseEpubData, sniffImageType } from './parseEpub';
import { EpubError, LIMITS, validateEpubArchive } from './validate';

const toAB = (u8: Uint8Array) => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;

const chapter = (body: string, head = '') => `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="pt-BR">
<head><title>t</title>${head}</head><body>${body}</body></html>`;

/** EPUB mínimo com os capítulos dados (cap1.xhtml, cap2.xhtml…) e arquivos extras. */
async function epubWith(chapters: string[], extra: Record<string, string | Uint8Array> = {}, opf?: string) {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml', FIXTURE_FILES['META-INF/container.xml']!);
  const items = chapters.map((_, i) => `<item id="c${i}" href="cap${i + 1}.xhtml" media-type="application/xhtml+xml"/>`).join('');
  const refs = chapters.map((_, i) => `<itemref idref="c${i}"/>`).join('');
  zip.file(
    'OEBPS/content.opf',
    opf ??
      `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">x</dc:identifier>
<dc:title>&lt;img src=x onerror=alert(1)&gt; Título</dc:title><dc:language>pt-BR</dc:language></metadata>
<manifest>${items}<item id="css" href="estilo.css" media-type="text/css"/></manifest><spine>${refs}</spine></package>`,
  );
  chapters.forEach((c, i) => zip.file(`OEBPS/cap${i + 1}.xhtml`, c));
  zip.file('OEBPS/estilo.css', 'body { background: url(https://exemplo.invalid/rastreio.png); }');
  for (const [path, content] of Object.entries(extra)) zip.file(path, content);
  return toAB(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }));
}

/** Reescreve o tamanho descompactado declarado de uma entrada (cabeçalho local e diretório central). */
function forgeUncompressedSize(data: ArrayBuffer, name: string, size: number): ArrayBuffer {
  const u8 = new Uint8Array(data.slice(0));
  const view = new DataView(u8.buffer);
  const nameBytes = new TextEncoder().encode(name);
  const matchesAt = (off: number) => nameBytes.every((b, i) => u8[off + i] === b);
  for (let i = 0; i < u8.length - 46; i++) {
    const sig = view.getUint32(i, true);
    if (sig === 0x04034b50 && view.getUint16(i + 26, true) === nameBytes.length && matchesAt(i + 30)) {
      view.setUint32(i + 22, size, true);
    } else if (sig === 0x02014b50 && view.getUint16(i + 28, true) === nameBytes.length && matchesAt(i + 46)) {
      view.setUint32(i + 24, size, true);
    }
  }
  return u8.buffer;
}

afterEach(() => vi.restoreAllMocks());

describe('ZIP bombs e consumo de recursos', () => {
  it('tamanho descompactado falsificado: aborta no limite declarado, sem descompactar tudo', async () => {
    // 20 MB de zeros comprimem para ~20 KB; a entrada declara só 1 KB.
    const zeros = new Uint8Array(20 * 1024 * 1024);
    const honest = await epubWith([chapter('<p>Olá.</p>')], { 'OEBPS/bomba.bin': zeros });
    const forged = forgeUncompressedSize(honest, 'OEBPS/bomba.bin', 1024);
    const t = performance.now();
    await expect(validateEpubArchive(forged)).rejects.toThrow(/limites de segurança/);
    expect(performance.now() - t).toBeLessThan(5000);
  });

  it('expansão honesta acima de 100× o arquivo: recusado pela soma declarada', async () => {
    const data = await epubWith([chapter('<p>Olá.</p>')], { 'OEBPS/zeros.bin': new Uint8Array(8 * 1024 * 1024) });
    expect(data.byteLength * LIMITS.maxCompressionRatio).toBeLessThan(8 * 1024 * 1024);
    await expect(validateEpubArchive(data)).rejects.toThrow(/limites de segurança/);
  });

  it('texto extraído acima do limite: erro compreensível', async () => {
    const original = LIMITS.maxTextChars;
    (LIMITS as { maxTextChars: number }).maxTextChars = 50;
    try {
      const data = await epubWith([chapter(`<p>${'Frase longa o bastante. '.repeat(5)}</p>`)]);
      await expect(parseEpubData(data)).rejects.toThrow(/texto demais/);
    } finally {
      (LIMITS as { maxTextChars: number }).maxTextChars = original;
    }
  });

  it('entrada corrompida (CRC/dados inválidos) vira erro de EPUB, não exceção genérica', async () => {
    const data = new Uint8Array(await epubWith([chapter('<p>Texto qualquer para comprimir bem bem bem bem.</p>')]));
    // Corrompe bytes no meio dos dados comprimidos do capítulo.
    const name = new TextEncoder().encode('OEBPS/cap1.xhtml');
    let at = -1;
    for (let i = 0; i < data.length && at < 0; i++) if (name.every((b, k) => data[i + k] === b)) at = i + name.length;
    for (let k = 5; k < 25; k++) data[at + k] = data[at + k]! ^ 0x5a;
    const err = await validateEpubArchive(toAB(data)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EpubError);
  });
});

describe('conteúdo ativo nunca executa nem vaza', () => {
  it('scripts, handlers, iframes e recursos externos: nada executa, nada é buscado, nada é narrado', async () => {
    const win = window as unknown as Record<string, unknown>;
    delete win.__xss;
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const data = await epubWith([
      chapter(
        `<p>Texto seguro.</p>
         <script>window.__xss = 1;</script>
         <img src="https://exemplo.invalid/a.png" onerror="window.__xss = 2" alt="IMAGEM"/>
         <iframe src="javascript:window.__xss=3">IFRAME</iframe>
         <object data="https://exemplo.invalid/x.swf">OBJETO</object>
         <a href="javascript:window.__xss=4">link narrado</a>
         <form action="https://exemplo.invalid"><input value="CAMPO"/></form>
         <svg xmlns="http://www.w3.org/2000/svg"><script>window.__xss=5</script><text>SVG</text></svg>`,
        `<script src="https://exemplo.invalid/mal.js"></script><link rel="stylesheet" href="https://exemplo.invalid/x.css"/>
         <meta http-equiv="refresh" content="0;url=https://exemplo.invalid"/>`,
      ),
    ]);
    const book = await parseEpubData(data);
    await new Promise((r) => setTimeout(r, 50));
    expect(win.__xss).toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
    const text = book.chapters.flatMap((c) => c.paragraphs).join(' ');
    expect(text).toContain('Texto seguro.');
    expect(text).toContain('link narrado');
    for (const bad of ['IMAGEM', 'IFRAME', 'OBJETO', 'CAMPO', 'SVG', '__xss']) expect(text).not.toContain(bad);
  });

  it('metadados com HTML são devolvidos como texto puro (a interface os exibe escapados)', async () => {
    const book = await parseEpubData(await epubWith([chapter('<p>Oi.</p>')]));
    expect(book.title).toBe('<img src=x onerror=alert(1)> Título');
  });

  it('não cria blob URLs dos recursos do EPUB (evita descompactar tudo e o vazamento do EPUB.js)', async () => {
    const created = vi.fn(() => 'blob:x');
    const original = URL.createObjectURL;
    URL.createObjectURL = created;
    try {
      await parseEpubData(await epubWith([chapter('<p>Oi.</p>')], { 'OEBPS/img.png': new Uint8Array([1, 2, 3]) }));
    } finally {
      URL.createObjectURL = original;
    }
    expect(created).not.toHaveBeenCalled();
  });
});

describe('capa', () => {
  it('assinaturas binárias', () => {
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
    expect(sniffImageType(new TextEncoder().encode('GIF89a'))).toBe('image/gif');
    expect(sniffImageType(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
    expect(sniffImageType(new TextEncoder().encode('<svg onload=alert(1)>'))).toBeUndefined();
    expect(sniffImageType(new Uint8Array())).toBeUndefined();
  });

  it('arquivo de capa ".png" com conteúdo HTML é descartado', async () => {
    const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">x</dc:identifier><dc:title>T</dc:title></metadata>
<manifest><item id="c0" href="cap1.xhtml" media-type="application/xhtml+xml"/>
<item id="capa" href="capa.png" media-type="image/png" properties="cover-image"/></manifest>
<spine><itemref idref="c0"/></spine></package>`;
    const data = await epubWith([chapter('<p>Oi.</p>')], { 'OEBPS/capa.png': '<html><script>alert(1)</script></html>' }, opf);
    expect((await parseEpubData(data)).cover).toBeUndefined();
  });
});

describe('XHTML malformado', () => {
  it('capítulo com XML inválido (ex.: &nbsp; sem DTD) é lido pelo parser HTML inerte, sem narrar a mensagem de erro', async () => {
    const data = await epubWith([
      chapter('<p>Primeiro capítulo válido.</p>'),
      chapter('<p>Antes&nbsp;depois <b>negrito sem fechar</p><p>Outro parágrafo.</p>'),
    ]);
    const book = await parseEpubData(data);
    const text = book.chapters.flatMap((c) => c.paragraphs).join(' | ');
    expect(text).toContain('Primeiro capítulo válido.');
    expect(text).toMatch(/Antes\s?depois/);
    expect(text).toContain('Outro parágrafo.');
    expect(text.toLowerCase()).not.toMatch(/error|erro de|parsererror/);
  });

  it('OPF inválido: erro compreensível', async () => {
    const data = await epubWith([chapter('<p>x</p>')], {}, '<package><não é xml');
    await expect(parseEpubData(data)).rejects.toBeInstanceOf(EpubError);
  });
});

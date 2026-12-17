// Validação defensiva do arquivo antes de entregá-lo ao EPUB.js.
// EPUB é conteúdo não confiável: limitar tamanho, expansão (ZIP bomb) e rejeitar DRM.
import JSZip from 'jszip';
import { EpubError } from './errors';

export { EpubError };

export const LIMITS = {
  /** Tamanho máximo do arquivo .epub (compactado). */
  maxFileBytes: 100 * 1024 * 1024,
  /** Soma máxima declarada dos arquivos descompactados. */
  maxUncompressedBytes: 400 * 1024 * 1024,
  /** Razão máxima descompactado/compactado (proteção extra contra ZIP bomb). */
  maxCompressionRatio: 100,
  /** Número máximo de entradas no ZIP. */
  maxEntries: 10_000,
  /** Texto extraído máximo (caracteres): ~10× "Guerra e Paz". Protege memória e tempo de segmentação. */
  maxTextChars: 30_000_000,
} as const;

/** Algoritmos de "ofuscação de fontes" permitidos: não são DRM do texto. */
const FONT_OBFUSCATION = [
  'http://www.idpf.org/2008/embedding',
  'http://ns.adobe.com/pdf/enc#RC',
];

const MB = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;

/** Checagens baratas antes de ler o arquivo. */
export function validateFileMeta(name: string, size: number): void {
  if (!/\.epub$/i.test(name)) {
    throw new EpubError('O arquivo selecionado não tem extensão .epub.');
  }
  if (size === 0) throw new EpubError('O arquivo está vazio.');
  if (size > LIMITS.maxFileBytes) {
    throw new EpubError(`Arquivo muito grande (${MB(size)}). O limite é ${MB(LIMITS.maxFileBytes)}.`);
  }
}

/** XML bem formado (sem documento de erro do parser). Sem DOMParser (Node puro), não verifica. */
function parseXml(text: string): Document | null | undefined {
  if (typeof DOMParser === 'undefined') return undefined;
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  return doc.getElementsByTagName('parsererror').length > 0 ? null : doc;
}

/**
 * container.xml e o pacote OPF precisam existir e ser XML válido. O EPUB.js não rejeita um OPF defeituoso: a
 * abertura simplesmente nunca termina. Conferir antes dá um erro imediato e compreensível.
 */
async function validatePackage(zip: JSZip, containerXml: string): Promise<void> {
  const container = parseXml(containerXml);
  if (container === undefined) return;
  const rootfile = container?.getElementsByTagName('rootfile')[0]?.getAttribute('full-path');
  if (!rootfile) throw new EpubError('Estrutura EPUB inválida: container.xml não indica o pacote do livro.');
  const opfEntry = zip.file(rootfile.replace(/^\/+/, ''));
  if (!opfEntry) throw new EpubError('Estrutura EPUB inválida: o pacote do livro (OPF) não foi encontrado.');
  const opf = parseXml(await opfEntry.async('string'));
  const root = opf?.documentElement;
  if (!root || root.localName !== 'package' || root.getElementsByTagNameNS('*', 'spine').length === 0) {
    throw new EpubError('Estrutura EPUB inválida: o pacote do livro (OPF) está corrompido ou incompleto.');
  }
}

type ZipEntryInternal = { _data?: { uncompressedSize?: number } };
type ZipStream = {
  on(event: 'data', cb: (chunk: Uint8Array) => void): ZipStream;
  on(event: 'error', cb: (err: unknown) => void): ZipStream;
  on(event: 'end', cb: () => void): ZipStream;
  pause(): ZipStream;
  resume(): ZipStream;
};

const declaredSize = (entry: JSZip.JSZipObject) => (entry as unknown as ZipEntryInternal)._data?.uncompressedSize ?? 0;

/**
 * Descompacta uma entrada em streaming, descartando os dados, e aborta assim que passar de `limit` bytes.
 * O tamanho declarado no diretório central pode ser falsificado; o JSZip só confere depois de descompactar
 * tudo (tarde demais para a memória). Aqui o custo de um arquivo malicioso fica limitado a `limit`.
 */
export function measureEntry(entry: JSZip.JSZipObject, limit: number): Promise<number> {
  return new Promise((resolve, reject) => {
    let total = 0;
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
    };
    let stream: ZipStream;
    try {
      stream = (entry as unknown as { internalStream(type: 'uint8array'): ZipStream }).internalStream('uint8array');
    } catch (err) {
      reject(err);
      return;
    }
    stream
      .on('data', (chunk) => {
        total += chunk.length;
        if (total > limit) {
          stream.pause();
          finish(() => reject(new EpubError('O EPUB descompactado excede os limites de segurança do aplicativo.')));
        }
      })
      .on('error', (err) => finish(() => reject(err)))
      .on('end', () => finish(() => resolve(total)))
      .resume();
  });
}

/** Abre o ZIP, verifica estrutura EPUB, limites de expansão e presença de DRM. */
export async function validateEpubArchive(data: ArrayBuffer): Promise<void> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(data);
  } catch {
    throw new EpubError('O arquivo não é um EPUB válido (não foi possível abrir como ZIP). Ele pode estar corrompido.');
  }

  const entries = Object.values(zip.files);
  if (entries.length > LIMITS.maxEntries) {
    throw new EpubError(`O EPUB tem arquivos internos demais (${entries.length}).`);
  }

  // 1) Soma declarada (barata). JSZip expõe o tamanho declarado no diretório central apenas em campo interno.
  let total = 0;
  for (const entry of entries) total += declaredSize(entry);
  if (total > LIMITS.maxUncompressedBytes || total > data.byteLength * LIMITS.maxCompressionRatio) {
    throw new EpubError('O EPUB descompactado excede os limites de segurança do aplicativo.');
  }
  // 2) Tamanho real: cada entrada pode descompactar no máximo o que declarou (senão é falsificação).
  for (const entry of entries) {
    if (entry.dir) continue;
    try {
      await measureEntry(entry, declaredSize(entry));
    } catch (err) {
      if (err instanceof EpubError) throw err;
      throw new EpubError('O arquivo EPUB está corrompido (falha ao descompactar um arquivo interno).');
    }
  }

  const container = zip.file('META-INF/container.xml');
  if (!container) {
    throw new EpubError('Estrutura EPUB inválida: META-INF/container.xml não encontrado.');
  }
  await validatePackage(zip, await container.async('string'));

  const mimetype = zip.file('mimetype');
  if (mimetype) {
    const value = (await mimetype.async('string')).trim();
    if (value !== 'application/epub+zip') {
      throw new EpubError('Estrutura EPUB inválida: tipo MIME interno inesperado.');
    }
  }

  if (zip.file('META-INF/rights.xml')) {
    throw new EpubError('Este EPUB parece protegido por DRM. Apenas livros sem DRM são suportados.');
  }
  const encryption = zip.file('META-INF/encryption.xml');
  if (encryption) {
    const xml = await encryption.async('string');
    const algorithms = [...xml.matchAll(/Algorithm\s*=\s*["']([^"']+)["']/g)].map((m) => m[1] ?? '');
    const methods = algorithms.filter((a) => !a.includes('xmldsig') && !a.includes('#sha'));
    if (methods.some((a) => !FONT_OBFUSCATION.includes(a))) {
      throw new EpubError('Este EPUB parece protegido por DRM (conteúdo criptografado). Apenas livros sem DRM são suportados.');
    }
  }
}

// Configuração do Pocket TTS (Kyutai) em português, rodando no navegador com ONNX Runtime Web.
//
// Modelo: export ONNX int8 do modelo português 6 camadas da v2.0.0 do Pocket TTS, feito pela comunidade
// (KevinAHM/pocket-tts-onnx, pesos CC BY 4.0 herdados da Kyutai; código Apache-2.0). O repositório oficial
// kyutai/pocket-tts exige login para baixar; os grafos ONNX públicos são deste export.
// Vozes: estados de voz pré-calculados oficiais da Kyutai (kyutai/pocket-tts-without-voice-cloning, sem login,
// CC BY 4.0) numa revisão em que os pesos portugueses são idênticos aos exportados (model.safetensors 169e79c7…).
// Tudo em revisões fixas, para downloads reproduzíveis e auditáveis. Nenhum dado do livro é enviado.

export const POCKET_MODEL_REPO = 'KevinAHM/pocket-tts-onnx';
export const POCKET_MODEL_REVISION = '58a6d00cf13d239b6748cb0769f35c580a8f606c';
export const POCKET_VOICES_REPO = 'kyutai/pocket-tts-without-voice-cloning';
export const POCKET_VOICES_REVISION = 'e041936c75475d350b405bc870bcf7c22da4e9e6';

const MODEL_BASE = `https://huggingface.co/${POCKET_MODEL_REPO}/resolve/${POCKET_MODEL_REVISION}/onnx/portuguese`;
const VOICES_BASE = `https://huggingface.co/${POCKET_VOICES_REPO}/resolve/${POCKET_VOICES_REVISION}/languages/portuguese/embeddings`;

export type PocketGraph = 'textConditioner' | 'flowMain' | 'flowStep' | 'decoder';

/** Arquivos do modelo (tamanhos em bytes, para o progresso e a interface). */
/**
 * Arquivos do modelo (tamanhos em bytes, para o progresso e a interface). `sha256`: OID LFS do Hugging Face na
 * revisão fixa; `bundle.json` não é LFS: hash calculado do arquivo, cujo SHA-1 git confere com o da revisão.
 */
export const POCKET_FILES: Record<PocketGraph | 'tokenizer' | 'bundle', { file: string; bytes: number; sha256: string }> = {
  bundle: { file: 'bundle.json', bytes: 24_371, sha256: '389ab9d942f044a6a71d04e86ba89b100dee21ed91ca9d099b19ac45b122d242' },
  tokenizer: { file: 'tokenizer.model', bytes: 60_995, sha256: '3aa51309c55f114771c156aaeb86f6fc325991364aa3c38af74aecf1cbd0fade' },
  textConditioner: {
    file: 'text_conditioner_int8.onnx',
    bytes: 16_388_384,
    sha256: '0e046165bd63f24f9f1a0256bc2ba5f5ace1c9e26a51546ec218edea73834a3f',
  },
  flowMain: {
    file: 'flow_lm_main_int8.onnx',
    bytes: 76_341_079,
    sha256: '119e5ce926cadc273508565143c86a7a9cd86450fa99cad6a37a79ba50f9db02',
  },
  flowStep: {
    file: 'flow_lm_flow_int8.onnx',
    bytes: 9_962_530,
    sha256: '53c50fc75f892687920c316513715bfbefbdb3b7642786e287c7971df53edb26',
  },
  decoder: {
    file: 'mimi_decoder_int8.onnx',
    bytes: 22_684_077,
    sha256: '691f89f074585c828914cecd5396e30e0e2a14dbfa4890bd1b5806d303daeb4e',
  },
};

// PURE: sem uso (build público, Pocket TTS desligado), a lista de arquivos sai do bundle.
export const POCKET_MODEL_BYTES = /* @__PURE__ */ Object.values(POCKET_FILES).reduce((a, f) => a + f.bytes, 0);
export const POCKET_VOICE_BYTES = 6_194_424;

export const pocketFileUrl = (file: string) => `${MODEL_BASE}/${file}`;
export const pocketVoiceUrl = (voice: string) => `${VOICES_BASE}/${voice}.safetensors`;

export const POCKET_SAMPLE_RATE = 24_000;
export const POCKET_FRAME_RATE = 12.5;

/** Parâmetros de geração (padrões atuais da Kyutai: temperatura 0,3, 1 passo LSD, limiar de EOS −4). */
export const POCKET_TEMPERATURE = 0.3;
export const POCKET_EOS_THRESHOLD = -4;
/** O EOS é ignorado nos primeiros quadros (o logit pode subir antes de a fala começar). */
export const POCKET_MIN_FRAMES_BEFORE_EOS = 6;
/** Tokens por trecho do modelo, incluindo o enchimento inicial (o modelo foi treinado com frases curtas). */
export const POCKET_MAX_TOKENS_PER_CHUNK = 50;
/**
 * Espaços antes do texto. Medido (Whisper, 10 frases): sem eles o modelo português engole a primeira palavra
 * com frequência ("Quantos anos você tem?" → "anos você tem?") e encerra cedo falas curtas.
 */
export const POCKET_LEADING_PAD = 8;
/** Contexto do modelo: 1000 quadros (80 s) incluindo voz e texto; o teto de geração fica bem abaixo. */
export const POCKET_MAX_FRAMES = 600;

export type PocketPreset = { id: string; label: string; approxMB: number };
export const POCKET_PRESETS: PocketPreset[] = [{ id: 'wasm-int8', label: 'CPU (WASM) · int8', approxMB: 120 }];
export const POCKET_DEFAULT_PRESET_ID = 'wasm-int8';

export type PocketVoice = {
  id: string;
  name: string;
  /** Gravação de origem e licença (Kyutai tts-voices). */
  source: string;
  license: 'CC BY 4.0' | 'CC0';
  /** SHA-256 do estado de voz na revisão fixa (OID LFS do Hugging Face). */
  sha256: string;
};

/**
 * Vozes oferecidas: só gravações com licença permissiva documentada (kyutai/tts-voices), escolhidas pela menor
 * taxa de erro de palavras medida com Whisper em 10 frases literárias (3 femininas e 3 masculinas; ver
 * docs/PROGRESS.md, Etapa 2.2). Ficam de fora "cosette" (Expresso) e "jean" (EARS), de uso não comercial, e
 * "rafael", a voz portuguesa padrão da Kyutai, tirada de uma palestra TEDx sem licença documentada. Os falantes
 * de origem gravaram em inglês; o modelo fala português com o timbre deles.
 */
export const POCKET_VOICES: PocketVoice[] = [
  { id: 'alba', name: 'Alba (feminina)', source: 'Alba MacKenna, tts-voices/alba-mackenna/casual.wav', license: 'CC BY 4.0', sha256: '855b277ffa0e1f1600acacdb72f4e8609af7db7bbb5236dd904d1472c27541d2' },
  { id: 'azelma', name: 'Azelma (feminina)', source: 'VCTK p303, tts-voices/vctk', license: 'CC BY 4.0', sha256: '9abb3ad69fbea053e44faa7c93d62d660b3552157ee02bcefc9157101ef269c2' },
  { id: 'eponine', name: 'Eponine (feminina)', source: 'VCTK p262, tts-voices/vctk', license: 'CC BY 4.0', sha256: '268bf106463dc70867a965a724af55c7d25c926d5408a6d962cb601c7bdac957' },
  { id: 'javert', name: 'Javert (masculina)', source: 'Doação de voz "Butter", tts-voices/voice-donations', license: 'CC0', sha256: 'd4f340f52817471a7460530eddb77e8a6b4c06fea5bf285fb80dae46f1e73254' },
  { id: 'george', name: 'George (masculina)', source: 'VCTK p315, tts-voices/vctk', license: 'CC BY 4.0', sha256: 'f727f2820a343dc8cb0f867478e8feae9ecc8da41d6a84e6e051f1c192d20bb4' },
  { id: 'peter_yearsley', name: 'Peter (masculina)', source: 'Peter Yearsley (LibriVox), tts-voices/voice-zero', license: 'CC0', sha256: 'fad9560971b95008f09a58b9faf689c6e35dc6e1594d8a049c9ce9d65392a6cf' },
];

export const POCKET_DEFAULT_VOICE = 'alba';

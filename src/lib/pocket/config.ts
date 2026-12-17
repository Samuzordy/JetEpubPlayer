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
export const POCKET_FILES: Record<PocketGraph | 'tokenizer' | 'bundle', { file: string; bytes: number }> = {
  bundle: { file: 'bundle.json', bytes: 24_371 },
  tokenizer: { file: 'tokenizer.model', bytes: 60_995 },
  textConditioner: { file: 'text_conditioner_int8.onnx', bytes: 16_388_384 },
  flowMain: { file: 'flow_lm_main_int8.onnx', bytes: 76_341_079 },
  flowStep: { file: 'flow_lm_flow_int8.onnx', bytes: 9_962_530 },
  decoder: { file: 'mimi_decoder_int8.onnx', bytes: 22_684_077 },
};

export const POCKET_MODEL_BYTES = Object.values(POCKET_FILES).reduce((a, f) => a + f.bytes, 0);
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
};

/**
 * Vozes oferecidas: só gravações com licença permissiva documentada (kyutai/tts-voices), escolhidas pela menor
 * taxa de erro de palavras medida com Whisper em 10 frases literárias (3 femininas e 3 masculinas; ver
 * docs/PROGRESS.md, Etapa 2.2). Ficam de fora "cosette" (Expresso) e "jean" (EARS), de uso não comercial, e
 * "rafael", a voz portuguesa padrão da Kyutai, tirada de uma palestra TEDx sem licença documentada. Os falantes
 * de origem gravaram em inglês; o modelo fala português com o timbre deles.
 */
export const POCKET_VOICES: PocketVoice[] = [
  { id: 'alba', name: 'Alba (feminina)', source: 'Alba MacKenna, tts-voices/alba-mackenna/casual.wav', license: 'CC BY 4.0' },
  { id: 'azelma', name: 'Azelma (feminina)', source: 'VCTK p303, tts-voices/vctk', license: 'CC BY 4.0' },
  { id: 'eponine', name: 'Eponine (feminina)', source: 'VCTK p262, tts-voices/vctk', license: 'CC BY 4.0' },
  { id: 'javert', name: 'Javert (masculina)', source: 'Doação de voz "Butter", tts-voices/voice-donations', license: 'CC0' },
  { id: 'george', name: 'George (masculina)', source: 'VCTK p315, tts-voices/vctk', license: 'CC BY 4.0' },
  { id: 'peter_yearsley', name: 'Peter (masculina)', source: 'Peter Yearsley (LibriVox), tts-voices/voice-zero', license: 'CC0' },
];

export const POCKET_DEFAULT_VOICE = 'alba';

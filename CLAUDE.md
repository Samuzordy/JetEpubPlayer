# EPUB Player — Especificação técnica e instruções para Claude Code

## 1. Objetivo
Construir um aplicativo web gratuito, open source, que transforme arquivos EPUB sem DRM em narração por síntese de voz. Priorizar um MVP funcional em desktop e iPhone, sem backend, contas, cobrança ou APIs pagas. O usuário seleciona um arquivo local, ouve o livro e retoma a leitura posteriormente. Preparar o projeto para publicação no GitHub e Vercel.

## 1.1 Decisões aprovadas (2026-12-15)
| ID | Decisão |
|---|---|
| D01 | Kokoro-82M TTS é o motor principal de narração. |
| D02 | Web Speech API é mantida como fallback. |
| D03 | Português brasileiro é o idioma prioritário. |
| D04 | Vozes disponíveis: pf_dora, pm_alex e pm_santa. |
| D05 | Velocidade máxima de reprodução: 2x. |
| D06 | Processamento preferencialmente local, sem backend ou APIs pagas. |
| D07 | Projeto público no GitHub, open source. |
| D08 | Compatível com hospedagem estática na Vercel. |
| D09 | (2026-12-16, Etapa 2.2) Pocket TTS (Kyutai) integrado como terceiro motor, **experimental e não padrão**. Tornar-se padrão depende da validação auditiva e de desempenho do responsável (desktop e iPhone). |
| D10 | (2026-12-17, Etapa 4.1) Licença oficial: **GPL-3.0-or-later** (`LICENSE`, texto oficial da FSF; `package.json`). Componentes de terceiros mantêm suas licenças (`THIRD_PARTY_LICENSES.md`). |
| D11 | (2026-12-17, Etapa 4.1) O espeak-ng é **compilado pelo projeto** a partir de `vendor/espeak-ng/` (fonte oficial `21ac2203` + patch do porte Emscripten + `build.sh`, emsdk 6.0.3); o pacote npm `@echogarden/espeak-ng-emscripten` (procedência não comprovável) foi removido. |
| D12 | (2026-12-17, Etapa 4.1) Histórico Git limpo de dados pessoais com `git-filter-repo` (backup privado fora do repositório, não publicar). |
| D13 | (2026-12-17, Etapa 5) Commits com o e-mail noreply do GitHub (`Samuzordy@users.noreply.github.com`, nome preservado; histórico reescrito, `user.email` local configurado). Versão inicial **v0.9.0-beta**; repositório `Samuzordy/JetEpubPlayer`, privado até aprovação final. |
| D14 | (2026-12-17, Etapa 5) **Pocket TTS desligado na release pública** até a avaliação jurídica do aviso de "uso proibido" da Kyutai: `POCKET_ENABLED` (`src/lib/features.ts`) é falso no build de produção, salvo `VITE_ENABLE_POCKET=true`; o plugin `pocketRelease` (vite.config.ts) troca o motor por `disabledEngine.ts` (worker, modelo e vozes fora do bundle). Nenhum arquivo da Kyutai no repositório nem no histórico (o tokenizador saiu do histórico; os testes o baixam com `npm run fixtures:fetch`). Implementação intacta no dev e nos testes. |
| D15 | (2026-12-17, Etapa 5) Vercel (Hobby, gratuito): projeto `jetepubplayer`, conectado ao GitHub (push em `main` = produção; outras branches = prévia). `VITE_ENABLE_POCKET=true` **só no ambiente Preview**: a prévia privada tem os três motores; a produção, não. |
| D16 | (2026-12-17, Etapa 5) **Lançamento público da v0.9.0-beta**, autorizado pelo responsável após validação manual no desktop e no iPhone 14: repositório público; domínio `jetepubplayer.vercel.app` público; proteção da Vercel em "standard" (Vercel Authentication em todas as prévias e URLs geradas, só o domínio de produção aberto). Pocket TTS continua fora da produção até a pendência jurídica (D14). |

**Licença: GPL-3.0-or-later (D10).** O espeak-ng (GPL-3.0-or-later) é empacotado; seu código-fonte correspondente completo fica em `vendor/espeak-ng/` e é servido pelo app em `/licenses/espeak-ng/` (§8). Ao publicar, o app também precisa apontar para o fonte do próprio projeto (repositório público no commit publicado).

## 2. Regras de trabalho do agente
- Inspecione o diretório e as ferramentas instaladas antes de iniciar; não sobrescreva trabalho existente.
- Trabalhe em etapas pequenas, executando testes e registrando resultados. Não pare para pedir aprovação em ações locais simples e reversíveis.
- Peça aprovação antes de operações destrutivas, publicação remota, inclusão de serviços pagos, mudança relevante de arquitetura ou segurança.
- Não invente resultados de testes. Diferencie testes automatizados, testes manuais efetivamente realizados e testes pendentes.
- Mantenha `docs/PROGRESS.md` atualizado com decisões, arquivos alterados, comandos, testes, limitações e próximos passos.
- Ao concluir cada etapa, apresente resumo, comandos para reproduzir e critérios de aceite atingidos. Não avance para deploy público sem autorização.

## 3. Stack e arquitetura
- Vite + React + TypeScript (modo strict); CSS simples e responsivo.
- EPUB.js para abrir EPUB e percorrer o spine na ordem correta. Caso a API de extração se mostre inadequada, documente e proponha alternativa antes de trocar a abordagem.
- Narração (D01/D02) atrás da abstração `SpeechEngine`:
  - **Kokoro-82M** (principal): ONNX Runtime Web (WASM multithread ou WebGPU) em Web Worker; modelo ONNX `onnx-community/Kokoro-82M-v1.0-ONNX` (Apache-2.0) baixado sob demanda do Hugging Face, em revisão fixa, e guardado na Cache Storage; fonemização pt-BR com espeak-ng (WASM, compilado pelo projeto em `vendor/espeak-ng/`, D11) reproduzindo o pipeline oficial (misaki `EspeakG2P('pt-br')`). Não usar `kokoro-js`/`phonemizer` do npm: só fonemizam inglês.
  - **Pocket TTS** (experimental, D09): modelo português da Kyutai (v2.0.0) exportado para ONNX int8 por terceiros, em ONNX Runtime Web (WASM) num Web Worker; tokenizador SentencePiece próprio, sem fonemização. Detalhes em §5.2.
  - **Web Speech API** (fallback): `speechSynthesis`/`SpeechSynthesisUtterance`.
  - Os dois motores neurais compartilham `NeuralEngine` (`src/lib/neural/`), o protocolo do worker, a Cache Storage (`fetchCached`) e um único elemento `<audio>` (`src/lib/audio/mediaElementOutput.ts`). Só um modelo neural fica carregado por vez: selecionar um motor encerra o worker do outro.
  - Não usar chaves, serviços externos de TTS, endpoints não oficiais nem backend. O texto do livro nunca sai do navegador.
- Isolamento de origem (COOP/COEP) em dev, preview e `vercel.json`, necessário para WASM multithread.
- Cabeçalhos de segurança (Etapa 4) em `security-headers.json`, fonte única: `vercel.json` é gerado a partir dele (teste `securityHeaders.test.ts` confere) e o `vite preview` usa os mesmos. CSP: `script-src 'self' 'wasm-unsafe-eval'`, `worker-src 'self' blob:`, `connect-src` só `'self'` e hosts do Hugging Face, `base-uri 'self'` (o EPUB.js insere `<base>` nos capítulos), `object-src 'none'`, `frame-ancestors 'none'`; mais CORP, `nosniff`, `no-referrer` e Permissions-Policy. O `npm run dev` aplica só COOP/COEP (o HMR precisa de inline). Qualquer nova origem ou relaxamento da CSP requer aprovação.
- Integridade dos modelos (Etapa 4): todo arquivo do Hugging Face tem SHA-256 fixo na configuração (`sha256` = OID LFS do HF); `fetchCached` confere ao baixar (falha = `IntegrityError`, nada vai para o cache) e ao ler do cache (entrada adulterada é apagada e baixada de novo).
- IndexedDB (com `idb`) para livros e progresso (`src/lib/storage/`, detalhes em §6); localStorage apenas para preferências leves (motor, voz de cada motor, velocidade, volume, ordenação da biblioteca). Áudio gerado nunca é guardado; os modelos ficam na Cache Storage dos motores.
- Vitest para lógica pura; testes de interface quando úteis. npm e Git. CI em `.github/workflows/ci.yml` (Node 22: `npm ci`, audit, lint, `fixtures:fetch`, test, build, `check:release -- --require-commit`).
- Fixtures de terceiros fora do Git (Etapa 5): `npm run fixtures:fetch` baixa para `.local/fixtures/` (revisão fixa, SHA-256); sem elas os testes dependentes são pulados localmente, e no CI falham.
- Release (Etapa 5): versão em `package.json`; o rodapé mostra a versão e o link "Código-fonte desta versão" (`src/lib/build.ts`, constantes do Vite: `VERCEL_GIT_COMMIT_SHA`/`GITHUB_SHA`/HEAD limpo). `npm run check:release` confere o `dist/` (Pocket ausente, licenças e fonte do espeak-ng idênticos ao repositório, versão, commit). Produção: automática a cada push em `main` (integração Git da Vercel, build na Vercel, `VERCEL_GIT_COMMIT_SHA` no link do fonte); só fazer push em `main` com o CI verde. Depois de cada deploy, conferir sem login: produção 200, prévias 302. Deploy manual pela CLI só a partir de commit limpo e enviado: `npx vercel pull --environment=preview` + `npx vercel build --target=preview` + `VITE_ENABLE_POCKET=true npm run check:release -- --require-commit` + `npx vercel deploy --prebuilt`; conferir `target preview` no `vercel inspect` e testar sem login (`curl` → 302). **Nunca** `vercel build` sem `--target=preview` (o padrão é produção). Produção (`--prod`, sem Pocket) só com aprovação. Testes automatizados no HTTPS da Vercel exigiriam um segredo de bypass da proteção: não criar sem decisão do responsável.
- Scripts de navegador real (Etapa 4, `playwright-core` com o Chrome instalado, `CHROME_PATH` para outro): `npm run smoke` (fluxo da biblioteca, recarga, 60 trocas de motor no build público ou 90 com `VITE_ENABLE_POCKET=true`, Pocket ausente/presente conforme o build, EPUB corrompido/hostil/grande, URLs blob, CSP, console) e `npm run bench:narration -- --engine kokoro|pocket|webspeech --seconds N --rate R [--library] [--switch]` (1º áudio, faltas de áudio, memória; JSON em `.local/bench/`). Só livros sintéticos (`scripts/lib/synthetic.mjs`).
- `src/lib/platform.ts` detecta recursos (HTTPS, isolamento, Cache Storage, WebGPU, iOS, memória) e gera avisos claros por motor, sem declarar compatibilidade.
- Hospedagem estática na Vercel. Sem servidor, autenticação ou sincronização em nuvem no MVP.
- Validar versões compatíveis das dependências no ambiente; manter lockfile versionado.

Fluxo: arquivo local → validação → metadados e spine → texto sanitizado → segmentos → fila de síntese (Kokoro: blocos de frases → fonemas → tokens → ONNX → PCM → corte do silêncio excedente → WAV → `<audio>`, com buffer adaptativo à frente; ou Web Speech, frase a frase) → controles e persistência.

## 4. MVP — requisitos funcionais
| ID | Requisito | Aceite |
|---|---|---|
| R01 | Importar EPUB por seletor de arquivos | Arquivo válido abre; inválido recebe erro compreensível |
| R02 | Identificar título, autor e capa quando presentes | Metadados ausentes têm fallback |
| R03 | Extrair capítulos na ordem do spine | Texto sem tags, scripts ou menus de navegação indevidos; capítulos vazios ignorados |
| R04 | Play, pause, retomar e parar | Nenhuma fila duplicada; retomada preserva posição lógica. Kokoro: pausa no ponto exato do áudio. Web Speech: retomada recomeça o trecho |
| R05 | Avançar e retroceder | ±15 s, próximo/anterior capítulo, seletor de capítulo e barra navegável por trecho. ±15 s é exato no Kokoro (duração real do áudio) e aproximado por trecho na Web Speech |
| R06 | Velocidade | Oferecer 0,75x, 1x, 1,25x, 1,5x, 1,75x e 2x (máximo 2x, D05); Kokoro: aplicada ao áudio em reprodução (playbackRate com tom preservado), sem nova síntese; trechos novos já são gerados na velocidade escolhida. Web Speech: reinicia o trecho atual |
| R07 | Volume | 0–100%, convertido para 0–1 na API; ao vivo no Kokoro, a partir do próximo trecho na Web Speech; no iOS o volume de mídia é do aparelho (controle desabilitado com aviso) |
| R08 | Selecionar voz | Kokoro: pf_dora, pm_alex, pm_santa (D04). Web Speech: listar vozes do navegador, priorizar idioma do livro e português brasileiro. Seleção de motor e fallback explícitos |
| R09 | Progresso e busca de posição | Barra por caracteres/segmentos, não por duração fictícia; seleção de capítulo e posição |
| R10 | Persistir e retomar | Reabrir livro após recarregar página e voltar ao último segmento salvo |
| R11 | Biblioteca local | Listar, abrir e remover livros; confirmar remoção; não duplicar importações idênticas |
| R12 | Interface responsiva | Controles utilizáveis com toque e teclado; labels acessíveis; estados de erro e carregamento |

### Fora do MVP
Geração de MP3, download de áudio, sincronização entre dispositivos, contas, TTS neural pago, remoção de DRM, leitura garantida em segundo plano/tela bloqueada, instalação PWA, marcações avançadas e compartilhamento de livros. Não implementar antes do aceite do núcleo.

## 5. Motor de narração — ponto crítico
- Criar uma abstração `SpeechEngine` para desacoplar a interface da implementação Web Speech.
- Dividir texto em segmentos curtos, preferencialmente por frases com `Intl.Segmenter` quando disponível; fallback por pontuação e tamanho (≤ 200 caracteres). Evitar segmentos enormes e preservar parágrafos, acentos e ordem. Essa segmentação por frases é a base estável da posição.
- Unidades de narração por motor (`src/lib/text/blocks.ts`): Web Speech fala uma frase por vez; o Pocket TTS fala blocos de até 160 caracteres; o Kokoro fala blocos de frases consecutivas (até 240 caracteres, dentro do parágrafo; uma fala curta terminada em pontuação pode continuar no parágrafo seguinte; títulos sem pontuação ficam isolados). Ao trocar de motor, a posição é convertida pela frase da base (`mapUnitIndex`).
- Falar um segmento por vez. Ao receber `onend`, avançar para o próximo; ao concluir capítulo, avançar para o seguinte. Ao concluir livro, parar.
- Manter cursor estável `(chapterIndex, segmentIndex)`; salvar ao avançar, pausar e mudar posição.
- Estados: idle, loading, ready, playing, paused, ended, error. Tratar callbacks tardios usando identificador de geração; invalidar eventos antigos ao cancelar ou trocar de livro/voz/posição.
- Usar `cancel()` e reiniciar segmento quando necessário; `pause()`/`resume()` podem variar por navegador. Não prometer retomada na palavra exata. Nunca reiniciar automaticamente após erro sem limite.
- Carregar vozes com `getVoices()` e evento `voiceschanged`; tratar lista inicialmente vazia. Iniciar reprodução por gesto explícito do usuário.
- Exibir erro recuperável se síntese indisponível ou interrompida. Não simular reprodução se não houver áudio.
- ±15 s (aprovado na Etapa 2): no Kokoro usa a duração real do áudio gerado e estimativas por caracteres para trechos ainda não gerados; na Web Speech, que não tem timeline, vai para o início do trecho da posição estimada e a interface diz que é aproximado. Tempos não medidos são exibidos com “≈”.
- Testar cedo no Safari do iPhone e Chrome/Edge desktop. Em iOS, reprodução em background, tela bloqueada, volume e velocidade dependem do sistema e da voz. Não contornar restrições com hacks frágeis.

### 5.1 Kokoro (Etapas 1.1 e 2)
- Código em `src/lib/kokoro/`. A geração roda num Web Worker (fonemização + inferência). O áudio é convertido em WAV e toca num único elemento `<audio>` (`mediaElementOutput.ts`): pausa exata, busca, playbackRate com tom preservado, Media Session e melhor chance de tocar em segundo plano. O `KokoroEngine` implementa `SpeechEngine` com capacidades declaradas (`capabilities`).
- O modelo é carregado sob demanda (botão ou primeiro Play), com progresso por etapa e nunca duas vezes; o Play desbloqueia o elemento de áudio de forma síncrona (iOS).
- Fluidez (Etapa 2.1): o Kokoro coloca ~200 ms de silêncio no início e ~300–450 ms no fim de cada áudio; somados, davam ~500–700 ms entre trechos (quase o dobro das pausas naturais). `src/lib/audio/silence.ts` reduz só o excesso para pausas-alvo conforme o fim do texto (40 ms antes; 280 ms após fim de frase, 140 ms após vírgula/travessão, 200 ms sem pontuação), com limiar baixo, margem e fades; nunca acrescenta silêncio nem corta som. Blocos que passam de 510 fonemas (ex.: números por extenso) são divididos no worker e concatenados, nunca truncados.
- Início a frio (play, busca, troca de voz): só começa a tocar quando o áudio pronto cobre com folga (25%) a geração estimada do próximo bloco (espera máxima de 20 s).
- Buffer adaptativo: o Narrator informa os próximos 16 trechos e o motor gera só o necessário para 20–60 s de reprodução à frente (mais quando a carga medida se aproxima do limite), entre 2 e 8 blocos, com teto de ~180 s de áudio em memória (~8,6 MB). Pedidos fora da janela são cancelados. O worker cede ao event loop antes de cada operação, para que os cancelamentos tenham efeito imediato (a inferência WASM bloqueia a thread).
- Carga de geração = tempo gerando ÷ tempo tocando na velocidade atual; acima de 90% (ou com pausas observadas entre trechos) a interface mostra um aviso discreto.
- Presets: `wasm-q8` (padrão, ~88 MB) e `webgpu-fp32` (~310 MB). WebGPU e multithread exigem contexto seguro (HTTPS ou localhost) e isolamento de origem.
- A fonemização precisa seguir o misaki `EspeakG2P` v1.0: espeak-ng `pt-br` com tonicidade, pontuação preservada, E2M para pares ligados, remoção de `^`/`-` e flags de idioma. Qualquer mudança deve manter `phonemize.test.ts` verde.
- **espeak-ng (Etapa 4.1):**
  - Binário e dados em `vendor/espeak-ng/dist/`, gerados por `vendor/espeak-ng/build.sh` a partir de `source/` (tarball oficial `21ac2203` + `jetepub-espeak-ng-21ac2203.patch`).
  - Os dados de português e inglês são idênticos byte a byte aos do pacote 0.3.5 anterior, e o IPA é idêntico em 1.330 frases (`espeakReference.test.ts`, referência em `src/lib/kokoro/__fixtures__/espeak-ipa-ptbr.json`).
  - **Não atualizar o espeak-ng para versões recentes** sem comparar o IPA: o fork atual (espeak-ng de 2026) muda o IPA de 1.318 dessas frases, e o Kokoro foi treinado com os fonemas antigos.
  - Para trocar o binário, atualizar o fonte, o patch e os SHA-256 do `build.sh`/README e rodar `scripts/espeak-ipa-corpus.mjs`.
- Limite de contexto: 510 fonemas por trecho. Os segmentos de até 200 caracteres ficam bem abaixo disso.
- Falhas de carregamento ou geração viram erro visível, com botão "Usar voz do navegador" (fallback). Nunca simular áudio.

### 5.2 Pocket TTS (Etapa 2.2, experimental)
- **Desligado na release pública (D14, Etapa 5).** Ligado só no `npm run dev`, nos testes, na prévia privada da Vercel (D15) e em `VITE_ENABLE_POCKET=true npm run build`. Caminhos para liberar na produção (esclarecimento escrito da Kyutai, parecer jurídico, aceite explícito dos termos antes do download) em PROGRESS, Etapa 5 §7. O `bench:narration -- --engine pocket` exige esse build. Não versionar arquivos da Kyutai.
- Código em `src/lib/pocket/`. `PocketTTSEngine` é um `NeuralEngine` com perfil próprio; worker `pocket.worker.ts`.
- **Modelo:** português da Kyutai v2.0.0 (6 camadas, mesmo hash `169e79c7` do repositório oficial), exportado para ONNX int8 por `KevinAHM/pocket-tts-onnx`, revisão fixa `58a6d00cf13d239b6748cb0769f35c580a8f606c`, pasta `onnx/portuguese/` (~125 MB: `text_conditioner`, `flow_lm_main`, `flow_lm_flow`, `mimi_decoder`, `tokenizer.model`, `bundle.json`). Licenças: pesos CC BY 4.0, código do export Apache-2.0.
- **Vozes:** estados pré-calculados (~6 MB cada) de `kyutai/pocket-tts-without-voice-cloning` (sem login), revisão fixa `e041936c75475d350b405bc870bcf7c22da4e9e6`, `languages/portuguese/embeddings/<voz>.safetensors`. Esse repositório oficial da Kyutai (CC BY 4.0, sem login) também publica os pesos portugueses `169e79c7` usados no export ONNX: é a referência de licenciamento. Gravação de origem de cada voz conforme o código oficial do Pocket TTS (`pocket_tts/utils/utils.py`, commit `046e5cbb`); licenças conforme o README de `kyutai/tts-voices` (revisão `323332d3`). Apenas vozes com licença permissiva documentada: alba (padrão), azelma, eponine, javert, george, peter_yearsley (CC BY 4.0 / CC0), escolhidas por WER com Whisper em texto pt. **Excluídas:** rafael (voz padrão pt da Kyutai: gravação de pessoa real identificável, licença não documentada), cosette e jean (CC BY-NC). Sem clonagem de voz.
- **Não usar** `kyutai/pocket-tts` (repositório com login e aceite de termos) nem os arquivos do Space `KevinAHM/pocket-tts-web` (`ONNX-LICENSE` é CC BY-NC 4.0, em conflito com o card).
- **Texto** (`text.ts`, `numbers.ts`): sem fonemização. NFC; números por extenso em pt-BR (o modelo lê mal algarismos); regras de pontuação da Kyutai para português; travessão vira vírgula; pedaços de até 40 tokens + 8 espaços iniciais (sem eles o modelo engole a primeira palavra e encerra cedo frases curtas); maiúscula inicial e pontuação final; quadros após o EOS = (≤ 4 palavras ? 3 : 1) + 2. Qualquer mudança deve manter `text.test.ts`, `numbers.test.ts` e `sentencepiece.test.ts` verdes (o último compara com os ids oficiais).
- **Geração:** temperatura 0,3 (0,7 inventa palavras), limiar de EOS −4, EOS ignorado nos 6 primeiros quadros, no máximo 600 quadros (48 s) por pedaço; estado da voz reiniciado a cada pedaço; decodificação Mimi em blocos de 12 quadros. Threads: `min(4, núcleos − 1)` com isolamento de origem.
- **Cache dinâmico** (`onnxPatch.ts`, `state.ts`): o grafo declara o KV cache fixo `[2,1,1000,16,64]` × 6 camadas (~49 MB copiados por quadro). O worker reescreve o protobuf em memória para tornar esse eixo simbólico e passa um cache do tamanho do prefixo preenchido (múltiplos de 64, cresce sob demanda); as caches de passagem do encoder do Mimi vão com tamanho zero. Diferença numérica verificada em Python: 2,4e-7 (ruído de ponto flutuante). Ganho de 1,5–3× em Python nativo; no navegador, RTF de 1,10 para 0,49 (a medição anterior teve a CPU parcialmente ocupada).
- **Velocidade:** o modelo não tem parâmetro de velocidade; gera sempre a 1x e a velocidade é aplicada no `<audio>` (playbackRate com tom preservado). Sem corte de silêncio: o modelo já gera ~0 ms no início e 0–270 ms no fim.
- Blocos de até 160 caracteres (menores que os do Kokoro) para reduzir o tempo até o primeiro áudio, porque a geração é autoregressiva quadro a quadro.
- **Aviso de "uso proibido" da Kyutai:** está no README dos dois repositórios usados, nas revisões fixas (não só no repositório com login, como dizia a Etapa 4). Proíbe imitação ou clonagem de voz sem consentimento, desinformação, apresentar áudio gerado como gravação real e conteúdo ilícito. O app cumpre: sem clonagem, só as seis vozes licenciadas, narração rotulada como sintetizada e aviso de uso responsável no painel do Pocket. Os pesos não são distribuídos pelo projeto. Não há incompatibilidade técnica identificada; se o aviso vincula juridicamente ao lado da CC BY 4.0 é questão para avaliação jurídica.
- **Obrigações CC BY 4.0** (ao publicar): creditar Kyutai (modelo e vozes), KevinAHM (export ONNX), os falantes/datasets das vozes (VCTK, alba-mackenna) e indicar as alterações. Cumpridas na Etapa 4 em `THIRD_PARTY_LICENSES.md`, README e rodapé do app. O card da Kyutai traz um aviso de "uso proibido" (sem clonagem/imitação de voz, sem desinformação, sem apresentar áudio gerado como gravação real) no repositório com login, não usado; o app cumpre esse aviso de qualquer forma.
- **Limitações:** modelo v2 (a Kyutai já publicou v3.3/v4 em português, sem export ONNX aberto e sem login); vozes vêm de falantes de inglês (sotaque); a Kyutai não diz se o português é pt-BR ou pt-PT; não testado em iPhone; a 2x a carga fica perto do limite neste PC.

## 6. Modelo local de dados
Banco IndexedDB `epub-player`, versão de esquema `DB_VERSION = 1` (`src/lib/storage/library.ts`; ao mudar stores, incrementar e migrar em `upgrade`). Stores:
```ts
// books (keyPath id): metadados e capa; listar a biblioteca não carrega os EPUBs
type BookRecord = {
  id: string; // SHA-256 (hex) dos bytes do arquivo: deduplicação e verificação de integridade
  title: string; author?: string; language?: string;
  fileName: string; size: number;
  cover?: { data: ArrayBuffer; type: string };
  importedAt: number;
};
// files (keyPath id): { id, data: ArrayBuffer } — o EPUB, gravado na mesma transação do livro
// positions (keyPath bookId):
type ReadingPosition = {
  bookId: string;
  chapterIndex: number; chapterHref?: string;
  sentenceIndex: number;   // frase da segmentação base (nunca o bloco do Kokoro/Pocket)
  sentenceKey?: string;    // impressão digital FNV-1a do texto da frase (não guarda o texto)
  charOffset: number;      // caracteres do início do capítulo até a frase
  segmenterVersion: number;
  audioOffset?: number; unitFirstSentence?: number; // posição no áudio (motores neurais), só reaplicada no mesmo motor e unidade
  engine?: 'kokoro' | 'pocket' | 'webspeech';
  progress: number; finished: boolean; updatedAt: number; // updatedAt = última leitura
};
// meta (keyPath key): { key: 'lastBookId', value }
```
- **Posição estável** (`src/lib/text/position.ts`, `src/lib/player/book.ts`): ao reabrir, a frase é reencontrada por índice + impressão digital, depois pela impressão digital mais próxima, depois por `charOffset`; o capítulo é confirmado pelo `href`. Funciona com outra segmentação (outro navegador/`Intl.Segmenter`, mudança de algoritmo) e entre os três motores. Livro concluído reabre do início. Reabrir nunca inicia a reprodução.
- **Salvamento** (`ReadingSession` + `PositionSaver`): só depois de ouvir ou mudar a posição (abrir não conta como leitura); agrupado (≤ 1 gravação a cada 3 s, sem gravações simultâneas); imediato ao pausar/parar/fim, trocar de livro, ir à biblioteca, aba oculta e `pagehide`; a cada 15 s enquanto toca (posição no áudio).
- **Erros**: `StorageError` (`unavailable`, `quota`, `corrupt`, `unknown`), com transação abortada em falha (nada fica pela metade). Sem IndexedDB, o livro abre e toca, mas não é salvo (aviso). Registros inválidos são ignorados. Abrir confere o SHA-256 dos bytes guardados.
- Armazenamento persistente é pedido (`navigator.storage.persist`) após importar. Não afirmar que os arquivos estarão disponíveis em outro navegador/dispositivo. Limpar dados do navegador apaga biblioteca e progresso (avisado na interface).

## 7. Interface
Visual (Etapa 4): tons neutros (papel/tinta, um detalhe âmbar), serifa do sistema para títulos e trecho, capa em destaque, botão de play grande, ícones SVG próprios (`src/components/icons.tsx`, sem glifos que viram emoji no iOS), modo escuro por `prefers-color-scheme`, favicon `public/favicon.svg`. Nome exibido: JetEpubPlayer. Sem fontes externas nem bibliotecas visuais.
Duas áreas (Etapa 3), alternadas por abas: **Minha biblioteca** (importar, "Continuar ouvindo" o último livro, ordenação por última leitura/título/autor, lista com capa, título, autor, progresso, indicador de concluído, abrir e remover com confirmação, aviso de armazenamento) e **Player** (com mini-controle de play/pausa visível na biblioteca). Sem estética elaborada: título/autor/capa, seletor de capítulo, trecho atual, progresso, anterior/play-pause/próximo, velocidade, volume e voz. Layout mobile-first. Exibir indicação de que a narração é sintetizada, mensagens de erro e aviso sobre tela bloqueada no iOS. Acessibilidade: foco visível, controles rotulados, teclado, contraste e botões com área de toque adequada.

## 8. Segurança, privacidade e direitos autorais
- EPUB é conteúdo não confiável: não executar scripts, não inserir HTML bruto com `dangerouslySetInnerHTML`, não renderizar iframes de conteúdo ativo; extrair somente texto com parser inerte e excluir elementos script/style e conteúdo irrelevante.
- Não carregar recursos externos referenciados no EPUB. Validar extensão, estrutura ZIP/EPUB e impor limites documentados de tamanho/expansão para reduzir risco de ZIP bombs. Revogar object URLs após uso.
- Não enviar livros ao servidor, incluir telemetria ou registrar seu texto em logs. Downloads permitidos: modelo e vozes Kokoro e, desde a Etapa 2.2, o modelo ONNX e as vozes do Pocket TTS (repositórios e revisões fixas em §5.2), do Hugging Face (revisão fixa, sem login, sem enviar dados do livro); qualquer outra origem externa requer aprovação. A síntese pode utilizar serviços do fornecedor do navegador/SO conforme a voz; não prometer processamento integralmente offline. Informar isso na interface e README.
- Limites (`src/lib/epub/validate.ts`, Etapa 4): arquivo ≤ 100 MB, descompactado ≤ 400 MB e ≤ 100× o arquivo, ≤ 10.000 entradas, ≤ 30 milhões de caracteres de texto. Cada entrada é descompactada em streaming e interrompida se passar do tamanho declarado (o JSZip só confere depois de descompactar tudo). OPF/container inválidos são rejeitados antes do EPUB.js (que travaria); abertura com tempo limite de 30 s; XHTML malformado é relido pelo parser HTML inerte (a mensagem de erro do parser nunca é narrada). O EPUB.js roda sem `replacements` (não cria URLs blob nem reescreve CSS). Capa só é aceita se os bytes forem JPEG/PNG/GIF/WebP. Testes em `security.test.ts`.
- Não quebrar DRM. Arquivos protegidos ou incompatíveis recebem erro claro. Não incluir livros do usuário no GitHub nem distribuir material protegido sem autorização.
- Testar com EPUB de domínio público/licença compatível ou fixture sintética criada para o projeto.
- Licença GPL-3.0-or-later (D10). Licenças de dependências e modelos ficam em `THIRD_PARTY_LICENSES.md`.
- O build inclui (lista em `license-files.json`, conferida por `buildLicenses.test.ts`):
  - `LICENSE.txt` e `THIRD_PARTY_LICENSES.md`;
  - as licenças do espeak-ng (`COPYING`, `.APACHE`, `.BSD2`, `.UCD`);
  - o código-fonte correspondente do espeak-ng (tarball, patch, `build.sh`, README) em `/licenses/espeak-ng/`.
- O rodapé tem links para tudo isso.
- `.gitattributes` mantém `LICENSE` e `vendor/espeak-ng/**` sem conversão de fim de linha, por causa dos SHA-256 e do bash.
- Vulnerabilidade do `@xmldom/xmldom` resolvida na Etapa 4 com `overrides` (`^0.8.15`); `npm audit` = 0.
- Não publicar segredos nem arquivos pessoais. O histórico foi limpo na Etapa 4.1 (D12); ao escrever documentação, usar `C:/Users/<usuário>` e `192.168.x.y`, nunca caminhos ou IPs reais.

## 9. Estrutura sugerida
```text
src/
  components/        # player, biblioteca, importação
  hooks/             # estado React e integração
  lib/epub/          # parser e normalização
  lib/speech/        # interface e engine Web Speech
  lib/neural/        # NeuralEngine e protocolo comuns aos motores neurais
  lib/kokoro/        # Kokoro-82M (worker, fonemização)
  lib/pocket/        # Pocket TTS (worker, tokenizador, texto, cache dinâmico)
  lib/audio/         # elemento <audio> compartilhado, corte de silêncio
  lib/player/        # livro preparado, conversão/retomada de posição, sessão de leitura, Media Session
  lib/storage/       # IndexedDB (biblioteca), hash, preferências, salvamento agrupado, armazenamento persistente
  lib/text/          # segmentação e progresso
  types/
vendor/espeak-ng/    # binário espeak-ng + código-fonte correspondente, patch, build.sh, licenças (D11)
  App.tsx
  main.tsx
  styles.css
docs/PROGRESS.md
CLAUDE.md
README.md
.gitignore
```
A estrutura pode ser ajustada se necessário; evitar abstrações desnecessárias.

## 10. Etapas de implementação
1. **Spike técnico:** scaffold, EPUB fixture sintética, extração de dois capítulos, reprodução de alguns segmentos com Web Speech. Executar build. Solicitar ao usuário teste manual no desktop/iPhone assim que acessível. Se não houver áudio, diagnosticar antes de expandir.
2. **Núcleo:** importação real, metadados, normalização, segmentação, player e máquina de estados. Testar navegação e eventos atrasados.
3. **Persistência:** IndexedDB, biblioteca, deduplicação, recuperação de cursor, preferências e remoção. *(Aprovada; commit `e6f0880` após as reescritas de histórico.)*
4. **Segurança, estabilização e acabamento:** auditoria de segurança e licenças, cabeçalhos/CSP, integridade dos modelos, limites de EPUB, scripts de smoke/benchmark, avisos de plataforma, refinamento visual, favicon, README (EN/pt-BR), CONTRIBUTING, CI, roteiro `docs/MOBILE_TESTING.md`. *(Aprovada tecnicamente, condicionada às pendências de publicação.)*
   **4.1 Impedimentos de publicação:** licença GPL-3.0-or-later, espeak-ng recompilado com fonte correspondente, termos do Pocket TTS verificados nas revisões fixas, histórico Git limpo. *(Aprovada; commit `f87009a` após a reescrita da Etapa 5.)*
5. **Publicação:** README com instalação, uso, limitações, privacidade, contribuição e licença aprovada; .gitignore, lockfile, verificação de segredos, build limpo. Preparar instruções GitHub/Vercel; aguardar aprovação para publicar. *(Concluída em 2026-12-17: v0.9.0-beta publicada — repositório público, <https://jetepubplayer.vercel.app> público sem Pocket, prévia privada protegida com os três motores; tag e pré-release em `8538a20`.)*

## 11. Testes mínimos / definição de pronto
- `npm run dev`, `npm run build`, `npm run lint`, `npm run test` (configurar scripts reais, não placeholders).
- Unitários: segmentação, ordem, progresso, cursor nas bordas, identificação de livro, transições e callbacks obsoletos com motor simulado.
- Manual: importar EPUB válido e corrompido; ouvir vários segmentos; pausar/retomar; mudar velocidade/volume/voz; trocar capítulo; recarregar e recuperar posição; apagar livro; finalizar livro; testar em tela pequena.
- Verificar Safari iPhone e Chrome/Edge Windows em dispositivos reais quando disponíveis. Registrar versão e resultado; teste simulado não comprova áudio real.
- Nenhum erro não tratado no console durante fluxo normal; build e testes passam; sem API paga; documentação reproduzível.

## 12. GitHub e Vercel
Repositório público `Samuzordy/JetEpubPlayer` (GitHub; nome do pacote npm `jetepubplayer`); app público em <https://jetepubplayer.vercel.app>. Commits pequenos e descritivos. README em português, com possibilidade de versão em inglês após MVP. Não criar repositório remoto ou deploy sem autorização. Vercel: projeto Vite, comando `npm run build`, diretório `dist`; confirmar configurações e condições vigentes do plano no momento do deploy. Não requer variáveis de ambiente para o MVP. Não usar recursos que gerem custo sem aprovação.

## 13. Primeira tarefa para Claude
Leia este arquivo integralmente. Inspecione o ambiente e informe versões Node/npm/Git e estado do diretório. Inicialize o projeto apenas se estiver vazio, instale dependências mínimas e execute a etapa 1. Crie `docs/PROGRESS.md`, uma fixture EPUB sintética e um teste de extração/segmentação. Implemente uma tela mínima que permita importar EPUB e ouvir segmentos, com play e stop. Execute os comandos de validação disponíveis e informe os resultados reais, limitações e instruções para testar no navegador. Não faça deploy e não implemente a biblioteca antes de validarmos o áudio.

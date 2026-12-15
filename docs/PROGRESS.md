# PROGRESS — EPUB Player (`epub-voice-player`)

Registro contínuo de decisões, alterações, comandos, testes e limitações. Formato: mais recente no topo.

---

## Etapa 1.1 — Kokoro TTS (2026-12-15)

**Status:** implementada e testada automaticamente no Chrome desktop. **Pendente:** validação auditiva sua (qualidade do
português) e teste em iPhone real. **Pendente de decisão:** licença do projeto (espeak-ng é GPL-3.0; ver abaixo).

### Decisões aprovadas registradas
D01–D08 (Kokoro principal, Web Speech fallback, pt-BR prioritário, vozes pf_dora/pm_alex/pm_santa, máx. 2x, processamento
local, open source no GitHub, hospedagem estática Vercel). Ver `CLAUDE.md` §1.1.

### Investigação (o que foi verificado, não suposto)
| Item | Achado |
|---|---|
| `kokoro-js` 1.2.1 (npm, Apache-2.0) | **Não serve para pt-BR.** `generate()` só aceita uma lista fixa de vozes inglesas (rejeita `pf_dora`). A fonemização força espeak `en-us`/`en`, aplica normalização inglesa (números → inglês, "Mr." → "Mister") e troca `r→ɹ`, `x→k`, o que corrompe fonemas do português. |
| `phonemizer` 1.2.1 (npm, usado pelo kokoro-js) | Traz **apenas dados de inglês** do espeak-ng: `phonemize(…, 'pt-br')` → *Invalid language identifier* (testado). |
| Vozes PT | `pf_dora.bin`, `pm_alex.bin`, `pm_santa.bin` existem no repositório ONNX (510×256 float32 = 522.240 bytes cada; conferido). |
| Pipeline oficial (Python) | `kokoro/pipeline.py`: `'pt-br' → 'p'` → `misaki.espeak.EspeakG2P(language='pt-br')`. Código-fonte do `EspeakG2P` conferido: espeak com tonicidade, pontuação preservada, `tie='^'`, `remove-flags`, tabela E2M (`a^ɪ→I`, `a^ʊ→W`, `d^ʒ→ʤ`, `e^ɪ→A`, `o^ʊ→O`, `t^ʃ→ʧ`, `ɔ^ɪ→Y`, …), remoção de `^` e `-` (v1.0). |
| `@echogarden/espeak-ng-emscripten` 0.3.5 (GPL-3.0) | Build WASM com **todas** as línguas (140 vozes, `roa/pt-BR` incluída). Saída pt-BR correta: nasais (`ɐ̃ʊ̃`), t/d palatalizados (`tʃˈi`, `dʒˈi`), r forte `x`/tap `ɾ`, `nh→ɲ`, `l` final vocalizado (`brazˈiʊ`), números lidos em português (`dezoito`). ~51 ms por frase de 143 caracteres. |
| `@piper-plus/g2p` (MIT, G2P por regras, sem espeak) | **Inadequado para o Kokoro:** sem marcas de tonicidade, apaga números ("18h30" sumiu), "de" sem palatalização, "porta" sem `ɔ`, convenções diferentes das do treino (`ʁ`, `ã` pré-composto). |
| Vocabulário do modelo (tokenizer.json) | 115 símbolos e inclui tudo o que o espeak pt-BR emite (incl. til combinante U+0303, `x`, `r`, `ɾ`, `ʁ`, `æ`). Teste automatizado garante 0 símbolos descartados em frases típicas. |
| Modelos ONNX (`onnx-community/Kokoro-82M-v1.0-ONNX`, revisão fixa `1939ad2a…`) | fp32 325,5 MB · fp16 163,2 MB · q8 (`model_quantized`) 92,4 MB · q8f16 86,0 MB · q4 305,2 MB · q4f16 154,6 MB · uint8 177,5 MB. |
| Web Speech/iOS (pesquisa) | WebGPU vem ativado por padrão no Safari 26 (iOS/iPadOS/macOS 26). Relatos públicos indicam que o Safari móvel restringe memória (crash com modelos grandes) e que um projeto relatou espeak WASM travando no iOS Safari. **Nada disso foi verificado em aparelho real.** |

Fontes da pesquisa web: [npm kokoro-js](https://npmjs.com/package/kokoro-js), [Kitten TTS WebGPU README](https://cdn.jsdelivr.net/npm/kitten-tts-webgpu@0.1.1/README.md),
[HN: Kokoro no navegador](https://hn.svelte.dev/item/42973769), [WebGPU no iOS 26](https://appdevelopermagazine.com/webgpu-in-ios-26/),
[gpuweb Implementation Status](https://github.com/gpuweb/gpuweb/wiki/Implementation-Status), [OfflineTTS pf_dora](https://offlinetts.com/voice/pf-dora/)
(que envia o texto pt-BR a um servidor para fonemizar, o que confirma a dificuldade de fazer isso no navegador),
[kokorog2p pt](https://kokorog2p.readthedocs.io/en/latest/api/portuguese.html) (G2P por regras em Python).

### Decisões técnicas
1. **ONNX Runtime Web direto, sem kokoro-js/transformers.js.** O modelo tem só 3 entradas (`input_ids` int64, `style` float32[1,256], `speed` float32[1]) e o tokenizer é caractere→id. Reimplementar ~60 linhas evita a camada inglesa do kokoro-js e o bundle do transformers.js.
2. **Fonemização = espeak-ng pt-br + pós-processamento idêntico ao misaki v1.0** (`phonemize.ts`). O build do Echogarden separa fonemas com `_`; uma unidade com dois caracteres-base equivale a um fonema "ligado" (`tie`), sobre o qual aplicamos a E2M. Pontuação é separada antes e reinserida (como `preserve_punctuation=True`).
3. **Dados do espeak via `getPreloadedPackage`.** O `pre.js` do pacote sobrescreve `locateFile` e buscaria `espeak-ng.data` sem o hash do Vite (no preview isso retornou o `index.html` e gerou "Wrong version of espeak-ng-data"). O worker baixa o arquivo com progresso e cache e o entrega ao módulo.
4. **Web Worker módulo** (`kokoro.worker.ts`): fonemização + inferência fora da thread da UI; fila serial (a sessão ONNX não aceita concorrência); cancelamento de pedidos pendentes.
5. **Web Audio** para tocar o PCM (24 kHz): volume por `GainNode`; `AudioContext` desbloqueado de forma síncrona no clique (iOS); `navigator.audioSession.type = 'playback'` quando existir (Safari 17+, toca com a chave de silêncio).
6. **Pré-geração (prefetch):** o `Narrator` pede ao motor o próximo trecho (inclusive o 1º do próximo capítulo) enquanto o atual toca; cache LRU de 6 trechos. Com RTF < 1, a troca de trecho tem latência de ~1–2 ms.
7. **Presets:** `wasm-q8` (padrão: menor download, funciona sem GPU) e `webgpu-fp32` (fp32 é o recomendado para WebGPU pelo kokoro-js; quantizados no WebGPU não foram testados).
8. **Isolamento de origem (COOP/COEP)** em dev/preview e `vercel.json`: habilita WASM multithread (RTF 1,36 → 0,65). Os downloads do Hugging Face continuam funcionando porque são CORS (verificado).
9. **Cache:** modelo, vozes e dados do espeak ficam na Cache Storage (`kokoro-assets-v1`). Se ela não estiver disponível, o app funciona sem cache.
10. **`npm run dev:https`** (`@vitejs/plugin-basic-ssl`, MIT, certificado autoassinado): sem HTTPS, o acesso pelo IP da rede local **não** é contexto seguro, e aí não há threads, Cache Storage nem WebGPU. Verificado: com HTTPS em `https://192.168.x.y:5174`, `isSecureContext`, `crossOriginIsolated`, `caches` e `navigator.gpu` ficam todos disponíveis.
11. **Interface mínima:** escolha de motor (Kokoro/Web Speech), voz Kokoro (3 vozes), processamento (preset), "Carregar modelo" com barra de progresso por etapa, erro com "Tentar novamente"/"Usar voz do navegador" e painel "Métricas". A velocidade continua fixa em 1x na UI (R06 é da etapa 2); o motor limita a 0,5–2x (D05).
12. **Console limpo:** `ort.env.logLevel='error'` (o ORT emitia avisos esperados de nós atribuídos à CPU no WebGPU).

### Medições reais (Chrome desktop headless, Windows 11, 16 threads lógicas, via Playwright; rede doméstica)
| Métrica | WASM q8 · 1 thread (sem COOP/COEP) | WASM q8 · 4 threads | WebGPU fp32 |
|---|---|---|---|
| Download do modelo (1ª vez) | 88,1 MB em 21,9 s | (cache) | 310,5 MB em 17,8 s |
| Carregamento total 1ª vez | 24,5 s | — | 20,8 s |
| Carregamento com cache | 1,4 s | 1,8 s | 3,1 s |
| Criação da sessão ONNX | 1,6 s | 1,5 s | 2,7 s |
| espeak-ng (download local + init) | 1,05 s (1ª) / 0,12 s | 0,14 s | 0,11 s |
| Fonemização por trecho | 54–80 ms | 54–80 ms | 54–80 ms |
| **RTF médio** (geração ÷ duração do áudio), 10 trechos, 78,6 s de áudio | **1,36** (mais lento que tempo real → pausas) | **0,65** | **0,30–0,36** |
| RTF em texto natural (3 trechos, dev) | — | 0,52–0,55 | — |
| Latência do 1º áudio após Play (modelo em cache) | — | 2,9 s | 4,0 s |
| Latência entre trechos (pré-gerado) | — | 1–2 ms | 1 ms |

Observações: 1) o RTF de 10 trechos inclui os trechos artificiais "palavra1 … palavraN" da fixture (pior caso); 2) a
latência do primeiro trecho escala com o tamanho dele (gera o trecho inteiro antes de tocar); 3) o tamanho do bundle
inicial não mudou (77 kB gzip); os assets do Kokoro só baixam ao usar o motor:
ORT WASM 14,8 MB (3,9 MB gzip) **ou** ORT WebGPU 28,7 MB (7,3 MB gzip), espeak-ng.data 24,0 MB (12,2 MB gzip),
espeak JS 0,77 MB, modelo 88/310 MB.

**Não medido:** Safari/iPhone, Edge, GPU dedicada vs. integrada (o headless reportou adaptador WebGPU, mas não identifiquei
qual), uso de memória.

### Compatibilidade Safari/iPhone (análise; sem teste em aparelho)
- **Contexto seguro obrigatório** para threads/WebGPU/Cache Storage. Em `http://IP:porta` só roda WASM de 1 thread (RTF ≈ 1,4 no desktop; num iPhone provavelmente pior), sem cache. Use `npm run dev:https` ou deploy HTTPS.
- **WebGPU:** iOS 26+ (Safari 26). Em iOS anteriores, só WASM. O preset WebGPU baixa 310 MB, o que é pesado para celular.
- **Memória:** modelo q8 (88 MB) + ORT + buffers. Há risco de o iOS encerrar a aba em aparelhos com pouca RAM. Não verificado.
- **Riscos relatados por terceiros:** espeak WASM travando no Safari iOS. Precisa de teste real.
- **Áudio:** `AudioContext` desbloqueado no toque do Play. A tela bloqueada/segundo plano provavelmente interrompe (Web Audio + worker), assim como no Web Speech.

### Licenças (para publicação open source, D07)
| Componente | Licença | Observação |
|---|---|---|
| Kokoro-82M (pesos) e export ONNX | Apache-2.0 | Permite redistribuição/uso comercial com atribuição. |
| Vozes pf_dora/pm_alex/pm_santa | Apache-2.0 (parte do repositório do modelo) | |
| onnxruntime-web 1.31.1 | MIT | Dependências: MIT/Apache-2.0/BSD-3/ISC. |
| **@echogarden/espeak-ng-emscripten 0.3.5 (espeak-ng)** | **GPL-3.0** | **Única dependência copyleft.** Ela é empacotada no build (worker + .data). |
| epubjs BSD-2 · jszip MIT (dual MIT/GPL, usamos MIT) · pako MIT+Zlib · react MIT | permissivas | |
| @vitejs/plugin-basic-ssl | MIT | Só desenvolvimento. |

Resumo das dependências de produção: 24 MIT, 10 BSD-3, 6 ISC, 3 Apache-2.0, 1 BSD-2, 1 MIT+Zlib, 1 MIT/GPL dual e **1 GPL-3.0**.

**Decisão necessária (sua):** distribuir um app que inclui espeak-ng (GPL-3.0). Opções:
- **(A) Licenciar o projeto como GPL-3.0-or-later.** É a mais simples e segura juridicamente. Todas as outras licenças (MIT, BSD, Apache-2.0) são compatíveis com GPLv3. Continua open source.
- **(B) MIT para o código próprio, com o espeak-ng como componente separado e opcional.** Exige análise jurídica (no navegador, o espeak é carregado no mesmo processo/worker, e a separação como "agregado" é discutível). Não recomendo sem orientação jurídica.
- **(C) Substituir o espeak por um G2P pt-BR permissivo** que reproduza as convenções do espeak (tonicidade, vogais abertas, números). Isso é trabalho de pesquisa considerável, com risco de perda de qualidade. As opções testadas (piper-plus) não atendem.

### Alternativas, caso o Kokoro pt-BR se mostre inviável na validação auditiva ou no iPhone
1. **Manter Web Speech** como motor no iPhone (já funciona) e Kokoro só onde o desempenho for suficiente (detecção por RTF medido no 1º trecho).
2. **Pré-gerar áudio de um capítulo inteiro** antes de tocar (melhora a fluidez com RTF > 1, ao custo de espera e memória).
3. **Enxugar o espeak-ng.data** só para pt (reduz ~12 MB gzip para provavelmente < 1 MB). Exige reempacotar o arquivo de dados do Emscripten.
4. **Modelo q8f16 (86 MB) ou q4** para mobile, depois de validar a qualidade.
Nenhuma alternativa envolve backend ou serviço pago.

### Arquivos criados/alterados
- Novos: `src/lib/kokoro/{config.ts, vocab.json, phonemize.ts, tokenize.ts, espeak.ts, protocol.ts, kokoro.worker.ts, KokoroEngine.ts, webAudioOutput.ts, createKokoroEngine.ts, phonemize.test.ts, KokoroEngine.test.ts}`, `src/components/KokoroPanel.tsx`, `src/types/espeak.d.ts`, `vercel.json`.
- Alterados: `src/lib/speech/SpeechEngine.ts` (`prefetch?` opcional), `src/lib/speech/Narrator.ts` (`setEngine`, pré-geração do próximo trecho), `src/lib/speech/Narrator.test.ts`, `src/App.tsx`, `src/styles.css`, `vite.config.ts` (COOP/COEP, worker ES, `optimizeDeps.exclude`, modo https), `tsconfig.app.json` (`resolveJsonModule`), `package.json`/lock (onnxruntime-web, @echogarden/espeak-ng-emscripten, @vitejs/plugin-basic-ssl), `.gitignore` (`.local/`, `*.wav`), `CLAUDE.md`.
- Nada da etapa 1 foi removido. O motor Web Speech continua funcional (regressão verificada).

### Testes
**Automatizados (`npm run test`): 5 arquivos, 55 testes, todos passando** (32 da etapa 1 + 23 novos):
- `phonemize.test.ts` (11): pós-processamento E2M/separadores/flags; separação de pontuação; **espeak-ng real em pt-BR** (frase completa com fonemas esperados; t/d palatalizados, rr/r inicial, nh, l final; números em português; pontuação preservada; 0 símbolos fora do vocabulário); tokenização com `# PROGRESS — EPUB Player (`epub-voice-player`)

Registro contínuo de decisões, alterações, comandos, testes e limitações. Formato: mais recente no topo.

, truncamento a 510 e seleção do vetor de estilo.
- `KokoroEngine.test.ts` (10, worker/áudio simulados): só as 3 vozes PT; carregamento sob demanda com progresso e desbloqueio síncrono do áudio; carregamento único; reuso do pré-gerado; cancel descarta áudio tardio e cancela a fila do worker; speak novo invalida o anterior; erro de carregamento → estado de erro + nova tentativa; erro de geração repassado; troca de preset reinicia o worker; voz inválida → pf_dora; velocidade limitada a 0,5–2x.
- `Narrator.test.ts` (+2): pré-geração do próximo trecho/capítulo; `setEngine` ignora callbacks do motor antigo e preserva o cursor.
- `npm run lint` sem erros; `npm run build` ok.

**Navegador real automatizado (Chrome headless + Playwright, scripts no scratchpad, fora do projeto):**
- Kokoro WASM e WebGPU: download, progresso, geração, troca de vozes, métricas (tabela acima). Console sem erros.
- Web Speech (regressão): arquivo corrompido → erro; 3 falas em ordem; Parar → "Pronto"; sem erros.
- `npm run dev` (Kokoro WASM): funciona. A primeira execução de teste falhou porque o Vite recarregou a página ao otimizar dependências na primeira visita; a segunda passou.
- HTTPS na LAN (`dev:https`): contexto seguro + isolamento verificados.
- **O headless confirma a geração de PCM não silencioso (picos 0,4–1,0), não a qualidade nem a inteligibilidade do português.**

Amostras geradas (fixture sintética) para escuta, fora do Git: `.local/amostras-kokoro/*.wav`
(`wasm-q8-*` e `webgpu-fp32-*`, vozes pf_dora/pm_alex/pm_santa).

**Manuais:** nenhum realizado ainda.

### Riscos e limitações conhecidos
- O model card do Kokoro ([VOICES.md](https://huggingface.co/hexgrad/Kokoro-82M/blob/main/VOICES.md)) **não dá notas** para as vozes pt-BR e avisa que o suporte a idiomas além do inglês "pode ser ausente ou fraco" (G2P fraco e/ou pouco dado de treino). A qualidade/pronúncia precisa de avaliação auditiva.
- O mesmo documento indica a faixa ideal de 100–200 tokens e **pior qualidade em falas curtas (< 10–20 tokens)**, como títulos ("A chegada"). Possível mitigação (etapa 2): juntar trechos curtos consecutivos para o Kokoro. Não comparei com a saída do pipeline Python oficial (o espeak-ng nativo não está instalado nesta máquina); a equivalência foi conferida lendo o código-fonte do misaki.
- O 1º trecho tem latência proporcional ao seu tamanho (≈ 3–4 s com modelo em cache, neste PC).
- Trocar a velocidade no Kokoro invalida o cache de pré-geração (a velocidade é parâmetro de geração). Relevante na etapa 2.
- Downloads grandes no primeiro uso (≈ 105 MB no preset WASM).
- Cache Storage pode ser removida pelo navegador; nesse caso o download se repete.
- `@echogarden/espeak-ng-emscripten` tem um único mantenedor (risco de manutenção; versão fixada pelo lockfile).

### Como reproduzir
```bash
npm install
npm run test && npm run lint && npm run build
npm run dev          # http://localhost:5173 (desktop; localhost já é contexto seguro)
npm run dev:https    # https://<IP-da-máquina>:5173 para iPhone na mesma rede (aceitar o certificado autoassinado)
```

---

## Etapa 1 — Spike técnico (2026-12-15)

**Status:** implementada; **aguardando validação manual de áudio** pelo responsável (desktop e iPhone).
Não avançar para a etapa 2 antes disso.

### Ambiente inspecionado
| Item | Versão |
|---|---|
| Node | v22.20.0 |
| npm | 11.12.1 |
| Git | 2.51.2.windows.1 |
| SO | Windows 11 Pro |
| Navegadores locais | Chrome e Edge instalados |

Diretório inicial continha apenas `CLAUDE.md`. Observação: a pasta estava dentro de um repositório Git cuja raiz é
`C:/Users/<usuário>` (pasta pessoal). Para isolar o projeto, foi criado um **repositório Git local próprio** na pasta do
projeto (`git init -b main`). Nenhum remoto configurado.

### Dependências (versões instaladas e validadas no ambiente)
- Runtime: `react` 19.3.1, `react-dom` 19.3.1, `epubjs` 0.3.93, `jszip` 3.10.2.
- Dev: `vite` 8.4.4, `@vitejs/plugin-react` 6.3.1, `typescript` 6.0.3 (strict), `vitest` 5.1.2, `jsdom` 29.1.1,
  `eslint` 10.17.0, `typescript-eslint` 8.76.0, `eslint-plugin-react-hooks` 7.1.1, `@eslint/js`, `globals`, `@types/*`.
- Licenças de runtime: React/React DOM MIT; epubjs BSD-2-Clause; JSZip MIT (dupla licença MIT ou GPLv3, usamos MIT).
- `package-lock.json` versionado.

### Decisões
1. **Scaffold manual** (sem `npm create vite`, pois o diretório não estava vazio), com a mesma estrutura do template
   Vite + React + TS.
2. **EPUB.js sem Rendition.** Só usamos `ePub(arrayBuffer)`, metadados, sumário e `section.load()`. Os documentos
   são parseados pelo `DOMParser` nativo, que é inerte: não executa scripts nem carrega recursos externos. O texto é
   extraído por um percorredor próprio (`extractText.ts`), sem `innerHTML` nem `dangerouslySetInnerHTML`.
   A API mostrou-se adequada para extração; não foi necessário propor alternativa.
3. **Vulnerabilidade reportada pelo `npm audit`** (`@xmldom/xmldom` <= 0.8.14, alta, dependência do epubjs 0.3.93).
   Análise: o epubjs só usa xmldom quando `DOMParser`/`XMLSerializer` **não existem** (Node). No navegador e no jsdom
   usa as APIs nativas, então o código vulnerável não é acionado no app. O "fix" sugerido (`epubjs@0.4.2`) é uma versão
   **mais antiga** (2018) com `xmldom` 0.1.x, pior. **Decisão:** manter 0.3.93 e reavaliar antes da publicação
   (opções: `overrides` do npm para xmldom 0.9.x, ou trocar o parser).
4. **Validação antes do EPUB.js** (`validate.ts`): extensão `.epub`; arquivo não vazio; ≤ 100 MB; ZIP legível;
   ≤ 10.000 entradas; soma declarada descompactada ≤ 400 MB **e** ≤ 100× o tamanho compactado (ZIP bomb);
   `META-INF/container.xml` obrigatório; `mimetype` (se presente) = `application/epub+zip`; `rights.xml` ou
   `encryption.xml` com algoritmo que não seja ofuscação de fontes resultam em erro de **DRM**.
   Limitação: o tamanho descompactado vem do diretório central (campo interno do JSZip), que um arquivo malicioso pode
   falsificar. O limite de 100 MB do arquivo reduz o risco, mas não o elimina.
5. **Extração** (`extractText.ts`): ignora `head`, `script`, `style`, `noscript`, `template`, `iframe`, `object`,
   `embed`, `nav`, `svg`, `math`, mídia e formulários, além de elementos `hidden`, `aria-hidden="true"` e
   `epub:type` toc/landmarks/page-list/pagebreak. Parágrafos são delimitados por elementos de bloco; `<br>` vira espaço.
   Itens do spine com `linear="no"` são ignorados e capítulos sem texto são descartados.
   Título do capítulo: sumário (nav/NCX) → primeiro h1–h3 → "Capítulo N". Título do livro: metadado → nome do arquivo.
6. **Segmentação** (`segment.ts`): frases via `Intl.Segmenter` (sentence), com fallback por regex de pontuação.
   Frases > 200 caracteres são quebradas em vírgula/ponto e vírgula/dois-pontos/travessão, depois em espaço.
   Inicialmente 250; **reduzido para 200** após a medição abaixo (~15 s é o limite em que o Chrome pode cortar falas
   de vozes online). `SEGMENTER_VERSION = 1` foi criado para versionar posições salvas na etapa 3.
7. **Motor de narração.** A interface `SpeechEngine` tem a implementação `WebSpeechEngine`, e a fila fica no
   `Narrator` (TS puro, testável):
   - um segmento por vez; avança no `onend`; troca de capítulo; para no fim do livro (`ended`);
   - **geração** incrementada a cada fala/stop/load: callbacks antigos são ignorados (inclusive `onend` disparado
     pelo Safari após `cancel()` e `onerror: interrupted/canceled`);
   - `play()` repetido não duplica a fila; `stop()` mantém o cursor (play recomeça o trecho atual);
   - erro real → estado `error`, sem nova tentativa automática;
   - 3 segmentos seguidos com `onend` sem `onstart` → erro "sem áudio" (evita "pular" o livro em silêncio);
   - "áudio confirmado" só após `onstart`; a UI avisa se o áudio não começar em 6 s (nada de reprodução simulada);
   - referência ao utterance atual mantida (bug de GC do Chrome); `getVoices()` + `voiceschanged` + nova consulta
     a cada 300 ms (até 10 vezes) para o Safari;
   - `play` chama `speechSynthesis.speak()` de forma síncrona no clique (exigência do iOS).
   - Estados implementados nesta etapa: idle, ready, playing, ended, error. `paused` e `loading` (este no nível da UI)
     ficam para a etapa 2.
8. **Seleção de voz incluída como diagnóstico.** Isso antecipa parte do R08: a etapa 1 exige play/stop, mas sem
   escolher a voz não dá para diagnosticar falta de áudio (ex.: nenhuma voz pt-BR). A voz automática prioriza o idioma
   do livro, depois pt-BR, pt, a voz padrão e por fim a primeira da lista. Trocar de voz interrompe a fala atual; a nova voz vale no próximo Play.
9. **Code splitting.** EPUB.js + JSZip são carregados sob demanda ao importar um livro. Bundle inicial: 231 kB
   (73 kB gzip); parser: 445 kB (133 kB gzip).
10. **Fixture sintética** (`src/test/fixtureEpub.ts`, criada para o projeto, sem direitos de terceiros): EPUB 3 com
    nav no spine, script/style no head e no corpo, capítulo vazio, acentos, lista, `<br>` e um parágrafo longo sem
    pontuação. Os testes a geram em memória; `npm run fixture` grava `fixtures/livro-sintetico.epub` (usa o suporte
    nativo a TypeScript do Node ≥ 22.18). `fixtures/corrompido.epub` é texto puro, para testar o erro de arquivo
    inválido. O `.gitignore` bloqueia `*.epub`, exceto essas duas fixtures.

### Arquivos criados
```
.gitignore  index.html  package.json  package-lock.json  eslint.config.js  vite.config.ts
tsconfig.json  tsconfig.app.json  tsconfig.node.json
scripts/build-fixture.ts
fixtures/livro-sintetico.epub  fixtures/corrompido.epub
src/main.tsx  src/App.tsx  src/styles.css
src/lib/epub/errors.ts  validate.ts  extractText.ts  parseEpub.ts  parseEpub.test.ts
src/lib/text/segment.ts  segment.test.ts
src/lib/speech/SpeechEngine.ts  WebSpeechEngine.ts  Narrator.ts  Narrator.test.ts
src/test/fixtureEpub.ts
docs/PROGRESS.md
```

### Comandos
```bash
npm install
npm run dev        # http://localhost:5173
npm run dev:lan    # expõe na rede local (iPhone na mesma Wi-Fi)
npm run build      # tsc -b && vite build
npm run lint
npm run test
npm run fixture    # regenera fixtures/livro-sintetico.epub
```

### Resultados de testes

**Automatizados (executados):**
- `npm run test`: **3 arquivos, 32 testes, todos passando.**
  - `segment.test.ts` (9): frases com e sem `Intl.Segmenter`, ordem, acentos, nada perdido, determinismo, corte
    de trechos longos (vírgula, espaço, palavra gigante).
  - `parseEpub.test.ts` (11, jsdom + EPUB.js real): metadados; ordem do spine; nav e capítulo vazio ignorados;
    títulos via sumário; ausência de script/style/head/sumário no texto; script não executado; segmentos ≤ 200;
    título de fallback; extensão/vazio/tamanho; não-ZIP; sem container.xml; DRM rejeitado; ofuscação de fontes aceita;
    EPUB sem texto.
  - `Narrator.test.ts` (12, motor simulado): fila sequencial até o fim; play repetido sem duplicar; stop preserva o
    cursor e ignora callbacks tardios; troca de livro invalida callbacks; erro sem retry; detecção de "sem áudio";
    confirmação via onstart; motor indisponível; replay após o fim; cursor fora dos limites; `pickVoice`.
- `npm run lint`: sem erros. `npm run build`: sucesso (sem avisos).

**Smoke test em navegador real automatizado (executado, fora do projeto):** Chrome desktop headless (Windows) via
`playwright-core` contra `vite preview`. O script ficou no scratchpad e **não** foi adicionado ao projeto.
- 2 vozes do sistema listadas.
- `corrompido.epub` → "O arquivo não é um EPUB válido (não foi possível abrir como ZIP)…".
- Fixture → título, autor, "2 capítulo(s)", "Capítulo 1: A chegada", "Trecho 1 de 10".
- Play → eventos reais `start`/`end` do motor do Chrome; estado "áudio confirmado"; Parar → "Pronto".
- Livro completo: **16 falas na ordem correta**, troca de capítulo, estado final "Fim do livro" em 161,6 s,
  **0 duplicadas** (mesmo com duplo clique em Play) e **0 erros de console** (após adicionar favicon vazio; antes
  havia um 404 de `/favicon.ico`).
- Medição: com a voz SAPI local, os trechos artificiais "palavra1 … palavraN" de 200–250 caracteres levaram de
  32 a 40 s cada, e o `onend` chegou normalmente (sem travamento).
- **Isso não comprova áudio audível**: o headless confirma eventos do motor, não som saindo do alto-falante.

**Manuais:** nenhum realizado ainda pelo responsável. Pendentes (ver instruções abaixo).

### Instruções para validação manual
1. `npm install` (se necessário) e depois `npm run dev`. Abra http://localhost:5173 no Chrome ou Edge (Windows).
2. "Escolher arquivo EPUB" → `fixtures/corrompido.epub` → deve aparecer um erro compreensível.
3. Importe `fixtures/livro-sintetico.epub` (ou um EPUB sem DRM de domínio público, por exemplo do Projeto Gutenberg).
4. Clique em **Play**: deve haver áudio, o estado deve mudar para "áudio confirmado" e o trecho exibido deve avançar.
5. **Parar** → silêncio imediato; **Play** de novo → recomeça o trecho em que parou.
6. Teste outra voz no seletor e depois Play.
7. **iPhone** (mesma rede Wi-Fi): `npm run dev:lan`, abra no Safari a URL "Network" exibida (nesta máquina, por
   exemplo `http://192.168.x.y:5173`). O Firewall do Windows pode pedir permissão para o Node. Copie o `.epub` para o
   app Arquivos (via AirDrop ou iCloud). Desative o modo silencioso e confira o volume. Repita os passos 2–6.
8. Informe: navegador/versão, se houve áudio, voz usada, se o estado mudou para "áudio confirmado" e qualquer
   mensagem de erro.

### Limitações conhecidas (etapa 1)
- Sem pausa/retomada, próximo/anterior, velocidade/volume na UI, seleção de capítulo, capa, persistência ou
  biblioteca (etapas 2–3, conforme o escopo).
- O livro inteiro é extraído e segmentado ao importar. Livros grandes podem demorar alguns segundos; sem barra de
  progresso.
- A segmentação depende do `Intl.Segmenter` do navegador. Atualizações do motor podem mudar índices de segmento, o que
  deve ser considerado na persistência (etapa 3: `SEGMENTER_VERSION` e/ou offset de caracteres como fallback).
- Abreviações (ex.: "Sr.") podem gerar quebras de frase extras no fallback por regex.
- Nada foi testado ainda no Safari/iOS. No iOS, reprodução com tela bloqueada ou em segundo plano não é garantida.
- O limite de expansão do ZIP confia nos tamanhos declarados (ver decisão 4).

### Próximos passos (após validação do áudio)
Etapa 2: pausa/retomada, trecho anterior/próximo, navegação por capítulo, velocidade e volume, capa e estados
loading/paused na máquina de estados, além de testes de troca rápida de controles.

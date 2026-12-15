# PROGRESS — EPUB Player (`epub-voice-player`)

Registro contínuo de decisões, alterações, comandos, testes e limitações. Formato: mais recente no topo.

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

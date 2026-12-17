# PROGRESS — JetEpubPlayer (`jetepubplayer`)

Registro contínuo de decisões, alterações, comandos, testes e limitações. Formato: mais recente no topo.

---

## Etapa 5 — GitHub, Vercel e lançamento beta v0.9.0-beta (2026-12-17)

**Status:** concluída — v0.9.0-beta lançada publicamente em 2026-12-17 (§8). Base: Etapa 4.1 aprovada (`349c278`, hoje `f87009a` após a reescrita abaixo). Autorizado:
preparar a publicação com repositório **privado** e deploy de acesso restrito. **Não tornar público sem a aprovação
final do responsável.** Nenhuma funcionalidade nova.

### 1. Privacidade e histórico
- **Raiz do Git:** a pasta do projeto (`git rev-parse --show-toplevel`). Sem remotos antes desta etapa.
- **Backup privado (não publicar):** `C:/Users/<usuário>/Documents/Projetinhos/JetEpubPlayer/backups/2026-12-17-antes-etapa5/`,
  com o bundle de todas as refs (`git bundle verify` ok), um `.tar` da pasta com o `.git` e as alterações em andamento,
  e `SHA256SUMS`. Restauração verificada: clone do bundle com `fsck` limpo, 8 commits e a mesma árvore do HEAD
  (`31d35ee7`). O backup ainda contém o e-mail pessoal e o tokenizador; o backup da Etapa 4.1 continua na pasta
  `backups/2026-12-17-antes-limpeza/`.
- **Varredura antes da reescrita** (metadados e todos os blobs de todos os commits): o e-mail pessoal aparecia só como
  autor/committer dos 8 commits; nenhum caminho pessoal, IP local, token (GitHub, Hugging Face, AWS, OpenAI, Slack) ou
  chave privada; nenhum arquivo `.env`, credencial, `.claude` ou `.local`. Arquivos grandes: só o tarball e os dados do
  espeak-ng. EPUBs: só as duas fixtures sintéticas.
- **Reescrita** (`git-filter-repo` numa cópia separada, depois aplicada ao original):
  - `--mailmap`: autor e committer passam a `Samuel Faria <Samuzordy@users.noreply.github.com>` (nome preservado).
  - `--path src/lib/pocket/__fixtures__/pocket-pt-tokenizer.model --invert-paths`: o tokenizador da Kyutai sai de todo
    o histórico (item 3).
  - Verificado commit a commit: mesmas mensagens, nomes e datas; a árvore só difere pela ausência do tokenizador (a
    partir da Etapa 2.2). Depois: 0 ocorrências do e-mail pessoal, 0 objetos do tokenizador, `fsck` ok, reflog
    expirado e `gc --prune=now` (os commits antigos não existem mais no repositório). `user.email` local = noreply.
  - Observação: os commits antigos (Etapas 2.2–4.1) deixam de passar nos testes do tokenizador sem
    `npm run fixtures:fetch` (o arquivo não está mais neles).

| Etapa | Hash (Etapa 4.1) | Hash novo |
|---|---|---|
| 1 | b50b8f3 | 5e2e363 |
| 1.1 | 7117438 | 479bdc9 |
| 2 | 111ba5c | d49450a |
| 2.1 | d477635 | 9bf03be |
| 2.2 | bd77064 | 87f5c0b |
| 3 | 585a222 | e6f0880 |
| 4 | 6bdc7ca | 5602cfe |
| 4.1 | 349c278 | f87009a |

### 2. Versão
- `package.json`: nome `jetepubplayer`, versão `0.9.0-beta`, `repository`/`homepage` `Samuzordy/JetEpubPlayer`.
- Rodapé: "JetEpubPlayer 0.9.0-beta" e link **"Código-fonte desta versão"** para o commit exato do build
  (`src/lib/build.ts`; constantes do Vite a partir de `VERCEL_GIT_COMMIT_SHA`, `GITHUB_SHA` ou do HEAD limpo; com
  alterações não commitadas, o link vai para a página do repositório). Aviso de que a beta não foi testada em iPhone.
- Kokoro padrão, voz do navegador como alternativa (inalterados).

### 3. Pocket TTS — análise e configuração da release
- **Análise do repositório e do histórico:** os pesos ONNX, os estados de voz (`.safetensors`) e o `bundle.json` nunca
  estiveram no repositório (o app os baixa do Hugging Face). **Estava** versionado, desde a Etapa 2.2, o tokenizador
  SentencePiece da Kyutai (`src/lib/pocket/__fixtures__/pocket-pt-tokenizer.model`, 61 KB, CC BY 4.0, mesmo arquivo do
  modelo), usado só nos testes. Como a redistribuição de arquivos da Kyutai não pode ser presumida, ele foi **removido
  do repositório e de todo o histórico** (item 1). `pocket-pt-tokens.json` (ids gerados pela biblioteca oficial para
  frases próprias e de domínio público) não é arquivo da Kyutai e ficou.
- **Testes:** `npm run fixtures:fetch` (`scripts/fetch-test-fixtures.mjs`) baixa o tokenizador da mesma revisão fixa do
  app (`KevinAHM/pocket-tts-onnx@58a6d00`), confere o SHA-256 e grava em `.local/fixtures/` (ignorado). Helper
  `src/lib/pocket/testTokenizer.ts`: sem o arquivo, os testes dependentes são pulados localmente com aviso; com `CI`
  definido, falham. Novo teste: o tokenizador baixado tem o SHA-256 de `POCKET_FILES`. Verificado nos dois cenários
  (sem o arquivo: 9 pulados; com `CI=true` sem o arquivo: falham).
- **Release pública sem Pocket:** `src/lib/features.ts` (`POCKET_ENABLED = DEV || VITE_ENABLE_POCKET === 'true'`). No
  build de produção, o plugin `pocketRelease` (vite.config.ts) troca `PocketTTSEngine.ts` por
  `src/lib/pocket/disabledEngine.ts` (motor indisponível, sem worker); a opção some da interface; as preferências
  salvas com `pocket` caem no Kokoro (lógica existente de `isAvailable`); `POCKET_MODEL_BYTES` marcado `@__PURE__`
  para a lista de arquivos sair do bundle. `npm run check:release` confirma: nenhum `pocket.worker`, URL ou nome de
  arquivo do Pocket no `dist/`. `VITE_ENABLE_POCKET=true npm run build` gera o build completo (conferido: worker
  presente, smoke 20/20 com 90 trocas). O `bench:narration` avisa se pedirem `--engine pocket` num build sem ele.
- **Situação jurídica:** inalterada — a aplicabilidade do aviso de "uso proibido" da Kyutai ao lado da CC BY 4.0
  continua sem avaliação jurídica. Com o motor desligado e sem arquivos da Kyutai no repositório, a release pública
  não distribui nem oferece o Pocket TTS. O código do motor (GPL, do projeto) continua no repositório.

### 4. GitHub
- GitHub CLI 2.108.0 (winget); login do responsável (conta `Samuzordy`, escopos `repo`, `workflow`).
- Repositório **privado** <https://github.com/Samuzordy/JetEpubPlayer>, com descrição e tópicos (epub, text-to-speech,
  tts, kokoro, audiobook, pt-br, portuguese, react, vite, typescript, onnxruntime-web, webassembly, web-speech-api,
  gpl-3); wiki desativada. Enviado só o histórico sanitizado (o primeiro push caiu no envio de ~26 MB; resolvido com
  `http.postBuffer` maior, guardado na configuração local).
- Os commits aparecem associados à conta `Samuzordy` (a API do GitHub devolve o login do autor para o e-mail noreply
  usado).
- **CI** (GitHub Actions, run `50099142090`, commit `8538a20`): ok em 43 s — `npm ci`, audit 0, lint, `fixtures:fetch`
  (tokenizador baixado, SHA-256 conferido), **260/260 testes** (nenhum pulado), build, `check:release --require-commit`
  (Pocket fora do bundle, licenças idênticas, link para `8538a20`).
- Tag anotada `v0.9.0-beta` em `8538a20` (o commit implantado) e **pré-release** no GitHub:
  <https://github.com/Samuzordy/JetEpubPlayer/releases/tag/v0.9.0-beta>.

### 5. Vercel
- **Plano Hobby (gratuito):** pelos Termos de Serviço, só para uso pessoal ou não comercial. Este projeto (gratuito,
  sem receita) se enquadra. Nenhum plano ou complemento pago foi contratado.
- Projeto `jetepubplayer` (framework Vite), vinculado pela CLI (`npx vercel@latest`, 69.4.0). A pasta `.vercel/` e o
  `.env.local` com o token OIDC criado pela CLI ficam fora do Git (regras já existentes; a linha que a CLI acrescentou ao
  `.gitignore` foi desfeita por ser redundante).
- **Incidente: deploy de produção público por engano (2026-12-17, 13:21 → 13:25, horário de Brasília).**
  - Causa: o primeiro deploy usou `vercel build` sem `--target=preview`; o build sai para produção por padrão e o
    `deploy --prebuilt` herdou o target. A Vercel atribuiu o domínio `jetepubplayer.vercel.app`, que a proteção padrão
    ("standard") **não cobre**: respondeu HTTP 200 sem login por cerca de 4 minutos. As URLs geradas continuaram
    protegidas (302).
  - Conteúdo exposto: só o app estático da v0.9.0-beta (Pocket desligado). Nenhum segredo, dado de usuário ou livro. O
    link de código-fonte apontava para o repositório privado.
  - Tentativa de remover o alias: a CLI exige aprovação humana para isso; o trabalho parou e o responsável foi
    consultado. Ele autorizou a remoção, se necessária, mas pediu antes que se tentasse a proteção gratuita.
  - **Resolução:** `vercel project protection enable jetepubplayer --vercel-authentication --deployment-type all`. O
    plano gratuito aceitou: a Vercel Authentication cobre agora **todos** os deployments, inclusive o domínio de
    produção. O alias foi mantido, e o projeto e os deployments foram preservados. Verificado sem login: os cinco
    endereços testados (domínio de produção, alias do time, URL do deploy de produção, `/LICENSE.txt`, `/assets/`)
    respondem 302 para o login da Vercel.
  - Prevenção: deploys de prévia sempre com `vercel build --target=preview` e `vercel deploy --prebuilt`; conferir
    `target preview` no `vercel inspect` e testar sem login. Documentado em CLAUDE.md, README e CONTRIBUTING.
- **Configuração por ambiente (pedido do responsável, D15):**
  - Prévia privada: `VITE_ENABLE_POCKET=true` só no ambiente **Preview** da Vercel (`vercel env add VITE_ENABLE_POCKET
    --environment preview`; conferido com `vercel env ls`: único alvo `preview`).
  - Produção: sem a variável, Pocket desligado.
  - Desenvolvimento local: três motores (inalterado).
- **Deploy de prévia** (commit `8538a20`, árvore limpa): `vercel pull --environment=preview`, `vercel build
  --target=preview`, `check:release --require-commit` com `VITE_ENABLE_POCKET=true` (worker do Pocket presente, licenças,
  link para `8538a20`), saída da Vercel idêntica ao `dist/`, `vercel deploy --prebuilt`. `vercel inspect`: **target
  preview**, Ready.
  - URL privada para validação: entregue ao responsável no relatório (não publicada no repositório; ver
    `npx vercel ls jetepubplayer`). Exige login na Vercel com a conta do projeto.
  - O deployment de produção (`jetepubplayer.vercel.app`, Pocket desligado) continua existindo e protegido.

### 6. Validação
- **Proteção (sem login, `curl`):** prévia, produção, alias do time e URL do deploy de produção → 302 para
  `vercel.com/sso-api`. Nenhum endereço responde sem autenticação.
- **Cabeçalhos:** a configuração implantada (`.vercel/output/config.json`, rota `/(.*)`) tem os 7 cabeçalhos idênticos
  a `security-headers.json` (CSP com `connect-src` só `'self'` e Hugging Face, COOP/COEP, CORP, `nosniff`,
  `no-referrer`, Permissions-Policy).
- **Testes de navegador no HTTPS da Vercel: não executados.** Exigiriam um segredo de bypass da proteção para automação;
  a criação desse segredo foi bloqueada pelo controle de segurança do agente (abriria um acesso que contorna a
  proteção) e fica para decisão do responsável. No lugar, os testes rodaram no **mesmo artefato implantado** (o
  `dist/` do build de prévia, idêntico byte a byte ao `.vercel/output/static`), servido localmente pelo `vite preview`
  com os mesmos cabeçalhos:
  - `smoke` com `VITE_ENABLE_POCKET=true`: **20/20** (CSP, COOP/COEP, `crossOriginIsolated`, biblioteca, importação,
    recarga com retomada do trecho, preferências, Pocket oferecido, 90 trocas entre os três motores, EPUB
    corrompido/hostil/grande/60 MB, blob URLs, remoção com confirmação, sem violações de CSP nem erros).
  - `bench:narration --engine pocket --seconds 60 --voices --switch`: **10/10**. 1º áudio em 12,0 s (com download e
    verificação SHA-256 do modelo em perfil limpo); 20 trechos, 0 faltas de áudio (junção mediana 21 ms, máx. 31 ms);
    página+workers 311 MB; **as seis vozes tocaram** (alba 4,3 s, azelma 9,9 s, eponine 7,7 s, javert 4,6 s, george
    4,0 s, peter_yearsley 4,5 s até o novo áudio); trocas entre os três motores 6/6 narrando (memória ao trocar 7 MB:
    um modelo por vez); 28 respostas do Hugging Face sem erro (os 6 arquivos do modelo Pocket, as 6 vozes, o modelo e a
    voz do Kokoro); sem violações de CSP nem erros no console.
- Local, build público: 260 testes, lint, audit 0, `check:release`, smoke 20/20 (ver acima).
- Pendente: validação manual do responsável no HTTPS da Vercel (desktop e iPhone, roteiro em `docs/MOBILE_TESTING.md`).

### 7. Pocket TTS público — investigação de solução definitiva
- **Situação:** pesos e vozes sob CC BY 4.0, mais um aviso de "uso proibido" da Kyutai no card (sem imitação/clonagem de
  voz sem consentimento, sem desinformação, sem apresentar áudio gerado como gravação real, sem conteúdo ilícito). A
  CC BY 4.0 (§2(a)(5)(B), "No downstream restrictions") impede que *licenciados* acrescentem restrições a quem recebe o
  material; não resolve se o próprio licenciante pode condicionar o uso com um aviso à parte. Derivados no Hugging Face
  divergem (alguns tratam o aviso como parte da licença e o repassam; outros o tratam como pedido). A questão é
  jurídica e não foi resolvida por esta pesquisa.
- **Caminhos, do mais simples ao mais robusto:**
  1. **Esclarecimento por escrito da Kyutai** (issue no repositório `kyutai-labs/pocket-tts` ou contato oficial),
     perguntando: (a) se o aviso é condição da licença ou pedido de uso; (b) se um app web open source pode oferecer o
     modelo publicamente, com o navegador de cada usuário baixando os arquivos do Hugging Face (sem redistribuição
     pelo projeto), com as seis vozes CC BY/CC0, sem clonagem, com narração rotulada como sintetizada e com o aviso
     de uso responsável. Resposta positiva + créditos já existentes = base para habilitar na produção.
  2. **Parecer jurídico** sobre o aviso ao lado da CC BY 4.0 (se a Kyutai não responder ou responder de forma
     ambígua).
  3. **Mitigação técnica, a combinar com 1 ou 2** (mudança de interface, exige aprovação): antes do primeiro download
     do Pocket, mostrar os termos da Kyutai (licença, aviso de uso proibido, créditos) e pedir aceite explícito do
     usuário, como faz o repositório com login da Kyutai; o aceite fica no localStorage. O projeto continua sem
     redistribuir arquivos da Kyutai.
- Não recomendado: espelhar os arquivos em outro host (passaria a redistribuir), usar o repositório com login ou trocar
  de modelo sem necessidade.
- Até a decisão: produção sem Pocket; prévia privada com Pocket para avaliação do responsável.

### 8. Lançamento público (2026-12-17, autorizado pelo responsável)
- **Validação manual do responsável:** desktop e **iPhone 14**, experiência considerada satisfatória para uma primeira
  versão. Versão do iOS, navegador e resultado item a item do roteiro não foram registrados: **não se afirma que todos
  os cenários de `docs/MOBILE_TESTING.md` foram testados.**
- **Conferência antes de abrir o repositório:** 10 commits, todos com `Samuel Faria <Samuzordy@users.noreply.github.com>`;
  nenhuma ocorrência de e-mail pessoal, caminho pessoal, IP local, token (GitHub, Hugging Face, Vercel, AWS, OpenAI,
  Slack) ou chave privada em todos os blobs de todos os commits; nenhum `.env`, `.vercel`, `.local`, `.claude`, ONNX,
  `.safetensors` ou tokenizador da Kyutai no histórico; repositório só com `main`, a tag e a pré-release; nenhum segredo
  no GitHub Actions; o GitHub reconhece a licença como GPL-3.0.
- **GitHub público:** <https://github.com/Samuzordy/JetEpubPlayer> (`gh repo edit --visibility public`). Sem login: página
  do repositório, árvore do commit `8538a20` e release `v0.9.0-beta` respondem 200. Ativado o relato privado de
  vulnerabilidades (gratuito), citado no CONTRIBUTING.
- **Integração Git da Vercel (descoberta nesta etapa):** o projeto ficou conectado ao repositório
  (`vercel project inspect`: `Samuzordy/JetEpubPlayer`), provavelmente pelo `vercel link` (o repositório já tinha o
  remoto). O push do `6c96ac0` gerou um deploy de **produção** compilado na Vercel (`56o9c4jp0`), que assumiu o
  domínio. Enquanto a proteção estava em "all", ele ficou atrás do login. Mantida a integração: produção sai de `main`
  e o link do fonte usa `VERCEL_GIT_COMMIT_SHA`. Regra: só fazer push em `main` com o CI verde.
- **Domínio liberado:** `vercel project protection enable --vercel-authentication --deployment-type standard` (de "all"
  para "standard", gratuito). Sem login: `jetepubplayer.vercel.app` → 200; prévia com Pocket (página, `index.html`,
  `LICENSE.txt`, `assets/pocket.worker-*.js`) → 302 para o login; URLs geradas dos deploys de produção → 302; o worker
  do Pocket não existe na produção (404). **A prévia continua protegida no plano gratuito.**
- **Conteúdo da produção (`6c96ac0`, build da Vercel):** build público local do mesmo commit com `check:release
  --require-commit` ok (Pocket ausente, licenças e fonte do eSpeak NG, link para `6c96ac0`), comparado arquivo a arquivo
  com o servido: **24 de 25 idênticos**; o 25º (`THIRD_PARTY_LICENSES.md`) difere só pelo fim de linha (o servido é
  igual ao blob do Git, LF; a cópia local está em CRLF). Os 7 cabeçalhos servidos são iguais aos de
  `security-headers.json`.
- **Testes no HTTPS público da Vercel** (`BASE_URL=https://jetepubplayer.vercel.app/`, Chrome headless, perfil limpo):
  - `smoke`: **20/20** (CSP, COOP/COEP, `crossOriginIsolated`, biblioteca, importação, retomada após recarga,
    preferências, Pocket ausente, 60 trocas de motor, EPUB corrompido/hostil/grande/60 MB, blob URLs, remoção, sem
    violações de CSP nem erros).
  - `bench:narration --engine kokoro --seconds 90 --voices --switch`: **10/10**. 1º áudio 17,3 s (download e SHA-256
    do modelo); 12 trechos sem faltas de áudio (junção mediana 22 ms, máx. 65 ms); página+workers 449 MB; as três vozes
    tocaram (pf_dora 7,6 s, pm_alex 11,0 s, pm_santa 12,6 s); trocas Kokoro ↔ voz do navegador 4/4 narrando; 8
    respostas do Hugging Face sem erro.
- **Fontes e licenças acessíveis sem login:** `/LICENSE.txt`, `/THIRD_PARTY_LICENSES.md`, as quatro licenças do eSpeak
  NG e o código-fonte correspondente (tarball, patches, `build.sh`, README) em `/licenses/espeak-ng/` → 200; rodapé
  com "Código-fonte desta versão" → árvore do commit no GitHub público (200).
- **Custos:** plano Hobby; nenhum serviço ou complemento pago contratado.
- **Prévia privada atual (Pocket):** a URL fica com o responsável (`npx vercel ls jetepubplayer`); não é publicada no
  repositório. Pushes em outras branches geram novas prévias, também protegidas e com Pocket.

---

## Etapa 4.1 — Resolução dos impedimentos de publicação (2026-12-17)

**Status:** implementada. Base: Etapa 4 aprovada tecnicamente, condicionada a estas pendências. Decisões autorizadas
pelo responsável: GPL-3.0-or-later como licença oficial; limpeza do histórico Git com backup prévio; três motores
preservados; nada de funcionalidades novas. **Nada foi publicado**; nenhum repositório remoto foi criado. Os 252 testes
anteriores foram preservados.

### 1. Licença
- `LICENSE`: texto oficial da GPL-3.0, baixado de gnu.org (SHA-256 `3972dc97…6986`, conferido por teste).
- `package.json`: `"license": "GPL-3.0-or-later"`. READMEs, CONTRIBUTING, THIRD_PARTY_LICENSES, CLAUDE.md (D10) e
  rodapé do app atualizados. As licenças dos componentes de terceiros foram mantidas.
- O build inclui `LICENSE.txt`, `THIRD_PARTY_LICENSES.md` e `licenses/espeak-ng/` (lista em `license-files.json`,
  teste `buildLicenses.test.ts`).
- `.gitattributes` desativa a conversão de fim de linha em `LICENSE` e `vendor/espeak-ng/**` (SHA-256 e bash).

### 2. espeak-ng: procedência e recompilação
- **Procedência do pacote 0.3.5: não comprovável.**
  - O pacote não registra o commit de origem.
  - O branch `fork` do Echogarden foi reescrito (rebase em 2026-07), então os commits originais sumiram dele.
  - As instruções do pacote usam `emsdk latest`, sem versão fixa.
  - O candidato da Etapa 4 (`ae87fc2e`) é um commit do espeak-ng oficial, não do fork, e não corresponde aos dados.
- **O que foi comprovado:**
  - O `espeak-ng.data` do pacote não muda desde 2024-10-17.
  - Os dados compilados do espeak-ng oficial **`21ac2203`** (o master nessa data) são idênticos byte a byte aos do
    pacote em todos os arquivos de português, inglês e fonemas, e em 348 dos 459 no total. O restante são
    dicionários de outras escritas e arquivos da antiga instalação via autotools.
- **Recompilação** (`vendor/espeak-ng/`):
  - Fonte: tarball oficial do espeak-ng `21ac2203`, sem alterações, mais um patch com o porte Emscripten do fork
    Echogarden (commit `9a550bef`). A única adaptação do patch está em `wctype.h`: as macros ficam desativadas só no
    Emscripten, a mesma correção adotada depois pelo espeak-ng oficial em `690ee601`.
  - Ferramentas: emsdk **6.0.3** (a "latest" na data do commit do fork), CMake 3.31.6, Ninja 1.11.1 e Zig 0.14.1
    como compilador nativo, só para compilar os dados.
  - `build.sh` confere o SHA-256 do fonte e do patch e reproduz o `build-emscripten.sh` e o `emscripten/Makefile`.
  - Dois builds limpos geraram `espeak-ng.js` idêntico e dados de português idênticos. Cerca de 10 dicionários de
    outras escritas variam entre execuções; a causa provável é um bug conhecido, corrigido no oficial em `96f0dbfb`,
    posterior ao commit usado.
  - Toolchain e build ficaram em `C:/Users/<usuário>/Documents/Projetinhos/JetEpubPlayer/espeak-build/`, fora do
    repositório. Pode ser apagado; o `build.sh` recria tudo.
- **Validação da fonemização pt-BR:**
  - **IPA idêntico ao do 0.3.5 nas 1.330 frases** do corpus: texto sintético mais casos difíceis (números, dinheiro,
    abreviações, nasais, hífen, estrangeirismos, pontuação).
  - Novo teste `espeakReference.test.ts`, com a referência versionada em
    `src/lib/kokoro/__fixtures__/espeak-ipa-ptbr.json` e o gerador em `scripts/espeak-ipa-corpus.mjs`.
  - O `phonemize.test.ts` continua verde.
- **Alternativa rejeitada:** compilar o HEAD atual do fork (espeak-ng de 2026) mudava o IPA de **1.318 das 1.330
  frases**, porque as regras do português foram reescritas no oficial em 2026-01. Seria regressão no Kokoro, que foi
  treinado com os fonemas antigos.
- **Distribuição (GPL §6(d)):** o fonte, o patch, o `build.sh`, o README de procedência e as quatro licenças
  (COPYING, APACHE, BSD2, UCD) estão no repositório e são servidos pelo app em `/licenses/espeak-ng/`, no mesmo lugar
  que o binário. O pacote npm `@echogarden/espeak-ng-emscripten` foi removido.
- **Kokoro sem regressão:** mesmo IPA e, portanto, mesmos tokens. No navegador: 1º áudio em 19,0 s em perfil limpo,
  25 trechos e 0 faltas em 3 min, 0 violações de CSP.

### 3. Pocket TTS: termos nas revisões fixas
- **Pesos ONNX** (`KevinAHM/pocket-tts-onnx@58a6d00c`, sem login):
  - Card com `license: cc-by-4.0`; "Models: CC BY 4.0 (inherited); Code: Apache 2.0"; `onnx/LICENSE` com o texto
    CC BY 4.0.
- **Distribuição oficial da Kyutai sem clonagem** (`kyutai/pocket-tts-without-voice-cloning@e041936c`, sem login,
  CC BY 4.0):
  - Publica os mesmos pesos portugueses `169e79c7…` de origem do export; o tokenizador é idêntico (`3aa51309…`).
  - É a referência de licenciamento: a própria Kyutai distribui esses pesos abertamente sob CC BY 4.0.
  - As vozes vêm de `languages/portuguese/embeddings/`. A documentação anterior dizia `embeddings/`; o código sempre
    usou o caminho correto.
- **As seis vozes:**
  - Gravação de origem de cada uma pelo código oficial (`kyutai-labs/pocket-tts@046e5cbb`, `utils.py`); licença pelo
    README de `kyutai/tts-voices@323332d3`.
  - alba: `alba-mackenna/casual` (CC BY 4.0).
  - azelma, eponine e george: VCTK p303, p262 e p315 (CC BY 4.0).
  - javert: `voice-donations/Butter` (CC0).
  - peter_yearsley: `voice-zero` (CC0).
- **Correção da Etapa 4:** o aviso de "uso proibido" da Kyutai **está nos dois repositórios usados**, não só no
  repositório com login.
  - O app cumpre o aviso: sem clonagem, só vozes licenciadas e narração rotulada como sintetizada.
  - Novo nesta etapa: créditos e aviso de uso responsável no painel do Pocket.
  - Os pesos não são distribuídos pelo projeto, e o aviso não acrescenta termos ao código GPL.
  - Não foi encontrada incompatibilidade técnica. Se o aviso vincula juridicamente ao lado da CC BY 4.0 fica para
    avaliação jurídica; registrado como ponto de atenção, sem presumir autorização.
- Modelos e vozes não foram trocados.

### 4. Privacidade e histórico Git
- **Raiz Git:** `Jet-epub-player/`, só o projeto.
  - A pasta pessoal tem um `.git` próprio, preexistente, sem commits e sem rastrear o projeto. Não foi alterado.
- **Backup privado** em `C:/Users/<usuário>/Documents/Projetinhos/JetEpubPlayer/backups/2026-12-17-antes-limpeza/`,
  fora do repositório:
  - `jet-epub-player-all.bundle` (todas as refs), `jet-epub-player-worktree-com-git.tar` e `SHA256SUMS`.
  - Verificação: `git bundle verify` ok; clone restaurado com `git fsck --full` sem erros, 7 commits e mesma árvore
    do original. **Não publicar.**
- **Varredura:**
  - Em todos os commits e mensagens: caminho pessoal, IPs privados, e-mails, nome do computador e domínio da empresa.
  - Nas fixtures binárias: o EPUB descompactado, o EPUB corrompido e o `tokenizer.model`.
  - Achados: só `C:/Users/<pasta pessoal>` e um IP da rede local, ambos no `PROGRESS.md` de 6 commits.
- **Limpeza:**
  - `git-filter-repo --replace-text` numa cópia separada, trocando por `C:/Users/<usuário>` e `192.168.x.y`.
  - Conferido commit a commit: só o `PROGRESS.md` mudou; autor, datas e mensagens foram preservados; a árvore final
    ficou idêntica.
  - Aplicado ao repositório original. Depois: reflog expirado, `gc --prune=now`, `ORIG_HEAD`/`FETCH_HEAD`
    removidos, cópia temporária apagada.
  - Os commits antigos não existem mais no repositório; nova varredura: 0 ocorrências.
- **Novos hashes:**

  | Etapa | Antes | Depois |
  |---|---|---|
  | 1 | `c6ef26c` | `b50b8f3` |
  | 1.1 | `5008b40` | `7117438` |
  | 2 | `d650707` | `111ba5c` |
  | 2.1 | `17e2ad8` | `d477635` |
  | 2.2 | `b7e1e45` | `bd77064` |
  | 3 | `987d8bc` | `585a222` |
  | 4 | `9b9c77b` | `6bdc7ca` |

- **Mantido:** o nome e o e-mail do autor nos metadados dos commits (identidade Git, padrão). Trocar para um e-mail
  `noreply` do GitHub antes de publicar é decisão do responsável.
- Os únicos e-mails dentro do `espeak-ng.data` são os dos mantenedores públicos do espeak-ng (conteúdo oficial).

### 5. Validação
- `npm run test` → 29 arquivos, **259 testes**, todos passando (252 anteriores + 5 de licenças/fonte + 2 de IPA de
  referência).
- `npm run lint` limpo; `npx tsc -b` limpo; `npm run build` ok; `npm audit` → 0 vulnerabilidades.
- O `dist/` contém `LICENSE.txt`, `THIRD_PARTY_LICENSES.md`, as licenças do espeak-ng, o tarball do fonte e os
  patches. Tarball, LICENSE e `.data` são idênticos aos do repositório (conferido com `cmp`).
- `npm run smoke` → **19/19 OK**. Inclui CSP, isolamento, recarga, 90 trocas de motor, EPUBs corrompido, hostil,
  grande e de 60 MB, URLs blob e remoção.
- **Três motores no Chrome real**, build de produção com CSP, perfil limpo:

  | Motor | 1º áudio | Faltas de áudio | Memória | CSP / console |
  |---|---|---|---|---|
  | Kokoro 1x, 3 min, com biblioteca | 19,0 s | 0 (25 trechos, junção mediana 23 ms) | 449–451 MB | 0 / 0 |
  | Pocket 1x, 90 s | 17,4 s | 0 (19 trechos, junção mediana 20 ms) | 337 MB | 0 / 0 |
  | Voz do navegador, 60 s | 0,3 s até o início da fala | — | 7 MB | 0 / 0 |
  | Trocas (6, Play após cada uma) | — | 6/6 narrando | 7 MB ao trocar (modelo descarregado); tocando: Kokoro 449, Pocket 100–314, voz do navegador 240 | 0 / 0 |

- O script de benchmark foi ajustado: a voz do navegador não usa `<audio>`, então o 1º áudio é medido pelo status
  "Narrando".
- Ambiente de teste: no Git Bash deste PC o Vitest carrega duas cópias de si mesmo ("failed to find the current
  suite"). Os testes foram rodados pelo PowerShell; o código não tem relação com isso (o CI usa Linux).

### Impedimentos
- **Resolvidos:**
  - Licença do projeto.
  - Código-fonte correspondente do espeak-ng.
  - Documentação de origem e licença das vozes do Pocket.
  - Dados pessoais no histórico.
- **Restantes:**
  1. iPhone/Safari sem teste em aparelho real (roteiro em `docs/MOBILE_TESTING.md`).
  2. Aviso de "uso proibido" da Kyutai: aplicabilidade jurídica ao lado da CC BY 4.0 não avaliada (o app cumpre;
     sem incompatibilidade técnica identificada).
  3. Na publicação (Etapa 5): o app precisa apontar para o fonte do próprio projeto (repositório público no commit
     publicado); decidir o e-mail do autor nos commits; executar o CI no remoto.

### Arquivos
- **Novos:** `LICENSE`, `.gitattributes`, `license-files.json`, `vendor/espeak-ng/` (dist, source, licenses,
  `build.sh`, README), `src/test/buildLicenses.test.ts`, `src/lib/kokoro/espeakReference.test.ts`,
  `src/lib/kokoro/__fixtures__/espeak-ipa-ptbr.json`, `scripts/espeak-ipa-corpus.mjs`,
  `scripts/lib/espeak-casos.txt`.
- **Alterados:** `package.json`/lock (licença, sem o pacote do espeak-ng), `vite.config.ts`, `eslint.config.js`,
  `src/lib/kokoro/espeak.ts`, `kokoro.worker.ts`, `App.tsx` (rodapé e aviso do Pocket),
  `scripts/bench-narration.mjs`, `THIRD_PARTY_LICENSES.md`, READMEs, CONTRIBUTING, CLAUDE.md, este arquivo.
- **Removido:** `src/types/espeak.d.ts`.

---

## Etapa 4 — Segurança, estabilização e acabamento (2026-12-17)

**Status:** implementada. Testes automatizados e verificações em navegador real automatizado (Chrome desktop headless,
este PC: Ryzen 7 5700X, Windows 11, viewport 390×844) executados. **Pendente:** aprovação do responsável e validação em
iPhone real (nenhum teste mobile real foi feito). **Nada foi publicado**; nenhum repositório remoto foi criado.
Base: commit `987d8bc` (Etapa 3 aprovada). Sem novas funcionalidades nem motores. Os 222 testes anteriores foram
preservados sem alteração.

### Segurança
1. **`@xmldom/xmldom`** (via epubjs 0.3.93, que fixa `^0.7.5`):
   - `npm audit` antes: 2 achados. xmldom ≤ 0.8.14 (alta, 15 avisos GHSA: parsing malformado, poluição de protótipo,
     injeção na serialização) e epubjs (moderada, só por depender do xmldom).
   - O "fix" sugerido pelo audit era rebaixar o epubjs para 0.4.2 (versão antiga e diferente). **Não usado.**
   - Solução: `overrides: { "@xmldom/xmldom": "^0.8.15" }` (mesma API, corrigida). `npm audit` depois: **0
     vulnerabilidades**.
   - Exposição real era nula no navegador: o epubjs só usa o xmldom quando `DOMParser`/`XMLSerializer` não existem.
2. **ZIP bombs e EPUB malformado** (`validate.ts`, `parseEpub.ts`):
   - Antes, cada entrada era descompactada inteira e só depois o JSZip conferia o tamanho declarado. Um ZIP forjado
     (20 MB de zeros declarando 1 KB) passava pelos limites.
   - Agora a descompactação é em streaming e para no tamanho declarado.
   - Novo limite: 30 milhões de caracteres de texto.
   - OPF/container inválidos são rejeitados antes do EPUB.js. Antes, um OPF quebrado **travava a abertura para
     sempre**; agora há também um tempo limite de 30 s.
   - XHTML malformado (ex.: `&nbsp;` sem DTD) é relido pelo parser HTML. Antes, a mensagem do parser ("undefined
     entity") **era narrada**.
3. **Scripts/XSS:** o texto já era extraído com `DOMParser` inerte. Confirmado por teste: `<script>`, handlers,
   iframes `javascript:`, `<object>`, SVG com script, formulários e recursos externos não executam, não fazem requisição
   e não são narrados. Metadados com HTML viram texto. A capa só é aceita se os bytes forem JPEG/PNG/GIF/WebP.
4. **Vazamento de URLs blob do EPUB.js:**
   - Sem `replacements: 'none'`, o EPUB.js descompactava todos os recursos em URLs blob e reescrevia o CSS.
   - O `archive.destroy()` dele revoga as chaves em vez das URLs, então elas vazavam a cada livro aberto.
   - Corrigido com `replacements` desativado; teste garante zero `createObjectURL` no parse.
5. **Cabeçalhos** (`security-headers.json` → `vercel.json` e `vite preview`, conferidos por teste):
   - Isolamento: COOP/COEP mantidos; CORP same-origin adicionado.
   - CSP: `script-src 'self' 'wasm-unsafe-eval'`, sem `unsafe-inline`/`unsafe-eval`. `connect-src` só `'self'` e o
     Hugging Face. `base-uri 'self'`, porque o EPUB.js insere `<base>` same-origin; `'none'` gerou violações no smoke.
   - Outros: `nosniff`, `no-referrer` e Permissions-Policy restritiva.
   - Verificado com os três motores tocando: 0 violações.
6. **Integridade dos modelos:**
   - SHA-256 fixo para os 2 modelos e as 3 vozes do Kokoro, e para os 6 arquivos e as 6 vozes do Pocket. Os valores
     são os OID LFS do Hugging Face; o `bundle.json`, sem LFS, foi calculado e conferido pelo SHA-1 do git.
   - `fetchCached` confere ao baixar e ao ler do cache. Uma entrada adulterada é apagada e baixada de novo.
   - Origem: só `huggingface.co` em revisões fixas (já era).
7. **Repositório e histórico:**
   - Varredura de todos os commits: sem chaves ou tokens (padrões AWS, GitHub, HF, OpenAI, Slack, chave privada,
     `password=`, `api_key=`). Binários versionados: só as 2 fixtures sintéticas e o `tokenizer.model` de teste
     (Pocket, CC BY 4.0). Nenhum livro real; `*.epub` segue ignorado.
   - Dados pessoais: o `PROGRESS.md` tinha o caminho da pasta pessoal e o IP da rede local; trocados por
     `C:/Users/<usuário>` e `192.168.x.y`. **Commits antigos ainda contêm esses dois dados.** Limpar exigiria reescrever
     o histórico (destrutivo, não feito). O e-mail do autor aparece nos metadados dos commits (padrão do Git).

### Licenciamento (`THIRD_PARTY_LICENSES.md`, copiado para o build com o `COPYING` do espeak-ng; link no rodapé)
- **Dependências de produção:** 54 pacotes no lockfile, todos MIT, ISC, BSD-2/3, Apache-2.0, Zlib ou MIT-OR-GPL. A
  exceção é o `@echogarden/espeak-ng-emscripten` (GPL-3.0). As dependências de desenvolvimento não são distribuídas;
  entre elas há lightningcss (MPL-2.0) e caniuse-lite (CC BY 4.0).
- **Kokoro:** Apache-2.0 (hexgrad e onnx-community), sem restrições adicionais.
- **Pocket TTS:** pesos CC BY 4.0 (Kyutai); export ONNX CC BY 4.0 e código Apache-2.0 (KevinAHM). Os dois repositórios
  usados não exigem login. Vozes: VCTK p303/p262/p315 e alba-mackenna (CC BY 4.0); voice-donations e voice-zero (CC0).
  - O card da Kyutai traz um aviso de "uso proibido": sem imitação ou clonagem de voz sem consentimento, sem
    desinformação, sem apresentar áudio gerado como gravação real, sem conteúdo ilícito.
  - O aviso aparece como termo de acesso do repositório com login (`kyutai/pocket-tts`), que não é usado.
  - Não está resolvido se o aviso vale para as cópias CC BY 4.0 sem login (questão jurídica em aberto).
  - O app cumpre o aviso de qualquer forma: sem clonagem, só vozes com licença documentada, narração rotulada como
    sintetizada.
  - Os pesos não vão no repositório nem no build: o navegador do usuário os baixa.
  - Atribuição e indicação das alterações estão no `THIRD_PARTY_LICENSES.md`, nos README e no rodapé.
- **Compatibilidade:** a FSF lista MIT, ISC, BSD, Zlib, Apache-2.0 e CC BY 4.0 como compatíveis com a GPLv3 (fonte
  citada no arquivo). Isso não é parecer jurídico.
- **Impedimento: código-fonte correspondente do espeak-ng (GPL-3.0 §6).**
  - O pacote 0.3.5 não registra o commit de origem. O README manda compilar do branch `fork` (móvel) de
    `echogarden-project/espeak-ng`.
  - O commit provável é `ae87fc2ecc830593dc0cd62a6242cdf73c68b357` (último antes da publicação, 2025-08-19), **não
    confirmado**.
  - Antes de publicar: confirmar com o mantenedor, ou recompilar de um commit fixo e arquivar o fonte.
- Licença do projeto: GPL-3.0-or-later continua **recomendada e pendente de confirmação**. Nenhum arquivo `LICENSE` foi
  criado.

### Estabilidade (navegador real automatizado, build de produção com CSP)
- `npm run smoke` (`scripts/smoke.mjs`): **19/19 OK**.
  - CSP, COOP/COEP e `crossOriginIsolated` presentes.
  - Recarregar mantém o trecho e as preferências.
  - 90 trocas de motor mantêm a frase, sem criar URLs blob.
  - EPUB corrompido: erro claro. EPUB hostil: nenhum script executado, nenhuma requisição externa.
  - Livro de 5,8 milhões de caracteres: importado em 1,0 s (heap 38 MB) e reaberto da biblioteca em 1,1 s, com
    verificação do SHA-256.
  - EPUB de 60 MB incompressível: importado em 1,0 s (validação em streaming, SHA-256 e gravação).
  - URLs blob: 46 criadas, 42 revogadas, 4 vivas com 3 livros.
  - Remoção com confirmação. 0 violações de CSP, 0 erros no console.
- `npm run bench:narration` (`scripts/bench-narration.mjs`), perfil limpo (inclui download e verificação SHA-256):

  | Execução | 1º áudio | Trechos | Junção mediana / máx. | Faltas de áudio | Memória (página+workers) |
  |---|---|---|---|---|---|
  | Kokoro 1x, 10 min, navegando na biblioteca a cada 30 s | 19,9 s | 62 | 22 / 41 ms | **0** | 476 → 557–559 MB, estável |
  | Kokoro 2x, 2 min | 15,1 s | 20+ | 25 / 38 ms | **0** | 347 MB |
  | Pocket 1x, 3 min, com biblioteca | 14,6 s | 37+ | 31 / 47 ms | **0** | 347 → 279 MB |

  - Os três com 0 violações de CSP, 0 erros no console e 3 URLs blob vivas o tempo todo.
  - "+" = contagem da versão inicial do script, que só pareava eventos vizinhos; é um mínimo.
  - **Trocas entre os três motores** (6 trocas, com Play após cada uma): 6/6 narrando, sem erro. Memória ao trocar,
    antes do Play: **7 MB**, pois o modelo anterior é descarregado. Tocando: Pocket 124–364 MB, voz do navegador
    240 MB, Kokoro 473 MB. Nunca há dois modelos neurais na memória.
  - Junção medida pelos eventos do `<audio>` (`ended` → `playing`). O silêncio dentro dos áudios não entra; ele foi
    medido na Etapa 2.1.
  - Correção do script durante a etapa: o Chrome dispara `waiting` entre `ended` e `playing`. A primeira versão só
    pareava eventos vizinhos e contou 1 trecho em 10 min (erro de medição, não da narração).
- Revisão de memória: os workers são encerrados no `reset` e só um modelo neural fica carregado (medido: trocar de
  motor libera a memória do modelo). As URLs de capa são revogadas, o vazamento do EPUB.js foi corrigido e os
  listeners são removidos no `stop`. A biblioteca não afetou a fluidez: 0 faltas de áudio navegando nela a cada 30 s.

### Mobile
- `src/lib/platform.ts` detecta HTTPS, isolamento de origem, Cache Storage, WebGPU, WASM/Workers, Web Speech, iOS e
  memória informada. O painel de voz mostra avisos claros por motor: sem HTTPS, sem threads, sem cache (navegação
  privada), WebGPU indisponível, ≤ 2 GB de RAM e iPhone (Kokoro e Pocket "não testados em iPhone real"; Web Speech
  para com a tela bloqueada). A voz do navegador continua como alternativa.
- Ícones SVG no lugar de glifos Unicode (⏮ ⏭ viram emoji colorido no iOS).
- Roteiro de validação em aparelho real: `docs/MOBILE_TESTING.md`. **Nenhuma compatibilidade mobile é declarada.**

### Visual
- Paleta neutra (papel `#f6f4f0`, tinta `#22313f`, detalhe âmbar), serifa do sistema em títulos e no trecho atual.
- Capa maior com sombra; sem capa, um placeholder tipográfico.
- Botão de play de 72 px; ícones SVG próprios; abas em controle segmentado.
- Modo escuro automático (`prefers-color-scheme`).
- Favicon SVG (livro aberto com ondas de som), `theme-color`, título "JetEpubPlayer".
- Sem fontes externas, bibliotecas ou animações novas. Fluxos, rótulos acessíveis e área de toque mantidos.

### Open source
- `README.md` (inglês) e `README.pt-BR.md`: instalação, motores, hardware, limitações, privacidade, segurança, Vercel,
  contribuição e créditos.
- `CONTRIBUTING.md`; `.github/workflows/ci.yml` (Node 22: `npm ci`, audit de produção, lint, test, build; **não
  executado**, pois não há remoto).
- `.gitignore` já cobria `.local/`, `*.epub`, `.env*`, `dist`.

### Arquivos
- **Novos:** `security-headers.json`, `THIRD_PARTY_LICENSES.md`, `README.md`, `README.pt-BR.md`, `CONTRIBUTING.md`,
  `docs/MOBILE_TESTING.md`, `.github/workflows/ci.yml`, `public/favicon.svg`, `src/components/icons.tsx`,
  `src/lib/platform.ts`, `scripts/smoke.mjs`, `scripts/bench-narration.mjs`, `scripts/lib/{browser,synthetic}.mjs`.
- **Testes novos:** `src/lib/epub/security.test.ts` (11), `src/lib/neural/fetchCached.test.ts` (6),
  `src/test/securityHeaders.test.ts` (4), `src/lib/platform.test.ts` (9).
- **Alterados:** `package.json`/lock (override, `playwright-core` dev, scripts), `validate.ts`, `parseEpub.ts`,
  `fetchCached.ts`, configs e workers do Kokoro/Pocket (hashes), `vite.config.ts` (preview com cabeçalhos, cópia das
  licenças), `vercel.json`, `tsconfig.node.json`, `App.tsx`, `PlayerControls.tsx`, `LibraryView.tsx`, `styles.css`,
  `index.html`, `CLAUDE.md`.

### Comandos e resultados
- `npm audit` → 0 vulnerabilidades.
- `npm run test` → 27 arquivos, **252 testes**, todos passando (222 anteriores + 30 novos).
- `npm run lint` → limpo. `npm run build` → ok (aviso do espeak-ng já existente).
- `npm run smoke` e `npm run bench:narration`: resultados acima.

### Limitações e impedimentos para publicar
1. Licença do projeto não confirmada.
2. Código-fonte correspondente do espeak-ng não confirmado (GPL §6).
3. iPhone/Safari não testado em aparelho real.
4. Aviso de "uso proibido" da Kyutai: aplicabilidade às cópias CC BY 4.0 sem login não resolvida (o app já cumpre).
5. O histórico local contém o caminho da pasta pessoal e o IP da rede local em versões antigas do `PROGRESS.md`.
   Reescrever o histórico só com autorização.
6. CI não executado (sem remoto). As capas continuam guardadas no tamanho original.

### Como validar
`npm ci && npm run test && npm run lint && npm run build && npm run smoke`. Depois, `npm run preview` (cabeçalhos de
produção) no Chrome/Edge: importar, ouvir com os três motores, conferir o visual claro e escuro e o link "Licenças e
créditos". No iPhone, seguir `docs/MOBILE_TESTING.md`.

---

## Etapa 3 — Biblioteca pessoal e persistência (2026-12-17)

**Status:** implementada. Testes automatizados e verificação em navegador real automatizado (Chrome desktop headless,
viewport 390×844) executados. **Pendente:** validação manual do responsável (desktop e iPhone). **Nada foi publicado.**
Base: commit `b7e1e45` (Etapa 2.2 aprovada; Pocket TTS aprovado como motor experimental). Os 165 testes anteriores
foram preservados sem alteração. Os três motores continuam disponíveis; Kokoro é o padrão, Pocket TTS é o experimental
e Web Speech é o fallback. O código dos motores e as otimizações de fluidez das Etapas 2.1/2.2 não foram tocados.

### O que foi implementado
| Requisito | Implementação |
|---|---|
| Armazenamento local dos EPUBs | IndexedDB `epub-player` v1: `books` (metadados e capa), `files` (bytes do EPUB, gravados na mesma transação do livro), `positions`, `meta`. Listar não carrega os EPUBs. |
| Duplicatas | id = SHA-256 do arquivo (`crypto.subtle`; fora de contexto seguro, implementação própria com o mesmo resultado). Reimportar o mesmo arquivo abre a cópia guardada, com o progresso, e avisa. |
| Listagem | Capa, título, autor, barra de progresso (%), "✓ Concluído", data da última leitura ou da importação. |
| Abrir sem novo upload | "Abrir" na lista. Abrir confere o SHA-256 dos bytes guardados (integridade). |
| Ordenação | Última leitura, título e autor (`Intl.Collator` pt-BR: acentos, caixa e números; sem autor vai para o fim). A escolha fica nas preferências. |
| Exclusão | "Remover" → confirmação na própria linha ("Remover livro e progresso?" Remover/Cancelar). Remove livro, arquivo, posição e a referência de último livro numa transação. |
| Continuar ouvindo | Cartão no topo da biblioteca com o último livro aberto. Abre no player, na posição salva, **sem tocar**. |
| Concluído | Ao chegar ao fim do livro: progresso 100% e `finished`. O indicador permanece se o livro for ouvido de novo. Livro concluído reabre do início. |

**Salvo automaticamente:** livro atual (`lastBookId`), capítulo (+ `href`), frase da base (índice + impressão digital +
deslocamento em caracteres), posição no áudio (motores neurais), progresso, data da última leitura, motor (na posição e
nas preferências), voz de cada motor, velocidade, volume e ordenação (preferências no localStorage).

### Decisões técnicas
1. **Posição independente da segmentação** (`src/lib/text/position.ts`).
   - A unidade estável é a frase da segmentação base, nunca o bloco do Kokoro (240 caracteres) ou do Pocket (160).
   - Dentro de um bloco, a frase narrada é estimada pela fração do áudio já tocada (proporcional aos caracteres).
   - Ao reabrir, a frase é reencontrada em cascata: índice + impressão digital (FNV-1a do texto normalizado) → impressão digital mais próxima → deslocamento em caracteres. O capítulo é confirmado pelo `href`.
   - Isso cobre mudanças do `Intl.Segmenter` entre navegadores e futuras mudanças de `SEGMENTER_VERSION`, sem perder a posição.
   - A posição no áudio (`audioOffset`) só é reaplicada no mesmo motor, na mesma unidade e com a frase exata; nos outros casos, a retomada começa na unidade que contém a frase.
2. **Troca de motor na sessão** usa a mesma conversão, com uma **âncora**: trocar de motor várias vezes sem ouvir não recua para o início dos blocos maiores. Antes, Web Speech → Kokoro → Web Speech voltava até ~2 frases (comportamento herdado do `mapUnitIndex`, encontrado no teste em navegador).
3. **Salvamento sem interferir na narração** (`PositionSaver`, `ReadingSession`).
   - Agrupado: no máximo uma gravação a cada 3 s, só da posição mais recente, nunca duas simultâneas.
   - Imediato ao pausar, parar, chegar ao fim, trocar de livro, ir à biblioteca, ocultar a aba e em `pagehide`. A cada 15 s enquanto toca, para guardar a posição no áudio.
   - Abrir um livro não conta como leitura: nada é gravado até tocar ou mudar a posição (não altera a ordenação por última leitura).
   - Custo medido (Node, livro sintético de 24 mil frases): **~39 µs** para montar a posição; a gravação é um registro de ~300 bytes numa transação assíncrona do IndexedDB. A lógica fica fora do React (sem renderizações extras).
4. **Falhas** (`StorageError`: `unavailable`, `quota`, `corrupt`, `unknown`).
   - Sem IndexedDB (navegação privada restrita, navegador antigo): o livro abre e toca, com aviso de que não será salvo.
   - Quota excedida ao importar: o livro abre, com aviso "não foi salvo". Ao salvar o progresso: aviso discreto no player, a narração continua e a próxima gravação tenta de novo.
   - **Defeito encontrado pelos testes e corrigido:** uma exceção síncrona em `put` deixava a transação seguir e gravava o livro sem o arquivo. Agora a transação é abortada em qualquer falha.
   - Registros inválidos ou de versões antigas são ignorados (validação de tipo campo a campo) e contados na interface.
   - O esquema tem versão (`DB_VERSION`) e fecha a conexão se outra aba pedir migração.
5. **Armazenamento persistente:** `navigator.storage.persist()` é pedido após a primeira importação (gesto do usuário). A biblioteca mostra se foi concedido e o espaço usado pelo site (inclui os modelos em cache).
6. **Sem áudio armazenado.** Os modelos continuam na Cache Storage de cada motor, sem mudança. Nada de sincronização.
7. **Preferências** (localStorage `epub-player:preferences:v1`): validadas campo a campo (vozes só da lista permitida, D04; velocidade só dos valores oferecidos, D05). A voz do navegador salva que não existir no aparelho vira "Automática", sem apagar a preferência. Se o motor salvo não estiver disponível, volta ao Kokoro ou à voz do navegador.
8. **Interface:** abas "Minha biblioteca" e "Player"; a biblioteca é a tela inicial. Com um livro aberto, a biblioteca mostra um mini-controle de play/pausa (a narração continua ao navegar). Ao reabrir: "Continuando de onde você parou. Toque em Play para ouvir." Os atalhos de teclado valem só no player. Sem dependências visuais novas; só CSS próprio.
9. **Dependências novas:** `idb` 8.0.4 (ISC, ~1 kB, runtime) e `fake-indexeddb` 6.2.9 (Apache-2.0, só testes).

### Arquivos
- **Novos:**
  - `src/lib/storage/`: `library.ts` (IndexedDB, validação, ordenação), `errors.ts`, `hash.ts`, `preferences.ts`, `persistence.ts`, `positionSaver.ts`;
  - `src/lib/text/position.ts`;
  - `src/lib/player/book.ts` (livro preparado, conversão e retomada), `src/lib/player/readingSession.ts`;
  - `src/lib/speech/engines.ts` (tipo `EngineKind`);
  - `src/hooks/useLibrary.ts`, `src/components/LibraryView.tsx`;
  - testes: `hash.test.ts`, `position.test.ts`, `library.test.ts`, `preferences.test.ts`, `positionSaver.test.ts`, `book.test.ts`, `resume.test.ts`, e o dublê `src/test/fakeEngine.ts`.
- **Alterados:**
  - `src/App.tsx` (duas áreas, abrir/importar/remover, persistência, preferências, âncora na troca de motor);
  - `src/lib/speech/Narrator.ts` (só acrescenta `segmentDuration` em `getPosition()`);
  - `src/styles.css`;
  - `package.json`/`package-lock.json`;
  - `CLAUDE.md` (§3, §6, §7, §9, §10).

### Testes
- **Automatizados:** `npm run test` → 23 arquivos, **222 testes**, todos passando (165 anteriores, inalterados, + 57 novos):
  - armazenamento e recuperação byte a byte, listagem sem os arquivos, fechar/reabrir o banco (recarregar);
  - duplicatas (mesmo hash não duplica; arquivo ausente é reposto);
  - exclusão completa, inclusive do último livro; salvamento atrasado após a remoção não recria posição;
  - integridade: arquivo alterado detectado pelo hash, registros e posições inválidos ignorados, posição inválida recusada;
  - falhas no IndexedDB: ausente, erro ao abrir (com nova tentativa), quota ao salvar livro (sem livro pela metade) e progresso, classificação de erros;
  - preferências: ida e volta, valores inválidos, JSON corrompido, storage ausente ou que lança exceção; armazenamento persistente;
  - salvamento agrupado: 49 atualizações em rajada → 1 gravação, `flush`, nunca em paralelo, erro e nova tentativa, `dispose`;
  - SHA-256 próprio igual ao `node:crypto` em bordas de bloco e 100 kB;
  - posição: impressão digital, segmentação diferente, texto alterado, capítulo reordenado, limites, progresso, frase dentro do bloco;
  - troca entre os três motores com a fixture real (todos os pares, ida e volta; âncora; frase dentro do bloco);
  - retomada após recarregamento com IndexedDB e `Narrator`: mesma frase, estado "Pronto" e **nenhuma fala iniciada**; offset do áudio no mesmo motor; Kokoro → voz do navegador → Pocket; abrir sem ouvir não grava; fim → concluído e reabre do início; falha ao salvar não interrompe a narração.
- `npm run lint` limpo. `npm run build` ok (aviso do espeak-ng já existente).
- **Navegador real automatizado** (Chrome desktop headless + Playwright, `vite preview`, perfil novo; script no scratchpad, fora do projeto): **24/24 verificações, em duas execuções**:
  - biblioteca vazia; importar → player sem tocar;
  - preferências (voz do navegador, 1,5x, 40%); mudar capítulo e trecho; Play/Pausa reais com Web Speech;
  - lista com capa, autor e 93%; "Continuar ouvindo";
  - **recarregar** → mesmo capítulo e trecho, "Pronto", motor, velocidade e volume restaurados, aviso de retomada;
  - troca Kokoro/Pocket/voz do navegador mantendo a frase;
  - reimportar não duplica; arquivo corrompido não é salvo; ordenação; aviso de limpeza de dados;
  - banco `epub-player@1` criado;
  - remover pede confirmação, cancelar mantém, remover persiste após recarregar;
  - **0 erros no console**.
  - Layout conferido em captura de 390×844.
- **Não verificado em navegador real:** reprodução com Kokoro/Pocket durante o salvamento (o perfil limpo exigiria baixar os modelos). A fluidez está garantida por construção e pela medição de custo acima, mas a escuta fica para a validação manual.
- **Manuais:** nenhum realizado nesta etapa.

### Limitações
- Os dados ficam só neste navegador e aparelho. Limpar os dados do site apaga biblioteca e progresso, mesmo com armazenamento persistente. O Safari pode apagar dados de sites não usados por 7 dias (ITP), exceto em app instalado na tela inicial (PWA, fora do MVP). **Não testado no iPhone.**
- As capas são guardadas no tamanho original (até 5 MB, limite da Etapa 2) e todas carregam ao listar. Para bibliotecas grandes, convém gerar miniaturas.
- Cada livro ocupa o tamanho do EPUB (até 100 MB pelo limite de validação). A quota depende do navegador.
- Dentro de um bloco do Kokoro/Pocket, a frase salva é estimada pela proporção de caracteres; a retomada em outro motor começa na unidade que contém essa frase.
- Trocar de motor depois de ouvir parte de um bloco usa a posição estimada no áudio (pode recuar ou avançar uma frase).
- A posição é salva na troca de trecho, a cada 15 s e ao pausar ou ocultar a aba. Se o navegador for encerrado à força, perdem-se no máximo ~15 s.
- `pagehide`/`visibilitychange` no iOS são o melhor esforço; não verificado.

### Pendências mantidas (antes da publicação, Etapa 5)
- **Segurança:** `@xmldom/xmldom` ≤ 0.8.14 (alta, via `epubjs`) continua no `npm audit --omit=dev`. Mesma análise das etapas anteriores: não é acionado no navegador. Resolver antes da publicação.
- **Licença:** GPL-3.0-or-later recomendada (espeak-ng), **pendente de confirmação explícita**. Obrigações CC BY 4.0 do Pocket TTS e `THIRD_PARTY_LICENSES` pendentes. `idb` (ISC) é compatível.
- **iPhone/Safari:** nada desta etapa nem das anteriores foi testado em aparelho real (IndexedDB com ArrayBuffer, quota, persistência, ITP, desempenho dos motores).
- **Segundo plano/tela bloqueada:** sem mudança; continua não garantido.

### Como reproduzir
```
npm install
npm run test && npm run lint && npm run build
npm run preview        # http://localhost:4173
npm run dev:https      # iPhone na mesma rede (certificado autoassinado)
```

### Validação manual sugerida
1. **Importar e retomar:** importe um EPUB → toque em Play, ouça alguns trechos com o Kokoro e pause no meio de um trecho → recarregue a página (F5) → "Continuar" → deve estar no mesmo trecho, "Pronto", sem tocar. Play deve retomar do mesmo ponto do áudio.
2. **Fechar o navegador:** repita o passo 1 fechando o navegador inteiro e reabrindo.
3. **Troca de motor:** troque entre Kokoro, Pocket TTS e voz do navegador, parado e tocando. A frase deve se manter. Recarregue com outro motor selecionado: deve retomar na mesma frase.
4. **Preferências:** mude a voz de cada motor, a velocidade e o volume → recarregue → devem estar como deixou.
5. **Biblioteca:** importe 2–3 livros; confira capa, autor e progresso; teste as três ordenações. Reimporte um livro (deve avisar e não duplicar). Remova um livro (deve pedir confirmação). Ouça um livro curto até o fim: deve aparecer "✓ Concluído".
6. **Fluidez:** ouça alguns minutos com o Kokoro a 1x e a 2x e com o Pocket: não deve haver pausas novas em relação à Etapa 2.2.
7. **iPhone (Safari):** passos 1, 4 e 5; também bloqueie a tela durante a narração, volte e confira a posição.

---

## Etapa 2.2 — Integração do Pocket TTS (2026-12-16)

**Status:** implementado como **terceiro motor, experimental e não padrão** (D09). Testes automatizados e medições
em navegador real automatizado (Chrome 158 desktop headless, este PC: Ryzen 7 5700X, Windows 11) executados.
**Pendente:** validação auditiva do responsável, teste em iPhone 14/Safari e no Edge, confirmação da licença.
**Nada foi publicado.** Kokoro e Web Speech continuam disponíveis e sem regressão medida.

### Investigação (verificado, não suposto)
| Pergunta | Resposta |
|---|---|
| Versão estável mais recente | v4.0.1 (2026-10-21). O português entrou na v2.0.0 (2026-04-21), com `portuguese` (6 camadas) e `portuguese_24l`; foi retreinado na v3.3.0 e na v4.0.0. |
| O modelo pt funciona no navegador? | **Sim, verificado.** Não existe build web oficial com português. O modelo pt **v2.0.0** exportado para ONNX int8 (`KevinAHM/pocket-tts-onnx`) roda em ONNX Runtime Web (WASM) neste app. A saída foi conferida com Whisper (transcrição correta de frases literárias, exceto nomes próprios). As implementações web em inglês (wasm-pocket-tts, `justdataplz/pocket-tts-web`, pocket-tts-fast) **não** foram consideradas suporte ao português. |
| pt-BR ou pt-PT? | A Kyutai não informa. O treino usou YODAS (YouTube, sem separação de variante). O sotaque depende da voz de referência; as vozes disponíveis são de falantes de inglês, com sotaque perceptível. |
| Download público sem login | `kyutai/pocket-tts` exige login e aceite de termos (**não usado**). `kyutai/pocket-tts-without-voice-cloning` (vozes) e `KevinAHM/pocket-tts-onnx` (ONNX) são abertos. Revisões fixas em `src/lib/pocket/config.ts`. |
| Modelos quantizados | int8 (export de terceiros, ~125 MB no total). O v4 em português não tem export ONNX aberto. |
| Vercel / COOP/COEP / Safari | Arquivos estáticos do HF com CORS; funciona com o isolamento de origem (COOP/COEP) já configurado, sem bloqueio (verificado no Chrome, `crossOriginIsolated` verdadeiro). Safari/iPhone **não testado**. |

**Licenças, verificadas separadamente:**
- **Código Pocket TTS** (Kyutai): MIT. Não é empacotado; só a lógica foi reimplementada em TypeScript.
- **Pesos** (modelo pt e estados de voz): CC BY 4.0. A cláusula de uso proíbe clonar ou imitar voz sem consentimento e enganar.
- **Export ONNX** (`KevinAHM/pocket-tts-onnx`): modelos CC BY 4.0 (`onnx/LICENSE`), código Apache-2.0.
- **Space `KevinAHM/pocket-tts-web`**: código Apache-2.0, mas o arquivo `onnx/ONNX-LICENSE` é **CC BY-NC 4.0**, em conflito com o card. O `voices.bin` dele **não foi usado**.
- **Vozes** (README de `kyutai/tts-voices`):
  - alba-mackenna e VCTK: CC BY 4.0;
  - voice-zero (LibriVox) e voice-donations: CC0;
  - Expresso (cosette) e EARS (jean): **CC BY-NC**, excluídas;
  - **rafael**, padrão pt da Kyutai: gravada de uma palestra TEDx de pessoa real identificável, licença não documentada. **Excluída.**
- **Tokenizador de teste** (`src/lib/pocket/__fixtures__/`): CC BY 4.0, atribuição no README da pasta.
- **Obrigações ao publicar** (CC BY 4.0): creditar Kyutai, KevinAHM e as fontes das vozes, e indicar as alterações (cache dinâmico no grafo em memória, normalização de texto).

Fontes consultadas:
- github.com/kyutai-labs/pocket-tts (README, releases, código de referência);
- huggingface.co/kyutai/pocket-tts e huggingface.co/kyutai/pocket-tts-without-voice-cloning;
- huggingface.co/kyutai/tts-voices;
- kyutai-labs.github.io/pocket-tts;
- huggingface.co/KevinAHM/pocket-tts-onnx e huggingface.co/spaces/KevinAHM/pocket-tts-web;
- github.com/LaurentMazare/wasm-pocket-tts;
- github.com/ahk-d/pocket-tts-fast (MIT; ideia do cache dinâmico);
- huggingface.co/jean-is/pocket-tts-q8-ONNX e huggingface.co/justdataplz/pocket-tts-web.

### Escolha das vozes (WER com Whisper small, 10 frases literárias pt, temperatura 0,3)
| Voz | WER | Licença | | Voz | WER | Licença |
|---|---|---|---|---|---|---|
| **alba** (padrão) | 7,4% | CC BY 4.0 | | jane | 13,0% | CC BY 4.0 |
| **azelma** | 11,1% | CC BY 4.0 | | vera | 13,9% | CC BY 4.0 |
| **eponine** | 11,1% | CC BY 4.0 | | mary, stuart_bell | 14,8% | CC BY / CC0 |
| **javert** | 11,1% | CC0 | | charles, marius, paul | 15,7% | CC BY / CC0 |
| **george** | 12,0% | CC BY 4.0 | | michael | 16,7% | CC BY 4.0 |
| **peter_yearsley** | 12,0% | CC0 | | anna, bill_boerst, caro_davy | 17,6% | CC BY / CC0 |
| fantine | 12,0% | CC BY 4.0 | | eve | 20,4% | CC BY 4.0 |

Ficaram as seis primeiras (três femininas e três masculinas). fantine empatou com george, mas foi deixada de fora para equilibrar o número de vozes.

### Decisões técnicas
1. **Arquitetura comum aos motores neurais.**
   - `KokoroEngine` foi generalizado em `src/lib/neural/NeuralEngine.ts`, configurado por um `EngineProfile` (vozes, presets, se gera na velocidade escolhida, pós-processamento).
   - Protocolo do worker em `src/lib/neural/protocol.ts`; Cache Storage em `src/lib/neural/fetchCached.ts`.
   - Um único `<audio>` compartilhado (`src/lib/audio/mediaElementOutput.ts`), o que preserva o desbloqueio no iOS e a Media Session.
   - `KokoroEngine` virou um invólucro fino; o comportamento do Kokoro não mudou.
2. **Um modelo neural por vez.** Selecionar Kokoro encerra o worker do Pocket e vice-versa, e o motor descarregado volta a `idle`. O modelo só carrega quando o motor é selecionado e se dá Play ou "Carregar".
3. **Sem fonemização.** O Pocket usa um tokenizador SentencePiece unigram, reimplementado em TypeScript (`sentencepiece.ts`). O teste compara 87 textos com os ids oficiais.
4. **Texto** (`text.ts`, `numbers.ts`), regras próprias medidas no modelo, sem copiar as do Kokoro:
   - **8 espaços à esquerda em cada pedaço.** Sem eles, o modelo engole a primeira palavra e encerra cedo frases curtas (medido com Whisper).
   - **Números por extenso.** "1857" saía como 1557, 2057, 1987, 1877.
   - Regras de pontuação da Kyutai para português; travessão de diálogo removido, travessão interno vira vírgula.
   - Pedaços de até 40 tokens. Quadros extras após o EOS conforme a regra da v4.
   - Temperatura **0,3**: com 0,7, o padrão da v2, o modelo inventa palavras.
5. **Cache dinâmico** (`onnxPatch.ts`, `state.ts`).
   - O grafo fixava o KV cache em 1000 posições × 6 camadas, cerca de 49 MB copiados entre JS e WASM **por quadro** (80 ms de áudio).
   - O worker reescreve o protobuf em memória para tornar esse eixo simbólico e passa só o prefixo preenchido (múltiplos de 64).
   - Verificado em Python: diferença máxima de 2,4e-7, ruído de ponto flutuante.
6. **Velocidade.** O modelo não tem parâmetro de velocidade. Gera sempre a 1x, e a velocidade é aplicada no `<audio>` (tom preservado), sem nova síntese. Funciona até 2x (D05).
7. **Blocos de 160 caracteres.** São menores que os 240 do Kokoro porque a geração é autoregressiva: blocos menores deixam o primeiro áudio chegar antes. A posição continua sendo a frase base (`mapUnitIndex`), também na troca entre os três motores.
8. **Silêncio.**
   - Não usa as pausas-alvo do Kokoro. O modelo quase não tem silêncio inicial (média 10–25 ms) e termina com 0–490 ms (média ~195 ms).
   - Só limita valores atípicos: no máximo 150 ms no início e 500 ms no fim. No teste de 10 min, 1 de 99 trechos começou com 1,05 s de silêncio, o que deu uma junção de 1,33 s; na verificação seguinte de 4 min, a maior junção foi 469 ms.
9. **Threads e decodificação.**
   - `min(4, núcleos − 1)` threads. Medido: 2 threads → RTF 0,67; 4 → 0,49; 8 → 0,50.
   - Mimi decodificado em blocos de 12 quadros. Blocos de 48 deram RTF quase igual, com 507 MB de memória contra ~340.

### Pocket TTS × Kokoro (Chrome 158 headless, este PC, CPU/WASM)
Mesmo texto: *Dom Casmurro*, capítulo "Convivas de boa memoria" (domínio público, usado só localmente). Vozes `alba` e `pf_dora`. O som foi capturado do elemento `<audio>`, não ouvido.

| Métrica | Pocket TTS (wasm int8) | Kokoro (wasm-q8) |
|---|---|---|
| Download do modelo | ~125,5 MB + ~6 MB por voz | ~88 MB + ~12 MB (espeak-ng) |
| Primeira carga, perfil limpo | 9,6 s (download 7,3 s, sessões 1,3 s) | medido na Etapa 1.1 |
| Carga com cache | 1,4–1,6 s | 1,0 s |
| Primeiro áudio, perfil limpo | 15,3 s | — |
| Primeiro áudio, com cache (1x) | 5,5–6,3 s | 5,2 s (Etapa 2.1: 6,4–7,0 s) |
| RTF (geração ÷ duração) | 0,48–0,52 | 0,50 |
| Carga a 1x / 1,5x / 2x | 51% / 76% / **93%** | 50% / ~70% (Etapa 2.1) / — |
| Faltas de áudio | 1x 10 min: **0** · 1,5x 3 min: **0** · 2x 3 min: **1 (298 ms)** | 1x 3 min: 0 |
| Junção entre trechos (média, p90) | 1x: 322 ms (p90 445)¹; 4 min após o ajuste: 298 ms (p90 389, máx. 469) | 334 ms (p90 462) |
| Pausa interna média | 393 ms | 358 ms |
| Memória (página + worker)² | 245–402 MB | 496–585 MB |
| Áudio em memória | ~172 s ≈ 7,9 MB | ~174 s ≈ 8,0 MB |
| Tempo por quadro (80 ms de áudio) | `flow_lm_main` 27,9 ms · flow 1,8 ms · Mimi 10,0 ms | — |

¹ Inclui o trecho atípico de 1,33 s, corrigido depois (item 8).
² `performance.measureUserAgentSpecificMemory`, amostrado a cada 30 s.

- **Leitura:** neste PC, o Pocket tem o mesmo RTF do Kokoro, usa menos memória e baixa ~25 MB a mais.
- **1x e 1,5x:** contínuos e sem faltas.
- **2x:** no limite. A carga fica em 93%, o buffer esvaziou até ~4 s e houve uma falta de 298 ms em 3 min. O aviso de carga alta aparece.
- **iPhone 14:** a CPU é mais lenta e o número de threads, menor; espera-se carga acima de 100% já a 1x. **Não medido.**

### Arquivos
- **Movidos** (`git mv`):
  - `kokoro/protocol.ts` → `neural/protocol.ts`;
  - `kokoro/KokoroEngine.ts` → `neural/NeuralEngine.ts`;
  - `kokoro/mediaElementOutput.ts` → `audio/mediaElementOutput.ts`;
  - `components/KokoroPanel.tsx` → `components/NeuralEnginePanel.tsx`.
- **Novos:**
  - `src/lib/neural/fetchCached.ts`;
  - `src/lib/kokoro/KokoroEngine.ts` (invólucro) e `src/lib/kokoro/protocol.ts` (reexporta);
  - `src/lib/pocket/`: `config.ts`, `sentencepiece.ts`, `numbers.ts`, `text.ts`, `state.ts`, `onnxPatch.ts`, `pocket.worker.ts`, `PocketTTSEngine.ts`, testes e `__fixtures__/`.
- **Alterados:**
  - `src/App.tsx` (terceiro motor, troca liberando o outro, vozes do Pocket);
  - `src/lib/text/blocks.ts`;
  - `src/lib/kokoro/{config,createKokoroEngine,kokoro.worker}.ts`;
  - `CLAUDE.md` (D09, §3, §5, §5.2, §8, §9).

### Testes
- **Automatizados:** `npm run test` → 16 arquivos, **165 testes**, todos passando (118 anteriores + 47 novos):
  - tokenizador contra os ids oficiais (87 textos);
  - números por extenso (inteiros, milhares, decimais, ordinais, porcentagem, zeros à esquerda);
  - normalização e divisão em pedaços (limite de tokens, espaços iniciais, pontuação final);
  - reescrita do protobuf ONNX;
  - estados e safetensors, redimensionamento do cache;
  - motor: vozes permitidas, geração a 1x com velocidade no player, sem pausas-alvo do Kokoro, limite do silêncio atípico, voz desconhecida, `reset` liberando o worker;
  - blocos de 160 e conversão de posição entre os três motores.
- `npm run lint` e `npm run build` limpos.
- **Navegador real automatizado:** as medições acima. O áudio foi capturado do elemento, sem escuta humana.
- **Python (referência):** WER das vozes e efeito dos espaços iniciais, da temperatura e dos números, com Whisper small; equivalência numérica do cache dinâmico.
- **Pendentes:** escuta humana (naturalidade, sotaque, palavras trocadas), iPhone 14/Safari, Edge, 10 min a 1,5x e 2x.

### Limitações
- O modelo usado é o **v2.0.0** em português. A Kyutai já publicou v3.3/v4, que exigiria um export ONNX próprio e hospedá-lo (decisão de publicação) ou o repositório com login.
- **Sotaque:** as vozes vêm de falantes de inglês. Não há voz nativa pt-BR com licença permissiva documentada.
- O modelo ainda troca palavras em ~7–12% (WER do Whisper, que também erra), sobretudo nomes próprios e palavras raras.
- **2x** fica no limite neste PC. No iPhone, até 1x pode não ser contínuo (não medido).
- Primeiro uso: ~131 MB de download. A Cache Storage pode ser limpa pelo navegador.
- Os scripts de medição (Playwright + Python) ficaram fora do repositório.

### Alternativas, se o Pocket não se sustentar no iPhone ou na escuta
1. Manter o Kokoro como padrão e o Pocket como opção para desktop (estado atual).
2. Exportar o v4 em português a partir do repositório sem login e hospedar os ONNX (exige aprovação de publicação e de licença).
3. Testar `portuguese_24l` (melhor qualidade, ~4× mais lento: inviável no iPhone).
4. Experimentar o formato `jean-is/pocket-tts-q8-ONNX` (licença do código não declarada).

### Como reproduzir
```
npm install
npm run test && npm run lint && npm run build
npm run preview   # http://localhost:4173 → motor "Pocket TTS (neural, local · experimental)"
```
Painel "Métricas técnicas": carga, RTF, buffer e tempos por etapa de carregamento.

---

## Etapa 2.1 — Fluidez da narração (2026-12-16)

**Status:** implementada; testes automatizados e medições em navegador real automatizado (Chrome 158 desktop,
headless, neste PC) executados. **Pendente:** validação auditiva humana, teste em iPhone real e confirmação da licença.
**Nada foi publicado.**

### Diagnóstico (antes das mudanças)
Medido com Playwright no Chrome, capturando o **som efetivamente tocado** (`AudioContext` +
`createMediaElementSource`, envelope RMS em janelas de 10 ms, silêncio = RMS < 0,01) e o áudio bruto de cada
trecho na saída do worker. Texto: *Dom Casmurro* (Machado de Assis, Project Gutenberg #55752, domínio público nos
EUA; usado só localmente, fora do repositório), capítulo "Convivas de boa memoria": diálogos com travessão, frases
curtas e parágrafos longos.

| Pergunta | Resposta medida |
|---|---|
| O buffer esvaziava? | **Não.** 0 faltas de áudio em todas as configurações (CPU e GPU; 1x, 1,5x, 2x). Carga 31–64%. |
| O Kokoro usava a segmentação da Web Speech? | **Sim.** Os mesmos segmentos de frase (≤ 200 caracteres): média de 84 caracteres, cerca de 5 s de áudio por trecho. |
| Latência real da troca de trecho | `ended` → `playing` levava 8–10 ms em média (máx. 21 ms). |
| Silêncio do próprio Kokoro | Cerca de 205 ms no início e cerca de 280 ms no fim de cada trecho (p90 de 220/330 ms; o fim chega a 460 ms). |
| A geração era paralela à reprodução? | **Sim.** Worker separado, com 7–10 trechos prontos à frente durante a reprodução. |
| Pausa natural, silêncio do modelo ou espera de processamento? | Pausas de pontuação dentro de um trecho: cerca de 300 ms. Junções entre trechos: **cerca de 494 ms** (p90 562, máx. 720), quase todas vindas do silêncio do modelo (fim + início). Espera de processamento: 0. |
| Por que os testes anteriores davam 15–46 ms? | Mediam apenas o intervalo entre eventos do elemento `<audio>` (fim de um WAV → início do próximo). O silêncio está **dentro** dos WAVs, então só aparece medindo o som. |

Conclusão: a sensação de pausas excessivas vinha do silêncio embutido no começo e no fim de cada áudio, somado a
cada ~5 s por causa dos trechos curtos. Não vinha de falta de buffer.

### Mudanças
1. **Corte do silêncio excedente** (`src/lib/audio/silence.ts`, aplicado no thread principal antes de gerar o WAV).
   - Mantém pausas-alvo conforme o fim do texto: 40 ms no início; no fim, 280 ms após fim de frase (`. ! ? … : ;`), 140 ms após vírgula ou travessão e 200 ms sem pontuação (títulos).
   - Limiar baixo (RMS 0,004 em janelas de 5 ms) e fades de 5 ms. Nunca acrescenta silêncio nem remove som acima do limiar.
2. **Segmentação independente por motor** (`src/lib/text/blocks.ts`).
   - A segmentação por frases continua sendo a base da posição.
   - A Web Speech fala uma frase por vez.
   - O Kokoro fala **blocos de frases consecutivas** de até 240 caracteres, dentro do parágrafo. Uma fala curta (< 80 caracteres) terminada em `. ! ? …` pode continuar no parágrafo seguinte, o que junta diálogos curtos. Títulos sem pontuação ficam isolados.
   - Na troca de motor, a posição é convertida pela frase da base (`mapUnitIndex`). Verificado no Chrome: bloco 3/360 → frase 3/717 → bloco 3/360.
3. **Sem truncamento**: o maior bloco real teve 285 fonemas, abaixo do limite de 510. Se um bloco passar de 510 (por exemplo, números por extenso), o worker o divide, gera as partes e as concatena, em vez de truncar.
4. **Buffer inicial pela capacidade do dispositivo.**
   - No início a frio (play, busca, troca de voz), o primeiro trecho só toca quando sua duração cobre com 25% de folga a geração estimada do próximo bloco, por no máximo 20 s.
   - A estimativa usa a velocidade de geração medida e a duração por caractere do próprio clipe (cerca de 0,06 s, contra o padrão de 0,07, que fazia esperar sem necessidade).
5. **Buffer adaptativo mais enxuto**: 20–60 s à frente (antes 15–60), 2–8 blocos (antes 2–12), teto de cerca de 180 s de áudio em memória (antes 300 s, cerca de 14 MB).
6. **Interface**.
   - Estado de buffering explícito com indicador animado (respeita `prefers-reduced-motion`): "preparando o áudio…" no início e "aguardando áudio (gerando o próximo trecho)…" em uma falta real.
   - As métricas técnicas mostram o silêncio removido e as faltas de áudio da sessão.

### Antes × depois (Chrome 158 headless, este PC; mesmo capítulo e voz `pf_dora`)
"Junção" é o silêncio audível ≥ 150 ms entre o fim de um trecho e o início do seguinte. "Pausa interna" é o silêncio
≥ 150 ms dentro de um trecho, ou seja, pausas naturais de pontuação.

| Config. | Duração | 1º áudio | Caract./trecho | Duração/trecho | Faltas de áudio | Junção média (p90 / máx.) | Pausa interna média | Silêncio total | Carga | Áudio em memória | Heap JS |
|---|---|---|---|---|---|---|---|---|---|---|---|
| CPU 1x antes | 3 min | 6,2 s | 84 | 5,05 s | 0 | 494 ms (562 / 720) | 309 ms | 15,0% | 64% | 196 s ≈ 9,0 MB | 10,0 MB |
| CPU 1x depois | **10 min** | 6,4–7,0 s¹ | 165 | 9,53 s | **0** | **326 ms** (389 / 491) | 345 ms | 11,8% | 75% | 169 s ≈ 7,7 MB | 13,3 MB |
| CPU 1,5x antes | 3 min | 4,7 s | 82 | 3,33 s² | 0 | 379 ms (472 / 539) | 241 ms | 15,4% | 61% | 129 s ≈ 5,9 MB | 8,2 MB |
| CPU 1,5x depois | 3 min | 9,0 s³ | 155 | 6,01 s² | **0** | **272 ms** (360 / 411) | 262 ms | 11,5% | 70% | 175 s ≈ 8,0 MB | 13,6 MB |
| CPU 2x antes | 3 min | 4,5 s | 85 | 3,01 s² | 0 | 342 ms (419 / 486) | 236 ms | 14,4% | 62% | 120 s ≈ 5,5 MB | 10,1 MB |
| CPU 2x depois | 3 min | 4,9 s³ | 155 | 5,31 s² | **0** | **259 ms** (341 / 419) | 235 ms | 10,1% | 64% | 180 s ≈ 8,2 MB | 9,3 MB |
| GPU 1x antes | 2 min | 9,7 s | 83 | 5,02 s | 0 | 491 ms (565 / 709) | 301 ms | 15,5% | 31% | 136 s ≈ 6,2 MB | 9,8 MB |
| GPU 1x depois | 2 min | 7,5 s³ | 165 | 9,44 s | **0** | **358 ms** (450 / 501) | 335 ms | 11,9% | 34% | 148 s ≈ 6,8 MB | 11,4 MB |
| GPU 1,5x depois | 2 min | 6,6 s | — | — | **0** | **286 ms** (371 / 411) | 256 ms | — | 35% | — | 12,8 MB |
| GPU 2x antes | 2 min | 4,9 s | 83 | 2,94 s² | 0 | 346 ms (429 / 488) | 223 ms | 14,4% | 42% | 107 s ≈ 4,9 MB | 11,9 MB |
| GPU 2x depois | 2 min | 4,7 s³ | 162 | 5,55 s² | **0** | **254 ms** (342 / 352) | 227 ms | 10,3% | 39% | 146 s ≈ 6,7 MB | 8,2 MB |

¹ Com a estimativa corrigida do item 4 (duas medições de 2 min: 6,4 s e 7,0 s). A primeira versão da espera inicial,
com 0,07 s/caractere, dava 12,7 s na medição de 10 min.
² Duração do áudio gerado já na velocidade escolhida.
³ Medido antes da correção do item 4, que só reduz esperas. O 1º áudio inclui carregar o modelo do cache, cerca de 2,7 s.

Em todas as execuções "depois": **0 trechos truncados, 0 irregularidades na sequência** (cada trecho narrado é o
seguinte do anterior: nenhum pulado nem repetido), 0 erros no console, troca de trecho em 8–13 ms.

Leitura dos números:
- As junções passaram a ter a duração das pausas naturais de pontuação (antes eram cerca de 60% mais longas), e há metade das junções, porque os blocos são maiores.
- As pausas internas não foram alteradas: o corte só atua nas bordas do áudio.
- Custo: blocos maiores elevam um pouco a carga de geração na CPU (64% → 75% em 1x na medição de 10 min; 63% nas de 2 min), ainda longe do aviso de 90%.
- A memória de áudio fica abaixo do teto de 180 s (cerca de 8,2 MB).

### Arquivos
- Novos: `src/lib/audio/silence.ts` (+ teste), `src/lib/text/blocks.ts` (+ teste).
- Alterados:
  - `src/lib/kokoro/KokoroEngine.ts`: corte, espera inicial, limites;
  - `src/lib/kokoro/kokoro.worker.ts`: divisão acima de 510 fonemas;
  - `src/App.tsx`: unidades por motor, mapeamento na troca, estado de buffering;
  - `src/components/KokoroPanel.tsx`, `src/styles.css`;
  - testes do motor e da fonemização;
  - `CLAUDE.md` (§3, §5, §5.1).

### Testes
- **Automatizados:** `npm run test` → 10 arquivos, **118 testes**, todos passando (100 da Etapa 2 + 18 novos):
  - corte de silêncio: alvos, nunca acrescentar, nunca cortar som, clipe todo silencioso;
  - blocos: limite, parágrafos, falas curtas, títulos, frase longa, mapeamento de ida e volta;
  - fonemização: bloco literário de 240 caracteres abaixo de 510 fonemas;
  - motor: duração após o corte, espera inicial (bloco longo à frente, folga suficiente, trecho pré-gerado, cancelamento durante a espera, estimativa pela fala medida), limites de 8 blocos e 180 s.
- `npm run lint` e `npm run build` limpos.
- **Navegador real automatizado:** as medições acima (Chrome desktop headless; o áudio foi capturado do elemento, não ouvido) e a troca de motor com conversão de posição.
- **Pendentes:** escuta humana (palavras cortadas ou naturalidade das pausas), iPhone/Safari real, Edge.

### Limitações
- Medições feitas em um único PC desktop. Em aparelhos mais lentos (iPhone), a carga é maior. O buffer se adapta e o aviso aparece acima de 90%, mas se o aparelho gerar mais devagar que o tempo real (carga > 100%) haverá pausas por falta de áudio.
- Com blocos maiores, o primeiro áudio de um trecho longo pode demorar um pouco mais em aparelhos lentos (a espera inicial vai até no máximo 20 s).
- "Não cortar palavras" é garantido por construção (o corte só remove trechos abaixo do limiar e mantém margens) e conferido por amostragem automática, mas precisa da escuta humana.
- **Para a Etapa 3:** a posição salva deve ser o índice da **frase base**, não o do bloco do Kokoro, para sobreviver à troca de motor e a mudanças no tamanho dos blocos.
- Os scripts de medição (Playwright) ficaram fora do repositório, porque dependem de um livro baixado localmente.

### Reproduzir
```
npm install
npm run test && npm run lint && npm run build
npm run preview   # http://localhost:4173 (COOP/COEP ativos)
```
Painel "Métricas técnicas": silêncio removido por trecho, carga, buffer, memória e faltas de áudio da sessão.

---

## Etapa 2 — Player completo (2026-12-15)

**Status:** implementada; testes automatizados e testes em navegador real automatizado (Chrome desktop headless)
executados. **Pendente:** teste manual auditivo dos controles, teste em iPhone real e confirmação da licença.
**Nada foi publicado.**

### Funcionalidades implementadas
| Controle | Kokoro (principal) | Web Speech (fallback) |
|---|---|---|
| Play/pausa | Pausa no ponto exato do áudio; retomar continua do mesmo ponto, sem nova síntese | Pausar cancela a fala; retomar **recomeça o trecho** (pause/resume nativos são instáveis entre navegadores) |
| Parar | Para e mantém o cursor no trecho | Igual |
| ±15 s | Busca real no áudio do trecho; atravessa trechos/capítulos pela linha do tempo (durações reais + estimativa por caracteres) | **Aproximado:** vai ao início do trecho que contém a posição estimada (sem timeline na API); a interface diz "aproximado, por trecho" |
| Capítulo anterior/próximo, seletor, barra | Barra navegável por trecho (aplica 300 ms após parar de arrastar, para não gerar áudio de cada trecho intermediário) | Igual |
| Velocidade 0,75–2x | Ao vivo no áudio em reprodução (`playbackRate` com `preservesPitch`), sem nova síntese; trechos novos são gerados já na velocidade escolhida | Reinicia o trecho atual com a nova velocidade |
| Volume 0–100% | Ao vivo. No iOS, o volume de elementos de mídia é somente leitura: o controle é desabilitado com aviso ("use os botões de volume") | Vale a partir do próximo trecho; alguns sistemas ignoram |
| Voz/motor | Trocar a voz tocando reinicia o trecho atual com a nova voz; a pré-geração da voz antiga é cancelada | Igual |
| Tempo | Decorrido e duração do capítulo, progresso e tempo restante do livro na velocidade atual. Valores não medidos aparecem com "≈" | Durações aprendidas do tempo de fala × velocidade |
| Media Session | Título (capítulo), autor, livro, capa; play/pausa/parar/±15 s/capítulos pela central de mídia, fones e tela bloqueada | Sem efeito: a Web Speech não é mídia para o sistema |

Também: capa do livro (JPEG/PNG/GIF/WebP até 5 MB, SVG recusada; sem capa → marcador), título/autor, capítulo atual,
trecho em reprodução, estados (pronto, carregando modelo com %, gerando áudio, narrando, pausado, fim, erro), aviso
discreto quando o dispositivo não acompanha a velocidade, painel "Métricas técnicas" recolhido (geração, RTF, carga,
buffer, memória), atalhos de teclado (Espaço = play/pausa, ←/→ = ∓15 s fora de campos) e layout mobile-first com
botões de 48–68 px.

### Decisões técnicas
1. **Saída do Kokoro trocada de Web Audio para um único elemento `<audio>`** com WAV 16 bits em memória (object URL,
   revogada a cada troca). Motivos: pausa e busca exatas, velocidade com tom preservado sem nova síntese, integração com
   a Media Session e mais chance de tocar em segundo plano no iOS. Um único elemento é desbloqueado no primeiro gesto
   (play de um WAV silencioso) e reutilizado, o que evita bloqueios de autoplay nos trechos seguintes. `webAudioOutput.ts`
   foi removido.
2. **Velocidade híbrida:** o trecho é gerado na velocidade atual (parâmetro `speed` do modelo, prosódia nativa) e o
   player compensa a diferença (`playbackRate = velocidade ÷ velocidade de geração`). O cache passou a ser por
   `voz|texto` (qualquer velocidade serve), então mudar a velocidade nunca invalida o buffer. Medido: o custo de geração é
   proporcional à duração do áudio gerado (RTF ~0,33 no WebGPU tanto a 1x quanto a 1,5x), logo gerar a 2x custa cerca de
   metade por segundo de conteúdo.
3. **Buffer adaptativo** (`KokoroEngine.prefetch`): alvo de 15 s de reprodução à frente, ampliado até 60 s conforme a
   carga medida (`15 / (1 − carga)`); mínimo de 2 e máximo de 12 trechos; teto de 300 s de áudio em memória
   (~14 MB) e 40 entradas, com descarte LRU fora da janela. Nunca gera o livro inteiro. Pedidos pendentes fora da
   nova janela são cancelados no worker.
4. **Correção de cancelamento no worker:** a inferência WASM bloqueia a thread do worker e a fila avançava por
   microtarefas, então as mensagens `cancel` só eram lidas quando a fila esvaziava. Medido antes da correção: 11 trechos
   obsoletos gerados (~30 s de CPU) após uma troca de voz, e 40 s sem áudio. Agora o worker cede ao event loop
   (`setTimeout 0`) antes de cada operação; só o trecho que já está em inferência termina.
5. **`SpeechEngine` com capacidades declaradas** (`exactPause`, `liveRate`, `liveVolume`, `seekWithinSegment`) e métodos
   opcionais (`pause`, `resume`, `setRate`, `setVolume`, `getPosition`, `seekTo`, `releaseBuffer`). O `Narrator`
   decide o comportamento a partir delas; a interface só oferece o que existe.
6. **Narrator:** novo estado `paused`, `buffering`, contagem de falhas de buffer (`underruns`: espera > 400 ms entre
   trechos), `seek`, `skip`, capítulos, `setRate`/`setVolume`/`setVoice` e `onInterrupt` (pausa do sistema, como uma
   ligação, vira "Pausado"). Toda mudança de posição/voz/livro invalida a geração e cancela o motor: áudio antigo nunca
   toca depois de uma mudança. Erro de autoplay (`NotAllowedError`) vira "Toque em Play para continuar".
7. **Linha do tempo** (`src/lib/text/timeline.ts`): durações reais quando conhecidas; os demais trechos são estimados
   por caracteres, com a taxa segundos/caractere aprendida (padrão 0,07 s). O progresso continua por caracteres (R09).
8. **Capa** extraída do pacote (`cover-image`/`meta cover`) via EPUB.js, sem renderizar nada do EPUB.

### Media Session, segundo plano e Safari (investigação; sem teste em aparelho)
- **Media Session:** implementada. Com o Kokoro (elemento `<audio>`), o Chrome desktop mostrou metadados e estado
  (`playing`/`none`) no teste automatizado. Controles na tela bloqueada do iOS **não foram verificados**.
- **Segundo plano/tela bloqueada no iOS:** o Safari costuma manter um `<audio>` tocando com a tela bloqueada e permite
  trocar a fonte do mesmo elemento entre trechos, mas o worker de geração pode ser suspenso ou desacelerado em segundo
  plano. O buffer à frente (15–60 s) dá alguma margem; depois disso a narração pode parar até o app voltar ao primeiro
  plano. Se o sistema pausar o áudio, o app mostra "Pausado" (evento `onInterrupt`). **Não verificado.** A Web Speech
  no iOS normalmente para em segundo plano.
- **Autoplay do Safari:** o primeiro Play desbloqueia o elemento de forma síncrona no toque; os trechos seguintes usam o
  mesmo elemento. Se ainda assim o navegador bloquear, aparece erro acionável; não há nova tentativa automática.
- `navigator.audioSession.type = 'playback'` (Safari 17+) continua sendo definido: toca com a chave de silêncio.
- **Modo CPU (WASM)** continua o padrão e funciona sem WebGPU.
- **Volume no iOS:** `HTMLMediaElement.volume` é somente leitura; detectado em tempo de execução, o controle fica
  desabilitado com explicação.
- **Não declaramos compatibilidade com iPhone:** nada desta etapa foi testado em aparelho real.

### Medições reais (Chrome 158 desktop headless, Windows 11, livro de teste com texto natural escrito para o teste)
| Métrica | WASM q8 (4 threads) | WebGPU fp32 |
|---|---|---|
| 1º áudio após Play (modelo em cache) | 3,1 s | 6,5 s |
| Lacuna entre trechos (ended → playing), 1x | 18–31 ms (8 trocas) | 16–30 ms (8 trocas) |
| Lacuna entre trechos, 1,5x | 17–46 ms (15 trocas) | 15–26 ms (15 trocas) |
| Lacuna entre trechos, 2x | 17–29 ms (6 trocas) | 18–25 ms (5 trocas) |
| RTF médio (geração ÷ duração gerada) | 0,63–0,65 | 0,32–0,36 |
| Carga de geração a 1x / 1,5x | 43% / 63% | 31% / 36% |
| Carga a 2x | 90% nos trechos pré-gerados a 1,5x e tocados a 2x; estimada em ~65% com trechos gerados a 2x | 50% (idem, misto) |
| Áudio em memória (pico observado) | 124 s ≈ 5,7 MB | 146 s ≈ 6,7 MB |
| Pausa → retomada | `currentTime` parado durante a pausa e retomado do mesmo ponto, mesma fonte | idem |
| Mudança de velocidade tocando | mesma fonte, `playbackRate` 1,5, `preservesPitch` = true, 0 novas gerações | idem |
| Erros de console | 0 | 0 |

Observações: 1) as lacunas medidas são entre os eventos do elemento; o silêncio audível também inclui o silêncio que o
próprio modelo gera no fim e no início dos trechos. 2) Antes da correção do worker, a fase a 1x após várias trocas
rápidas ficou 40 s praticamente sem áudio (ver decisão 4); depois da correção, 8 trocas contínuas. 3) Neste PC, a 2x no
WASM a carga fica perto do limite e o aviso pode aparecer; no WebGPU, não. 4) O headless confirma eventos e tempos do
elemento de áudio, **não** a qualidade audível do time-stretch nem da voz.

### Licença e distribuição
**Recomendada: GPL-3.0-or-later, pendente de confirmação explícita do responsável** (registrada em `CLAUDE.md`).
O espeak-ng (`@echogarden/espeak-ng-emscripten`, GPL-3.0) é empacotado no build (JS + WASM + `espeak-ng.data`).
Obrigações ao distribuir (deploy público = distribuição do JS/WASM aos navegadores):
- **espeak-ng (GPL-3.0):** oferecer o código-fonte correspondente (fonte do espeak-ng e do build Emscripten usado:
  repositório do pacote Echogarden na versão fixada pelo lockfile), incluir o texto da GPL-3.0 e manter os avisos de
  copyright. Com o projeto inteiro sob GPL-3.0-or-later e o repositório público, o código do app já atende à exigência
  de fonte; falta registrar o link e a versão do fonte do espeak-ng.
- **Kokoro-82M e vozes (Apache-2.0):** não são redistribuídos pelo app (baixados do Hugging Face em revisão fixa), mas
  devem ser atribuídos no README (licença e origem).
- **onnxruntime-web (MIT), React (MIT), EPUB.js (BSD-2), JSZip (MIT, da dupla MIT/GPL), pako (MIT+Zlib) e demais
  MIT/BSD/ISC/Apache-2.0:** manter avisos de copyright e licenças. O Vite não gera arquivo de licenças de terceiros:
  **antes da publicação**, criar `THIRD_PARTY_LICENSES` (ou similar) com essas licenças e servi-lo junto com o app.
- Todas essas licenças são compatíveis com a GPL-3.0.

### Segurança: pendência registrada para antes da publicação
- `npm audit --omit=dev`: **`@xmldom/xmldom` <= 0.8.14 (alta; vários avisos de injeção e DoS na serialização/parsing),
  dependência do `epubjs` 0.3.93** (o audit também marca o `epubjs`, moderada, por transitividade). Mesma análise da
  Etapa 1: no navegador o EPUB.js usa o `DOMParser` nativo e não aciona o xmldom. O "fix" do npm é um downgrade do
  epubjs. **Resolver antes da publicação pública** (`overrides` para xmldom 0.9.x com teste de regressão, ou trocar o
  parser).
- Capa: SVG recusada (poderia conter script/referências externas); tamanho e tipo limitados; object URLs revogadas.

### Arquivos
- Novos: `src/lib/text/timeline.ts`, `src/lib/audio/wav.ts`, `src/lib/kokoro/mediaElementOutput.ts`,
  `src/lib/player/mediaSession.ts`, `src/components/PlayerControls.tsx`, `src/components/ProgressPanel.tsx` e os testes
  `timeline.test.ts`, `wav.test.ts`, `Narrator.player.test.ts`.
- Alterados: `src/lib/speech/SpeechEngine.ts` (capacidades e métodos opcionais), `src/lib/speech/Narrator.ts`,
  `src/lib/kokoro/KokoroEngine.ts` (buffer adaptativo, controles ao vivo), `src/lib/kokoro/kokoro.worker.ts` (cede ao
  event loop), `src/lib/kokoro/createKokoroEngine.ts`, `src/lib/epub/parseEpub.ts` (capa), `src/test/fixtureEpub.ts`
  (capa PNG 1×1), `fixtures/livro-sintetico.epub` (regenerado), `src/App.tsx`, `src/components/KokoroPanel.tsx`,
  `src/styles.css`, testes existentes (`KokoroEngine.test.ts`, `Narrator.test.ts`, `parseEpub.test.ts`), `CLAUDE.md`.
- Removido: `src/lib/kokoro/webAudioOutput.ts` (substituído pelo elemento `<audio>`).

### Testes
**Automatizados (`npm run test`): 8 arquivos, 100 testes, todos passando** (55 anteriores + 45 novos).
- Os 55 anteriores foram preservados. Ajustes feitos só nos dublês, pela mudança de interface: `FakeAudio` implementa
  a nova `AudioOutput`, e `prefetch` recebe uma lista. Nenhuma asserção foi removida.
- `Narrator.player.test.ts` (25): pausa exata e retomada; pausa durante a geração; pausa/retomada na Web Speech;
  interrupção do sistema; parar em pausa; ±15 s dentro do trecho (busca), atravessando trechos/capítulos, nas bordas,
  em pausa e aproximado na Web Speech; próximo/anterior/seletor de capítulo com callbacks antigos ignorados; busca
  parada e em pausa; busca após o fim; pré-geração atravessando capítulos; velocidade ao vivo vs. reinício; volume ao
  vivo vs. próximo trecho; troca de voz tocando e em pausa; troca de livro (libera buffer, ignora callbacks);
  finalização; cliques rápidos (sem fila duplicada); erro de autoplay; contagem de falhas de buffer; posição/tempos;
  duração medida na Web Speech.
- `KokoroEngine.test.ts` (+10): geração na velocidade escolhida e velocidade ao vivo sem nova geração; reuso de trecho
  gerado em outra velocidade; volume/pausa/retomada/posição/busca; janela do buffer maior a 2x e nunca o livro inteiro;
  alvo adaptativo pela carga; cancelamento ao mudar de posição com reuso do já gerado; cancelamento de pendentes fora
  da nova janela; troca de voz (cache por voz, áudio antigo nunca toca); teto de memória e `releaseBuffer` sem
  recarregar o modelo; repasse de erro e interrupção do player.
- `timeline.test.ts` (6), `wav.test.ts` (2), `parseEpub.test.ts` (+2: capa extraída; SVG/ausente ignorada).
- `npm run lint`: sem erros. `npm run build`: sucesso.

**Navegador real automatizado (Chrome desktop headless + Playwright; scripts e livro de teste no scratchpad, fora do
projeto):** fluxo completo com Kokoro WASM e WebGPU (capa, troca de livro, Play, pausa exata, retomada, velocidade ao
vivo, volume, ±15 s, troca de voz, próximo capítulo, seletor, barra, Media Session, continuidade a 1x/1,5x/2x, fim do
livro, play após o fim, parar) e fallback Web Speech (pausa/retomada por reinício, velocidade, volume, +15 s, capítulo,
parar). Layout conferido em captura de 390×844. Resultados na tabela acima.

**Manuais:** nenhum realizado nesta etapa.

### Limitações conhecidas
- **iPhone/Safari não testado.** Tela bloqueada, segundo plano, Media Session no iOS, memória e desempenho do WASM no
  aparelho são desconhecidos.
- O time-stretch do navegador (velocidade aplicada a trechos já gerados) pode soar diferente da velocidade nativa do
  modelo; a diferença só é audível em teste manual.
- ±15 s depende de estimativas para trechos ainda não gerados; a posição de chegada é exata dentro do trecho alcançado,
  mas o trecho alcançado pode diferir do esperado em ±1.
- Web Speech: sem pausa exata, sem busca dentro do trecho, volume e velocidade não aplicáveis ao vivo, sem Media
  Session. São limitações da API, sinalizadas na interface.
- Trocar a voz reinicia o trecho atual (não preserva o ponto dentro dele).
- Velocidade e volume não são persistidos (persistência é a Etapa 3).
- Pausas reais entre frases dependem do silêncio que o próprio modelo gera; não foram ajustadas.

### Como reproduzir
```bash
npm install
npm run test && npm run lint && npm run build
npm run dev          # http://localhost:5173
npm run dev:https    # iPhone na mesma rede: https://<IP>:5173 (aceitar o certificado autoassinado)
```
Validação manual sugerida: importar um EPUB em português; Play; pausar e retomar (deve continuar da mesma palavra);
±15 s; mudar a velocidade tocando (não deve haver espera); volume; trocar de voz e de capítulo; arrastar a barra;
deixar tocar a 2x por alguns minutos e observar o aviso e as métricas; no iPhone, bloquear a tela e usar os controles
da tela bloqueada.

---

## Etapa 1.1 — Kokoro TTS (2026-12-15)

**Status:** implementada e testada automaticamente no Chrome desktop. Validação auditiva **aprovada** pelo responsável
(antes da Etapa 2). **Pendente:** teste em iPhone real. **Pendente de decisão:** licença do projeto (espeak-ng é GPL-3.0; ver abaixo).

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

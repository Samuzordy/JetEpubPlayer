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

**Licença recomendada: GPL-3.0-or-later — pendente de confirmação explícita do responsável.** A fonemização pt-BR depende do espeak-ng (GPL-3.0), empacotado no app; obrigações de distribuição em `docs/PROGRESS.md` (Etapa 2). Não publicar antes da confirmação.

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
  - **Kokoro-82M** (principal): ONNX Runtime Web (WASM multithread ou WebGPU) em Web Worker; modelo ONNX `onnx-community/Kokoro-82M-v1.0-ONNX` (Apache-2.0) baixado sob demanda do Hugging Face, em revisão fixa, e guardado na Cache Storage; fonemização pt-BR com espeak-ng (WASM) reproduzindo o pipeline oficial (misaki `EspeakG2P('pt-br')`). Não usar `kokoro-js`/`phonemizer` do npm: só fonemizam inglês.
  - **Web Speech API** (fallback): `speechSynthesis`/`SpeechSynthesisUtterance`.
  - Não usar chaves, serviços externos de TTS, endpoints não oficiais nem backend. O texto do livro nunca sai do navegador.
- Isolamento de origem (COOP/COEP) em dev, preview e `vercel.json`, necessário para WASM multithread.
- IndexedDB (por exemplo, com `idb`) para livros e progresso; localStorage apenas para preferências leves.
- Vitest para lógica pura; testes de interface quando úteis. npm e Git.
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
- Unidades de narração por motor (`src/lib/text/blocks.ts`): Web Speech fala uma frase por vez; o Kokoro fala blocos de frases consecutivas (até 240 caracteres, dentro do parágrafo; uma fala curta terminada em pontuação pode continuar no parágrafo seguinte; títulos sem pontuação ficam isolados). Ao trocar de motor, a posição é convertida pela frase da base (`mapUnitIndex`).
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
- Limite de contexto: 510 fonemas por trecho. Os segmentos de até 200 caracteres ficam bem abaixo disso.
- Falhas de carregamento ou geração viram erro visível, com botão "Usar voz do navegador" (fallback). Nunca simular áudio.

## 6. Modelo local de dados
```ts
type BookRecord = {
  id: string; // hash SHA-256 do arquivo, quando disponível
  title: string;
  author?: string;
  language?: string;
  epub: Blob;
  cover?: Blob;
  importedAt: number;
};
type ReadingPosition = {
  bookId: string;
  chapterIndex: number;
  segmentIndex: number;
  updatedAt: number;
};
type Preferences = {
  rate: number;
  volume: number;
  voiceURI?: string;
};
```
`segmentIndex` é o índice da frase da segmentação base (não o bloco do Kokoro), para sobreviver à troca de motor e a mudanças no tamanho dos blocos. Definir versão do esquema IndexedDB e tratamento de quota/erros. Derivar capítulos/segmentos de forma determinística ao reabrir o arquivo. Caso o algoritmo de segmentação mude, versionar a posição ou fornecer fallback seguro. Não afirmar que os arquivos estarão disponíveis em outro navegador/dispositivo. Limpar dados do navegador pode apagar biblioteca e progresso.

## 7. Interface
Tela única, sem estética elaborada: botão importar, biblioteca local, título/autor/capa, seletor de capítulo, trecho atual, progresso, anterior/play-pause/próximo, velocidade, volume e voz. Layout mobile-first. Exibir indicação de que a narração é sintetizada, mensagens de erro e aviso sobre tela bloqueada no iOS. Acessibilidade: foco visível, controles rotulados, teclado, contraste e botões com área de toque adequada.

## 8. Segurança, privacidade e direitos autorais
- EPUB é conteúdo não confiável: não executar scripts, não inserir HTML bruto com `dangerouslySetInnerHTML`, não renderizar iframes de conteúdo ativo; extrair somente texto com parser inerte e excluir elementos script/style e conteúdo irrelevante.
- Não carregar recursos externos referenciados no EPUB. Validar extensão, estrutura ZIP/EPUB e impor limites documentados de tamanho/expansão para reduzir risco de ZIP bombs. Revogar object URLs após uso.
- Não enviar livros ao servidor, incluir telemetria ou registrar seu texto em logs. Downloads permitidos: modelo e vozes Kokoro do Hugging Face (revisão fixa, sem enviar dados do livro); qualquer outra origem externa requer aprovação. A síntese pode utilizar serviços do fornecedor do navegador/SO conforme a voz; não prometer processamento integralmente offline. Informar isso na interface e README.
- Não quebrar DRM. Arquivos protegidos ou incompatíveis recebem erro claro. Não incluir livros do usuário no GitHub nem distribuir material protegido sem autorização.
- Testar com EPUB de domínio público/licença compatível ou fixture sintética criada para o projeto.
- Licença recomendada GPL-3.0-or-later (exigida na prática pelo espeak-ng empacotado), pendente de confirmação do responsável; verificar licenças de dependências. Resolver a vulnerabilidade do `@xmldom/xmldom` (dependência do EPUB.js) antes da publicação pública. Não publicar segredos ou arquivos pessoais.

## 9. Estrutura sugerida
```text
src/
  components/        # player, biblioteca, importação
  hooks/             # estado React e integração
  lib/epub/          # parser e normalização
  lib/speech/        # interface e engine Web Speech
  lib/storage/       # IndexedDB
  lib/text/          # segmentação e progresso
  types/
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
3. **Persistência:** IndexedDB, biblioteca, deduplicação, recuperação de cursor, preferências e remoção.
4. **Interface e validação:** responsividade, acessibilidade, falhas de arquivo, vozes ausentes, reload, fim de capítulo/livro e troca rápida de controles.
5. **Publicação:** README com instalação, uso, limitações, privacidade, contribuição e licença aprovada; .gitignore, lockfile, verificação de segredos, build limpo. Preparar instruções GitHub/Vercel; aguardar aprovação para publicar.

## 11. Testes mínimos / definição de pronto
- `npm run dev`, `npm run build`, `npm run lint`, `npm run test` (configurar scripts reais, não placeholders).
- Unitários: segmentação, ordem, progresso, cursor nas bordas, identificação de livro, transições e callbacks obsoletos com motor simulado.
- Manual: importar EPUB válido e corrompido; ouvir vários segmentos; pausar/retomar; mudar velocidade/volume/voz; trocar capítulo; recarregar e recuperar posição; apagar livro; finalizar livro; testar em tela pequena.
- Verificar Safari iPhone e Chrome/Edge Windows em dispositivos reais quando disponíveis. Registrar versão e resultado; teste simulado não comprova áudio real.
- Nenhum erro não tratado no console durante fluxo normal; build e testes passam; sem API paga; documentação reproduzível.

## 12. GitHub e Vercel
Repositório inicialmente local, nome provisório `epub-voice-player`. Commits pequenos e descritivos. README em português, com possibilidade de versão em inglês após MVP. Não criar repositório remoto ou deploy sem autorização. Vercel: projeto Vite, comando `npm run build`, diretório `dist`; confirmar configurações e condições vigentes do plano no momento do deploy. Não requer variáveis de ambiente para o MVP. Não usar recursos que gerem custo sem aprovação.

## 13. Primeira tarefa para Claude
Leia este arquivo integralmente. Inspecione o ambiente e informe versões Node/npm/Git e estado do diretório. Inicialize o projeto apenas se estiver vazio, instale dependências mínimas e execute a etapa 1. Crie `docs/PROGRESS.md`, uma fixture EPUB sintética e um teste de extração/segmentação. Implemente uma tela mínima que permita importar EPUB e ouvir segmentos, com play e stop. Execute os comandos de validação disponíveis e informe os resultados reais, limitações e instruções para testar no navegador. Não faça deploy e não implemente a biblioteca antes de validarmos o áudio.

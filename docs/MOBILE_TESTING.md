# Validação em aparelho real (iPhone / Safari)

**Registro (2026-12-17, v0.9.0-beta):** o responsável validou a beta manualmente no desktop e num **iPhone 14** e
considerou a experiência satisfatória para uma primeira versão. Não foram registrados a versão do iOS, o navegador nem o
resultado item a item: **não se afirma que todos os cenários abaixo foram testados.** Testes futuros devem preencher o
roteiro completo.

Este roteiro serve para registrar o resultado. Anote o modelo
do aparelho, a versão do iOS e o navegador, e marque cada item como **ok**, **falhou** ou **não testado**. O resultado
vai para `docs/PROGRESS.md`.

## Preparação

**Opção A — Vercel (recomendada).** HTTPS real, com os cabeçalhos de produção:

- **Produção pública:** <https://jetepubplayer.vercel.app> (Kokoro e voz do navegador; sem login).
- **Prévia privada do responsável** (três motores, com Pocket TTS): o endereço da prévia mais recente aparece em
  `npx vercel ls jetepubplayer` (linha "Preview") ou no painel da Vercel. A Vercel pede login com a conta dona do
  projeto ("Continue with GitHub"). O endereço não é publicado no repositório.

Confira no rodapé "JetEpubPlayer 0.9.0-beta" e o link "Código-fonte desta versão".

**Opção B — PC na rede local** (para testar alterações ainda não publicadas):

1. No PC, na pasta do projeto: `npm run dev:https`. O terminal mostra um endereço como `https://192.168.x.y:5174`.
   O iPhone e o PC precisam estar na mesma rede Wi-Fi. O Firewall do Windows pode pedir permissão para o Node.
2. No iPhone, abra esse endereço no Safari. O certificado é autoassinado: toque em **Mostrar detalhes → visitar este
   site**. Sem HTTPS, o app perde o cache do modelo, as threads e a WebGPU.

Em ambos:

3. Para o EPUB de teste, envie `fixtures/livro-sintetico.epub` (ou um livro de domínio público) ao iPhone pelo
   AirDrop ou salve-o em Arquivos.
4. Desative o modo silencioso (chave lateral) e aumente o volume.

## Roteiro

| # | Teste | Como fazer | O que esperar |
|---|---|---|---|
| 1 | Importar | Minha biblioteca → importar o EPUB | Abre no Player com título, capa e capítulos |
| 2 | EPUB inválido | Importar um arquivo qualquer renomeado para `.epub` | Mensagem de erro clara |
| 3 | Voz do navegador | Motor "Voz do navegador" → Play | Fala em português; pausar e retomar recomeça a frase |
| 4 | Kokoro: primeiro uso | Motor Kokoro → Play | Baixa ~100 MB com progresso, depois fala. Anote o tempo até o 1º áudio |
| 5 | Kokoro: fluidez | Ouvir 3 min a 1x | Anote se há pausas entre trechos e se aparece o aviso de "limite" |
| 6 | Kokoro: 1,5x e 2x | Mudar a velocidade tocando | Velocidade muda sem recomeçar; anote pausas |
| 7 | Kokoro: cache | Recarregar a página, Play | Não baixa de novo; começa mais rápido |
| 8 | Pocket TTS (só na prévia privada ou opção B) | Motor Pocket → Play, ouvir 2 min; depois trocar cada uma das 6 vozes | Baixa ~130 MB + ~6 MB por voz. Anote se carrega, o tempo até o 1º áudio e as pausas. É provável que não acompanhe o tempo real. Na produção pública a opção não aparece (intencional) |
| 9 | Pausa/retomada | Pausar e retomar no Kokoro | Retoma do ponto exato do áudio |
| 10 | ±15 s e capítulos | Usar os botões | Pula sem fila duplicada |
| 11 | Volume | Controle de volume | No iOS o controle fica desabilitado com aviso; use os botões do aparelho |
| 12 | Tela bloqueada | Tocar no Kokoro e bloquear a tela por 1 min | **Comportamento do iOS, sem garantia.** Anote se continua, para ou retoma |
| 13 | Segundo plano | Tocar e trocar de app por 1 min | Idem |
| 14 | Controles na tela bloqueada | Na tela bloqueada, usar play/pausa | Anote se aparecem título e capa e se os botões funcionam |
| 15 | Retomar posição | Ouvir, fechar a aba, abrir de novo | "Continuar ouvindo" volta ao trecho salvo, sem tocar sozinho |
| 16 | Remover livro | Remover na biblioteca | Pede confirmação e remove |
| 17 | Tela pequena e rotação | Girar o aparelho | Controles utilizáveis, sem cortes |

## O que já se sabe (não testado no aparelho)

- O iOS decide se o áudio continua com a tela bloqueada ou em segundo plano; o app não usa truques para forçar isso.
- O Safari ignora o volume definido pela página (o controle fica desabilitado).
- A geração neural no iPhone deve ser mais lenta que no desktop (menos threads; WebGPU depende da versão do iOS).
  O aviso de "limite" e as pausas indicam isso; a voz do navegador continua como alternativa.
- O app pede armazenamento persistente, mas o Safari pode apagar os dados de sites pouco usados.

// Recursos ligados ou desligados no momento do build (constantes: o Vite as substitui e o código desligado sai do
// bundle).

/**
 * Pocket TTS (D09, experimental). Ligado no desenvolvimento local (`npm run dev`) e nos testes; desligado no build de
 * produção (release pública), a menos que se defina `VITE_ENABLE_POCKET=true` no build. Motivo (Etapa 5): a
 * aplicabilidade do aviso de "uso proibido" da Kyutai ao lado da CC BY 4.0 ainda não foi avaliada juridicamente, e o
 * projeto não presume autorização. Desligado, o app não oferece o motor nem baixa o modelo ou as vozes.
 */
export const POCKET_ENABLED: boolean = import.meta.env.DEV || import.meta.env.VITE_ENABLE_POCKET === 'true';

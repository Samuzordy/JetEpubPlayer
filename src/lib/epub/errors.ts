/** Erro com mensagem já compreensível para o usuário. */
export class EpubError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EpubError';
  }
}

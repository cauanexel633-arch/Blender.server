import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Orçamento de tempo da chamada atual de ferramenta. O servidor corta a função em 60 s (plano Hobby),
 * então cada chamada de modelo usa só o tempo que ainda sobra.
 * Fica num AsyncLocalStorage: chamadas concorrentes na mesma instância não compartilham o orçamento.
 */
const contexto = new AsyncLocalStorage<{ fimEm: number }>();

/** Mantido por compatibilidade: o orçamento agora vive só dentro de comOrcamento. */
export function limparOrcamento(): void {}

/** Milissegundos restantes, ou null quando não há orçamento definido nesta chamada. */
export function tempoRestanteMs(): number | null {
  const atual = contexto.getStore();
  return atual ? atual.fimEm - Date.now() : null;
}

/** Executa fn com orçamento próprio, isolado de outras chamadas. */
export function comOrcamento<T>(ms: number, fn: () => Promise<T>): Promise<T> {
  return contexto.run({ fimEm: Date.now() + ms }, fn);
}

/**
 * Orçamento de tempo da chamada atual de ferramenta. O servidor corta a função em 60 s (plano Hobby),
 * então cada chamada de modelo usa só o tempo que ainda sobra.
 */
let fimEm: number | null = null;

export function iniciarOrcamento(ms: number): void {
  fimEm = Date.now() + ms;
}

export function limparOrcamento(): void {
  fimEm = null;
}

/** Milissegundos restantes, ou null quando não há orçamento definido. */
export function tempoRestanteMs(): number | null {
  return fimEm === null ? null : fimEm - Date.now();
}

/** Executa com orçamento, sempre limpando no fim. */
export async function comOrcamento<T>(ms: number, fn: () => Promise<T>): Promise<T> {
  iniciarOrcamento(ms);
  try {
    return await fn();
  } finally {
    limparOrcamento();
  }
}

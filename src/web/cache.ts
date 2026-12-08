/**
 * Cache em memória com validade. Evita repetir buscas e leituras iguais e poupa os limites gratuitos
 * das fontes. Só guarda resultados de sucesso: uma falha é tentada de novo na próxima chamada.
 * Em serverless o cache vive enquanto a instância existir, então é uma otimização, não um armazenamento.
 */
const LIMITE_ENTRADAS = 200;
export const TTL_BUSCA_MS = 10 * 60_000;

const entradas = new Map<string, { expira: number; valor: unknown }>();

export async function comCache<T>(chave: string, ttlMs: number, buscar: () => Promise<T>): Promise<T> {
  const agora = Date.now();
  const existente = entradas.get(chave);
  if (existente && existente.expira > agora) return existente.valor as T;
  const valor = await buscar();
  if (entradas.size >= LIMITE_ENTRADAS) {
    const antiga = entradas.keys().next().value;
    if (antiga !== undefined) entradas.delete(antiga);
  }
  entradas.set(chave, { expira: agora + ttlMs, valor });
  return valor;
}

export function limparCache(): void {
  entradas.clear();
}

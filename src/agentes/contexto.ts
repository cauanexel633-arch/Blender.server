import { AsyncLocalStorage } from "node:async_hooks";
import type { Provedor } from "./provedores.js";

/**
 * Provedor escolhido pelo usuário no chat. Fica disponível para toda a cadeia de chamadas do turno,
 * inclusive para sub-agentes (ferramentas `agente`, `revisar_trabalho`, agentes de interface),
 * que assim usam o mesmo modelo e a mesma chave que o usuário escolheu.
 */
const armazenamento = new AsyncLocalStorage<Provedor>();

export function comProvedor<T>(provedor: Provedor, execucao: () => Promise<T>): Promise<T> {
  return armazenamento.run(provedor, execucao);
}

export function provedorDoContexto(): Provedor | undefined {
  return armazenamento.getStore();
}

import { InterfaceUI } from "./tipos.js";
import { lerDadosDocumento, obterFirestore, salvarDocumento } from "../armazenamento/firebase.js";

export interface LojaInterfaces {
  readonly persistente: boolean;
  listar(): Promise<InterfaceUI[]>;
  obter(id: string): Promise<InterfaceUI | null>;
  salvar(ui: InterfaceUI): Promise<void>;
  apagar(id: string): Promise<boolean>;
}
export class LojaMemoriaInterfaces implements LojaInterfaces {
  readonly persistente = false;
  private readonly itens = new Map<string, InterfaceUI>();
  async listar(): Promise<InterfaceUI[]> { return [...this.itens.values()].map((u) => structuredClone(u)); }
  async obter(id: string): Promise<InterfaceUI | null> {
    const u = this.itens.get(id);
    return u ? structuredClone(u) : null;
  }
  async salvar(ui: InterfaceUI): Promise<void> { this.itens.set(ui.id, structuredClone(ui)); }
  async apagar(id: string): Promise<boolean> { return this.itens.delete(id); }
}
class LojaFirebaseInterfaces implements LojaInterfaces {
  readonly persistente = true;
  constructor(private readonly db: NonNullable<ReturnType<typeof obterFirestore>>) {}
  async listar(): Promise<InterfaceUI[]> {
    const snapshot = await this.db.collection("interfaces").orderBy("atualizada_em", "desc").get();
    const itens = await Promise.all(snapshot.docs.map(async (doc) => {
      const dados = await lerDadosDocumento<unknown>(doc);
      return dados ? InterfaceUI.parse(dados) : null;
    }));
    return itens.filter((item): item is InterfaceUI => item !== null);
  }
  async obter(id: string): Promise<InterfaceUI | null> {
    const snapshot = await this.db.collection("interfaces").doc(id).get();
    const dados = await lerDadosDocumento<unknown>(snapshot);
    return dados ? InterfaceUI.parse(dados) : null;
  }
  async salvar(ui: InterfaceUI): Promise<void> {
    await salvarDocumento("interfaces", ui.id, {
      nome: ui.nome, criada_em: ui.criada_em, atualizada_em: ui.atualizada_em,
    }, ui);
  }
  async apagar(id: string): Promise<boolean> {
    const ref = this.db.collection("interfaces").doc(id);
    const snapshot = await ref.get();
    if (!snapshot.exists) return false;
    const caminho = snapshot.get("dados_storage_path") as string | undefined;
    await ref.delete();
    if (caminho) {
      const { obterBucket } = await import("../armazenamento/firebase.js");
      await obterBucket()?.file(caminho).delete({ ignoreNotFound: true }).catch(() => undefined);
    }
    return true;
  }
}
let instancia: LojaInterfaces | undefined;
export function obterLojaInterfaces(): LojaInterfaces {
  if (instancia) return instancia;
  const db = obterFirestore();
  instancia = db ? new LojaFirebaseInterfaces(db) : new LojaMemoriaInterfaces();
  return instancia;
}
export function definirLojaInterfaces(loja: LojaInterfaces | undefined): void { instancia = loja; }

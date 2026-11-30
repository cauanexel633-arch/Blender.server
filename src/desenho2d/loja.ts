import { Desenho } from "./tipos.js";
import { lerDadosDocumento, obterFirestore, salvarDocumento } from "../armazenamento/firebase.js";

export interface LojaDesenhos {
  readonly persistente: boolean;
  listar(): Promise<Desenho[]>;
  obter(id: string): Promise<Desenho | null>;
  salvar(desenho: Desenho): Promise<void>;
  apagar(id: string): Promise<boolean>;
}
class LojaMemoriaDesenhos implements LojaDesenhos {
  readonly persistente = false;
  private readonly desenhos = new Map<string, Desenho>();
  async listar(): Promise<Desenho[]> { return [...this.desenhos.values()].map((d) => structuredClone(d)); }
  async obter(id: string): Promise<Desenho | null> {
    const d = this.desenhos.get(id);
    return d ? structuredClone(d) : null;
  }
  async salvar(desenho: Desenho): Promise<void> { this.desenhos.set(desenho.id, structuredClone(desenho)); }
  async apagar(id: string): Promise<boolean> { return this.desenhos.delete(id); }
}
class LojaFirebaseDesenhos implements LojaDesenhos {
  readonly persistente = true;
  constructor(private readonly db: NonNullable<ReturnType<typeof obterFirestore>>) {}
  async listar(): Promise<Desenho[]> {
    const snapshot = await this.db.collection("desenhos").orderBy("atualizada_em", "desc").get();
    const itens = await Promise.all(snapshot.docs.map(async (doc) => {
      const dados = await lerDadosDocumento<unknown>(doc);
      return dados ? Desenho.parse(dados) : null;
    }));
    return itens.filter((item): item is Desenho => item !== null);
  }
  async obter(id: string): Promise<Desenho | null> {
    const snapshot = await this.db.collection("desenhos").doc(id).get();
    const dados = await lerDadosDocumento<unknown>(snapshot);
    return dados ? Desenho.parse(dados) : null;
  }
  async salvar(desenho: Desenho): Promise<void> {
    await salvarDocumento("desenhos", desenho.id, {
      nome: desenho.nome, criada_em: desenho.criada_em, atualizada_em: desenho.atualizada_em,
    }, desenho);
  }
  async apagar(id: string): Promise<boolean> {
    const ref = this.db.collection("desenhos").doc(id);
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
let instancia: LojaDesenhos | undefined;
export function obterLojaDesenhos(): LojaDesenhos {
  if (instancia) return instancia;
  const db = obterFirestore();
  instancia = db ? new LojaFirebaseDesenhos(db) : new LojaMemoriaDesenhos();
  return instancia;
}
export function definirLojaDesenhos(loja: LojaDesenhos | undefined): void { instancia = loja; }

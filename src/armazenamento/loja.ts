import { Cena } from "../geometria/tipos.js";
import { lerDadosDocumento, obterFirestore, salvarDocumento } from "./firebase.js";

export interface Loja {
  readonly persistente: boolean;
  listar(): Promise<Cena[]>;
  obter(id: string): Promise<Cena | null>;
  salvar(cena: Cena): Promise<void>;
  apagar(id: string): Promise<boolean>;
}

class LojaMemoria implements Loja {
  readonly persistente = false;
  private readonly cenas = new Map<string, Cena>();
  async listar(): Promise<Cena[]> { return [...this.cenas.values()].map((c) => structuredClone(c)); }
  async obter(id: string): Promise<Cena | null> {
    const cena = this.cenas.get(id);
    return cena ? structuredClone(cena) : null;
  }
  async salvar(cena: Cena): Promise<void> { this.cenas.set(cena.id, structuredClone(cena)); }
  async apagar(id: string): Promise<boolean> { return this.cenas.delete(id); }
}

class LojaFirebase implements Loja {
  readonly persistente = true;
  constructor(private readonly db: NonNullable<ReturnType<typeof obterFirestore>>) {}
  async listar(): Promise<Cena[]> {
    const snapshot = await this.db.collection("cenas").orderBy("atualizada_em", "desc").get();
    const cenas = await Promise.all(snapshot.docs.map(async (doc) => {
      const dados = await lerDadosDocumento<unknown>(doc);
      return dados ? Cena.parse(dados) : null;
    }));
    return cenas.filter((cena): cena is Cena => cena !== null);
  }
  async obter(id: string): Promise<Cena | null> {
    const snapshot = await this.db.collection("cenas").doc(id).get();
    const dados = await lerDadosDocumento<unknown>(snapshot);
    return dados ? Cena.parse(dados) : null;
  }
  async salvar(cena: Cena): Promise<void> {
    await salvarDocumento("cenas", cena.id, {
      nome: cena.nome,
      criada_em: cena.criada_em,
      atualizada_em: cena.atualizada_em,
    }, cena);
  }
  async apagar(id: string): Promise<boolean> {
    const ref = this.db.collection("cenas").doc(id);
    const snapshot = await ref.get();
    if (!snapshot.exists) return false;
    const caminho = snapshot.get("dados_storage_path") as string | undefined;
    await ref.delete();
    if (caminho) {
      const { obterBucket } = await import("./firebase.js");
      await obterBucket()?.file(caminho).delete({ ignoreNotFound: true }).catch(() => undefined);
    }
    return true;
  }
}

let instancia: Loja | undefined;
export function obterLoja(): Loja {
  if (instancia) return instancia;
  const db = obterFirestore();
  instancia = db ? new LojaFirebase(db) : new LojaMemoria();
  return instancia;
}
export function definirLoja(loja: Loja | undefined): void { instancia = loja; }

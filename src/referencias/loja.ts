import { z } from "zod";
import { lerDadosDocumento, obterFirestore, salvarDocumento } from "../armazenamento/firebase.js";

export const TIPOS_REFERENCIA = ["3d", "2d", "pixelart", "interface"] as const;
export type TipoReferencia = (typeof TIPOS_REFERENCIA)[number];

export const Referencia = z.object({
  id: z.string(),
  tipo: z.enum(TIPOS_REFERENCIA),
  nome: z.string().min(1).max(120),
  descricao: z.string().max(2000).default(""),
  fonte: z.string().max(500).optional(),
  medidas: z.string().max(500).optional(),
  paleta: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).max(12).optional(),
  dados: z.record(z.string(), z.any()),
  criada_em: z.string(),
  atualizada_em: z.string(),
});
export type Referencia = z.output<typeof Referencia>;

export interface LojaReferencias {
  readonly persistente: boolean;
  listar(): Promise<Referencia[]>;
  obter(id: string): Promise<Referencia | null>;
  salvar(referencia: Referencia): Promise<void>;
  apagar(id: string): Promise<boolean>;
}
export class LojaMemoriaReferencias implements LojaReferencias {
  readonly persistente = false;
  private readonly itens = new Map<string, Referencia>();
  async listar(): Promise<Referencia[]> { return [...this.itens.values()].map((r) => structuredClone(r)); }
  async obter(id: string): Promise<Referencia | null> {
    const r = this.itens.get(id);
    return r ? structuredClone(r) : null;
  }
  async salvar(referencia: Referencia): Promise<void> { this.itens.set(referencia.id, structuredClone(referencia)); }
  async apagar(id: string): Promise<boolean> { return this.itens.delete(id); }
}
class LojaFirebaseReferencias implements LojaReferencias {
  readonly persistente = true;
  constructor(private readonly db: NonNullable<ReturnType<typeof obterFirestore>>) {}
  async listar(): Promise<Referencia[]> {
    const snapshot = await this.db.collection("referencias").orderBy("atualizada_em", "desc").get();
    const itens = await Promise.all(snapshot.docs.map(async (doc) => {
      const dados = await lerDadosDocumento<unknown>(doc);
      return dados ? Referencia.parse(dados) : null;
    }));
    return itens.filter((item): item is Referencia => item !== null);
  }
  async obter(id: string): Promise<Referencia | null> {
    const snapshot = await this.db.collection("referencias").doc(id).get();
    const dados = await lerDadosDocumento<unknown>(snapshot);
    return dados ? Referencia.parse(dados) : null;
  }
  async salvar(referencia: Referencia): Promise<void> {
    await salvarDocumento("referencias", referencia.id, {
      tipo: referencia.tipo, nome: referencia.nome, descricao: referencia.descricao,
      criada_em: referencia.criada_em, atualizada_em: referencia.atualizada_em,
    }, referencia);
  }
  async apagar(id: string): Promise<boolean> {
    const ref = this.db.collection("referencias").doc(id);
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
let instancia: LojaReferencias | undefined;
export function obterLojaReferencias(): LojaReferencias {
  if (instancia) return instancia;
  const db = obterFirestore();
  instancia = db ? new LojaFirebaseReferencias(db) : new LojaMemoriaReferencias();
  return instancia;
}
export function definirLojaReferencias(loja: LojaReferencias | undefined): void { instancia = loja; }

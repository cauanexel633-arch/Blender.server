import { randomUUID } from "node:crypto";
import { obterFirestore } from "./armazenamento/firebase.js";

const COLECAO = "mcp_tool_events";
const LIMITE_MEMORIA = 500;
const INSTANCE_ID = randomUUID();

export type StatusAtividadeMcp = "running" | "succeeded" | "failed";

export interface AtividadeMcp {
  id: string;
  tool_name: string;
  tool_title: string;
  source: "mcp";
  status: StatusAtividadeMcp;
  started_at: string;
  finished_at: string | null;
  duration_ms: number | null;
  instance_id: string;
}

interface ResultadoAtividades {
  atividades: AtividadeMcp[];
  compartilhada: boolean;
}

let firebaseIndisponivel = false;
let avisoFirebaseEmitido = false;
const atividadesLocais = new Map<string, AtividadeMcp>();

function guardarLocal(atividade: AtividadeMcp): void {
  atividadesLocais.set(atividade.id, atividade);
  while (atividadesLocais.size > LIMITE_MEMORIA) {
    const idMaisAntigo = atividadesLocais.keys().next().value;
    if (!idMaisAntigo) break;
    atividadesLocais.delete(idMaisAntigo);
  }
}

function avisarFalhaFirebase(): void {
  if (avisoFirebaseEmitido) return;
  avisoFirebaseEmitido = true;
  firebaseIndisponivel = true;
  // Nunca registrar argumentos, resultados ou mensagens de erro das ferramentas.
  console.warn("[observabilidade-mcp] Firebase indisponível; usando memória local.");
}

/** Registra o início antes da execução da ferramenta para outras instâncias visualizarem. */
export async function iniciarAtividadeMcp(toolName: string, toolTitle: string): Promise<string> {
  const id = randomUUID();
  const atividade: AtividadeMcp = {
    id,
    tool_name: toolName,
    tool_title: toolTitle,
    source: "mcp",
    status: "running",
    started_at: new Date().toISOString(),
    finished_at: null,
    duration_ms: null,
    instance_id: INSTANCE_ID,
  };
  guardarLocal(atividade);

  if (!firebaseIndisponivel) {
    try {
      const db = obterFirestore();
      if (db) await db.collection(COLECAO).doc(id).set(atividade);
    } catch {
      avisarFalhaFirebase();
    }
  }
  return id;
}

/** Finaliza o evento sem armazenar conteúdo do erro ou retorno da ferramenta. */
export async function finalizarAtividadeMcp(
  id: string,
  status: Exclude<StatusAtividadeMcp, "running">,
): Promise<void> {
  const anterior = atividadesLocais.get(id);
  const finishedAt = new Date().toISOString();
  const duration = anterior
    ? Math.max(0, Date.parse(finishedAt) - Date.parse(anterior.started_at))
    : null;

  if (anterior) {
    guardarLocal({ ...anterior, status, finished_at: finishedAt, duration_ms: duration });
  }

  if (!firebaseIndisponivel) {
    try {
      const db = obterFirestore();
      if (db) await db.collection(COLECAO).doc(id).update({
        status,
        finished_at: finishedAt,
        duration_ms: duration,
      });
    } catch {
      avisarFalhaFirebase();
    }
  }
}

/** Firestore fornece visão compartilhada entre instâncias; sem configuração, usa memória local. */
export async function listarAtividadesMcp(limite = 50): Promise<ResultadoAtividades> {
  const seguro = Math.min(100, Math.max(1, Math.floor(limite)));
  if (!firebaseIndisponivel) {
    try {
      const db = obterFirestore();
      if (db) {
        const resultado = await db.collection(COLECAO)
          .orderBy("started_at", "desc")
          .limit(seguro)
          .get();
        return {
          atividades: resultado.docs.map((doc) => doc.data() as AtividadeMcp),
          compartilhada: true,
        };
      }
    } catch {
      avisarFalhaFirebase();
    }
  }

  const atividades = [...atividadesLocais.values()]
    .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))
    .slice(0, seguro);
  return { atividades, compartilhada: false };
}

import { timingSafeEqual } from "node:crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { criarDepsAluno, executarPassosAluno } from "../src/aluno/producao.js";
import { comOrcamento } from "../src/agentes/orcamento.js";
import { ferramentasBase } from "../src/ferramentas/index.js";

/** Compara o token em tempo constante, sem vazar o tamanho nem o conteúdo. */
function tokenValido(recebido: string | undefined, esperado: string | undefined): boolean {
  if (!recebido || !esperado) return false;
  const a = Buffer.from(recebido);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Disparo de um passo do aluno de modelagem (chamado pelo agendamento).
 * Exige o header X-Aluno-Token igual a ALUNO_TOKEN. Sem essa variável configurada, nada roda.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST" && req.method !== "GET") {
    res.setHeader("Allow", "GET, POST");
    res.status(405).json({ erro: "método não permitido" });
    return;
  }
  const recebido = req.headers["x-aluno-token"];
  if (!tokenValido(typeof recebido === "string" ? recebido : undefined, process.env.ALUNO_TOKEN)) {
    res.status(401).json({ erro: "não autorizado" });
    return;
  }
  try {
    const { estado, passos } = await comOrcamento(50_000, () => executarPassosAluno(criarDepsAluno(() => ferramentasBase)));
    if (!estado) {
      res.status(200).json({ aviso: "Aluno ainda não foi iniciado. Use iniciar_aluno." });
      return;
    }
    res.status(200).json({
      passos_nesta_chamada: passos,
      ligado: estado.ligado,
      status: estado.status,
      exercicio: estado.exercicio?.titulo ?? null,
      fase: estado.fase,
      rodada: estado.rodada,
      melhor_nota: estado.melhor_nota,
      habilidades: estado.habilidades.length,
    });
  } catch (erro) {
    res.status(500).json({ erro: erro instanceof Error ? erro.message : "falha no passo do aluno" });
  }
}

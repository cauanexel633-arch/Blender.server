import { z } from "zod";
import { executarAgente } from "../agentes/agente.js";
import { escolherProvedor } from "../agentes/provedores.js";
import { obterLojaEquipes } from "../equipe/loja.js";
import { iniciarEquipe, passoEquipe, pesquisarParaSugestao, type DepsEquipe } from "../equipe/fluxo.js";
import { diagnosticarAgentes } from "../equipe/diagnostico.js";
import { comOrcamento } from "../agentes/orcamento.js";
import { habilidadesAprendidas } from "../aluno/producao.js";
import { definir, texto, type Ferramenta } from "./tipos.js";

/** Equipe de criação: interpretação, sugestões, modelagem, cores, texturas e 3 avaliadores. */
export function criarFerramentasEquipe(ferramentas: () => Ferramenta[]): Ferramenta[] {
  const deps = (): DepsEquipe => ({
    provedor: escolherProvedor,
    agente: executarAgente,
    ferramentas,
    loja: obterLojaEquipes(),
    pesquisar: pesquisarParaSugestao,
    habilidades: () => habilidadesAprendidas(),
  });

  return [
    definir({
      nome: "iniciar_equipe",
      titulo: "Iniciar equipe de criação",
      descricao:
        "Começa um trabalho com a equipe de agentes: o agente de interpretação transforma o pedido em briefing e devolve um job_id. Depois chame equipe_passo com esse job_id repetidamente: cada chamada roda uma etapa (5 sugestões com como criar e links de bibliotecas, modelagem, cores, texturas, 3 avaliações de 0 a 10 e a decisão). Se a média for acima de 7 o trabalho é aprovado; senão é refeito do zero, até 3 tentativas. Use para pedidos de criação 3D, 2D ou interface.",
      schema: {
        pedido: z.string().min(5).max(2000).describe("O que criar, com o máximo de detalhes do usuário"),
        area: z.enum(["3d", "2d", "interface"]).describe("Área do trabalho"),
      },
      executar: async ({ pedido, area }) => texto(await comOrcamento(50_000, () => iniciarEquipe(deps(), pedido, area))),
    }),

    definir({
      nome: "equipe_passo",
      titulo: "Executar próxima etapa da equipe",
      descricao:
        "Executa a próxima etapa de um job da equipe (criado por iniciar_equipe). Chame de novo enquanto o status for em_andamento. Cada chamada faz uma etapa curta para caber no limite de tempo do servidor.",
      schema: {
        job_id: z.string().min(3).max(60).describe("job_id devolvido por iniciar_equipe"),
      },
      executar: async ({ job_id }) => texto(await comOrcamento(50_000, () => passoEquipe(deps(), job_id))),
    }),

    definir({
      nome: "testar_agentes",
      titulo: "Testar agentes de IA",
      descricao:
        "Faz um teste real com o modelo configurado no servidor: uma resposta de texto e uma chamada de ferramenta. Devolve provedor, modelo, latência e erro exato, se houver. Use antes de iniciar_equipe para confirmar que os agentes funcionam.",
      somenteLeitura: true,
      schema: {},
      executar: async () => texto(await diagnosticarAgentes(escolherProvedor)),
    }),
  ];
}

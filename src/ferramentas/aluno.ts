import { z } from "zod";
import { comOrcamento } from "../agentes/orcamento.js";
import { desligar, ligar, type EstadoAluno } from "../aluno/motor.js";
import { criarDepsAluno, estadoAtual, executarPassosAluno } from "../aluno/producao.js";
import { obterLojaAluno } from "../aluno/loja.js";
import { definir, texto, type Ferramenta } from "./tipos.js";

function resumo(estado: EstadoAluno) {
  return {
    ligado: estado.ligado,
    status: estado.status,
    exercicio: estado.exercicio?.titulo ?? null,
    fase: estado.fase,
    rodada: estado.rodada,
    melhor_nota: estado.melhor_nota,
    habilidades_aceitas: estado.habilidades.map((h) => ({ titulo: h.titulo, nota: h.nota })),
    ultimos_eventos: estado.historico.slice(-5).map((h) => `[${h.rodada}] ${h.acao}`),
    atualizado_em: estado.atualizado_em,
  };
}

/**
 * Aluno de modelagem 3D: estuda na internet, modela, é avaliado e cria habilidades.
 * Cada chamada de aluno_passo roda uma fase; quem chama com frequência (agendamento) é que o mantém andando.
 */
export function criarFerramentasAluno(ferramentas: () => Ferramenta[]): Ferramenta[] {
  const loja = () => obterLojaAluno();

  return [
    definir({
      nome: "iniciar_aluno",
      titulo: "Ligar aluno de modelagem",
      descricao:
        "Liga o aluno de modelagem 3D em segundo plano. Ele estuda tutoriais e medidas na internet, modela, é avaliado de 0 a 10 e cria habilidades que são mantidas só se melhorarem a nota. Para ao chegar a 10/10 ou ao limite de rodadas. Depois de ligar, chame aluno_passo ou deixe o agendamento rodar.",
      schema: {},
      executar: async () => {
        const atual = await estadoAtual(loja());
        if (atual.ligado) return texto({ aviso: "O aluno já está ligado.", ...resumo(atual) });
        const agora = new Date().toISOString();
        const ligado = ligar(atual, agora);
        await loja().salvar(ligado);
        return texto({ aviso: "Aluno ligado.", ...resumo(ligado) });
      },
    }),

    definir({
      nome: "parar_aluno",
      titulo: "Parar aluno de modelagem",
      descricao: "Para o aluno. As habilidades já aceitas são mantidas e continuam disponíveis para o agente de modelagem.",
      schema: {},
      executar: async () => {
        const atual = await estadoAtual(loja());
        const parado = desligar(atual, new Date().toISOString());
        await loja().salvar(parado);
        return texto({ aviso: "Aluno parado.", ...resumo(parado) });
      },
    }),

    definir({
      nome: "status_aluno",
      titulo: "Status do aluno de modelagem",
      descricao: "Mostra em que fase está o aluno, a melhor nota da rodada, as habilidades aceitas e os últimos eventos.",
      somenteLeitura: true,
      schema: {},
      executar: async () => texto(resumo(await estadoAtual(loja()))),
    }),

    definir({
      nome: "aluno_passo",
      titulo: "Executar um passo do aluno",
      descricao:
        "Roda uma fase do aluno de modelagem (estudar, modelar, avaliar ou criar habilidade). Não faz nada se o aluno estiver parado. Cada chamada é curta para caber no limite de tempo do servidor.",
      schema: {},
      executar: async () => {
        const { estado, passos } = await comOrcamento(50_000, () => executarPassosAluno(criarDepsAluno(ferramentas), loja()));
        if (!estado) return texto({ aviso: "Aluno ainda não foi iniciado. Use iniciar_aluno." });
        return texto({ passos_nesta_chamada: passos, ...resumo(estado) });
      },
    }),
  ];
}

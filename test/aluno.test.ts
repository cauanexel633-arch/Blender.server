import { describe, expect, it } from "vitest";
import { CURRICULO, MAX_RODADAS, desligar, estadoInicial, ligar, passoAluno, type Avaliacao3d, type DepsAluno, type EstadoAluno } from "../src/aluno/motor.js";

const AGORA = "2026-12-01T21:00:00.000Z";

/** Dependências falsas: notas e habilidades vêm de filas, na ordem das chamadas. */
function depsFalsas(notas: number[], candidatas: ({ titulo: string; texto: string } | null)[]) {
  let contadorCena = 0;
  const notasRestantes = [...notas];
  const candidatasRestantes = [...candidatas];
  const chamadasAgente: string[] = [];
  const deps: DepsAluno = {
    agente: async (opcoes) => {
      chamadasAgente.push(opcoes.instrucao);
      return { resposta: "estudo de teste" };
    },
    ferramentasDeEstudo: () => [],
    ferramentasDeModelagem: () => [],
    criarCena: async (nome) => `cena-${++contadorCena}-${nome.length}`,
    cenaTemObjetos: async () => true,
    avaliar: async (): Promise<Avaliacao3d> => {
      const nota = notasRestantes.shift();
      if (nota === undefined) throw new Error("sem nota na fila");
      return { nota, erros: ["proporção errada"], melhorias: ["ajustar altura"] };
    },
    criarHabilidade: async () => (candidatasRestantes.length ? candidatasRestantes.shift()! : null),
    agora: () => AGORA,
  };
  return { deps, chamadasAgente };
}

async function rodarAte(deps: DepsAluno, estado: EstadoAluno, limite = 100): Promise<EstadoAluno> {
  let atual = estado;
  for (let i = 0; i < limite && atual.ligado; i++) atual = await passoAluno(deps, atual);
  return atual;
}

describe("aluno de modelagem 3D", () => {
  it("desligado não faz nada", async () => {
    const { deps, chamadasAgente } = depsFalsas([], []);
    const estado = estadoInicial("aluno", AGORA);
    const depois = await passoAluno(deps, estado);
    expect(depois).toBe(estado);
    expect(chamadasAgente).toHaveLength(0);
  });

  it("ligar escolhe o exercício do currículo", () => {
    const ligado = ligar(estadoInicial("aluno", AGORA), AGORA);
    expect(ligado.ligado).toBe(true);
    expect(ligado.exercicio).toEqual(CURRICULO[0]);
    expect(ligado.status).toBe("estudando");
  });

  it("habilidade que melhora a nota é mantida e o aluno para em 10", async () => {
    // base 6 → candidata 1 → teste 8 (mantida) → candidata 2 → teste 10 (formado)
    const { deps } = depsFalsas([6, 8, 10], [
      { titulo: "Medir antes", texto: "Meça a altura antes de extrudar." },
      { titulo: "Simetria", texto: "Use espelhamento para as pernas." },
    ]);
    const final = await rodarAte(deps, ligar(estadoInicial("aluno", AGORA), AGORA));
    expect(final.status).toBe("formado");
    expect(final.ligado).toBe(false);
    expect(final.melhor_nota).toBe(10);
    expect(final.habilidades.map((h) => h.titulo)).toEqual(["Medir antes", "Simetria"]);
    expect(final.indice).toBe(1);
  });

  it("habilidade que piora a nota é apagada, não entra nas habilidades", async () => {
    // base 7 → candidata ruim → teste 5 (apagada) → candidata boa → teste 9 (mantida), rodada limita
    const { deps } = depsFalsas([7, 5, 9], [
      { titulo: "Ruim", texto: "passo que atrapalha" },
      { titulo: "Boa", texto: "passo que ajuda" },
    ]);
    const estado = await rodarAte(deps, ligar(estadoInicial("aluno", AGORA), AGORA));
    expect(estado.habilidades.map((h) => h.titulo)).toEqual(["Boa"]);
    expect(estado.melhor_nota).toBe(9);
    expect(estado.historico.some((h) => h.acao.includes('"Ruim" apagada'))).toBe(true);
  });

  it("sem habilidade que suba a nota, para ao chegar ao limite de rodadas", async () => {
    const notas = [6, ...Array(MAX_RODADAS + 2).fill(6)];
    const candidatas = Array(MAX_RODADAS + 2).fill({ titulo: "Inútil", texto: "nada muda" });
    const { deps } = depsFalsas(notas, candidatas);
    const final = await rodarAte(deps, ligar(estadoInicial("aluno", AGORA), AGORA));
    expect(final.status).toBe("limite_de_rodadas");
    expect(final.ligado).toBe(false);
    expect(final.habilidades).toHaveLength(0);
  });

  it("guarda um resumo do estudo, limitado em tamanho", async () => {
    const { deps } = depsFalsas([10], []);
    const depois = await passoAluno(deps, ligar(estadoInicial("aluno", AGORA), AGORA));
    expect(depois.fase).toBe("modelar_base");
    expect(depois.estudo).toBe("estudo de teste");
  });

  it("cena que fica vazia não é avaliada e conta como rodada perdida até o limite", async () => {
    const { deps } = depsFalsas([], []);
    const vazias = { ...deps, cenaTemObjetos: async () => false };
    const estado = await rodarAte(vazias, ligar(estadoInicial("aluno", AGORA), AGORA));
    expect(estado.status).toBe("limite_de_rodadas");
    expect(estado.melhor_nota).toBe(0);
    expect(estado.historico.some((h) => h.acao.includes("cena ficou vazia"))).toBe(true);
  });

  it("desligar para o aluno e mantém as habilidades", async () => {
    const { deps } = depsFalsas([6, 8], [{ titulo: "Medir", texto: "meça" }]);
    let estado = ligar(estadoInicial("aluno", AGORA), AGORA);
    for (let i = 0; i < 5; i++) estado = await passoAluno(deps, estado);
    const parado = desligar(estado, AGORA);
    expect(parado.ligado).toBe(false);
    expect(parado.status).toBe("parado");
    expect(parado.habilidades).toEqual(estado.habilidades);
  });
});

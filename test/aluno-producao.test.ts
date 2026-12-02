import { describe, expect, it } from "vitest";
import { LojaMemoriaAluno } from "../src/aluno/loja.js";
import { executarPassoAluno, executarPassosAluno, habilidadesAprendidas } from "../src/aluno/producao.js";
import { estadoInicial, ligar, type DepsAluno } from "../src/aluno/motor.js";

const AGORA = "2026-12-01T21:00:00.000Z";

function depsSimples(): DepsAluno {
  return {
    agente: async () => ({ resposta: "estudo" }),
    ferramentasDeEstudo: () => [],
    ferramentasDeModelagem: () => [],
    criarCena: async () => "cena-1",
    cenaTemObjetos: async () => true,
    avaliar: async () => ({ nota: 10, erros: [], melhorias: [] }),
    criarHabilidade: async () => null,
    agora: () => AGORA,
  };
}

describe("loja e produção do aluno", () => {
  it("loja em memória devolve cópias, não referências", async () => {
    const loja = new LojaMemoriaAluno();
    const estado = estadoInicial("aluno", AGORA);
    await loja.salvar(estado);
    const lido = await loja.obter();
    expect(lido).toEqual(estado);
    expect(lido).not.toBe(estado);
  });

  it("executarPassoAluno grava o novo estado quando ligado", async () => {
    const loja = new LojaMemoriaAluno();
    await loja.salvar(ligar(estadoInicial("aluno", AGORA), AGORA));
    const novo = await executarPassoAluno(depsSimples(), loja);
    expect(novo?.fase).toBe("modelar_base");
    expect((await loja.obter())?.fase).toBe("modelar_base");
  });

  it("não grava nada quando o aluno está desligado", async () => {
    const loja = new LojaMemoriaAluno();
    const parado = estadoInicial("aluno", AGORA);
    await loja.salvar(parado);
    const retorno = await executarPassoAluno(depsSimples(), loja);
    expect(retorno).toEqual(parado);
    expect(await loja.obter()).toEqual(parado);
  });

  it("executarPassosAluno roda as fases seguidas até formar (fora de orçamento, sem limite de tempo)", async () => {
    const loja = new LojaMemoriaAluno();
    await loja.salvar(ligar(estadoInicial("aluno", AGORA), AGORA));
    const { estado, passos } = await executarPassosAluno(depsSimples(), loja);
    // estudar → modelar_base → avaliar_base (nota 10) → formado
    expect(passos).toBe(3);
    expect(estado?.status).toBe("formado");
    expect((await loja.obter())?.status).toBe("formado");
  });

  it("executarPassosAluno não faz nada quando parado", async () => {
    const loja = new LojaMemoriaAluno();
    await loja.salvar(estadoInicial("aluno", AGORA));
    const { passos } = await executarPassosAluno(depsSimples(), loja);
    expect(passos).toBe(0);
  });

  it("sem estado salvo devolve null", async () => {
    expect(await executarPassoAluno(depsSimples(), new LojaMemoriaAluno())).toBeNull();
  });

  it("habilidadesAprendidas lista só as aceitas, com nota", async () => {
    const loja = new LojaMemoriaAluno();
    expect(await habilidadesAprendidas(loja)).toBe("");
    await loja.salvar({
      ...estadoInicial("aluno", AGORA),
      habilidades: [{ titulo: "Medir antes", texto: "Meça a altura.", nota: 8, rodada: 1 }],
    });
    expect(await habilidadesAprendidas(loja)).toBe("- Medir antes (nota 8): Meça a altura.");
  });
});

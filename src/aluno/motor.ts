/**
 * Aluno de modelagem 3D: um agente que estuda, modela, é avaliado e cria habilidades.
 *
 * Ciclo (um passo por chamada, para caber no limite de tempo do servidor):
 *   estudar → modelar_base → avaliar_base → [criar_habilidade → modelar_teste → avaliar_teste]*
 * - Cada habilidade candidata é testada: se a nota sobe, fica; se não sobe (ou cai), é apagada.
 * - Para quando a nota chega a 10 (status formado), ou quando acaba o limite de rodadas.
 * - As habilidades aceitas ficam disponíveis para o agente de modelagem.
 */

import type { Ferramenta } from "../ferramentas/tipos.js";
import { textoKit } from "../habilidades/kit.js";

export const NOTA_ALVO = 10;
export const MAX_RODADAS = 6;
export const LIMITE_ESTUDO_CHARS = 3000;

export const CURRICULO: { titulo: string; pedido: string }[] = [
  { titulo: "Caneca com alça", pedido: "uma caneca de cerâmica com alça, altura 100 mm e diâmetro 80 mm" },
  { titulo: "Cadeira de madeira", pedido: "cadeira de madeira simples com encosto, assento e quatro pés, medidas reais de cadeira de sala" },
  { titulo: "Mesa com quatro pés", pedido: "mesa de jantar retangular com tampo e quatro pernas, medidas reais" },
  { titulo: "Vaso torneado", pedido: "vaso de cerâmica torneado, base estreita e boca larga" },
  { titulo: "Garrafa", pedido: "garrafa de vidro com gargalo, corpo cilíndrico e base plana" },
];

export type Fase = "estudar" | "modelar_base" | "avaliar_base" | "criar_habilidade" | "modelar_teste" | "avaliar_teste";
export type Status = "parado" | "estudando" | "formado" | "limite_de_rodadas";

export interface Exercicio {
  titulo: string;
  pedido: string;
}

export interface Habilidade {
  titulo: string;
  texto: string;
  nota: number;
  rodada: number;
}

export interface Avaliacao3d {
  nota: number;
  erros: string[];
  melhorias: string[];
}

export interface EntradaHistorico {
  rodada: number;
  fase: Fase;
  nota?: number;
  acao: string;
  em: string;
}

export interface EstadoAluno {
  id: string;
  ligado: boolean;
  status: Status;
  exercicio: Exercicio | null;
  indice: number;
  fase: Fase;
  rodada: number;
  melhor_nota: number;
  objeto_id: string | null;
  objeto_teste_id: string | null;
  estudo: string;
  erros: string[];
  melhorias: string[];
  candidata: { titulo: string; texto: string } | null;
  habilidades: Habilidade[];
  historico: EntradaHistorico[];
  atualizado_em: string;
}

export interface DepsAluno {
  agente(opcoes: { instrucao: string; ferramentas: Ferramenta[]; maxPassos: number }): Promise<{ resposta: string }>;
  ferramentasDeEstudo(): Ferramenta[];
  ferramentasDeModelagem(): Ferramenta[];
  criarCena(nome: string): Promise<string>;
  /** Confere se a cena tem pelo menos um objeto visível (sem isso, a renderização falha). */
  cenaTemObjetos(cenaId: string): Promise<boolean>;
  avaliar(cenaId: string, pedido: string): Promise<Avaliacao3d>;
  criarHabilidade(erros: string[], melhorias: string[], estudo: string): Promise<{ titulo: string; texto: string } | null>;
  agora(): string;
}

const LIMITE_HISTORICO = 200;

export function estadoInicial(id: string, agora: string): EstadoAluno {
  return {
    id,
    ligado: false,
    status: "parado",
    exercicio: null,
    indice: 0,
    fase: "estudar",
    rodada: 1,
    melhor_nota: 0,
    objeto_id: null,
    objeto_teste_id: null,
    estudo: "",
    erros: [],
    melhorias: [],
    candidata: null,
    habilidades: [],
    historico: [],
    atualizado_em: agora,
  };
}

/** Liga o aluno no próximo exercício do currículo. As habilidades aprendidas são mantidas. */
export function ligar(estado: EstadoAluno, agora: string): EstadoAluno {
  const exercicio = CURRICULO[estado.indice % CURRICULO.length];
  return {
    ...estado,
    ligado: true,
    status: "estudando",
    exercicio,
    fase: "estudar",
    rodada: 1,
    melhor_nota: 0,
    objeto_id: null,
    objeto_teste_id: null,
    estudo: "",
    erros: [],
    melhorias: [],
    candidata: null,
    atualizado_em: agora,
  };
}

export function desligar(estado: EstadoAluno, agora: string): EstadoAluno {
  return { ...estado, ligado: false, status: "parado", atualizado_em: agora };
}

export function habilidadesAtivas(estado: EstadoAluno): string {
  if (estado.habilidades.length === 0) return "(nenhuma ainda)";
  return estado.habilidades.map((h) => `- ${h.titulo}: ${h.texto}`).join("\n");
}

function registrar(estado: EstadoAluno, fase: Fase, acao: string, agora: string, nota?: number): EstadoAluno {
  const entrada: EntradaHistorico = { rodada: estado.rodada, fase, acao, em: agora, ...(nota !== undefined ? { nota } : {}) };
  return { ...estado, historico: [...estado.historico, entrada].slice(-LIMITE_HISTORICO), atualizado_em: agora };
}

function formar(estado: EstadoAluno, agora: string): EstadoAluno {
  const concluido = registrar(estado, estado.fase, `formado com nota ${estado.melhor_nota}`, agora, estado.melhor_nota);
  return { ...concluido, ligado: false, status: "formado", indice: estado.indice + 1, fase: "estudar" };
}

function encerrarSemNota(estado: EstadoAluno, agora: string): EstadoAluno {
  const parado = registrar(estado, estado.fase, `limite de ${MAX_RODADAS} rodadas, parou com nota ${estado.melhor_nota}`, agora);
  return { ...parado, ligado: false, status: "limite_de_rodadas" };
}

/** Executa uma fase. Devolve o novo estado; o chamador grava. */
export async function passoAluno(deps: DepsAluno, estado: EstadoAluno): Promise<EstadoAluno> {
  if (!estado.ligado || !estado.exercicio) return estado;
  const agora = deps.agora();
  const ex = estado.exercicio;

  switch (estado.fase) {
    case "estudar": {
      const r = await deps.agente({
        instrucao:
          `Você é um aluno de modelagem 3D estudando: ${ex.pedido}.\n` +
          "Pesquise na internet tutoriais e medidas reais com pesquisar_web, e leia as melhores páginas com ler_pagina.\n" +
          "Responda com até 12 passos objetivos (proporções, medidas, ordem de construção) e cite as URLs usadas.",
        ferramentas: deps.ferramentasDeEstudo(),
        maxPassos: 6,
      });
      const proximo = { ...estado, estudo: r.resposta.slice(0, LIMITE_ESTUDO_CHARS), fase: "modelar_base" as Fase };
      return registrar(proximo, "estudar", "estudou o exercício", agora);
    }

    case "modelar_base": {
      const cena = await deps.criarCena(`${ex.titulo} (rodada ${estado.rodada})`);
      const modelou = await modelarCena(deps, cena, ex.pedido, instrucaoModelar(ex.pedido, cena, estado.estudo, habilidadesAtivas(estado)));
      if (!modelou) return rodadaPerdida(estado, agora, {});
      const proximo = { ...estado, objeto_id: cena, fase: "avaliar_base" as Fase };
      return registrar(proximo, "modelar_base", "modelou a base", agora);
    }

    case "avaliar_base": {
      const av = await deps.avaliar(estado.objeto_id!, ex.pedido);
      const proximo = { ...estado, melhor_nota: av.nota, erros: av.erros, melhorias: av.melhorias };
      const com = registrar(proximo, "avaliar_base", "avaliou a base", agora, av.nota);
      if (av.nota >= NOTA_ALVO) return formar(com, agora);
      if (estado.rodada >= MAX_RODADAS) return encerrarSemNota(com, agora);
      return { ...com, fase: "criar_habilidade" };
    }

    case "criar_habilidade": {
      const candidata = await deps.criarHabilidade(estado.erros, estado.melhorias, estado.estudo);
      if (!candidata) {
        const semCandidata = registrar({ ...estado, rodada: estado.rodada + 1 }, "criar_habilidade", "não gerou habilidade válida", agora);
        if (semCandidata.rodada > MAX_RODADAS) return encerrarSemNota(semCandidata, agora);
        return { ...semCandidata, fase: "criar_habilidade" };
      }
      const proximo = { ...estado, candidata, fase: "modelar_teste" as Fase };
      return registrar(proximo, "criar_habilidade", `criou a habilidade "${candidata.titulo}"`, agora);
    }

    case "modelar_teste": {
      const cena = await deps.criarCena(`${ex.titulo} (teste rodada ${estado.rodada})`);
      const habilidades = [...habilidadesAtivas(estado).split("\n").filter((l) => l !== "(nenhuma ainda)"), `- ${estado.candidata!.titulo}: ${estado.candidata!.texto}`];
      const modelou = await modelarCena(deps, cena, ex.pedido, instrucaoModelar(ex.pedido, cena, estado.estudo, habilidades.join("\n")));
      if (!modelou) return rodadaPerdida(estado, agora, { candidata: null, fase: "criar_habilidade" });
      const proximo = { ...estado, objeto_teste_id: cena, fase: "avaliar_teste" as Fase };
      return registrar(proximo, "modelar_teste", "modelou com a habilidade candidata", agora);
    }

    case "avaliar_teste": {
      const av = await deps.avaliar(estado.objeto_teste_id!, ex.pedido);
      const candidata = estado.candidata!;
      let proximo: EstadoAluno;
      let acao: string;
      if (av.nota > estado.melhor_nota) {
        const habilidade: Habilidade = { titulo: candidata.titulo, texto: candidata.texto, nota: av.nota, rodada: estado.rodada };
        proximo = {
          ...estado,
          habilidades: [...estado.habilidades, habilidade],
          melhor_nota: av.nota,
          objeto_id: estado.objeto_teste_id,
          erros: av.erros,
          melhorias: av.melhorias,
        };
        acao = `habilidade "${candidata.titulo}" mantida (${estado.melhor_nota} → ${av.nota})`;
      } else {
        proximo = { ...estado };
        acao = `habilidade "${candidata.titulo}" apagada (nota ${estado.melhor_nota} → ${av.nota})`;
      }
      proximo = { ...proximo, candidata: null, objeto_teste_id: null, rodada: estado.rodada + 1, fase: "criar_habilidade" };
      const com = registrar(proximo, "avaliar_teste", acao, agora, av.nota);
      if (proximo.melhor_nota >= NOTA_ALVO) return formar(com, agora);
      if (com.rodada > MAX_RODADAS) return encerrarSemNota(com, agora);
      return com;
    }
  }
}

/** Rodada que não gerou modelo: conta como tentativa perdida, sem avaliar nem gravar habilidade. */
function rodadaPerdida(estado: EstadoAluno, agora: string, extra: Partial<EstadoAluno>): EstadoAluno {
  const perdida = registrar({ ...estado, ...extra, rodada: estado.rodada + 1 }, estado.fase, "cena ficou vazia; rodada perdida", agora);
  return perdida.rodada > MAX_RODADAS ? encerrarSemNota(perdida, agora) : perdida;
}

/** Modela na cena. Se ela ficar sem objetos, tenta de novo com instrução curta. Devolve false se continuar vazia. */
async function modelarCena(deps: DepsAluno, cena: string, pedido: string, instrucao: string): Promise<boolean> {
  await deps.agente({ instrucao, ferramentas: deps.ferramentasDeModelagem(), maxPassos: 8 });
  if (await deps.cenaTemObjetos(cena)) return true;
  await deps.agente({
    instrucao:
      `Continue na cena cena_id="${cena}". NÃO faça consultas. Crie agora as formas com criar_primitiva, criar_revolucao ou criar_extrusao: ${pedido}. ` +
      'Ao terminar, responda "pronto" e uma frase.',
    ferramentas: deps.ferramentasDeModelagem(),
    maxPassos: 8,
  });
  return deps.cenaTemObjetos(cena);
}

function instrucaoModelar(pedido: string, cena: string, estudo: string, habilidades: string): string {
  const kit = textoKit("3d");
  return (
    (kit ? `${kit}\n\n` : "") +
    `Você é um modelador 3D. Modele: ${pedido}.\n` +
    `Use SOMENTE a cena cena_id="${cena}" em todas as ferramentas.\n` +
    `Siga estas habilidades aprendidas:\n${habilidades}\n` +
    (estudo ? `Referência de estudo:\n${estudo}\n` : "") +
    "Termine com uma resposta curta descrevendo o que modelou."
  );
}

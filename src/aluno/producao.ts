import { executarAgente } from "../agentes/agente.js";
import { tempoRestanteMs } from "../agentes/orcamento.js";
import { escolherProvedor, type Passo, type Provedor } from "../agentes/provedores.js";
import { extrairJson } from "../equipe/fluxo.js";
import { paraAgente } from "../ferramentas/imagem.js";
import type { Conteudo, Ferramenta } from "../ferramentas/tipos.js";
import { ID_ALUNO, obterLojaAluno, type LojaAluno } from "./loja.js";
import { passoAluno, estadoInicial, type Avaliacao3d, type DepsAluno, type EstadoAluno } from "./motor.js";

const NOMES_ESTUDO = ["pesquisar_web", "ler_pagina"];
const NOMES_MODELAGEM = [
  "criar_primitiva",
  "criar_extrusao",
  "criar_revolucao",
  "criar_booleana",
  "transformar",
  "editar_objeto",
  "duplicar_objeto",
  "inspecionar_cena",
  "obter_cena",
  "definir_material",
  "aplicar_textura",
];

const SISTEMA_AVALIADOR_ALUNO =
  "Você é um avaliador independente de modelagem 3D. Compare a imagem do modelo com o pedido, com rigor em proporções e medidas. " +
  "Responda SOMENTE com JSON: {\"nota\": 0-10, \"erros\": [\"...\"], \"melhorias\": [\"...\"]}. 10 é perfeito.";

const SISTEMA_HABILIDADE =
  "Você é um aluno de modelagem 3D que aprende com correções. Crie UMA habilidade curta, concreta e verificável. " +
  "Responda SOMENTE com JSON: {\"titulo\": \"...\", \"texto\": \"...\"}.";

function escolher(ferramentas: Ferramenta[], nomes: string[]): Ferramenta[] {
  return nomes
    .map((n) => ferramentas.find((f) => f.nome === n))
    .filter((f): f is Ferramenta => Boolean(f))
    .map(paraAgente);
}

function textoDo(conteudo: Conteudo[]): string {
  const bloco = conteudo.find((c) => c.type === "text");
  return bloco && bloco.type === "text" ? bloco.text : "";
}

/** Pede JSON ao modelo; repete uma vez com instrução mais firme se a resposta não tiver JSON. */
async function pedirJson(sistema: string, instrucao: string, historico: Passo[] = []): Promise<unknown> {
  const provedor: Provedor = escolherProvedor();
  const ler = async (texto: string) => {
    const turno = await provedor.enviar(sistema, [], texto, historico);
    return extrairJson(turno.textos.join("\n"));
  };
  const primeiro = await ler(instrucao);
  if (primeiro !== null) return primeiro;
  return ler(`${instrucao}\n\nSUA RESPOSTA ANTERIOR NÃO TINHA JSON VÁLIDO. Responda somente com o JSON pedido.`);
}

/** Renderiza a cena e pede a nota a um avaliador independente. Sem nota válida, lança erro (o estado não avança). */
export async function avaliarCena(cenaId: string, pedido: string, render: Ferramenta): Promise<Avaliacao3d> {
  const argumentos = { cena_id: cenaId, formato: "imagem" };
  const imagem = await render.executar(argumentos);
  const historico: Passo[] = [
    { tipo: "assistente", textos: [], chamadas: [{ id: "render", nome: render.nome, argumentos }] },
    { tipo: "resultados", itens: [{ id: "render", nome: render.nome, conteudo: imagem, erro: false }] },
  ];
  const instrucao = `PEDIDO: ${pedido}\nVeja a imagem anexada e responda com o JSON.`;
  const json = (await pedirJson(SISTEMA_AVALIADOR_ALUNO, instrucao, historico)) as Record<string, unknown> | null;
  if (!json || typeof json.nota !== "number") throw new Error("avaliador não devolveu nota válida");
  const lista = (v: unknown) => (Array.isArray(v) ? v.map(String).slice(0, 8) : []);
  return {
    nota: Math.min(10, Math.max(0, json.nota)),
    erros: lista(json.erros),
    melhorias: lista(json.melhorias),
  };
}

/** Cria uma habilidade candidata a partir dos erros apontados. Devolve null se a resposta não servir. */
export async function criarHabilidade(
  erros: string[],
  melhorias: string[],
  estudo: string,
): Promise<{ titulo: string; texto: string } | null> {
  const instrucao =
    `Erros apontados no modelo:\n${erros.map((e) => `- ${e}`).join("\n") || "- (nenhum listado)"}\n` +
    `Pontos de melhoria:\n${melhorias.map((m) => `- ${m}`).join("\n") || "- (nenhum listado)"}\n` +
    `Referência de estudo:\n${estudo.slice(0, 1500)}\n\n` +
    "Crie uma habilidade que ajude a corrigir o ponto mais importante.";
  const json = (await pedirJson(SISTEMA_HABILIDADE, instrucao)) as Record<string, unknown> | null;
  if (!json || typeof json !== "object") return null;
  const titulo = String(json.titulo ?? "").trim().slice(0, 80);
  const texto = String(json.texto ?? "").trim().slice(0, 800);
  return titulo && texto ? { titulo, texto } : null;
}

/** Dependências reais do aluno. `ferramentas` é recebido por parâmetro para evitar importação circular. */
export function criarDepsAluno(ferramentas: () => Ferramenta[]): DepsAluno {
  const achar = (nome: string): Ferramenta => {
    const f = ferramentas().find((x) => x.nome === nome);
    if (!f) throw new Error(`ferramenta ${nome} indisponível`);
    return f;
  };
  return {
    agente: (opcoes) => executarAgente(opcoes),
    ferramentasDeEstudo: () => escolher(ferramentas(), NOMES_ESTUDO),
    ferramentasDeModelagem: () => escolher(ferramentas(), NOMES_MODELAGEM),
    criarCena: async (nome) => {
      const dados = JSON.parse(textoDo(await achar("criar_cena").executar({ nome: `${nome} (aluno)` })));
      if (typeof dados.cena_id !== "string") throw new Error("criar_cena não devolveu cena_id");
      return dados.cena_id;
    },
    cenaTemObjetos: async (cenaId) => {
      const dados = JSON.parse(textoDo(await achar("inspecionar_cena").executar({ cena_id: cenaId })));
      return Number(dados.objetos_visiveis) > 0;
    },
    avaliar: (cenaId, pedido) => avaliarCena(cenaId, pedido, achar("renderizar_cena")),
    criarHabilidade,
    agora: () => new Date().toISOString(),
  };
}

/** Texto das habilidades aceitas, para o agente que modela e para consultar_habilidades. Vazio se não houver. */
export async function habilidadesAprendidas(loja: LojaAluno = obterLojaAluno()): Promise<string> {
  const estado = await loja.obter();
  if (!estado || estado.habilidades.length === 0) return "";
  return estado.habilidades.map((h) => `- ${h.titulo} (nota ${h.nota}): ${h.texto}`).join("\n");
}

/** Estado atual, ou um estado novo parado se o aluno nunca foi iniciado. */
export async function estadoAtual(loja: LojaAluno = obterLojaAluno()): Promise<EstadoAluno> {
  return (await loja.obter()) ?? estadoInicial(ID_ALUNO, new Date().toISOString());
}

/**
 * Roda fases seguidas enquanto o aluno estiver ligado e sobrar tempo no orçamento da chamada.
 * Assim um disparo avança bem mais do que uma fase, sem depender de muitos agendamentos.
 */
export async function executarPassosAluno(
  deps: DepsAluno,
  loja: LojaAluno = obterLojaAluno(),
  margemMs = 25_000,
): Promise<{ estado: EstadoAluno | null; passos: number }> {
  const inicial = await loja.obter();
  if (!inicial?.ligado) return { estado: inicial, passos: 0 };
  let estado: EstadoAluno | null = await executarPassoAluno(deps, loja);
  let passos = 1;
  while (estado?.ligado) {
    const restante = tempoRestanteMs();
    if (restante !== null && restante < margemMs) break;
    estado = await executarPassoAluno(deps, loja);
    passos++;
  }
  return { estado, passos };
}

/** Guarda contra dois passos ao mesmo tempo nesta instância (o estado seria sobrescrito). */
let executando = false;

/** Roda uma fase do aluno e grava o resultado. Sem efeito se o aluno estiver desligado. */
export async function executarPassoAluno(deps: DepsAluno, loja: LojaAluno = obterLojaAluno()): Promise<EstadoAluno | null> {
  if (executando) throw new Error("o aluno já está executando um passo; tente de novo em instantes");
  executando = true;
  try {
    const estado = await loja.obter();
    if (!estado) return null;
    const novo = await passoAluno(deps, estado);
    if (novo !== estado) await loja.salvar(novo);
    return novo;
  } finally {
    executando = false;
  }
}

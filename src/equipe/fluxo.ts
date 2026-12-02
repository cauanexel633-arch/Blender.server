import { randomBytes } from "node:crypto";
import type { Conteudo, Ferramenta } from "../ferramentas/tipos.js";
import { paraAgente } from "../ferramentas/imagem.js";
import type { Passo, Provedor } from "../agentes/provedores.js";
import { urlVisualizador, type TipoVisualizacao } from "../visualizador/token.js";
import type { LojaEquipes } from "./loja.js";
import { tempoRestanteMs } from "../agentes/orcamento.js";
import { buscarIcones, buscarPolyHaven, type ItemBiblioteca } from "../biblioteca/buscar.js";
import { textoKit } from "../habilidades/kit.js";

export type Area = "3d" | "2d" | "interface";
export const MAX_TENTATIVAS = 3;
export const NOTA_MINIMA = 7;

/** Ferramentas e comandos de cada área, usados pelos agentes. */
const CONFIG_AREA: Record<
  Area,
  { base: string; tipoVisualizacao: TipoVisualizacao; chaveId: string; render: string; argsRender: (id: string) => Record<string, unknown>; modelar: string[]; cores: string[]; texturas: string[]; argsBase: Record<string, unknown> }
> = {
  "3d": {
    base: "criar_cena",
    tipoVisualizacao: "cena",
    chaveId: "cena_id",
    render: "renderizar_cena",
    argsRender: (id) => ({ cena_id: id, formato: "imagem" }),
    argsBase: {},
    modelar: ["criar_primitiva", "criar_extrusao", "criar_revolucao", "criar_booleana", "transformar", "editar_objeto", "duplicar_objeto", "inspecionar_cena", "obter_cena"],
    cores: ["definir_material", "editar_objeto", "inspecionar_cena", "obter_cena"],
    texturas: ["aplicar_textura", "definir_material", "inspecionar_cena", "obter_cena"],
  },
  "2d": {
    base: "criar_desenho",
    tipoVisualizacao: "desenho",
    chaveId: "desenho_id",
    render: "renderizar_desenho",
    argsRender: (id) => ({ desenho_id: id, formato: "imagem" }),
    argsBase: { largura: 800, altura: 600 },
    modelar: ["adicionar_forma", "adicionar_imagem", "adicionar_pixelart", "editar_elemento", "mover_camada", "obter_desenho"],
    cores: ["adicionar_pixelart", "adicionar_forma", "editar_elemento", "mover_camada", "obter_desenho"],
    texturas: ["adicionar_pixelart", "adicionar_imagem", "obter_desenho"],
  },
  interface: {
    base: "criar_interface",
    tipoVisualizacao: "interface",
    chaveId: "interface_id",
    render: "gerar_preview_interface",
    argsRender: (id) => ({ interface_id: id, formato: "imagem" }),
    argsBase: { largura: 800, altura: 600 },
    modelar: ["adicionar_elemento_ui", "editar_elemento_ui", "mover_elemento_ui", "duplicar_elemento_ui", "listar_propriedades_ui", "obter_interface"],
    cores: ["editar_elemento_ui", "obter_interface"],
    texturas: ["editar_elemento_ui", "obter_interface"],
  },
};

export const ETAPAS = ["sugerir", "modelar", "cores", "texturas", "avaliar_1", "avaliar_2", "avaliar_3", "decidir"] as const;
export type Etapa = (typeof ETAPAS)[number] | "concluido";

export interface Sugestao {
  titulo: string;
  tipo: "modelo3d" | "textura" | "hdri" | "icone" | "referencia";
  termo_busca: string;
  como_criar: string[];
  links: { titulo: string; url: string; licenca: string }[];
}

export interface Avaliacao {
  tentativa: number;
  avaliador: number;
  nota: number;
  motivo: string;
  correcoes: string;
}

export interface JobEquipe {
  id: string;
  area: Area;
  pedido: string;
  etapa: Etapa;
  tentativa: number;
  status: "em_andamento" | "aprovado" | "encerrado_sem_aprovacao";
  briefing: Record<string, unknown>;
  sugestoes: Sugestao[];
  objeto_id: string | null;
  feedback: string;
  avaliacoes: Avaliacao[];
  historico: { tentativa: number; media: number | null; resultado: string }[];
  criado_em: string;
  atualizado_em: string;
}

export interface DepsEquipe {
  provedor: () => Provedor;
  agente: (opcoes: { instrucao: string; ferramentas: Ferramenta[]; maxPassos: number }) => Promise<{ resposta: string; ferramentas_usadas?: string[]; limite_atingido?: boolean }>;
  ferramentas: () => Ferramenta[];
  loja: LojaEquipes;
  pesquisar?: (sugestao: Sugestao) => Promise<ItemBiblioteca[]>;
  /** Habilidades aprendidas pelo aluno de modelagem; usadas na modelagem 3D. Vazio se não houver. */
  habilidades?: () => Promise<string>;
}

/* ------------------------------ utilitários ------------------------------ */

/** Extrai o primeiro JSON (objeto ou lista) de um texto de modelo; null se não houver. */
export function extrairJson(texto: string): unknown {
  const inicio = texto.search(/[\[{]/);
  if (inicio < 0) return null;
  const fim = Math.max(texto.lastIndexOf("}"), texto.lastIndexOf("]"));
  if (fim < inicio) return null;
  try {
    return JSON.parse(texto.slice(inicio, fim + 1));
  } catch {
    return null;
  }
}

export const media = (notas: number[]): number | null =>
  notas.length === 0 ? null : Math.round((notas.reduce((a, b) => a + b, 0) / notas.length) * 10) / 10;

/** Aprovado quando a média é acima de NOTA_MINIMA (7). */
export const aprovado = (m: number | null): boolean => m !== null && m > NOTA_MINIMA;

export function proximaEtapa(etapa: Etapa): Etapa {
  if (etapa === "concluido") return "concluido";
  const i = ETAPAS.indexOf(etapa);
  return i < 0 || i === ETAPAS.length - 1 ? "concluido" : ETAPAS[i + 1];
}

const SISTEMA_INTERPRETACAO =
  "Você interpreta pedidos de criação visual (3D, 2D ou interface). Responda SOMENTE com JSON: " +
  '{"objetivo": "...", "elementos": ["..."], "estilo": "...", "medidas": "...", "cores": ["#rrggbb"], "restricoes": ["..."], "criterios_de_aceite": ["..."]}. ' +
  "Preencha com o que o pedido diz e deduza o razoável, sem inventar detalhes técnicos.";

const SISTEMA_SUGESTOES =
  "Você é consultor de criação visual. Com o briefing, indique EXATAMENTE 5 referências ou recursos que melhor ajudam a criar o trabalho. " +
  "Responda SOMENTE com um JSON array de 5 itens: " +
  '{"titulo": "...", "tipo": "modelo3d|textura|hdri|icone|referencia", "termo_busca": "termo em inglês", "como_criar": ["passo 1", "passo 2", "..."]}. ' +
  "termo_busca deve servir para buscar em bibliotecas (Poly Haven, Iconify).";

const SISTEMA_AVALIADOR =
  "Você é um avaliador independente de criação visual. Veja a imagem do resultado e compare com o briefing. " +
  "Dê uma nota de 0 a 10 para a sua lente. Responda SOMENTE com JSON: " +
  '{"nota": 0-10, "motivo": "...", "correcoes": "o que mudar, em passos objetivos"}. Seja rigoroso: 10 é perfeito.';

const LENTES = [
  "Lente 1, fidelidade ao pedido: o resultado faz exatamente o que foi pedido e cumpre os critérios de aceite?",
  "Lente 2, forma e composição: proporções, organização, legibilidade e qualidade de construção.",
  "Lente 3, cor, textura e acabamento: harmonia de cores, materiais, detalhes e aparência profissional.",
];

/* ------------------------------ etapas ------------------------------ */

async function textoDoProvedor(provedor: Provedor, sistema: string, instrucao: string, historico: Passo[] = []): Promise<string> {
  const turno = await provedor.enviar(sistema, [], instrucao, historico);
  return turno.textos.join("\n");
}

/** Pede JSON ao modelo; se a resposta não tiver JSON válido, repete uma vez com instrução mais firme. */
async function pedirJson(provedor: Provedor, sistema: string, instrucao: string, historico: Passo[] = []): Promise<unknown> {
  const texto = await textoDoProvedor(provedor, sistema, instrucao, historico);
  const json = extrairJson(texto);
  if (json !== null) return json;
  const texto2 = await textoDoProvedor(
    provedor,
    sistema,
    `${instrucao}\n\nSUA RESPOSTA ANTERIOR NÃO TINHA JSON VÁLIDO. Responda somente com o JSON pedido, sem nenhum texto fora dele.`,
    historico,
  );
  return extrairJson(texto2);
}

/** Interpreta o pedido em um briefing estruturado. Chamado ao iniciar o job. */
export async function interpretar(deps: DepsEquipe, pedido: string, area: Area): Promise<Record<string, unknown>> {
  const json = await pedirJson(deps.provedor(), SISTEMA_INTERPRETACAO, `Área: ${area}\nPedido: ${pedido}`);
  return json && typeof json === "object" && !Array.isArray(json) ? (json as Record<string, unknown>) : { objetivo: pedido };
}

/** Sugere 5 referências, com links das bibliotecas quando a busca funciona. */
async function sugerir(deps: DepsEquipe, job: JobEquipe): Promise<Sugestao[]> {
  const json = await pedirJson(
    deps.provedor(),
    SISTEMA_SUGESTOES,
    `Área: ${job.area}\nPedido: ${job.pedido}\nBriefing: ${JSON.stringify(job.briefing)}`,
  );
  const lista = Array.isArray(json) ? json.slice(0, 5) : [];
  const sugestoes: Sugestao[] = lista.map((s: any) => ({
    titulo: String(s?.titulo ?? "sugestão"),
    tipo: ["modelo3d", "textura", "hdri", "icone", "referencia"].includes(s?.tipo) ? s.tipo : "referencia",
    termo_busca: String(s?.termo_busca ?? job.pedido).slice(0, 100),
    como_criar: Array.isArray(s?.como_criar) ? s.como_criar.map(String).slice(0, 10) : [],
    links: [],
  }));
  if (deps.pesquisar) {
    await Promise.all(
      sugestoes.map(async (s) => {
        try {
          const itens = await deps.pesquisar!(s);
          s.links = itens.slice(0, 3).map((i) => ({ titulo: i.nome, url: i.svg_url ?? i.pagina, licenca: i.licenca }));
        } catch {
          s.links = [];
        }
      }),
    );
  }
  return sugestoes;
}

/** Tamanho e fundo do objeto base: NxN do pedido (ex.: 32x32), proporção 1:1 ou o padrão; pixel art e 'transparente' usam fundo transparente. */
export function dimensoesDoJob(job: JobEquipe, padrao: Record<string, unknown>): Record<string, unknown> {
  if (!("largura" in padrao)) return {};
  const texto = `${job.pedido} ${JSON.stringify(job.briefing)}`.toLowerCase();
  const extras: Record<string, unknown> = {};
  const medida = texto.match(/(\d{1,4})\s*[x×]\s*(\d{1,4})/);
  if (medida) {
    extras.largura = Math.min(4000, Math.max(1, Number(medida[1])));
    extras.altura = Math.min(4000, Math.max(1, Number(medida[2])));
  } else if (/quadrad|1:1|square/.test(texto)) {
    extras.largura = 800;
    extras.altura = 800;
  }
  if (job.area === "2d" && /pixel|sprite|transparente|transparent/.test(texto)) extras.fundo = "transparente";
  return extras;
}

/** Cria o objeto base da área (nova cena, desenho ou interface). */
async function criarBase(deps: DepsEquipe, job: JobEquipe): Promise<string> {
  const config = CONFIG_AREA[job.area];
  const ferramenta = deps.ferramentas().find((f) => f.nome === config.base);
  if (!ferramenta) throw new Error(`ferramenta ${config.base} indisponível`);
  const conteudo = await ferramenta.executar({
    nome: `${job.pedido.slice(0, 60)} (${job.tentativa}ª tentativa)`,
    ...config.argsBase,
    ...dimensoesDoJob(job, config.argsBase),
  });
  const bloco = conteudo.find((c) => c.type === "text");
  const dados = bloco && bloco.type === "text" ? JSON.parse(bloco.text) : {};
  const id = dados[config.chaveId];
  if (typeof id !== "string") throw new Error("não foi possível criar o objeto base");
  return id;
}

function ferramentasDaLista(deps: DepsEquipe, nomes: string[]): Ferramenta[] {
  const todas = deps.ferramentas();
  return nomes.map((n) => todas.find((f) => f.nome === n)).filter((f): f is Ferramenta => Boolean(f)).map(paraAgente);
}

function resumoSugestoes(job: JobEquipe): string {
  return job.sugestoes
    .slice(0, 3)
    .map((s, i) => `${i + 1}. ${s.titulo} (${s.tipo})\n   Como criar:\n${s.como_criar.map((p) => `   - ${p}`).join("\n")}${s.links.length ? `\n   Links: ${s.links.map((l) => `${l.url} [${l.licenca}]`).join("; ")}` : ""}`)
    .join("\n");
}

/** Executa modelagem, cores ou texturas com o sub-agente, usando o briefing, as sugestões e o feedback. */
async function rodarAgenteDeEtapa(deps: DepsEquipe, job: JobEquipe, etapa: "modelar" | "cores" | "texturas"): Promise<string> {
  const config = CONFIG_AREA[job.area];
  const nomes = etapa === "modelar" ? config.modelar : etapa === "cores" ? config.cores : config.texturas;
  const papel =
    etapa === "modelar"
      ? "Você é o agente de MODELAGEM. Construa a forma do trabalho, com medidas e proporções do briefing."
      : etapa === "cores"
        ? "Você é o agente de CORES. Aplique a paleta e as cores do briefing, com contraste e harmonia."
        : "Você é o agente de TEXTURAS. Aplique materiais e texturas que combinem com o estilo do briefing.";
  const aprendidas =
    etapa === "modelar" && job.area === "3d" && deps.habilidades ? await deps.habilidades().catch(() => "") : "";
  const kit = textoKit(job.area);
  const instrucao =
    `${papel}\n\n` +
    (kit ? `${kit}\n\n` : "") +
    `Trabalhe no objeto "${job.objeto_id}" (${config.chaveId}). Use as ferramentas disponíveis.\n\n` +
    `PEDIDO: ${job.pedido}\nBRIEFING: ${JSON.stringify(job.briefing)}\n\n` +
    `SUGESTÕES E COMO CRIAR:\n${resumoSugestoes(job)}\n` +
    (aprendidas ? `\nHABILIDADES APRENDIDAS (aplique quando couberem):\n${aprendidas}\n` : "") +
    (job.feedback ? `\nCORREÇÕES DA AVALIAÇÃO ANTERIOR (faça-as):\n${job.feedback}\n` : "") +
    `\nREGRAS: faça as criações direto, com as ferramentas de criação. Comece criando; não faça consultas antes de criar (obter, inspecionar), e depois no máximo uma. ` +
    (job.area === "2d" ? `Desenhe de fato com adicionar_pixelart ou adicionar_forma: responder só com texto não cria nada. ` : "") +
    `Use no máximo 8 chamadas de ferramenta. Ao terminar, responda "pronto" e uma frase do que fez.`;
  const criou = (r: { ferramentas_usadas?: string[] }) =>
    (r.ferramentas_usadas ?? []).some((n) => !/^(obter|inspecionar|listar)_/.test(n));
  let r = await deps.agente({ instrucao, ferramentas: ferramentasDaLista(deps, nomes), maxPassos: 8 });
  // O modelo costuma parar após uma consulta, com resposta vazia e sem criar nada.
  // Nesse caso, pede de novo com uma instrução curta e direta (se ainda houver tempo).
  const restante = tempoRestanteMs();
  if (!criou(r) && (restante === null || restante > 10_000)) {
    const curta =
      `Continue no objeto "${job.objeto_id}" (${config.chaveId}). NÃO faça consultas. ` +
      `Crie agora com as ferramentas de criação: ${nomes.filter((n) => !/^(obter|inspecionar|listar)_/.test(n)).join(", ")}. ` +
      `${etapa === "modelar" || etapa === "cores" || etapa === "texturas" ? `Objetivo: ${job.pedido}. ` : ""}` +
      `Ao terminar, responda "pronto" e uma frase.`;
    r = await deps.agente({ instrucao: curta, ferramentas: ferramentasDaLista(deps, nomes), maxPassos: 8 });
  }
  const usadas = (r.ferramentas_usadas ?? []).join(", ") || "nenhuma";
  const resumo = r.resposta.slice(0, 300);
  return `${resumo}${r.limite_atingido ? " [limite de passos]" : ""} [ferramentas: ${usadas}]`;
}

/** Renderiza o estado atual e pede a nota de um avaliador independente. */
async function avaliar(deps: DepsEquipe, job: JobEquipe, avaliador: number): Promise<Avaliacao> {
  const config = CONFIG_AREA[job.area];
  const ferramenta = deps.ferramentas().find((f) => f.nome === config.render);
  if (!ferramenta) throw new Error(`ferramenta ${config.render} indisponível`);
  const imagem = await ferramenta.executar(config.argsRender(job.objeto_id!));
  const historico: Passo[] = [
    { tipo: "assistente", textos: [], chamadas: [{ id: "render", nome: config.render, argumentos: config.argsRender(job.objeto_id!) }] },
    { tipo: "resultados", itens: [{ id: "render", nome: config.render, conteudo: imagem as Conteudo[], erro: false }] },
  ];
  const instrucao = `${LENTES[avaliador - 1]}\n\nPEDIDO: ${job.pedido}\nBRIEFING: ${JSON.stringify(job.briefing)}\nVeja a imagem anexada e responda com o JSON.`;
  const json = (await pedirJson(deps.provedor(), SISTEMA_AVALIADOR, instrucao, historico)) as any;
  const nota = typeof json?.nota === "number" ? Math.min(10, Math.max(0, json.nota)) : 0;
  return {
    tentativa: job.tentativa,
    avaliador,
    nota,
    motivo: String(json?.motivo ?? "resposta do avaliador inválida"),
    correcoes: String(json?.correcoes ?? ""),
  };
}

/* ------------------------------ máquina de etapas ------------------------------ */

export function visaoDoJob(job: JobEquipe, etapaExecutada: string, resultado: string) {
  const config = CONFIG_AREA[job.area];
  return {
    job_id: job.id,
    area: job.area,
    etapa_executada: etapaExecutada,
    resultado,
    proxima_etapa: job.etapa,
    tentativa: job.tentativa,
    status: job.status,
    [config.chaveId]: job.objeto_id,
    visualizador_url: job.objeto_id ? urlVisualizador(config.tipoVisualizacao, job.objeto_id) : undefined,
    media_notas: media(job.avaliacoes.filter((a) => a.tentativa === job.tentativa).map((a) => a.nota)),
    instrucao:
      job.status === "em_andamento"
        ? `Chame equipe_passo de novo com job_id "${job.id}" até o status ser aprovado ou encerrado_sem_aprovacao.`
        : "Equipe finalizada. Apresente o resultado ao usuário.",
  };
}

export async function iniciarEquipe(deps: DepsEquipe, pedido: string, area: Area): Promise<ReturnType<typeof visaoDoJob>> {
  const agora = new Date().toISOString();
  const briefing = await interpretar(deps, pedido, area);
  const job: JobEquipe = {
    id: `eq_${randomBytes(6).toString("hex")}`,
    area,
    pedido,
    etapa: "sugerir",
    tentativa: 1,
    status: "em_andamento",
    briefing,
    sugestoes: [],
    objeto_id: null,
    feedback: "",
    avaliacoes: [],
    historico: [],
    criado_em: agora,
    atualizado_em: agora,
  };
  await deps.loja.salvar(job);
  return visaoDoJob(job, "interpretar", "Briefing criado a partir do pedido.");
}

/** Jobs executando agora nesta instância: uma segunda chamada ao mesmo job é recusada, não corrompe o estado. */
const emExecucao = new Set<string>();

export async function passoEquipe(deps: DepsEquipe, jobId: string): Promise<ReturnType<typeof visaoDoJob>> {
  if (emExecucao.has(jobId)) {
    throw new Error(`job "${jobId}" já está executando uma etapa; aguarde a resposta e chame equipe_passo de novo`);
  }
  emExecucao.add(jobId);
  try {
    return await executarPasso(deps, jobId);
  } finally {
    emExecucao.delete(jobId);
  }
}

async function executarPasso(deps: DepsEquipe, jobId: string): Promise<ReturnType<typeof visaoDoJob>> {
  const job = await deps.loja.obter(jobId);
  if (!job) throw new Error(`job "${jobId}" não encontrado`);
  if (job.status !== "em_andamento") return visaoDoJob(job, "nenhuma", "Job já finalizado.");

  const etapa = job.etapa;
  let resultado: string;

  if (etapa === "sugerir") {
    job.sugestoes = await sugerir(deps, job);
    resultado = `${job.sugestoes.length} sugestões com passos de criação.`;
  } else if (etapa === "modelar") {
    job.objeto_id = await criarBase(deps, job);
    resultado = await rodarAgenteDeEtapa(deps, job, "modelar");
  } else if (etapa === "cores") {
    resultado = await rodarAgenteDeEtapa(deps, job, "cores");
  } else if (etapa === "texturas") {
    resultado = await rodarAgenteDeEtapa(deps, job, "texturas");
  } else if (etapa === "avaliar_1" || etapa === "avaliar_2" || etapa === "avaliar_3") {
    const n = Number(etapa.split("_")[1]);
    const av = await avaliar(deps, job, n);
    job.avaliacoes.push(av);
    resultado = `Avaliador ${n}: nota ${av.nota}. ${av.motivo}`;
  } else if (etapa === "decidir") {
    const notas = job.avaliacoes.filter((a) => a.tentativa === job.tentativa);
    const m = media(notas.map((a) => a.nota));
    if (aprovado(m)) {
      job.status = "aprovado";
      job.etapa = "concluido";
      job.historico.push({ tentativa: job.tentativa, media: m, resultado: "aprovado" });
      resultado = `Média ${m}: aprovado.`;
    } else if (job.tentativa < MAX_TENTATIVAS) {
      job.feedback = notas.map((a) => `- ${a.correcoes || a.motivo}`).join("\n");
      job.historico.push({ tentativa: job.tentativa, media: m, resultado: "refazer do zero" });
      job.tentativa += 1;
      job.etapa = "modelar";
      resultado = `Média ${m}: abaixo de ${NOTA_MINIMA}. Refazendo do zero (tentativa ${job.tentativa}).`;
      job.atualizado_em = new Date().toISOString();
      await deps.loja.salvar(job);
      return visaoDoJob(job, "decidir", resultado);
    } else {
      job.status = "encerrado_sem_aprovacao";
      job.etapa = "concluido";
      job.historico.push({ tentativa: job.tentativa, media: m, resultado: "limite de tentativas" });
      resultado = `Média ${m}: sem aprovação após ${MAX_TENTATIVAS} tentativas. Último resultado mantido.`;
    }
  } else {
    resultado = "Nada a fazer.";
  }

  if (job.status === "em_andamento" && etapa !== "decidir") job.etapa = proximaEtapa(etapa);
  job.atualizado_em = new Date().toISOString();
  await deps.loja.salvar(job);
  return visaoDoJob(job, etapa, resultado);
}

export const CONFIG_DA_AREA = CONFIG_AREA;

/** Busca real nas bibliotecas gratuitas conforme o tipo da sugestão. */
export async function pesquisarParaSugestao(s: Sugestao): Promise<ItemBiblioteca[]> {
  if (s.tipo === "icone") return buscarIcones(s.termo_busca, 3);
  if (s.tipo === "modelo3d") return buscarPolyHaven(s.termo_busca, "models", 3);
  if (s.tipo === "textura") return buscarPolyHaven(s.termo_busca, "textures", 3);
  if (s.tipo === "hdri") return buscarPolyHaven(s.termo_busca, "hdris", 3);
  return [];
}

/**
 * Cliente mínimo da API do Replicate para geração 3D.
 * Dois caminhos:
 * - texto → 3D (Shap-E): a partir de um pedido em texto;
 * - imagem → 3D (TRELLIS ou Hunyuan3D 2.1): a partir de uma imagem de referência.
 * Usa REPLICATE_API_TOKEN (cabeçalho Authorization). A chave nunca é mostrada.
 *
 * A geração leva dezenas de segundos e a Vercel corta funções em 60 s,
 * então o trabalho é assíncrono: criar devolve um id, e consultar é chamada depois.
 */
import type { Motor } from "./selecao.js";

const BASE = "https://api.replicate.com/v1";
const TIMEOUT_MS = 15_000;

/** Modelo de texto para 3D. Campo de entrada `prompt` confirmado na documentação. */
export const MODELO_TEXTO = {
  nome: "cjwbw/shap-e",
  versao: "abfc30dc09f51fe27602185f313860c32d501e7a4af6c5a23872eae80e651cb8",
} as const;

interface ModeloImagem {
  nome: string;
  /** Modelos da comunidade só aceitam criação pelo id da versão. */
  versao: string;
  /** Campos de entrada. O TRELLIS usa os campos documentados; o Hunyuan é a suposição a validar. */
  entrada: (imagemDataUri: string) => Record<string, unknown>;
}

export const MODELOS_IMAGEM: Record<Motor, ModeloImagem> = {
  trellis: {
    nome: "firtoz/trellis",
    versao: "e8f6c45206993f297372f5436b90350817bd9b4a0d52d2a76df50c1c8afa2b3c",
    entrada: (imagem) => ({
      image: imagem,
      seed: 0,
      randomize_seed: true,
      texture_size: 1024,
      mesh_simplify: 0.95,
      generate_color: true,
      generate_model: true,
      generate_normal: true,
      ss_sampling_steps: 12,
      slat_sampling_steps: 12,
      ss_guidance_strength: 7.5,
      slat_guidance_strength: 3,
    }),
  },
  hunyuan: {
    nome: "ndreca/hunyuan3d-2.1",
    versao: "1e4b5ad0343fd1ec8cfbf8c2a7f21a0c0c54f2dc9d115942893540bd965742e6",
    entrada: (imagem) => ({ image: imagem }),
  },
};

export type EstadoPrevisao = "starting" | "processing" | "succeeded" | "failed" | "canceled";

export interface Previsao {
  id: string;
  status: EstadoPrevisao;
  saida: unknown;
  erro: string | null;
}

function chave(): string {
  const valor = process.env.REPLICATE_API_TOKEN;
  if (!valor) throw new Error("REPLICATE_API_TOKEN não configurada no servidor");
  return valor;
}

async function pedir(url: string, init: RequestInit): Promise<any> {
  const resposta = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${chave()}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const corpo = await resposta.json().catch(() => ({}));
  if (!resposta.ok) {
    const detalhe = typeof corpo?.detail === "string" ? corpo.detail : resposta.statusText;
    throw new Error(`Replicate ${resposta.status}: ${detalhe}`);
  }
  return corpo;
}

function paraPrevisao(corpo: any): Previsao {
  return {
    id: String(corpo.id),
    status: corpo.status as EstadoPrevisao,
    saida: corpo.output ?? null,
    erro: typeof corpo.error === "string" ? corpo.error : null,
  };
}

/** Cria uma geração de texto para 3D. */
export async function criarPrevisaoTexto(prompt: string): Promise<Previsao> {
  const corpo = await pedir(`${BASE}/predictions`, {
    method: "POST",
    body: JSON.stringify({ version: MODELO_TEXTO.versao, input: { prompt } }),
  });
  return paraPrevisao(corpo);
}

/** Cria uma geração de imagem para 3D. A imagem vai como data URI (já baixada e validada). */
export async function criarPrevisaoImagem(motor: Motor, imagemDataUri: string): Promise<Previsao> {
  const modelo = MODELOS_IMAGEM[motor];
  const corpo = await pedir(`${BASE}/predictions`, {
    method: "POST",
    body: JSON.stringify({ version: modelo.versao, input: modelo.entrada(imagemDataUri) }),
  });
  return paraPrevisao(corpo);
}

/** Lê o estado de uma geração já criada. */
export async function consultarPrevisao(id: string): Promise<Previsao> {
  const corpo = await pedir(`${BASE}/predictions/${encodeURIComponent(id)}`, { method: "GET" });
  return paraPrevisao(corpo);
}

const ORDEM_FORMATOS = ["glb", "ply", "obj"] as const;
export type FormatoModelo = (typeof ORDEM_FORMATOS)[number];

/**
 * Acha o arquivo do modelo na saída (link direto, lista ou objeto).
 * Prefere GLB, depois PLY e OBJ, que é a ordem do que o projeto sabe entregar.
 */
export function linkModelo(saida: unknown): { url: string; formato: FormatoModelo } | null {
  const urls: string[] = [];
  const visitar = (valor: unknown): void => {
    if (typeof valor === "string") {
      if (/^https:\/\//i.test(valor)) urls.push(valor);
    } else if (Array.isArray(valor)) {
      valor.forEach(visitar);
    } else if (valor && typeof valor === "object") {
      Object.values(valor).forEach(visitar);
    }
  };
  visitar(saida);
  for (const formato of ORDEM_FORMATOS) {
    const url = urls.find((u) => new RegExp(`\\.${formato}(\\?|$)`, "i").test(u));
    if (url) return { url, formato };
  }
  return null;
}

/** Baixa o arquivo gerado (o link do Replicate expira) com limite de tamanho. */
export async function baixarArquivo(url: string, limiteBytes: number): Promise<Buffer> {
  const resposta = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!resposta.ok) throw new Error(`Não foi possível baixar o modelo (${resposta.status})`);
  const declarado = Number(resposta.headers.get("content-length") ?? 0);
  if (declarado > limiteBytes) throw new Error("Modelo grande demais");
  const dados = Buffer.from(await resposta.arrayBuffer());
  if (dados.length > limiteBytes) throw new Error("Modelo grande demais");
  return dados;
}

/**
 * Cliente mínimo da API do Replicate para os motores de imagem → 3D.
 * Usa REPLICATE_API_TOKEN (cabeçalho Authorization). Não guarda nem mostra a chave.
 *
 * Como a geração leva dezenas de segundos e a Vercel corta funções em 60 s,
 * o trabalho é assíncrono: criarPrevisao devolve um id, e consultarPrevisao é
 * chamada depois até o resultado ficar pronto.
 */
import type { Motor } from "./selecao.js";

const BASE = "https://api.replicate.com/v1";
const TIMEOUT_MS = 15_000;

interface ModeloReplicate {
  dono: string;
  nome: string;
  /** Campos de entrada do modelo. O TRELLIS usa os valores documentados; o Hunyuan é a suposição a validar. */
  entrada: (imagemUrl: string) => Record<string, unknown>;
}

export const MODELOS: Record<Motor, ModeloReplicate> = {
  trellis: {
    dono: "firtoz",
    nome: "trellis",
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
    dono: "ndreca",
    nome: "hunyuan3d-2.1",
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
    headers: { Authorization: `Bearer ${chave()}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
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

/** Cria uma geração no motor escolhido e devolve o id para consultar depois. */
export async function criarPrevisao(motor: Motor, imagemUrl: string): Promise<Previsao> {
  const modelo = MODELOS[motor];
  const corpo = await pedir(`${BASE}/models/${modelo.dono}/${modelo.nome}/predictions`, {
    method: "POST",
    body: JSON.stringify({ input: modelo.entrada(imagemUrl) }),
  });
  return paraPrevisao(corpo);
}

/** Lê o estado de uma geração já criada. */
export async function consultarPrevisao(id: string): Promise<Previsao> {
  const corpo = await pedir(`${BASE}/predictions/${encodeURIComponent(id)}`, { method: "GET" });
  return paraPrevisao(corpo);
}

/**
 * Acha o link do arquivo GLB na saída. A saída pode ser um link direto, uma lista
 * ou um objeto com campos; o primeiro link .glb encontrado é usado.
 */
export function linkGlb(saida: unknown): string | null {
  const visitar = (valor: unknown): string | null => {
    if (typeof valor === "string") return /^https:\/\/.+\.glb(\?|$)/i.test(valor) ? valor : null;
    if (Array.isArray(valor)) {
      for (const item of valor) {
        const achado = visitar(item);
        if (achado) return achado;
      }
      return null;
    }
    if (valor && typeof valor === "object") {
      for (const item of Object.values(valor)) {
        const achado = visitar(item);
        if (achado) return achado;
      }
    }
    return null;
  };
  return visitar(saida);
}

/** Baixa o GLB (o link do Replicate expira) para guardar no próprio servidor. */
export async function baixarGlb(url: string, limiteBytes: number): Promise<Buffer> {
  const resposta = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!resposta.ok) throw new Error(`Não foi possível baixar o modelo (${resposta.status})`);
  const declarado = Number(resposta.headers.get("content-length") ?? 0);
  if (declarado > limiteBytes) throw new Error("Modelo grande demais");
  const dados = Buffer.from(await resposta.arrayBuffer());
  if (dados.length > limiteBytes) throw new Error("Modelo grande demais");
  return dados;
}

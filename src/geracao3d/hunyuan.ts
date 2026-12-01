/**
 * Cliente do worker Hunyuan3D 2.0 (worker-hunyuan/), que roda em máquina com GPU.
 * Fluxo assíncrono, porque a geração passa do limite de 60 s da Vercel:
 * criarJob devolve um id; consultarJob mostra o andamento; baixarGlb pega o arquivo pronto.
 * Variáveis: HUNYUAN_WORKER_URL (https) e HUNYUAN_WORKER_TOKEN (o mesmo WORKER_TOKEN do worker).
 */

const TIMEOUT_MS = 20_000;
const TIMEOUT_DOWNLOAD_MS = 60_000;
const FACES_PADRAO = 40_000;

export type SituacaoJob = "queued" | "processing" | "completed" | "failed";

interface Configuracao {
  base: string;
  token: string;
}

function configuracao(): Configuracao {
  const base = process.env.HUNYUAN_WORKER_URL;
  const token = process.env.HUNYUAN_WORKER_TOKEN;
  if (!base || !token) {
    throw new Error("HUNYUAN_WORKER_URL e HUNYUAN_WORKER_TOKEN precisam estar configuradas no servidor");
  }
  if (!base.startsWith("https://")) throw new Error("HUNYUAN_WORKER_URL precisa ser https");
  return { base: base.replace(/\/+$/, ""), token };
}

const ID_VALIDO = /^[0-9a-f]{32}$/;

function idValido(id: string): string {
  if (!ID_VALIDO.test(id)) throw new Error("id de geração inválido");
  return id;
}

/** Envia a imagem (data URI PNG ou JPEG já validada) e devolve o id do job no worker. */
export async function criarJobHunyuan(imagemDataUri: string): Promise<string> {
  const coincidencia = /^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(imagemDataUri);
  if (!coincidencia) throw new Error("imagem inválida");
  const { base, token } = configuracao();
  const resposta = await fetch(`${base}/jobs`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Worker-Token": token },
    body: JSON.stringify({ image_base64: coincidencia[1], texture: true, face_count: FACES_PADRAO }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const corpo = await resposta.json().catch(() => ({}));
  if (!resposta.ok || typeof corpo?.id !== "string") {
    throw new Error(`worker Hunyuan respondeu ${resposta.status}`);
  }
  return corpo.id;
}

/** Mostra o andamento de um job. */
export async function consultarJobHunyuan(id: string): Promise<{ status: SituacaoJob; erro: string | null }> {
  const { base, token } = configuracao();
  const resposta = await fetch(`${base}/jobs/${idValido(id)}`, {
    headers: { "X-Worker-Token": token },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const corpo = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw new Error(`worker Hunyuan respondeu ${resposta.status}`);
  return { status: corpo.status as SituacaoJob, erro: typeof corpo.erro === "string" ? corpo.erro : null };
}

/** Baixa o GLB de um job concluído, com limite de tamanho. */
export async function baixarGlbHunyuan(id: string, limiteBytes: number): Promise<Buffer> {
  const { base, token } = configuracao();
  const resposta = await fetch(`${base}/jobs/${idValido(id)}/glb`, {
    headers: { "X-Worker-Token": token },
    signal: AbortSignal.timeout(TIMEOUT_DOWNLOAD_MS),
  });
  if (!resposta.ok) throw new Error(`não foi possível baixar o GLB (${resposta.status})`);
  const declarado = Number(resposta.headers.get("content-length") ?? 0);
  if (declarado > limiteBytes) throw new Error("modelo grande demais");
  const dados = Buffer.from(await resposta.arrayBuffer());
  if (dados.length > limiteBytes) throw new Error("modelo grande demais");
  return dados;
}

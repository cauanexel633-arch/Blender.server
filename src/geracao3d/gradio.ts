/**
 * Cliente mínimo da API Gradio de Spaces públicos do Hugging Face (gratuitos, com fila e cota).
 * Fluxo: POST em /gradio_api/call/{função} devolve um event_id; depois um GET em
 * /gradio_api/call/{função}/{event_id} lê o resultado em SSE (eventos "complete" ou "error").
 * Arquivos de entrada sobem antes por /gradio_api/upload. HF_TOKEN é opcional: com ele a cota é maior.
 */

const TIMEOUT_CHAMADA_MS = 30_000;
const TEMPO_LEITURA_MS = 12_000;
const TIMEOUT_DOWNLOAD_MS = 20_000;

export interface Espaco {
  base: string;
  funcao: string;
}

function cabecalhos(json: boolean): Record<string, string> {
  const token = process.env.HF_TOKEN;
  return {
    ...(json ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export type Situacao =
  | { estado: "processando" }
  | { estado: "pronto"; arquivo: { url: string } }
  | { estado: "erro"; erro: string };

/**
 * Lê o texto SSE acumulado e diz em que estado está. Pura, para teste.
 * Entre as saídas com arquivo, prefere a última GLB (a versão final, com textura); senão, a última.
 */
export function interpretarSse(texto: string, base: string): Situacao {
  for (const bloco of texto.split(/\n\n/)) {
    const evento = /^event: (\S+)/m.exec(bloco)?.[1];
    const dados = /^data: (.*)$/m.exec(bloco)?.[1];
    if (evento === "error") return { estado: "erro", erro: "o Space devolveu erro na geração" };
    if (evento === "complete" && dados !== undefined) {
      const saida = JSON.parse(dados) as unknown[];
      const urls: string[] = [];
      for (const item of saida ?? []) {
        if (typeof item === "string" && /^https:\/\//.test(item)) urls.push(item);
        else if (item && typeof item === "object") {
          const obj = item as { url?: string; path?: string };
          const url = obj.url ?? (obj.path ? `${base}/gradio_api/file=${obj.path}` : undefined);
          if (url) urls.push(url);
        }
      }
      const glb = [...urls].reverse().find((u) => /\.glb(\?|$)/i.test(u));
      const escolhida = glb ?? urls[urls.length - 1];
      if (!escolhida) return { estado: "erro", erro: "o Space não devolveu arquivo" };
      return { estado: "pronto", arquivo: { url: escolhida } };
    }
  }
  return { estado: "processando" };
}

/** Sobe um arquivo para o Space e devolve a referência que a função aceita como entrada. */
export async function enviarArquivo(base: string, dados: Buffer, mime: string, nome: string): Promise<Record<string, unknown>> {
  const formulario = new FormData();
  formulario.append("files", new Blob([new Uint8Array(dados)], { type: mime }), nome);
  const resposta = await fetch(`${base}/gradio_api/upload`, {
    method: "POST",
    headers: cabecalhos(false),
    body: formulario,
    signal: AbortSignal.timeout(TIMEOUT_CHAMADA_MS),
  });
  const corpo = await resposta.json().catch(() => null);
  if (!resposta.ok || !Array.isArray(corpo) || typeof corpo[0] !== "string") {
    throw new Error(`Space gratuito não aceitou o arquivo (${resposta.status})`);
  }
  return { path: corpo[0], orig_name: nome, mime_type: mime, meta: { _type: "gradio.FileData" } };
}

/** Pede uma geração ao Space e devolve o event_id. */
export async function chamarEspaco(espaco: Espaco, dados: unknown[]): Promise<string> {
  const resposta = await fetch(`${espaco.base}/gradio_api/call/${espaco.funcao}`, {
    method: "POST",
    headers: cabecalhos(true),
    body: JSON.stringify({ data: dados }),
    signal: AbortSignal.timeout(TIMEOUT_CHAMADA_MS),
  });
  const corpo = await resposta.json().catch(() => ({}));
  if (!resposta.ok || typeof corpo?.event_id !== "string") {
    throw new Error(`Space gratuito respondeu ${resposta.status}`);
  }
  return corpo.event_id;
}

/** Lê o andamento de uma geração. Espera até TEMPO_LEITURA_MS pelo fim do stream. */
export async function lerEspaco(espaco: Espaco, eventId: string): Promise<Situacao> {
  const resposta = await fetch(`${espaco.base}/gradio_api/call/${espaco.funcao}/${encodeURIComponent(eventId)}`, {
    headers: cabecalhos(false),
  });
  if (!resposta.ok || !resposta.body) throw new Error(`Space gratuito respondeu ${resposta.status}`);

  const leitor = resposta.body.getReader();
  const decodificador = new TextDecoder();
  let texto = "";
  const inicio = Date.now();
  while (Date.now() - inicio < TEMPO_LEITURA_MS) {
    const restante = TEMPO_LEITURA_MS - (Date.now() - inicio);
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    const tempo = new Promise<"tempo">((r) => {
      temporizador = setTimeout(() => r("tempo"), restante);
    });
    const lido = await Promise.race([leitor.read(), tempo]);
    clearTimeout(temporizador);
    if (lido === "tempo" || lido.done) break;
    texto += decodificador.decode(lido.value, { stream: true });
    if (texto.includes("event: complete") || texto.includes("event: error")) break;
  }
  await leitor.cancel().catch(() => {});
  return interpretarSse(texto, espaco.base);
}

/** Baixa o arquivo gerado pelo Space, com limite de tamanho. */
export async function baixarArquivoEspaco(url: string, limiteBytes: number): Promise<Buffer> {
  const resposta = await fetch(url, { headers: cabecalhos(false), signal: AbortSignal.timeout(TIMEOUT_DOWNLOAD_MS) });
  if (!resposta.ok) throw new Error(`Não foi possível baixar o modelo (${resposta.status})`);
  const declarado = Number(resposta.headers.get("content-length") ?? 0);
  if (declarado > limiteBytes) throw new Error("Modelo grande demais");
  const dados = Buffer.from(await resposta.arrayBuffer());
  if (dados.length > limiteBytes) throw new Error("Modelo grande demais");
  return dados;
}

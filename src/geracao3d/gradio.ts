/**
 * Cliente mínimo da API Gradio de um Space público do Hugging Face (gratuito, com fila e cota).
 * Fluxo: POST em /gradio_api/call/{função} devolve um event_id; depois um GET em
 * /gradio_api/call/{função}/{event_id} lê o resultado em SSE (eventos "complete" ou "error").
 * HF_TOKEN é opcional: com ele a cota gratuita é maior.
 */

const TEXTO_ESPACO = "https://hysts-shap-e.hf.space";
const TEXTO_FUNCAO = "text-to-3d";
const TIMEOUT_CHAMADA_MS = 15_000;
const TEMPO_LEITURA_MS = 12_000;

function cabecalhos(): Record<string, string> {
  const token = process.env.HF_TOKEN;
  return { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

export type Situacao =
  | { estado: "processando" }
  | { estado: "pronto"; arquivo: { url: string } }
  | { estado: "erro"; erro: string };

/** Lê o texto SSE acumulado e diz em que estado está. Pura, para teste. */
export function interpretarSse(texto: string, base: string): Situacao {
  const blocos = texto.split(/\n\n/);
  for (const bloco of blocos) {
    const evento = /^event: (\S+)/m.exec(bloco)?.[1];
    const dados = /^data: (.*)$/m.exec(bloco)?.[1];
    if (evento === "error") return { estado: "erro", erro: "o Space devolveu erro na geração" };
    if (evento === "complete" && dados !== undefined) {
      const saida = JSON.parse(dados) as unknown[];
      const primeiro = saida?.[0] as { url?: string; path?: string } | string | undefined;
      const url =
        typeof primeiro === "string" ? primeiro : primeiro?.url ?? (primeiro?.path ? `${base}/gradio_api/file=${primeiro.path}` : undefined);
      if (!url) return { estado: "erro", erro: "o Space não devolveu arquivo" };
      return { estado: "pronto", arquivo: { url } };
    }
  }
  return { estado: "processando" };
}

/** Pede a geração de texto para 3D ao Space e devolve o event_id. */
export async function iniciarTextoGratis(prompt: string): Promise<string> {
  const resposta = await fetch(`${TEXTO_ESPACO}/gradio_api/call/${TEXTO_FUNCAO}`, {
    method: "POST",
    headers: cabecalhos(),
    body: JSON.stringify({ data: [prompt, 0, 15, 64] }),
    signal: AbortSignal.timeout(TIMEOUT_CHAMADA_MS),
  });
  const corpo = await resposta.json().catch(() => ({}));
  if (!resposta.ok || typeof corpo?.event_id !== "string") {
    throw new Error(`Space gratuito respondeu ${resposta.status}`);
  }
  return corpo.event_id;
}

/** Lê o andamento de uma geração do Space. Espera até TEMPO_LEITURA_MS pelo fim do stream. */
export async function consultarTextoGratis(eventId: string): Promise<Situacao> {
  const resposta = await fetch(`${TEXTO_ESPACO}/gradio_api/call/${TEXTO_FUNCAO}/${encodeURIComponent(eventId)}`, {
    headers: cabecalhos(),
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
    if (lido === "tempo") break;
    if (lido.done) break;
    texto += decodificador.decode(lido.value, { stream: true });
    if (texto.includes("event: complete") || texto.includes("event: error")) break;
  }
  await leitor.cancel().catch(() => {});
  return interpretarSse(texto, TEXTO_ESPACO);
}

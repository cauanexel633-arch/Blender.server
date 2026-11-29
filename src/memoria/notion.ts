/**
 * Memória no Notion: cada conversa nova vira uma página num banco de dados do Notion,
 * e cada mensagem é anexada como bloco. Ao iniciar um chat, buscamos páginas antigas relevantes.
 *
 * Configuração: NOTION_TOKEN (integração interna) e NOTION_DATABASE_ID (banco onde as páginas ficam).
 * Compartilhe o banco com a integração no Notion (menu ... > Conexões).
 */
const BASE = "https://api.notion.com/v1";
const VERSAO = "2022-06-28";
const LIMITE_TEXTO = 1900; // Notion aceita até 2000 caracteres por rich_text

export const notionAtivo = (): boolean => Boolean(process.env.NOTION_TOKEN && process.env.NOTION_DATABASE_ID);

async function chamar(caminho: string, metodo: "GET" | "POST" | "PATCH", corpo?: unknown): Promise<any> {
  const resposta = await fetch(`${BASE}${caminho}`, {
    method: metodo,
    headers: {
      authorization: `Bearer ${process.env.NOTION_TOKEN}`,
      "notion-version": VERSAO,
      "content-type": "application/json",
    },
    body: corpo ? JSON.stringify(corpo) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const texto = await resposta.text();
  if (!resposta.ok) throw new Error(`Notion HTTP ${resposta.status}: ${texto.slice(0, 300)}`);
  return JSON.parse(texto);
}

let nomeColunaTitulo: string | undefined;
async function colunaTitulo(): Promise<string> {
  if (nomeColunaTitulo) return nomeColunaTitulo;
  const banco = await chamar(`/databases/${process.env.NOTION_DATABASE_ID}`, "GET");
  const entrada = Object.entries(banco.properties ?? {}).find(([, p]: [string, any]) => p.type === "title");
  if (!entrada) throw new Error("O banco do Notion não tem coluna de título");
  nomeColunaTitulo = entrada[0];
  return nomeColunaTitulo;
}

const trechos = (texto: string) => {
  const partes: string[] = [];
  for (let i = 0; i < texto.length; i += LIMITE_TEXTO) partes.push(texto.slice(i, i + LIMITE_TEXTO));
  return partes.length ? partes : [""];
};

/** Cria a página da conversa no banco e devolve o id da página. */
export async function criarPaginaConversa(titulo: string, provedor: string, modelo: string | undefined): Promise<string> {
  const coluna = await colunaTitulo();
  const pagina = await chamar("/pages", "POST", {
    parent: { database_id: process.env.NOTION_DATABASE_ID },
    properties: {
      [coluna]: { title: [{ text: { content: titulo.slice(0, 200) || "Nova conversa" } }] },
    },
    children: [
      {
        object: "block",
        type: "paragraph",
        paragraph: { rich_text: [{ type: "text", text: { content: `Provedor: ${provedor}${modelo ? ` · modelo: ${modelo}` : ""}` } }] },
      },
    ],
  });
  return String(pagina.id);
}

/** Anexa mensagens à página (ordem preservada, até 100 blocos por chamada). */
export async function anexarMensagens(paginaId: string, mensagens: { papel: "usuario" | "assistente"; texto: string }[]) {
  const blocos: unknown[] = [];
  for (const m of mensagens) {
    const rotulo = m.papel === "usuario" ? "Você" : "IA";
    for (const [i, parte] of trechos(m.texto).entries()) {
      const rich: unknown[] = [];
      if (i === 0) rich.push({ type: "text", text: { content: `${rotulo}: ` }, annotations: { bold: true } });
      rich.push({ type: "text", text: { content: parte } });
      blocos.push({ object: "block", type: "paragraph", paragraph: { rich_text: rich } });
    }
  }
  for (let i = 0; i < blocos.length; i += 100) {
    await chamar(`/blocks/${paginaId}/children`, "PATCH", { children: blocos.slice(i, i + 100) });
  }
}

/** Busca páginas antigas do banco que tenham a ver com o termo e devolve um trecho de cada uma. */
export async function buscarMemorias(termo: string, limite = 3): Promise<{ titulo: string; trecho: string }[]> {
  const busca = await chamar("/search", "POST", {
    query: termo.slice(0, 200),
    filter: { property: "object", value: "page" },
    page_size: 10,
  });
  const do_banco = (busca.results ?? []).filter((p: any) => p.parent?.database_id?.replace(/-/g, "") === String(process.env.NOTION_DATABASE_ID).replace(/-/g, ""));
  const saida: { titulo: string; trecho: string }[] = [];
  for (const p of do_banco.slice(0, limite)) {
    const coluna = Object.entries(p.properties ?? {}).find(([, v]: [string, any]) => v.type === "title");
    const titulo = (coluna?.[1] as any)?.title?.map((t: any) => t.plain_text).join("") ?? "(sem título)";
    const blocos = await chamar(`/blocks/${p.id}/children?page_size=20`, "GET");
    const trecho = (blocos.results ?? [])
      .map((b: any) => (b[b.type]?.rich_text ?? []).map((r: any) => r.plain_text).join(""))
      .filter(Boolean)
      .join("\n")
      .slice(0, 1200);
    saida.push({ titulo, trecho });
  }
  return saida;
}

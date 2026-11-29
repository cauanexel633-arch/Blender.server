export type Formato = "markdown" | "txt" | "json" | "html";

export interface MensagemExport {
  papel: "usuario" | "assistente";
  conteudo: string;
  criada_em: string;
}

export interface ConversaExport {
  id: string;
  titulo: string;
  provedor: string;
  modelo: string | null;
  criada_em: string;
  mensagens: MensagemExport[];
}

export const FORMATOS: Formato[] = ["markdown", "txt", "json", "html"];

const escapar = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Gera o arquivo da conversa no formato pedido. */
export function exportarConversa(c: ConversaExport, formato: Formato): { conteudo: string; mime: string; extensao: string } {
  const rotulo = (p: MensagemExport) => (p.papel === "usuario" ? "Você" : "IA");
  switch (formato) {
    case "markdown": {
      const corpo = c.mensagens.map((m) => `## ${rotulo(m)} — ${m.criada_em}\n\n${m.conteudo}`).join("\n\n");
      return {
        conteudo: `# ${c.titulo}\n\nProvedor: ${c.provedor}${c.modelo ? ` · modelo: ${c.modelo}` : ""}\n\n${corpo}\n`,
        mime: "text/markdown; charset=utf-8",
        extensao: "md",
      };
    }
    case "txt": {
      const corpo = c.mensagens.map((m) => `[${m.criada_em}] ${rotulo(m)}:\n${m.conteudo}`).join("\n\n");
      return { conteudo: `${c.titulo}\n\n${corpo}\n`, mime: "text/plain; charset=utf-8", extensao: "txt" };
    }
    case "json":
      return { conteudo: JSON.stringify(c, null, 2), mime: "application/json; charset=utf-8", extensao: "json" };
    case "html": {
      const blocos = c.mensagens
        .map(
          (m) =>
            `<section class="${m.papel}"><header>${escapar(rotulo(m))} · ${escapar(m.criada_em)}</header><pre>${escapar(m.conteudo)}</pre></section>`,
        )
        .join("\n");
      const conteudo = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>${escapar(c.titulo)}</title>
<style>body{font-family:system-ui,sans-serif;max-width:820px;margin:2rem auto;padding:0 1rem;color:#222}
section{margin:1rem 0;padding:.8rem 1rem;border-radius:10px;background:#f4f4f6}section.assistente{background:#eef4ff}
header{font-size:.8rem;color:#666;margin-bottom:.4rem}pre{white-space:pre-wrap;font:inherit;margin:0}</style>
<h1>${escapar(c.titulo)}</h1><p>Provedor: ${escapar(c.provedor)}${c.modelo ? ` · modelo: ${escapar(c.modelo)}` : ""}</p>
${blocos}</html>`;
      return { conteudo, mime: "text/html; charset=utf-8", extensao: "html" };
    }
  }
}

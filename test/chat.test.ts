import { describe, expect, it } from "vitest";
import { processarAnexos } from "../src/chat/anexos.js";
import { exportarConversa, type ConversaExport } from "../src/chat/exportar.js";
import { candidatosHabilidade } from "../src/integracoes/habilidades.js";
import { criarProvedorEscolhido } from "../src/agentes/provedores.js";
import { RequisicaoChat } from "../src/chat/turno.js";
import { executarAgente } from "../src/agentes/agente.js";
import { comProvedor } from "../src/agentes/contexto.js";
import { todasFerramentas } from "../src/ferramentas/index.js";

describe("anexos (arquivos e pastas)", () => {
  it("coloca texto de código na mensagem, com cabeçalho por arquivo", () => {
    const r = processarAnexos([
      { nome: "projeto/src/index.ts", tipo: "text/plain", texto: "export const a = 1;" },
      { nome: "projeto/README.md", tipo: "", texto: "# Projeto" },
    ]);
    expect(r.texto).toContain("--- Arquivo: projeto/src/index.ts ---");
    expect(r.texto).toContain("# Projeto");
    expect(r.arquivos).toBe(2);
    expect(r.imagens).toHaveLength(0);
  });

  it("passa imagens como entrada visual e avisa de binários não lidos", () => {
    const r = processarAnexos([
      { nome: "foto.png", tipo: "image/png", base64: "AAAA" },
      { nome: "manual.pdf", tipo: "application/pdf", base64: "JVBERi0=" },
    ]);
    expect(r.imagens).toEqual([{ mimeType: "image/png", data: "AAAA" }]);
    expect(r.avisos.join(" ")).toMatch(/manual\.pdf/);
  });
});

describe("exportação da conversa", () => {
  const conversa: ConversaExport = {
    id: "1",
    titulo: "Cadeira <b>teste</b>",
    provedor: "openrouter",
    modelo: "modelo-x",
    criada_em: "2026-11-29T10:00:00Z",
    mensagens: [
      { papel: "usuario", conteudo: "modele uma cadeira", criada_em: "2026-11-29T10:00:00Z" },
      { papel: "assistente", conteudo: "Pronto.", criada_em: "2026-11-29T10:00:05Z" },
    ],
  };

  it("gera markdown, txt e json", () => {
    expect(exportarConversa(conversa, "markdown").conteudo).toContain("## Você");
    expect(exportarConversa(conversa, "txt").extensao).toBe("txt");
    expect(JSON.parse(exportarConversa(conversa, "json").conteudo).mensagens).toHaveLength(2);
  });

  it("escapa HTML no export de página", () => {
    const html = exportarConversa(conversa, "html").conteudo;
    expect(html).toContain("&lt;b&gt;teste&lt;/b&gt;");
    expect(html).not.toContain("<b>teste</b>");
  });
});

describe("habilidades de repositório", () => {
  it("converte link do GitHub em SKILL.md e README.md na raiz", () => {
    expect(candidatosHabilidade("https://github.com/dono/repo")).toEqual([
      "https://raw.githubusercontent.com/dono/repo/main/SKILL.md",
      "https://raw.githubusercontent.com/dono/repo/main/README.md",
    ]);
  });

  it("respeita pasta indicada no link (tree/branch/caminho)", () => {
    expect(candidatosHabilidade("https://github.com/dono/repo/tree/dev/skills/modelagem")[0]).toBe(
      "https://raw.githubusercontent.com/dono/repo/dev/skills/modelagem/SKILL.md",
    );
  });

  it("deixa links diretos para arquivos como estão", () => {
    expect(candidatosHabilidade("https://exemplo.com/habilidade.md")).toEqual(["https://exemplo.com/habilidade.md"]);
  });
});

describe("validação do chat", () => {
  it("aplica padrões e rejeita mensagem vazia", () => {
    const ok = RequisicaoChat.parse({ mensagem: "oi" });
    expect(ok.provedor).toBe("openrouter");
    expect(ok.memoria).toBe(true);
    expect(ok.max_passos).toBe(12);
    expect(() => RequisicaoChat.parse({ mensagem: "" })).toThrow();
  });

  it("exige chave quando o servidor não tem uma configurada", () => {
    const antiga = process.env.OPENROUTER_API_KEY;
    delete process.env.OPENROUTER_API_KEY;
    try {
      expect(() => criarProvedorEscolhido({ provedor: "openrouter" })).toThrow(/chave do OpenRouter/);
      expect(criarProvedorEscolhido({ provedor: "openrouter", chave: "sk-x", modelo: "m" }).modelo).toBe("m");
    } finally {
      if (antiga) process.env.OPENROUTER_API_KEY = antiga;
    }
  });
});

describe("todas as ferramentas e provedor herdado", () => {
  it("o chat enxerga as 70 ferramentas do projeto, incluindo agente e revisor", () => {
    const nomes = todasFerramentas.map((f) => f.nome);
    expect(nomes).toContain("agente");
    expect(nomes).toContain("revisar_trabalho");
    expect(new Set(nomes).size).toBe(nomes.length);
    expect(nomes.length).toBeGreaterThanOrEqual(70);
  });

  it("sub-agente usa o provedor do contexto (escolha do usuário), não o do servidor", async () => {
    const usados: string[] = [];
    const fake = {
      nome: "openrouter" as const,
      modelo: "modelo-do-usuario",
      async enviar() {
        usados.push(this.modelo);
        return { textos: ["ok"], chamadas: [] };
      },
    };
    const r = await comProvedor(fake, () =>
      executarAgente({ instrucao: "teste de contexto", ferramentas: [], maxPassos: 2 }),
    );
    expect(r.modelo).toBe("modelo-do-usuario");
    expect(usados).toEqual(["modelo-do-usuario"]);
  });
});

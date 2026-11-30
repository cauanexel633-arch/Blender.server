import { beforeEach, describe, expect, it } from "vitest";
import {
  gerarTokenVisualizador,
  verificarTokenVisualizador,
  urlVisualizador,
} from "../src/visualizador/token.js";
import { responderVisualizador } from "../src/visualizador/servir.js";
import { obterLojaDesenhos } from "../src/desenho2d/loja.js";
import { todasFerramentas } from "../src/ferramentas/index.js";
import type { Conteudo } from "../src/ferramentas/tipos.js";

beforeEach(() => {
  process.env.MCP_TOKEN = "segredo-de-teste-visualizador-0001";
  process.env.PUBLIC_URL = "https://exemplo.test/";
});

async function chamar(nome: string, args: Record<string, unknown> = {}): Promise<Conteudo[]> {
  const f = todasFerramentas.find((t) => t.nome === nome);
  if (!f) throw new Error(`ferramenta ${nome} não existe`);
  return f.executar(args);
}

const textoJson = (c: Conteudo[], indice = 0) => {
  const blocos = c.filter((b) => b.type === "text") as { text: string }[];
  return JSON.parse(blocos[indice].text);
};

describe("token do visualizador", () => {
  it("ida e volta com tipo e id", () => {
    const token = gerarTokenVisualizador("desenho", "des_123");
    expect(verificarTokenVisualizador(token)).toEqual({ tipo: "desenho", id: "des_123" });
  });

  it("recusa token vencido", () => {
    const token = gerarTokenVisualizador("cena", "cena_1", 60, 1_000);
    expect(verificarTokenVisualizador(token, 1_030)).not.toBeNull();
    expect(verificarTokenVisualizador(token, 1_061)).toBeNull();
  });

  it("recusa payload adulterado e assinatura trocada", () => {
    const token = gerarTokenVisualizador("cena", "cena_1");
    const [corpo, assinatura] = token.split(".");
    const outro = Buffer.from(JSON.stringify({ t: "cena", i: "cena_outra", exp: 9_999_999_999 })).toString("base64url");
    expect(verificarTokenVisualizador(`${outro}.${assinatura}`)).toBeNull();
    expect(verificarTokenVisualizador(`${corpo}.${"A".repeat(assinatura.length)}`)).toBeNull();
    expect(verificarTokenVisualizador("lixo")).toBeNull();
  });

  it("token de outra chave (MCP_TOKEN diferente) não vale", () => {
    const token = gerarTokenVisualizador("interface", "ui_1");
    process.env.MCP_TOKEN = "outra-chave-completamente-diferente";
    expect(verificarTokenVisualizador(token)).toBeNull();
  });

  it("gera URL com /viewer e o token", () => {
    const url = urlVisualizador("cena", "cena_9");
    expect(url.startsWith("https://exemplo.test/viewer?t=")).toBe(true);
  });
});

describe("resposta do visualizador", () => {
  it("token inválido recebe 401", async () => {
    const r = await responderVisualizador("abc.def", null);
    expect(r.status).toBe(401);
  });

  it("página HTML traz CSP restrita e a interface roda em iframe sem scripts", async () => {
    const criado = textoJson(await chamar("criar_desenho", { nome: "Tela", largura: 200, altura: 100 }));
    const token = gerarTokenVisualizador("desenho", criado.desenho_id);
    const r = await responderVisualizador(token, null);
    expect(r.status).toBe(200);
    expect(r.tipoConteudo).toContain("text/html");
    expect(String(r.cabecalhos?.["Content-Security-Policy"])).toContain("default-src 'none'");
    expect(String(r.corpo)).toContain("setAttribute(\"sandbox\", \"\")");
    expect(String(r.corpo)).toContain("/viewer?t=");
  });

  it("JSON do desenho traz versão que muda quando o desenho muda", async () => {
    const criado = textoJson(await chamar("criar_desenho", { nome: "Versao", largura: 200, altura: 100 }));
    const id = criado.desenho_id as string;
    const token = gerarTokenVisualizador("desenho", id);

    const antes = JSON.parse(String((await responderVisualizador(token, "json")).corpo));
    expect(antes.versao).toBeTruthy();
    expect(antes.svg_data_uri).toMatch(/^data:image\/svg\+xml;base64,/);

    const repetido = JSON.parse(String((await responderVisualizador(token, "json")).corpo));
    expect(repetido.versao).toBe(antes.versao);

    const loja = obterLojaDesenhos();
    const desenho = (await loja.obter(id))!;
    await loja.salvar({ ...desenho, fundo: "#ff0000" });

    const depois = JSON.parse(String((await responderVisualizador(token, "json")).corpo));
    expect(depois.versao).not.toBe(antes.versao);
  });

  it("GLB só para cenas", async () => {
    const criado = textoJson(await chamar("criar_desenho", { nome: "Nao3d" }));
    const r = await responderVisualizador(gerarTokenVisualizador("desenho", criado.desenho_id), "glb");
    expect(r.status).toBe(400);
  });

  it("objeto inexistente recebe 404", async () => {
    const r = await responderVisualizador(gerarTokenVisualizador("cena", "cena_nao_existe"), "json");
    expect(r.status).toBe(404);
  });
});

describe("ferramentas de link", () => {
  it("criar_cena devolve visualizador_url junto do cena_id", async () => {
    const resultado = await chamar("criar_cena", { nome: "Caneca" });
    const dados = textoJson(resultado, 0);
    const link = textoJson(resultado, 1);
    expect(dados.cena_id).toBeTruthy();
    expect(link.visualizador_url).toContain("https://exemplo.test/viewer?t=");
    const token = new URL(link.visualizador_url).searchParams.get("t")!;
    expect(verificarTokenVisualizador(token)).toEqual({ tipo: "cena", id: dados.cena_id });
  });

  it("abrir_visualizador confirma o objeto e devolve o link", async () => {
    const criado = textoJson(await chamar("criar_desenho", { nome: "Abrir" }));
    const r = textoJson(await chamar("abrir_visualizador", { tipo: "desenho", id: criado.desenho_id }));
    expect(r.nome).toBe("Abrir");
    expect(r.visualizador_url).toContain("/viewer?t=");
  });

  it("abrir_visualizador recusa id inexistente", async () => {
    await expect(chamar("abrir_visualizador", { tipo: "interface", id: "ui_inexistente" })).rejects.toThrow();
  });
});

import { obterLoja } from "../armazenamento/loja.js";
import { obterLojaDesenhos } from "../desenho2d/loja.js";
import { desenhoParaSvg } from "../desenho2d/svg.js";
import { obterLojaInterfaces } from "../interface/loja.js";
import { htmlPreview } from "../interface/preview.js";
import { gerarGlbDaCena } from "../geometria/exportar.js";
import { baixarExportacao } from "../armazenamento/arquivos.js";
import { verificarTokenVisualizador, versaoDe, type AlvoVisualizador } from "./token.js";
import { paginaVisualizador } from "./pagina.js";

export interface RespostaVisualizador {
  status: number;
  tipoConteudo: string;
  corpo: string | Buffer;
  cabecalhos?: Record<string, string>;
}

const CABECALHOS_BASE = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

const CSP =
  "default-src 'none'; script-src 'unsafe-inline' https://cdn.jsdelivr.net; style-src 'unsafe-inline'; " +
  "img-src data: blob:; connect-src 'self'; frame-src 'self' data: blob:; base-uri 'none'; form-action 'none'";

const erro = (status: number, mensagem: string): RespostaVisualizador => ({
  status,
  tipoConteudo: "application/json; charset=utf-8",
  corpo: JSON.stringify({ erro: mensagem }),
  cabecalhos: CABECALHOS_BASE,
});

/** Estado atual do objeto: nome, versão (muda a cada alteração) e o conteúdo para exibir. */
export interface EstadoVisualizacao {
  tipo: AlvoVisualizador["tipo"];
  id: string;
  nome: string;
  versao: string;
  persistente: boolean;
  svg_data_uri?: string;
  html?: string;
  objetos?: number;
  largura?: number;
  altura?: number;
}

export async function estadoVisualizacao(alvo: AlvoVisualizador): Promise<EstadoVisualizacao | null> {
  if (alvo.tipo === "cena") {
    const loja = obterLoja();
    const cena = await loja.obter(alvo.id);
    if (!cena) return null;
    return {
      tipo: "cena",
      id: alvo.id,
      nome: cena.nome,
      versao: versaoDe(JSON.stringify(cena)),
      persistente: loja.persistente,
      objetos: cena.objetos.length,
    };
  }
  if (alvo.tipo === "modelo") {
    // O modelo fica no armazenamento: o id é o caminho do arquivo, e o estado não precisa baixá-lo.
    const nome = alvo.id.split("/").pop() ?? alvo.id;
    return { tipo: "modelo", id: alvo.id, nome, versao: versaoDe(alvo.id), persistente: true };
  }
  if (alvo.tipo === "desenho") {
    const loja = obterLojaDesenhos();
    const desenho = await loja.obter(alvo.id);
    if (!desenho) return null;
    const svg = desenhoParaSvg(desenho);
    return {
      tipo: "desenho",
      id: alvo.id,
      nome: desenho.nome,
      versao: versaoDe(svg),
      persistente: loja.persistente,
      svg_data_uri: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`,
      largura: desenho.largura,
      altura: desenho.altura,
    };
  }
  const loja = obterLojaInterfaces();
  const ui = await loja.obter(alvo.id);
  if (!ui) return null;
  const html = htmlPreview(ui);
  return {
    tipo: "interface",
    id: alvo.id,
    nome: ui.nome,
    versao: versaoDe(html),
    persistente: loja.persistente,
    html,
    largura: ui.largura,
    altura: ui.altura,
  };
}

/**
 * Decide a resposta do visualizador:
 * - sem formato: página HTML que se atualiza sozinha;
 * - formato=json: estado atual com versão (a página consulta a cada 2 s);
 * - formato=glb: modelo 3D atual (só cenas).
 */
export async function responderVisualizador(token: string | null, formato: string | null): Promise<RespostaVisualizador> {
  const alvo = token ? verificarTokenVisualizador(token) : null;
  if (!alvo) return erro(401, "Link inválido ou expirado. Gere um novo com abrir_visualizador.");

  if (formato === "glb" && alvo.tipo === "modelo") {
    if (!alvo.id.toLowerCase().endsWith(".glb")) return erro(422, "Este modelo não está em GLB, e o visualizador só mostra GLB.");
    const dados = await baixarExportacao(alvo.id);
    if (!dados) return erro(404, "Modelo não encontrado. O link pode ter expirado.");
    return { status: 200, tipoConteudo: "model/gltf-binary", corpo: dados, cabecalhos: CABECALHOS_BASE };
  }

  if (formato === "glb") {
    if (alvo.tipo !== "cena") return erro(400, "GLB só existe para cenas 3D.");
    const loja = obterLoja();
    const cena = await loja.obter(alvo.id);
    if (!cena) return erro(404, "Cena não encontrada.");
    try {
      const glb = await gerarGlbDaCena(cena);
      return { status: 200, tipoConteudo: "model/gltf-binary", corpo: glb, cabecalhos: CABECALHOS_BASE };
    } catch (e) {
      return erro(422, e instanceof Error ? e.message : "Cena sem objetos visíveis.");
    }
  }

  const estado = await estadoVisualizacao(alvo);
  if (!estado) return erro(404, "Objeto não encontrado. Ele pode ter sido apagado ou o armazenamento não é persistente.");

  if (formato === "json") {
    return {
      status: 200,
      tipoConteudo: "application/json; charset=utf-8",
      corpo: JSON.stringify(estado),
      cabecalhos: CABECALHOS_BASE,
    };
  }

  return {
    status: 200,
    tipoConteudo: "text/html; charset=utf-8",
    corpo: paginaVisualizador(token!, estado),
    cabecalhos: { ...CABECALHOS_BASE, "Content-Security-Policy": CSP },
  };
}

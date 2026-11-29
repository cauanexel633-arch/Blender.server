import type { ImagemEntrada } from "../agentes/provedores.js";

/** Anexo enviado pelo front-end: arquivo de texto (texto) ou imagem/arquivo binário (base64). Pastas chegam como vários anexos com o caminho no nome. */
export interface Anexo {
  nome: string;
  tipo: string;
  texto?: string;
  base64?: string;
}

const EXTENSOES_TEXTO = /\.(md|txt|csv|tsv|json|ya?ml|xml|html?|css|scss|js|jsx|mjs|cjs|ts|tsx|py|rb|go|rs|java|kt|swift|c|h|cpp|hpp|cs|php|sh|sql|toml|ini|gradle|lua|luau|vue|svelte|dart|r|ipynb|log)$/i;
const MIMES_IMAGEM = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const MAX_TEXTO_ARQUIVO = 200_000;
const MAX_TEXTO_TOTAL = 800_000;
const MAX_IMAGEM_TOTAL_B64 = 3_000_000;

export interface AnexosProcessados {
  /** Conteúdo textual para a mensagem do usuário, já com cabeçalho por arquivo. */
  texto: string;
  imagens: ImagemEntrada[];
  avisos: string[];
  arquivos: number;
}

/**
 * Prepara anexos para o modelo: texto entra na mensagem, imagens viram imagens de entrada.
 * Arquivos binários que não dá para ler aqui (PDF, zip, etc.) são listados e avisados, sem conteúdo.
 */
export function processarAnexos(anexos: Anexo[]): AnexosProcessados {
  const avisos: string[] = [];
  const partes: string[] = [];
  const imagens: ImagemEntrada[] = [];
  let totalTexto = 0;
  let totalImagem = 0;

  for (const a of anexos) {
    const ehTexto = (a.texto !== undefined) || a.tipo.startsWith("text/") || EXTENSOES_TEXTO.test(a.nome);
    if (ehTexto && a.texto !== undefined) {
      let conteudo = a.texto;
      if (conteudo.length > MAX_TEXTO_ARQUIVO) {
        conteudo = conteudo.slice(0, MAX_TEXTO_ARQUIVO);
        avisos.push(`"${a.nome}" foi cortado em ${MAX_TEXTO_ARQUIVO} caracteres`);
      }
      if (totalTexto + conteudo.length > MAX_TEXTO_TOTAL) {
        avisos.push(`"${a.nome}" não coube no limite total de texto e foi ignorado`);
        continue;
      }
      totalTexto += conteudo.length;
      partes.push(`--- Arquivo: ${a.nome} ---\n${conteudo}`);
    } else if (MIMES_IMAGEM.has(a.tipo) && a.base64) {
      if (totalImagem + a.base64.length > MAX_IMAGEM_TOTAL_B64) {
        avisos.push(`a imagem "${a.nome}" passou do limite de tamanho e foi ignorada`);
        continue;
      }
      totalImagem += a.base64.length;
      imagens.push({ mimeType: a.tipo, data: a.base64 });
    } else {
      avisos.push(`"${a.nome}" (${a.tipo || "tipo desconhecido"}) não pode ser lido diretamente; envie como texto ou imagem`);
    }
  }

  return { texto: partes.join("\n\n"), imagens, avisos, arquivos: anexos.length };
}

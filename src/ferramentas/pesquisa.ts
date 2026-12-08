import { z } from "zod";
import { lerPagina, pesquisarWeb } from "../web/busca.js";
import { buscarImagens, diagnosticarFontes } from "../web/fontes.js";
import { definir, texto } from "./tipos.js";

export const ferramentasPesquisa = [
  definir({
    nome: "pesquisar_web",
    titulo: "Pesquisar na web",
    descricao:
      "Pesquisa na internet e devolve títulos, URLs e trechos. Use para achar referências (medidas reais, fotos, especificações, tutoriais). Depois use ler_pagina para detalhes.",
    somenteLeitura: true,
    schema: {
      consulta: z.string().min(2).max(300),
      quantidade: z.number().int().min(1).max(10).default(5),
    },
    executar: async (a) => texto(await pesquisarWeb(a.consulta, a.quantidade)),
  }),

  definir({
    nome: "ler_pagina",
    titulo: "Ler página",
    descricao:
      "Lê o texto de uma página pública (http/https) e devolve o conteúdo limpo, sem HTML. Endereços internos são bloqueados.",
    somenteLeitura: true,
    schema: {
      url: z.url(),
      max_caracteres: z.number().int().min(500).max(20000).default(6000),
    },
    executar: async (a) => texto(await lerPagina(a.url, a.max_caracteres)),
  }),

  definir({
    nome: "buscar_imagens",
    titulo: "Buscar imagens de referência",
    descricao:
      "Procura fotos e ilustrações de referência com licença aberta (Openverse e Wikimedia Commons). Devolve o endereço da imagem, a página de origem e a licença de cada uma. Cite a licença ao usar.",
    somenteLeitura: true,
    schema: {
      consulta: z.string().min(2).max(300),
      quantidade: z.number().int().min(1).max(10).default(5),
    },
    executar: async (a) => texto(await buscarImagens(a.consulta, a.quantidade)),
  }),

  definir({
    nome: "diagnosticar_pesquisa",
    titulo: "Diagnosticar fontes de pesquisa",
    descricao:
      "Testa ao vivo cada fonte de pesquisa (DuckDuckGo, Wikipédia pt e en, Openverse, Wikimedia Commons) e informa se respondeu, quantos resultados trouxe, o tempo e o erro exato, se houver. Use para saber qual fonte está fora.",
    somenteLeitura: true,
    schema: {
      consulta: z.string().min(2).max(100).default("cadeira de madeira"),
    },
    executar: async (a) => {
      const resultados = await diagnosticarFontes(a.consulta);
      const ativas = resultados.filter((r) => r.ok).length;
      return texto({ fontes_ok: `${ativas} de ${resultados.length}`, fontes: resultados });
    },
  }),
];

import { z } from "zod";
import { buscarIcones, buscarPolyHaven } from "../biblioteca/buscar.js";
import { definir, texto } from "./tipos.js";

export const ferramentasBiblioteca = [
  definir({
    nome: "buscar_biblioteca",
    titulo: "Buscar em bibliotecas online",
    descricao:
      "Procura recursos gratuitos em bibliotecas online e devolve links com a licença: modelo3d e textura e hdri (Poly Haven, CC0) e icone (Iconify, SVG). Só busca: não baixa nem altera o projeto. Para usar um modelo, peça ao usuário para confirmar o link antes de baixar. Use em inglês para melhores resultados, ex.: 'wooden chair', 'brick wall', 'sword'.",
    somenteLeitura: true,
    schema: {
      tipo: z.enum(["modelo3d", "textura", "hdri", "icone"]).describe("Tipo de recurso"),
      termo: z.string().min(2).max(100).describe("O que procurar, em inglês"),
      limite: z.number().int().min(1).max(30).default(10).describe("Máximo de resultados"),
      prefixo_icones: z.string().max(40).optional().describe("Só para icone: conjunto de ícones, ex.: 'mdi', 'lucide', 'tabler'"),
    },
    executar: async ({ tipo, termo, limite, prefixo_icones }) => {
      let itens;
      if (tipo === "icone") {
        itens = await buscarIcones(termo, limite, prefixo_icones);
      } else {
        const polytipo = tipo === "modelo3d" ? "models" : tipo === "textura" ? "textures" : "hdris";
        itens = await buscarPolyHaven(termo, polytipo, limite);
      }
      return texto({
        tipo,
        termo,
        total: itens.length,
        resultados: itens,
        aviso: "Licenças: confira o campo licenca antes de usar. Nada foi baixado.",
      });
    },
  }),
];

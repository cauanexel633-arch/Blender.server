import { z } from "zod";
import { AREAS, HABILIDADES, textoDaArea } from "../habilidades/areas.js";
import { habilidadesAprendidas } from "../aluno/producao.js";
import { textoKit } from "../habilidades/kit.js";
import type { AreaBanco } from "../habilidades/banco.js";

/** Área do guia nativo → área do banco de skills (Skills-Modelagem). */
const MAPA_KIT: Record<string, AreaBanco> = {
  modelagem3d: "3d",
  animacao3d: "3d",
  desenho2d: "2d",
  pixelart: "2d",
  interface: "interface",
  vfx: "vfx",
};
import { definir, texto } from "./tipos.js";

export const ferramentasHabilidades = [
  definir({
    nome: "consultar_habilidades",
    titulo: "Consultar habilidades",
    descricao:
      "Devolve o guia profissional de uma área antes de criar: modelagem3d, impressao3d, animacao3d, desenho2d, pixelart, vfx, interface ou audio. Use ao começar um trabalho nessa área para seguir o fluxo, as medidas e a checagem finais. Sem área, lista as áreas.",
    somenteLeitura: true,
    schema: {
      area: z.enum(AREAS).optional().describe("Área do trabalho. Se omitida, lista as áreas disponíveis"),
    },
    executar: async ({ area }) => {
      if (!area) {
        return texto({
          areas: AREAS.map((a) => ({ area: a, titulo: HABILIDADES[a].titulo })),
          aviso: "Chame de novo com a área do trabalho para ver o guia completo.",
        });
      }
      // Primeiro o kit de referência da área (Skills-Modelagem), depois o guia nativo.
      const kit = textoKit(MAPA_KIT[area] ?? "geral");
      const guia = [kit, textoDaArea(area)].filter(Boolean).join("\n\n");
      if (area === "modelagem3d") {
        // Habilidades que o aluno de modelagem criou e validou com melhora de nota.
        const aprendidas = await habilidadesAprendidas().catch(() => "");
        if (aprendidas) return texto(`${guia}\n\nHABILIDADES APRENDIDAS (validadas pelo aluno, com melhora de nota):\n${aprendidas}`);
      }
      return texto(guia);
    },
  }),
];

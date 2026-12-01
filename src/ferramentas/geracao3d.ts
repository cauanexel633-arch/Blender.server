import { z } from "zod";
import { publicarExportacao, LIMITE_ARQUIVO_BYTES } from "../armazenamento/arquivos.js";
import { baixarArquivoEspaco, lerEspaco } from "../geracao3d/gradio.js";
import { baixarImagemReferencia } from "../geracao3d/imagem.js";
import { ESPACO_IMAGEM, ESPACO_TEXTO, iniciarImagemHunyuan, iniciarTextoHunyuan } from "../geracao3d/hunyuan.js";
import { definir, texto } from "./tipos.js";
import { urlVisualizador } from "../visualizador/token.js";

type FormatoModelo = "glb" | "ply" | "obj";
type Origem = "texto" | "imagem";

const MIME: Record<FormatoModelo, string> = {
  glb: "model/gltf-binary",
  ply: "application/octet-stream",
  obj: "model/obj",
};

const LICENCA = "Hunyuan3D (Tencent): licença própria, com restrições de território e uso comercial. Confira antes de usar comercialmente.";

export const ferramentasGeracao3d = [
  definir({
    nome: "gerar_modelo_3d_ia",
    titulo: "Gerar modelo 3D por IA (Hunyuan3D, gratuito)",
    descricao:
      "Agente de geração 3D com Hunyuan3D (Tencent), gratuito, em Spaces públicos do Hugging Face. Dois caminhos:\n" +
      "1) Só o pedido em texto (sem imagem_url): gera o modelo a partir da descrição (Hunyuan3D-1).\n" +
      "2) Com imagem_url (link https de PNG ou JPEG, até 8 MB): o sistema baixa a imagem e gera o modelo a partir dela (Hunyuan3D-2, com textura).\n" +
      "A geração leva de dezenas de segundos a alguns minutos e tem fila e cota gratuitas: devolve um previsao_id. " +
      "Depois chame consultar_modelo_3d_ia com esse id e a origem devolvida ('texto' ou 'imagem'), até o status ser concluido.",
    schema: {
      pedido: z.string().min(2).max(400).describe("Descrição do objeto. Vira o texto da geração no caminho de texto"),
      imagem_url: z
        .string()
        .url()
        .refine((u) => u.startsWith("https://"), "use um link https")
        .optional()
        .describe("Link https de uma imagem de referência (PNG ou JPEG, até 8 MB). Se vier, a geração é a partir da imagem"),
    },
    executar: async (a) => {
      if (!a.imagem_url) {
        const eventId = await iniciarTextoHunyuan(a.pedido);
        return texto({
          previsao_id: eventId,
          origem: "texto",
          modelo: "Hunyuan3D-1 (Space gratuito da Tencent)",
          status: "starting",
          proximo_passo: "Chame consultar_modelo_3d_ia com previsao_id e origem='texto' até o status ser concluido.",
        });
      }
      // Valida o link (https, endereço público, PNG/JPEG); quem baixa a imagem para o modelo é o Space.
      await baixarImagemReferencia(a.imagem_url);
      const eventId = await iniciarImagemHunyuan(a.imagem_url);
      return texto({
        previsao_id: eventId,
        origem: "imagem",
        modelo: "Hunyuan3D-2 (Space gratuito da Tencent)",
        status: "starting",
        proximo_passo: "Chame consultar_modelo_3d_ia com previsao_id e origem='imagem' até o status ser concluido.",
      });
    },
  }),

  definir({
    nome: "consultar_modelo_3d_ia",
    titulo: "Consultar geração 3D por IA",
    descricao:
      "Acompanha uma geração criada por gerar_modelo_3d_ia. Enquanto estiver processando, devolve o status. Quando ficar pronta, baixa o arquivo, guarda no servidor e devolve o link (válido 1 hora) e o link do visualizador (válido 2 horas). " +
      "Se falhar, devolve o erro: o Space gratuito tem fila e cota, então tente de novo em instantes.",
    somenteLeitura: true,
    schema: {
      previsao_id: z.string().min(3).max(100),
      origem: z.enum(["texto", "imagem"]).describe("O que veio em gerar_modelo_3d_ia: 'texto' ou 'imagem'"),
    },
    executar: async (a) => {
      const espaco = a.origem === "texto" ? ESPACO_TEXTO : ESPACO_IMAGEM;
      const situacao = await lerEspaco(espaco, a.previsao_id);
      if (situacao.estado === "processando") {
        return texto({ previsao_id: a.previsao_id, status: "processing", proximo_passo: "Chame de novo em alguns segundos." });
      }
      if (situacao.estado === "erro") {
        return texto({ previsao_id: a.previsao_id, status: "failed", erro: situacao.erro, proximo_passo: "Tente gerar de novo em instantes." });
      }

      const dados = await baixarArquivoEspaco(situacao.arquivo.url, LIMITE_ARQUIVO_BYTES);
      const formato = (/\.(glb|ply|obj)(\?|$)/i.exec(situacao.arquivo.url)?.[1]?.toLowerCase() as FormatoModelo | undefined) ?? "glb";
      const link = await publicarExportacao(`modelo-${a.origem}-${a.previsao_id}.${formato}`, dados, MIME[formato]);
      if (!link) {
        return texto({ previsao_id: a.previsao_id, status: "concluido", erro: "armazenamento não configurado no servidor, não há como entregar o arquivo" });
      }
      return texto({
        previsao_id: a.previsao_id,
        status: "concluido",
        origem: a.origem,
        formato,
        tamanho_bytes: dados.length,
        link: link.url,
        expira_em: link.expira_em,
        ...(formato === "glb" ? { visualizador_url: urlVisualizador("modelo", link.caminho) } : {}),
        observacao: formato === "glb" ? undefined : `O arquivo saiu em ${formato.toUpperCase()}, não em GLB. A conversão para GLB ainda não foi feita.`,
        licenca: LICENCA,
      });
    },
  }),
];

import { z } from "zod";
import { publicarExportacao, LIMITE_ARQUIVO_BYTES } from "../armazenamento/arquivos.js";
import { baixarImagemReferencia } from "../geracao3d/imagem.js";
import { baixarGlbHunyuan, consultarJobHunyuan, criarJobHunyuan } from "../geracao3d/hunyuan.js";
import { definir, texto } from "./tipos.js";
import { urlVisualizador } from "../visualizador/token.js";

const LICENCA = "Hunyuan3D 2.0 (Tencent): licença própria, com restrições de território e uso comercial. Confira antes de usar comercialmente.";

export const ferramentasGeracao3d = [
  definir({
    nome: "gerar_modelo_3d_ia",
    titulo: "Gerar modelo 3D a partir de imagem (Hunyuan3D)",
    descricao:
      "Gera um modelo 3D com textura a partir de uma imagem de referência, usando Hunyuan3D 2.0 (Tencent) rodando no worker com GPU do projeto. " +
      "Precisa de imagem_url (link https de PNG ou JPEG, até 8 MB), com o objeto centralizado e fundo simples. " +
      "Ainda não gera a partir de texto: se o usuário só descreveu o objeto, peça a imagem. " +
      "A geração leva de dezenas de segundos a alguns minutos: devolve um previsao_id. Depois chame consultar_modelo_3d_ia com esse id até o status ser concluido.",
    schema: {
      pedido: z.string().min(2).max(400).describe("Descrição do objeto, para registro"),
      imagem_url: z
        .string()
        .url()
        .refine((u) => u.startsWith("https://"), "use um link https")
        .describe("Link https de uma imagem de referência (PNG ou JPEG, até 8 MB)"),
    },
    executar: async (a) => {
      const imagem = await baixarImagemReferencia(a.imagem_url);
      const id = await criarJobHunyuan(imagem);
      return texto({
        previsao_id: id,
        origem: "imagem",
        modelo: "Hunyuan3D 2.0 (worker com GPU)",
        status: "queued",
        proximo_passo: "Chame consultar_modelo_3d_ia com previsao_id e origem='imagem' até o status ser concluido.",
      });
    },
  }),

  definir({
    nome: "consultar_modelo_3d_ia",
    titulo: "Consultar geração 3D",
    descricao:
      "Acompanha uma geração criada por gerar_modelo_3d_ia. Enquanto estiver na fila ou processando, devolve o status. " +
      "Quando ficar pronta, baixa o GLB, guarda no servidor e devolve o link (válido 1 hora) e o link do visualizador (válido 2 horas). " +
      "Se falhar, devolve o erro.",
    somenteLeitura: true,
    schema: {
      previsao_id: z.string().min(3).max(100),
      origem: z.enum(["imagem"]).describe("O que veio em gerar_modelo_3d_ia"),
    },
    executar: async (a) => {
      const job = await consultarJobHunyuan(a.previsao_id);
      if (job.status === "queued" || job.status === "processing") {
        return texto({ previsao_id: a.previsao_id, status: job.status, proximo_passo: "Chame de novo em alguns segundos." });
      }
      if (job.status === "failed") {
        return texto({ previsao_id: a.previsao_id, status: "failed", erro: job.erro ?? "a geração falhou no worker", proximo_passo: "Tente de novo com outra imagem ou verifique o worker." });
      }

      const dados = await baixarGlbHunyuan(a.previsao_id, LIMITE_ARQUIVO_BYTES);
      const link = await publicarExportacao(`modelo-hunyuan-${a.previsao_id}.glb`, dados, "model/gltf-binary");
      if (!link) {
        return texto({ previsao_id: a.previsao_id, status: "concluido", erro: "armazenamento não configurado no servidor, não há como entregar o arquivo" });
      }
      return texto({
        previsao_id: a.previsao_id,
        status: "concluido",
        formato: "glb",
        tamanho_bytes: dados.length,
        link: link.url,
        expira_em: link.expira_em,
        visualizador_url: urlVisualizador("modelo", link.caminho),
        licenca: LICENCA,
      });
    },
  }),
];

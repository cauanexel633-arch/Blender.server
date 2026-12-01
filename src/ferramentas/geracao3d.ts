import { z } from "zod";
import { publicarExportacao, LIMITE_ARQUIVO_BYTES } from "../armazenamento/arquivos.js";
import { baixarImagemReferencia } from "../geracao3d/imagem.js";
import { consultarTextoGratis, iniciarTextoGratis } from "../geracao3d/gradio.js";
import {
  baixarArquivo,
  consultarPrevisao,
  criarPrevisaoImagem,
  linkModelo,
  type FormatoModelo,
} from "../geracao3d/replicate.js";
import { escolherMotor, outroMotor, type Motor } from "../geracao3d/selecao.js";
import { definir, texto } from "./tipos.js";
import { urlVisualizador } from "../visualizador/token.js";

type Origem = "texto" | Motor;

const MIME: Record<FormatoModelo, string> = {
  glb: "model/gltf-binary",
  ply: "application/octet-stream",
  obj: "model/obj",
};

const LICENCA: Record<Origem, string> = {
  texto: "Shap-E (Space gratuito): confira a licença do modelo antes de uso comercial.",
  trellis: "TRELLIS: licença MIT.",
  hunyuan: "Hunyuan3D 2.1 tem licença própria da Tencent, com restrições de território e uso comercial. Confira antes de usar.",
};

export const ferramentasGeracao3d = [
  definir({
    nome: "gerar_modelo_3d_ia",
    titulo: "Gerar modelo 3D por IA",
    descricao:
      "Agente de geração 3D. Dois caminhos:\n" +
      "1) Só o pedido em texto (sem imagem_url): gera o modelo 3D a partir da descrição, com o modelo de texto para 3D (Shap-E), em um Space gratuito do Hugging Face (com fila e cota).\n" +
      "2) Com imagem_url (link https de PNG ou JPEG): o sistema baixa a imagem e gera o modelo a partir dela, com o modelo de imagem para 3D. " +
      "Nesse caminho escolhe sozinho o motor pelo pedido: TRELLIS para seres vivos e objetos texturizados; Hunyuan3D 2.1 para peças rígidas e produtos. Use motor='trellis' ou 'hunyuan' para forçar.\n" +
      "A geração leva de dezenas de segundos a alguns minutos: devolve um previsao_id. Depois chame consultar_modelo_3d_ia com esse id e a origem devolvida, até o status ser concluido. " +
      "Cobra por uso no Replicate.",
    schema: {
      pedido: z.string().min(2).max(400).describe("Descrição do objeto. Vira o texto da geração, ou ajuda a escolher o motor quando há imagem"),
      imagem_url: z
        .string()
        .url()
        .refine((u) => u.startsWith("https://"), "use um link https")
        .optional()
        .describe("Link https de uma imagem de referência (PNG ou JPEG, até 8 MB). Se vier, a geração é a partir da imagem"),
      motor: z.enum(["auto", "trellis", "hunyuan"]).default("auto").describe("Só vale quando há imagem_url"),
    },
    executar: async (a) => {
      if (!a.imagem_url) {
        const eventId = await iniciarTextoGratis(a.pedido);
        return texto({
          previsao_id: eventId,
          origem: "texto",
          modelo: "shap-e (Space gratuito do Hugging Face)",
          status: "starting",
          proximo_passo: "Chame consultar_modelo_3d_ia com previsao_id e origem='texto' até o status ser concluido.",
        });
      }

      const imagem = await baixarImagemReferencia(a.imagem_url);
      const escolha = escolherMotor(a.pedido, a.motor);
      let motor: Motor = escolha.motor;
      let previsao;
      try {
        previsao = await criarPrevisaoImagem(motor, imagem);
      } catch (erro) {
        // Só troca de motor sozinho quando a escolha foi automática.
        if (a.motor !== "auto") throw erro;
        motor = outroMotor(motor);
        previsao = await criarPrevisaoImagem(motor, imagem);
      }
      return texto({
        previsao_id: previsao.id,
        origem: motor,
        motivo: a.motor === "auto" && motor === escolha.motor ? escolha.motivo : `usado ${motor} (o primeiro motor falhou ou foi pedido)`,
        status: previsao.status,
        proximo_passo: `Chame consultar_modelo_3d_ia com previsao_id e origem='${motor}' até o status ser concluido.`,
      });
    },
  }),

  definir({
    nome: "consultar_modelo_3d_ia",
    titulo: "Consultar geração 3D por IA",
    descricao:
      "Acompanha uma geração criada por gerar_modelo_3d_ia. Enquanto estiver processando, devolve o status. Quando ficar pronta, baixa o arquivo, guarda no servidor e devolve o link (válido 1 hora). " +
      "Se falhar, devolve o erro e sugere a alternativa.",
    somenteLeitura: true,
    schema: {
      previsao_id: z.string().min(3).max(100),
      origem: z.enum(["texto", "trellis", "hunyuan"]).describe("O que veio em gerar_modelo_3d_ia: 'texto', 'trellis' ou 'hunyuan'"),
    },
    executar: async (a) => {
      if (a.origem === "texto") {
        const situacao = await consultarTextoGratis(a.previsao_id);
        if (situacao.estado === "processando") {
          return texto({ previsao_id: a.previsao_id, status: "processing", proximo_passo: "Chame de novo em alguns segundos." });
        }
        if (situacao.estado === "erro") {
          return texto({ previsao_id: a.previsao_id, status: "failed", erro: situacao.erro, proximo_passo: "Tente de novo em instantes. O Space gratuito tem fila e cota." });
        }
        const dados = await baixarArquivo(situacao.arquivo.url, LIMITE_ARQUIVO_BYTES);
        const formato = /\.(glb|ply|obj)(\?|$)/i.exec(situacao.arquivo.url)?.[1]?.toLowerCase() as FormatoModelo | undefined;
        const formatoFinal: FormatoModelo = formato ?? "ply";
        const link = await publicarExportacao(`modelo-texto-${a.previsao_id}.${formatoFinal}`, dados, MIME[formatoFinal]);
        if (!link) return texto({ previsao_id: a.previsao_id, status: "concluido", erro: "armazenamento não configurado no servidor" });
        return texto({
          previsao_id: a.previsao_id,
          status: "concluido",
          origem: "texto",
          formato: formatoFinal,
          tamanho_bytes: dados.length,
          link: link.url,
          expira_em: link.expira_em,
          ...(formatoFinal === "glb" ? { visualizador_url: urlVisualizador("modelo", link.caminho) } : {}),
          observacao: formato ? (formato === "glb" ? undefined : `O arquivo saiu em ${formato.toUpperCase()}, não em GLB. A conversão para GLB ainda não foi feita.`) : "Formato não identificado pela URL; o arquivo foi guardado como PLY.",
          licenca: LICENCA.texto,
        });
      }

      const previsao = await consultarPrevisao(a.previsao_id);

      if (previsao.status === "starting" || previsao.status === "processing") {
        return texto({ previsao_id: previsao.id, status: previsao.status, proximo_passo: "Chame de novo em alguns segundos." });
      }
      if (previsao.status === "failed" || previsao.status === "canceled") {
        const alternativa = `Tente gerar de novo com motor '${outroMotor(a.origem)}'.`;
        return texto({ previsao_id: previsao.id, status: previsao.status, erro: previsao.erro ?? "a geração não terminou", proximo_passo: alternativa });
      }

      const modelo = linkModelo(previsao.saida);
      if (!modelo) {
        return texto({ previsao_id: previsao.id, status: previsao.status, erro: "a saída não trouxe um arquivo de modelo 3D (GLB, PLY ou OBJ)" });
      }
      const dados = await baixarArquivo(modelo.url, LIMITE_ARQUIVO_BYTES);
      const link = await publicarExportacao(`modelo-${a.origem}-${previsao.id}.${modelo.formato}`, dados, MIME[modelo.formato]);
      if (!link) {
        return texto({ previsao_id: previsao.id, status: "concluido", erro: "armazenamento não configurado no servidor, não há como entregar o arquivo" });
      }
      return texto({
        previsao_id: previsao.id,
        status: "concluido",
        origem: a.origem,
        formato: modelo.formato,
        tamanho_bytes: dados.length,
        link: link.url,
        expira_em: link.expira_em,
        ...(modelo.formato === "glb" ? { visualizador_url: urlVisualizador("modelo", link.caminho) } : {}),
        observacao: modelo.formato === "glb" ? undefined : `O arquivo saiu em ${modelo.formato.toUpperCase()}, não em GLB. A conversão para GLB ainda não foi feita.`,
        licenca: LICENCA[a.origem],
      });
    },
  }),
];

import { z } from "zod";
import { publicarExportacao, LIMITE_ARQUIVO_BYTES } from "../armazenamento/arquivos.js";
import { baixarGlb, consultarPrevisao, criarPrevisao, linkGlb } from "../geracao3d/replicate.js";
import { escolherMotor, outroMotor, type Motor } from "../geracao3d/selecao.js";
import { definir, texto } from "./tipos.js";

const URL_HTTPS = z
  .string()
  .url()
  .refine((u) => u.startsWith("https://"), "use um endereço https")
  .describe("Imagem de referência do objeto (PNG ou JPEG, com o objeto centralizado e fundo simples)");

export const ferramentasGeracao3d = [
  definir({
    nome: "gerar_modelo_3d_ia",
    titulo: "Gerar modelo 3D por IA a partir de imagem",
    descricao:
      "Agente de geração 3D: a partir de uma imagem de referência, gera um modelo 3D com texturas (GLB). " +
      "Escolhe sozinho o motor: TRELLIS (Microsoft) para seres vivos, personagens e objetos texturizados; Hunyuan3D 2.1 (Tencent) para peças rígidas, mecânicas e de produto. " +
      "Use motor='auto' para a escolha automática, ou force 'trellis' ou 'hunyuan'. " +
      "A geração leva de dezenas de segundos a alguns minutos: devolve um previsao_id. Depois chame consultar_modelo_3d_ia com esse id até o status ser concluido. " +
      "Precisa de uma imagem: se o usuário só descreveu o objeto, peça a imagem ou gere uma antes. Cobra por uso no Replicate.",
    schema: {
      imagem_url: URL_HTTPS,
      pedido: z.string().min(2).max(400).describe("Descrição do objeto, usada para escolher o motor no modo auto"),
      motor: z.enum(["auto", "trellis", "hunyuan"]).default("auto"),
    },
    executar: async (a) => {
      const escolha = escolherMotor(a.pedido, a.motor);
      let motor: Motor = escolha.motor;
      let previsao;
      try {
        previsao = await criarPrevisao(motor, a.imagem_url);
      } catch (erro) {
        // Só troca de motor sozinho quando a escolha foi automática; motor pedido à mão é respeitado.
        if (a.motor !== "auto") throw erro;
        motor = outroMotor(motor);
        previsao = await criarPrevisao(motor, a.imagem_url);
      }
      return texto({
        previsao_id: previsao.id,
        motor,
        motivo: a.motor === "auto" && motor === escolha.motor ? escolha.motivo : `usado ${motor} (o primeiro motor falhou ou foi pedido)`,
        status: previsao.status,
        proximo_passo: "Chame consultar_modelo_3d_ia com previsao_id e motor até o status ser concluido.",
      });
    },
  }),

  definir({
    nome: "consultar_modelo_3d_ia",
    titulo: "Consultar geração 3D por IA",
    descricao:
      "Acompanha uma geração criada por gerar_modelo_3d_ia. Enquanto estiver processando, devolve o status; quando ficar pronta, baixa o GLB, guarda no servidor e devolve o link (válido 1 hora). " +
      "Se falhar, devolve o erro: tente gerar de novo com o outro motor.",
    somenteLeitura: true,
    schema: {
      previsao_id: z.string().min(3).max(100),
      motor: z.enum(["trellis", "hunyuan"]).describe("O motor usado na geração (veio em gerar_modelo_3d_ia)"),
    },
    executar: async (a) => {
      const previsao = await consultarPrevisao(a.previsao_id);

      if (previsao.status === "starting" || previsao.status === "processing") {
        return texto({ previsao_id: previsao.id, status: previsao.status, proximo_passo: "Chame de novo em alguns segundos." });
      }
      if (previsao.status === "failed" || previsao.status === "canceled") {
        return texto({
          previsao_id: previsao.id,
          status: previsao.status,
          erro: previsao.erro ?? "a geração não terminou",
          proximo_passo: `Tente gerar de novo com motor '${outroMotor(a.motor)}'.`,
        });
      }

      const url = linkGlb(previsao.saida);
      if (!url) {
        return texto({ previsao_id: previsao.id, status: previsao.status, erro: "a saída não trouxe um arquivo GLB" });
      }
      const dados = await baixarGlb(url, LIMITE_ARQUIVO_BYTES);
      const link = await publicarExportacao(`modelo-${a.motor}-${previsao.id}.glb`, dados, "model/gltf-binary");
      if (!link) {
        return texto({ previsao_id: previsao.id, status: "concluido", erro: "armazenamento não configurado no servidor, não há como entregar o arquivo" });
      }
      return texto({
        previsao_id: previsao.id,
        status: "concluido",
        motor: a.motor,
        formato: "glb",
        tamanho_bytes: dados.length,
        link: link.url,
        expira_em: link.expira_em,
        licenca: a.motor === "hunyuan" ? "Hunyuan3D 2.1 tem licença própria da Tencent, com restrições de território e uso comercial. Confira antes de usar." : "TRELLIS: licença MIT.",
      });
    },
  }),
];

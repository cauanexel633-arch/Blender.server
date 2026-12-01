/**
 * Hunyuan3D (Tencent) em Spaces públicos do Hugging Face, gratuito para texto e para imagem.
 * - Texto → 3D: Space tencent/Hunyuan3D-1, função gen_pipe (campo de texto aceito).
 * - Imagem → 3D: Space tencent/Hunyuan3D-2, função generation_all (malha com textura).
 * A ordem dos campos segue a assinatura das funções no código dos Spaces.
 */
import { chamarEspaco, type Espaco } from "./gradio.js";

export const ESPACO_TEXTO: Espaco = { base: "https://tencent-hunyuan3d-1.hf.space", funcao: "gen_pipe" };
export const ESPACO_IMAGEM: Espaco = { base: "https://tencent-hunyuan3d-2.hf.space", funcao: "shape_generation" };

/** Texto para 3D. Campos: texto, remover fundo, sementes/passos, cor, bake, render, faces, forçar, frente, outras vistas, alinhamento. */
export function iniciarTextoHunyuan(pedido: string): Promise<string> {
  return chamarEspaco(ESPACO_TEXTO, [pedido, true, 0, 25, 0, 50, "face", false, true, 12000, false, "auto", [180], 3]);
}

/** Imagem para 3D. A imagem vai como link https: o Space baixa o arquivo. Campos: legenda, imagem, 4 vistas extras, passos, guia, semente, resolução, remover fundo, blocos, semente aleatória. */
export function iniciarImagemHunyuan(urlImagem: string): Promise<string> {
  const arquivo = { url: urlImagem, orig_name: "referencia", meta: { _type: "gradio.FileData" } };
  return chamarEspaco(ESPACO_IMAGEM, [null, arquivo, null, null, null, null, 30, 5.0, 1234, 256, true, 8000, true]);
}

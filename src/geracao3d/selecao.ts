/**
 * Escolha automática do motor de geração 3D a partir de imagem.
 *
 * Regra (determinística, sem chamada de IA):
 * - Pedidos de peças mecânicas, rígidas e de arquitetura/produto vão para o Hunyuan3D 2.1.
 * - Pedidos de seres vivos, personagens, objetos com cor, textura e detalhe orgânico vão para o TRELLIS.
 * - Sem sinal claro, usa o TRELLIS (licença MIT, sem restrição territorial conhecida).
 * Se o motor escolhido falhar, o outro pode ser pedido em seguida (motor explícito).
 */

export type Motor = "trellis" | "hunyuan";
export type PedidoMotor = "auto" | Motor;

export interface Escolha {
  motor: Motor;
  motivo: string;
}

const PISTAS_RIGIDAS = [
  "mecân", "mecan", "engrenag", "peça", "peca", "parafus", "ferrament", "máquina", "maquina", "motor",
  "carro", "veículo", "veiculo", "robô", "robo", "arquitet", "prédio", "predio", "casa", "edifício", "edificio",
  "mesa", "cadeira", "produto", "caixa", "garrafa", "embalagem", "hard surface", "hard-surface", "rígid", "rigid",
];

const PISTAS_ORGANICAS = [
  "personagem", "animal", "bicho", "pessoa", "rosto", "cabelo", "planta", "árvore", "arvore", "flor",
  "dinossauro", "dragão", "dragao", "monstro", "criatura", "comida", "fruta", "textura", "colorid", "pintad",
  "fofo", "figura", "boneco", "estátua", "estatua",
];

function contem(texto: string, pistas: string[]): string | null {
  const minusculo = texto.toLowerCase();
  return pistas.find((p) => minusculo.includes(p)) ?? null;
}

/** Escolhe o motor: pedido explícito tem prioridade; em "auto", aplica a regra pelo texto. */
export function escolherMotor(pedido: string, motorPedido: PedidoMotor = "auto"): Escolha {
  if (motorPedido !== "auto") {
    return { motor: motorPedido, motivo: `motor pedido: ${motorPedido}` };
  }
  const rigida = contem(pedido, PISTAS_RIGIDAS);
  if (rigida) return { motor: "hunyuan", motivo: `pedido com forma rígida ("${rigida}")` };
  const organica = contem(pedido, PISTAS_ORGANICAS);
  if (organica) return { motor: "trellis", motivo: `pedido orgânico ou texturizado ("${organica}")` };
  return { motor: "trellis", motivo: "sem sinal claro: TRELLIS por padrão" };
}

/** Motor alternativo, para tentar depois de uma falha. */
export function outroMotor(motor: Motor): Motor {
  return motor === "trellis" ? "hunyuan" : "trellis";
}

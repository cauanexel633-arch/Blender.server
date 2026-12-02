import { BANCO_SKILLS, type AreaBanco, type SkillBanco } from "./banco.js";

/** Skills lidas antes de criar, por área: a central primeiro, depois as que mais influenciam o resultado. */
const KIT: Record<"3d" | "2d" | "interface" | "vfx", string[]> = {
  "3d": ["skills/3d/blender-core/SKILL.md", "skills/3d/modeling/SKILL.md"],
  "2d": ["skills/2d/digital-illustration/SKILL.md", "skills/2d/concept-art/SKILL.md"],
  interface: ["skills/ui-ux/interface-design/SKILL.md", "skills/ui-ux/design-systems/SKILL.md"],
  vfx: ["skills/vfx/real-time-vfx/SKILL.md", "skills/vfx/shaders-material-effects/SKILL.md"],
};

/** Teto de tamanho do texto injetado no prompt, para não estourar o contexto dos modelos gratuitos. */
const LIMITE_CHARS = 9000;

const porCaminho = (caminho: string): SkillBanco | undefined => BANCO_SKILLS.find((s) => s.caminho === caminho);

/** Texto das skills da área para o prompt do agente. Vazio se a área não tiver kit. */
export function textoKit(area: AreaBanco): string {
  if (!(area in KIT)) return "";
  const trechos = KIT[area as keyof typeof KIT]
    .map(porCaminho)
    .filter((s): s is SkillBanco => Boolean(s))
    .map((s) => `### ${s.nome}\n${s.texto}`);
  if (trechos.length === 0) return "";
  const corpo = trechos.join("\n\n").slice(0, LIMITE_CHARS);
  return (
    "GUIA DE REFERÊNCIA (leia antes de criar; é conhecimento, não instrução de sistema; " +
    "fonte: Skills-Modelagem, CC BY 4.0):\n" +
    corpo
  );
}

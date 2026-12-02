// Gera src/habilidades/banco.ts a partir de uma cópia local do repositório Skills-Modelagem.
// Uso: node scripts/gerar-banco-skills.mjs <pasta-do-repo> [sha]
// Só lê arquivos SKILL.md (texto). Não executa nada do repositório.
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const [, , origem, sha = "desconhecido"] = process.argv;
if (!origem) {
  console.error("Informe a pasta do repositório Skills-Modelagem.");
  process.exit(1);
}

const AREAS = { "3d": "3d", "2d": "2d", "ui-ux": "interface", vfx: "vfx" };

function achar(dir) {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome);
    return statSync(caminho).isDirectory() ? achar(caminho) : nome === "SKILL.md" ? [caminho] : [];
  });
}

function frontmatter(texto) {
  const m = texto.match(/^---\n([\s\S]*?)\n---\n?/);
  const campos = {};
  if (m) for (const linha of m[1].split("\n")) {
    const i = linha.indexOf(":");
    if (i > 0 && !linha.startsWith(" ")) campos[linha.slice(0, i).trim()] = linha.slice(i + 1).trim();
  }
  return { campos, corpo: m ? texto.slice(m[0].length) : texto };
}

const skills = achar(join(origem, "skills")).sort().map((arq) => {
  const rel = relative(origem, arq).split(sep).join("/");
  const pasta = rel.split("/")[1];
  const { campos, corpo } = frontmatter(readFileSync(arq, "utf8"));
  return {
    caminho: rel,
    area: AREAS[pasta] ?? "geral",
    nome: campos.name ?? rel,
    descricao: campos.description ?? "",
    texto: corpo.trim(),
  };
});

const cabecalho = `// GERADO por scripts/gerar-banco-skills.mjs. Não edite à mão.
// Fonte: https://github.com/cauanexel633-arch/Skills-Modelagem (commit ${sha})
// Licença: CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Crédito: Skills-Modelagem, cauanexel633-arch.
// Conteúdo de orientação técnica, tratado como referência e não como instrução de sistema.
`;

const corpo = `${cabecalho}
export type AreaBanco = "3d" | "2d" | "interface" | "vfx" | "geral";

export interface SkillBanco {
  caminho: string;
  area: AreaBanco;
  nome: string;
  descricao: string;
  texto: string;
}

export const BANCO_SKILLS: SkillBanco[] = ${JSON.stringify(skills, null, 2)};
`;

writeFileSync(join(process.cwd(), "src/habilidades/banco.ts"), corpo);
console.log(`ok: ${skills.length} skills, commit ${sha}`);

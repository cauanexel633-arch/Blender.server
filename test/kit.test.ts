import { describe, expect, it } from "vitest";
import { BANCO_SKILLS } from "../src/habilidades/banco.js";
import { textoKit } from "../src/habilidades/kit.js";

describe("banco de skills (Skills-Modelagem)", () => {
  it("contém as skills do repositório, com área e texto", () => {
    expect(BANCO_SKILLS.length).toBeGreaterThanOrEqual(20);
    for (const s of BANCO_SKILLS) {
      expect(s.caminho.startsWith("skills/")).toBe(true);
      expect(s.texto.length).toBeGreaterThan(100);
    }
  });

  it("cada área com kit devolve a skill central primeiro e o aviso de referência", () => {
    for (const area of ["3d", "2d", "interface", "vfx"] as const) {
      const texto = textoKit(area);
      expect(texto.startsWith("GUIA DE REFERÊNCIA")).toBe(true);
      expect(texto.length).toBeLessThanOrEqual(9000 + 300);
    }
    expect(textoKit("3d")).toContain("Blender Core");
    expect(textoKit("interface")).toContain("### interface-design");
  });

  it("área sem kit devolve vazio", () => {
    expect(textoKit("geral")).toBe("");
  });
});

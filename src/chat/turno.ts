import { z } from "zod";
import { executarAgente, type EventoAgente } from "../agentes/agente.js";
import { criarProvedorEscolhido } from "../agentes/provedores.js";
import { todasFerramentas } from "../ferramentas/index.js";
import { comProvedor } from "../agentes/contexto.js";
import { paraAgente } from "../ferramentas/imagem.js";
import type { Ferramenta } from "../ferramentas/tipos.js";
import { anexarMensagens, buscarMemorias, criarPaginaConversa, notionAtivo } from "../memoria/notion.js";
import { baixarHabilidade } from "../integracoes/habilidades.js";
import { conectarMcp, type ConexaoMcp } from "../integracoes/mcp.js";
import { obterIntegracoes, type Integracao } from "../integracoes/armazenamento.js";
import { processarAnexos, type Anexo } from "./anexos.js";
import {
  criarConversa,
  existeConversa,
  historicoAtivo,
  salvarMensagem,
  ultimasMensagens,
} from "./conversas.js";
import type { MensagemExport } from "./exportar.js";

export const AnexoSchema = z.object({
  nome: z.string().min(1).max(300),
  tipo: z.string().max(120).default(""),
  texto: z.string().max(2_000_000).optional(),
  base64: z.string().max(4_000_000).optional(),
});

/** Corpo de POST /api/chat. */
export const RequisicaoChat = z.object({
  mensagem: z.string().min(1).max(20_000),
  conversa_id: z.string().uuid().optional(),
  provedor: z.enum(["openrouter", "anthropic"]).default("openrouter"),
  modelo: z.string().min(1).max(200).optional(),
  /** Chave da API só para esta requisição. Não é guardada nem registrada. */
  chave_api: z.string().max(500).optional(),
  /**
   * Liga todas as ferramentas do projeto (70): modelagem 3D, 2D, pixel art, animação, VFX, áudio,
   * interface Roblox, pesquisa na web, habilidades, referências, revisor e sub-agentes.
   */
  usar_ferramentas: z.boolean().default(true),
  /** Ids de integrações salvas: servidores MCP (ferramentas) e habilidades (instruções). */
  integracoes: z.array(z.string().uuid()).max(10).default([]),
  /** Usa as memórias do Notion (busca páginas antigas relevantes e salva a conversa nova). */
  memoria: z.boolean().default(true),
  max_passos: z.number().int().min(1).max(25).default(12),
  anexos: z.array(AnexoSchema).max(60).default([]),
});
export type RequisicaoChat = z.infer<typeof RequisicaoChat>;

type Emitir = (evento: unknown) => void;

const LIMITE_HISTORICO = 30_000;
const LIMITE_HABILIDADES = 60_000;

const linha = (m: MensagemExport) => `${m.papel === "usuario" ? "Usuário" : "Assistente"}: ${m.conteudo}`;

function historicoParaSistema(mensagens: MensagemExport[]): string {
  const partes: string[] = [];
  let total = 0;
  for (const m of [...mensagens].reverse()) {
    const t = linha(m);
    if (total + t.length > LIMITE_HISTORICO) break;
    total += t.length;
    partes.unshift(t);
  }
  return partes.length ? `## Histórico desta conversa (mais recente por último)\n\n${partes.join("\n\n")}` : "";
}

/**
 * Executa um turno do chat e transmite os eventos (SSE) conforme acontecem:
 * conversa, passo, texto, ferramenta_inicio, ferramenta_fim (com imagens para o preview), fim ou erro.
 */
export async function executarTurnoChat(entrada: RequisicaoChat, emitir: Emitir): Promise<void> {
  const avisos: string[] = [];
  const conexoes: ConexaoMcp[] = [];
  let conversaId: string | undefined;

  try {
    // 1. Modelo escolhido pelo usuário (valida antes de abrir a conversa).
    const provedor = criarProvedorEscolhido({ provedor: entrada.provedor, modelo: entrada.modelo, chave: entrada.chave_api });

    // 2. Conversa: continua a existente ou cria uma nova (e a página no Notion).
    let notionPaginaId: string | undefined;
    let historico: MensagemExport[] = [];
    if (historicoAtivo()) {
      if (entrada.conversa_id) {
        const existente = await existeConversa(entrada.conversa_id);
        if (!existente) throw new Error("Conversa não encontrada");
        conversaId = entrada.conversa_id;
        notionPaginaId = existente.notion_pagina_id ?? undefined;
        historico = await ultimasMensagens(conversaId, 20);
      } else {
        const titulo = entrada.mensagem.replace(/\s+/g, " ").trim().slice(0, 60);
        if (entrada.memoria && notionAtivo()) {
          try {
            notionPaginaId = await criarPaginaConversa(titulo, provedor.nome, provedor.modelo);
          } catch (erro) {
            avisos.push(`Notion: não consegui criar a página da conversa (${msg(erro)})`);
          }
        }
        conversaId = await criarConversa(titulo, provedor.nome, provedor.modelo, notionPaginaId);
      }
    } else {
      avisos.push("Sem Supabase configurado: a conversa não será salva no histórico.");
    }
    emitir({ tipo: "conversa", conversa_id: conversaId ?? null, provedor: provedor.nome, modelo: provedor.modelo });

    // 3. Contexto extra: histórico, memórias do Notion e habilidades.
    const sistemaPartes: string[] = [];
    const h = historicoParaSistema(historico);
    if (h) sistemaPartes.push(h);

    if (entrada.memoria && notionAtivo()) {
      try {
        const memorias = await buscarMemorias(entrada.mensagem);
        if (memorias.length) {
          sistemaPartes.push(
            "## Memórias de conversas anteriores (Notion)\n\n" +
              memorias.map((m) => `### ${m.titulo}\n${m.trecho}`).join("\n\n"),
          );
        }
      } catch (erro) {
        avisos.push(`Notion: não consegui ler as memórias (${msg(erro)})`);
      }
    }

    const integracoes: Integracao[] = entrada.integracoes.length ? await obterIntegracoes(entrada.integracoes) : [];
    const ferramentasExternas: Ferramenta[] = [];
    let habilidadesCarregadas = 0;
    let habilidadesTotal = 0;
    for (const integracao of integracoes) {
      if (integracao.tipo === "habilidade") {
        try {
          const texto = await baixarHabilidade(integracao.url);
          habilidadesCarregadas++;
          habilidadesTotal += texto.length;
          if (habilidadesTotal <= LIMITE_HABILIDADES) {
            sistemaPartes.push(`## Habilidade: ${integracao.nome} (fonte: ${integracao.url})\n\n${texto}`);
          } else {
            avisos.push(`habilidade "${integracao.nome}" ficou de fora por excesso de texto`);
          }
        } catch (erro) {
          avisos.push(`habilidade "${integracao.nome}": ${msg(erro)}`);
        }
      } else {
        try {
          const conexao = await conectarMcp(integracao);
          conexoes.push(conexao);
          ferramentasExternas.push(...conexao.ferramentas);
        } catch (erro) {
          avisos.push(`integração "${integracao.nome}" indisponível: ${msg(erro)}`);
        }
      }
    }

    // 4. Anexos: texto na mensagem, imagens como entrada visual.
    const anexos = processarAnexos(entrada.anexos as Anexo[]);
    avisos.push(...anexos.avisos);
    const instrucao = anexos.texto
      ? `${entrada.mensagem}\n\n## Anexos (${anexos.arquivos})\n\n${anexos.texto}`
      : entrada.mensagem;

    // 5. Ferramentas: 3D (opcional) + integrações externas.
    const ferramentas: Ferramenta[] = [
      ...(entrada.usar_ferramentas ? todasFerramentas.map(paraAgente) : []),
      ...ferramentasExternas,
    ];

    if (conversaId) await salvarMensagem(conversaId, "usuario", entrada.mensagem);
    if (notionPaginaId) {
      try {
        await anexarMensagens(notionPaginaId, [{ papel: "usuario", texto: entrada.mensagem }]);
      } catch (erro) {
        avisos.push(`Notion: não consegui salvar sua mensagem (${msg(erro)})`);
      }
    }

    // 6. Agente com streaming de eventos.
    const aoEvento = (ev: EventoAgente) => {
      if (ev.tipo === "ferramenta_fim") {
        emitir({ tipo: "ferramenta_fim", id: ev.id, nome: ev.nome, erro: ev.erro, resumo: ev.resumo, imagens: ev.imagens });
      } else {
        emitir(ev);
      }
    };

    const resultado = await comProvedor(provedor, () =>
      executarAgente({
        instrucao,
        ferramentas,
        maxPassos: entrada.max_passos,
        provedor,
        sistemaExtra: sistemaPartes.join("\n\n"),
        imagens: anexos.imagens,
        aoEvento,
      }),
    );

    // 7. Persiste a resposta e atualiza o Notion.
    if (conversaId) await salvarMensagem(conversaId, "assistente", resultado.resposta, resultado.ferramentas_usadas.map((n) => ({ nome: n })));
    if (notionPaginaId) {
      try {
        await anexarMensagens(notionPaginaId, [{ papel: "assistente", texto: resultado.resposta }]);
      } catch (erro) {
        avisos.push(`Notion: não consegui salvar a resposta (${msg(erro)})`);
      }
    }

    emitir({
      tipo: "fim",
      conversa_id: conversaId ?? null,
      resposta: resultado.resposta,
      provedor: resultado.provedor,
      modelo: resultado.modelo,
      passos: resultado.passos,
      ferramentas_usadas: resultado.ferramentas_usadas,
      limite_atingido: resultado.limite_atingido,
      habilidades_carregadas: habilidadesCarregadas,
      avisos,
    });
  } catch (erro) {
    emitir({ tipo: "erro", mensagem: msg(erro), avisos });
  } finally {
    await Promise.all(conexoes.map((c) => c.fechar()));
  }
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

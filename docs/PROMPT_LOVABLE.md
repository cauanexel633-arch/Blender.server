# Prompt para o Lovable (somente front-end)

Copie o bloco abaixo e cole no Lovable. Troque `https://SEU-PROJETO.vercel.app` pelo endereço do seu deploy.

---

Crie um front-end completo em React + TypeScript + Tailwind para um **chat com IA focado em modelagem 3D**, em português do Brasil. O back-end já existe e está pronto: **não crie nenhum back-end, banco ou função serverless**. Só consuma a API abaixo.

## Base da API e autenticação

- Base: `https://SEU-PROJETO.vercel.app`
- Todas as chamadas exigem `Authorization: Bearer <token>`.
- Crie uma tela de **login** que pede o token (o `MCP_TOKEN` do servidor). Guarde em `localStorage` e envie em todas as chamadas. Se a API responder 401, volte para o login.
- Trate os erros com mensagens claras em português.

## Endpoints

### 1. Modelos — `GET /api/modelos?somente_ferramentas=1`
Resposta:
```json
{
  "provedores": [
    { "id": "openrouter", "nome": "...", "configurado_no_servidor": true, "modelo_padrao": "...",
      "modelos": [{ "id": "...", "nome": "...", "contexto": 128000, "ferramentas": true, "imagens": false, "gratis": true }] },
    { "id": "anthropic", "nome": "...", "configurado_no_servidor": false, "modelo_padrao": "claude-sonnet-5-5",
      "modelos": [{ "id": "claude-sonnet-5-5", "nome": "...", "ferramentas": true, "imagens": true }] }
  ],
  "aviso": "opcional"
}
```
Use no seletor de modelo. Mostre um campo opcional **"Chave da API"** para o usuário colar a própria chave (OpenRouter ou Anthropic). Se `configurado_no_servidor` for `false` e não houver chave, avise antes de enviar. A chave é enviada só na requisição do chat, nunca deve ser mostrada de volta nem guardada em texto puro; se guardar, use `sessionStorage` e avise o usuário.

### 2. Chat — `POST /api/chat` (streaming SSE)
Corpo JSON:
```json
{
  "mensagem": "texto do usuário (obrigatório, até 20000 caracteres)",
  "conversa_id": "uuid opcional (omita para criar conversa nova)",
  "provedor": "openrouter | anthropic",
  "modelo": "id do modelo (opcional)",
  "chave_api": "opcional, só para esta requisição",
  "usar_ferramentas": true,
  "integracoes": ["uuid de integração", "..."],
  "memoria": true,
  "max_passos": 12,
  "anexos": [
    { "nome": "projeto/src/app.ts", "tipo": "text/plain", "texto": "conteúdo do arquivo" },
    { "nome": "foto.png", "tipo": "image/png", "base64": "dados sem o prefixo data:" }
  ]
}
```
A resposta é um stream de linhas `data: {...}` separadas por linha em branco. Eventos (campo `tipo`):

- `conversa` — `{ conversa_id, provedor, modelo }`. Guarde o `conversa_id` para as próximas mensagens.
- `passo` — `{ numero }` — nova rodada do agente.
- `texto` — `{ texto }` — texto que a IA escreveu (mostre em tempo real).
- `ferramenta_inicio` — `{ id, nome, argumentos }` — a IA começou a usar uma ferramenta (mostre um cartão "criando cena…").
- `ferramenta_fim` — `{ id, nome, erro, resumo, imagens: [{ mimeType, data }] }`. **Aqui é o preview ao vivo**: se `imagens` tiver itens, mostre a imagem no painel de preview (`data:${mimeType};base64,${data}`). `resumo` é o texto do resultado; mostre num acordeão.
- `fim` — `{ conversa_id, resposta, provedor, modelo, passos, ferramentas_usadas, limite_atingido, habilidades_carregadas, avisos[] }`. Mostre `avisos` como alertas discretos.
- `erro` — `{ mensagem, avisos[] }`.

Leia com `fetch` + `response.body.getReader()`, junte os pedaços, separe por `\n\n` e faça `JSON.parse` do que vem depois de `data: `. Cancele com `AbortController` no botão "parar".

### 3. Conversas (histórico)
- `GET /api/conversas` → `{ conversas: [{ id, titulo, provedor, modelo, criada_em, atualizada_em }] }` (mais recentes primeiro). Use na barra lateral.
- `GET /api/conversas?id=UUID` → conversa com `mensagens: [{ papel: "usuario" | "assistente", conteudo, criada_em }]`. Ao abrir uma conversa, carregue as mensagens.
- `GET /api/conversas?id=UUID&formato=markdown` → baixa o arquivo. Formatos: `markdown`, `txt`, `json`, `html`. Use `response.blob()` e um link de download com o nome do `Content-Disposition`.
- `DELETE /api/conversas?id=UUID` → apaga (peça confirmação antes).

### 4. Integrações (servidores MCP e habilidades)
- `GET /api/integracoes` → `{ integracoes: [{ id, tipo, nome, url, autenticada }] }`
- `POST /api/integracoes` com `{ "tipo": "mcp" | "habilidade", "nome": "...", "url": "https://...", "token": "opcional" }`.
  - `mcp`: servidor MCP remoto (Streamable HTTP). A resposta traz `teste.ferramentas_encontradas`.
  - `habilidade`: link de arquivo `.md` **ou link de repositório do GitHub** (o servidor usa o SKILL.md ou README.md). A resposta traz `teste.caracteres_lidos`.
  - Se houver `teste.aviso`, mostre-o: a integração foi salva, mas o teste falhou.
- `DELETE /api/integracoes?id=UUID` → remove.
- Tela "Integrações" com lista, formulário de adição (escolha do tipo com explicação curta de cada um) e botão remover. O token nunca volta para a tela.
- No chat, mostre checkboxes/chips para ligar integrações por conversa. Envie só os ids escolhidos em `integracoes`.

## Funcionalidades obrigatórias

1. **Layout de duas colunas no desktop**: à esquerda, barra lateral com "Nova conversa", lista de conversas e navegação (Chat, Integrações, Configurações). À direita, o chat. Em telas pequenas, a barra lateral vira um menu deslizante.
2. **Chat**: lista de mensagens com Markdown (use uma lib de Markdown com sanitização), campo de texto com Enter para enviar e Shift+Enter para quebrar linha, indicador de digitação e botão "Parar".
3. **Painel de preview ao vivo** (ao lado do chat, recolhível): mostra a última imagem recebida em `ferramenta_fim` e uma lista de ferramentas usadas na resposta, com status (rodando, ok, erro). Se a imagem ficar grande, permita ampliar.
4. **Seletor de modelo**: provedor + modelo, carregados de `/api/modelos`. Marque modelos gratuitos. Filtro "somente com ferramentas" ligado por padrão.
5. **Anexos**:
   - botão "Arquivo" (vários arquivos) e botão "Pasta" (`<input type="file" webkitdirectory>`);
   - arrastar e soltar;
   - arquivos de texto/código são lidos com `FileReader.readAsText` e enviados em `texto`; imagens (`png`, `jpeg`, `webp`, `gif`) em `base64` (sem o prefixo `data:`);
   - nome de arquivo de pasta = caminho relativo (`webkitRelativePath`);
   - **limite de 4 MB por requisição** (limite do servidor): mostre o total enviado e avise antes de passar do limite. Ignore pastas `node_modules`, `.git`, `dist` e arquivos binários grandes, e avise quantos foram ignorados.
6. **Exportar**: menu no cabeçalho da conversa com Markdown, TXT, JSON e HTML. Baixa pelo endpoint de exportação.
7. **Configurações**: chave da API (opcional, com aviso de segurança), interruptor "Usar todas as ferramentas do projeto (70)", interruptor "Memória do Notion" (ligado por padrão), limite de passos (1 a 25), e botão para sair (apaga o token).
8. **Estados**: carregando, vazio, erro de rede e sem conexão com a API, com mensagens em português.
9. **Acessibilidade**: foco visível, rótulos em todos os campos, contraste adequado no modo claro e no escuro.

## Visual

Design limpo e intencional, nada de aparência genérica de template. Escolha uma paleta com um acento frio (azul-petróleo ou índigo) e neutros quentes, uma fonte de texto legível (ex.: Inter ou Geist) e uma fonte de destaque para títulos. Bordas suaves, sombras leves, espaçamento generoso e animações discretas (entrada de mensagens e de cartões de ferramenta). Modo claro e escuro com alternância. Use ícones de uma biblioteca consistente (lucide).

## O que NÃO fazer

- Não criar back-end, banco, tabelas, funções serverless ou autenticação própria. Não criar Supabase.
- Não chamar OpenRouter nem Anthropic diretamente do navegador: tudo passa pela API acima.
- Não exibir nem registrar o token ou a chave da API em console, em URLs ou em logs.
- Não usar `dangerouslySetInnerHTML` com conteúdo da IA; sanitize o Markdown.

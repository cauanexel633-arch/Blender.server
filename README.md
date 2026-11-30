# bender-3d-mcp

Servidor **MCP remoto** para modelagem 3D, hospedado na **Vercel**. Não depende de computador ligado: a IA cria, edita, texturiza, renderiza, mede, exporta e pesquisa na web por ferramentas.

## Persistência Firebase

A persistência usa exclusivamente **Firebase Admin SDK**, **Cloud Firestore** e **Cloud Storage**. O SDK Admin roda somente no backend; nenhuma credencial Firebase é enviada ao navegador ou ao cliente MCP.

| Coleção Firestore | Conteúdo |
|---|---|
| `cenas` | Projetos e cenas 3D |
| `desenhos` | Projetos 2D |
| `interfaces` | Interfaces e HUDs |
| `referencias` | Biblioteca de referências aprovadas |
| `mcp_tool_events` | Eventos de execução MCP, sem argumentos ou resultados |

Arquivos exportados são armazenados no bucket privado em `exportacoes/`. Payloads JSON maiores que 750 KB são guardados no Cloud Storage em `documentos/`; o Firestore mantém o caminho e os metadados, evitando o limite de 1 MiB por documento.

### Configuração

1. Crie um projeto no Firebase Console.
2. Ative o Cloud Firestore em modo Native e crie o bucket do Cloud Storage.
3. Crie uma conta de serviço com permissões mínimas para Firestore e Storage.
4. Gere uma chave JSON e cadastre o conteúdo completo em `FIREBASE_SERVICE_ACCOUNT_JSON` como variável Sensitive no backend.
5. Cadastre `FIREBASE_PROJECT_ID` e `FIREBASE_STORAGE_BUCKET` (nome exato do bucket, por exemplo `seu-projeto.firebasestorage.app`).
6. Mantenha `MCP_TOKEN` inalterado: a autenticação MCP e OAuth continuam independentes do Firebase.

O Admin SDK 14 requer Node.js 22 ou superior. A chave de serviço deve existir somente em variáveis de ambiente do servidor, nunca em `public/`, no browser ou no cliente MCP.

### Migração dos dados antigos

O script `scripts/migrate-supabase-to-firebase.mjs` é uma ferramenta temporária de importação, não uma dependência do runtime. Ele copia as coleções antigas e o bucket `exportacoes` preservando os IDs e caminhos. A origem não é apagada.

Configure localmente:
- `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` da origem antiga;
- `FIREBASE_SERVICE_ACCOUNT_JSON` e `FIREBASE_STORAGE_BUCKET` do destino.

Primeiro faça uma prévia sem gravação:

```bash
npm run migrate:firebase:preview
```

Depois, quando a prévia estiver correta, execute a cópia:

```bash
npm run migrate:firebase
```

O Supabase deve estar acessível durante a cópia. Não apague o projeto antigo antes de conferir contagens, arquivos e amostras no Firebase.

## Painel de atividade MCP

A página inicial abre o monitor de execução. Informe o token MCP para acompanhar chamadas feitas por qualquer cliente conectado ao mesmo servidor. O navegador mantém o token apenas em memória e consulta `/api/atividade` a cada 3 segundos. A coleção Firestore é compartilhada entre instâncias.

## Desenvolvimento

```bash
npm ci
npm test
npm run build
```

Sem credenciais Firebase, os testes e desenvolvimento usam lojas em memória. Isso não é persistente entre invocações serverless.

## Deploy Vercel

1. Configure Node.js 22 ou superior.
2. Cadastre `FIREBASE_SERVICE_ACCOUNT_JSON`, `FIREBASE_PROJECT_ID`, `FIREBASE_STORAGE_BUCKET` e `MCP_TOKEN` como variáveis do servidor.
3. Configure também as chaves do agente e da busca web se usadas.
4. Faça deploy e confira `/health`: `persistencia: true` indica Firebase configurado.

## Compatibilidade MCP

- `api/mcp.ts` permanece inalterado.
- `/mcp`, Streamable HTTP, modo stateless e protocolo MCP permanecem iguais.
- `src/auth.ts`, OAuth 2.1, PKCE, `MCP_TOKEN` e tokens existentes permanecem inalterados.
- A migração altera apenas a persistência e o armazenamento de arquivos.

## Segurança

- Credenciais Firebase ficam apenas no servidor.
- O bucket de exportações deve ser privado; links são assinados por uma hora.
- Eventos MCP armazenam somente ferramenta, status, timestamps, duração e ID da instância.
- O script de migração nunca apaga dados na origem.

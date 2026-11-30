# bender-3d-mcp
Servidor MCP remoto para modelagem 3D, hospedado na Vercel.

## Persistência
Neon PostgreSQL armazena cenas, desenhos, interfaces, referências e eventos MCP. Neon Object Storage (S3-compatible) armazena exportações no bucket privado.

Configure no backend Vercel, em Preview e Production:
- DATABASE_URL
- AWS_ACCESS_KEY_ID
- AWS_SECRET_ACCESS_KEY
- AWS_ENDPOINT_URL_S3
- AWS_REGION
- AWS_BUCKET_NAME
- MCP_TOKEN (mantenha o token atual)

Não exponha credenciais em código, navegador ou cliente MCP.

## Migração
O script scripts/migrate-supabase-to-neon.mjs copia tabelas e objetos do Supabase para Neon. A origem não é apagada. Configure localmente SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DATABASE_URL e variáveis S3. Execute primeiro npm run migrate:neon:preview e depois npm run migrate:neon para aplicar. A operação faz upsert por ID e pode ser repetida.

## Diagnóstico e desenvolvimento
/health informa conexão do banco e configuração do armazenamento sem expor segredos.
npm ci && npm run build && npm test

Sem DATABASE_URL, testes usam lojas em memória. Com DATABASE_URL configurada, falhas do banco são propagadas para evitar perda silenciosa de dados.

## Compatibilidade
api/mcp.ts, src/auth.ts, src/oauth.ts, /mcp, Streamable HTTP, OAuth 2.1, PKCE e MCP_TOKEN permanecem inalterados. Links de exportação são assinados por uma hora. Migração preserva a origem.

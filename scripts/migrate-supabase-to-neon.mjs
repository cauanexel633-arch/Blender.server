import postgres from "postgres";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

const apply = process.argv.includes("--apply");
const source = process.env.SUPABASE_URL?.replace(/\/$/, "");
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const databaseUrl = process.env.DATABASE_URL;
const bucket = process.env.AWS_BUCKET_NAME;
const endpoint = process.env.AWS_ENDPOINT_URL_S3;
const region = process.env.AWS_REGION;
const accessKeyId = process.env.AWS_ACCESS_KEY_ID;
const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY;
const tables = ["cenas", "desenhos", "interfaces", "referencias"];

if (!source || !key) throw new Error("Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY localmente.");
if (apply && (!databaseUrl || !bucket || !endpoint || !region || !accessKeyId || !secretAccessKey)) {
  throw new Error("Para aplicar, configure DATABASE_URL e todas as variáveis S3.");
}
const db = databaseUrl ? postgres(databaseUrl, { max: 1, ssl: "require", prepare: false }) : null;
const s3 = bucket && endpoint && region && accessKeyId && secretAccessKey
  ? new S3Client({ region, endpoint, forcePathStyle: true, credentials: { accessKeyId, secretAccessKey } })
  : null;

async function supabase(path, init = {}) {
  const response = await fetch(source + path, {
    ...init,
    headers: { apikey: key, Authorization: "Bearer " + key, ...(init.headers || {}) },
  });
  if (!response.ok) throw new Error("Supabase respondeu HTTP " + response.status + " em " + path);
  return response;
}

async function schema() {
  for (const table of tables) {
    await db.unsafe("CREATE TABLE IF NOT EXISTS " + table +
      " (id TEXT PRIMARY KEY, dados JSONB NOT NULL, criada_em TIMESTAMPTZ, atualizada_em TIMESTAMPTZ, inserida_em TIMESTAMPTZ NOT NULL DEFAULT NOW())");
  }
  await db.unsafe("CREATE TABLE IF NOT EXISTS mcp_tool_events (id TEXT PRIMARY KEY, tool_name TEXT NOT NULL, tool_title TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'mcp', status TEXT NOT NULL, started_at TIMESTAMPTZ NOT NULL, finished_at TIMESTAMPTZ, duration_ms BIGINT, instance_id TEXT NOT NULL)");
}

async function migrateTable(table) {
  let offset = 0, count = 0;
  while (true) {
    const response = await supabase("/rest/v1/" + table + "?select=*&order=id.asc", {
      headers: { Range: offset + "-" + (offset + 499), "Range-Unit": "items" },
    });
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error("Resposta inválida da tabela " + table);
    if (!rows.length) break;
    count += rows.length;
    if (apply) {
      for (const row of rows) {
        await db.unsafe(
          "INSERT INTO " + table + " (id,dados,criada_em,atualizada_em) VALUES ($1,$2::jsonb,$3,$4) " +
          "ON CONFLICT(id) DO UPDATE SET dados=EXCLUDED.dados,criada_em=EXCLUDED.criada_em,atualizada_em=EXCLUDED.atualizada_em",
          [String(row.id), JSON.stringify(row.dados ?? row), row.criada_em ?? null, row.atualizada_em ?? null],
        );
      }
    }
    offset += rows.length;
    if (rows.length < 500) break;
  }
  process.stdout.write("[" + (apply ? "copiados" : "prévia") + "] " + table + ": " + count + " registros\n");
  return count;
}

async function* listFiles(prefix = "") {
  let offset = 0;
  while (true) {
    const response = await supabase("/storage/v1/object/list/exportacoes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prefix, limit: 100, offset, sortBy: { column: "name", order: "asc" } }),
    });
    const items = await response.json();
    if (!Array.isArray(items) || !items.length) break;
    for (const item of items) {
      const path = prefix ? prefix + "/" + item.name : item.name;
      if (item.id == null && item.metadata == null) yield* listFiles(path);
      else yield path;
    }
    offset += items.length;
    if (items.length < 100) break;
  }
}

async function migrateFiles() {
  let count = 0;
  for await (const path of listFiles()) {
    count++;
    if (apply) {
      const encoded = path.split("/").map(encodeURIComponent).join("/");
      const response = await supabase("/storage/v1/object/exportacoes/" + encoded);
      await s3.send(new PutObjectCommand({
        Bucket: bucket,
        Key: "exportacoes/" + path,
        Body: Buffer.from(await response.arrayBuffer()),
        ContentType: response.headers.get("content-type") || "application/octet-stream",
      }));
    }
  }
  process.stdout.write("[" + (apply ? "copiados" : "prévia") + "] arquivos: " + count + "\n");
  return count;
}

try {
  if (apply) await schema();
  let records = 0;
  for (const table of tables) records += await migrateTable(table);
  const files = await migrateFiles();
  process.stdout.write("Concluído: " + records + " registros e " + files + " arquivos. A origem Supabase foi preservada.\n");
} finally {
  if (db) await db.end();
  if (s3) s3.destroy();
}

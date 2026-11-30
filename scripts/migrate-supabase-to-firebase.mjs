import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";

const pageSize = 500;
const apply = process.argv.includes("--apply");
const sourceUrl = process.env.SUPABASE_URL?.replace(/\/$/, "");
const sourceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const serviceJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const bucketName = process.env.FIREBASE_STORAGE_BUCKET;

if (!sourceUrl || !sourceKey) throw new Error("Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY apenas para esta migração.");
if (!serviceJson || !bucketName) throw new Error("Defina FIREBASE_SERVICE_ACCOUNT_JSON e FIREBASE_STORAGE_BUCKET.");
const service = JSON.parse(serviceJson);
if (!service.project_id || !service.client_email || !service.private_key) throw new Error("Conta de serviço Firebase inválida.");

const app = getApps().find((item) => item.name === "bender-migration") ?? initializeApp({
  credential: cert({
    projectId: service.project_id,
    clientEmail: service.client_email,
    privateKey: service.private_key.replace(/\\n/g, "\n"),
  }),
  projectId: service.project_id,
  storageBucket: bucketName,
}, "bender-migration");
const db = getFirestore(app);
const bucket = getStorage(app).bucket(bucketName);

async function supabaseFetch(path, init = {}) {
  const response = await fetch(`${sourceUrl}${path}`, {
    ...init,
    headers: {
      apikey: sourceKey,
      Authorization: `Bearer ${sourceKey}`,
      ...(init.headers ?? {}),
    },
  });
  if (!response.ok) {
    const body = await response.text();
    const error = new Error(`Supabase respondeu HTTP ${response.status} em ${path}: ${body.slice(0, 180)}`);
    error.status = response.status;
    throw error;
  }
  return response;
}

async function migrarColecao(nome) {
  let inicio = 0;
  let total = 0;
  while (true) {
    let response;
    try {
      response = await supabaseFetch(`/rest/v1/${nome}?select=*&order=id.asc`, {
        headers: { Range: `${inicio}-${inicio + pageSize - 1}`, "Range-Unit": "items" },
      });
    } catch (error) {
      if (nome === "mcp_tool_events" && (error.status === 404 || error.status === 400)) {
        process.stdout.write(`[skip] ${nome}: tabela ainda não existia na origem.\n`);
        return 0;
      }
      throw error;
    }
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error(`Resposta inválida para ${nome}.`);
    if (!rows.length) break;
    total += rows.length;
    if (apply) {
      const writer = db.bulkWriter();
      for (const row of rows) {
        const ref = db.collection(nome).doc(String(row.id));
        const copy = { ...row };
        if (copy.dados !== undefined && Buffer.byteLength(JSON.stringify(copy.dados), "utf8") > 750000) {
          const path = `documentos/${nome}/${row.id}.json`;
          await bucket.file(path).save(Buffer.from(JSON.stringify(copy.dados)), {
            resumable: false,
            metadata: { contentType: "application/json", cacheControl: "private, max-age=0, no-transform" },
          });
          delete copy.dados;
          copy.dados_storage_path = path;
          copy.dados_externo = true;
        }
        writer.set(ref, copy);
      }
      await writer.close();
    }
    inicio += rows.length;
    if (rows.length < pageSize) break;
  }
  process.stdout.write(`[${apply ? "copiado" : "prévia"}] ${nome}: ${total} documentos\n`);
  return total;
}

async function listarArquivos(prefix = "") {
  let offset = 0;
  while (true) {
    const response = await supabaseFetch("/storage/v1/object/list/exportacoes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prefix, limit: 100, offset, sortBy: { column: "name", order: "asc" } }),
    });
    const itens = await response.json();
    if (!Array.isArray(itens) || itens.length === 0) break;
    for (const item of itens) {
      const caminho = prefix ? `${prefix}/${item.name}` : item.name;
      if (item.id == null && item.metadata == null) {
        yield* listarArquivos(caminho);
      } else {
        yield caminho;
      }
    }
    offset += itens.length;
    if (itens.length < 100) break;
  }
}

async function migrarArquivos() {
  let total = 0;
  for await (const caminho of listarArquivos()) {
    total += 1;
    if (apply) {
      const encoded = caminho.split("/").map(encodeURIComponent).join("/");
      const response = await supabaseFetch(`/storage/v1/object/exportacoes/${encoded}`);
      const bytes = Buffer.from(await response.arrayBuffer());
      await bucket.file(`exportacoes/${caminho}`).save(bytes, {
        resumable: false,
        metadata: { contentType: response.headers.get("content-type") ?? "application/octet-stream" },
      });
    }
  }
  process.stdout.write(`[${apply ? "copiados" : "prévia"}] arquivos exportados: ${total}\n`);
  return total;
}

const colecoes = ["cenas", "desenhos", "interfaces", "referencias", "mcp_tool_events"];
let documentos = 0;
for (const nome of colecoes) documentos += await migrarColecao(nome);
const arquivos = await migrarArquivos();
if (!apply) {
  process.stdout.write(`Prévia concluída: ${documentos} documentos e ${arquivos} arquivos. Nada foi gravado. Execute com --apply para copiar.\n`);
} else {
  process.stdout.write(`Migração concluída: ${documentos} documentos e ${arquivos} arquivos copiados para Firebase. A origem Supabase foi preservada.\n`);
}

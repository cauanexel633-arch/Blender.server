import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore, type DocumentSnapshot } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
type FirebaseBucket = ReturnType<ReturnType<typeof getStorage>["bucket"]>;

interface ContaServico {
  project_id?: string;
  client_email?: string;
  private_key?: string;
}

let app: App | null | undefined;
let firestore: Firestore | null | undefined;
let bucket: FirebaseBucket | null | undefined;

function obterContaServico(): ContaServico | null {
  const json = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (json) {
    const conta = JSON.parse(json) as ContaServico;
    if (!conta.project_id || !conta.client_email || !conta.private_key) {
      throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON não contém project_id, client_email e private_key.");
    }
    return { ...conta, private_key: conta.private_key.replace(/\\n/g, "\n") };
  }

  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY;
  if (!projectId || !clientEmail || !privateKey) return null;
  return { project_id: projectId, client_email: clientEmail, private_key: privateKey.replace(/\\n/g, "\n") };
}

/** Inicializa Firebase Admin somente no servidor. Nenhuma credencial é enviada ao cliente. */
export function obterFirebaseApp(): App | null {
  if (app !== undefined) return app;
  const conta = obterContaServico();
  if (!conta) {
    app = null;
    return app;
  }
  const existente = getApps().find((item) => item.name === "bender-firebase");
  app = existente ?? initializeApp({
    credential: cert({
      projectId: conta.project_id!,
      clientEmail: conta.client_email!,
      privateKey: conta.private_key!,
    }),
    projectId: conta.project_id,
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET || undefined,
  }, "bender-firebase");
  return app;
}

export function obterFirestore(): Firestore | null {
  if (firestore !== undefined) return firestore;
  const firebaseApp = obterFirebaseApp();
  firestore = firebaseApp ? getFirestore(firebaseApp) : null;
  return firestore;
}

export function obterBucket(): FirebaseBucket | null {
  if (bucket !== undefined) return bucket;
  const firebaseApp = obterFirebaseApp();
  const nome = process.env.FIREBASE_STORAGE_BUCKET;
  bucket = firebaseApp && nome ? getStorage(firebaseApp).bucket(nome) : null;
  return bucket;
}

export function firebaseConfigurado(): boolean {
  return obterFirebaseApp() !== null;
}

const LIMITE_DOCUMENTO_BYTES = 750_000;

/**
 * Mantém documentos abaixo do limite de 1 MiB do Firestore.
 * Payloads maiores ficam como JSON privado no Cloud Storage, com referência no documento.
 */
export async function salvarDocumento(
  colecao: string,
  id: string,
  campos: Record<string, unknown>,
  dados: unknown,
): Promise<void> {
  const db = obterFirestore();
  if (!db) throw new Error("Firebase não configurado.");
  const referencia = db.collection(colecao).doc(id);
  const anterior = await referencia.get();
  const caminhoAnterior = anterior.get("dados_storage_path") as string | undefined;
  const serializado = JSON.stringify(dados);
  const tamanho = Buffer.byteLength(serializado, "utf8");
  const documento: Record<string, unknown> = { ...campos, id };

  if (tamanho <= LIMITE_DOCUMENTO_BYTES) {
    documento.dados = dados;
    await referencia.set(documento);
    if (caminhoAnterior) {
      await obterBucket()?.file(caminhoAnterior).delete({ ignoreNotFound: true }).catch(() => undefined);
    }
    return;
  }

  const storage = obterBucket();
  if (!storage) throw new Error("Payload excede o limite do Firestore e FIREBASE_STORAGE_BUCKET não está configurado.");
  const caminho = `documentos/${colecao}/${id}.json`;
  await storage.file(caminho).save(Buffer.from(serializado, "utf8"), {
    resumable: false,
    metadata: { contentType: "application/json", cacheControl: "private, max-age=0, no-transform" },
  });
  documento.dados_storage_path = caminho;
  documento.dados_externo = true;
  await referencia.set(documento);
  if (caminhoAnterior && caminhoAnterior !== caminho) {
    await storage.file(caminhoAnterior).delete({ ignoreNotFound: true }).catch(() => undefined);
  }
}

export async function lerDadosDocumento<T>(snapshot: DocumentSnapshot): Promise<T | null> {
  if (!snapshot.exists) return null;
  const dados = snapshot.get("dados") as T | undefined;
  if (dados !== undefined) return dados;
  const caminho = snapshot.get("dados_storage_path") as string | undefined;
  if (!caminho) return null;
  const storage = obterBucket();
  if (!storage) throw new Error("Documento armazenado externamente, mas Firebase Storage não está configurado.");
  const [bytes] = await storage.file(caminho).download();
  return JSON.parse(bytes.toString("utf8")) as T;
}

import type { VercelRequest,VercelResponse } from "@vercel/node";
import { obterLoja } from "../src/armazenamento/loja.js";
import { VERSAO } from "../src/servidor.js";
import { escolherProvedor } from "../src/agentes/provedores.js";
import { verificarBanco } from "../src/armazenamento/banco.js";
function provedorAgente():{provedor:string;modelo:string}|null{try{const p=escolherProvedor();return {provedor:p.nome,modelo:p.modelo};}catch{return null;}}
export default async function handler(_req:VercelRequest,res:VercelResponse){
 const db=process.env.DATABASE_URL?await verificarBanco():false;
 const storage=Boolean(process.env.AWS_ENDPOINT_URL_S3&&process.env.AWS_REGION&&process.env.AWS_ACCESS_KEY_ID&&process.env.AWS_SECRET_ACCESS_KEY&&process.env.AWS_BUCKET_NAME);
 res.status(process.env.DATABASE_URL&&!db?503:200).json({status:process.env.DATABASE_URL&&!db?"degraded":"ok",versao:VERSAO,autenticacao_configurada:Boolean(process.env.MCP_TOKEN),persistencia:obterLoja().persistente&&db,banco:db?"conectado":process.env.DATABASE_URL?"indisponivel":"nao_configurado",armazenamento_arquivos:storage?"configurado":"nao_configurado",busca_web:true,agente:provedorAgente()});
}

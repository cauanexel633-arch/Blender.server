import { randomUUID } from "node:crypto";
import { bancoConfigurado, inicializarBanco, obterBanco } from "./armazenamento/banco.js";
const LIMITE=500, INSTANCE_ID=randomUUID();
export type StatusAtividadeMcp="running"|"succeeded"|"failed";
export interface AtividadeMcp{id:string;tool_name:string;tool_title:string;source:"mcp";status:StatusAtividadeMcp;started_at:string;finished_at:string|null;duration_ms:number|null;instance_id:string;}
interface ResultadoAtividades{atividades:AtividadeMcp[];compartilhada:boolean;}
const locais=new Map<string,AtividadeMcp>();
function guardar(x:AtividadeMcp){locais.set(x.id,x);while(locais.size>LIMITE){const first=locais.keys().next().value;if(!first)break;locais.delete(first);}}
export async function iniciarAtividadeMcp(toolName:string,toolTitle:string):Promise<string>{
 const id=randomUUID(),started=new Date().toISOString(),x:AtividadeMcp={id,tool_name:toolName,tool_title:toolTitle,source:"mcp",status:"running",started_at:started,finished_at:null,duration_ms:null,instance_id:INSTANCE_ID};guardar(x);
 if(bancoConfigurado()){await inicializarBanco();await obterBanco().unsafe("INSERT INTO mcp_tool_events(id,tool_name,tool_title,source,status,started_at,instance_id) VALUES($1,$2,$3,'mcp','running',$4,$5)",[id,toolName,toolTitle,started,INSTANCE_ID]);}
 return id;
}
export async function finalizarAtividadeMcp(id:string,status:Exclude<StatusAtividadeMcp,"running">):Promise<void>{
 const old=locais.get(id),finished=new Date().toISOString(),duration=old?Math.max(0,Date.parse(finished)-Date.parse(old.started_at)):null;
 if(old)guardar({...old,status,finished_at:finished,duration_ms:duration});
 if(bancoConfigurado()){await inicializarBanco();await obterBanco().unsafe("UPDATE mcp_tool_events SET status=$2,finished_at=$3,duration_ms=$4 WHERE id=$1",[id,status,finished,duration]);}
}
export async function listarAtividadesMcp(limite=50):Promise<ResultadoAtividades>{
 const limit=Math.min(100,Math.max(1,Math.floor(limite)));
 if(bancoConfigurado()){await inicializarBanco();const rows=await obterBanco().unsafe("SELECT id,tool_name,tool_title,source,status,started_at,finished_at,duration_ms,instance_id FROM mcp_tool_events ORDER BY started_at DESC LIMIT $1",[limit]);const atividades: AtividadeMcp[] = rows.map((r: any) => ({id:String(r.id),tool_name:String(r.tool_name),tool_title:String(r.tool_title),source:"mcp",status:r.status as StatusAtividadeMcp,started_at:new Date(r.started_at as string|Date).toISOString(),finished_at:r.finished_at?new Date(r.finished_at as string|Date).toISOString():null,duration_ms:r.duration_ms===null?null:Number(r.duration_ms),instance_id:String(r.instance_id)})); return {atividades,compartilhada:true};}
 return {atividades:[...locais.values()].sort((a,b)=>Date.parse(b.started_at)-Date.parse(a.started_at)).slice(0,limit),compartilhada:false};
}

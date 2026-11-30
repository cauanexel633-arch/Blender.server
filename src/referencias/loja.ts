import { z } from "zod";
import { bancoConfigurado } from "../armazenamento/banco.js";
import { apagarDocumento, listarDocumentos, obterDocumento, salvarDocumento } from "../armazenamento/loja-postgres.js";
export const TIPOS_REFERENCIA=["3d","2d","pixelart","interface"] as const;
export type TipoReferencia=(typeof TIPOS_REFERENCIA)[number];
export const Referencia=z.object({id:z.string(),tipo:z.enum(TIPOS_REFERENCIA),nome:z.string().min(1).max(120),descricao:z.string().max(2000).default(""),fonte:z.string().max(500).optional(),medidas:z.string().max(500).optional(),paleta:z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).max(12).optional(),dados:z.record(z.string(),z.any()),criada_em:z.string(),atualizada_em:z.string()});
export type Referencia=z.output<typeof Referencia>;
export interface LojaReferencias {readonly persistente:boolean;listar():Promise<Referencia[]>;obter(id:string):Promise<Referencia|null>;salvar(x:Referencia):Promise<void>;apagar(id:string):Promise<boolean>;}
export class LojaMemoriaReferencias implements LojaReferencias {
 readonly persistente=false;private itens=new Map<string,Referencia>();
 async listar(){return [...this.itens.values()].map(x=>structuredClone(x));}
 async obter(id:string){const x=this.itens.get(id);return x?structuredClone(x):null;}
 async salvar(x:Referencia){this.itens.set(x.id,structuredClone(x));}
 async apagar(id:string){return this.itens.delete(id);}
}
class Postgres implements LojaReferencias {
 readonly persistente=true;
 async listar(){return (await listarDocumentos<unknown>("referencias")).map(x=>Referencia.parse(x));}
 async obter(id:string){const x=await obterDocumento<unknown>("referencias",id);return x===null?null:Referencia.parse(x);}
 async salvar(x:Referencia){await salvarDocumento("referencias",x.id,x);}
 async apagar(id:string){return apagarDocumento("referencias",id);}
}
let instancia:LojaReferencias|undefined;
export function obterLojaReferencias():LojaReferencias{if(!instancia)instancia=bancoConfigurado()?new Postgres():new LojaMemoriaReferencias();return instancia;}
export function definirLojaReferencias(x:LojaReferencias|undefined){instancia=x;}

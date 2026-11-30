import { InterfaceUI } from "./tipos.js";
import { bancoConfigurado } from "../armazenamento/banco.js";
import { apagarDocumento, listarDocumentos, obterDocumento, salvarDocumento } from "../armazenamento/loja-postgres.js";
export interface LojaInterfaces { readonly persistente:boolean; listar():Promise<InterfaceUI[]>; obter(id:string):Promise<InterfaceUI|null>; salvar(x:InterfaceUI):Promise<void>; apagar(id:string):Promise<boolean>; }
export class LojaMemoriaInterfaces implements LojaInterfaces {
 readonly persistente=false; private itens=new Map<string,InterfaceUI>();
 async listar(){return [...this.itens.values()].map(x=>structuredClone(x));}
 async obter(id:string){const x=this.itens.get(id);return x?structuredClone(x):null;}
 async salvar(x:InterfaceUI){this.itens.set(x.id,structuredClone(x));}
 async apagar(id:string){return this.itens.delete(id);}
}
class Postgres implements LojaInterfaces {
 readonly persistente=true;
 async listar(){return (await listarDocumentos<unknown>("interfaces")).map(x=>InterfaceUI.parse(x));}
 async obter(id:string){const x=await obterDocumento<unknown>("interfaces",id);return x===null?null:InterfaceUI.parse(x);}
 async salvar(x:InterfaceUI){await salvarDocumento("interfaces",x.id,x);}
 async apagar(id:string){return apagarDocumento("interfaces",id);}
}
let instancia:LojaInterfaces|undefined;
export function obterLojaInterfaces():LojaInterfaces{if(!instancia)instancia=bancoConfigurado()?new Postgres():new LojaMemoriaInterfaces();return instancia;}
export function definirLojaInterfaces(x:LojaInterfaces|undefined){instancia=x;}

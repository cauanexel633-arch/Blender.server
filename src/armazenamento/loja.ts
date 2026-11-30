import { Cena } from "../geometria/tipos.js";
import { bancoConfigurado } from "./banco.js";
import { apagarDocumento, listarDocumentos, obterDocumento, salvarDocumento } from "./loja-postgres.js";
export interface Loja { readonly persistente:boolean; listar():Promise<Cena[]>; obter(id:string):Promise<Cena|null>; salvar(cena:Cena):Promise<void>; apagar(id:string):Promise<boolean>; }
class LojaMemoria implements Loja {
 readonly persistente=false; private cenas=new Map<string,Cena>();
 async listar(){return [...this.cenas.values()].map(c=>structuredClone(c));}
 async obter(id:string){const c=this.cenas.get(id);return c?structuredClone(c):null;}
 async salvar(c:Cena){this.cenas.set(c.id,structuredClone(c));}
 async apagar(id:string){return this.cenas.delete(id);}
}
class LojaPostgres implements Loja {
 readonly persistente=true;
 async listar(){return (await listarDocumentos<unknown>("cenas")).map(x=>Cena.parse(x));}
 async obter(id:string){const x=await obterDocumento<unknown>("cenas",id);return x===null?null:Cena.parse(x);}
 async salvar(c:Cena){await salvarDocumento("cenas",c.id,c);}
 async apagar(id:string){return apagarDocumento("cenas",id);}
}
let instancia:Loja|undefined;
export function obterLoja():Loja { if(!instancia) instancia=bancoConfigurado()?new LojaPostgres():new LojaMemoria(); return instancia; }
export function definirLoja(loja:Loja|undefined){instancia=loja;}

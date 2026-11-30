import { Desenho } from "./tipos.js";
import { bancoConfigurado } from "../armazenamento/banco.js";
import { apagarDocumento, listarDocumentos, obterDocumento, salvarDocumento } from "../armazenamento/loja-postgres.js";
export interface LojaDesenhos { readonly persistente:boolean; listar():Promise<Desenho[]>; obter(id:string):Promise<Desenho|null>; salvar(d:Desenho):Promise<void>; apagar(id:string):Promise<boolean>; }
class Memoria implements LojaDesenhos {
 readonly persistente=false; private itens=new Map<string,Desenho>();
 async listar(){return [...this.itens.values()].map(x=>structuredClone(x));}
 async obter(id:string){const x=this.itens.get(id);return x?structuredClone(x):null;}
 async salvar(x:Desenho){this.itens.set(x.id,structuredClone(x));}
 async apagar(id:string){return this.itens.delete(id);}
}
class Postgres implements LojaDesenhos {
 readonly persistente=true;
 async listar(){return (await listarDocumentos<unknown>("desenhos")).map(x=>Desenho.parse(x));}
 async obter(id:string){const x=await obterDocumento<unknown>("desenhos",id);return x===null?null:Desenho.parse(x);}
 async salvar(x:Desenho){await salvarDocumento("desenhos",x.id,x);}
 async apagar(id:string){return apagarDocumento("desenhos",id);}
}
let instancia:LojaDesenhos|undefined;
export function obterLojaDesenhos():LojaDesenhos{if(!instancia)instancia=bancoConfigurado()?new Postgres():new Memoria();return instancia;}
export function definirLojaDesenhos(x:LojaDesenhos|undefined){instancia=x;}

import { randomUUID } from "node:crypto";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
export const VALIDADE_LINK_SEG=3600;
export const LIMITE_ARQUIVO_BYTES=40_000_000;
export interface LinkExportacao {url:string;expira_em:string;}
let cliente:S3Client|undefined;
function obterCliente():S3Client|null{
 const endpoint=process.env.AWS_ENDPOINT_URL_S3,region=process.env.AWS_REGION,accessKeyId=process.env.AWS_ACCESS_KEY_ID,secretAccessKey=process.env.AWS_SECRET_ACCESS_KEY;
 if(!endpoint||!region||!accessKeyId||!secretAccessKey)return null;
 if(!cliente)cliente=new S3Client({region,endpoint,forcePathStyle:true,credentials:{accessKeyId,secretAccessKey}});
 return cliente;
}
export async function publicarExportacao(nome:string,dados:Buffer,mime:string):Promise<LinkExportacao|null>{
 const s3=obterCliente(),bucket=process.env.AWS_BUCKET_NAME;if(!s3||!bucket)return null;
 const safe=nome.replace(/[^a-zA-Z0-9._-]/g,"_").slice(0,180)||"exportacao.bin",key="exportacoes/"+randomUUID()+"/"+safe;
 await s3.send(new PutObjectCommand({Bucket:bucket,Key:key,Body:dados,ContentType:mime,CacheControl:"private, max-age=0, no-transform"}));
 const expires=Date.now()+VALIDADE_LINK_SEG*1000;
 const url=await getSignedUrl(s3,new GetObjectCommand({Bucket:bucket,Key:key}),{expiresIn:VALIDADE_LINK_SEG});
 return {url,expira_em:new Date(expires).toISOString()};
}
export async function apagarExportacao(key:string):Promise<void>{const s3=obterCliente(),bucket=process.env.AWS_BUCKET_NAME;if(s3&&bucket)await s3.send(new DeleteObjectCommand({Bucket:bucket,Key:key}));}

"""
Worker do Hunyuan3D 2.0 (Tencent) para o Blender.server.

Roda em uma máquina com GPU NVIDIA: cerca de 10 GB de VRAM para só a forma e 29 GB com textura.
Protocolo (o servidor do projeto na Vercel é o único cliente):
- POST /jobs            cria uma geração a partir de uma imagem (base64). Responde com o id.
- GET  /jobs/{id}       mostra o andamento: queued, processing, completed ou failed.
- GET  /jobs/{id}/glb   devolve o GLB quando a geração terminou.
Autenticação: cabeçalho X-Worker-Token igual à variável de ambiente WORKER_TOKEN.

As gerações rodam uma de cada vez (uma GPU). Os jobs ficam na memória: se o worker reiniciar, perdem-se.
"""

import base64
import hmac
import io
import os
import threading
import uuid
from pathlib import Path
from typing import Optional

import torch
from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import FileResponse
from PIL import Image
from pydantic import BaseModel, Field

TOKEN = os.environ.get("WORKER_TOKEN", "")
PASTA_JOBS = Path(os.environ.get("JOBS_DIR", "/tmp/hunyuan-jobs"))
MODELO = os.environ.get("HUNYUAN_MODEL", "tencent/Hunyuan3D-2")
SUBPASTA_FORMA = os.environ.get("HUNYUAN_SUBFOLDER", "hunyuan3d-dit-v2-0")
COM_TEXTURA = os.environ.get("HUNYUAN_TEXTURE", "1") == "1"

PASTA_JOBS.mkdir(parents=True, exist_ok=True)
app = FastAPI(title="Hunyuan3D worker")
jobs: dict[str, dict] = {}
trava_gpu = threading.Lock()
_modelos: Optional[dict] = None


def autenticar(token: Optional[str]) -> None:
    if not TOKEN:
        raise HTTPException(status_code=500, detail="WORKER_TOKEN não configurado")
    if not hmac.compare_digest(token or "", TOKEN):
        raise HTTPException(status_code=401, detail="token inválido")


class NovoJob(BaseModel):
    image_base64: str = Field(min_length=10, max_length=12_000_000)
    texture: bool = True
    seed: int = Field(1234, ge=0, le=2**31 - 1)
    steps: int = Field(30, ge=5, le=100)
    guidance_scale: float = Field(5.0, ge=1.0, le=20.0)
    octree_resolution: int = Field(256, ge=64, le=512)
    face_count: int = Field(40000, ge=1000, le=200000)


def carregar_modelos() -> dict:
    """Carrega os pesos uma vez. A primeira chamada demora (download e carga na GPU)."""
    global _modelos
    if _modelos is None:
        from hy3dgen.rembg import BackgroundRemover
        from hy3dgen.shapegen import Hunyuan3DDiTFlowMatchingPipeline

        forma = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(MODELO, subfolder=SUBPASTA_FORMA, use_safetensors=True, device="cuda")
        forma.enable_flashvdm(mc_algo="mc")
        pintura = None
        if COM_TEXTURA:
            from hy3dgen.texgen import Hunyuan3DPaintPipeline

            pintura = Hunyuan3DPaintPipeline.from_pretrained(MODELO)
        _modelos = {"forma": forma, "pintura": pintura, "fundo": BackgroundRemover()}
    return _modelos


def gerar(id_job: str, pedido: NovoJob) -> None:
    with trava_gpu:
        jobs[id_job]["status"] = "processing"
        try:
            from hy3dgen.shapegen.postprocessors import DegenerateFaceRemover, FaceReducer, FloaterRemover

            modelos = carregar_modelos()
            imagem = Image.open(io.BytesIO(base64.b64decode(pedido.image_base64))).convert("RGBA")
            imagem = modelos["fundo"](imagem)
            gerador = torch.Generator(device="cuda").manual_seed(pedido.seed)
            malha = modelos["forma"](
                image=imagem,
                num_inference_steps=pedido.steps,
                guidance_scale=pedido.guidance_scale,
                octree_resolution=pedido.octree_resolution,
                generator=gerador,
                output_type="trimesh",
            )[0]
            if pedido.texture and modelos["pintura"] is not None:
                malha = FloaterRemover()(malha)
                malha = DegenerateFaceRemover()(malha)
                malha = FaceReducer()(malha, max_facenum=pedido.face_count)
                malha = modelos["pintura"](malha, image=imagem)
            caminho = PASTA_JOBS / f"{id_job}.glb"
            malha.export(caminho)
            jobs[id_job].update(status="completed", arquivo=str(caminho))
        except Exception as erro:  # o erro vai para o cliente, sem derrubar o worker
            jobs[id_job].update(status="failed", erro=str(erro)[:300])
        finally:
            torch.cuda.empty_cache()


@app.post("/jobs", status_code=202)
def criar_job(pedido: NovoJob, x_worker_token: Optional[str] = Header(None)) -> dict:
    autenticar(x_worker_token)
    try:
        base64.b64decode(pedido.image_base64, validate=True)
    except Exception:
        raise HTTPException(status_code=422, detail="image_base64 inválido")
    id_job = uuid.uuid4().hex
    jobs[id_job] = {"status": "queued"}
    threading.Thread(target=gerar, args=(id_job, pedido), daemon=True).start()
    return {"id": id_job}


@app.get("/jobs/{id_job}")
def situacao(id_job: str, x_worker_token: Optional[str] = Header(None)) -> dict:
    autenticar(x_worker_token)
    job = jobs.get(id_job)
    if job is None:
        raise HTTPException(status_code=404, detail="job não encontrado")
    return {"status": job["status"], "erro": job.get("erro")}


@app.get("/jobs/{id_job}/glb")
def baixar_glb(id_job: str, x_worker_token: Optional[str] = Header(None)) -> FileResponse:
    autenticar(x_worker_token)
    job = jobs.get(id_job)
    if job is None:
        raise HTTPException(status_code=404, detail="job não encontrado")
    if job["status"] != "completed":
        raise HTTPException(status_code=409, detail="geração ainda não terminou")
    return FileResponse(job["arquivo"], media_type="model/gltf-binary", filename=f"{id_job}.glb")

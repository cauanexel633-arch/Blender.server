# Worker do Hunyuan3D 2.0 com GPU NVIDIA. Não testado ainda neste ambiente: validar o build no primeiro deploy.
FROM pytorch/pytorch:2.5.1-cuda12.4-cudnn9-devel

RUN apt-get update && apt-get install -y --no-install-recommends git libgl1 libglib2.0-0 && rm -rf /var/lib/apt/lists/*

# Código oficial do Hunyuan3D 2.0 (pipelines de forma e de textura).
RUN git clone --depth 1 https://github.com/Tencent-Hunyuan/Hunyuan3D-2.git /opt/Hunyuan3D-2
WORKDIR /opt/Hunyuan3D-2
RUN pip install -r requirements.txt && pip install -e .

# Extensões CUDA usadas pela textura. Confirmar os caminhos no repositório clonado.
RUN cd hy3dgen/texgen/custom_rasterizer && pip install -e . \
 && cd /opt/Hunyuan3D-2/hy3dgen/texgen/differentiable_renderer && bash compile_mesh_painter.sh

COPY worker-hunyuan/requirements.txt /srv/requirements.txt
RUN pip install -r /srv/requirements.txt
COPY worker-hunyuan/app.py /srv/app.py

ENV JOBS_DIR=/data/jobs
EXPOSE 8081
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8081", "--app-dir", "/srv"]

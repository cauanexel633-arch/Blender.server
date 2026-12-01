# Worker Hunyuan3D 2.0

O Hunyuan3D é um modelo local: precisa de GPU NVIDIA. A Vercel não tem GPU, então o modelo roda
neste worker, em uma máquina com GPU que você controla, e o servidor do projeto chama a API dele.

## Requisitos

- GPU NVIDIA com pelo menos 10 GB de VRAM para só a forma, e 29 GB para forma mais textura.
- Docker com suporte a GPU (NVIDIA Container Toolkit).
- Espaço para os pesos do modelo (alguns GB, baixados do Hugging Face na primeira execução).

## Subir

```bash
docker build -f worker-hunyuan/Dockerfile -t hunyuan-worker .
docker run --gpus all -p 8081:8081 \
  -e WORKER_TOKEN="<um token longo, escolhido por você>" \
  -v hunyuan-data:/data \
  hunyuan-worker
```

A URL pública desse worker (HTTPS) vai para a variável `HUNYUAN_WORKER_URL` na Vercel, e o mesmo
`WORKER_TOKEN` vai para `HUNYUAN_WORKER_TOKEN`. Use HTTPS na frente do worker (proxy reverso ou o
serviço de GPU que você escolher).

## API

- `POST /jobs` com `{ "image_base64": "...", "texture": true }`. Responde `202` com `{ "id": "..." }`.
- `GET /jobs/{id}` mostra `queued`, `processing`, `completed` ou `failed`.
- `GET /jobs/{id}/glb` devolve o GLB quando `completed`.

Todas as chamadas levam o cabeçalho `X-Worker-Token`.

## Pontos a validar no primeiro boot

- Os nomes das classes e os caminhos das extensões CUDA seguem o servidor oficial 2.0. Se o build
  ou a carga falhar, o erro aparece nos logs do container.
- A versão 2.1 usa outro pipeline de textura (pacote `hy3dpaint`). Este worker ainda usa o 2.0.
- Os jobs ficam na memória do processo: um restart perde as gerações em andamento.

import type { EstadoVisualizacao } from "./servir.js";

const escapar = (texto: string): string =>
  texto.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

const ROTULO: Record<EstadoVisualizacao["tipo"], string> = {
  cena: "Cena 3D",
  desenho: "Desenho 2D",
  interface: "Interface",
  modelo: "Modelo 3D",
};

/**
 * Página do visualizador ao vivo. Consulta ?formato=json a cada 2 s e redesenha quando a versão muda.
 * A interface roda num iframe com sandbox="" (sem scripts). A cena 3D carrega o GLB atual com three.js.
 */
export function paginaVisualizador(token: string, estado: EstadoVisualizacao): string {
  const nome = escapar(estado.nome);
  const tipo = escapar(ROTULO[estado.tipo]);
  const versaoInicial = JSON.stringify(estado.versao);
  return `<!doctype html>
<html lang="pt-BR"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>${nome} · visualizador</title>
<style>
:root{color-scheme:dark;--fundo:#111318;--painel:#1a1d24;--texto:#e8eaf0;--suave:#8b93a7;--ok:#3ddc84;--erro:#ff6b6b}
@media (prefers-color-scheme: light){:root{color-scheme:light;--fundo:#f4f5f8;--painel:#ffffff;--texto:#1b1e27;--suave:#5c6477}}
html,body{margin:0;height:100%;background:var(--fundo);color:var(--texto);font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
header{display:flex;align-items:center;gap:12px;justify-content:space-between;padding:12px 16px;background:var(--painel);border-bottom:1px solid rgba(127,127,127,.2);flex-wrap:wrap}
h1{font-size:16px;margin:0;font-weight:600}
.tipo{font-size:12px;color:var(--suave);margin-left:8px;font-weight:400}
#estado{font-size:12px;color:var(--suave);display:flex;align-items:center;gap:6px}
#ponto{width:8px;height:8px;border-radius:50%;background:var(--suave)}
#ponto.ok{background:var(--ok);box-shadow:0 0 0 3px rgba(61,220,132,.25)}
#ponto.falha{background:var(--erro)}
main{padding:16px;box-sizing:border-box;min-height:calc(100% - 56px)}
#palco{position:relative;width:100%;min-height:60vh}
#palco img,#palco iframe{display:block;border:0;background:#fff;box-shadow:0 2px 18px rgba(0,0,0,.35)}
#palco canvas{display:block;width:100%;height:70vh;border-radius:8px}
#aviso{margin:12px 0;padding:10px 12px;border-radius:8px;background:rgba(255,190,0,.12);font-size:13px;display:none}
#erro{color:var(--erro);font-size:14px;margin-top:24px}
</style>
<script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/"}}</script>
</head><body>
<header>
  <h1>${nome}<span class="tipo">${tipo}</span></h1>
  <div id="estado"><span id="ponto"></span><span id="texto-estado">conectando…</span></div>
</header>
<main>
  <div id="aviso"></div>
  <div id="palco"></div>
  <div id="erro"></div>
</main>
<script type="module">
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const TOKEN = ${JSON.stringify(token)};
const TIPO = ${JSON.stringify(estado.tipo)};
const PERSISTENTE = ${JSON.stringify(estado.persistente)};

const palco = document.getElementById("palco");
const ponto = document.getElementById("ponto");
const textoEstado = document.getElementById("texto-estado");
const erroEl = document.getElementById("erro");
const avisoEl = document.getElementById("aviso");
let versaoAtual = null;
let cenaPronta = null;

if (!PERSISTENTE) {
  avisoEl.style.display = "block";
  avisoEl.textContent = "Armazenamento temporário: a visualização pode sumir quando o servidor reiniciar.";
}

const urlRecurso = (extra) => "/viewer?t=" + encodeURIComponent(TOKEN) + (extra || "");
const marcarVivo = () => { ponto.className = "ok"; textoEstado.textContent = "ao vivo · " + new Date().toLocaleTimeString("pt-BR"); };
const marcarFalha = () => { ponto.className = "falha"; textoEstado.textContent = "sem conexão, tentando de novo"; };
const mostrarErro = (msg) => { erroEl.textContent = msg; };

/* 2D e interface: encaixa na largura da tela sem cortar. */
let encaixe = null;
function montarEncaixe(el, largura, altura) {
  const caixa = document.createElement("div");
  caixa.style.position = "relative";
  caixa.style.overflow = "hidden";
  el.style.position = "absolute";
  el.style.left = "0";
  el.style.top = "0";
  el.style.transformOrigin = "0 0";
  caixa.appendChild(el);
  palco.innerHTML = "";
  palco.appendChild(caixa);
  encaixe = () => {
    const escala = Math.min(1, (palco.clientWidth || largura) / largura);
    el.style.width = largura + "px";
    el.style.height = altura + "px";
    el.style.transform = "scale(" + escala + ")";
    caixa.style.width = largura * escala + "px";
    caixa.style.height = altura * escala + "px";
  };
  encaixe();
  return el;
}
window.addEventListener("resize", () => { if (encaixe) encaixe(); if (renderizador) redimensionar(); });

let imagemEl = null;
let iframeEl = null;
function aplicarDesenho(e) {
  if (!imagemEl) { imagemEl = document.createElement("img"); montarEncaixe(imagemEl, e.largura, e.altura); }
  imagemEl.alt = "desenho";
  imagemEl.src = e.svg_data_uri;
}
function aplicarInterface(e) {
  if (!iframeEl) {
    iframeEl = document.createElement("iframe");
    iframeEl.setAttribute("sandbox", "");
    iframeEl.setAttribute("referrerpolicy", "no-referrer");
    iframeEl.title = "interface";
    montarEncaixe(iframeEl, e.largura, e.altura);
  }
  iframeEl.srcdoc = e.html;
}

/* Cena 3D com three.js */
let renderizador = null, cena3d = null, camera = null, controles = null, modelo = null, enquadrado = false;
function iniciarCena() {
  renderizador = new THREE.WebGLRenderer({ antialias: true });
  renderizador.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const canvas = renderizador.domElement;
  palco.innerHTML = "";
  palco.appendChild(canvas);
  cena3d = new THREE.Scene();
  cena3d.background = new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue("--fundo").trim() || "#111318");
  camera = new THREE.PerspectiveCamera(45, 1, 0.01, 10000);
  camera.position.set(3, 2.5, 4);
  cena3d.add(new THREE.HemisphereLight(0xffffff, 0x444466, 1.1));
  const sol = new THREE.DirectionalLight(0xffffff, 1.4);
  sol.position.set(5, 10, 7);
  cena3d.add(sol);
  cena3d.add(new THREE.GridHelper(20, 20, 0x5c6477, 0x2a2e38));
  controles = new OrbitControls(camera, canvas);
  controles.enableDamping = true;
  redimensionar();
  renderizador.setAnimationLoop(() => { controles.update(); renderizador.render(cena3d, camera); });
}
function redimensionar() {
  if (!renderizador) return;
  const largura = palco.clientWidth || 800;
  const altura = Math.round(Math.min(window.innerHeight * 0.7, largura * 0.75));
  renderizador.setSize(largura, altura, false);
  renderizador.domElement.style.height = altura + "px";
  camera.aspect = largura / altura;
  camera.updateProjectionMatrix();
}
function enquadrar(objeto) {
  const caixa = new THREE.Box3().setFromObject(objeto);
  const centro = caixa.getCenter(new THREE.Vector3());
  const tamanho = caixa.getSize(new THREE.Vector3());
  const maior = Math.max(tamanho.x, tamanho.y, tamanho.z, 0.001);
  const distancia = (maior / (2 * Math.tan((camera.fov * Math.PI) / 360))) * 1.6;
  controles.target.copy(centro);
  camera.position.set(centro.x + distancia * 0.7, centro.y + distancia * 0.5, centro.z + distancia);
  camera.near = distancia / 100;
  camera.far = distancia * 100;
  camera.updateProjectionMatrix();
  controles.update();
}
async function carregarCena(versao) {
  const resposta = await fetch(urlRecurso("&formato=glb&v=" + encodeURIComponent(versao)), { cache: "no-store" });
  if (!resposta.ok) throw new Error((await resposta.json().catch(() => ({}))).erro || "falha ao baixar o modelo");
  const buffer = await resposta.arrayBuffer();
  const gltf = await new Promise((ok, falha) => new GLTFLoader().parse(buffer, "", ok, falha));
  if (modelo) { cena3d.remove(modelo); }
  modelo = gltf.scene;
  cena3d.add(modelo);
  if (!enquadrado) { enquadrar(modelo); enquadrado = true; }
}

async function aplicar(e) {
  if (TIPO === "desenho") aplicarDesenho(e);
  else if (TIPO === "interface") aplicarInterface(e);
  else {
    if (!renderizador) iniciarCena();
    await carregarCena(e.versao);
  }
}

async function sincronizar() {
  try {
    const resposta = await fetch(urlRecurso("&formato=json"), { cache: "no-store" });
    if (!resposta.ok) {
      const corpo = await resposta.json().catch(() => ({}));
      mostrarErro(corpo.erro || "Visualização indisponível.");
      ponto.className = "falha";
      textoEstado.textContent = "encerrado";
      clearInterval(timer);
      return;
    }
    const e = await resposta.json();
    marcarVivo();
    if (e.versao !== versaoAtual) {
      await aplicar(e);
      versaoAtual = e.versao;
      mostrarErro("");
    }
  } catch (err) {
    marcarFalha();
    if (TIPO === "cena" && err instanceof Error) mostrarErro(err.message);
  }
}

const timer = setInterval(sincronizar, 2000);
sincronizar();
</script>
</body></html>`;
}

"use strict";
const $ = (id) => document.getElementById(id);
const board = $("board"), ctx = board.getContext("2d");
const blank = () => Object.assign(document.createElement("canvas"), { width: 500, height: 500 });
const layers = [blank(), blank()], live = blank(), l = live.getContext("2d");
let reference = null, stroke = null, undone = [], history = [];
const tool = () => $("tool").value, size = () => +$("size").value;
const layer = () => layers[$("layer").value].getContext("2d", { willReadFrequently: true });
const liveAlpha = () => ({ pencil: 0.55, marker: 0.45 }[tool()] || 1);

function render(target = ctx, clean = false) {
  target.globalAlpha = 1;
  drawPaper(target, paper);
  if (!clean && reference) {
    const z = Math.min(500 / reference.width, 500 / reference.height) * $("refZoom").value;
    const w = reference.width * z, h = reference.height * z;
    target.globalAlpha = +$("refAlpha").value;
    target.drawImage(reference, (500 - w) / 2 + +$("refX").value, (500 - h) / 2 + +$("refY").value, w, h);
    target.globalAlpha = 1;
  }
  layers.forEach((c, i) => {
    target.drawImage(c, 0, 0);
    if (stroke && i === +$("layer").value) { target.globalAlpha = liveAlpha(); target.drawImage(live, 0, 0); target.globalAlpha = 1; }
  });
}

// Feuilles : un fond et un motif, dessinés sous les calques.
const PAPERS = { blanc: ["Blanche", "#ffffff"], lignes: ["Lignée", "#ffffff"], carreaux: ["Quadrillée", "#ffffff"],
  points: ["Points", "#ffffff"], iso: ["Isométrique", "#ffffff"], manga: ["Planche manga", "#ffffff"],
  kraft: ["Kraft", "#c9a574"], ancien: ["Ancienne", "#f1e4c3"], grain: ["Aquarelle", "#fbfaf6"], noir: ["Noire", "#17191c"] };
let paper = "blanc";
function drawPaper(c, name) {
  c.save();
  c.fillStyle = PAPERS[name][1]; c.fillRect(0, 0, 500, 500);
  c.strokeStyle = "#b9d3e6"; c.fillStyle = "#9fb4c4"; c.lineWidth = 1;
  const line = (a, b, x, y) => { c.beginPath(); c.moveTo(a, b); c.lineTo(x, y); c.stroke(); };
  for (let i = 25; i < 500; i += 25) {
    if (name === "lignes" || name === "carreaux") line(0, i, 500, i);
    if (name === "carreaux") line(i, 0, i, 500);
    if (name === "points") for (let x = 25; x < 500; x += 25) c.fillRect(x - 1, i - 1, 3, 3);
  }
  if (name === "lignes") { c.strokeStyle = "#f0a3a3"; line(60, 0, 60, 500); }
  if (name === "iso") for (let i = -300; i < 800; i += 30) { line(i, 0, i + 289, 500); line(i, 0, i - 289, 500); line(0, i, 500, i); }
  if (name === "manga") {
    c.strokeStyle = "#17191c"; c.lineWidth = 4;
    for (const r of [[20, 20, 460, 170], [20, 205, 220, 275], [255, 205, 225, 130], [255, 350, 225, 130]]) c.strokeRect(...r);
  }
  if (["kraft", "ancien", "grain"].includes(name)) {
    // Grain toujours identique : positions calculées, sans hasard.
    c.fillStyle = "#6b4f2a22";
    for (let i = 1; i < 5000; i++) c.fillRect((i * 137.51) % 500, (i * 71.37 + i * i * 0.013) % 500, 2, 2);
  }
  c.restore();
}
function choosePaper(name) {
  paper = name;
  // Sur la feuille noire, l'encre noire serait invisible.
  if (name === "noir" && $("color").value === "#23262b") $("color").value = "#ffffff";
  if (name !== "noir" && $("color").value === "#ffffff") $("color").value = "#23262b";
  for (const b of $("papers").children) b.setAttribute("aria-pressed", b.value === name);
  render();
}
for (const [name, [label]] of Object.entries(PAPERS)) {
  const b = document.createElement("button"), c = blank();
  drawPaper(c.getContext("2d"), name);
  b.value = name; b.append(c, label); b.onclick = () => choosePaper(name);
  $("papers").append(b);
}

// Historique : une copie du calque avant chaque action.
const snapshot = (i) => ({ i, data: layers[i].getContext("2d").getImageData(0, 0, 500, 500) });
function remember() { history.push(snapshot(+$("layer").value)); if (history.length > 30) history.shift(); undone = []; }
function travel(from, to) {
  const s = from.pop();
  if (!s) return;
  to.push(snapshot(s.i));
  layers[s.i].getContext("2d").putImageData(s.data, 0, 0);
  render();
}

function segment(c, a, b, width) {
  c.lineWidth = width; c.lineCap = c.lineJoin = "round";
  c.beginPath(); c.moveTo(...a); c.lineTo(...b); c.stroke();
}
function paint(a, b, pressure) {
  const t = tool(), pairs = [[a, b]];
  if ($("mirror").checked) pairs.push([[500 - a[0], a[1]], [500 - b[0], b[1]]]);
  for (const [from, to] of pairs) {
    const c = t === "eraser" || t === "soft" ? layer() : l;
    c.save();
    c.strokeStyle = c.fillStyle = $("color").value;
    if (t === "eraser" || t === "soft") c.globalCompositeOperation = "destination-out";
    if (t === "spray") {
      for (let i = 0; i < size() * 3; i++) {
        const angle = Math.random() * 7, r = Math.random() * size() * 1.5;
        c.fillRect(to[0] + r * Math.cos(angle), to[1] + r * Math.sin(angle), 1, 1);
      }
    } else if (t === "soft") {
      c.globalAlpha = 0.12;
      for (const k of [1, 0.7, 0.4]) segment(c, from, to, size() * 2 * k);
    } else if (t === "ink") {
      // Plume : plus épais quand on appuie (stylet) ou quand on va lentement (souris).
      const speed = Math.hypot(to[0] - from[0], to[1] - from[1]);
      const force = pressure && pressure !== 0.5 ? pressure * 2 : Math.max(0.3, 1.5 - speed / 20);
      segment(c, from, to, size() * force);
    } else segment(c, from, to, t === "pencil" ? size() * 0.6 : t === "marker" ? size() * 2 : size());
    c.restore();
  }
}
function shape(a, b) {
  l.clearRect(0, 0, 500, 500);
  l.strokeStyle = $("color").value; l.lineWidth = size(); l.lineCap = "round";
  l.beginPath();
  if (tool() === "line") { l.moveTo(...a); l.lineTo(...b); }
  else if (tool() === "ellipse") l.ellipse((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.abs(b[0] - a[0]) / 2, Math.abs(b[1] - a[1]) / 2, 0, 0, 7);
  else l.rect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
  if (tool() === "wipe") l.setLineDash([6, 6]);
  l.stroke(); l.setLineDash([]);
}
function fill([x, y]) {
  const c = layer(), img = c.getImageData(0, 0, 500, 500), px = new Uint32Array(img.data.buffer);
  x = Math.min(499, Math.max(0, x | 0)); y = Math.min(499, Math.max(0, y | 0));
  const target = px[y * 500 + x], hex = parseInt($("color").value.slice(1), 16);
  const color = (0xff000000 | (hex & 0xff) << 16 | (hex & 0xff00) | hex >> 16) >>> 0;
  if (target === color) return;
  const todo = [y * 500 + x];
  while (todo.length) {
    const i = todo.pop();
    if (px[i] !== target) continue;
    px[i] = color;
    if (i % 500) todo.push(i - 1);
    if (i % 500 < 499) todo.push(i + 1);
    if (i >= 500) todo.push(i - 500);
    if (i < 249500) todo.push(i + 500);
  }
  c.putImageData(img, 0, 0);
}

const point = (e) => {
  const r = board.getBoundingClientRect();
  return [(e.clientX - r.left) * 500 / r.width, (e.clientY - r.top) * 500 / r.height];
};
const isShape = () => ["line", "rect", "ellipse", "wipe"].includes(tool());
board.onpointerdown = (e) => {
  if (stroke) return;
  board.setPointerCapture(e.pointerId);
  remember();
  const p = point(e);
  if (tool() === "fill") { fill(p); return render(); }
  l.clearRect(0, 0, 500, 500);
  stroke = { start: p, last: p };
  if (!isShape()) paint(p, p, e.pressure);
  render();
};
board.onpointermove = (e) => {
  if (!stroke) return;
  const p = point(e);
  if (isShape()) shape(stroke.start, p); else paint(stroke.last, p, e.pressure);
  stroke.last = p;
  render();
};
board.onpointerup = board.onpointercancel = () => {
  if (!stroke) return;
  const c = layer(), [x, y] = stroke.start, [x2, y2] = stroke.last;
  if (tool() === "wipe") c.clearRect(x, y, x2 - x, y2 - y);
  else { c.globalAlpha = liveAlpha(); c.drawImage(live, 0, 0); c.globalAlpha = 1; }
  stroke = null;
  l.clearRect(0, 0, 500, 500);
  render();
};

const say = (text) => { $("message").textContent = text; };
async function api(url, body) {
  const res = await fetch(url, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Action impossible.");
  return data;
}
let page = "studio", view = "mine";
function card(d) {
  const figure = document.createElement("figure"), img = new Image(), text = document.createElement("figcaption"), row = document.createElement("div");
  img.src = d.image; img.alt = d.title; text.textContent = `${d.title}, par ${d.author}`; row.className = "row";
  const button = (label, url) => {
    const b = document.createElement("button");
    b.textContent = label; b.onclick = () => run(() => api(url, { id: d.id }));
    row.append(b);
    return b;
  };
  button(`${d.liked ? "♥" : "♡"} ${d.likes}`, "/api/like").setAttribute("aria-pressed", !!d.liked);
  if (d.mine) button("Supprimer", "/api/delete");
  figure.append(img, text, row);
  return figure;
}
async function refresh() {
  const { name } = await api("/api/me");
  $("who").textContent = name || "";
  $("logout").hidden = $("tabs").hidden = !name; $("auth").hidden = !!name;
  for (const main of document.querySelectorAll("main")) main.hidden = main.id !== page;
  for (const b of document.querySelectorAll("[data-page],[data-view]")) b.setAttribute("aria-pressed", b.dataset.page === page || b.dataset.view === view);
  if (page === "studio") return library();
  const pins = document.querySelector(`#${page} .pins`);
  if (page === "profile" && !name) return pins.replaceChildren();
  const list = await api("/api/drawings" + (page === "profile" ? `?${view}` : ""));
  pins.replaceChildren(...(list.length ? list.map(card) : ["Rien ici pour le moment."]));
}
async function run(action) {
  try { say(""); await action(); await refresh(); } catch (err) { say(err.message); }
}

for (const id of ["refAlpha", "refZoom", "refX", "refY"]) $(id).oninput = () => render();
$("file").onchange = async () => {
  try { reference = await createImageBitmap($("file").files[0]); say(""); render(); }
  catch { say("Image illisible. Essaie un PNG ou un JPG."); }
};
$("undo").onclick = () => travel(history, undone);
$("redo").onclick = () => travel(undone, history);
$("clear").onclick = () => { remember(); layer().clearRect(0, 0, 500, 500); render(); };
const exportImage = () => { const c = blank(); render(c.getContext("2d"), true); return c.toDataURL("image/png"); };
$("download").onclick = () => Object.assign(document.createElement("a"), { href: exportImage(), download: "sketchy.png" }).click();
document.querySelectorAll("[data-page]").forEach((b) => { b.onclick = () => run(() => { page = b.dataset.page; }); });
document.querySelectorAll("[data-view]").forEach((b) => { b.onclick = () => run(() => { view = b.dataset.view; }); });
$("logout").onclick = () => run(() => api("/api/logout", {}));
$("auth").onsubmit = (e) => { e.preventDefault(); run(() => api(`/api/${e.submitter.value}`, { name: $("name").value, password: $("password").value })); };
$("publish").onsubmit = (e) => {
  e.preventDefault();
  run(async () => { await api("/api/drawings", { title: $("title").value, image: exportImage() }); $("title").value = ""; page = "gallery"; });
};
// Images modèles : celles du dossier (pour tous) et les miennes (privées).
async function library() {
  $("library").replaceChildren(...(await api("/api/models")).map((m) => {
    const box = document.createElement("figure"), open = document.createElement("button"), img = new Image();
    img.src = m.image; img.alt = "";
    open.append(img, m.name);
    open.onclick = () => {
      reference = img;
      for (const id of ["refX", "refY"]) $(id).value = 0;
      $("refZoom").value = 1; render(); board.scrollIntoView({ block: "nearest" });
    };
    box.append(open);
    if (m.id) {
      const del = document.createElement("button");
      del.textContent = "Retirer";
      del.onclick = () => run(() => api("/api/models/delete", { id: m.id }));
      box.append(del);
    }
    return box;
  }));
}
$("addModel").onchange = () => run(async () => {
  const file = $("addModel").files[0];
  $("addModel").value = "";
  if (!file) return;
  const bitmap = await createImageBitmap(file), scale = Math.min(1, 900 / Math.max(bitmap.width, bitmap.height));
  const c = Object.assign(document.createElement("canvas"), { width: bitmap.width * scale, height: bitmap.height * scale });
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bitmap, 0, 0, c.width, c.height);
  await api("/api/models", { name: file.name.replace(/\.[^.]+$/, ""), image: c.toDataURL("image/jpeg", 0.85) });
});

// Boutons d'outils, pastilles de couleur et raccourcis clavier.
const pick = (name) => {
  $("tool").value = name;
  for (const b of $("tools").children) b.setAttribute("aria-pressed", b.value === name);
};
const ICONS = {
  pen: "M4 20l1-5L16 4l4 4L9 19z M14 6l4 4", pencil: "M3 21l2-6L17 3l4 4L9 19z M5 15l4 4 M15 5l4 4",
  ink: "M12 3l6 9-6 9-6-9z M12 12v9", marker: "M9 15l-3 3v3h4l3-3 M9 15l7-11 5 4-8 10z",
  spray: "M8 10h7v11H8z M10 10V6h3v4 M17 4h.1 M20 6h.1 M20 2h.1 M17 8h.1", fill: "M5 11l7-7 8 8-7 7a2 2 0 01-3 0l-5-5a2 2 0 010-3z M5 12h14 M21 17v3",
  eraser: "M4 15L14 5l6 6-9 9H8z M9 10l6 6 M11 20h10", soft: "M7 18a4 4 0 010-8 5 5 0 019-2 5 5 0 011 10z",
  wipe: "M4 8V4h4 M16 4h4v4 M20 16v4h-4 M8 20H4v-4", line: "M5 19L19 5", rect: "M4 6h16v12H4z",
  ellipse: "M12 5a9 7 0 100 14 9 7 0 100-14z",
};
const svgEl = (name, attrs) => {
  const el = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};
const drawing = (d, box) => { const svg = svgEl("svg", { viewBox: box, "aria-hidden": "true" }); svg.append(svgEl("path", { d })); return svg; };
for (const o of $("tool").options) {
  const b = document.createElement("button");
  b.value = o.value; b.append(drawing(ICONS[o.value], "0 0 24 24"), o.text); b.onclick = () => pick(o.value);
  $("tools").append(b);
}
for (const color of ["#23262b", "#ffffff", "#e5484d", "#f08c00", "#f5d90a", "#30a46c", "#2f6fb2", "#8e4ec6", "#f2c4a0", "#8d5a3b"]) {
  const b = document.createElement("button");
  b.style.background = color; b.setAttribute("aria-label", `Couleur ${color}`); b.onclick = () => { $("color").value = color; };
  $("swatches").append(b);
}
document.addEventListener("keydown", (e) => {
  if (page !== "studio" || /INPUT|SELECT/.test(e.target.tagName)) return;
  const key = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) {
    if (key === "z") { e.preventDefault(); $("undo").click(); }
    if (key === "y") { e.preventDefault(); $("redo").click(); }
  } else if (key === "b") pick("pen");
  else if (key === "e") pick("eraser");
});
pick("pen");
choosePaper("blanc");
run(() => {});


// Application installable : le service worker met uniquement en cache l'interface.
// Les routes /api/* restent toujours réseau (aucune donnée de compte n'est mise en cache).
if ("serviceWorker" in navigator && window.isSecureContext) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/service-worker.js").catch((error) => {
      console.warn("Installation hors ligne indisponible :", error);
    });
  });
}

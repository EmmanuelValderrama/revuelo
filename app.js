const $ = id => document.getElementById(id);
const view = $('view'), world = $('world'), svgLinks = $('links');
const COLORS = ['#6df58c', '#c6f04a', '#f0dc9a', '#f7a1a8', '#f2541b', '#d3148a', '#9ccbd8', '#0b3d2c', '#10231c', '#ffffff'];
const NOTE_COLORS = ['#6df58c', '#f7a1a8', '#f0dc9a', '#9ccbd8', '#c6f04a'];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

let board = null, items = [], links = [], assets = new Map();
let cam = { x: 0, y: 0, z: 1 }, tool = 'select', editing = null, space = false;
let sel = new Set(), selLink = null, undo = [], redo = [], last = '';
let clip = null, stormCount = 0, noteTurn = 0;
const els = new Map();
const byId = id => items.find(i => i.id === id);
const selected = () => items.filter(i => sel.has(i.id));

/* ---------- avisos, historial y guardado ---------- */
let toastT;
function toast(msg) {
  $('toast').textContent = msg; $('toast').classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('on'), 3200);
}
const snap = () => JSON.stringify({ items, links });
function commit() {
  const now = snap();
  if (now !== last) { undo.push(last); if (undo.length > 100) undo.shift(); redo = []; last = now; }
  save(); render();
}
function travel(from, to) {
  if (editing) stopEdit();
  if (!from.length) return;
  to.push(last); last = from.pop();
  ({ items, links } = JSON.parse(last));
  sel = new Set([...sel].filter(byId)); selLink = null;
  save(); render();
}
let saveT, dirty = false;
function save() { dirty = true; clearTimeout(saveT); saveT = setTimeout(flush, 400); }
async function flush() {
  clearTimeout(saveT);
  if (!dirty || !board) return;
  dirty = false;
  Object.assign(board, { items, links, cam: { ...cam }, updated: Date.now() });
  try { await Store.putBoard(structuredClone(board)); }
  catch { dirty = true; toast('No se pudo guardar. Libera espacio o guarda una copia en archivo.'); }
}
addEventListener('visibilitychange', () => { if (document.hidden) { if (editing) stopEdit(); flush(); } });
addEventListener('pagehide', flush);

/* ---------- cámara ---------- */
const toWorld = (cx, cy) => ({ x: (cx - cam.x) / cam.z, y: (cy - cam.y) / cam.z });
const center = () => toWorld(innerWidth / 2, innerHeight / 2 - 30);
function zoomAt(z, cx = innerWidth / 2, cy = innerHeight / 2) {
  const p = toWorld(cx, cy); cam.z = clamp(z, .08, 5);
  cam.x = cx - p.x * cam.z; cam.y = cy - p.y * cam.z; place(); save();
}
function fit() {
  if (!items.length) cam = { x: innerWidth / 2, y: innerHeight / 2, z: 1 };
  else {
    const b = bounds(items), top = innerWidth < 700 ? 150 : 110, bot = 120, side = 40;
    cam.z = clamp(Math.min((innerWidth - side * 2) / b.w, (innerHeight - top - bot) / b.h), .08, 1.5);
    cam.x = innerWidth / 2 - (b.x + b.w / 2) * cam.z;
    cam.y = top + (innerHeight - top - bot) / 2 - (b.y + b.h / 2) * cam.z;
  }
  place(); save();
}
function place() {
  world.style.transform = `translate(${cam.x}px,${cam.y}px) scale(${cam.z})`;
  world.style.setProperty('--z', cam.z);
  $('zfit').textContent = Math.round(cam.z * 100) + '%';
  placeChrome();
}

/* ---------- dibujo ---------- */
const NAMES = { image: 'Imagen', note: 'Nota', text: 'Texto', shape: 'Forma', palette: 'Paleta', frame: 'Marco' };
function build(it) {
  const el = document.createElement('div');
  el.className = 'item ' + it.type; el.dataset.id = it.id; el.tabIndex = 0;
  el.setAttribute('role', 'group');
  if (it.type === 'image') { const im = document.createElement('img'); im.alt = ''; im.draggable = false; el.append(im); }
  if (it.type === 'frame') for (const s of ['left:-14px;right:-14px;top:-14px;height:24px', 'left:-14px;right:-14px;bottom:-14px;height:24px', 'top:-14px;bottom:-14px;left:-14px;width:24px', 'top:-14px;bottom:-14px;right:-14px;width:24px']) {
    const e = document.createElement('div'); e.className = 'edge'; e.style.cssText = s; el.append(e);
  }
  if ('text' in it) {
    const t = document.createElement('div'); t.className = 'txt';
    t.dataset.ph = it.type === 'frame' ? 'Título' : 'Escribe…'; el.append(t);
  }
  el.addEventListener('focus', () => { if (el.matches(':focus-visible') && !editing && !sel.has(it.id)) { sel = new Set([it.id]); selLink = null; render(); } });
  world.append(el); els.set(it.id, el); return el;
}
function render() {
  const live = new Set(items.map(i => i.id));
  for (const [id, el] of els) if (!live.has(id)) { el.remove(); els.delete(id); }
  items.forEach((it, i) => {
    const el = els.get(it.id) || build(it), s = el.style;
    s.transform = `translate(${it.x}px,${it.y}px)`; s.width = it.w + 'px'; s.height = it.h + 'px';
    s.zIndex = (it.type === 'frame' ? 0 : 1000) + i;
    el.classList.toggle('on', sel.has(it.id));
    el.setAttribute('aria-label', NAMES[it.type] + (it.text ? ': ' + it.text.slice(0, 80) : ''));
    const t = el.querySelector('.txt');
    if (t && editing !== it.id && t.textContent !== it.text) t.textContent = it.text;
    if (it.type === 'image') { const im = el.firstChild, src = assets.get(it.asset) || ''; if (im.src !== src && src) im.src = src; }
    if (it.type === 'note') { s.background = it.color; s.color = inkOn(it.color); s.fontSize = it.fs + 'px'; }
    if (it.type === 'text') { s.color = it.color; s.fontSize = it.fs + 'px'; }
    if (it.type === 'frame') s.borderColor = it.color;
    if (it.type === 'shape') {
      const k = it.shape + it.color;
      if (el.dataset.k !== k) { el.dataset.k = k; el.innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none"><path fill-rule="evenodd" d="${SHAPES[it.shape].d}"/></svg>`; el.querySelector('path').style.fill = it.color; }
    }
    if (it.type === 'palette') {
      const k = it.colors.join() + (it.w / it.colors.length > 62);
      if (el.dataset.k !== k) {
        el.dataset.k = k;
        el.replaceChildren(...it.colors.map((c, n) => { const e = document.createElement('i'); e.dataset.n = n; e.style.background = c; e.style.color = inkOn(c); if (it.w / it.colors.length > 62) e.textContent = c.toUpperCase(); return e; }));
      }
    }
  });
  drawLinks();
  $('empty').hidden = items.length > 0 || !$('storm').hidden;
  $('undo').disabled = !undo.length; $('redo').disabled = !redo.length;
  buildCtx(); placeChrome();
}
function drawLinks(temp) {
  const NS = 'http://www.w3.org/2000/svg', out = [];
  const add = (d, cls, id) => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); p.setAttribute('class', cls); if (id) p.dataset.link = id; out.push(p); };
  for (const l of links) {
    const a = byId(l.a), b = byId(l.b); if (!a || !b) continue;
    const d = linkPath(a, b); add(d, 'hit', l.id); add(d, 'arrow' + (selLink === l.id ? ' on' : ''));
  }
  if (temp) add(linkPath(temp.a, temp.b), 'arrow on');
  svgLinks.replaceChildren(...out);
}
function selBox() {
  const s = selected(); if (!s.length) return null;
  const b = bounds(s); return { x: b.x * cam.z + cam.x, y: b.y * cam.z + cam.y, w: b.w * cam.z, h: b.h * cam.z };
}
function placeChrome() {
  const b = selBox(), h = $('handles'), c = $('ctx');
  h.hidden = !b || sel.size !== 1 || !!editing;
  if (b) Object.assign(h.style, { left: b.x + 'px', top: b.y + 'px', width: b.w + 'px', height: b.h + 'px' });
  c.hidden = (!b && !selLink) || !!drag;
  if (c.hidden) return;
  let r = b;
  if (!r) { const hit = svgLinks.querySelector(`[data-link="${selLink}"]`); if (!hit) { c.hidden = true; return; } const q = hit.getBoundingClientRect(); r = { x: q.x, y: q.y, w: q.width, h: q.height }; }
  const extra = selected().some(i => i.type === 'frame') ? 50 * cam.z : 0;
  let y = r.y - c.offsetHeight - 14 - extra;
  if (y < 64) y = Math.min(r.y + r.h + 14, innerHeight - 150);
  c.style.top = Math.max(64, y) + 'px';
  c.style.left = clamp(r.x + r.w / 2 - c.offsetWidth / 2, 8, Math.max(8, innerWidth - c.offsetWidth - 8)) + 'px';
}

/* ---------- barra de la selección ---------- */
let ctxKey = '';
function buildCtx() {
  const s = selected(), c = $('ctx');
  const key = selLink || s.map(i => i.id + (i.colors ? i.colors.length : '')).join();
  if (key === ctxKey) return; ctxKey = key;
  c.replaceChildren();
  const btn = (label, fn, title) => { const b = document.createElement('button'); b.textContent = label; if (title) b.title = title; b.onclick = fn; c.append(b); return b; };
  if (selLink) { btn('Eliminar conexión', removeSel); return; }
  if (!s.length) return;
  const colorable = s.filter(i => 'color' in i);
  if (colorable.length === s.length) {
    const paint = col => { selected().forEach(i => { if ('color' in i) i.color = col; }); commit(); };
    for (const col of COLORS) { const b = btn('', () => paint(col), col); b.className = 'sw'; b.style.setProperty('--c', col); b.setAttribute('aria-label', 'Color ' + col); }
    btn('Otro color', () => pickColor(s[0].color, paint));
  }
  if (s.every(i => 'fs' in i)) {
    const size = k => { selected().forEach(i => { i.fs = clamp(Math.round(i.fs * k), 10, 240); render(); grow(i); }); commit(); };
    btn('A−', () => size(1 / 1.2), 'Letra más pequeña'); btn('A+', () => size(1.2), 'Letra más grande');
  }
  if (s.every(i => i.type === 'shape')) btn('Cambiar forma', () => { const ks = Object.keys(SHAPES); selected().forEach(i => i.shape = ks[(ks.indexOf(i.shape) + 1) % ks.length]); commit(); });
  if (s.length === 1 && s[0].type === 'image') btn('Extraer paleta', () => extract(s[0]));
  if (s.length === 1 && s[0].type === 'palette') {
    const p = s[0].id;
    btn('Copiar códigos', async () => { try { await navigator.clipboard.writeText(byId(p).colors.join(', ')); toast('Códigos copiados'); } catch { toast('El navegador no permitió copiar'); } });
    btn('Añadir color', () => pickColor('#6df58c', v => { byId(p).colors.push(v); commit(); }));
    if (s[0].colors.length > 1) btn('Quitar último', () => { byId(p).colors.pop(); commit(); });
  }
  if (s.filter(i => i.type === 'image').length > 1) btn('Mosaico', mosaic);
  btn('Al frente', () => { items = [...items.filter(i => !sel.has(i.id)), ...selected()]; commit(); });
  btn('Al fondo', () => { items = [...selected(), ...items.filter(i => !sel.has(i.id))]; commit(); });
  btn('Duplicar', () => paste(pack()), 'Ctrl+D'); btn('Eliminar', removeSel, 'Supr');
}
function pickColor(val, fn) {
  const p = $('colorPick'); p.value = val; p.onchange = () => { p.onchange = null; fn(p.value); };
  p.showPicker ? p.showPicker() : p.click();
}
async function extract(it) {
  try {
    const colors = await dominantColors(assets.get(it.asset));
    if (!colors.length) return toast('Esta imagen no tiene colores visibles');
    add({ type: 'palette', x: it.x, y: it.y + it.h, w: it.w, h: Math.max(56, it.w * .18), colors });
  } catch { toast('El sitio de esta imagen no deja leer sus colores. Descárgala y súbela.'); }
}

/* ---------- crear y modificar ---------- */
function add(o, keep) {
  const it = { id: uid(), ...o }; items.push(it);
  if (!keep) { sel = new Set([it.id]); selLink = null; }
  commit(); return it;
}
function make(type, p) {
  const at = (w, h) => ({ type, x: p.x - w / 2, y: p.y - h / 2, w, h });
  if (type === 'note') return add({ ...at(200, 160), color: NOTE_COLORS[noteTurn++ % 5], text: '', fs: 20 });
  if (type === 'text') return add({ type, x: p.x, y: p.y - 24, w: 420, h: 50, color: '#10231c', text: '', fs: 40 });
  if (type === 'shape') return add({ ...at(160, 160), color: '#f2541b', shape: 'circle' });
  if (type === 'palette') return add({ ...at(400, 120), colors: ['#0b3d2c', '#6df58c', '#9ccbd8', '#f7a1a8', '#f2541b'] });
  if (type === 'frame') return add({ ...at(800, 540), color: '#6df58c', text: 'Marco' });
}
function removeSel() {
  if (selLink) links = links.filter(l => l.id !== selLink);
  else if (sel.size) { links = links.filter(l => !sel.has(l.a) && !sel.has(l.b)); items = items.filter(i => !sel.has(i.id)); }
  else return;
  sel.clear(); selLink = null; commit();
}
function grow(it) {
  const t = els.get(it.id)?.querySelector('.txt'); if (!t || it.type === 'frame') return;
  if (it.type === 'text') it.h = t.offsetHeight; else it.h = Math.max(it.h, t.offsetHeight + 32);
}
function startEdit(id) {
  const it = byId(id); if (!it || !('text' in it)) return;
  if (editing) stopEdit();
  editing = id; sel = new Set([id]); render();
  const t = els.get(id).querySelector('.txt');
  try { t.contentEditable = 'plaintext-only'; } catch { t.contentEditable = 'true'; }
  t.oninput = () => { grow(it); els.get(id).style.height = it.h + 'px'; };
  t.onblur = () => { if (editing === id) stopEdit(); };
  t.focus(); getSelection().selectAllChildren(t);
}
function stopEdit() {
  const id = editing, it = byId(id), t = els.get(id)?.querySelector('.txt'); editing = null;
  if (!it || !t) return;
  it.text = t.innerText.replace(/\n$/, ''); t.onblur = t.oninput = null;
  t.removeAttribute('contenteditable'); t.blur(); t.textContent = it.text;
  if (it.type === 'frame') it.text = it.text.replace(/\n/g, ' ');
  if (it.type === 'text' && !it.text.trim()) { items = items.filter(i => i !== it); links = links.filter(l => l.a !== id && l.b !== id); sel.delete(id); }
  else grow(it);
  commit();
}
function pack() {
  const s = selected().map(i => ({ ...i })), ids = new Set(sel);
  return { board: board.id, items: structuredClone(s), links: links.filter(l => ids.has(l.a) && ids.has(l.b)), assets: s.filter(i => i.asset).map(i => [i.asset, assets.get(i.asset)]) };
}
async function paste(c) {
  if (!c?.items.length) return;
  const ids = new Map(), as = new Map(), other = c.board !== board.id;
  if (other) for (const [id, src] of c.assets) if (!as.has(id)) as.set(id, await addAsset(src));
  let dx = 28, dy = 28;
  if (other) { const b = bounds(c.items), p = center(); dx = p.x - b.x - b.w / 2; dy = p.y - b.y - b.h / 2; }
  const fresh = structuredClone(c.items).map(i => { const id = uid(); ids.set(i.id, id); return { ...i, id, x: i.x + dx, y: i.y + dy, ...(i.asset && { asset: as.get(i.asset) || i.asset }) }; });
  items.push(...fresh); links.push(...c.links.map(l => ({ id: uid(), a: ids.get(l.a), b: ids.get(l.b) })));
  sel = new Set(fresh.map(i => i.id)); selLink = null; commit();
}
// Filas con la misma altura y bordes pegados, como un mural.
function mosaic() {
  let s = selected().filter(i => i.type === 'image'); if (s.length < 2) s = items.filter(i => i.type === 'image');
  if (s.length < 2) return toast('Añade al menos dos imágenes para armar un mosaico');
  const b = bounds(s), area = s.reduce((n, i) => n + i.w * i.h, 0), W = Math.sqrt(area * 1.5);
  const rowH = Math.sqrt(area / s.length); let y = b.y, row = [];
  const flushRow = full => {
    const r = row.reduce((n, i) => n + i.w / i.h, 0), h = full ? W / r : Math.min(rowH, W / r); let x = b.x;
    for (const i of row) { const w = h * i.w / i.h; Object.assign(i, { x, y, w, h }); x += w; }
    y += h; row = [];
  };
  for (const i of [...s].sort((a, c) => Math.round((a.y - c.y) / rowH) || a.x - c.x)) {
    row.push(i); if (row.reduce((n, k) => n + k.w / k.h, 0) * rowH >= W * .9) flushRow(true);
  }
  if (row.length) flushRow(false);
  sel = new Set(s.map(i => i.id)); commit();
}

/* ---------- imágenes ---------- */
async function addAsset(src) {
  const id = uid(); assets.set(id, src);
  try { await Store.putAsset({ id, board: board.id, src, t: Date.now() }); }
  catch { toast('No hay espacio para guardar esta imagen. Guarda una copia en archivo.'); }
  return id;
}
const readURL = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(blob); });
async function shrink(blob) {
  const src = await readURL(blob), im = await loadImage(src);
  if (blob.size < 1.5e6) return { src, im };
  const k = Math.min(1, 2000 / Math.max(im.naturalWidth, im.naturalHeight)), cv = document.createElement('canvas');
  cv.width = im.naturalWidth * k; cv.height = im.naturalHeight * k;
  cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
  return { src: cv.toDataURL('image/webp', .88), im };
}
async function addImages(files, p = center()) {
  const home = board.id, fresh = []; let bad = 0, x = p.x;
  for (const f of files) {
    try {
      const { src, im } = await shrink(f); if (board.id !== home) return;
      const nw = im.naturalWidth || 300, nh = im.naturalHeight || 300, h = 260, w = h * nw / nh;
      const it = { id: uid(), type: 'image', x, y: p.y - h / 2, w, h, asset: await addAsset(src) };
      if (board.id !== home) return;
      x += w; fresh.push(it);
    } catch { bad++; }
  }
  const total = x - p.x; fresh.forEach(i => i.x -= total / 2);
  if (fresh.length) { items.push(...fresh); sel = new Set(fresh.map(i => i.id)); selLink = null; commit(); if (fresh.length > 3) mosaic(); }
  if (bad) toast(bad === 1 ? 'Un archivo no es una imagen que el navegador pueda abrir' : `${bad} archivos no son imágenes que el navegador pueda abrir`);
}
async function addRemote(url, p) {
  try {
    const r = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' }), b = await r.blob();
    if (!r.ok || !b.type.startsWith('image/')) throw 0;
    return addImages([b], p);
  } catch { /* sin CORS: se muestra enlazada */ }
  try {
    const im = await loadImage(url), h = 260, w = h * im.naturalWidth / im.naturalHeight;
    add({ type: 'image', x: p.x - w / 2, y: p.y - h / 2, w, h, asset: await addAsset(url) });
    toast('Imagen enlazada: necesita internet y no saldrá al exportar. Descárgala para guardarla.');
  } catch { toast('Ese enlace no lleva a una imagen. Arrastra la imagen misma o descárgala.'); }
}
view.addEventListener('dragover', e => e.preventDefault());
view.addEventListener('drop', e => {
  e.preventDefault(); const p = toWorld(e.clientX, e.clientY), dt = e.dataTransfer;
  const files = [...dt.files]; if (files.length) return addImages(files, p);
  const html = dt.getData('text/html');
  const img = html && new DOMParser().parseFromString(html, 'text/html').querySelector('img')?.getAttribute('src');
  const url = img || dt.getData('text/uri-list').split('\n').find(l => /^https?:/.test(l));
  if (url && /^(https?:|data:image\/)/.test(url)) return addRemote(url, p);
  const t = dt.getData('text/plain'); if (t) pasteText(t, p);
});
function pasteText(t, p) { const n = make('note', p); n.text = t.trim().slice(0, 4000); render(); grow(n); last = snap(); save(); render(); }
$('pick').onchange = e => { addImages([...e.target.files]); e.target.value = ''; };

/* ---------- puntero ---------- */
var drag = null;
const touches = new Map(); let pinch = null;
function setTool(t) {
  if (t === 'image') return $('pick').click();
  tool = t; view.dataset.tool = t;
  document.querySelectorAll('[data-tool]').forEach(b => b.tagName === 'BUTTON' && b.setAttribute('aria-pressed', b.dataset.tool === t));
}
function hitItem(cx, cy) { return document.elementsFromPoint(cx, cy).map(e => e.closest?.('.item')).find(Boolean)?.dataset.id; }
view.addEventListener('pointerdown', e => {
  if (editing && e.target.closest('[contenteditable]')) return;
  if (editing) stopEdit();
  document.activeElement?.blur?.(); $('boards').hidden = true; $('boardsBtn').setAttribute('aria-expanded', false);
  if (e.pointerType === 'touch') {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2) {
      if (drag) { cancelDrag(); }
      const [a, b] = touches.values(); pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; return;
    }
    if (touches.size > 2) return;
  }
  if (drag || e.button > 1) return;
  e.preventDefault(); view.setPointerCapture(e.pointerId);
  const p = toWorld(e.clientX, e.clientY), base = { sx: e.clientX, sy: e.clientY, p, pid: e.pointerId };
  if (e.button === 1 || tool === 'hand' || space) { drag = { ...base, kind: 'pan', cx: cam.x, cy: cam.y }; view.classList.add('panning'); return; }
  const h = e.target.dataset?.h;
  if (h) { const it = selected()[0]; drag = { ...base, kind: 'size', h, it, o: { ...it } }; placeChrome(); return; }
  const id = e.target.closest('.item')?.dataset.id;
  if (tool === 'link') { if (id) drag = { ...base, kind: 'link', id }; else toast('Arrastra desde un elemento hasta otro para conectarlos'); return; }
  if (tool !== 'select') { const t = tool; setTool('select'); const it = make(t, p); if ('text' in it) startEdit(it.id); return; }
  const lk = e.target.dataset?.link;
  if (lk) { selLink = lk; sel.clear(); render(); return; }
  selLink = null;
  if (!id) { if (!e.shiftKey) sel.clear(); drag = { ...base, kind: 'marquee', keep: new Set(sel) }; render(); return; }
  let clicked = false;
  if (e.shiftKey) { sel.has(id) ? sel.delete(id) : sel.add(id); } else if (!sel.has(id)) sel = new Set([id]); else clicked = true;
  if (sel.has(id)) {
    const mv = new Set(sel);
    for (const f of selected()) if (f.type === 'frame') for (const i of items) if (i.x >= f.x && i.y >= f.y && i.x + i.w <= f.x + f.w && i.y + i.h <= f.y + f.h) mv.add(i.id);
    drag = { ...base, kind: 'move', id, clicked, o: items.filter(i => mv.has(i.id)).map(i => ({ it: i, x: i.x, y: i.y })), ids: mv };
  }
  render();
});
function guides(lines) {
  $('guides').innerHTML = lines.map(([a, v]) => { const s = Math.round(v * cam.z + cam[a]) + .5; return a === 'x' ? `<path d="M${s} 0V${innerHeight}"/>` : `<path d="M0 ${s}H${innerWidth}"/>`; }).join('');
}
function snapTo(b, skip) {
  const t = 7 / cam.z, out = { dx: 0, dy: 0, lines: [] };
  const vis = items.filter(i => !skip.has(i.id));
  for (const [a, s, k] of [['x', 'w', 'dx'], ['y', 'h', 'dy']]) {
    let best = t, at = null;
    for (const i of vis) for (const v of [i[a], i[a] + i[s] / 2, i[a] + i[s]]) for (const m of [b[a], b[a] + b[s] / 2, b[a] + b[s]]) if (Math.abs(v - m) < best) { best = Math.abs(v - m); out[k] = v - m; at = v; }
    if (at !== null) out.lines.push([a, at]);
  }
  return out;
}
view.addEventListener('pointermove', e => {
  if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && touches.size === 2) {
    const [a, b] = touches.values(), d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    cam.x += mx - pinch.mx; cam.y += my - pinch.my; zoomAt(cam.z * d / pinch.d, mx, my); pinch = { d, mx, my }; return;
  }
  const g = drag; if (!g || e.pointerId !== g.pid) return;
  if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 4) return;
  g.moved = true;
  const p = toWorld(e.clientX, e.clientY); let dx = p.x - g.p.x, dy = p.y - g.p.y;
  if (g.kind === 'pan') { cam.x = g.cx + e.clientX - g.sx; cam.y = g.cy + e.clientY - g.sy; place(); return; }
  if (g.kind === 'move') {
    if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? dy = 0 : dx = 0;
    if (!e.altKey) {
      const b = bounds(g.o.map(o => ({ ...o.it, x: o.x + dx, y: o.y + dy }))), s = snapTo(b, g.ids); dx += s.dx; dy += s.dy; guides(s.lines);
    } else guides([]);
    g.o.forEach(o => { o.it.x = o.x + dx; o.it.y = o.y + dy; }); render(); return;
  }
  if (g.kind === 'size') {
    const { it, o, h } = g, W = h.includes('w'), N = h.includes('n'), min = it.type === 'frame' ? 120 : 30;
    let w = Math.max(min, o.w + (W ? -dx : dx)), hh = Math.max(min, o.h + (N ? -dy : dy));
    if (it.type === 'image' || e.shiftKey) { const k = Math.max(w / o.w, hh / o.h); w = o.w * k; hh = o.h * k; }
    if (it.type === 'text') hh = o.h;
    Object.assign(it, { w, h: hh, x: W ? o.x + o.w - w : o.x, y: N && it.type !== 'text' ? o.y + o.h - hh : o.y });
    render(); grow(it); render(); return;
  }
  if (g.kind === 'link') { drawLinks({ a: byId(g.id), b: { x: p.x, y: p.y, w: 0, h: 0 } }); return; }
  if (g.kind === 'marquee') {
    const x = Math.min(g.p.x, p.x), y = Math.min(g.p.y, p.y), w = Math.abs(dx), h = Math.abs(dy), m = $('marquee');
    m.hidden = false; Object.assign(m.style, { left: x * cam.z + cam.x + 'px', top: y * cam.z + cam.y + 'px', width: w * cam.z + 'px', height: h * cam.z + 'px' });
    sel = new Set(g.keep);
    for (const i of items) if (i.type === 'frame' ? i.x >= x && i.y >= y && i.x + i.w <= x + w && i.y + i.h <= y + h : i.x < x + w && i.x + i.w > x && i.y < y + h && i.y + i.h > y) sel.add(i.id);
    render();
  }
});
function endVisuals() { drag = null; $('marquee').hidden = true; guides([]); view.classList.remove('panning'); }
function cancelDrag() {
  const g = drag; endVisuals();
  if (g?.kind === 'move') g.o.forEach(o => { o.it.x = o.x; o.it.y = o.y; });
  if (g?.kind === 'size') Object.assign(g.it, g.o);
  render();
}
view.addEventListener('pointerup', e => {
  touches.delete(e.pointerId); if (touches.size < 2) pinch = null;
  const g = drag; if (!g || g.pid !== e.pointerId) return;
  endVisuals();
  if (g.kind === 'link') {
    const to = hitItem(e.clientX, e.clientY);
    if (to && to !== g.id) { if (!links.some(l => l.a === g.id && l.b === to)) links.push({ id: uid(), a: g.id, b: to }); }
    commit(); return;
  }
  if (g.kind === 'pan') { save(); return; }
  if (g.kind === 'move' && !g.moved && g.clicked) sel = new Set([g.id]);
  if (g.moved && g.kind !== 'marquee') commit(); else render();
});
view.addEventListener('pointercancel', e => { touches.delete(e.pointerId); if (touches.size < 2) pinch = null; if (drag?.pid === e.pointerId) cancelDrag(); });
view.addEventListener('dblclick', e => {
  if (tool !== 'select' || editing) return;
  // La captura del puntero cambia e.target, así que se busca bajo el cursor.
  const under = document.elementFromPoint(e.clientX, e.clientY), id = hitItem(e.clientX, e.clientY);
  if (!id) { startEdit(make('note', toWorld(e.clientX, e.clientY)).id); return; }
  const it = byId(id);
  if ('text' in it) startEdit(id);
  else if (it.type === 'palette') {
    const n = document.elementsFromPoint(e.clientX, e.clientY).find(x => x.dataset?.n !== undefined)?.dataset.n ?? under.dataset?.n;
    if (n !== undefined) pickColor(it.colors[n], v => { byId(id).colors[n] = v; commit(); });
  }
});
view.addEventListener('wheel', e => {
  e.preventDefault(); if (drag) return;
  const k = e.deltaMode === 1 ? 30 : 1;
  if (e.ctrlKey || e.metaKey) zoomAt(cam.z * Math.exp(-clamp(e.deltaY * k, -120, 120) * .004), e.clientX, e.clientY);
  else { cam.x -= (e.shiftKey ? e.deltaY : e.deltaX) * k; cam.y -= (e.shiftKey ? 0 : e.deltaY) * k; place(); save(); }
}, { passive: false });

/* ---------- lluvia de ideas ---------- */
function toggleStorm(on) {
  $('storm').hidden = !on; $('stormBtn').setAttribute('aria-pressed', on);
  if (on) { stormCount = 0; $('count').textContent = ''; $('idea').focus(); } else $('idea').blur();
  render();
}
function freeSpot(w, h) {
  const c = toWorld(innerWidth / 2, innerHeight / 2 - 90), gap = 16;
  for (let r = 0; r < 40; r++) {
    const ring = [];
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) if (Math.max(Math.abs(i), Math.abs(j)) === r) ring.push([i, j]);
    ring.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
    for (const [i, j] of ring) {
      const x = c.x - w / 2 + i * (w + gap), y = c.y - h / 2 + j * (h + gap);
      if (items.every(k => k.type === 'frame' || k.x >= x + w || k.x + k.w <= x || k.y >= y + h || k.y + k.h <= y)) return { x, y };
    }
  }
  return { x: c.x, y: c.y };
}
$('storm').onsubmit = e => {
  e.preventDefault(); const t = $('idea').value.trim(); if (!t) return;
  const w = 190, h = 130, it = { id: uid(), type: 'note', w, h, ...freeSpot(w, h), color: NOTE_COLORS[noteTurn++ % 5], text: t, fs: 18 };
  items.push(it); sel.clear(); selLink = null; render(); grow(it); commit();
  els.get(it.id).classList.add('drop'); $('idea').value = '';
  $('count').textContent = ++stormCount === 1 ? '1 idea' : stormCount + ' ideas';
  const b = { l: it.x * cam.z + cam.x, t: it.y * cam.z + cam.y };
  if (b.l < 0 || b.t < 60 || b.l + it.w * cam.z > innerWidth || b.t + it.h * cam.z > innerHeight - 200) zoomAt(cam.z * .85, innerWidth / 2, innerHeight / 2 - 90);
};
$('stormBtn').onclick = () => toggleStorm($('storm').hidden);
$('stormEnd').onclick = () => toggleStorm(false);

/* ---------- teclado y portapapeles ---------- */
const typing = () => editing || /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName);
addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (editing) stopEdit(); else if (drag) cancelDrag(); else if (!$('storm').hidden) toggleStorm(false);
    else { document.activeElement?.blur?.(); $('boards').hidden = true; $('boardsBtn').setAttribute('aria-expanded', false); sel.clear(); selLink = null; setTool('select'); render(); }
    return;
  }
  if (typing()) return;
  const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey, onBtn = document.activeElement?.tagName === 'BUTTON';
  if (mod) {
    if (k === 'z') { e.preventDefault(); e.shiftKey ? travel(redo, undo) : travel(undo, redo); }
    else if (k === 'y') { e.preventDefault(); travel(redo, undo); }
    else if (k === 'a') { e.preventDefault(); sel = new Set(items.map(i => i.id)); selLink = null; render(); }
    else if (k === 'd') { e.preventDefault(); if (sel.size) paste(pack()); }
    return;
  }
  if (e.altKey) return;
  if (k === ' ' && !onBtn) { e.preventDefault(); space = true; view.classList.add('space'); }
  else if (k === 'delete' || k === 'backspace') { e.preventDefault(); removeSel(); }
  else if (k === 'enter' && !onBtn && sel.size === 1) { e.preventDefault(); startEdit([...sel][0]); }
  else if (k.startsWith('arrow') && sel.size) {
    e.preventDefault(); const n = e.shiftKey ? 20 : 2;
    selected().forEach(i => { if (k === 'arrowleft') i.x -= n; if (k === 'arrowright') i.x += n; if (k === 'arrowup') i.y -= n; if (k === 'arrowdown') i.y += n; }); commit();
  }
  else if (k === '1') fit(); else if (k === '+') zoomAt(cam.z * 1.2); else if (k === '-') zoomAt(cam.z / 1.2);
  else if (k === 'l') { e.preventDefault(); toggleStorm(true); }
  else { const t = { v: 'select', h: 'hand', i: 'image', n: 'note', t: 'text', s: 'shape', p: 'palette', c: 'link', f: 'frame' }[k]; if (t) { e.preventDefault(); setTool(t); } }
});
addEventListener('keyup', e => { if (e.key === ' ') { space = false; view.classList.remove('space'); } });
addEventListener('blur', () => { space = false; view.classList.remove('space'); });
function copy(e) {
  if (typing() || !sel.size) return false;
  e.preventDefault(); clip = pack(); clip.key = uid();
  e.clipboardData.setData('application/x-revuelo', clip.key);
  e.clipboardData.setData('text/plain', clip.items.map(i => i.text || i.colors?.join(', ')).filter(Boolean).join('\n')); return true;
}
addEventListener('copy', copy);
addEventListener('cut', e => { if (copy(e)) removeSel(); });
// En Linux el clic central también pega la selección; aquí solo desplaza el lienzo.
let middleAt = -1e9;
for (const t of ['mousedown', 'mouseup', 'auxclick']) view.addEventListener(t, e => {
  if (e.button !== 1 || (editing && e.target.closest('[contenteditable]'))) return;
  e.preventDefault(); middleAt = performance.now();
});
addEventListener('paste', e => {
  if (typing()) return;
  if (performance.now() - middleAt < 300) { e.preventDefault(); return; }
  const d = e.clipboardData;
  if (clip && d.getData('application/x-revuelo') === clip.key) { e.preventDefault(); return paste(clip); }
  const f = [...d.files].filter(x => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); return addImages(f); }
  const t = d.getData('text/plain').trim(); if (!t) return; e.preventDefault();
  if (/^https?:\/\/\S+\.(png|jpe?g|gif|webp|avif|svg)(\?\S*)?$/i.test(t)) addRemote(t, center()); else pasteText(t, center());
});

/* ---------- tableros y archivos ---------- */
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); }
const fileName = () => (board.name.replace(/[\\/:*?"<>|]/g, '').trim() || 'tablero');
async function openBoard(b) {
  if (editing) stopEdit(); if (drag) cancelDrag(); await flush();
  const as = await Store.assets(b.id).catch(() => []), used = new Set(b.items.map(i => i.asset));
  for (const a of as) if (!used.has(a.id) && Date.now() - a.t > 864e5) Store.delAsset(a.id).catch(() => {});
  board = b; items = b.items; links = b.links; assets = new Map(as.map(a => [a.id, a.src]));
  sel.clear(); selLink = null; undo = []; redo = []; last = snap(); els.forEach(e => e.remove()); els.clear();
  $('boardName').value = b.name; document.title = b.name + ' – Revuelo';
  try { localStorage.setItem('revuelo-last', b.id); } catch {}
  if (b.cam) { cam = { ...b.cam }; place(); render(); } else { render(); fit(); }
}
const blank = name => ({ id: uid(), name, items: [], links: [], cam: null, updated: Date.now() });
async function newBoard(b) { await openBoard(b); dirty = true; await flush(); }
async function listBoards() {
  await flush(); const all = (await Store.boards()).sort((a, b) => b.updated - a.updated);
  $('boardList').replaceChildren(...all.map(b => {
    const li = document.createElement('li'), o = document.createElement('button'), d = document.createElement('button');
    o.textContent = b.name || 'Sin nombre'; o.setAttribute('aria-current', b.id === board.id); o.onclick = async () => { showBoards(false); if (b.id !== board.id) await openBoard(b); };
    d.textContent = 'Borrar'; d.setAttribute('aria-label', 'Borrar ' + b.name);
    d.onclick = async () => {
      if (!confirm(`¿Borrar «${b.name}» y sus imágenes? No se puede deshacer.`)) return;
      if (b.id === board.id) { const next = all.find(x => x.id !== b.id); await (next ? openBoard(next) : newBoard(blank('Tablero nuevo'))); }
      await Store.delBoard(b.id); listBoards();
    };
    li.append(o, d); return li;
  }));
}
function showBoards(on) { $('boards').hidden = !on; $('boardsBtn').setAttribute('aria-expanded', on); if (on) listBoards().catch(() => toast('No se pudieron leer los tableros')); }
$('boardsBtn').onclick = () => showBoards($('boards').hidden);
$('newBoard').onclick = async () => { showBoards(false); await newBoard(blank('Tablero nuevo')); $('boardName').select(); };
$('boardName').oninput = e => { board.name = e.target.value; document.title = board.name + ' – Revuelo'; save(); };
$('boardName').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
$('saveFile').onclick = () => {
  const used = [...new Set(items.map(i => i.asset).filter(Boolean))];
  download(new Blob([JSON.stringify({ app: 'revuelo', v: 1, name: board.name, items, links, assets: used.map(id => [id, assets.get(id)]) })], { type: 'application/json' }), fileName() + '.revuelo.json');
};
$('openFile').onclick = () => $('pickBoard').click();
function clean(i) {
  const num = v => { if (!Number.isFinite(v)) throw 0; return v; }, col = c => { if (!/^#[0-9a-f]{6}$/i.test(c)) throw 0; return c; };
  if (!Object.hasOwn(NAMES, i.type)) throw 0;
  const o = { id: String(i.id), type: i.type, x: num(i.x), y: num(i.y), w: Math.max(1, num(i.w)), h: Math.max(1, num(i.h)) };
  if (i.type === 'image') o.asset = String(i.asset); else if (i.type === 'palette') { o.colors = i.colors.map(col); if (!o.colors.length) throw 0; } else o.color = col(i.color);
  if (['note', 'text', 'frame'].includes(i.type)) o.text = String(i.text ?? '');
  if (['note', 'text'].includes(i.type)) o.fs = clamp(num(i.fs), 10, 240);
  if (i.type === 'shape') { if (!Object.hasOwn(SHAPES, i.shape)) throw 0; o.shape = i.shape; }
  return o;
}
$('pickBoard').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const d = JSON.parse(await f.text()); if (d.app !== 'revuelo') throw 0;
    const its = d.items.map(clean), ids = new Map(its.map(i => [i.id, uid()])), b = blank(String(d.name).slice(0, 60)), map = new Map();
    for (const [id, src] of d.assets) if (/^(data:image\/|https?:)/.test(src)) { const n = uid(); map.set(id, n); await Store.putAsset({ id: n, board: b.id, src, t: Date.now() }); }
    b.items = its.map(i => ({ ...i, id: ids.get(i.id), ...(i.asset && { asset: map.get(i.asset) }) }));
    b.links = d.links.filter(l => ids.has(l.a) && ids.has(l.b)).map(l => ({ id: uid(), a: ids.get(l.a), b: ids.get(l.b) }));
    showBoards(false); await newBoard(b);
  } catch { toast('Ese archivo no es una copia de Revuelo o está dañado'); }
};
$('png').onclick = async () => {
  if (!items.length) return toast('El tablero está vacío. Añade algo antes de exportar.');
  $('png').disabled = true;
  try { const { blob, missing } = await boardToPNG(items, links, assets); download(blob, fileName() + '.png'); toast(missing ? `Exportado, pero ${missing} imágenes enlazadas salen en gris` : 'Tablero exportado'); }
  catch { toast('No se pudo exportar. Prueba con un tablero más pequeño.'); }
  $('png').disabled = false;
};

/* ---------- arranque ---------- */
$('undo').onclick = () => travel(undo, redo); $('redo').onclick = () => travel(redo, undo);
$('mosaic').onclick = mosaic; $('zfit').onclick = fit; $('zin').onclick = () => zoomAt(cam.z * 1.2); $('zout').onclick = () => zoomAt(cam.z / 1.2);
document.querySelectorAll('#dock [data-tool]').forEach(b => b.onclick = () => setTool(b.dataset.tool));
addEventListener('resize', placeChrome);

function sample() {
  const b = blank('Campaña de verano'), I = (type, x, y, w, h, o) => { const i = { id: uid(), type, x, y, w, h, ...o }; b.items.push(i); return i; };
  I('frame', 0, 0, 1080, 690, { color: '#6df58c', text: 'Primeras ideas' });
  I('text', 60, 60, 480, 120, { color: '#0b3d2c', text: '¿Cómo suena el verano?', fs: 48 });
  const a = I('note', 60, 240, 220, 170, { color: '#f7a1a8', text: 'Una furgoneta que reparte limonada por el barrio', fs: 20 });
  const c = I('note', 400, 240, 220, 170, { color: '#c6f04a', text: 'Cada parada tiene su propia canción', fs: 20 });
  const d = I('note', 400, 470, 220, 170, { color: '#9ccbd8', text: 'La gente vota la siguiente parada', fs: 20 });
  I('shape', 700, 60, 160, 160, { color: '#f2541b', shape: 'ring' }); I('shape', 860, 60, 160, 160, { color: '#0b3d2c', shape: 'hex' });
  I('shape', 700, 220, 160, 160, { color: '#6df58c', shape: 'plus' }); I('shape', 860, 220, 160, 160, { color: '#d3148a', shape: 'star' });
  I('palette', 700, 380, 320, 110, { colors: ['#0b3d2c', '#6df58c', '#f7a1a8', '#f2541b'] });
  I('note', 700, 490, 320, 150, { color: '#10231c', text: 'Arrastra imágenes desde tu carpeta y suéltalas en cualquier parte', fs: 20 });
  b.links.push({ id: uid(), a: a.id, b: c.id }, { id: uid(), a: c.id, b: d.id }); return b;
}
(async () => {
  setTool('select'); let all = [];
  try { all = await Store.boards(); } catch { toast('Este navegador no permite guardar. Usa «Guardar copia en archivo» antes de cerrar.'); }
  let id; try { id = localStorage.getItem('revuelo-last'); } catch {}
  const b = all.find(x => x.id === id) || all[0]; b ? await openBoard(b) : await newBoard(sample());
})();

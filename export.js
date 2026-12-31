// Formas compartidas entre el lienzo y la exportación (caja de 100 × 100).
const SHAPES = {
  circle: { name: 'Círculo', d: 'M50 0a50 50 0 1 0 0 100a50 50 0 1 0 0-100z' },
  square: { name: 'Cuadrado', d: 'M0 0h100v100H0z' },
  ring: { name: 'Diana', d: 'M50 0a50 50 0 1 0 0 100a50 50 0 1 0 0-100zM50 18a32 32 0 1 1 0 64a32 32 0 1 1 0-64zM50 32a18 18 0 1 0 0 36a18 18 0 1 0 0-36z' },
  plus: { name: 'Cruz', d: 'M30 0h40v30h30v40H70v30H30V70H0V30h30z' },
  star: { name: 'Destello', d: 'M50 0Q55 45 100 50Q55 55 50 100Q45 55 0 50Q45 45 50 0z' },
  hex: { name: 'Hexágono', d: 'M25 5h50l25 45l-25 45H25L0 50z' },
  bowls: { name: 'Cuencos', d: 'M0 0h100a50 48 0 0 1-100 0zM0 52h100a50 48 0 0 1-100 0z' },
};
const FONT = '"Avenir Next","Segoe UI Variable Text",Ubuntu,Cantarell,"Noto Sans",sans-serif';

function inkOn(hex) {
  const [r, g, b] = [1, 3, 5].map(i => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
  });
  return .2126 * r + .7152 * g + .0722 * b > .2 ? '#10231c' : '#ffffff';
}
function bounds(items) {
  const x = Math.min(...items.map(i => i.x)), y = Math.min(...items.map(i => i.y));
  return { x, y, w: Math.max(...items.map(i => i.x + i.w)) - x, h: Math.max(...items.map(i => i.y + i.h)) - y };
}
// Curva entre los bordes más cercanos de dos elementos.
function linkPath(a, b) {
  const ac = [a.x + a.w / 2, a.y + a.h / 2], bc = [b.x + b.w / 2, b.y + b.h / 2];
  const dx = bc[0] - ac[0], dy = bc[1] - ac[1];
  const horiz = Math.abs(dx) - (a.w + b.w) / 2 > Math.abs(dy) - (a.h + b.h) / 2;
  const s = Math.sign(horiz ? dx : dy) || 1, gap = 6;
  const p = horiz ? [ac[0] + s * (a.w / 2 + gap), ac[1]] : [ac[0], ac[1] + s * (a.h / 2 + gap)];
  const q = horiz ? [bc[0] - s * (b.w / 2 + gap), bc[1]] : [bc[0], bc[1] - s * (b.h / 2 + gap)];
  const k = Math.max(24, Math.abs(horiz ? q[0] - p[0] : q[1] - p[1]) / 2) * s;
  const c = horiz ? [p[0] + k, p[1], q[0] - k, q[1]] : [p[0], p[1] + k, q[0], q[1] - k];
  const n = 11;
  const head = horiz
    ? `M${q[0] - s * n} ${q[1] - n}L${q[0]} ${q[1]}L${q[0] - s * n} ${q[1] + n}`
    : `M${q[0] - n} ${q[1] - s * n}L${q[0]} ${q[1]}L${q[0] + n} ${q[1] - s * n}`;
  return `M${p}C${c.join(' ')} ${q.join(' ')}${head}`;
}
function wrapText(g, text, width) {
  const out = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/(?<=\s)/)) {
      if (g.measureText((line + word).trimEnd()).width <= width) { line += word; continue; }
      if (line) out.push(line);
      line = '';
      for (const ch of word) {
        if (line && g.measureText(line + ch).width > width) { out.push(line); line = ''; }
        line += ch;
      }
    }
    out.push(line);
  }
  return out;
}
function loadImage(src, cors) {
  return new Promise((ok, no) => {
    const i = new Image();
    if (cors) i.crossOrigin = 'anonymous';
    i.onload = () => ok(i); i.onerror = no; i.src = src;
  });
}

async function boardToPNG(items, links, assets) {
  const b = bounds(items), pad = 70, W = b.w + pad * 2, H = b.h + pad * 2;
  const scale = Math.min(2, 8000 / W, 8000 / H, Math.sqrt(4e7 / (W * H)));
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(W * scale)); cv.height = Math.max(1, Math.round(H * scale));
  const g = cv.getContext('2d');
  g.fillStyle = '#e3e8e8'; g.fillRect(0, 0, cv.width, cv.height);
  g.scale(scale, scale); g.translate(pad - b.x, pad - b.y);
  g.textBaseline = 'middle';
  let missing = 0;
  const text = (t, x, y, w, fs, weight) => {
    g.font = `${weight} ${fs}px ${FONT}`;
    wrapText(g, t, w).forEach((l, i) => g.fillText(l, x, y + fs * 1.25 * (i + .5)));
  };
  for (const it of items.filter(i => i.type === 'frame')) {
    g.strokeStyle = it.color; g.lineWidth = 8;
    g.beginPath(); g.roundRect(it.x + 4, it.y + 4, it.w - 8, it.h - 8, 24); g.stroke();
    g.fillStyle = '#10231c'; g.font = `700 24px ${FONT}`; g.fillText(it.text || '', it.x + 20, it.y - 21);
  }
  g.strokeStyle = '#0b3d2c'; g.lineWidth = 3; g.lineCap = g.lineJoin = 'round';
  for (const l of links) {
    const a = items.find(i => i.id === l.a), c = items.find(i => i.id === l.b);
    if (a && c) g.stroke(new Path2D(linkPath(a, c)));
  }
  for (const it of items) {
    if (it.type === 'image') {
      const src = assets.get(it.asset) || '';
      try {
        const im = await loadImage(src, !src.startsWith('data:'));
        const nw = im.naturalWidth || it.w, nh = im.naturalHeight || it.h;
        const s = Math.max(it.w / nw, it.h / nh), sw = it.w / s, sh = it.h / s;
        g.drawImage(im, (nw - sw) / 2, (nh - sh) / 2, sw, sh, it.x, it.y, it.w, it.h);
      } catch { missing++; g.fillStyle = '#c2cdca'; g.fillRect(it.x, it.y, it.w, it.h); }
    } else if (it.type === 'note') {
      g.fillStyle = it.color; g.fillRect(it.x, it.y, it.w, it.h);
      g.fillStyle = inkOn(it.color); text(it.text, it.x + 16, it.y + 16, it.w - 32, it.fs, 600);
    } else if (it.type === 'text') {
      g.fillStyle = it.color; g.letterSpacing = `${-.015 * it.fs}px`;
      text(it.text, it.x, it.y, it.w, it.fs, 700); g.letterSpacing = '0px';
    } else if (it.type === 'palette') {
      const w = it.w / it.colors.length;
      it.colors.forEach((c, i) => {
        g.fillStyle = c; g.fillRect(it.x + w * i, it.y, w + .5, it.h);
        g.fillStyle = inkOn(c); g.font = `600 12px ${FONT}`;
        if (w > 62) g.fillText(c.toUpperCase(), it.x + w * i + 8, it.y + it.h - 14);
      });
    } else if (it.type === 'shape') {
      g.save(); g.translate(it.x, it.y); g.scale(it.w / 100, it.h / 100);
      g.fillStyle = it.color; g.fill(new Path2D(SHAPES[it.shape].d), 'evenodd'); g.restore();
    }
  }
  const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
  if (!blob) throw new Error('canvas');
  return { blob, missing };
}
// Colores dominantes: agrupa píxeles y elige los frecuentes que se distinguen entre sí.
async function dominantColors(src, n = 5) {
  const im = await loadImage(src, !src.startsWith('data:'));
  const cv = document.createElement('canvas'); cv.width = cv.height = 72;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(im, 0, 0, 72, 72);
  const d = g.getImageData(0, 0, 72, 72).data, bins = new Map();
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    const k = (d[i] >> 5) << 6 | (d[i + 1] >> 5) << 3 | d[i + 2] >> 5;
    const b = bins.get(k) || [0, 0, 0, 0];
    b[0] += d[i]; b[1] += d[i + 1]; b[2] += d[i + 2]; b[3]++; bins.set(k, b);
  }
  const all = [...bins.values()].map(([r, gr, b, c]) => {
    const rgb = [r / c, gr / c, b / c];
    return { rgb, score: Math.sqrt(c) * (1 + (Math.max(...rgb) - Math.min(...rgb)) / 128) };
  }).sort((a, b) => b.score - a.score);
  const out = [];
  for (const min of [70, 40, 15]) for (const c of all) {
    if (out.length < n && out.every(o => Math.hypot(...o.map((v, i) => v - c.rgb[i])) > min)) out.push(c.rgb);
  }
  return out.map(c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join(''));
}

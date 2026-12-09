// toffler.dev skin demo - a tiny PDF writer. No library, no network: everything is drawn here and
// the file is built in memory in the visitor's browser. Standard Helvetica only (WinAnsi text),
// vector shapes, link annotations. No photo is ever embedded (so "Delete my photo" stays true).

export const A4 = { w: 595, h: 842 };

// Helvetica / Helvetica-Bold advance widths (per 1000 em) for ASCII 32..126.
const W_REG = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const W_BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
  611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];

// Characters outside Latin-1 that WinAnsi (cp1252) still has.
const CP1252 = { "’": 0x92, "‘": 0x91, "“": 0x93, "”": 0x94, "–": 0x96, "—": 0x97, "•": 0x95, "€": 0x80, "…": 0x85 };

// Unicode -> a string whose every char code is one WinAnsi byte. Anything else becomes "?".
export function enc(str) {
  let out = "";
  for (const ch of String(str)) {
    const c = ch.codePointAt(0);
    if (c === 10 || c === 13 || c === 9) out += " ";
    else if (c >= 32 && c <= 126) out += ch;
    else if (c >= 0xa0 && c <= 0xff) out += ch;
    else if (CP1252[ch]) out += String.fromCharCode(CP1252[ch]);
    else out += "?";
  }
  return out;
}

// Accented Latin-1 letters are measured as their base letter (close enough for layout).
const BASE = { "à": "a", "á": "a", "â": "a", "ä": "a", "è": "e", "é": "e", "ê": "e", "ë": "e", "ì": "i", "í": "i", "î": "i", "ï": "i", "ò": "o", "ó": "o", "ô": "o", "ö": "o", "ù": "u", "ú": "u", "û": "u", "ü": "u", "ç": "c", "ñ": "n",
  "À": "A", "Á": "A", "Â": "A", "Ä": "A", "È": "E", "É": "E", "Ê": "E", "Ì": "I", "Í": "I", "Ò": "O", "Ó": "O", "Ù": "U", "Ú": "U", "Ç": "C" };
export function textWidth(str, size, bold = false) {
  const t = bold ? W_BOLD : W_REG;
  let w = 0;
  for (const ch of enc(str)) {
    const b = BASE[ch] || ch;
    const c = b.charCodeAt(0);
    w += c >= 32 && c <= 126 ? t[c - 32] : 556;
  }
  return (w * size) / 1000;
}

// Greedy word wrap into lines no wider than maxW.
export function wrap(str, size, bold, maxW) {
  const lines = [];
  let line = "";
  for (const word of String(str).split(/\s+/).filter(Boolean)) {
    const trial = line ? line + " " + word : word;
    if (line && textWidth(trial, size, bold) > maxW) { lines.push(line); line = word; } else line = trial;
  }
  if (line) lines.push(line);
  return lines;
}

const esc = (s) => enc(s).replace(/[\\()]/g, (m) => "\\" + m);
const num = (n) => (Math.round(n * 100) / 100).toString();
function rgb(hex) {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => num(parseInt(h.slice(i, i + 2), 16) / 255)).join(" ");
}

const K = 0.5522847498;

export class Page {
  constructor() { this.ops = []; this.links = []; }
  // Coordinates are from the TOP-left corner, like a web page.
  y(y) { return A4.h - y; }
  push(s) { this.ops.push(s); }

  rect(x, y, w, h, { fill, stroke, lw = 1, r = 0 } = {}) {
    this.#paint(fill, stroke, lw);
    if (r > 0) this.#roundPath(x, y, w, h, Math.min(r, w / 2, h / 2));
    else this.push(`${num(x)} ${num(this.y(y + h))} ${num(w)} ${num(h)} re`);
    this.push(fill && stroke ? "B" : fill ? "f" : "S");
  }
  #roundPath(x, y, w, h, r) {
    const Y = (v) => this.y(v), c = r * K;
    this.push(`${num(x + r)} ${num(Y(y))} m`);
    this.push(`${num(x + w - r)} ${num(Y(y))} l`);
    this.push(`${num(x + w - r + c)} ${num(Y(y))} ${num(x + w)} ${num(Y(y + r - c))} ${num(x + w)} ${num(Y(y + r))} c`);
    this.push(`${num(x + w)} ${num(Y(y + h - r))} l`);
    this.push(`${num(x + w)} ${num(Y(y + h - r + c))} ${num(x + w - r + c)} ${num(Y(y + h))} ${num(x + w - r)} ${num(Y(y + h))} c`);
    this.push(`${num(x + r)} ${num(Y(y + h))} l`);
    this.push(`${num(x + r - c)} ${num(Y(y + h))} ${num(x)} ${num(Y(y + h - r + c))} ${num(x)} ${num(Y(y + h - r))} c`);
    this.push(`${num(x)} ${num(Y(y + r))} l`);
    this.push(`${num(x)} ${num(Y(y + r - c))} ${num(x + r - c)} ${num(Y(y))} ${num(x + r)} ${num(Y(y))} c`);
    this.push("h");
  }
  #paint(fill, stroke, lw) {
    if (fill) this.push(`${rgb(fill)} rg`);
    if (stroke) this.push(`${rgb(stroke)} RG ${num(lw)} w`);
  }
  ellipse(cx, cy, rx, ry, { fill, stroke, lw = 1 } = {}) {
    this.#paint(fill, stroke, lw);
    const Y = (v) => this.y(v), kx = rx * K, ky = ry * K;
    this.push(`${num(cx + rx)} ${num(Y(cy))} m`);
    this.push(`${num(cx + rx)} ${num(Y(cy - ky))} ${num(cx + kx)} ${num(Y(cy - ry))} ${num(cx)} ${num(Y(cy - ry))} c`);
    this.push(`${num(cx - kx)} ${num(Y(cy - ry))} ${num(cx - rx)} ${num(Y(cy - ky))} ${num(cx - rx)} ${num(Y(cy))} c`);
    this.push(`${num(cx - rx)} ${num(Y(cy + ky))} ${num(cx - kx)} ${num(Y(cy + ry))} ${num(cx)} ${num(Y(cy + ry))} c`);
    this.push(`${num(cx + kx)} ${num(Y(cy + ry))} ${num(cx + rx)} ${num(Y(cy + ky))} ${num(cx + rx)} ${num(Y(cy))} c h`);
    this.push(fill && stroke ? "B" : fill ? "f" : "S");
  }
  circle(cx, cy, r, o) { this.ellipse(cx, cy, r, r, o); }
  line(x1, y1, x2, y2, { stroke = "#000000", lw = 1, cap = 0 } = {}) {
    this.push(`${rgb(stroke)} RG ${num(lw)} w ${cap} J ${num(x1)} ${num(this.y(y1))} m ${num(x2)} ${num(this.y(y2))} l S`);
  }
  // Open curve through a quadratic control point (used for smiles and eyebrows).
  quad(x1, y1, cx, cy, x2, y2, { stroke = "#000000", lw = 1 } = {}) {
    const q = (a, b) => [a, b];
    const c1 = q(x1 + (2 / 3) * (cx - x1), y1 + (2 / 3) * (cy - y1));
    const c2 = q(x2 + (2 / 3) * (cx - x2), y2 + (2 / 3) * (cy - y2));
    this.push(`${rgb(stroke)} RG ${num(lw)} w 1 J ${num(x1)} ${num(this.y(y1))} m ${num(c1[0])} ${num(this.y(c1[1]))} ${num(c2[0])} ${num(this.y(c2[1]))} ${num(x2)} ${num(this.y(y2))} c S`);
  }
  // Progress ring: starts at 12 o'clock and runs clockwise for `fraction` (0..1).
  ring(cx, cy, r, fraction, { bg, fg, lw = 12 }) {
    this.circle(cx, cy, r, { stroke: bg, lw });
    const f = Math.max(0, Math.min(1, fraction));
    if (f <= 0) return;
    const steps = Math.max(2, Math.ceil(f * 90));
    this.push(`${rgb(fg)} RG ${num(lw)} w 1 J 1 j`);
    for (let i = 0; i <= steps; i++) {
      const a = -Math.PI / 2 + (f * 2 * Math.PI * i) / steps;
      this.push(`${num(cx + r * Math.cos(a))} ${num(this.y(cy + r * Math.sin(a)))} ${i ? "l" : "m"}`);
    }
    this.push("S");
  }
  // Single line of text; (x, y) is the baseline start. align: left | center | right.
  text(str, x, y, { size = 11, bold = false, color = "#3d3440", align = "left" } = {}) {
    const w = textWidth(str, size, bold);
    const px = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
    this.push(`BT ${rgb(color)} rg /${bold ? "F2" : "F1"} ${num(size)} Tf ${num(px)} ${num(this.y(y))} Td (${esc(str)}) Tj ET`);
    return w;
  }
  // Wrapped paragraph; returns the y just below the last line.
  paragraph(str, x, y, maxW, { size = 11, bold = false, color = "#3d3440", lead = 1.35, maxLines = 99 } = {}) {
    let lines = wrap(str, size, bold, maxW);
    if (lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, "") + "...";
    }
    lines.forEach((l, i) => this.text(l, x, y + i * size * lead, { size, bold, color }));
    return y + lines.length * size * lead;
  }
  link(x, y, w, h, url) { this.links.push({ x, y, w, h, url }); }
  content() { return this.ops.join("\n"); }
}

const pad = (n, l = 2) => String(n).padStart(l, "0");

// Pages -> bytes. meta: { title, date }.
export function buildPdf(pages, meta = {}) {
  const objs = [null, null];
  const add = (s) => { objs.push(s); return objs.length; };
  const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const d = meta.date instanceof Date ? meta.date : new Date();
  const stamp = `D:${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const info = add(`<< /Title (${esc(meta.title || "Skin report")}) /Creator (toffler.dev skin demo) /Producer (toffler.dev) /CreationDate (${stamp}) >>`);
  const kids = [];
  for (const p of pages) {
    const content = p.content();
    const cid = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    const ann = p.links.map((l) => add(`<< /Type /Annot /Subtype /Link /Rect [${num(l.x)} ${num(A4.h - l.y - l.h)} ${num(l.x + l.w)} ${num(A4.h - l.y)}] /Border [0 0 0] /A << /S /URI /URI (${esc(l.url)}) >> >>`));
    kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.w} ${A4.h}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${cid} 0 R${ann.length ? ` /Annots [${ann.map((a) => a + " 0 R").join(" ")}]` : ""} >>`));
  }
  objs[0] = "<< /Type /Catalog /Pages 2 0 R >>";
  objs[1] = `<< /Type /Pages /Kids [${kids.map((k) => k + " 0 R").join(" ")}] /Count ${kids.length} >>`;

  let out = "%PDF-1.4\n%âãÏÓ\n";
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255;
  return bytes;
}

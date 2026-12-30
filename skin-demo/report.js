// toffler.dev skin demo - lays out the A4 PDF report from already-translated data.
// Input is plain data built by app.js, so this file has no language logic and no DOM.
// The visitor's photo is deliberately NOT part of the report.

import { Page, buildPdf, wrap, textWidth } from "./pdf.js?v=22";

const C = {
  ink: "#3d3440", dim: "#85798a", line: "#f1e4dc", bg2: "#fdf1ea",
  peach: "#f4a98f", rose: "#ee8f9c", mint: "#8fd3bd", butter: "#f6d28b", lilac: "#b9a7ee",
  lilacSoft: "#ece6fb", mintSoft: "#dcf3ea", peachSoft: "#fde3d8", white: "#ffffff",
  mintInk: "#12493a", peachInk: "#8a3e27", butterInk: "#6b4a12", lilacInk: "#5a4699",
};
const bandColor = (b) => (b === "excellent" || b === "good" ? C.mint : b === "moderate" ? C.butter : C.peach);

const M = 40;            // page margin
const W = 595 - 2 * M;   // content width

// Simplified Mina (head only) for the PDF, one expression per mood.
export function drawMinaPdf(p, cx, cy, r, mood) {
  const k = r / 50;
  p.ellipse(cx, cy + 6 * k, 56 * k, 54 * k, { fill: "#9a6b5b" });                // back hair
  p.ellipse(cx, cy, 46 * k, 42 * k, { fill: "#ffe3d3" });                        // face
  p.ellipse(cx, cy - 26 * k, 46 * k, 15 * k, { fill: "#9a6b5b" });               // fringe
  p.ellipse(cx, cy - 36 * k, 40 * k, 12 * k, { fill: C.lilac });                 // beret
  p.circle(cx, cy - 47 * k, 5 * k, { fill: C.lilac });
  p.ellipse(cx - 27 * k, cy + 10 * k, 8 * k, 5 * k, { fill: "#f7c2c8" });         // cheeks
  p.ellipse(cx + 27 * k, cy + 10 * k, 8 * k, 5 * k, { fill: "#f7c2c8" });
  const ey = cy + 2 * k;
  if (mood === "excellent") {
    for (const sx of [-1, 1]) p.quad(cx + sx * 24 * k - 8 * k, ey + 3 * k, cx + sx * 24 * k, ey - 10 * k, cx + sx * 24 * k + 8 * k, ey + 3 * k, { stroke: C.ink, lw: 3 * k });
  } else {
    for (const sx of [-1, 1]) {
      p.ellipse(cx + sx * 24 * k, ey, 6 * k, 7.5 * k, { fill: C.ink });
      p.circle(cx + sx * 24 * k - 2 * k, ey - 3 * k, 2.4 * k, { fill: C.white });
    }
    if (mood === "poor" || mood === "severe") {
      const lift = (mood === "severe" ? 8 : 5) * k;
      p.line(cx - 32 * k, ey - 12 * k, cx - 16 * k, ey - 12 * k - lift, { stroke: C.ink, lw: 2.4 * k, cap: 1 });
      p.line(cx + 16 * k, ey - 12 * k - lift, cx + 32 * k, ey - 12 * k, { stroke: C.ink, lw: 2.4 * k, cap: 1 });
    }
  }
  const my = cy + 22 * k;
  const smile = mood === "excellent" ? 14 : mood === "good" ? 9 : mood === "moderate" ? 4 : 5;
  p.quad(cx - 10 * k, my, cx, my + smile * k, cx + 10 * k, my, { stroke: C.ink, lw: 2.8 * k });
}

function pill(p, str, x, y, { fill, ink, size = 9.5 }) {
  const w = textWidth(str, size, true) + 18;
  p.rect(x, y, w, 20, { fill, r: 10 });
  p.text(str, x + 9, y + 13.5, { size, bold: true, color: ink });
  return w;
}

function chips(p, items, x, y, maxW, style) {
  let cx = x, cy = y;
  for (const it of items) {
    const w = textWidth(it, 9.5, true) + 18;
    if (cx > x && cx + w > x + maxW) { cx = x; cy += 26; }
    pill(p, it, cx, cy, style);
    cx += w + 6;
  }
  return cy + 26;
}

function footer(p, d, n, total) {
  p.line(M, 800, M + W, 800, { stroke: C.line, lw: 1 });
  const credit = d.poweredBy;
  const cw = p.text(credit, M, 818, { size: 9, bold: true, color: C.dim });
  p.link(M, 806, cw, 16, d.poweredUrl);
  p.text(d.pageLabel.replace("{n}", n).replace("{total}", total), M + W, 818, { size: 9, color: C.dim, align: "right" });
}

function sectionTitle(p, str, x, y) {
  p.text(str, x, y, { size: 13, bold: true });
  p.rect(x, y + 5, 26, 3, { fill: C.peach, r: 1.5 });
}

// d: see app.js buildReportData(). Returns the PDF bytes.
export function buildReport(d) {
  // ---------- page 1 ----------
  const p = new Page();
  p.rect(0, 0, 595, 132, { fill: C.peach });
  p.circle(520, 40, 46, { fill: "#f7b8a3" });
  p.circle(470, 108, 26, { fill: "#f7b8a3" });
  p.circle(88, 120, 18, { fill: "#f7b8a3" });
  p.text(d.title, M, 56, { size: 28, bold: true, color: C.white });
  p.text(d.sub, M, 76, { size: 11, color: C.white });
  p.text(`${d.dateLabel}: ${d.date}`, M + W, 76, { size: 11, color: C.white, align: "right" });
  pill(p, d.tag, M, 90, d.demo || d.partial ? { fill: C.butter, ink: C.butterInk } : { fill: C.mint, ink: C.mintInk });

  // score ring + overall
  const bc = bandColor(d.band);
  p.ring(110, 222, 52, d.score / 100, { bg: C.bg2, fg: bc, lw: 13 });
  p.text(String(d.score), 110, 232, { size: 34, bold: true, align: "center" });
  p.text("/100", 110, 248, { size: 10, color: C.dim, align: "center" });
  p.text(d.overallLabel + ":", 110, 292, { size: 10, color: C.dim, align: "center" });
  p.text(d.bandText, 110, 306, { size: 12, bold: true, align: "center" });
  p.text(`${d.skinTypeLabel}: ${d.skinType}`, 110, 322, { size: 10, color: C.dim, align: "center" });

  // Mina card
  p.rect(200, 162, W - 160, 150, { fill: C.lilacSoft, r: 22 });
  drawMinaPdf(p, 258, 236, 44, d.mood);
  p.text(d.minaName, 318, 196, { size: 14, bold: true, color: C.lilacInk });
  p.text(d.minaRole, 318, 210, { size: 9, color: C.lilacInk });
  p.paragraph(d.minaText, 318, 230, W - 160 - 130, { size: 10.5, lead: 1.4, maxLines: 6 });

  // metrics
  sectionTitle(p, d.metricsTitle, M, 350);
  const colW = (W - 26) / 2;
  d.metrics.forEach((m, i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const x = M + col * (colW + 26), y = 388 + row * 44;
    p.text(m.name, x, y, { size: 10.5, bold: true });
    p.text(m.value, x + colW, y, { size: 9.5, color: m.muted ? C.dim : C.dim, align: "right" });
    p.rect(x, y + 7, colW, 8, { fill: C.bg2, r: 4 });
    if (m.fill > 0) p.rect(x, y + 7, Math.max(8, (colW * m.fill) / 100), 8, { fill: bandColor(m.band), r: 4 });
    if (m.note) p.text(m.note, x, y + 25, { size: 8, color: "#a0672f" });
  });

  // strengths / concerns
  const by = 388 + 6 * 44 + 6;
  p.text(d.strengthsTitle, M, by, { size: 12, bold: true });
  chips(p, d.strengths, M, by + 10, colW, { fill: C.mintSoft, ink: "#2f7a62" });
  p.text(d.concernsTitle, M + colW + 26, by, { size: 12, bold: true });
  if (d.concerns.length) chips(p, d.concerns, M + colW + 26, by + 10, colW, { fill: C.peachSoft, ink: C.peachInk });
  else p.paragraph(d.noConcerns, M + colW + 26, by + 24, colW, { size: 10, color: C.dim });

  if (d.demo) p.text(d.demoNote, M, 784, { size: 9, bold: true, color: C.butterInk });
  footer(p, d, 1, 2);

  // ---------- page 2 ----------
  const q = new Page();
  q.rect(0, 0, 595, 70, { fill: C.peach });
  q.text(d.detailsTitle, M, 44, { size: 20, bold: true, color: C.white });
  q.text(d.tag, M + W, 44, { size: 10, bold: true, color: C.white, align: "right" });

  let y = 108;
  sectionTitle(q, d.tipsTitle, M, y);
  y += 26;
  for (const t of d.tips) {
    q.circle(M + 4, y - 3.5, 3, { fill: C.peach });
    const label = t.name + ": ";
    const lw = textWidth(label, 10.5, true);
    const lines = wrap(t.text, 10.5, false, W - 14 - lw);
    q.text(label, M + 14, y, { size: 10.5, bold: true });
    q.text(lines[0] || "", M + 14 + lw, y, { size: 10.5 });
    const rest = lines.slice(1).join(" ");
    y += 15;
    if (rest) y = q.paragraph(rest, M + 14, y, W - 14, { size: 10.5, lead: 1.4 });
    y += 8;
  }

  if (d.sun) {
    y += 12;
    const lines = d.sun.lines;
    const boxH = 100 + lines.length * 17;
    q.rect(M, y, W, boxH, { fill: C.bg2, r: 20 });
    q.circle(M + 52, y + 44, 17, { fill: C.butter });
    for (let a = 0; a < 8; a++) {
      const ang = (a * Math.PI) / 4;
      q.line(M + 52 + 23 * Math.cos(ang), y + 44 + 23 * Math.sin(ang), M + 52 + 29 * Math.cos(ang), y + 44 + 29 * Math.sin(ang), { stroke: C.butter, lw: 3, cap: 1 });
    }
    q.text(d.sun.title, M + 96, y + 38, { size: 14, bold: true });
    q.text(d.sun.summary, M + 96, y + 56, { size: 10.5, color: C.dim });
    let ly = y + 86;
    for (const l of lines) { q.paragraph(l, M + 24, ly, W - 48, { size: 10.5, bold: l === lines[lines.length - 1] }); ly += 17; }
    q.text(d.sun.note, M + 24, y + boxH - 14, { size: 8.5, color: C.dim });
    y += boxH + 20;
  }

  const dh = 70;
  q.rect(M, y, W, dh, { fill: C.lilacSoft, r: 16 });
  q.paragraph(d.disclaimer, M + 18, y + 24, W - 36, { size: 10, color: C.lilacInk, lead: 1.45, maxLines: 3 });
  q.text(d.noPhoto, M + 18, y + dh - 12, { size: 9, bold: true, color: C.lilacInk });
  y += dh + 24;
  q.text(d.contactLine, M, y, { size: 9.5, color: C.dim });
  footer(q, d, 2, 2);

  return buildPdf([p, q], { title: d.title, date: d.dateObj });
}

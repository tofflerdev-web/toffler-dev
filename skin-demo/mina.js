// toffler.dev skin demo - Mina, the chibi skin stylist. She is drawn here as plain data
// (tag + attributes) and turned into SVG elements with createElementNS, so the page needs
// no image files and no innerHTML. One face per score band; the lowest band stays gentle.

export const MOODS = ["excellent", "good", "moderate", "poor", "severe"];

const INK = "#3d3440", SKIN = "#ffe3d3", HAIR = "#9a6b5b", BERET = "#b9a7ee", OUTFIT = "#8fd3bd", ROSE = "#ee8f9c", BUTTER = "#f6d28b";

const n = (tag, attrs = {}, kids = []) => ({ tag, attrs, kids });
const star = (x, y, s, fill = BUTTER) => n("path", { d: `M${x} ${y - s} L${x + s * 0.3} ${y - s * 0.3} L${x + s} ${y} L${x + s * 0.3} ${y + s * 0.3} L${x} ${y + s} L${x - s * 0.3} ${y + s * 0.3} L${x - s} ${y} L${x - s * 0.3} ${y - s * 0.3} Z`, fill, class: "sparkle" });
const heart = (x, y, s, fill = ROSE) => n("path", { d: `M${x} ${y + s} C${x - s * 1.6} ${y - s * 0.2} ${x - s * 0.6} ${y - s * 1.2} ${x} ${y - s * 0.3} C${x + s * 0.6} ${y - s * 1.2} ${x + s * 1.6} ${y - s * 0.2} ${x} ${y + s} Z`, fill, class: "sparkle" });

// Eyes: happy arcs, round shiny eyes, or round eyes under soft worried brows.
function eyes(mood) {
  const L = 76, R = 124, Y = 104;
  if (mood === "excellent") {
    const arc = (x) => n("path", { d: `M${x - 10} ${Y + 3} Q${x} ${Y - 11} ${x + 10} ${Y + 3}`, fill: "none", stroke: INK, "stroke-width": 4.5, "stroke-linecap": "round" });
    return n("g", { class: "eyes" }, [arc(L), arc(R)]);
  }
  const eye = (x) => [
    n("ellipse", { cx: x, cy: Y, rx: 7.5, ry: mood === "severe" ? 10 : 9, fill: INK }),
    n("circle", { cx: x - 2.5, cy: Y - 3.5, r: 3, fill: "#fff" }),
    n("circle", { cx: x + 2.5, cy: Y + 3, r: 1.4, fill: "#fff" }),
  ];
  const kids = [...eye(L), ...eye(R)];
  if (mood === "poor" || mood === "severe") {
    const lift = mood === "severe" ? 9 : 6;
    kids.push(n("path", { d: `M${L - 10} ${Y - 11} L${L + 9} ${Y - 11 - lift}`, fill: "none", stroke: INK, "stroke-width": 3, "stroke-linecap": "round" }));
    kids.push(n("path", { d: `M${R - 9} ${Y - 11 - lift} L${R + 10} ${Y - 11}`, fill: "none", stroke: INK, "stroke-width": 3, "stroke-linecap": "round" }));
  }
  return n("g", { class: "eyes" }, kids);
}

function mouth(mood) {
  const line = (d) => n("path", { d, fill: "none", stroke: INK, "stroke-width": 3.5, "stroke-linecap": "round", "stroke-linejoin": "round" });
  if (mood === "excellent") return n("g", {}, [n("path", { d: "M86 122 Q100 144 114 122 Z", fill: "#c4566a", stroke: INK, "stroke-width": 3, "stroke-linejoin": "round" }), n("path", { d: "M93 132 Q100 138 107 132 Q100 128 93 132 Z", fill: ROSE })]);
  if (mood === "good") return line("M88 123 Q100 137 112 123");
  if (mood === "moderate") return line("M91 125 Q100 131 109 125");
  if (mood === "poor") return line("M93 127 Q100 133 107 127"); // small, kind smile
  return line("M94 127 Q100 131 106 127"); // severe: calm and caring, never alarmed
}

function extras(mood) {
  if (mood === "excellent") return [star(34, 56, 11), star(168, 48, 9), star(160, 20, 6, ROSE), star(26, 108, 6, ROSE)];
  if (mood === "good") return [heart(166, 52, 8), star(34, 58, 7)];
  const jar = (x, y) => n("g", { class: "jar" }, [
    n("rect", { x, y: y + 8, width: 32, height: 24, rx: 7, fill: "#fff", stroke: BERET, "stroke-width": 3 }),
    n("rect", { x: x - 2, y, width: 36, height: 12, rx: 5, fill: BERET }),
    n("path", { d: `M${x + 16} ${y + 26} C${x + 6} ${y + 20} ${x + 9} ${y + 14} ${x + 16} ${y + 19} C${x + 23} ${y + 14} ${x + 26} ${y + 20} ${x + 16} ${y + 26} Z`, fill: ROSE }),
  ]);
  if (mood === "moderate") return [jar(142, 150)];
  return [jar(142, 150), heart(40, 56, 8)];
}

// The whole figure, viewBox 0 0 200 200.
export function minaSpec(mood) {
  const m = MOODS.includes(mood) ? mood : "good";
  return {
    viewBox: "0 0 200 200",
    mood: m,
    nodes: [
      n("path", { d: "M38 104 C38 40 162 40 162 104 L162 148 C162 168 146 172 138 160 L138 112 L62 112 L62 160 C54 172 38 168 38 148 Z", fill: HAIR }),
      n("path", { d: "M58 200 C58 168 80 158 100 158 C120 158 142 168 142 200 Z", fill: OUTFIT }),
      n("path", { d: "M86 159 L100 178 L114 159 Z", fill: "#fff" }),
      n("rect", { x: 92, y: 146, width: 16, height: 16, rx: 6, fill: SKIN }),
      n("ellipse", { cx: 100, cy: 102, rx: 58, ry: 52, fill: SKIN }),
      n("path", { d: "M44 98 C44 54 156 54 156 98 C146 84 128 76 112 80 C104 72 90 72 84 80 C70 76 52 84 44 98 Z", fill: HAIR }),
      n("ellipse", { cx: 100, cy: 60, rx: 48, ry: 16, fill: BERET }),
      n("circle", { cx: 100, cy: 45, r: 6, fill: BERET }),
      n("ellipse", { cx: 66, cy: 114, rx: 10, ry: 6.5, fill: ROSE, opacity: 0.5 }),
      n("ellipse", { cx: 134, cy: 114, rx: 10, ry: 6.5, fill: ROSE, opacity: 0.5 }),
      eyes(m),
      mouth(m),
      ...extras(m),
    ],
  };
}

const NS = "http://www.w3.org/2000/svg";
function build(doc, node) {
  const e = doc.createElementNS(NS, node.tag);
  for (const [k, v] of Object.entries(node.attrs)) e.setAttribute(k, String(v));
  for (const k of node.kids) e.append(build(doc, k));
  return e;
}

// Fill (or replace the content of) an <svg> element with Mina in the given mood.
export function drawMina(doc, svg, mood) {
  const spec = minaSpec(mood);
  svg.setAttribute("viewBox", spec.viewBox);
  svg.dataset.mood = spec.mood;
  svg.replaceChildren(...spec.nodes.map((nd) => build(doc, nd)));
}

// Score -> mood, same boundaries as band() in scanner.js (guide 5.1).
export function moodFor(score) {
  if (score >= 90) return "excellent";
  if (score >= 75) return "good";
  if (score >= 50) return "moderate";
  if (score >= 25) return "poor";
  return "severe";
}

// Best and weakest readable metric ids, for her bubble text.
export function highlights(analysis, METRICS, confidenceLevel) {
  const usable = METRICS
    .map((id) => ({ id, ...analysis.metrics[id] }))
    .filter((x) => confidenceLevel(x.confidence) !== "verylow")
    .sort((a, b) => a.score - b.score);
  return { weak: usable[0] ? usable[0].id : null, best: usable.length ? usable[usable.length - 1].id : null };
}

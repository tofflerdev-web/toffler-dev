// The photo-quality gate: a report the engine could hardly read is never shown as a finished one.
import test from "node:test";
import assert from "node:assert/strict";
import { METRICS, photoVerdict, skinTypeClear } from "../scanner.js";

const data = (unread, unsure, q = {}, extra = {}) => ({
  analysis: { cosmeticSkinType: "normal", metrics: Object.fromEntries(METRICS.map((id, i) => [id, { score: 60, label: "x", confidence: i < unread ? 0.3 : i < unread + unsure ? 0.5 : 0.9 }])), ...extra },
  engineMeta: { imageQuality: q },
});

test("limits: 2 unreadable or 5 weak pass, 3 unreadable or 6 weak ask for a new photo", () => {
  for (const [u, w, ok] of [[0, 2, true], [2, 0, true], [3, 0, false], [0, 5, true], [0, 6, false], [2, 4, false], [5, 7, false]])
    assert.equal(photoVerdict(data(u, w)).ok, ok, `${u}+${w}`);
});

test("the tip follows the engine's own photo numbers", () => {
  const tip = (q) => photoVerdict(data(5, 7, q)).tip;
  assert.equal(tip({ faceWidthPx: 799, exposure: 0.55 }), "closer");
  assert.equal(tip({ faceWidthPx: 800, exposure: 0.55 }), "sharp");
  assert.equal(tip({ faceWidthPx: 500, exposure: 0.4 }), "dark");
  assert.equal(tip({ exposure: 0.7 }), "bright");
  assert.equal(tip({ exposure: 0.55, clippedSkinFraction: 0.06 }), "bright");
  assert.equal(tip({ underEyeObstructed: true, exposure: 0.4 }), "glasses");
  assert.equal(tip({}), "sharp");
  assert.equal(tip({ faceWidthPx: null, exposure: null, clippedSkinFraction: null }), "sharp");
});

test("dry skin with a usable oily reading is 'not clear'", () => {
  const a = (type, label, confidence) => { const d = data(0, 0).analysis; d.cosmeticSkinType = type; d.metrics.oiliness = { score: 46, label, confidence }; return skinTypeClear(d); };
  assert.equal(a("dry", "very oily", 0.9), false);
  assert.equal(a("dry", "oily", 0.5), false);
  assert.equal(a("dry", "slightly oily", 0.9), true);
  assert.equal(a("dry", "very oily", 0.3), true);
  assert.equal(a("oily", "very oily", 0.9), true);
});

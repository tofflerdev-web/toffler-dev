// FAKE scan results for the demo. Every response copies the real ScanSkin AI v2 shape
// (Partner API Guide v2.0, sections 5, 6.1, 6.4 and 9.3) for a call made with
// options { include_confidence: true, include_text: false }.
// Nothing here describes a real person.

const m = (score, label, confidence) => ({ score, label, notes: label, confidence });

export const PROFILES = {
  balanced: {
    overallHealthScore: 84,
    cosmeticSkinType: "normal",
    metrics: {
      texture: m(86, "smooth", 0.92), pores: m(80, "minimal", 0.9), redness: m(95, "none", 0.94),
      oiliness: m(82, "balanced", 0.86), fineLines: m(88, "none", 0.91), firmness: m(84, "good", 0.88),
      pigmentation: m(79, "slightly uneven", 0.87), hydration: m(76, "adequately hydrated", 0.85),
      radiance: m(81, "luminous", 0.89), aging: m(87, "no signs", 0.9),
      darkCircles: m(72, "mild", 0.86), darkSpots: m(90, "none", 0.93),
    },
    imageQuality: { sharpness: 41.2, qualityConfidence: 0.9, exposure: 0.58, clippedSkinFraction: 0.0, faceWidthPx: 1180, underEyeObstructed: false },
  },
  oily: {
    overallHealthScore: 68,
    cosmeticSkinType: "combination",
    metrics: {
      texture: m(66, "moderate", 0.88), pores: m(52, "enlarged", 0.87), redness: m(78, "mild", 0.84),
      oiliness: m(44, "oily", 0.83), fineLines: m(85, "minimal", 0.9), firmness: m(77, "good", 0.86),
      pigmentation: m(70, "slightly uneven", 0.85), hydration: m(63, "slightly dehydrated", 0.82),
      radiance: m(64, "moderate", 0.84), aging: m(80, "early signs", 0.87),
      darkCircles: m(68, "mild", 0.85), darkSpots: m(71, "minimal", 0.86),
    },
    imageQuality: { sharpness: 34.9, qualityConfidence: 0.84, exposure: 0.6, clippedSkinFraction: 0.01, faceWidthPx: 1020, underEyeObstructed: false },
  },
  mature: {
    overallHealthScore: 61,
    cosmeticSkinType: "dry",
    metrics: {
      texture: m(62, "moderate", 0.88), pores: m(74, "slightly enlarged", 0.86), redness: m(81, "mild", 0.87),
      oiliness: m(88, "balanced", 0.85), fineLines: m(46, "moderate", 0.9), firmness: m(55, "fair", 0.86),
      pigmentation: m(58, "uneven", 0.84), hydration: m(48, "dehydrated", 0.85),
      radiance: m(57, "dull", 0.83), aging: m(52, "moderate signs", 0.88),
      darkCircles: m(63, "moderate", 0.84), darkSpots: m(60, "moderate", 0.85),
    },
    imageQuality: { sharpness: 38.1, qualityConfidence: 0.86, exposure: 0.55, clippedSkinFraction: 0.0, faceWidthPx: 1300, underEyeObstructed: false },
  },
  // Glasses over the under-eye zone + a soft photo: low confidence, as in guide section 6.1.
  glasses: {
    overallHealthScore: 73,
    cosmeticSkinType: "sensitive",
    metrics: {
      texture: m(74, "moderate", 0.62), pores: m(70, "slightly enlarged", 0.6), redness: m(58, "moderate", 0.58),
      oiliness: m(80, "balanced", 0.66), fineLines: m(82, "minimal", 0.64), firmness: m(78, "good", 0.7),
      pigmentation: m(72, "slightly uneven", 0.61), hydration: m(69, "slightly dehydrated", 0.63),
      radiance: m(71, "moderate", 0.66), aging: m(79, "early signs", 0.68),
      darkCircles: { score: 60, label: "moderate", notes: "moderate", confidence: 0.3, note: "under-eye obstructed (glasses?) - neutral score, low confidence" },
      darkSpots: m(84, "minimal", 0.67),
    },
    imageQuality: { sharpness: 22.4, qualityConfidence: 0.63, exposure: 0.52, clippedSkinFraction: 0.04, faceWidthPx: 860, underEyeObstructed: true },
  },
};

// HTTP 400 bodies, worded like guide sections 4.2 and 9.3.
export const REJECTION_BODIES = {
  noface: ["No face detected. Use a clear, front-facing photo with the whole face visible."],
  dark: ["Photo is too dark to analyse. Retake in even, brighter light."],
  bright: ["Photo is overexposed. Avoid direct flash or strong light."],
  blurry: ["Photo is too blurry. Hold the camera steady and ensure the face is in focus."],
};

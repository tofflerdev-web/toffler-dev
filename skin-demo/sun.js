// toffler.dev skin demo - "Sun & SPF" helper. Pure maths, no network and no location.
// The visitor picks a Fitzpatrick phototype and today's UV level (from their weather app);
// we turn that into cosmetic sun-care advice. It is an ESTIMATE, never medical advice.
// (Phototype is NOT the scan's cosmetic skin type: dry/oily/etc. describes the surface,
// phototype describes how the skin reacts to sun.)

export const PHOTOTYPES = ["I", "II", "III", "IV", "V", "VI"];
export const DEFAULT_PHOTOTYPE = "III";

// Typical minimal erythema dose per phototype, in J/m2 (published ranges, rounded).
export const MED = { I: 200, II: 250, III: 350, IV: 450, V: 600, VI: 900 };

// Representative UV index for each level the visitor can pick.
export const UV_LEVELS = { low: 2, moderate: 4, high: 7, veryhigh: 9 };
export const DEFAULT_UV = "moderate";
export const SPF_OPTIONS = [0, 15, 30, 50];

// Erythemal dose rate: 1 UV index = 0.025 W/m2 = 1.5 J/m2 per minute.
const J_PER_MIN_PER_UVI = 1.5;
// Real-life sunscreen is applied thinly: credit only half of the label factor.
const REAL_WORLD = 0.5;
const CAP_MIN = 240; // above 4 hours we just say "no limit"

export function burnMinutes(type, level, spf = 0) {
  const med = MED[type];
  const uvi = UV_LEVELS[level];
  if (!med || !uvi) return null;
  let min = med / (uvi * J_PER_MIN_PER_UVI);
  if (spf > 0) min *= Math.max(1, spf * REAL_WORLD);
  if (min >= CAP_MIN) return { minutes: null, unlimited: true };
  return { minutes: Math.max(5, Math.round(min / 5) * 5), unlimited: false };
}

// Daily face SPF suggestion: higher for fair types and for strong UV.
export function recommendedSpf(type, level) {
  const i = PHOTOTYPES.indexOf(type);
  const uvi = UV_LEVELS[level];
  if (i < 0 || !uvi) return 30;
  if (uvi >= 6) return 50;
  if (uvi < 3) return i <= 1 ? 30 : 15;
  return i <= 1 ? 50 : 30;
}

export function sunAdvice(type, level, spf) {
  return {
    type, level, spf,
    uvi: UV_LEVELS[level],
    unprotected: burnMinutes(type, level, 0),
    protectedFor: burnMinutes(type, level, spf),
    recommended: recommendedSpf(type, level),
  };
}

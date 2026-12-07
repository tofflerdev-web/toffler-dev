// toffler.dev skin demo - every word the page shows, in Italian and English.
// Rule: both languages must have exactly the same keys (checked by test/scanner.test.js).

export const LANGS = ["it", "en"];

export const STRINGS = {
  it: {
    title: "Analisi della pelle con AI",
    simBadge: "ANTEPRIMA",
    simNote: "Anteprima: stiamo collegando il motore AI. I risultati mostrati sono esempi e la foto non lascia il tuo dispositivo.",
    langLabel: "Lingua",
    introLead: "Scatta una foto del viso e ricevi in pochi secondi una lettura cosmetica della tua pelle: 12 parametri, il tipo di pelle e consigli pratici.",
    introPoint1: "Funziona dal telefono o dal computer",
    introPoint2: "Nessun account, nessuna registrazione",
    introPoint3: "La foto resta sul tuo dispositivo",
    start: "Inizia",
    consentTitle: "Prima di iniziare",
    consentText: "Per analizzare la pelle serve una foto del tuo viso. In questa demo la foto viene letta solo dal tuo browser e cancellata quando chiudi la pagina.",
    consentAge: "Ho almeno 18 anni",
    consentAgree: "Ho letto e accetto i termini del servizio",
    readTerms: "Leggi i termini",
    continue: "Continua",
    back: "Indietro",
    captureTitle: "Scatta o carica una foto",
    captureTips: "Viso frontale e ben visibile, luce morbida e uniforme, niente occhiali, trucco o filtri.",
    openCamera: "Apri la fotocamera",
    snapPhoto: "Scatta la foto",
    uploadPhoto: "Carica una foto",
    cameraError: "Non riesco ad aprire la fotocamera. Puoi caricare una foto dalla galleria.",
    fileError: "Questo file non è un'immagine valida (JPEG, PNG o WebP).",
    analysingTitle: "Sto analizzando la tua pelle...",
    step1: "Trovo il viso",
    step2: "Misuro texture e pori",
    step3: "Leggo tono e idratazione",
    step4: "Preparo i risultati",
    resultsTitle: "I tuoi risultati",
    overall: "Punteggio complessivo",
    skinType: "Tipo di pelle",
    yourMetrics: "I 12 parametri",
    lowConfidence: "lettura incerta",
    notAssessed: "non valutabile",
    concerns: "Da curare",
    strengths: "Punti di forza",
    tips: "Consigli per la tua routine",
    noConcerns: "Nessun punto critico: continua così!",
    disclaimer: "Analisi solo a scopo cosmetico: non è una diagnosi medica. Per dubbi sulla pelle rivolgiti a un dermatologo.",
    startChat: "Avvia la chat",
    scanAgain: "Nuova scansione",
    deletePhoto: "Cancella la mia foto",
    photoDeleted: "Foto cancellata.",
    contact: "Contatta Toffler",
    errorTitle: "Non riesco a leggere questa foto",
    retake: "Riprova",
    chatTitle: "Assistente pelle",
    chatSimNote: "Assistente simulato: risposte preparate dai tuoi risultati.",
    chatHello: "Ciao! Ho letto i tuoi risultati. Cosa vuoi sapere?",
    chatClose: "Chiudi la chat",
    qScore: "Cosa significa il mio punteggio?",
    qConcern: "Qual è il mio punto più debole?",
    qStrength: "Cosa va bene?",
    qRoutine: "Da dove comincio?",
    qMedical: "È una diagnosi medica?",
    aScore: "Il tuo punteggio è {score} su 100: {band}. Si basa su 12 parametri della pelle letti dalla foto.",
    aConcern: "Il parametro più basso è {metric} ({score}/100, {label}). {tip}",
    aConcernNone: "Non vedo punti critici: tutti i parametri sono buoni.",
    aStrength: "Il tuo punto migliore è {metric}: {score}/100 ({label}).",
    aRoutine: "Comincia da qui: {tip}",
    aMedical: "No. È una lettura cosmetica a scopo informativo. Per qualsiasi dubbio sulla salute della pelle rivolgiti a un dermatologo.",
    termsTitle: "Termini del servizio (demo)",
    terms1: "Questa pagina è una dimostrazione tecnica di toffler.dev. I risultati sono simulati e non descrivono la tua pelle.",
    terms2: "In questa demo la foto viene elaborata solo nel tuo browser: non viene inviata né salvata da nessuna parte. Si cancella quando premi \"Cancella la mia foto\" o chiudi la pagina.",
    terms3: "L'analisi è solo cosmetica e non sostituisce il parere di un medico o di un dermatologo.",
    terms4: "Il servizio è riservato ai maggiori di 18 anni.",
    terms5: "Nella versione reale la foto sarà analizzata da un fornitore esterno: prima di allora queste condizioni saranno aggiornate e ti verrà chiesto un nuovo consenso.",
    termsPrivacy: "Informativa privacy",
    close: "Chiudi",
    footerHome: "Torna a toffler.dev",
    errGeneric: "Qualcosa è andato storto. Riprova tra qualche secondo.",
  },
  en: {
    title: "AI skin analysis",
    simBadge: "PREVIEW",
    simNote: "Preview: the AI engine is being connected. The results shown are examples and your photo never leaves your device.",
    langLabel: "Language",
    introLead: "Take a photo of your face and get a cosmetic reading of your skin in seconds: 12 metrics, your skin type and practical tips.",
    introPoint1: "Works on phone or computer",
    introPoint2: "No account, no sign-up",
    introPoint3: "Your photo stays on your device",
    start: "Start",
    consentTitle: "Before we start",
    consentText: "To analyse your skin we need a photo of your face. In this demo the photo is read only by your browser and deleted when you close the page.",
    consentAge: "I am 18 or older",
    consentAgree: "I have read and accept the terms of service",
    readTerms: "Read the terms",
    continue: "Continue",
    back: "Back",
    captureTitle: "Snap or upload a photo",
    captureTips: "Face front-on and fully visible, soft even light, no glasses, makeup or filters.",
    openCamera: "Open camera",
    snapPhoto: "Snap photo",
    uploadPhoto: "Upload a photo",
    cameraError: "I can't open the camera. You can upload a photo from your gallery instead.",
    fileError: "This file is not a valid image (JPEG, PNG or WebP).",
    analysingTitle: "Analysing your skin...",
    step1: "Finding your face",
    step2: "Measuring texture and pores",
    step3: "Reading tone and hydration",
    step4: "Preparing your results",
    resultsTitle: "Your results",
    overall: "Overall score",
    skinType: "Skin type",
    yourMetrics: "The 12 metrics",
    lowConfidence: "uncertain reading",
    notAssessed: "could not assess",
    concerns: "Needs care",
    strengths: "Strengths",
    tips: "Tips for your routine",
    noConcerns: "No weak spots: keep it up!",
    disclaimer: "Cosmetic analysis only: this is not a medical diagnosis. For any skin concern, see a dermatologist.",
    startChat: "Start chat",
    scanAgain: "New scan",
    deletePhoto: "Delete my photo",
    photoDeleted: "Photo deleted.",
    contact: "Contact Toffler",
    errorTitle: "I can't read this photo",
    retake: "Try again",
    chatTitle: "Skin assistant",
    chatSimNote: "Simulated assistant: answers are built from your results.",
    chatHello: "Hi! I've read your results. What would you like to know?",
    chatClose: "Close chat",
    qScore: "What does my score mean?",
    qConcern: "What's my weakest point?",
    qStrength: "What's going well?",
    qRoutine: "Where do I start?",
    qMedical: "Is this a medical diagnosis?",
    aScore: "Your score is {score} out of 100: {band}. It's based on 12 skin metrics read from your photo.",
    aConcern: "Your lowest metric is {metric} ({score}/100, {label}). {tip}",
    aConcernNone: "I don't see any weak spots: all your metrics are good.",
    aStrength: "Your best metric is {metric}: {score}/100 ({label}).",
    aRoutine: "Start here: {tip}",
    aMedical: "No. It's a cosmetic reading for information only. For any concern about your skin's health, see a dermatologist.",
    termsTitle: "Terms of service (demo)",
    terms1: "This page is a technical demonstration by toffler.dev. Results are simulated and do not describe your skin.",
    terms2: "In this demo your photo is processed only in your browser: it is never sent or saved anywhere. It is deleted when you press \"Delete my photo\" or close the page.",
    terms3: "The analysis is cosmetic only and does not replace the advice of a doctor or dermatologist.",
    terms4: "The service is for people aged 18 or over.",
    terms5: "In the real version the photo will be analysed by an external provider: before that, these terms will be updated and you will be asked for consent again.",
    termsPrivacy: "Privacy notice",
    close: "Close",
    footerHome: "Back to toffler.dev",
    errGeneric: "Something went wrong. Please try again in a few seconds.",
  },
};

// Metric names, in the order the API's metric_panels use.
export const METRIC_NAMES = {
  it: {
    texture: "Texture", pores: "Pori", redness: "Rossori", oiliness: "Lucidità",
    fineLines: "Linee sottili", firmness: "Compattezza", pigmentation: "Uniformità del tono",
    hydration: "Idratazione", radiance: "Luminosità", aging: "Segni del tempo",
    darkCircles: "Occhiaie", darkSpots: "Macchie",
  },
  en: {
    texture: "Texture", pores: "Pores", redness: "Redness", oiliness: "Oiliness",
    fineLines: "Fine lines", firmness: "Firmness", pigmentation: "Tone evenness",
    hydration: "Hydration", radiance: "Radiance", aging: "Signs of ageing",
    darkCircles: "Dark circles", darkSpots: "Dark spots",
  },
};

// The API returns labels in English. Italian translations of every label it can send.
export const LABEL_IT = {
  "smooth": "liscia", "moderate": "moderata", "rough": "ruvida",
  "minimal": "minimi", "slightly enlarged": "leggermente dilatati", "enlarged": "dilatati",
  "significantly enlarged": "molto dilatati",
  "none": "assenti", "mild": "lievi", "significant": "evidenti",
  "balanced": "equilibrata", "slightly oily": "leggermente grassa", "oily": "grassa", "very oily": "molto grassa",
  "pronounced": "marcate",
  "excellent": "ottima", "good": "buona", "fair": "discreta", "poor": "scarsa",
  "even": "uniforme", "slightly uneven": "leggermente irregolare", "uneven": "irregolare",
  "significantly uneven": "molto irregolare",
  "well hydrated": "ben idratata", "adequately hydrated": "idratata", "slightly dehydrated": "leggermente disidratata",
  "dehydrated": "disidratata",
  "luminous": "luminosa", "dull": "spenta", "very dull": "molto spenta",
  "no signs": "nessun segno", "early signs": "primi segni", "moderate signs": "segni moderati",
  "advanced signs": "segni evidenti",
  "severe": "marcate",
};

// Italian adjectives agree with the noun, so a few labels change per metric.
export const LABEL_IT_BY_METRIC = {
  redness: { moderate: "moderati" },
  fineLines: { minimal: "minime", moderate: "moderate" },
  darkCircles: { moderate: "moderate", mild: "lievi" },
  darkSpots: { minimal: "minime", moderate: "moderate" },
  firmness: { excellent: "ottima" },
};

export function labelText(metric, label, lang) {
  if (lang !== "it") return label;
  const per = LABEL_IT_BY_METRIC[metric];
  if (per && per[label]) return per[label];
  return LABEL_IT[label] || label;
}

export const SKIN_TYPES = {
  it: { normal: "normale", dry: "secca", oily: "grassa", combination: "mista", sensitive: "sensibile" },
  en: { normal: "normal", dry: "dry", oily: "oily", combination: "combination", sensitive: "sensitive" },
};

export const BANDS = {
  it: { excellent: "eccellente", good: "buono", moderate: "nella media", poor: "da migliorare", severe: "da far vedere a un professionista" },
  en: { excellent: "excellent", good: "good", moderate: "average", poor: "needs work", severe: "worth showing a professional" },
};

// Our own routine tips (we call the API with include_text:false and write the copy ourselves).
export const TIPS = {
  it: {
    texture: "Un esfoliante delicato una o due volte a settimana aiuta a rendere la pelle più liscia.",
    pores: "Detergi bene la sera e prova un prodotto con niacinamide per affinare i pori.",
    redness: "Scegli prodotti senza profumo e lenitivi, ad esempio con centella o pantenolo.",
    oiliness: "Usa una crema leggera in gel e un detergente delicato: non sgrassare troppo la pelle.",
    fineLines: "Idratazione costante e protezione solare ogni giorno sono il primo passo contro le linee sottili.",
    firmness: "Massaggi delicati durante la skincare e una protezione solare quotidiana aiutano la compattezza.",
    pigmentation: "La protezione solare SPF 50 ogni giorno è la base per un tono più uniforme.",
    hydration: "Aggiungi un siero idratante (ad esempio acido ialuronico) e bevi a sufficienza.",
    radiance: "Idratazione e un'esfoliazione leggera ridanno luminosità alla pelle.",
    aging: "Protezione solare quotidiana, idratazione e sonno regolare sono gli alleati migliori.",
    darkCircles: "Dormi a sufficienza e prova un contorno occhi rinfrescante al mattino.",
    darkSpots: "Protezione solare ogni giorno e un siero illuminante aiutano a schiarire le macchie.",
  },
  en: {
    texture: "A gentle exfoliant once or twice a week helps smooth your skin.",
    pores: "Cleanse well in the evening and try a niacinamide product to refine pores.",
    redness: "Pick fragrance-free, soothing products, for example with centella or panthenol.",
    oiliness: "Use a light gel moisturiser and a gentle cleanser: don't strip your skin.",
    fineLines: "Steady hydration and daily sunscreen are the first step against fine lines.",
    firmness: "Gentle massage during your routine and daily sunscreen support firmness.",
    pigmentation: "Daily SPF 50 sunscreen is the basis for a more even tone.",
    hydration: "Add a hydrating serum (for example hyaluronic acid) and drink enough water.",
    radiance: "Hydration and light exfoliation bring back your skin's glow.",
    aging: "Daily sunscreen, hydration and regular sleep are your best allies.",
    darkCircles: "Get enough sleep and try a cooling eye cream in the morning.",
    darkSpots: "Daily sunscreen and a brightening serum help fade dark spots.",
  },
};

// Photo rejections (API HTTP 400, see scanner.js rejectionReason).
export const REJECTIONS = {
  it: {
    noface: "Non trovo un viso. Usa una foto frontale con tutto il viso visibile.",
    dark: "La foto è troppo scura. Riprova con una luce più chiara e uniforme.",
    bright: "La foto è troppo esposta. Evita il flash e le luci troppo forti.",
    blurry: "La foto è mossa. Tieni fermo il telefono e metti a fuoco il viso.",
    generic: "La foto non è adatta all'analisi. Riprova con una foto frontale e ben illuminata.",
  },
  en: {
    noface: "I can't find a face. Use a front-facing photo with your whole face visible.",
    dark: "The photo is too dark. Retake it in even, brighter light.",
    bright: "The photo is overexposed. Avoid direct flash or strong light.",
    blurry: "The photo is blurry. Hold the camera steady and keep your face in focus.",
    generic: "This photo can't be analysed. Try a front-facing, well-lit photo.",
  },
};

// Fill "{name}" placeholders.
export function fill(text, vars) {
  return text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

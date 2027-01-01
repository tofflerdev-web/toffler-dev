// Writes it/portfolio.html from portfolio/index.html. Run: node tools/seo/build_portfolio_it.mjs
// Every visible text must be in IT (translated) or KEEP (same in both), otherwise the build stops.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
const root = new URL("../../", import.meta.url);

export const KEEP = new Set(["toffler", ".dev", "2", "IT · EN", "petale.example", "casaaurora.example", "Pastel Commerce", "Olympus Stay", "Bordeaux",
  "#8e2348", "#1f6b73", "#5b4bb7", "B&amp;B", "Italiano", "Privacy", "© 2026 toffler.dev ·", "toffler.dev", "Siti web e assistenti AI a Lecce", "·"]);
export const IT = {
  "Website templates for small businesses — toffler.dev": "Siti web per B&amp;B e negozi online — toffler.dev",
  "Two ready-made websites for small businesses: a pastel online shop and an image-led B&amp;B site. Scroll the live previews, then we make one yours.":
    "Siti web per piccole attività, a Lecce e in tutta Italia: un negozio online e un sito per B&amp;B e affittacamere. Guarda le anteprime e scegli il tuo.",
  "Two ready-made websites for small businesses: a pastel online shop and an image-led B&amp;B site.":
    "Siti web pronti da personalizzare per piccole attività: un negozio online e un sito per B&amp;B e affittacamere.",
  "Sections": "Sezioni", "For shops": "Per i negozi", "For stays": "Per i B&amp;B", "Compare": "Confronto", "Process": "Come funziona",
  "Start a project": "Inizia un progetto", "Website templates": "Siti web per piccole attività",
  "Small business.": "Siti web per B&amp;B e negozi.", "Big first impression.": "Belli da subito.",
  "Two ready-made websites, one for shops that sell online and one for stays that take bookings. Pick the one that fits, and we make it yours.":
    "Due siti già pronti: uno per i negozi che vendono online, uno per le strutture che ricevono prenotazioni. Scegli quello giusto e lo adattiamo alla tua attività.",
  "See the templates": "Guarda i modelli", "Talk to us": "Scrivici",
  "templates, each with live-scrolling demos": "modelli, ognuno con un'anteprima da scorrere", "both built in": "entrambe le lingue incluse",
  "Phone first": "Pensati per il telefono", "checked at 390 px": "verificati a 390 px",
  "Storefront template: pastel hero with product still life": "Modello per negozio: apertura in tinte pastello con composizione di prodotti",
  "Stay template: full-bleed terrace hero with availability bar": "Modello per B&amp;B: terrazza a tutto schermo con barra delle disponibilità",
  "Shop": "Negozio", "Stay": "B&amp;B",
  "For shops that sell online": "Per i negozi che vendono online",
  "A calm storefront for small shops. Clear prices, honest offers, and one amount that appears everywhere, from the product page to the payment.":
    "Un negozio online semplice e curato per piccole attività. Prezzi chiari, offerte oneste e un solo importo ovunque, dalla pagina del prodotto al pagamento.",
  "Beauty": "Bellezza", "Wellness": "Benessere", "Small catalogues": "Piccoli cataloghi", "Gift shops": "Articoli da regalo",
  "Offers that explain themselves": "Offerte che si capiscono subito",
  "Offer badges, struck-through prices, a \"you save\" chip and a combo band.": "Etichette di offerta, prezzi barrati, risparmio in evidenza e una fascia per le combinazioni.",
  "One price, everywhere": "Un solo prezzo, ovunque",
  "The cart total is designed to match the amount sent to the payment provider.": "Il totale del carrello è pensato per coincidere con l'importo inviato al servizio di pagamento.",
  "Built for thumbs": "Comodo da usare col pollice",
  "Two-column cards at phone width, 44 px targets, no sideways scroll.": "Schede su due colonne sul telefono, pulsanti da 44 px, nessuno scorrimento laterale.",
  "Readable by everyone": "Leggibile per tutti",
  "Text contrast meets WCAG AA, with visible focus and reduced-motion support.": "Contrasto del testo conforme a WCAG AA, focus visibile e supporto per le animazioni ridotte.",
  "Ready for a real back-end": "Pronto per un gestionale vero",
  "Pairs with orders, payments and an admin panel. Tested on a live online shop.": "Si collega a ordini, pagamenti e pannello di gestione. Provato su un negozio online reale.",
  "Scrollable preview of the Pastel Commerce storefront, desktop": "Anteprima scorrevole del negozio Pastel Commerce su computer",
  "Pastel Commerce storefront, full page on desktop": "Negozio Pastel Commerce, pagina intera su computer",
  "Scrollable preview of the storefront on a phone": "Anteprima scorrevole del negozio su telefono",
  "Pastel Commerce storefront, full page on a phone": "Negozio Pastel Commerce, pagina intera su telefono",
  "Scroll inside the frames to read the full page": "Scorri dentro le cornici per vedere la pagina intera",
  "One token, three brands": "Un colore, tre marchi",
  "The accent is a single colour token. Change it and buttons, links, badges and the announcement bar follow.":
    "Il colore principale si cambia in un solo punto: pulsanti, link, etichette e barra degli annunci si adeguano.",
  "Storefront in the selected accent colour": "Negozio nel colore selezionato", "Accent colour presets": "Colori disponibili", "Lagoon": "Laguna", "Iris": "Iris",
  "Scrollable preview of the Stay template, desktop": "Anteprima scorrevole del modello per B&amp;B su computer",
  "Stay template, full page on desktop": "Modello per B&amp;B, pagina intera su computer",
  "Scrollable preview of the Stay template on a phone": "Anteprima scorrevole del modello per B&amp;B su telefono",
  "Stay template, full page on a phone": "Modello per B&amp;B, pagina intera su telefono",
  "Made to be photographed": "Le foto al centro",
  "Big images carry the page. The gallery lets guests flip through rooms, and the offer band puts one clear package in front of them.":
    "Le immagini grandi guidano la pagina. Gli ospiti sfogliano le camere nella galleria e trovano un'offerta chiara in evidenza.",
  "Room gallery with amenities list": "Galleria delle camere con elenco dei servizi", "Offer band with price and booking button": "Fascia dell'offerta con prezzo e pulsante di prenotazione",
  "Room gallery with a short, honest amenities list": "Galleria delle camere con un elenco dei servizi breve e onesto",
  "Offer band with price, inclusions and a booking button": "Fascia dell'offerta con prezzo, servizi inclusi e pulsante per prenotare",
  "For stays that take bookings": "Per B&amp;B e affittacamere",
  "A quiet, image-led website for a B&amp;B or guesthouse. Guests pick their dates and finish the reservation on Booking.com, so you keep one calendar and one set of rules.":
    "Un sito elegante, guidato dalle immagini, per B&amp;B e affittacamere. Gli ospiti scelgono le date e completano la prenotazione su Booking.com, così gestisci un solo calendario e un solo regolamento.",
  "Guesthouses": "Affittacamere", "Small hotels": "Piccoli hotel", "Holiday homes": "Case vacanza",
  "Availability bar in the hero": "Disponibilità subito in evidenza", "Dates and guests go straight to your Booking.com page.": "Date e numero di ospiti passano direttamente alla tua pagina Booking.com.",
  "Italian and English": "Italiano e inglese", "A built-in language switch instead of machine translation.": "Cambio lingua integrato, senza traduzioni automatiche.",
  "Everything a guest asks": "Tutto quello che un ospite chiede", "Rooms, amenities, breakfast, terrace, how to get there, in one scroll.": "Camere, servizi, colazione, terrazza e come arrivare, in un'unica pagina.",
  "Nothing to patch": "Niente da aggiornare", "A static page with no plugins, so there is no CMS to keep updated.": "Una pagina statica senza plugin, quindi nessun CMS da tenere aggiornato.",
  "Your photos, your voice": "Le tue foto, le tue parole", "The layout is built around the client's own pictures and words.": "La pagina è costruita intorno alle immagini e ai testi del cliente.",
  "Side by side": "A confronto", "Which one is yours?": "Qual è quello giusto per te?",
  "Best for": "Ideale per", "Shops with a small catalogue": "Negozi con un piccolo catalogo", "B&amp;Bs, guesthouses and small hotels": "B&amp;B, affittacamere e piccoli hotel",
  "What the visitor does": "Cosa fa il visitatore", "Browses, adds to cart, pays": "Sfoglia, aggiunge al carrello, paga", "Picks dates, books on Booking.com": "Sceglie le date, prenota su Booking.com",
  "Look": "Stile", "Soft pastel gradients, swappable accent": "Sfumature pastello, colore principale modificabile", "Stone white, oak and deep green, large photography": "Bianco pietra, rovere e verde scuro, grandi fotografie",
  "Languages": "Lingue", "Back-end": "Gestionale", "Optional: orders, payments, admin": "Facoltativo: ordini, pagamenti, amministrazione",
  "None needed: the booking engine is Booking.com": "Non serve: le prenotazioni passano da Booking.com",
  "Delivered as": "Consegnato come", "Static front end": "Sito statico", "One static page, no CMS": "Una pagina statica, senza CMS",
  "How it works": "Come funziona", "From template to your domain.": "Dal modello al tuo dominio.",
  "Choose": "Scegli", "Pick the template closest to your business. Tell us your name, your products or rooms, and your colours.": "Scegli il modello più vicino alla tua attività. Dicci il nome, i prodotti o le camere e i colori.",
  "Make it yours": "Lo personalizziamo", "We replace the name, photos and words with yours, and you approve a private preview before anything goes live.": "Inseriamo il tuo nome, le tue foto e i tuoi testi. Approvi un'anteprima privata prima che il sito vada online.",
  "Go live": "Va online", "We publish it on your own domain and check it on a real phone.": "Lo pubblichiamo sul tuo dominio e lo controlliamo su un telefono vero.",
  "Let's make": "Creiamo", "yours.": "il tuo.",
  "Tell us what you sell or who you host. We will tell you which template fits and what it takes to launch it.": "Raccontaci cosa vendi o chi ospiti. Ti diciamo quale modello fa per te e cosa serve per metterlo online.",
  "Demo brands Maison Petale and Casa Aurora are fictional. Names, prices, scores and images in the demos are placeholders.": "I marchi Maison Petale e Casa Aurora sono inventati. Nomi, prezzi, punteggi e immagini nelle anteprime sono esempi.",
};

const one = (s, a, b) => { if (s.split(a).length !== 2) throw new Error("expected once: " + a); return s.replace(a, () => b); };
export function build(src) {
  const used = new Set();
  const tr = (raw) => {
    const k = raw.trim(); if (!k || !/[\p{L}\d]/u.test(k)) return raw;
    if (KEEP.has(k)) return raw;
    if (!Object.hasOwn(IT, k)) throw new Error("no Italian for: " + k);
    used.add(k); return raw.replace(k, () => IT[k]);
  };
  // page plumbing first, so only real copy is left to translate
  let s = one(src, '<html lang="en">', '<html lang="it">');
  s = one(s, '<link rel="canonical" href="https://toffler.dev/portfolio/">', '<link rel="canonical" href="https://toffler.dev/it/portfolio">');
  s = one(s, '<meta property="og:url" content="https://toffler.dev/portfolio/">', '<meta property="og:url" content="https://toffler.dev/it/portfolio">');
  s = one(s, '<a class="lang" href="/it/portfolio" hreflang="it" lang="it" aria-label="Italiano">IT</a>', '<a class="lang" href="/portfolio/" hreflang="en" lang="en" aria-label="English">EN</a>');
  s = one(s, '<a href="/privacy-en">', '<a href="/it/">Siti web e assistenti AI a Lecce</a> · <a href="/privacy">');
  s = s.replaceAll('"img/', '"/portfolio/img/').replaceAll("subject=Website%20template", "subject=Sito%20web");
  const cut = s.split(/(<style>[\s\S]*?<\/style>|<script[^>]*>[\s\S]*?<\/script>|<a class="lang"[^>]*>[^<]*<\/a>)/);
  s = cut.map((p, i) => i % 2 ? p : p
    .replace(/<[^>]+>|[^<]+/g, (t) => t[0] !== "<" ? tr(t)
      : t.replace(/(\s(?:alt|aria-label)=")([^"]+)"/g, (_, a, v) => a + tr(v) + '"')
         .replace(/((?:name="description"|property="og:(?:title|description)") content=")([^"]+)"/, (_, a, v) => a + tr(v) + '"'))).join("");
  const unused = Object.keys(IT).filter((k) => !used.has(k)); if (unused.length) throw new Error("unused: " + unused.join(" | "));
  return s;
}
export const render = () => build(readFileSync(new URL("portfolio/index.html", root), "utf8"));
if (process.argv[1] && import.meta.url === new URL("file://" + process.argv[1]).href) {
  mkdirSync(new URL("it/", root), { recursive: true }); writeFileSync(new URL("it/portfolio.html", root), render());
}

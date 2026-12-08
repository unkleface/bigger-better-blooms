// Care lookup: what we ask Claude, and reading its answer.
//
// The same request and the same answer format are used two ways:
//  - with an API key, the app asks Claude directly (see lookUpCare in ai.js);
//  - without one, you copy the request into the Claude app and paste the
//    answer back here.
// Claude ends its answer with one small block of data (JSON) that the app
// reads to fill in the care fields.

import { scientificNameText } from './plants.js';

export const CARE_FIELDS = ['watering', 'fertilizer', 'dormancy', 'pottingMix', 'temperature', 'humidity'];

const TEMPLATE = `{
  "plant": "the name you researched",
  "basis": "species | parents | genus",
  "confidence": "high | medium | low",
  "lightMinFc": 1500,
  "lightMaxFc": 3000,
  "light": "short description, e.g. bright, filtered light",
  "watering": "",
  "fertilizer": "",
  "dormancy": "",
  "pottingMix": "",
  "temperature": "",
  "humidity": "",
  "summary": "one or two sentences: what this is based on and anything to watch",
  "sources": [{ "title": "", "url": "https://..." }]
}`;

// The plant described in words, for the request.
export function describePlant(p) {
  const sci = scientificNameText(p);
  const parts = [sci || p.name || 'an orchid'];
  if (p.name && sci && p.name !== sci) parts.push(`(I call it “${p.name}”)`);
  let text = parts.join(' ');
  if (p.parentage) text += `. Parentage: ${p.parentage}`;
  if (p.kind === 'species') text += '. It is a species';
  else if (p.kind === 'hybrid') text += '. It is a hybrid';
  return text;
}

export const CARE_RULES = `How to research:
- Search the web and use trusted sources: orchid societies (such as the American Orchid Society), botanical gardens (such as Kew), species databases (such as orchidspecies.com / IOSPE), and established specialist orchid growers. Avoid forums, Q&A sites, social media and shops selling unrelated plants.
- Compare several sources and give the advice they agree on.
- For a species, use care for that species (its natural habitat matters most). For a hybrid, base the care on its parents and genus, and say so. If only the genus is known, use typical care for that genus and say so.
- Write for a home grower: practical, 1–3 short sentences per item.

What to give:
- lightMinFc / lightMaxFc: whole numbers in foot-candles (convert lux by dividing by 10.76). Use null if sources give no numbers. Put a plain description in "light".
- watering, fertilizer: how often and how, including seasonal changes.
- dormancy: any rest period (when, how long, what changes), or "No distinct rest period".
- pottingMix: medium and pot type, or mounting.
- temperature: day and night ranges in °F with °C in brackets.
- humidity: a percentage range.
- basis: "species", "parents" or "genus" (what the care is based on). confidence: how well the sources agree and how specific they are.
- sources: the pages you actually used, with their full URLs.`;

// The request you copy into the Claude app (no key needed).
export function careRequestText(p) {
  return `Please research care for my orchid: ${describePlant(p)}.

${CARE_RULES}

At the very end of your answer, add one JSON code block in exactly this format (my orchid app reads it to fill in the care fields):

\`\`\`json
${TEMPLATE}
\`\`\``;
}

// Reads Claude's answer: finds the JSON block and cleans it.
// Returns { ok: true, care } or { ok: false, error }.
export function parseCareAnswer(text) {
  const raw = String(text || '');
  const candidates = [];
  for (const m of raw.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) candidates.push(m[1]);
  const first = raw.indexOf('{');
  const last = raw.lastIndexOf('}');
  if (first !== -1 && last > first) candidates.push(raw.slice(first, last + 1));
  for (const c of candidates.reverse()) {
    const data = tryJson(c);
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      const care = cleanCare(data);
      if (care) return { ok: true, care };
    }
  }
  return { ok: false, error: 'Couldn’t find the care details in that text. Copy Claude’s whole answer (including the block at the end) and paste it again.' };
}

function tryJson(s) {
  const text = s.trim()
    .replace(/[“”]/g, '"')            // curly quotes from some keyboards
    .replace(/,\s*([}\]])/g, '$1');   // trailing commas
  try { return JSON.parse(text); } catch { return null; }
}

const clean = (v, max = 600) => (typeof v === 'string' ? v.trim().replace(/\s+\n/g, '\n').slice(0, max) : '');
const isPlaceholder = (v) => /^(?:|""|n\/?a|none|unknown|-)$/i.test(v);

// Turns the answer into app fields. Returns null if it holds no care at all.
export function cleanCare(d) {
  const fields = {};
  for (const k of CARE_FIELDS) {
    const v = clean(d[k]);
    if (v && !isPlaceholder(v)) fields[k] = v;
  }
  const fc = (v) => {
    const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[,\s]/g, ''));
    return v !== null && v !== '' && Number.isFinite(n) && n > 0 && n <= 20000 ? Math.round(n) : null;
  };
  let min = fc(d.lightMinFc);
  let max = fc(d.lightMaxFc);
  if (min != null && max != null && min > max) [min, max] = [max, min];
  const light = clean(d.light, 300);
  if (min != null || max != null) fields.light = { minFc: min, maxFc: max };
  if (!Object.keys(fields).length && !light) return null;

  const sources = (Array.isArray(d.sources) ? d.sources : [])
    .map((s) => (typeof s === 'string' ? { title: '', url: s } : s))
    .filter((s) => s && /^https?:\/\/[^\s]+$/i.test(String(s.url || '').trim()))
    .map((s) => ({ title: clean(s.title, 200) || hostOf(s.url), url: String(s.url).trim() }));
  const summaryParts = [clean(d.summary)];
  if (light && min == null && max == null) summaryParts.push(`Light: ${light}`);
  return {
    plant: clean(d.plant, 200),
    fields,
    lightText: light,
    info: {
      summary: summaryParts.filter(Boolean).join(' '),
      basis: ['species', 'parents', 'genus'].includes(d.basis) ? d.basis : '',
      confidence: ['high', 'medium', 'low'].includes(d.confidence) ? d.confidence : '',
      sources: dedupeSources(sources),
      lookedUpAt: Date.now(),
    },
  };
}

export function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}

export function dedupeSources(list) {
  const seen = new Set();
  return list.filter((s) => {
    const key = s.url.replace(/[#?].*$/, '').replace(/\/$/, '').toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 8);
}

export const BASIS_TEXT = {
  species: 'Based on care for this species.',
  parents: 'Based on its parent species and genus.',
  genus: 'Typical care for the genus.',
};

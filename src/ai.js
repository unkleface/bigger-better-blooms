// Claude AI features ("bring your own key").
//
// Each person pastes their own Anthropic API key in Settings. The key is
// stored only on their device, is never put in backup files, and is only
// ever sent to Anthropic (api.anthropic.com) with the request it pays for.
// Nobody pays for anyone else's use.
//
// The Anthropic library is loaded only when an AI feature is used, so the
// rest of the app stays small and fast.

import { getSetting, setSetting, db } from './db.js';
import { isISODate, parsePriceToCents, todayISO } from './util.js';
import { tidyGenus, PLANT_KINDS } from './plants.js';
import { CARE_RULES, describePlant, parseCareAnswer, dedupeSources, hostOf } from './care.js';

export const API_KEY_SETTING = 'anthropicApiKey';
export const AI_MODEL = 'claude-opus-5-5';
const MAX_IMAGES = 5;
const MAX_IMAGE_EDGE = 1568; // pixels on the longest side

// ---------- The key ----------

export const getApiKey = () => getSetting(API_KEY_SETTING, '');
export const hasApiKey = async () => Boolean(await getApiKey());
export const saveApiKey = (key) => setSetting(API_KEY_SETTING, key.trim());
export const removeApiKey = () => db.settings.delete(API_KEY_SETTING);

export function looksLikeApiKey(key) {
  return /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key.trim());
}

async function loadSdk() {
  const mod = await import('@anthropic-ai/sdk');
  const json = await import('@anthropic-ai/sdk/helpers/beta/json-schema');
  return { Anthropic: mod.default, betaJSONSchemaOutputFormat: json.betaJSONSchemaOutputFormat };
}

async function makeClient(Anthropic, key) {
  const apiKey = key ?? (await getApiKey());
  if (!apiKey) throw new AiError('no-key', 'Add your Anthropic API key in Settings first.');
  // The key belongs to the person using this device, so calling Anthropic
  // straight from the browser is the intended setup here.
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2, timeout: 120_000 });
}

export class AiError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// Turns library errors into plain-language messages.
function explain(err, Anthropic) {
  if (err instanceof AiError) return err;
  if (!navigator.onLine) return new AiError('offline', 'You’re offline. This needs an internet connection.');
  if (err instanceof Anthropic.AuthenticationError) return new AiError('auth', 'Anthropic rejected this API key. Check it in Settings, or create a new one.');
  if (err instanceof Anthropic.PermissionDeniedError) return new AiError('permission', 'This API key isn’t allowed to use this model. Check your Anthropic Console account.');
  if (err instanceof Anthropic.RateLimitError) return new AiError('rate', 'Too many requests right now. Wait a minute and try again.');
  if (err instanceof Anthropic.BadRequestError) {
    if (/credit|billing|balance/i.test(err.message)) return new AiError('billing', 'Your Anthropic account is out of credit. Add credit in the Anthropic Console (Billing), then try again.');
    return new AiError('bad-request', `Anthropic couldn’t process this: ${err.message}`);
  }
  if (err instanceof Anthropic.APIConnectionTimeoutError) return new AiError('timeout', 'Claude took too long to answer. Please try again.');
  if (err instanceof Anthropic.APIConnectionError) return new AiError('network', 'Couldn’t reach Anthropic. Check your internet connection and try again.');
  if (err instanceof Anthropic.InternalServerError) return new AiError('server', 'Anthropic is having trouble right now. Try again in a few minutes.');
  if (err instanceof Anthropic.APIError) return new AiError('api', `Anthropic error ${err.status ?? ''}: ${err.message}`);
  return new AiError('unknown', err?.message || 'Something went wrong.');
}

// Checks that a key works, without using any tokens.
export async function testApiKey(key) {
  const { Anthropic } = await loadSdk();
  try {
    const client = await makeClient(Anthropic, key);
    await client.models.retrieve(AI_MODEL);
    return true;
  } catch (err) {
    throw explain(err, Anthropic);
  }
}

// ---------- Preparing photos ----------

// Shrinks a photo to at most 1568 px on its longest side and re-saves it as
// JPEG. Smaller photos upload faster and cost less, with no loss in reading.
async function prepareImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new AiError('image', `Couldn’t open “${file.name || 'photo'}”. Try a JPEG or PNG.`));
      el.src = url;
    });
    const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    return dataUrl.slice(dataUrl.indexOf(',') + 1);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------- Reading plants from photos ----------

const str = { type: 'string' };
export const IMAGE_KINDS = ['plant-photo', 'plant-tag', 'list-or-spreadsheet', 'listing-or-receipt', 'care-sheet', 'other'];
const PLANT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'name', 'tagNumber', 'genus', 'kind', 'species', 'hybridName', 'cultivar', 'parentage',
    'lightMinFc', 'lightMaxFc', 'watering', 'fertilizer', 'dormancy',
    'purchaseDate', 'source', 'price', 'lastRepotDate', 'pottingMix', 'pestNotes', 'notes',
  ],
  properties: {
    name: str, tagNumber: str, genus: str,
    kind: { type: 'string', enum: Object.keys(PLANT_KINDS) },
    species: str, hybridName: str, cultivar: str, parentage: str,
    lightMinFc: str, lightMaxFc: str, watering: str, fertilizer: str, dormancy: str,
    purchaseDate: str, source: str, price: str, lastRepotDate: str, pottingMix: str,
    pestNotes: str, notes: str,
  },
};
const RESULT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['imageKind', 'images', 'plants', 'message'],
  properties: {
    imageKind: { type: 'string', enum: IMAGE_KINDS },
    // What each image shows, in the order sent (used to pick the cover photo
    // and to tag label/receipt shots).
    images: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['index', 'kind'],
        properties: { index: { type: 'integer' }, kind: { type: 'string', enum: IMAGE_KINDS } },
      },
    },
    plants: { type: 'array', items: PLANT_SCHEMA },
    message: str,
  },
};

const SYSTEM_PROMPT = `You read photos and screenshots for an orchid collection app and turn what they show into plant records.

The images can be photos of the plant or flower itself, plant tags (printed or handwritten), screenshots of lists or spreadsheets, seller listings, receipts or order confirmations, or care sheets. The images are numbered starting at 1. Several images may show the same plant (for example a flower photo plus the front and back of its tag): combine them into one record. A list, spreadsheet or receipt with several plants gives one record per plant.

Photos of the plant or flower itself:
- Identify the orchid from what you see: the genus, and the species or hybrid (grex) name only when the flower is distinctive enough to be fairly sure. Don't guess a hybrid name from looks alone unless it is a very well-known, distinctive one.
- Describe what you see in notes: flower color and pattern, size, number of flowers or spikes, buds, leaf and growth condition, the pot and medium if visible. Mention visible problems (yellowing, spots, pests) in pestNotes.
- In message, say what you think it is and how sure you are, e.g. "Looks like a Phalaenopsis (fairly sure); the exact hybrid can't be told from a photo."
- Text on tags, labels, listings or receipts always wins over an identification from looks. If they disagree, use the text and mention the difference in message.

Rules:
- Record only what the images show or what you identify from a plant photo. Leave a field as an empty string when the images don't give it. Never fill care details (light, watering, fertilizer, dormancy, potting mix) from your own knowledge, only from care information written on the images.
- genus: the full genus name with a capital letter. Expand abbreviations (Phal. = Phalaenopsis, Den. = Dendrobium, Paph. = Paphiopedilum, C. = Cattleya, Lc. = Laeliocattleya, Blc. = Brassolaeliocattleya, Rlc. = Rhyncholaeliocattleya, Rth. = Rhyncattleanthe, Bc. = Brassocattleya, Onc. = Oncidium, Milt. = Miltonia, Mtssa. = Miltassia, Zygo. = Zygopetalum, V. = Vanda, Cym. = Cymbidium, Masd. = Masdevallia, Bulb. = Bulbophyllum).
- kind: "species" for a species (lowercase epithet, including var. or forma), "hybrid" for a grex name (capitalized, e.g. Sogo Yukidian) or anything with ×, otherwise "unknown".
- species: the epithet only, e.g. "amabilis" or "loddigesii var. coerulea". hybridName: the grex only, e.g. "Sogo Yukidian". cultivar: the clone name without quotes, e.g. "V3".
- parentage: the cross if shown, e.g. "Phal. Sogo Yukidian × Phal. Taisuco Snow".
- name: a common or trade name from a store tag (e.g. "Yellow Splash Cattleya") or the person's own nickname, if shown. Otherwise empty.
- tagNumber: only a number of up to 6 digits handwritten or written on a collection tag as the owner's ID. Never a barcode, SKU, price or lot number.
- lightMinFc / lightMaxFc: whole numbers in foot-candles as digits only (e.g. "1500"). Convert lux to foot-candles by dividing by 10.764 and rounding. Describe non-numeric light ("bright, indirect") in notes instead.
- purchaseDate and lastRepotDate: YYYY-MM-DD. Today is {TODAY}. If a date has no year, use the most recent such date not after today. If you can't tell the date, leave it empty.
- price: the amount paid as a plain number, e.g. "24.99". source: the seller or store.
- watering, fertilizer, dormancy, pottingMix, pestNotes: short notes copied or summarized from the images.
- notes: anything else useful on the images (flower color, fragrance, size, lot number, location, light description), in a sentence or two.
- images: one entry per image, with its number and what it shows.
- message: one or two short sentences for the person, e.g. what you found, how sure an identification is, or what you couldn't read. If nothing about orchids is in the images, return no plants and say so.`;

// Sends 1–5 photos to Claude and returns { imageKind, imageKinds, plants: [...], message }.
// Each plant is already cleaned into the app's field formats.
export async function readPlantsFromImages(files) {
  const list = [...files].slice(0, MAX_IMAGES);
  if (!list.length) throw new AiError('no-images', 'Choose at least one photo.');
  if (!navigator.onLine) throw new AiError('offline', 'You’re offline. Reading photos needs an internet connection.');
  const { Anthropic, betaJSONSchemaOutputFormat } = await loadSdk();
  try {
    const client = await makeClient(Anthropic);
    const images = await Promise.all(list.map(prepareImage));
    const response = await client.beta.messages.parse({
      model: AI_MODEL,
      max_tokens: 16000,
      // If the model declines a request, Anthropic retries it on a
      // fallback model in the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM_PROMPT.replace('{TODAY}', todayISO()),
      output_config: { effort: 'medium', format: betaJSONSchemaOutputFormat(RESULT_SCHEMA) },
      messages: [{
        role: 'user',
        content: [
          ...images.flatMap((data, n) => [
            { type: 'text', text: `Image ${n + 1}:` },
            { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } },
          ]),
          { type: 'text', text: images.length > 1 ? `Those are ${images.length} images. Extract the plant records.` : 'Extract the plant record(s) from this image.' },
        ],
      }],
    });
    if (response.stop_reason === 'refusal') throw new AiError('refusal', 'Claude couldn’t read these images. Try a different photo.');
    if (response.stop_reason === 'max_tokens') throw new AiError('too-long', 'There was too much to read at once. Try fewer photos, or a screenshot with fewer rows.');
    const out = response.parsed_output;
    if (!out) throw new AiError('parse', 'Claude’s answer couldn’t be read. Please try again.');
    // kinds[i] = what image i shows (images are numbered from 1 for Claude).
    const kinds = list.map((_, n) => (out.images || []).find((im) => im.index === n + 1)?.kind
      || (list.length === 1 ? out.imageKind : 'other'));
    return {
      imageKind: out.imageKind,
      imageKinds: kinds,
      message: out.message,
      plants: out.plants.map(cleanAiPlant).filter((p) => Object.keys(p).length > 0),
      usage: response.usage,
    };
  } catch (err) {
    throw explain(err, Anthropic);
  }
}

// Converts Claude's text fields into the app's plant fields. Only fields
// with a usable value are included, so they can be merged into a form.
function cleanAiPlant(a) {
  const p = {};
  const t = (v) => (typeof v === 'string' ? v.trim() : '');
  for (const k of ['name', 'species', 'hybridName', 'parentage', 'watering', 'fertilizer', 'dormancy', 'pottingMix', 'pestNotes', 'notes']) {
    if (t(a[k])) p[k] = t(a[k]);
  }
  if (t(a.genus)) p.genus = tidyGenus(a.genus);
  if (t(a.cultivar)) p.cultivar = t(a.cultivar).replace(/^['‘’"]+|['‘’"]+$/g, '');
  if (a.kind && a.kind !== 'unknown') p.kind = a.kind;
  if (/^\d{1,6}$/.test(t(a.tagNumber))) p.tagNumber = t(a.tagNumber);
  const fc = (v) => { const n = Number(t(v).replace(/[,\s]/g, '')); return t(v) && Number.isInteger(n) && n > 0 && n <= 20000 ? n : null; };
  const min = fc(a.lightMinFc), max = fc(a.lightMaxFc);
  if (min != null || max != null) p.light = { minFc: min, maxFc: max };
  const acquired = {};
  if (isISODate(t(a.purchaseDate))) acquired.date = t(a.purchaseDate);
  if (t(a.source)) acquired.source = t(a.source);
  const cents = parsePriceToCents(a.price);
  if (Number.isInteger(cents)) acquired.priceCents = cents;
  if (Object.keys(acquired).length) p.acquired = acquired;
  if (isISODate(t(a.lastRepotDate))) p.lastRepotDate = t(a.lastRepotDate);
  return p;
}

// ---------- Looking up care on the web ----------

const CARE_SYSTEM = `You research orchid care for a home grower's collection app, using web search.

${CARE_RULES}

Answer briefly in plain text, then end with one JSON code block (and nothing after it) with these keys: plant, basis, confidence, lightMinFc, lightMaxFc, light, watering, fertilizer, dormancy, pottingMix, temperature, humidity, summary, sources (an array of { "title", "url" }). Use "" for anything you couldn't find, and null for unknown light numbers.`;

const MAX_RESUMES = 4;

// Searches the web with Claude and returns the cleaned care answer:
// { plant, fields, lightText, info } (see cleanCare in care.js).
export async function lookUpCare(plant) {
  if (!navigator.onLine) throw new AiError('offline', 'You’re offline. Looking up care needs an internet connection.');
  const { Anthropic } = await loadSdk();
  try {
    const client = await makeClient(Anthropic);
    const messages = [{ role: 'user', content: `Research care for this orchid: ${describePlant(plant)}.` }];
    let container;
    let response;
    const textParts = [];
    const cited = [];
    for (let round = 0; round <= MAX_RESUMES; round++) {
      response = await client.beta.messages.create({
        model: AI_MODEL,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: CARE_SYSTEM,
        output_config: { effort: 'medium' },
        tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 6 }],
        ...(container ? { container } : {}),
        messages,
      }, { timeout: 240_000 });
      if (response.container?.id) container = response.container.id;
      for (const block of response.content) {
        if (block.type !== 'text') continue;
        textParts.push(block.text);
        for (const c of block.citations || []) {
          if (c.url) cited.push({ title: c.title || hostOf(c.url), url: c.url });
        }
      }
      // A long search can pause; send it back unchanged to let it finish.
      if (response.stop_reason !== 'pause_turn') break;
      messages.push({ role: 'assistant', content: response.content });
    }
    if (response.stop_reason === 'refusal') throw new AiError('refusal', 'Claude couldn’t look this plant up. Try again, or use the Claude app instead.');
    if (response.stop_reason === 'pause_turn') throw new AiError('too-long', 'The search took too long. Please try again.');
    const parsed = parseCareAnswer(textParts.join(''));
    if (!parsed.ok) throw new AiError('parse', 'Claude didn’t find usable care details for this plant. Check the name, or try the Claude app instead.');
    parsed.care.info.sources = dedupeSources([...parsed.care.info.sources, ...cited]);
    return parsed.care;
  } catch (err) {
    throw explain(err, Anthropic);
  }
}

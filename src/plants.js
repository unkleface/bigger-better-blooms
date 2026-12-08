// Everything about a plant record: what fields it has, how it is saved,
// deleted and given a tag number.

import { db } from './db.js';
import { newId, randomInt, isISODate, html } from './util.js';

export const PLANT_KINDS = {
  species: 'Species',
  hybrid: 'Hybrid',
  unknown: 'Not sure',
};

export const PLANT_STATUSES = {
  active: 'In my collection',
  gifted: 'Gifted or sold',
  lost: 'Lost / died',
};

// Rough light guides, in foot-candles (fc). Tapping one fills the min and max.
export const LIGHT_PRESETS = [
  { label: 'Low', minFc: 1000, maxFc: 1500, hint: 'e.g. Phalaenopsis, Paphiopedilum' },
  { label: 'Medium', minFc: 1500, maxFc: 3000, hint: 'e.g. Oncidium, many Dendrobium' },
  { label: 'High', minFc: 3000, maxFc: 5000, hint: 'e.g. Cattleya, Vanda' },
];

export const COMMON_GENERA = [
  'Aerangis', 'Angraecum', 'Brassia', 'Bulbophyllum', 'Cattleya', 'Coelogyne',
  'Cymbidium', 'Dendrobium', 'Dracula', 'Encyclia', 'Epidendrum', 'Laelia',
  'Ludisia', 'Lycaste', 'Masdevallia', 'Maxillaria', 'Miltonia', 'Miltoniopsis',
  'Neofinetia', 'Oncidium', 'Paphiopedilum', 'Phalaenopsis', 'Phragmipedium',
  'Pleurothallis', 'Psychopsis', 'Restrepia', 'Rhyncholaeliocattleya',
  'Stanhopea', 'Tolumnia', 'Vanda', 'Zygopetalum',
];

// A brand-new, empty plant. This is the full shape of a plant record.
// Every field exists from the start, so later stages can rely on it.
export function blankPlant() {
  return {
    id: newId(),
    tagNumber: '',
    plantType: 'orchid',      // later: 'succulent', ...
    name: '',
    genus: '',
    kind: 'unknown',          // 'species' | 'hybrid' | 'unknown'
    species: '',              // species epithet, e.g. "amabilis"
    hybridName: '',           // grex name, e.g. "Sogo Yukidian"
    cultivar: '',             // clone name, e.g. "V3"
    parentage: '',            // later: "Phal. A × Phal. B"
    light: { minFc: null, maxFc: null },
    watering: '',
    fertilizer: '',
    dormancy: '',
    temperature: '',          // e.g. "Days 70–85°F, nights 55–65°F"
    humidity: '',             // e.g. "50–70%"
    careInfo: null,           // from a care lookup: { summary, basis, confidence, sources: [{ title, url }], lookedUpAt }
    acquired: { date: '', source: '', priceCents: null, currency: 'USD' },
    lastRepotDate: '',
    pottingMix: '',
    pestNotes: '',
    notes: '',
    inBloom: false,           // Stage 1: a manual switch. Later: set by bloom tracking.
    status: 'active',         // see PLANT_STATUSES
    locationId: null,         // later: link to a growing location
    coverPhotoId: null,       // later: the main photo
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

const str = (v) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());
const numOrNull = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));

// Cleans any plant-like object (from the form or from a backup file) into the
// exact shape above. Unknown extra fields are kept, so a backup made by a
// newer version of the app does not lose information.
export function normalizePlant(input) {
  const base = blankPlant();
  const p = { ...base, ...input };
  p.id = str(input.id) || base.id;
  p.tagNumber = str(p.tagNumber);
  p.plantType = str(p.plantType) || 'orchid';
  p.name = str(p.name);
  p.genus = tidyGenus(p.genus);
  p.kind = PLANT_KINDS[p.kind] ? p.kind : 'unknown';
  p.species = str(p.species);
  p.hybridName = str(p.hybridName);
  p.cultivar = str(p.cultivar).replace(/^['‘’"]+|['‘’"]+$/g, '');
  p.parentage = str(p.parentage);
  p.light = { minFc: numOrNull(p.light?.minFc), maxFc: numOrNull(p.light?.maxFc) };
  for (const k of ['watering', 'fertilizer', 'dormancy', 'temperature', 'humidity', 'pottingMix', 'pestNotes', 'notes']) p[k] = str(p[k]);
  p.careInfo = normalizeCareInfo(p.careInfo);
  const a = p.acquired || {};
  p.acquired = {
    date: isISODate(a.date) ? a.date : '',
    source: str(a.source),
    priceCents: Number.isInteger(a.priceCents) ? a.priceCents : null,
    currency: str(a.currency) || 'USD',
  };
  p.lastRepotDate = isISODate(p.lastRepotDate) ? p.lastRepotDate : '';
  p.inBloom = Boolean(p.inBloom);
  p.status = PLANT_STATUSES[p.status] ? p.status : 'active';
  p.createdAt = Number(p.createdAt) || Date.now();
  p.updatedAt = Number(p.updatedAt) || p.createdAt;
  return p;
}

// Where a plant's care details came from (a care lookup). Kept tidy and safe:
// only http(s) links are allowed.
export function normalizeCareInfo(c) {
  if (!c || typeof c !== 'object') return null;
  const sources = (Array.isArray(c.sources) ? c.sources : [])
    .filter((s) => s && /^https?:\/\//i.test(str(s.url)))
    .map((s) => ({ title: str(s.title).slice(0, 200), url: str(s.url).slice(0, 500) }))
    .slice(0, 10);
  const out = {
    summary: str(c.summary).slice(0, 600),
    basis: ['species', 'parents', 'genus'].includes(c.basis) ? c.basis : '',
    confidence: ['high', 'medium', 'low'].includes(c.confidence) ? c.confidence : '',
    sources,
    lookedUpAt: Number(c.lookedUpAt) || null,
  };
  return out.summary || sources.length ? out : null;
}

// "phalaenopsis" -> "Phalaenopsis"
export function tidyGenus(g) {
  const t = str(g).replace(/\s+/g, ' ');
  return t ? t[0].toUpperCase() + t.slice(1) : '';
}

// ---------- Names for display ----------

// The proper orchid name. Genus and species are in italics, hybrid names are
// not, and the cultivar goes in single quotes:
//   Phalaenopsis amabilis 'Grandma'   /   Phalaenopsis Sogo Yukidian 'V3'
export function scientificNameHtml(p) {
  const parts = [];
  if (p.genus) parts.push(html`<i>${p.genus}</i>`);
  if (p.kind === 'species' && p.species) parts.push(html`<i>${p.species}</i>`);
  else if (p.kind === 'hybrid' && p.hybridName) parts.push(html`${p.hybridName}`);
  else if (p.kind === 'unknown') {
    if (p.species) parts.push(html`<i>${p.species}</i>`);
    if (p.hybridName) parts.push(html`${p.hybridName}`);
  }
  if (p.cultivar) parts.push(html`‘${p.cultivar}’`);
  return html`${parts.map((x, i) => (i ? html` ${x}` : x))}`;
}

export function scientificNameText(p) {
  return [p.genus, p.kind !== 'hybrid' ? p.species : '', p.kind !== 'species' ? p.hybridName : '', p.cultivar ? `'${p.cultivar}'` : '']
    .filter(Boolean).join(' ');
}

export function displayName(p) {
  return p.name || scientificNameText(p) || 'Unnamed plant';
}

// ---------- Tag numbers ----------

export const TAG_PATTERN = /^\d{1,6}$/;

// Picks a random 5-digit number (10000–99999) that no plant has, and that was
// never used before. Random numbers make a misread handwritten digit far more
// likely to match *no* plant than the wrong plant, which helps future scanning.
export async function generateTagNumber() {
  const used = new Set([
    ...(await db.plants.orderBy('tagNumber').keys()),
    ...(await db.retiredTags.toCollection().primaryKeys()),
  ].map(String));
  for (let i = 0; i < 1000; i++) {
    const n = String(randomInt(10000, 99999));
    if (!used.has(n)) return n;
  }
  throw new Error('Could not find a free tag number.');
}

// Checks whether a tag number can be used for a plant.
export async function checkTagNumber(tagNumber, plantId) {
  const owner = await db.plants.where('tagNumber').equals(tagNumber).first();
  if (owner && owner.id !== plantId) return { ok: false, owner };
  const retired = await db.retiredTags.get(tagNumber);
  return { ok: true, retired: Boolean(retired && retired.plantId !== plantId) };
}

// ---------- Reading and saving ----------

export function listPlants() {
  return db.plants.toArray();
}

export function getPlant(id) {
  return db.plants.get(id);
}

export async function savePlant(input) {
  const plant = normalizePlant({ ...input, updatedAt: Date.now() });
  if (!TAG_PATTERN.test(plant.tagNumber)) throw new Error('Tag number must be 1 to 6 digits.');
  await db.transaction('rw', db.plants, db.retiredTags, async () => {
    const check = await checkTagNumber(plant.tagNumber, plant.id);
    if (!check.ok) throw new Error(`Tag #${plant.tagNumber} is already used by ${displayName(check.owner)}.`);
    const before = await db.plants.get(plant.id);
    // If the number changed, keep the old one "retired" so it is never handed
    // out again automatically (it may still be written on a tag somewhere).
    if (before && before.tagNumber !== plant.tagNumber) {
      await db.retiredTags.put({ tagNumber: before.tagNumber, plantId: plant.id, retiredAt: Date.now() });
    }
    await db.retiredTags.delete(plant.tagNumber);
    await db.plants.put(plant);
  });
  return plant;
}

export async function setInBloom(id, inBloom) {
  await db.plants.update(id, { inBloom: Boolean(inBloom), updatedAt: Date.now() });
}

// Deletes a plant and everything that belongs to it (its future photos, logs,
// cycles and reminders), all in one step, so nothing is left half-deleted.
export async function deletePlant(id) {
  await db.transaction('rw', [db.plants, db.retiredTags, db.events, db.photos, db.cycles, db.reminders], async () => {
    const plant = await db.plants.get(id);
    if (!plant) return;
    await db.retiredTags.put({ tagNumber: plant.tagNumber, plantId: id, retiredAt: Date.now() });
    for (const table of [db.events, db.photos, db.cycles, db.reminders]) {
      await table.where('plantId').equals(id).delete();
    }
    await db.plants.delete(id);
  });
}

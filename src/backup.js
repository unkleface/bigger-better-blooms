// Backup and restore.
//
// A backup is one text file (JSON) holding every table in the database.
// It records the app name and a format version, so future versions of the
// app can still read old backups. Photos are turned into text inside the
// same file, so one file holds everything. A lighter backup can leave the
// photos out ("photosIncluded: false").

import { db, getSetting, setSetting } from './db.js';
import { normalizePlant, generateTagNumber } from './plants.js';
import { todayISO } from './util.js';

export const APP_ID = 'bigger-better-blooms';
export const BACKUP_FORMAT = 1;

// Tables included in a backup. ("snapshots" is left out on purpose: it is
// itself a backup.)
const TABLES = ['plants', 'retiredTags', 'settings', 'locations', 'events', 'photos', 'cycles', 'reminders'];

// Settings that are never written into a backup file. The API key is
// private to the person and this device.
const SECRET_SETTINGS = new Set(['anthropicApiKey']);

// Settings that describe *this device* and should not be copied by a restore.
const DEVICE_ONLY_SETTINGS = new Set(['lastBackupAt', ...SECRET_SETTINGS]);

// ---------- Turning pictures into text and back ----------

function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

async function encode(value) {
  if (value instanceof Blob) return { $blob: await blobToDataURL(value) };
  if (Array.isArray(value)) return Promise.all(value.map(encode));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = await encode(v);
    return out;
  }
  return value;
}

async function decode(value) {
  if (value instanceof Blob) return value; // safety copies keep pictures as they are
  if (value && typeof value === 'object' && typeof value.$blob === 'string') {
    return (await fetch(value.$blob)).blob();
  }
  if (Array.isArray(value)) return Promise.all(value.map(decode));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = await decode(v);
    return out;
  }
  return value;
}

// ---------- Export ----------

// includePhotos: false leaves photos out (a much smaller file).
// forFile: false keeps pictures as pictures (for the on-device safety copy),
// instead of turning them into text.
export async function buildBackupData({ includePhotos = true, forFile = true } = {}) {
  const tables = {};
  for (const name of TABLES) {
    if (name === 'photos' && !includePhotos) { tables.photos = []; continue; }
    let rows = await db.table(name).toArray();
    if (name === 'settings') rows = rows.filter((r) => !SECRET_SETTINGS.has(r.key));
    tables[name] = forFile ? await encode(rows) : rows;
  }
  return {
    app: APP_ID,
    format: BACKUP_FORMAT,
    dbVersion: db.verno,
    exportedAt: new Date().toISOString(),
    photosIncluded: includePhotos,
    counts: Object.fromEntries(TABLES.map((n) => [n, tables[n].length])),
    tables,
  };
}

export async function buildBackupFile({ includePhotos = true } = {}) {
  const data = await buildBackupData({ includePhotos });
  const text = JSON.stringify(data, null, 1);
  const name = `blooms-backup-${todayISO()}${includePhotos ? '' : '-no-photos'}.json`;
  return { file: new File([text], name, { type: 'application/json' }), data };
}

export async function markBackedUp() {
  await setSetting('lastBackupAt', Date.now());
}

export const getLastBackupAt = () => getSetting('lastBackupAt');

// ---------- Reading a backup file ----------

// Returns { ok: true, data, summary } or { ok: false, error }.
export async function readBackupFile(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    return { ok: false, error: 'This file is not a Bigger, Better Blooms backup (it could not be read as JSON).' };
  }
  if (!data || data.app !== APP_ID || typeof data.tables !== 'object') {
    return { ok: false, error: 'This file is not a Bigger, Better Blooms backup.' };
  }
  if (typeof data.format !== 'number' || data.format > BACKUP_FORMAT) {
    return { ok: false, error: 'This backup was made by a newer version of the app. Update the app first, then try again.' };
  }
  const plants = data.tables.plants;
  if (!Array.isArray(plants) || plants.some((p) => !p || typeof p.id !== 'string')) {
    return { ok: false, error: 'This backup looks damaged: the plant list is not readable.' };
  }
  const tagSeen = new Set();
  for (const p of plants) {
    const t = String(p.tagNumber ?? '');
    if (tagSeen.has(t)) return { ok: false, error: `This backup looks damaged: tag #${t} appears twice.` };
    tagSeen.add(t);
  }
  return {
    ok: true,
    data,
    summary: {
      plants: plants.length,
      exportedAt: data.exportedAt ? new Date(data.exportedAt) : null,
      photos: Array.isArray(data.tables.photos) ? data.tables.photos.length : 0,
      photosIncluded: data.photosIncluded !== false,
      other: TABLES.filter((n) => !['plants', 'settings', 'retiredTags', 'photos'].includes(n))
        .reduce((sum, n) => sum + (Array.isArray(data.tables[n]) ? data.tables[n].length : 0), 0),
    },
  };
}

// Prepares each table's rows from a backup (cleaning plant records and
// turning picture text back into pictures).
async function prepareTables(data) {
  const out = {};
  for (const name of TABLES) {
    const rows = Array.isArray(data.tables[name]) ? data.tables[name] : [];
    let clean = await decode(rows.filter((r) => r && typeof r === 'object'));
    if (name === 'plants') clean = clean.map(normalizePlant);
    if (name === 'settings') clean = clean.filter((r) => typeof r.key === 'string' && !DEVICE_ONLY_SETTINGS.has(r.key));
    if (name === 'retiredTags') clean = clean.filter((r) => r.tagNumber != null).map((r) => ({ ...r, tagNumber: String(r.tagNumber) }));
    out[name] = clean;
  }
  return out;
}

const allTables = () => [...TABLES.map((n) => db.table(n)), db.snapshots];

// ---------- Restore: replace everything ----------

export async function restoreReplace(data) {
  const tables = await prepareTables(data);
  const safety = await buildBackupData({ forFile: false }); // automatic safety copy
  await db.transaction('rw', allTables(), async () => {
    await db.snapshots.put({ id: 'before-restore', createdAt: Date.now(), data: safety });
    for (const name of TABLES) {
      if (name === 'settings') {
        // Keep device-only settings (like "last backed up"), replace the rest.
        const keep = (await db.settings.toArray()).filter((r) => DEVICE_ONLY_SETTINGS.has(r.key));
        await db.settings.clear();
        await db.settings.bulkPut([...tables.settings, ...keep]);
      } else if (name === 'photos' && data.photosIncluded === false) {
        // The file has no photos: keep this device's photos of the plants
        // being restored, instead of wiping them.
        const keepIds = new Set(tables.plants.map((p) => p.id));
        await db.photos.filter((ph) => !keepIds.has(ph.plantId)).delete();
      } else {
        await db.table(name).clear();
        await db.table(name).bulkPut(tables[name]);
      }
    }
  });
  return { plantsAdded: tables.plants.length };
}

// ---------- Restore: add missing only ----------
// Adds plants (and their records) that are not on this device yet. Plants that
// are already here are left untouched. If an incoming plant's tag number is
// already taken by a different plant here, it gets a new number and is listed
// in the result so you can update the physical tag.

export async function restoreMerge(data) {
  const tables = await prepareTables(data);
  const safety = await buildBackupData({ forFile: false });
  const renumbered = [];
  let plantsAdded = 0;
  let plantsSkipped = 0;
  await db.transaction('rw', allTables(), async () => {
    await db.snapshots.put({ id: 'before-restore', createdAt: Date.now(), data: safety });
    for (const p of tables.plants) {
      if (await db.plants.get(p.id)) { plantsSkipped++; continue; }
      const clash = await db.plants.where('tagNumber').equals(p.tagNumber).first();
      if (clash || !p.tagNumber) {
        const old = p.tagNumber;
        p.tagNumber = await generateTagNumber();
        renumbered.push({ name: p.name || p.genus || 'Unnamed', from: old, to: p.tagNumber });
      }
      await db.retiredTags.delete(p.tagNumber);
      await db.plants.add(p);
      plantsAdded++;
    }
    for (const r of tables.retiredTags) {
      if (!(await db.plants.where('tagNumber').equals(r.tagNumber).first())) await db.retiredTags.put(r);
    }
    for (const name of ['locations', 'events', 'photos', 'cycles', 'reminders']) {
      for (const row of tables[name]) {
        if (row.id && !(await db.table(name).get(row.id))) await db.table(name).add(row);
      }
    }
    // Settings: keep this device's settings.
  });
  return { plantsAdded, plantsSkipped, renumbered };
}

// ---------- Undo last restore ----------

export async function getRestoreSnapshot() {
  const s = await db.snapshots.get('before-restore');
  return s ? { createdAt: s.createdAt, plants: s.data?.tables?.plants?.length ?? 0 } : null;
}

export async function undoLastRestore() {
  const s = await db.snapshots.get('before-restore');
  if (!s) throw new Error('There is no restore to undo.');
  const tables = await prepareTables(s.data);
  await db.transaction('rw', allTables(), async () => {
    for (const name of TABLES) {
      if (name === 'settings') {
        const keep = (await db.settings.toArray()).filter((r) => DEVICE_ONLY_SETTINGS.has(r.key));
        await db.settings.clear();
        await db.settings.bulkPut([...tables.settings, ...keep]);
      } else {
        await db.table(name).clear();
        await db.table(name).bulkPut(tables[name]);
      }
    }
    await db.snapshots.delete('before-restore');
  });
}

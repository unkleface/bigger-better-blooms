// The on-device database.
//
// IndexedDB is a database built into Safari (and every other browser). Dexie
// is a small, popular library that makes it easier to use.
//
// Think of each "table" below as a tab in a spreadsheet. The text after each
// table name lists the columns the database keeps an index on, so it can
// find things quickly. You can still store any other fields on a record.
//
// Index syntax:  first entry = primary key,  & = must be unique,
//                * = list of values,  [a+b] = combined index.
//
// HOW FUTURE CHANGES WORK: when a later stage needs a new table or index, we
// add a db.version(2).stores({...}) block below version 1. Dexie upgrades the
// database on your phone in place and your existing data stays.

import Dexie from 'dexie';

export const DB_NAME = 'BiggerBetterBlooms';
export const db = new Dexie(DB_NAME);

db.version(1).stores({
  // Stage 1: your plants.
  plants: 'id, &tagNumber, genus, kind, status, locationId, updatedAt',

  // Tag numbers that were used before and must never be handed out again
  // (for example, a deleted plant's number may still be written on an old tag).
  retiredTags: 'tagNumber',

  // Key/value settings: last backup time, theme, preferences...
  settings: 'key',

  // One saved copy of your data, taken automatically just before a restore
  // replaces everything. This makes "Undo last restore" possible.
  snapshots: 'id',

  // ---- Prepared now, used in later stages ----
  // Growing spots: windowsill, grow light, outside...
  locations: 'id, name, kind',
  // Everything that happens to a plant: watered, fertilized, spike spotted,
  // first flower, repotted, pest, treatment... A photo is optional evidence
  // attached to an event.
  events: 'id, plantId, type, date, cycleId, [plantId+date], [plantId+type]',
  // Photos, with the date the picture was taken and their tags.
  photos: 'id, plantId, takenAt, eventId, cycleId, *tags',
  // Groups of related events, e.g. one bloom cycle: spike -> buds -> flowers -> spent.
  cycles: 'id, plantId, kind, startDate, [plantId+kind]',
  // Reminders: per plant or for the whole collection.
  reminders: 'id, plantId, type, nextDue',
});

// Ask Safari to keep this app's data permanently. Without this, browsers can
// clear website data when the device is low on space.
export async function requestPersistentStorage() {
  try {
    if (navigator.storage?.persisted && (await navigator.storage.persisted())) return true;
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch { /* not supported: fine */ }
  return false;
}

export async function getSetting(key, fallback = null) {
  const row = await db.settings.get(key);
  return row ? row.value : fallback;
}

export async function setSetting(key, value) {
  await db.settings.put({ key, value });
}

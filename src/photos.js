// Photos: adding, listing, editing and deleting a plant's pictures.
//
// Each photo is shrunk before it is saved (an iPhone photo is 3–5 MB; ours
// are about 0.5 MB and still sharp full screen), and a small preview is kept
// next to it so photo grids load fast. Your originals in the Photos app are
// never changed.

import { db } from './db.js';
import { newId, todayISO, isISODate } from './util.js';

export const PHOTO_MAX_EDGE = 2048;   // longest side of the saved photo, in pixels
export const THUMB_EDGE = 400;        // longest side of the preview

// Quick tags. The keys are what is saved; the labels are what you see.
export const PHOTO_TAGS = {
  bloom: '🌸 Bloom',
  growth: '🌱 New growth',
  roots: '🪴 Roots',
  pest: '🐛 Pest / problem',
  repot: '🔄 Repot',
  label: '🏷️ Label',
};

// ---------- Showing pictures on the page ----------
// A picture stored in the database becomes a temporary address the page can
// show. These addresses use memory, so they are released when you leave the
// screen (the router calls releaseObjectUrls).

const liveUrls = new Set();
export function objectUrl(blob) {
  if (!(blob instanceof Blob)) return '';
  const url = URL.createObjectURL(blob);
  liveUrls.add(url);
  return url;
}
export function releaseObjectUrls() {
  for (const url of liveUrls) URL.revokeObjectURL(url);
  liveUrls.clear();
}

// ---------- Reading the date a photo was taken ----------
// Phone photos carry hidden details ("EXIF"), including the date and time the
// picture was taken. We read just that date. Returns "YYYY-MM-DD" or null.

export async function readTakenDate(file) {
  try {
    const buf = await file.slice(0, 256 * 1024).arrayBuffer();
    return exifDate(new DataView(buf));
  } catch {
    return null;
  }
}

function exifDate(v) {
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return null; // not a JPEG
  let pos = 2;
  while (pos + 4 <= v.byteLength) {
    if (v.getUint8(pos) !== 0xff) return null;
    const marker = v.getUint8(pos + 1);
    const size = v.getUint16(pos + 2);
    if (marker === 0xda || marker === 0xd9) return null; // image data started: no EXIF
    if (marker === 0xe1 && pos + 10 <= v.byteLength && v.getUint32(pos + 4) === 0x45786966) { // "Exif"
      return tiffDate(v, pos + 10, Math.min(v.byteLength, pos + 2 + size));
    }
    pos += 2 + size;
  }
  return null;
}

function tiffDate(v, start, end) {
  const little = v.getUint16(start) === 0x4949; // "II" = little-endian
  const u16 = (o) => v.getUint16(start + o, little);
  const u32 = (o) => v.getUint32(start + o, little);
  const inRange = (o, n) => start + o + n <= end;

  const readTags = (ifd) => {
    const tags = new Map();
    if (!inRange(ifd, 2)) return tags;
    const count = u16(ifd);
    for (let i = 0; i < count; i++) {
      const e = ifd + 2 + i * 12;
      if (!inRange(e, 12)) break;
      tags.set(u16(e), { type: u16(e + 2), count: u32(e + 4), at: e + 8 });
    }
    return tags;
  };
  const ascii = (t) => {
    if (!t || t.type !== 2) return null;
    const off = t.count > 4 ? u32(t.at) : t.at;
    if (!inRange(off, t.count)) return null;
    let s = '';
    for (let i = 0; i < t.count; i++) {
      const c = v.getUint8(start + off + i);
      if (!c) break;
      s += String.fromCharCode(c);
    }
    return s;
  };
  const toISO = (s) => {
    const m = /^(\d{4}):(\d{2}):(\d{2})/.exec(s || '');
    if (!m || m[1] === '0000') return null;
    const iso = `${m[1]}-${m[2]}-${m[3]}`;
    return isISODate(iso) ? iso : null;
  };

  const ifd0 = readTags(u32(4));
  const exifPtr = ifd0.get(0x8769);
  if (exifPtr) {
    const exif = readTags(u32(exifPtr.at));
    const found = toISO(ascii(exif.get(0x9003))) || toISO(ascii(exif.get(0x9004)));
    if (found) return found;
  }
  return toISO(ascii(ifd0.get(0x0132)));
}

function fileDate(file) {
  if (!file.lastModified) return null;
  const d = new Date(file.lastModified);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ---------- Shrinking pictures ----------

async function loadImage(file) {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Couldn’t open “${file.name || 'photo'}”. Try a JPEG or PNG.`));
      img.src = url;
    });
  } finally {
    // The picture is already decoded once onload has fired.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

function shrink(img, maxEdge, quality) {
  const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // see-through PNGs get a white background
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      // Free the canvas memory right away (iPhone Safari limits it).
      canvas.width = 0; canvas.height = 0;
      if (blob) resolve({ blob, width: Math.round(img.naturalWidth * scale), height: Math.round(img.naturalHeight * scale) });
      else reject(new Error('Couldn’t process this photo.'));
    }, 'image/jpeg', quality);
  });
}

// Turns one picked file into a photo record (not saved yet).
export async function preparePhoto(file, { plantId, tags = [] } = {}) {
  const [img, taken] = await Promise.all([loadImage(file), readTakenDate(file)]);
  const full = await shrink(img, PHOTO_MAX_EDGE, 0.85);
  const thumb = await shrink(img, THUMB_EDGE, 0.8);
  const now = Date.now();
  return {
    id: newId(),
    plantId,
    image: full.blob,
    thumb: thumb.blob,
    width: full.width,
    height: full.height,
    bytes: full.blob.size + thumb.blob.size,
    takenAt: taken || fileDate(file) || todayISO(),
    caption: '',
    tags: [...new Set(tags.filter((t) => t in PHOTO_TAGS))],
    eventId: null,    // later: link to a care-log entry
    cycleId: null,    // later: link to a bloom cycle
    createdAt: now,
    updatedAt: now,
  };
}

// ---------- Saving and reading ----------

// Adds pictures to a plant, one at a time (gentle on iPhone memory).
// onProgress(done, total) is called after each one. If the plant has no cover
// photo yet, the first new photo becomes the cover (unless setCover is false).
// Returns { added, failed: [{ name, message }] }.
export async function addPhotos(plantId, files, { tags = [], setCover = true, onProgress } = {}) {
  const added = [];
  const failed = [];
  let i = 0;
  for (const file of files) {
    try {
      const photo = await preparePhoto(file, { plantId, tags });
      await db.photos.add(photo);
      added.push(photo);
    } catch (err) {
      failed.push({ name: file.name || 'photo', message: err.message });
    }
    onProgress?.(++i, files.length);
  }
  if (setCover && added.length) {
    await db.transaction('rw', db.plants, db.photos, async () => {
      const plant = await db.plants.get(plantId);
      if (plant && !(plant.coverPhotoId && (await db.photos.get(plant.coverPhotoId)))) {
        await db.plants.update(plantId, { coverPhotoId: newest(added).id, updatedAt: Date.now() });
      }
    });
  }
  return { added, failed };
}

// Newest first: by the date taken, then by when it was added.
export const byNewest = (a, b) => (b.takenAt || '').localeCompare(a.takenAt || '') || b.createdAt - a.createdAt;
const newest = (list) => [...list].sort(byNewest)[0];

export async function listPhotos(plantId) {
  const list = await db.photos.where('plantId').equals(plantId).toArray();
  return list.sort(byNewest);
}

// Small preview pictures for many plants at once (for the home screen).
// Returns a Map of plantId -> preview picture.
export async function coverThumbs(plants) {
  const withCover = plants.filter((p) => p.coverPhotoId);
  const photos = await db.photos.bulkGet(withCover.map((p) => p.coverPhotoId));
  const out = new Map();
  photos.forEach((ph, i) => { if (ph?.thumb) out.set(withCover[i].id, ph.thumb); });
  return out;
}

export async function getCoverPhoto(plant) {
  return plant.coverPhotoId ? (await db.photos.get(plant.coverPhotoId)) || null : null;
}

export async function updatePhoto(id, changes) {
  const clean = {};
  if ('caption' in changes) clean.caption = String(changes.caption ?? '').trim();
  if ('takenAt' in changes && isISODate(changes.takenAt)) clean.takenAt = changes.takenAt;
  if ('tags' in changes) clean.tags = [...new Set(changes.tags.filter((t) => t in PHOTO_TAGS))];
  clean.updatedAt = Date.now();
  await db.photos.update(id, clean);
  return db.photos.get(id);
}

export async function setCoverPhoto(plantId, photoId) {
  await db.plants.update(plantId, { coverPhotoId: photoId, updatedAt: Date.now() });
}

// Deletes a photo. If it was the cover, the newest remaining photo that isn't
// a label shot becomes the cover (or none).
export async function deletePhoto(id) {
  await db.transaction('rw', db.plants, db.photos, async () => {
    const photo = await db.photos.get(id);
    if (!photo) return;
    await db.photos.delete(id);
    const plant = await db.plants.get(photo.plantId);
    if (plant?.coverPhotoId === id) {
      const rest = (await db.photos.where('plantId').equals(photo.plantId).toArray()).sort(byNewest);
      const next = rest.find((p) => !p.tags?.includes('label')) || null;
      await db.plants.update(plant.id, { coverPhotoId: next ? next.id : null, updatedAt: Date.now() });
    }
  });
}

// How many photos there are and roughly how much space they use.
export async function photoStorage() {
  let count = 0;
  let bytes = 0;
  await db.photos.each((p) => {
    count++;
    bytes += p.bytes || (p.image?.size || 0) + (p.thumb?.size || 0);
  });
  return { count, bytes };
}

export function formatBytes(n) {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

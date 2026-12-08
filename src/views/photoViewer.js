// Full-screen photo viewer: swipe between a plant's photos, and edit each
// photo's date, caption and tags, make it the cover, or delete it.

import { html, formatDate, toast } from '../util.js';
import { PHOTO_TAGS, objectUrl, updatePhoto, setCoverPhoto, deletePhoto } from '../photos.js';

// photos: newest first. onClose(changed) is called when the viewer closes.
export function openViewer(root, { plant, photos, index = 0, onClose }) {
  let i = Math.min(Math.max(0, index), photos.length - 1);
  let coverId = plant.coverPhotoId;
  let changed = false;
  const urls = new Map();
  const urlFor = (p) => {
    if (!urls.has(p.id)) urls.set(p.id, objectUrl(p.image || p.thumb));
    return urls.get(p.id);
  };

  const el = document.createElement('div');
  el.className = 'viewer';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Photo viewer');
  root.appendChild(el);
  document.body.classList.add('viewer-open');
  const before = document.activeElement;

  function draw() {
    const p = photos[i];
    const isCover = p.id === coverId;
    el.innerHTML = html`
      <div class="viewer-top">
        <button class="viewer-btn" id="v-close">Done</button>
        <span class="viewer-count">${photos.length > 1 ? `${i + 1} of ${photos.length}` : ''}</span>
        <span class="viewer-date">${formatDate(p.takenAt)}</span>
      </div>
      <div class="viewer-stage" id="v-stage">
        <img src="${urlFor(p)}" alt="${p.caption || 'Photo of the plant'}" id="v-img">
        ${photos.length > 1 ? html`
          <button class="viewer-nav prev" id="v-prev" aria-label="Previous photo" ${i === 0 ? 'disabled' : ''}>‹</button>
          <button class="viewer-nav next" id="v-next" aria-label="Next photo" ${i === photos.length - 1 ? 'disabled' : ''}>›</button>` : ''}
      </div>
      <div class="viewer-panel">
        <div class="two-col">
          <label class="field">
            <span class="label">Date taken</span>
            <input type="date" id="v-date" value="${p.takenAt}" max="9999-12-31">
          </label>
          <div class="field">
            <span class="label">Cover</span>
            ${isCover
              ? html`<span class="btn small block cover-on" aria-live="polite">★ Cover photo</span>`
              : html`<button class="btn small block" id="v-cover">☆ Set as cover</button>`}
          </div>
        </div>
        <label class="field">
          <span class="label">Caption</span>
          <input id="v-caption" value="${p.caption}" placeholder="e.g. first spike!" autocomplete="off" enterkeyhint="done">
        </label>
        <div class="chips" role="group" aria-label="Tags">
          ${Object.entries(PHOTO_TAGS).map(([key, label]) => html`
            <button class="chip" data-tag="${key}" aria-pressed="${String(p.tags.includes(key))}">${label}</button>`)}
        </div>
        <button class="btn danger block" id="v-delete">Delete photo</button>
      </div>`;

    el.querySelector('#v-close').addEventListener('click', close);
    el.querySelector('#v-prev')?.addEventListener('click', () => go(-1));
    el.querySelector('#v-next')?.addEventListener('click', () => go(1));

    el.querySelector('#v-date').addEventListener('change', async (e) => {
      if (!e.target.value) { e.target.value = p.takenAt; return; }
      await save({ takenAt: e.target.value });
      el.querySelector('.viewer-date').textContent = formatDate(p.takenAt);
    });
    const caption = el.querySelector('#v-caption');
    caption.addEventListener('change', () => save({ caption: caption.value }));
    caption.addEventListener('keydown', (e) => { if (e.key === 'Enter') caption.blur(); });

    el.querySelectorAll('[data-tag]').forEach((b) => b.addEventListener('click', async () => {
      const key = b.dataset.tag;
      const tags = p.tags.includes(key) ? p.tags.filter((t) => t !== key) : [...p.tags, key];
      b.setAttribute('aria-pressed', String(tags.includes(key)));
      await save({ tags });
    }));

    el.querySelector('#v-cover')?.addEventListener('click', async () => {
      await setCoverPhoto(plant.id, p.id);
      coverId = p.id;
      changed = true;
      toast('Cover photo set ★');
      draw();
    });

    el.querySelector('#v-delete').addEventListener('click', async () => {
      if (!confirm('Delete this photo?\n\nThis can’t be undone. (Your original in the Photos app is not affected.)')) return;
      await deletePhoto(p.id);
      changed = true;
      photos.splice(i, 1);
      toast('Photo deleted');
      if (!photos.length) { close(); return; }
      i = Math.min(i, photos.length - 1);
      draw();
    });

    // Swipe left / right to move between photos.
    const stage = el.querySelector('#v-stage');
    let startX = null;
    let startY = null;
    stage.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) { startX = null; return; }
      startX = e.touches[0].clientX; startY = e.touches[0].clientY;
    }, { passive: true });
    stage.addEventListener('touchend', (e) => {
      if (startX == null) return;
      const dx = e.changedTouches[0].clientX - startX;
      const dy = e.changedTouches[0].clientY - startY;
      startX = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
    });

    el.querySelector('#v-close').focus({ preventScroll: true });

    async function save(changes) {
      const updated = await updatePhoto(p.id, changes);
      Object.assign(p, updated);
      changed = true;
    }
  }

  function go(step) {
    const next = i + step;
    if (next < 0 || next >= photos.length) return;
    // Save a caption that is still being typed before moving on.
    document.activeElement?.blur?.();
    i = next;
    draw();
  }

  function onKey(e) {
    if (e.target.tagName === 'INPUT') return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft') go(-1);
    else if (e.key === 'ArrowRight') go(1);
  }
  document.addEventListener('keydown', onKey);

  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    // Let a pending caption save finish first.
    document.activeElement?.blur?.();
    await new Promise((r) => setTimeout(r, 50));
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('hashchange', closeQuietly);
    document.body.classList.remove('viewer-open');
    el.remove();
    before?.focus?.({ preventScroll: true });
    onClose?.(changed);
  }
  // Leaving the page (e.g. swiping back) closes the viewer too.
  function closeQuietly() {
    closed = true;
    document.removeEventListener('keydown', onKey);
    document.body.classList.remove('viewer-open');
    el.remove();
  }
  window.addEventListener('hashchange', closeQuietly, { once: true });

  draw();
}

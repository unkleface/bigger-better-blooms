// Backup & restore screen.

import {
  buildBackupFile, markBackedUp, getLastBackupAt, readBackupFile,
  restoreReplace, restoreMerge, getRestoreSnapshot, undoLastRestore,
} from '../backup.js';
import { html, formatDateTime, plural, toast, daysBetween } from '../util.js';
import { requestPersistentStorage } from '../db.js';
import { photoStorage, formatBytes } from '../photos.js';

const isAppleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export async function renderBackup(root) {
  const lastBackupAt = await getLastBackupAt();
  const snapshot = await getRestoreSnapshot();
  const persisted = await requestPersistentStorage();
  const photoInfo = await photoStorage();
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

  root.innerHTML = html`
    <header class="page-head"><h1>Backup &amp; restore</h1></header>

    <section class="card">
      <h2>Back up</h2>
      <p>Saves your whole collection to one file. Keep it somewhere safe, such as iCloud Drive, so you never lose your plants.</p>
      <p class="muted small">Last backup: <strong id="last-backup">${lastBackupAt ? `${formatDateTime(lastBackupAt)} (${daysBetween(lastBackupAt) === 0 ? 'today' : `${plural(daysBetween(lastBackupAt), 'day')} ago`})` : 'never'}</strong></p>
      ${photoInfo.count ? html`
        <label class="switch-row">
          <span>Include photos <span class="muted small">(${plural(photoInfo.count, 'photo')}, about ${formatBytes(photoInfo.bytes * 1.34)})</span></span>
          <input type="checkbox" role="switch" id="with-photos" checked>
        </label>
        <p class="hint">Turn off for a small, quick backup of just your plant details.</p>` : ''}
      <button class="btn primary block" id="make">Create backup file</button>
      <div id="ready" hidden>
        <p class="ok-text" id="ready-text"></p>
        <button class="btn primary block" id="share" hidden>${isAppleMobile ? 'Save to Files / Share…' : 'Share…'}</button>
        <a class="btn block" id="download">Download file</a>
        ${isAppleMobile ? html`<p class="hint">Tip: tap “Save to Files” and pick iCloud Drive.</p>` : ''}
      </div>
    </section>

    <section class="card">
      <h2>Restore</h2>
      <p>Load a backup file you made earlier.</p>
      <label class="btn block file-btn">
        Choose backup file…
        <input type="file" id="file" class="sr-only">
      </label>
      <div id="restore-panel" hidden></div>
      ${snapshot ? html`
        <div class="undo-box">
          <p class="small">Before your last restore (${formatDateTime(snapshot.createdAt)}), a safety copy of ${plural(snapshot.plants, 'plant')} was saved.</p>
          <button class="btn block" id="undo">Undo last restore</button>
        </div>` : ''}
    </section>

    <section class="card">
      <h2>Good to know</h2>
      <ul class="tips">
        <li>Your data is stored only on this device, inside this app. Nothing is uploaded anywhere.</li>
        <li>On iPhone, the Home Screen app and Safari keep <strong>separate</strong> data. Use one of them for your real collection; to move data between them, back up in one and restore in the other.</li>
        <li>Storage protection: <strong>${persisted ? 'on: the device will keep this data' : standalone ? 'not confirmed by this device' : 'off: add the app to your Home Screen for the best protection'}</strong>.</li>
        ${photoInfo.count ? html`<li>Photos stored in this app: <strong>${plural(photoInfo.count, 'photo')}, ${formatBytes(photoInfo.bytes)}</strong>. Your originals in the Photos app are separate and never changed.</li>` : ''}
        <li>Back up regularly. The home screen reminds you after ${plural(14, 'day')}.</li>
      </ul>
    </section>
  `;

  // ---- Back up ----
  // Step 1 builds the file; step 2 (a separate tap) shares it. iPhone Safari
  // only opens the Share sheet directly from a tap, so this two-step flow is
  // the reliable way.
  let file = null;
  let url = null;
  const ready = root.querySelector('#ready');
  const shareBtn = root.querySelector('#share');
  const dl = root.querySelector('#download');

  root.querySelector('#make').addEventListener('click', async (e) => {
    e.target.disabled = true;
    e.target.textContent = 'Preparing…';
    try {
      const includePhotos = root.querySelector('#with-photos')?.checked ?? true;
      const result = await buildBackupFile({ includePhotos });
      file = result.file;
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(file);
      dl.href = url;
      dl.download = file.name;
      root.querySelector('#ready-text').textContent = `✓ Ready: ${file.name} (${plural(result.data.counts.plants, 'plant')}${result.data.counts.photos ? `, ${plural(result.data.counts.photos, 'photo')}` : ''}, ${formatBytes(file.size)})`;
      shareBtn.hidden = !(navigator.canShare && navigator.canShare({ files: [file] }));
      ready.hidden = false;
      e.target.textContent = 'Create a fresh backup file';
    } catch (err) {
      toast(`Backup failed: ${err.message}`);
      e.target.textContent = 'Create backup file';
    } finally {
      e.target.disabled = false;
    }
  });

  shareBtn.addEventListener('click', async () => {
    try {
      await navigator.share({ files: [file], title: 'Bigger, Better Blooms backup' });
      await markBackedUp();
      toast('Backup saved ✓');
      renderBackupStatus();
    } catch (err) {
      if (err.name !== 'AbortError') toast(`Sharing failed: ${err.message}`);
    }
  });

  dl.addEventListener('click', async () => {
    await markBackedUp();
    setTimeout(() => toast('Backup downloaded ✓'), 300);
    renderBackupStatus();
  });

  async function renderBackupStatus() {
    const t = await getLastBackupAt();
    const el = root.querySelector('#last-backup');
    if (el && t) el.textContent = `${formatDateTime(t)} (today)`;
  }

  // ---- Restore ----
  const panel = root.querySelector('#restore-panel');
  root.querySelector('#file').addEventListener('change', async (e) => {
    const chosen = e.target.files?.[0];
    e.target.value = '';
    if (!chosen) return;
    const result = await readBackupFile(chosen);
    panel.hidden = false;
    if (!result.ok) {
      panel.innerHTML = html`<p class="form-error">${result.error}</p>`;
      return;
    }
    const { summary, data } = result;
    panel.innerHTML = html`
      <div class="restore-summary">
        <p><strong>${chosen.name}</strong></p>
        <p>${plural(summary.plants, 'plant')}${summary.photos ? `, ${plural(summary.photos, 'photo')}` : ''}${summary.other ? `, ${plural(summary.other, 'other record')}` : ''}${summary.exportedAt ? ` · made ${formatDateTime(summary.exportedAt)}` : ''}</p>
        ${summary.photosIncluded ? '' : html`<p class="small muted">Made without photos. Photos already on this device are kept.</p>`}
      </div>
      <button class="btn block" id="merge">Add missing plants only</button>
      <p class="hint">Keeps everything already here and adds plants from the file that aren’t on this device.</p>
      <button class="btn danger block" id="replace">Replace everything</button>
      <p class="hint">Makes this device match the file exactly. A safety copy is saved first, so you can undo.</p>
    `;
    panel.querySelector('#merge').addEventListener('click', async () => {
      try {
        const r = await restoreMerge(data);
        let msg = `Added ${plural(r.plantsAdded, 'plant')}.`;
        if (r.plantsSkipped) msg += ` ${plural(r.plantsSkipped, 'plant')} already here, left as is.`;
        if (r.renumbered.length) {
          msg += `\n\nThese tag numbers were already taken on this device, so they got new numbers (update the plant tags):\n`
            + r.renumbered.map((x) => `• ${x.name}: #${x.from} → #${x.to}`).join('\n');
        }
        alert(msg);
        location.hash = '#/';
      } catch (err) {
        panel.insertAdjacentHTML('beforeend', html`<p class="form-error">Restore failed: ${err.message}. Nothing was changed.</p>`.toString());
      }
    });
    panel.querySelector('#replace').addEventListener('click', async () => {
      if (!confirm(`Replace everything on this device with the ${plural(summary.plants, 'plant')} in this file?\n\nA safety copy of your current data is kept so you can undo.`)) return;
      try {
        const r = await restoreReplace(data);
        alert(`Restored ${plural(r.plantsAdded, 'plant')}.`);
        location.hash = '#/';
      } catch (err) {
        panel.insertAdjacentHTML('beforeend', html`<p class="form-error">Restore failed: ${err.message}. Nothing was changed.</p>`.toString());
      }
    });
  });

  root.querySelector('#undo')?.addEventListener('click', async () => {
    if (!confirm('Put back your data exactly as it was before the last restore?')) return;
    try {
      await undoLastRestore();
      alert('Your data is back to how it was before the last restore.');
      location.hash = '#/';
    } catch (err) {
      toast(err.message);
    }
  });
}

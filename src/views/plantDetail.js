// One plant's page: all its details, with buttons to edit or delete it.

import {
  getPlant, deletePlant, setInBloom, displayName, scientificNameHtml,
  PLANT_KINDS, PLANT_STATUSES, LIGHT_PRESETS,
} from '../plants.js';
import { html, formatDate, formatMoney, formatNumber, formatDateTime, toast, plural } from '../util.js';
import { navigate } from '../router.js';
import { listPhotos, addPhotos, objectUrl, releaseObjectUrls, PHOTO_TAGS } from '../photos.js';
import { openViewer } from './photoViewer.js';
import { BASIS_TEXT, hostOf } from '../care.js';

const isoDay = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function lightText(light) {
  const { minFc, maxFc } = light || {};
  if (minFc == null && maxFc == null) return '';
  let text;
  if (minFc != null && maxFc != null) text = minFc === maxFc ? `${formatNumber(minFc)} fc` : `${formatNumber(minFc)}–${formatNumber(maxFc)} fc`;
  else if (minFc != null) text = `At least ${formatNumber(minFc)} fc`;
  else text = `Up to ${formatNumber(maxFc)} fc`;
  const preset = LIGHT_PRESETS.find((p) => p.minFc === minFc && p.maxFc === maxFc);
  return preset ? `${text} (${preset.label})` : text;
}

// One labelled line. Empty values show "Not recorded" so you can see what's missing.
function row(label, value, { multiline = false } = {}) {
  const has = value !== '' && value != null;
  return html`
    <div class="field-row">
      <dt>${label}</dt>
      <dd class="${has ? (multiline ? 'multiline' : '') : 'muted'}">${has ? value : 'Not recorded'}</dd>
    </div>`;
}

export async function renderPlantDetail(root, id, { scrollTo } = {}) {
  const p = await getPlant(id);
  if (!p) {
    root.innerHTML = html`
      <header class="page-head with-back"><a class="back" href="#/">‹ Collection</a></header>
      <section class="card center"><h2>Plant not found</h2><p class="muted">It may have been deleted.</p>
      <a class="btn primary" href="#/">Back to collection</a></section>`;
    return;
  }

  const name = displayName(p);
  const hasSci = p.genus || p.species || p.hybridName;
  const photos = await listPhotos(p.id);
  const cover = photos.find((ph) => ph.id === p.coverPhotoId);
  const tagIcons = (ph) => ph.tags.map((t) => PHOTO_TAGS[t]?.split(' ')[0]).join('');
  releaseObjectUrls(); // free the pictures from the last time this page was drawn

  root.innerHTML = html`
    <header class="page-head with-back">
      <a class="back" href="#/">‹ Collection</a>
      <a class="btn small" href="#/plant/${p.id}/edit">Edit</a>
    </header>

    <section class="card hero${cover ? ' has-cover' : ''}">
      ${cover ? html`
        <button class="cover-photo" data-open="${cover.id}" aria-label="Open cover photo">
          <img src="${objectUrl(cover.image || cover.thumb)}" alt="${cover.caption || name}">
        </button>` : ''}
      <div class="tag-big" aria-label="Tag number ${p.tagNumber}"><span>TAG</span>#${p.tagNumber}</div>
      <h1 class="plant-title">${name}</h1>
      ${hasSci && p.name ? html`<p class="sci big">${scientificNameHtml(p)}</p>` : ''}
      <p class="badges">
        <span class="pill">${PLANT_KINDS[p.kind]}</span>
        ${p.status !== 'active' ? html`<span class="pill muted-pill">${PLANT_STATUSES[p.status]}</span>` : ''}
      </p>
      <label class="switch-row">
        <span>🌸 In bloom now</span>
        <input type="checkbox" role="switch" id="bloom" ${p.inBloom ? 'checked' : ''}>
      </label>
    </section>

    <section class="card" id="photos-card">
      <div class="card-head">
        <h2>Photos${photos.length ? html` <span class="count">${photos.length}</span>` : ''}</h2>
        <label class="btn small primary file-btn" id="photo-add">
          ＋ Add photos
          <input type="file" id="photo-file" accept="image/*" multiple class="sr-only">
        </label>
      </div>
      <p class="hint" id="photo-status" role="status"></p>
      ${photos.length ? html`
        <ul class="photo-grid">
          ${photos.map((ph) => html`
            <li><button class="thumb" data-open="${ph.id}" aria-label="Photo from ${formatDate(ph.takenAt)}${ph.caption ? `: ${ph.caption}` : ''}">
              <img src="${objectUrl(ph.thumb || ph.image)}" alt="" loading="lazy">
              ${ph.id === p.coverPhotoId ? html`<span class="thumb-cover" title="Cover photo">★</span>` : ''}
              ${ph.tags.length ? html`<span class="thumb-tags">${tagIcons(ph)}</span>` : ''}
            </button></li>`)}
        </ul>` : html`
        <p class="muted small">No photos yet. Take one now, or pick some from your library. The first one becomes the plant’s cover photo.</p>`}
    </section>

    <section class="card">
      <h2>Name</h2>
      <dl>
        ${row('Genus', p.genus ? html`<i>${p.genus}</i>` : '')}
        ${p.kind !== 'hybrid' ? row('Species', p.species ? html`<i>${p.species}</i>` : '') : ''}
        ${p.kind !== 'species' ? row('Hybrid (grex) name', p.hybridName) : ''}
        ${row('Cultivar', p.cultivar ? `‘${p.cultivar}’` : '')}
        ${p.parentage || p.kind === 'hybrid' ? row('Parentage', p.parentage) : ''}
      </dl>
    </section>

    <section class="card">
      <h2>Care</h2>
      <dl>
        ${row('Light', lightText(p.light))}
        ${row('Watering', p.watering, { multiline: true })}
        ${row('Fertilizer', p.fertilizer, { multiline: true })}
        ${row('Dormancy / rest', p.dormancy, { multiline: true })}
        ${row('Temperature', p.temperature, { multiline: true })}
        ${row('Humidity', p.humidity, { multiline: true })}
      </dl>
      ${p.careInfo ? html`
        <div class="care-info">
          <p class="small"><strong>Care sources</strong>${p.careInfo.lookedUpAt ? html` <span class="muted">· looked up ${formatDate(isoDay(p.careInfo.lookedUpAt))}</span>` : ''}</p>
          ${p.careInfo.summary || p.careInfo.basis ? html`<p class="small">${[BASIS_TEXT[p.careInfo.basis], p.careInfo.summary].filter(Boolean).join(' ')}${p.careInfo.confidence ? html` <span class="pill ${p.careInfo.confidence === 'low' ? 'muted-pill' : ''}">${p.careInfo.confidence} confidence</span>` : ''}</p>` : ''}
          ${p.careInfo.sources.length ? html`<ul class="source-list">${p.careInfo.sources.map((src) => html`<li><a href="${src.url}" target="_blank" rel="noopener noreferrer">${src.title || hostOf(src.url)}</a> <span class="muted small">${hostOf(src.url)}</span></li>`)}</ul>` : ''}
        </div>` : ''}
      <a class="btn block" href="#/plant/${p.id}/care">🔎 ${p.careInfo ? 'Look up care again' : 'Look up care'}</a>
    </section>

    <section class="card">
      <h2>Potting</h2>
      <dl>
        ${row('Last repotted', formatDate(p.lastRepotDate))}
        ${row('Potting mix', p.pottingMix, { multiline: true })}
      </dl>
    </section>

    <section class="card">
      <h2>Where it came from</h2>
      <dl>
        ${row('Purchase date', formatDate(p.acquired.date))}
        ${row('Source', p.acquired.source)}
        ${row('Price', formatMoney(p.acquired.priceCents, p.acquired.currency))}
      </dl>
    </section>

    <section class="card">
      <h2>Health</h2>
      <dl>${row('Pests & diseases', p.pestNotes, { multiline: true })}</dl>
    </section>

    ${p.notes ? html`<section class="card"><h2>Notes</h2><p class="multiline">${p.notes}</p></section>` : ''}

    <p class="muted small center">Added ${formatDateTime(p.createdAt)} · Updated ${formatDateTime(p.updatedAt)}</p>

    <div class="actions">
      <a class="btn primary block" href="#/plant/${p.id}/edit">Edit plant</a>
      <button class="btn danger block" id="delete">Delete plant</button>
    </div>
  `;

  // ---- Photos ----
  const rerender = (opts) => renderPlantDetail(root, id, opts);

  root.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => {
    openViewer(root, {
      plant: p,
      photos: [...photos],
      index: photos.findIndex((ph) => ph.id === b.dataset.open),
      onClose: (changed) => { if (changed) rerender({ scrollTo: 'keep' }); },
    });
  }));

  const fileInput = root.querySelector('#photo-file');
  fileInput.addEventListener('change', async () => {
    const files = [...fileInput.files];
    fileInput.value = '';
    if (!files.length) return;
    const label = root.querySelector('#photo-add');
    const status = root.querySelector('#photo-status');
    label.classList.add('busy');
    status.classList.remove('field-error');
    status.textContent = files.length === 1 ? 'Adding photo…' : `Adding photos… 0 of ${files.length}`;
    const { added, failed } = await addPhotos(p.id, files, {
      onProgress: (done, total) => { if (total > 1) status.textContent = `Adding photos… ${done} of ${total}`; },
    });
    label.classList.remove('busy');
    if (added.length) toast(`Added ${plural(added.length, 'photo')} 📷`);
    if (failed.length) {
      await rerender({ scrollTo: '#photos-card' });
      const s = root.querySelector('#photo-status');
      s.textContent = `${plural(failed.length, 'photo')} couldn’t be added: ${failed[0].message}`;
      s.classList.add('field-error');
      return;
    }
    rerender({ scrollTo: '#photos-card' });
  });

  if (scrollTo === 'keep') { /* stay where you were */ }
  else if (scrollTo) root.querySelector(scrollTo)?.scrollIntoView({ block: 'start' });

  root.querySelector('#bloom').addEventListener('change', async (e) => {
    await setInBloom(p.id, e.target.checked);
    toast(e.target.checked ? 'Marked as in bloom 🌸' : 'Marked as not in bloom');
  });

  root.querySelector('#delete').addEventListener('click', async () => {
    const ok = confirm(`Delete “${name}” (tag #${p.tagNumber})?\n\nThis can’t be undone. If you’re not sure, make a backup first.`);
    if (!ok) return;
    await deletePlant(p.id);
    toast(`Deleted ${name}`);
    navigate('#/', { replace: true });
  });
}

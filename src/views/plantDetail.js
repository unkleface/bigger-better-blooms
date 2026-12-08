// One plant's page: all its details, with buttons to edit or delete it.

import {
  getPlant, deletePlant, setInBloom, displayName, scientificNameHtml,
  PLANT_KINDS, PLANT_STATUSES, LIGHT_PRESETS,
} from '../plants.js';
import { html, formatDate, formatMoney, formatNumber, formatDateTime, toast } from '../util.js';
import { navigate } from '../router.js';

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

export async function renderPlantDetail(root, id) {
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

  root.innerHTML = html`
    <header class="page-head with-back">
      <a class="back" href="#/">‹ Collection</a>
      <a class="btn small" href="#/plant/${p.id}/edit">Edit</a>
    </header>

    <section class="card hero">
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
      </dl>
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

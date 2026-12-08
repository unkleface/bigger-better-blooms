// Review screen for a photo that showed several plants (a list, spreadsheet
// screenshot or receipt). Nothing is saved until you tap "Add selected".

import {
  blankPlant, normalizePlant, savePlant, listPlants, generateTagNumber, checkTagNumber,
  scientificNameHtml, scientificNameText, displayName,
} from '../plants.js';
import { html, formatDate, formatMoney, plural, toast } from '../util.js';
import { navigate } from '../router.js';

let pending = null;

export function setPendingImport(result) {
  pending = result;
}

const sameKey = (p) => scientificNameText(p).toLowerCase().replace(/['‘’]/g, '');

export async function renderImportReview(root) {
  if (!pending) { navigate('#/new', { replace: true }); return; }
  const existing = await listPlants();
  const existingKeys = new Map(existing.map((p) => [sameKey(p), p]));

  const rows = pending.plants.map((data) => {
    const plant = normalizePlant({ ...blankPlant(), ...data, acquired: { ...blankPlant().acquired, ...(data.acquired || {}) } });
    const dup = sameKey(plant) ? existingKeys.get(sameKey(plant)) : null;
    return { plant, dup, checked: !dup };
  });

  root.innerHTML = html`
    <header class="page-head with-back">
      <a class="back" href="#/new">‹ Back</a>
      <h1 class="head-title">Review plants</h1>
      <span style="width:60px"></span>
    </header>

    <p>Claude found <strong>${plural(rows.length, 'plant')}</strong>. ${pending.message || ''}</p>
    <p class="hint">Untick any you don’t want. Each gets a new tag number (or the one written on its tag). You can edit details on each plant’s page afterwards.</p>

    <ul class="review-list">
      ${rows.map((r, i) => html`
        <li class="card review-row">
          <label class="review-check">
            <input type="checkbox" data-i="${i}" ${r.checked ? 'checked' : ''}>
            <span class="review-text">
              <span class="plant-name">${displayName(r.plant)}</span>
              ${r.plant.name && scientificNameText(r.plant) ? html`<span class="sci">${scientificNameHtml(r.plant)}</span>` : ''}
              <span class="muted small">${[
                r.plant.acquired.source,
                formatDate(r.plant.acquired.date),
                formatMoney(r.plant.acquired.priceCents, r.plant.acquired.currency),
                r.plant.light.minFc != null ? `${r.plant.light.minFc}–${r.plant.light.maxFc ?? ''} fc` : '',
              ].filter(Boolean).join(' · ')}</span>
              ${r.dup ? html`<span class="warn-text small">Possible duplicate of #${r.dup.tagNumber} ${displayName(r.dup)}</span>` : ''}
            </span>
          </label>
        </li>`)}
    </ul>

    <div class="actions">
      <button class="btn primary block" id="add">Add selected</button>
      <a class="btn block" href="#/new">Cancel</a>
    </div>
  `;

  const addBtn = root.querySelector('#add');
  const updateCount = () => {
    const n = root.querySelectorAll('.review-check input:checked').length;
    addBtn.textContent = n ? `Add ${plural(n, 'plant')}` : 'Nothing selected';
    addBtn.disabled = n === 0;
  };
  root.querySelectorAll('.review-check input').forEach((c) => c.addEventListener('change', updateCount));
  updateCount();

  addBtn.addEventListener('click', async () => {
    addBtn.disabled = true;
    let added = 0;
    const renumbered = [];
    for (const input of root.querySelectorAll('.review-check input:checked')) {
      const { plant } = rows[Number(input.dataset.i)];
      if (!plant.tagNumber || !(await checkTagNumber(plant.tagNumber, plant.id)).ok) {
        if (plant.tagNumber) renumbered.push(`${displayName(plant)}: #${plant.tagNumber} was taken`);
        plant.tagNumber = await generateTagNumber();
      }
      await savePlant(plant);
      added++;
    }
    pending = null;
    toast(`Added ${plural(added, 'plant')} 🌱`);
    if (renumbered.length) alert(`These got new tag numbers because theirs were already used:\n${renumbered.join('\n')}`);
    navigate('#/', { replace: true });
  });
}

// The add / edit form.

import {
  blankPlant, getPlant, savePlant, listPlants, generateTagNumber, checkTagNumber,
  displayName, normalizePlant, TAG_PATTERN, PLANT_KINDS, PLANT_STATUSES, LIGHT_PRESETS, COMMON_GENERA,
} from '../plants.js';
import { html, raw, centsToInput, parsePriceToCents, toast } from '../util.js';
import { navigate } from '../router.js';
import { hasApiKey, readPlantsFromImages, lookUpCare } from '../ai.js';
import { careRequestText, parseCareAnswer, CARE_FIELDS, BASIS_TEXT, hostOf } from '../care.js';
import { setPendingImport } from './importReview.js';
import { addPhotos, objectUrl } from '../photos.js';

export async function renderPlantForm(root, id, { focus } = {}) {
  const isNew = !id;
  let plant;
  if (isNew) {
    plant = blankPlant();
    plant.tagNumber = await generateTagNumber();
  } else {
    plant = await getPlant(id);
    if (!plant) { navigate('#/', { replace: true }); return; }
  }
  const all = await listPlants();
  const genera = [...new Set([...all.map((p) => p.genus).filter(Boolean), ...COMMON_GENERA])].sort();
  const sources = [...new Set(all.map((p) => p.acquired?.source).filter(Boolean))].sort();
  const mixes = [...new Set(all.map((p) => p.pottingMix).filter(Boolean))].sort();
  const cancelHref = isNew ? '#/' : `#/plant/${plant.id}`;
  const aiReady = await hasApiKey();

  const text = (name, label, value, attrs = '') => html`
    <label class="field">
      <span class="label">${label}</span>
      <input name="${name}" value="${value ?? ''}" ${raw(attrs)}>
    </label>`;
  const area = (name, label, value, placeholder = '') => html`
    <label class="field">
      <span class="label">${label}</span>
      <textarea name="${name}" rows="2" placeholder="${placeholder}">${value ?? ''}</textarea>
    </label>`;

  root.innerHTML = html`
    <header class="page-head with-back">
      <a class="back" href="${cancelHref}">‹ Cancel</a>
      <h1 class="head-title">${isNew ? 'New plant' : 'Edit plant'}</h1>
      <button class="btn small primary" type="submit" form="plant-form">Save</button>
    </header>

    <form id="plant-form" novalidate>
      <div class="form-error" id="form-error" role="alert" hidden></div>

      <section class="card ai-card">
        <label class="btn primary block ai-btn" id="ai-label">
          📷 Add photos
          <input type="file" id="ai-file" accept="image/*" multiple class="sr-only">
        </label>
        <p class="hint" id="ai-status">${aiReady
          ? 'Take or choose photos of the flower or plant, its tag, a receipt or a care sheet. Claude fills in what it can.'
          : raw(html`Photos are saved with the plant. Add your Anthropic key in <a href="#/settings">Settings</a> to have Claude fill in this form from them too.`.toString())}</p>
        <ul class="form-photos" id="form-photos" hidden></ul>
      </section>

      <fieldset class="card">
        <legend>Tag number</legend>
        <div class="tag-input">
          <span class="hash">#</span>
          <input name="tagNumber" value="${plant.tagNumber}" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off" aria-label="Tag number">
          <button type="button" class="btn small" id="new-tag">New number</button>
        </div>
        <p class="hint">Write this number on the plant’s tag. It was picked at random; you can change it if this plant already has a number.</p>
        <p class="field-error" data-error-for="tagNumber" hidden></p>
      </fieldset>

      <fieldset class="card">
        <legend>Name</legend>
        ${text('name', 'Your name for it (optional)', plant.name, 'autocomplete="off" placeholder="e.g. Grandma’s Phal"')}
        <label class="field">
          <span class="label">Genus</span>
          <input name="genus" value="${plant.genus}" list="genus-list" autocomplete="off" autocapitalize="words" placeholder="e.g. Phalaenopsis">
          <datalist id="genus-list">${genera.map((g) => html`<option value="${g}">`)}</datalist>
        </label>
        <div class="field">
          <span class="label">Type</span>
          <div class="segmented" role="radiogroup" aria-label="Species or hybrid">
            ${Object.entries(PLANT_KINDS).map(([k, label]) => html`
              <label><input type="radio" name="kind" value="${k}" ${plant.kind === k ? raw('checked') : ''}><span>${label}</span></label>`)}
          </div>
        </div>
        <div data-show-for="species unknown">
          ${text('species', 'Species', plant.species, 'autocomplete="off" autocapitalize="none" placeholder="e.g. amabilis"')}
        </div>
        <div data-show-for="hybrid unknown">
          ${text('hybridName', 'Hybrid (grex) name', plant.hybridName, 'autocomplete="off" autocapitalize="words" placeholder="e.g. Sogo Yukidian"')}
        </div>
        ${text('cultivar', 'Cultivar (optional)', plant.cultivar, 'autocomplete="off" autocapitalize="words" placeholder="e.g. V3"')}
        ${text('parentage', 'Parentage (optional)', plant.parentage, 'autocomplete="off" placeholder="e.g. Phal. A × Phal. B"')}
        <p class="field-error" data-error-for="name" hidden></p>
      </fieldset>

      <section class="card care-card" id="care-lookup">
        <h2>🔎 Look up care</h2>
        <p class="hint care-intro">Claude searches trusted orchid sources for this plant and fills in light, watering, fertilizer, rest period, potting mix, temperature and humidity. Fill in the genus (and species or hybrid name) first.</p>
        ${aiReady ? html`
          <button type="button" class="btn primary block ai-btn" id="care-go">🔎 Look up care with Claude</button>
          <p class="hint">Uses your API key: about 20–50¢ and 30–90 seconds per lookup.</p>
          <button type="button" class="link" id="care-manual-toggle">Or use the Claude app instead (no extra cost)</button>` : ''}
        <div class="care-manual" id="care-manual" ${aiReady ? raw('hidden') : ''}>
          <ol class="steps">
            <li>
              <button type="button" class="btn block" id="care-copy">📋 Copy request for Claude</button>
              <textarea id="care-request" class="care-request" rows="5" readonly hidden></textarea>
            </li>
            <li>
              <a class="btn block" id="care-open" href="https://claude.ai/new" target="_blank" rel="noopener">Open Claude, paste and send ↗</a>
              <p class="hint">Claude searches the web and ends its answer with a block of care details.</p>
            </li>
            <li>
              <label class="field">
                <span class="label">Copy Claude’s whole answer and paste it here</span>
                <textarea id="care-paste" rows="4" placeholder="Paste Claude’s answer here"></textarea>
              </label>
              <button type="button" class="btn primary block" id="care-fill">Fill in care</button>
            </li>
          </ol>
          ${aiReady ? '' : html`<p class="hint">Tip: with an Anthropic key in <a href="#/settings">Settings</a>, this becomes one tap.</p>`}
        </div>
        <p class="hint" id="care-status" role="status"></p>
        <button type="button" class="btn small" id="care-replace" hidden>Replace my values too</button>
        <div id="care-sources"></div>
      </section>

      <fieldset class="card">
        <legend>Light (foot-candles)</legend>
        <div class="chips">
          ${LIGHT_PRESETS.map((p, i) => html`<button type="button" class="chip" data-preset="${i}">${p.label}<small>${p.minFc.toLocaleString()}–${p.maxFc.toLocaleString()}</small></button>`)}
        </div>
        <div class="two-col">
          ${text('lightMin', 'Minimum fc', plant.light.minFc ?? '', 'inputmode="numeric" pattern="[0-9]*" placeholder="1000"')}
          ${text('lightMax', 'Maximum fc', plant.light.maxFc ?? '', 'inputmode="numeric" pattern="[0-9]*" placeholder="1500"')}
        </div>
        <p class="hint" id="preset-hint"></p>
        <p class="field-error" data-error-for="light" hidden></p>
      </fieldset>

      <fieldset class="card">
        <legend>Care</legend>
        ${area('watering', 'Watering', plant.watering, 'e.g. When the mix is almost dry, about every 7 days')}
        ${area('fertilizer', 'Fertilizer', plant.fertilizer, 'e.g. ¼ strength every watering, flush monthly')}
        ${area('dormancy', 'Dormancy / rest notes', plant.dormancy, 'e.g. Cooler and drier Dec–Feb')}
        ${area('temperature', 'Temperature', plant.temperature, 'e.g. Days 70–85°F, nights 55–65°F')}
        ${area('humidity', 'Humidity', plant.humidity, 'e.g. 50–70%')}
      </fieldset>

      <fieldset class="card">
        <legend>Potting</legend>
        ${text('lastRepotDate', 'Last repot date', plant.lastRepotDate, 'type="date"')}
        <label class="field">
          <span class="label">Potting mix</span>
          <input name="pottingMix" value="${plant.pottingMix}" list="mix-list" autocomplete="off" placeholder="e.g. Fine bark + perlite">
          <datalist id="mix-list">${mixes.map((m) => html`<option value="${m}">`)}</datalist>
        </label>
      </fieldset>

      <fieldset class="card">
        <legend>Where it came from</legend>
        ${text('acquiredDate', 'Purchase date', plant.acquired.date, 'type="date"')}
        <label class="field">
          <span class="label">Source</span>
          <input name="acquiredSource" value="${plant.acquired.source}" list="source-list" autocomplete="off" placeholder="e.g. Spring orchid show">
          <datalist id="source-list">${sources.map((s) => html`<option value="${s}">`)}</datalist>
        </label>
        ${text('price', 'Price ($)', centsToInput(plant.acquired.priceCents), 'inputmode="decimal" autocomplete="off" placeholder="0.00"')}
        <p class="field-error" data-error-for="price" hidden></p>
      </fieldset>

      <fieldset class="card">
        <legend>Health</legend>
        ${area('pestNotes', 'Pest & disease notes', plant.pestNotes, 'e.g. Mealybugs treated Oct 2026')}
      </fieldset>

      <fieldset class="card">
        <legend>More</legend>
        <label class="switch-row">
          <span>🌸 In bloom now</span>
          <input type="checkbox" role="switch" name="inBloom" ${plant.inBloom ? raw('checked') : ''}>
        </label>
        <label class="field">
          <span class="label">Status</span>
          <select name="status">
            ${Object.entries(PLANT_STATUSES).map(([k, label]) => html`<option value="${k}" ${plant.status === k ? raw('selected') : ''}>${label}</option>`)}
          </select>
        </label>
        ${area('notes', 'Other notes', plant.notes)}
      </fieldset>

      <div class="actions">
        <button class="btn primary block" type="submit">${isNew ? 'Add plant' : 'Save changes'}</button>
        <a class="btn block" href="${cancelHref}">Cancel</a>
      </div>
    </form>
  `;

  const form = root.querySelector('#plant-form');
  const f = (name) => form.elements[name];

  // Show the Species and/or Hybrid name boxes depending on the chosen type.
  function updateKind() {
    const kind = form.querySelector('input[name="kind"]:checked')?.value || 'unknown';
    form.querySelectorAll('[data-show-for]').forEach((el) => { el.hidden = !el.dataset.showFor.split(' ').includes(kind); });
  }
  form.querySelectorAll('input[name="kind"]').forEach((r) => r.addEventListener('change', updateKind));
  updateKind();

  // Light presets fill in min/max.
  function updatePresetHighlight() {
    const min = Number(f('lightMin').value), max = Number(f('lightMax').value);
    let hint = '';
    form.querySelectorAll('[data-preset]').forEach((b) => {
      const p = LIGHT_PRESETS[b.dataset.preset];
      const on = p.minFc === min && p.maxFc === max;
      b.setAttribute('aria-pressed', String(on));
      if (on) hint = p.hint;
    });
    root.querySelector('#preset-hint').textContent = hint;
  }
  form.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
    const p = LIGHT_PRESETS[b.dataset.preset];
    f('lightMin').value = p.minFc;
    f('lightMax').value = p.maxFc;
    updatePresetHighlight();
  }));
  f('lightMin').addEventListener('input', updatePresetHighlight);
  f('lightMax').addEventListener('input', updatePresetHighlight);
  updatePresetHighlight();

  root.querySelector('#new-tag').addEventListener('click', async () => {
    f('tagNumber').value = await generateTagNumber();
    showError('tagNumber', '');
  });

  function showError(key, message) {
    const el = form.querySelector(`[data-error-for="${key}"]`);
    el.textContent = message;
    el.hidden = !message;
  }

  // ---- Photos (and filling the form from them with Claude) ----
  // Photos picked here are saved with the plant when you tap Add / Save.
  // kind: 'plant' (a picture of the plant: can be the cover) or 'label'
  // (a tag, receipt, list or care sheet: tagged 🏷️ Label, never the cover).
  const aiFile = root.querySelector('#ai-file');
  const pending = [];
  const strip = root.querySelector('#form-photos');

  function drawPending() {
    strip.hidden = pending.length === 0;
    strip.innerHTML = html`${pending.map((ph, n) => html`
      <li>
        <img src="${ph.url}" alt="">
        ${ph.kind === 'label' ? html`<span class="thumb-tags" title="Label">🏷️</span>` : ''}
        <button type="button" class="photo-remove" data-remove="${n}" aria-label="Remove this photo">×</button>
      </li>`)}`;
    strip.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', () => {
      pending.splice(Number(b.dataset.remove), 1);
      drawPending();
    }));
  }

  aiFile.addEventListener('change', async () => {
    const files = [...aiFile.files];
    aiFile.value = '';
    if (!files.length) return;
    const batch = files.map((file) => ({ file, kind: 'plant', url: objectUrl(file) }));
    pending.push(...batch);
    drawPending();
    const status = root.querySelector('#ai-status');
    const label = root.querySelector('#ai-label');
    status.classList.remove('field-error');
    if (!aiReady) {
      status.textContent = `${files.length === 1 ? 'Photo' : `${files.length} photos`} will be saved with the plant.`;
      return;
    }
    const toRead = files.slice(0, 5);
    label.classList.add('busy');
    status.textContent = `Reading ${toRead.length === 1 ? 'your photo' : `${toRead.length} photos`} with Claude… this can take up to a minute.`;
    try {
      const result = await readPlantsFromImages(toRead);
      result.imageKinds.forEach((k, n) => { if (k !== 'plant-photo' && k !== 'other') batch[n].kind = 'label'; });
      drawPending();
      if (result.plants.length === 0) {
        status.textContent = `${result.message || 'Claude couldn’t find plant details in that photo.'} The photo will still be saved with the plant.`;
      } else if (result.plants.length === 1) {
        const count = applyToForm(result.plants[0], { onlyEmpty: !isNew });
        status.textContent = count
          ? `✓ Claude filled ${count} field${count === 1 ? '' : 's'} (highlighted). Check them, then tap ${isNew ? 'Add plant' : 'Save'}.`
          : 'Claude read the photo, but there was nothing new to fill in.';
        if (result.message) status.textContent += ` ${result.message}`;
        if (files.length > toRead.length) status.textContent += ` (Claude read the first ${toRead.length} photos; all will be saved.)`;
        updateKind();
        updatePresetHighlight();
      } else {
        setPendingImport(result);
        navigate('#/import');
        return;
      }
    } catch (err) {
      status.textContent = `${err.message} The photo will still be saved with the plant.`;
      status.classList.add('field-error');
    } finally {
      label.classList.remove('busy');
    }
  });

  // ---- Look up care ----
  let careInfo = null;  // where the care came from (saved with the plant)
  let lastCare = null;  // the last answer, for "Replace my values too"
  const careStatus = root.querySelector('#care-status');
  const careReplace = root.querySelector('#care-replace');

  // The plant as currently typed in the form.
  const formPlant = () => ({
    name: f('name').value.trim(),
    genus: f('genus').value.trim(),
    kind: form.querySelector('input[name="kind"]:checked')?.value || 'unknown',
    species: f('species').value.trim(),
    hybridName: f('hybridName').value.trim(),
    cultivar: f('cultivar').value.trim(),
    parentage: f('parentage').value.trim(),
  });
  function readyToLookUp() {
    const p = formPlant();
    if (p.genus || p.species || p.hybridName) return p;
    careStatus.textContent = 'Fill in the genus first (and the species or hybrid name if you know it), so Claude knows what to look up.';
    careStatus.classList.add('field-error');
    f('genus').focus();
    return null;
  }

  root.querySelector('#care-manual-toggle')?.addEventListener('click', (e) => {
    root.querySelector('#care-manual').hidden = false;
    e.target.hidden = true;
  });

  root.querySelector('#care-go')?.addEventListener('click', async (e) => {
    careStatus.classList.remove('field-error');
    const p = readyToLookUp();
    if (!p) return;
    const btn = e.currentTarget;
    btn.classList.add('busy');
    btn.disabled = true;
    careStatus.textContent = 'Claude is searching trusted orchid sources… this usually takes 30–90 seconds.';
    try {
      showCare(await lookUpCare(p), { replace: false });
    } catch (err) {
      careStatus.textContent = err.message;
      careStatus.classList.add('field-error');
    } finally {
      btn.classList.remove('busy');
      btn.disabled = false;
    }
  });

  root.querySelector('#care-copy').addEventListener('click', async () => {
    careStatus.classList.remove('field-error');
    const p = readyToLookUp();
    if (!p) return;
    const text = careRequestText(p);
    const box = root.querySelector('#care-request');
    try {
      await navigator.clipboard.writeText(text);
      box.hidden = true;
      careStatus.textContent = '✓ Copied. Now open Claude, paste it and send.';
    } catch {
      // Clipboard not allowed here: show the text so it can be copied by hand.
      box.value = text;
      box.hidden = false;
      box.focus();
      box.select();
      careStatus.textContent = 'Select all of this text and copy it, then open Claude and paste it.';
    }
  });

  root.querySelector('#care-fill').addEventListener('click', () => {
    careStatus.classList.remove('field-error');
    const parsed = parseCareAnswer(root.querySelector('#care-paste').value);
    if (!parsed.ok) {
      careStatus.textContent = parsed.error;
      careStatus.classList.add('field-error');
      return;
    }
    showCare(parsed.care, { replace: false });
    root.querySelector('#care-paste').value = '';
  });

  careReplace.addEventListener('click', () => { if (lastCare) showCare(lastCare, { replace: true }); });

  // Fills the care fields. Unless replace is set, fields you already filled
  // are kept.
  function showCare(care, { replace }) {
    lastCare = care;
    careInfo = care.info;
    let filled = 0;
    const kept = [];
    const put = (name, value) => {
      const el = f(name);
      if (!el || value == null || value === '') return;
      if (el.value.trim() && el.value.trim() !== String(value) && !replace) { kept.push(name); return; }
      if (el.value.trim() === String(value)) return;
      el.value = value;
      el.closest('.field')?.classList.add('ai-filled');
      filled++;
    };
    for (const k of CARE_FIELDS) put(k, care.fields[k]);
    if (care.fields.light) {
      const { minFc, maxFc } = care.fields.light;
      const has = f('lightMin').value.trim() || f('lightMax').value.trim();
      if (has && !replace) kept.push('light');
      else {
        f('lightMin').value = minFc ?? '';
        f('lightMax').value = maxFc ?? '';
        f('lightMin').closest('.field').classList.add('ai-filled');
        f('lightMax').closest('.field').classList.add('ai-filled');
        filled++;
        updatePresetHighlight();
      }
    }
    let msg = filled
      ? `✓ Filled ${filled} care field${filled === 1 ? '' : 's'} (highlighted). Check them, then tap ${isNew ? 'Add plant' : 'Save'}.`
      : 'Nothing new to fill in.';
    if (kept.length) msg += ` Kept ${kept.length === 1 ? 'one field' : `${kept.length} fields`} you’d already filled in.`;
    const g = f('genus').value.trim().toLowerCase();
    if (care.plant && g && !care.plant.toLowerCase().includes(g)) {
      msg += ` Note: this answer is for “${care.plant}”. Make sure that’s this plant.`;
    }
    careStatus.textContent = msg;
    careReplace.hidden = !kept.length || replace;
    drawCareInfo(care.info);
  }

  function drawCareInfo(info) {
    const box = root.querySelector('#care-sources');
    box.innerHTML = html`
      <div class="care-info">
        ${info.summary || info.basis ? html`<p class="small">${[BASIS_TEXT[info.basis], info.summary].filter(Boolean).join(' ')}${info.confidence ? html` <span class="pill ${info.confidence === 'low' ? 'muted-pill' : ''}">${info.confidence} confidence</span>` : ''}</p>` : ''}
        ${info.sources.length ? html`
          <p class="small muted">Sources (saved with the plant):</p>
          <ul class="source-list">${info.sources.map((s) => html`<li><a href="${s.url}" target="_blank" rel="noopener noreferrer">${s.title || hostOf(s.url)}</a> <span class="muted small">${hostOf(s.url)}</span></li>`)}</ul>` : ''}
      </div>`;
  }

  if (focus === 'care') {
    // After the screen is drawn (the router scrolls to the top first).
    setTimeout(() => root.querySelector('#care-lookup')?.scrollIntoView({ block: 'start' }), 0);
  }

  // Puts Claude's values into the form. When onlyEmpty is set (editing an
  // existing plant), fields you already filled are left alone.
  function applyToForm(p, { onlyEmpty }) {
    let count = 0;
    const put = (name, value) => {
      if (value == null || value === '') return;
      const el = f(name);
      if (!el || (onlyEmpty && el.value.trim() !== '')) return;
      if (name === 'notes' && el.value.trim()) value = `${el.value.trim()}\n${value}`;
      el.value = value;
      el.closest('.field, .tag-input')?.classList.add('ai-filled');
      count++;
    };
    if (p.tagNumber && isNew) put('tagNumber', p.tagNumber);
    for (const k of ['name', 'genus', 'species', 'hybridName', 'cultivar', 'parentage', 'watering', 'fertilizer', 'dormancy', 'lastRepotDate', 'pottingMix', 'pestNotes', 'notes']) put(k, p[k]);
    put('lightMin', p.light?.minFc);
    put('lightMax', p.light?.maxFc);
    put('acquiredDate', p.acquired?.date);
    put('acquiredSource', p.acquired?.source);
    if (p.acquired?.priceCents != null) put('price', centsToInput(p.acquired.priceCents));
    if (p.kind) {
      const current = form.querySelector('input[name="kind"]:checked')?.value;
      if (!onlyEmpty || current === 'unknown') {
        const radio = form.querySelector(`input[name="kind"][value="${p.kind}"]`);
        if (radio && !radio.checked) { radio.checked = true; radio.closest('.field')?.classList.add('ai-filled'); count++; }
      }
    }
    return count;
  }
  form.addEventListener('input', (e) => e.target.closest('.ai-filled')?.classList.remove('ai-filled'));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errors = {};
    const tagNumber = f('tagNumber').value.trim();
    const priceCents = parsePriceToCents(f('price').value);
    const minFc = f('lightMin').value.trim() === '' ? null : Number(f('lightMin').value.trim().replace(/,/g, ''));
    const maxFc = f('lightMax').value.trim() === '' ? null : Number(f('lightMax').value.trim().replace(/,/g, ''));

    if (!TAG_PATTERN.test(tagNumber)) errors.tagNumber = 'Use 1 to 6 digits, numbers only.';
    if (Number.isNaN(priceCents)) errors.price = 'Enter a price like 24.99, or leave it empty.';
    if ([minFc, maxFc].some((n) => n != null && (!Number.isInteger(n) || n < 0 || n > 20000))) {
      errors.light = 'Use whole numbers between 0 and 20,000.';
    } else if (minFc != null && maxFc != null && minFc > maxFc) {
      errors.light = 'The minimum is higher than the maximum.';
    }

    const updated = normalizePlant({
      ...plant,
      tagNumber,
      name: f('name').value,
      genus: f('genus').value,
      kind: form.querySelector('input[name="kind"]:checked')?.value || 'unknown',
      species: f('species').value,
      hybridName: f('hybridName').value,
      cultivar: f('cultivar').value,
      parentage: f('parentage').value,
      light: { minFc, maxFc },
      watering: f('watering').value,
      fertilizer: f('fertilizer').value,
      dormancy: f('dormancy').value,
      temperature: f('temperature').value,
      humidity: f('humidity').value,
      careInfo: careInfo ?? plant.careInfo,
      lastRepotDate: f('lastRepotDate').value,
      pottingMix: f('pottingMix').value,
      acquired: { ...plant.acquired, date: f('acquiredDate').value, source: f('acquiredSource').value, priceCents: Number.isNaN(priceCents) ? null : priceCents },
      pestNotes: f('pestNotes').value,
      inBloom: f('inBloom').checked,
      status: f('status').value,
      notes: f('notes').value,
    });
    // Keep only the name box that matches the chosen type.
    if (updated.kind === 'species') updated.hybridName = '';
    if (updated.kind === 'hybrid') updated.species = '';

    if (!updated.name && !updated.genus) errors.name = 'Give it a name or a genus, so you can find it later.';

    if (!errors.tagNumber) {
      const check = await checkTagNumber(tagNumber, plant.id);
      if (!check.ok) errors.tagNumber = `Tag #${tagNumber} is already used by “${displayName(check.owner)}”.`;
      else if (check.retired && tagNumber !== plant.tagNumber
        && !confirm(`Tag #${tagNumber} belonged to a plant that was deleted or renumbered. Use it for this plant anyway?`)) {
        errors.tagNumber = 'Choose a different number, or tap “New number”.';
      }
    }

    for (const key of ['tagNumber', 'name', 'light', 'price']) showError(key, errors[key] || '');
    const formError = root.querySelector('#form-error');
    if (Object.keys(errors).length) {
      formError.textContent = 'Please fix the highlighted items below.';
      formError.hidden = false;
      form.querySelector('.field-error:not([hidden])')?.closest('fieldset')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    formError.hidden = true;

    try {
      const saved = await savePlant(updated);
      let photoNote = '';
      if (pending.length) {
        // Plant pictures first, so the cover is chosen from them.
        const plantShots = pending.filter((ph) => ph.kind === 'plant').map((ph) => ph.file);
        const labelShots = pending.filter((ph) => ph.kind === 'label').map((ph) => ph.file);
        const a = await addPhotos(saved.id, plantShots);
        const b = await addPhotos(saved.id, labelShots, { tags: ['label'], setCover: false });
        const n = a.added.length + b.added.length;
        if (n) photoNote = ` + ${n === 1 ? 'photo' : `${n} photos`}`;
      }
      toast(isNew ? `Added ${displayName(saved)}${photoNote} 🌱` : `Saved${photoNote}`);
      navigate(`#/plant/${saved.id}`, { replace: true });
    } catch (err) {
      formError.textContent = `Couldn’t save: ${err.message}`;
      formError.hidden = false;
      formError.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  });
}

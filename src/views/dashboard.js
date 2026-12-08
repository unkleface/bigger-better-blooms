// Home screen: collection stats, genus folders and filters.

import { listPlants, scientificNameHtml, scientificNameText, displayName, PLANT_STATUSES } from '../plants.js';
import { getLastBackupAt } from '../backup.js';
import { html, raw, plural, daysBetween } from '../util.js';
import { coverThumbs, objectUrl } from '../photos.js';

const FILTER_KEY = 'bbb.filters';
const CLOSED_KEY = 'bbb.closedFolders';
const BACKUP_NUDGE_DAYS = 14;

const defaultFilters = () => ({ kind: 'all', genus: '', bloom: false, past: false, q: '' });

function loadFilters() {
  try { return { ...defaultFilters(), ...JSON.parse(sessionStorage.getItem(FILTER_KEY) || '{}') }; } catch { return defaultFilters(); }
}
function saveFilters(f) { sessionStorage.setItem(FILTER_KEY, JSON.stringify(f)); }
function loadClosed() {
  try { return new Set(JSON.parse(localStorage.getItem(CLOSED_KEY) || '[]')); } catch { return new Set(); }
}
function saveClosed(set) { localStorage.setItem(CLOSED_KEY, JSON.stringify([...set])); }

const NO_GENUS = 'No genus yet';
const genusOf = (p) => p.genus || NO_GENUS;

export async function renderDashboard(root) {
  const plants = await listPlants();
  const lastBackupAt = await getLastBackupAt();
  const thumbs = await coverThumbs(plants);
  const thumbUrls = new Map([...thumbs].map(([id, blob]) => [id, objectUrl(blob)]));
  const filters = loadFilters();
  const closed = loadClosed();

  if (plants.length === 0) {
    root.innerHTML = html`
      <header class="page-head"><h1>Bigger, Better Blooms</h1></header>
      <section class="card empty">
        <div class="empty-art" aria-hidden="true">${raw(orchidSvg)}</div>
        <h2>Welcome!</h2>
        <p>Your collection is empty. Add your first orchid to get started.</p>
        <a class="btn primary block" href="#/new">Add your first orchid</a>
        <p class="muted small">Moving from another device? <a href="#/backup">Restore a backup</a>.</p>
      </section>`;
    return;
  }

  const active = plants.filter((p) => p.status === 'active');
  const past = plants.filter((p) => p.status !== 'active');
  const stats = {
    total: active.length,
    species: active.filter((p) => p.kind === 'species').length,
    hybrid: active.filter((p) => p.kind === 'hybrid').length,
    unknown: active.filter((p) => p.kind === 'unknown').length,
    bloom: active.filter((p) => p.inBloom).length,
  };
  const genera = [...new Set(plants.map(genusOf))].sort((a, b) => (a === NO_GENUS) - (b === NO_GENUS) || a.localeCompare(b));
  if (filters.genus && !genera.includes(filters.genus)) filters.genus = '';
  if (!past.length) filters.past = false;

  const needsBackup = !lastBackupAt || daysBetween(lastBackupAt) >= BACKUP_NUDGE_DAYS;

  root.innerHTML = html`
    <header class="page-head">
      <h1>Bigger, Better Blooms</h1>
    </header>

    ${needsBackup ? html`
      <a class="banner warn" href="#/backup">
        <strong>${lastBackupAt ? `Last backup was ${plural(daysBetween(lastBackupAt), 'day')} ago.` : 'You have not made a backup yet.'}</strong>
        <span>Tap to back up your collection.</span>
      </a>` : ''}

    <section class="stats" aria-label="Collection stats">
      <button class="stat" data-kind="all"><span class="num">${stats.total}</span><span class="lbl">Plants</span></button>
      <button class="stat" data-kind="species"><span class="num">${stats.species}</span><span class="lbl">Species</span></button>
      <button class="stat" data-kind="hybrid"><span class="num">${stats.hybrid}</span><span class="lbl">Hybrids</span></button>
      <button class="stat bloom" data-bloom><span class="num">${stats.bloom}</span><span class="lbl">In bloom</span></button>
    </section>
    ${stats.unknown ? html`<p class="muted small stats-note">${plural(stats.unknown, 'plant')} not yet marked as species or hybrid.</p>` : ''}

    <section class="filters" aria-label="Filters">
      <input type="search" id="q" placeholder="Search name, genus or tag #" value="${filters.q}" autocomplete="off" enterkeyhint="search">
      <div class="chips" role="group" aria-label="Type">
        ${['all', 'species', 'hybrid'].map((k) => html`
          <button class="chip" data-chip-kind="${k}" aria-pressed="${String(filters.kind === k)}">${{ all: 'All', species: 'Species', hybrid: 'Hybrids' }[k]}</button>`)}
        <button class="chip bloom" data-chip-bloom aria-pressed="${String(filters.bloom)}">🌸 In bloom now</button>
        ${past.length ? html`<button class="chip" data-chip-past aria-pressed="${String(filters.past)}">Past plants</button>` : ''}
      </div>
      <label class="select-wrap">
        <span class="sr-only">Genus</span>
        <select id="genus">
          <option value="">All genera</option>
          ${genera.map((g) => html`<option value="${g}" ${g === filters.genus ? raw('selected') : ''}>${g}</option>`)}
        </select>
      </label>
    </section>

    <section id="folders" aria-live="polite"></section>
  `;

  const foldersEl = root.querySelector('#folders');

  function matches(p) {
    if (filters.past ? p.status === 'active' : p.status !== 'active') return false;
    if (filters.kind !== 'all' && p.kind !== filters.kind) return false;
    if (filters.bloom && !p.inBloom) return false;
    if (filters.genus && genusOf(p) !== filters.genus) return false;
    if (filters.q) {
      const hay = [p.name, scientificNameText(p), p.tagNumber, `#${p.tagNumber}`, p.acquired?.source].join(' ').toLowerCase();
      if (!filters.q.toLowerCase().split(/\s+/).every((w) => hay.includes(w))) return false;
    }
    return true;
  }

  function drawFolders() {
    saveFilters(filters);
    const shown = plants.filter(matches);
    const filtering = filters.kind !== 'all' || filters.bloom || filters.genus || filters.q || filters.past;
    const groups = new Map();
    for (const p of shown) {
      const g = genusOf(p);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(p);
    }
    const order = genera.filter((g) => groups.has(g));
    for (const list of groups.values()) list.sort((a, b) => displayName(a).localeCompare(displayName(b)));

    foldersEl.innerHTML = html`
      <div class="result-line">
        <span>${filters.past ? 'Past plants: ' : ''}${plural(shown.length, 'plant')}${filtering ? ' match' : ''}</span>
        ${filtering ? html`<button class="link" id="clear">Clear filters</button>` : ''}
      </div>
      ${shown.length === 0 ? html`<p class="card muted center">No plants match these filters.</p>` : ''}
      ${order.map((g) => {
        const list = groups.get(g);
        const bloomCount = list.filter((p) => p.inBloom).length;
        const open = filtering || !closed.has(g);
        return html`
          <details class="folder" data-genus="${g}" ${open ? raw('open') : ''}>
            <summary>
              <span class="folder-name">${g === NO_GENUS ? g : html`<i>${g}</i>`}</span>
              ${bloomCount ? html`<span class="pill bloom" title="In bloom">🌸 ${bloomCount}</span>` : ''}
              <span class="count">${list.length}</span>
            </summary>
            <ul class="plant-list">
              ${list.map((p) => html`
                <li><a class="plant-row" href="#/plant/${p.id}">
                  <span class="row-thumb${thumbUrls.has(p.id) ? '' : ' empty'}" aria-hidden="true">
                    ${thumbUrls.has(p.id) ? html`<img src="${thumbUrls.get(p.id)}" alt="" loading="lazy">` : raw(leafSvg)}
                  </span>
                  <span class="plant-text">
                    <span class="plant-name">${displayName(p)}</span>
                    <span class="row-meta">
                      <span class="tag">#${p.tagNumber}</span>
                      ${p.name && (p.genus || p.species || p.hybridName) ? html`<span class="sci">${scientificNameHtml(p)}</span>` : ''}
                    </span>
                    ${p.status !== 'active' ? html`<span class="muted small">${PLANT_STATUSES[p.status]}</span>` : ''}
                  </span>
                  ${p.inBloom ? html`<span class="pill bloom">In bloom</span>` : ''}
                  <span class="chev" aria-hidden="true">›</span>
                </a></li>`)}
            </ul>
          </details>`;
      })}
    `;

    foldersEl.querySelector('#clear')?.addEventListener('click', () => {
      Object.assign(filters, defaultFilters());
      root.querySelector('#q').value = '';
      root.querySelector('#genus').value = '';
      syncControls();
      drawFolders();
    });
    foldersEl.querySelectorAll('details.folder').forEach((d) => {
      d.addEventListener('toggle', () => {
        if (filtering) return; // don't remember open/closed while filtering
        if (d.open) closed.delete(d.dataset.genus); else closed.add(d.dataset.genus);
        saveClosed(closed);
      });
    });
  }

  function syncControls() {
    root.querySelectorAll('[data-chip-kind]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.chipKind === filters.kind)));
    root.querySelector('[data-chip-bloom]').setAttribute('aria-pressed', String(filters.bloom));
    root.querySelector('[data-chip-past]')?.setAttribute('aria-pressed', String(filters.past));
    root.querySelectorAll('.stat[data-kind]').forEach((b) => b.classList.toggle('on', !filters.past && b.dataset.kind === filters.kind && !filters.bloom));
    root.querySelector('.stat[data-bloom]').classList.toggle('on', filters.bloom && !filters.past);
  }

  root.querySelectorAll('[data-chip-kind]').forEach((b) => b.addEventListener('click', () => {
    filters.kind = b.dataset.chipKind; syncControls(); drawFolders();
  }));
  root.querySelector('[data-chip-bloom]').addEventListener('click', () => {
    filters.bloom = !filters.bloom; syncControls(); drawFolders();
  });
  root.querySelector('[data-chip-past]')?.addEventListener('click', () => {
    filters.past = !filters.past; syncControls(); drawFolders();
  });
  // Tapping a stat card filters the list to that group.
  root.querySelectorAll('.stat[data-kind]').forEach((b) => b.addEventListener('click', () => {
    filters.kind = b.dataset.kind; filters.bloom = false; filters.past = false; syncControls(); drawFolders();
  }));
  root.querySelector('.stat[data-bloom]').addEventListener('click', () => {
    filters.bloom = true; filters.kind = 'all'; filters.past = false; syncControls(); drawFolders();
  });
  root.querySelector('#genus').addEventListener('change', (e) => { filters.genus = e.target.value; drawFolders(); });
  root.querySelector('#q').addEventListener('input', (e) => { filters.q = e.target.value.trim(); drawFolders(); });

  syncControls();
  drawFolders();
}

const leafSvg = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21c0-6 0-10 6-15-1 7-3 11-6 12"/><path d="M12 21c0-4-1-7-6-10 0 5 2 8 6 9"/></svg>`;
const orchidSvg = `<svg viewBox="0 0 120 120" width="96" height="96"><g fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"><path d="M60 58c-8-22-30-30-40-22s2 30 30 30"/><path d="M60 58c8-22 30-30 40-22s-2 30-30 30"/><path d="M60 56c-6-14-4-30 0-38 4 8 6 24 0 38z"/><path d="M52 64c-14 6-22 22-16 30 8 4 20-10 24-26"/><path d="M68 64c14 6 22 22 16 30-8 4-20-10-24-26"/><path d="M54 66c0 10 3 16 6 18 3-2 6-8 6-18"/></g></svg>`;

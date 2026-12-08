// Decides which screen to show, based on the part of the address after "#".
//   #/                 -> home (dashboard)
//   #/new              -> add a plant
//   #/plant/<id>       -> a plant's page
//   #/plant/<id>/edit  -> edit a plant
//   #/backup           -> backup & restore
//   #/settings         -> Claude AI key
//   #/import           -> review plants Claude found in a photo
// Using "#" addresses means the app works from any folder on any web host,
// and offline, with no server setup.

import { releaseObjectUrls } from './photos.js';

const routes = [];
const scrollMemory = new Map();
let current = null;

export function route(pattern, view) {
  routes.push({ pattern, view });
}

export function navigate(hash, { replace = false } = {}) {
  if (replace) {
    history.replaceState(null, '', hash);
    render();
  } else {
    location.hash = hash;
  }
}

async function render() {
  const hash = location.hash || '#/';
  if (current) scrollMemory.set(current, window.scrollY);
  const root = document.getElementById('app');
  for (const { pattern, view } of routes) {
    const m = hash.match(pattern);
    if (!m) continue;
    current = hash;
    releaseObjectUrls(); // free pictures shown on the previous screen
    document.body.classList.remove('viewer-open');
    try {
      await view(root, ...m.slice(1).map(decodeURIComponent));
    } catch (err) {
      console.error(err);
      root.innerHTML = '';
      const box = document.createElement('section');
      box.className = 'card';
      box.innerHTML = '<h2>Something went wrong</h2><p class="muted"></p><a class="btn primary" href="#/">Go to home screen</a>';
      box.querySelector('p').textContent = err.message;
      root.appendChild(box);
    }
    // Only the home screen remembers how far down you had scrolled.
    window.scrollTo(0, hash === '#/' ? scrollMemory.get(hash) || 0 : 0);
    document.querySelectorAll('.tabbar a').forEach((a) => {
      const tab = a.dataset.tab;
      const active = tab === 'home' ? hash === '#/' || hash.startsWith('#/plant/') : tab === 'new' ? hash === '#/new' || hash === '#/import' : hash.startsWith(`#/${tab}`);
      if (active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    return;
  }
  navigate('#/', { replace: true });
}

export function startRouter() {
  window.addEventListener('hashchange', render);
  render();
}

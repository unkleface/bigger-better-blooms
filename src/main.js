// The app's starting point. It loads the styles, connects each address to a
// screen, and sets up offline support.

import './styles.css';
import { registerSW } from 'virtual:pwa-register';
import { route, startRouter } from './router.js';
import { requestPersistentStorage } from './db.js';
import { renderDashboard } from './views/dashboard.js';
import { renderPlantDetail } from './views/plantDetail.js';
import { renderPlantForm } from './views/plantForm.js';
import { renderBackup } from './views/backup.js';
import { renderSettings } from './views/settings.js';
import { renderImportReview } from './views/importReview.js';

route(/^#\/?$/, renderDashboard);
route(/^#\/new$/, (root) => renderPlantForm(root, null));
route(/^#\/plant\/([^/]+)$/, renderPlantDetail);
route(/^#\/plant\/([^/]+)\/edit$/, renderPlantForm);
route(/^#\/plant\/([^/]+)\/care$/, (root, id) => renderPlantForm(root, id, { focus: 'care' }));
route(/^#\/backup$/, renderBackup);
route(/^#\/settings$/, renderSettings);
route(/^#\/import$/, renderImportReview);

startRouter();
requestPersistentStorage();

// Offline support. A "service worker" is a small helper the browser keeps
// that stores the app's files so it opens without internet. When a new
// version is published, we show a banner instead of reloading by surprise
// (which could lose what you were typing).
const updateSW = registerSW({
  onNeedRefresh() {
    const bar = document.createElement('div');
    bar.className = 'update-bar';
    bar.innerHTML = '<span>A new version is ready.</span><button class="btn small primary">Update</button>';
    bar.querySelector('button').addEventListener('click', () => updateSW(true));
    document.body.appendChild(bar);
  },
});

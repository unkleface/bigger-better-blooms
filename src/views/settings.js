// Settings screen: Claude AI features (your own API key) and app info.

import { getApiKey, saveApiKey, removeApiKey, testApiKey, looksLikeApiKey } from '../ai.js';
import { html, toast } from '../util.js';

const mask = (key) => `${key.slice(0, 10)}…${key.slice(-4)}`;

export async function renderSettings(root) {
  const key = await getApiKey();

  root.innerHTML = html`
    <header class="page-head"><h1>Settings</h1></header>

    <section class="card">
      <h2>✨ Claude AI features</h2>
      <p>Fill in plants from a photo of a tag, a list or spreadsheet screenshot, a receipt or a care sheet.</p>

      ${key ? html`
        <p class="ok-text">✓ Connected with key ${mask(key)}</p>
        <button class="btn block" id="test">Test connection</button>
        <button class="btn danger block" id="remove">Remove key from this device</button>
      ` : html`
        <form id="key-form" novalidate>
          <label class="field">
            <span class="label">Your Anthropic API key</span>
            <input name="key" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="sk-ant-…" inputmode="text">
          </label>
          <p class="field-error" id="key-error" hidden></p>
          <button class="btn primary block" type="submit" id="save">Save and test</button>
        </form>
      `}
    </section>

    <section class="card">
      <h2>How it works</h2>
      <ul class="tips">
        <li><strong>Each person uses their own key</strong> and pays only for their own use. A photo usually costs a few cents.</li>
        <li>This is separate from a Claude.ai subscription: API use is billed through the <strong>Anthropic Console</strong>.</li>
        <li>Your key is stored <strong>only on this device</strong>. It is never put in backup files and is only sent to Anthropic.</li>
        <li>Nothing is saved until you check what Claude filled in and tap Save.</li>
        <li>On iPhone, the Home Screen app and Safari keep separate settings, so add the key in the one you use.</li>
      </ul>
    </section>

    <section class="card">
      <h2>Get a key</h2>
      <ol class="tips">
        <li>Go to <a href="https://console.anthropic.com" target="_blank" rel="noopener">console.anthropic.com</a> and sign in or create an account.</li>
        <li>Under <strong>Billing</strong>, add a little credit (for example $5) and set a <strong>monthly spend limit</strong>.</li>
        <li>Under <strong>API Keys</strong>, tap <strong>Create Key</strong>, name it “Blooms”, and copy it.</li>
        <li>Paste it above and tap <strong>Save and test</strong>.</li>
      </ol>
      <p class="hint">Never share your key or paste it into a chat. You can delete it in the Console at any time.</p>
    </section>
  `;

  const form = root.querySelector('#key-form');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const value = form.elements.key.value.trim();
    const errorEl = root.querySelector('#key-error');
    const btn = root.querySelector('#save');
    errorEl.hidden = true;
    if (!looksLikeApiKey(value)) {
      errorEl.textContent = 'That doesn’t look like an Anthropic API key. It should start with “sk-ant-”.';
      errorEl.hidden = false;
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Testing…';
    try {
      await testApiKey(value);
      await saveApiKey(value);
      toast('Connected to Claude ✓');
      renderSettings(root);
    } catch (err) {
      errorEl.textContent = err.message;
      errorEl.hidden = false;
      btn.disabled = false;
      btn.textContent = 'Save and test';
    }
  });

  root.querySelector('#test')?.addEventListener('click', async (e) => {
    e.target.disabled = true;
    e.target.textContent = 'Testing…';
    try {
      await testApiKey();
      toast('Connection works ✓');
    } catch (err) {
      alert(err.message);
    } finally {
      e.target.disabled = false;
      e.target.textContent = 'Test connection';
    }
  });

  root.querySelector('#remove')?.addEventListener('click', async () => {
    if (!confirm('Remove your API key from this device? AI features will be hidden until you add a key again.')) return;
    await removeApiKey();
    toast('Key removed');
    renderSettings(root);
  });
}

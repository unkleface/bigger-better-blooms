# 🌸 Bigger, Better Blooms

An orchid collection tracker that runs in iPhone Safari, installs on your
Home Screen, and works offline. Your data is stored only on your device.

**Stage 1 (this version):** dashboard with stats, genus folders and filters ·
plant pages · add / edit / delete · backup & restore.

---

## Open it on your Mac

You only do steps 1–3 once.

1. **Install Node.js.** Go to <https://nodejs.org>, download the **LTS**
   installer for macOS, and run it (click Continue through the steps).
2. **Open Terminal.** Press ⌘ Space, type `Terminal`, press Return.
3. **Download the code and its helper libraries.** Paste these lines one at a
   time and press Return after each (replace `YOUR-USERNAME`):

   ```bash
   cd ~/Documents
   git clone https://github.com/YOUR-USERNAME/bigger-better-blooms.git
   cd bigger-better-blooms
   npm install
   ```

   If macOS asks to install "command line developer tools" for `git`, click
   **Install**, wait for it to finish, then run the `git clone` line again.

4. **Start the app:**

   ```bash
   npm run dev
   ```

   Open the address it prints (`http://localhost:5173`) in Safari or Chrome.
   Keep the Terminal window open while you use it. Press **Control-C** in
   Terminal to stop.

Next time, you only need:

```bash
cd ~/Documents/bigger-better-blooms
npm run dev
```

## Try it on your iPhone over home Wi-Fi

1. Your iPhone and Mac must be on the **same Wi-Fi network**.
2. In Terminal (inside the project folder) run:

   ```bash
   npm run phone
   ```

   It prints two addresses. Use the **Network** one, e.g.
   `http://192.168.1.23:5173`.
3. If your Mac asks "Do you want the application node to accept incoming
   network connections?", click **Allow**.
4. On your iPhone, open **Safari** and type that Network address.

> This Wi-Fi address is for **trying things out**. Because it is not a secure
> (https) address, iPhone will not let it work offline, and its data is
> separate from the real app. For your real collection, use the GitHub Pages
> address below.

## Install it for real (GitHub Pages)

1. On github.com, open your repository → **Settings** → **Pages**.
2. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. Open the **Actions** tab and wait for "Publish to GitHub Pages" to show a
   green check (about a minute). If it ran before step 2 and failed, click it
   and choose **Re-run all jobs**.
4. Your app is now at `https://YOUR-USERNAME.github.io/bigger-better-blooms/`.
5. On your iPhone, open that address in **Safari**, tap the **Share** button,
   then **Add to Home Screen** → **Add**.
6. Open it from the Home Screen icon and add your plants there.

Every time new changes are pushed to GitHub, the site updates itself. The
installed app shows an **Update** banner when a new version is ready.

## Photos

On a plant's page, tap **Add photos** to take a picture or pick several from your
library. The first one becomes the plant's cover, shown on the home screen and at the
top of its page. Tap any photo to see it full screen, swipe between photos, and set the
date taken, a caption, quick tags (Bloom, New growth, Roots, Pest, Repot, Label), the
cover, or delete it.

Photos are stored in the app on your phone, shrunk to about 0.5 MB each. Your originals
in the Photos app are never changed. Backups include photos unless you switch that off
on the Backup screen.

## Look up care

On a plant's page (or the add/edit form), tap **Look up care**. Claude searches trusted
orchid sources (orchid societies, botanical gardens, species databases, specialist
growers) for that species or hybrid and fills in light, watering, fertilizer, rest
period, potting mix, temperature and humidity. The sources it used are saved with the
plant and listed on its page. Fields you already filled in are kept unless you tap
**Replace my values too**.

- **With an API key:** one tap. Uses web search, about 20–50¢ per lookup.
- **Without a key:** tap **Copy request for Claude**, paste it into the Claude app and
  send, then copy Claude's whole answer back into the app and tap **Fill in care**.
  This uses your Claude subscription at no extra cost.

## Claude AI features (bring your own key)

The **Settings** tab lets each person connect their own Anthropic API key. Then on
**Add plant**, tap **📷 Add photos** and take or pick pictures of the flower or plant,
its tag, a receipt or listing, a list or spreadsheet screenshot, or a care sheet. Claude
fills in what it can: from a plant photo it identifies the genus (and species or hybrid
when it's fairly sure) and describes what it sees, and says how sure it is; text on a
tag or receipt always wins. Care fields are only filled when a photo shows care
information. The photos are saved with the plant: a plant photo becomes the cover, and
tag or receipt shots are tagged Label. If a photo lists several plants, you get a list
to review first. Without a key, the photos are simply saved with the plant.

- Each person pays for their own use through their own key. Nobody shares a bill.
- The key stays on that device only. It is never put in backup files and never sent
  anywhere except straight to Anthropic.
- Get a key at console.anthropic.com: add credit under Billing (a monthly spend limit
  is a good idea), then create a key under API Keys.
- A Claude.ai subscription can't be used here. The API is billed separately.

## Keeping your data safe

- Data lives **only on the device and in the place you used it**. The Home
  Screen app, Safari, and the Wi-Fi test address each keep separate data.
- Use **Backup → Create backup file → Save to Files** and pick iCloud Drive.
  The home screen reminds you if it has been more than 14 days.
- **Restore** offers "Add missing plants only" or "Replace everything".
  Replacing saves a safety copy first, so you can **Undo last restore**.

## How the code is organized

| File | What it does |
|---|---|
| `index.html` | The page shell and bottom tab bar |
| `src/main.js` | Starting point: connects addresses to screens, offline support |
| `src/router.js` | Shows the right screen for each address (`#/`, `#/plant/…`) |
| `src/db.js` | The on-device database layout (all tables, including future ones) |
| `src/plants.js` | The plant record: fields, saving, deleting, tag numbers |
| `src/backup.js` | Building and reading backup files, restore and undo |
| `src/views/*.js` | The screens: dashboard, plant page, form, backup |
| `src/styles.css` | Look and feel (colors are variables, ready for themes) |
| `public/icons/` | App icons |
| `vite.config.js` | Settings for Vite and the installable-app manifest |
| `.github/workflows/deploy.yml` | Publishes to GitHub Pages automatically |

## Data model (built for future stages)

- **plants**: everything about a plant, including a hidden permanent `id`
  and the editable `tagNumber` written on the tag.
- **retiredTags**: numbers that were used before and are never auto-assigned again.
- **events**: (later) every care action and observation: watering, spike
  spotted, first flower, repotted…
- **photos**: each plant's pictures (shrunk to 2048 px, plus a small preview), with the date taken, a caption and quick tags. Can later be linked to a care-log entry or bloom cycle. A plant's `coverPhotoId` points to its cover photo.
- **cycles**: (later) groups of events, e.g. a bloom from spike to spent.
- **locations**, **reminders**, **settings**, **snapshots** (safety copy before a restore).

Later stages add tables or fields with a new database version. Dexie
upgrades the data on your phone in place, so nothing is lost.

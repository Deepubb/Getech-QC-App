# Getech QC Web

Installable web app (PWA) for QC buyoff photo evidence on iPhone and Android.

1. On a PC, open the app, go to **Settings** and **publish** the team master Excel. Each sheet is one machine, named after the sheet. Every phone picks up the new list when the app opens.
2. Start photo evidence for a machine and type its machine number (e.g. `SSDLV133`).
3. Tap each photo name and take the photo. A check screen shows it exactly as saved, in the landscape 16:9 frame of the QC report: upright photos are turned to landscape, and the engineer can turn it, choose Fill or Fit, drag it into line, give its FT number and **Save** or **Save + another**. The app names it. Items can be marked not applicable, get extra photos (`Name (1).jpg`, `Name (2).jpg`, the way Windows numbers files) or be added on site: **Add a photo not on the list** (or **+ Add** on a subfolder) asks where it goes (no subfolder, an existing subfolder or a new one) and its name, and shows the file name it will get.
   Reference photos show how each name was photographed on an earlier machine of the same type: a thumbnail on names still to take, a quick look before the camera opens (can be turned off in Settings), and **Reference** on the check screen to compare. They come from the last machine of that type on the phone; when a machine is exported its photos are kept as the reference set for its type. **Use as reference** on a photo pins it, and **Settings → Reference photos → Import from an export zip** loads a zip the QC lead shared. Each machine can pick its reference source, or none. Reference photos stay on the phone and are never put in a zip.
4. Export one zip laid out like the sheet. Everything is in by default; untick folders, subfolders or single photos (or **Unselect all** and tick a few) to export only those, with the same file names. Only a full export marks the machine as exported. It splits automatically above a size limit (90 MB by default) so each part fits WhatsApp.

The **Checklist** tab shows the machine checklists while working. Items are ticked for one machine being photographed ("Ticking for SSDLV133"), so each machine keeps its own ticks; it can also just be read. Filters show what is still to do or done, the machine screen shows how many are ticked, and export reminds (without blocking) when items are not ticked. Ticks stay on the phone and survive a newer checklist for items that did not change. Publish them from a PC in **Settings → Checklists** as one Excel file with one sheet per machine (or use a file on one phone only); every phone picks up a new version when the app opens, like the master list. The heading row, section rows (merged across, or left of the item text) and item rows are shown as written, columns left blank in every row (such as Result) are hidden, and items can be searched. A machine's menu opens its checklist directly.

Phones need the team code once. Photos and progress are stored in the browser (IndexedDB) on the phone until they are exported; the server only holds the app, the master list's names and the checklist text. If the phone's browser refuses to store a picture as a Blob (seen on iPhone Safari), it is stored as bytes instead. Each photo's original is kept on the phone until its machine is exported, so it can still be turned or reframed, then deleted.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (Vitest)
npm run build      # type-check and production build into dist/
npm run preview    # serve the production build on http://localhost:4173
```

The camera, install to home screen, offline mode and file sharing only work over HTTPS (or on `localhost`).

## Deploy to Cloudflare (Workers)

The app is a Cloudflare Worker: `worker/index.ts` serves the built app from `dist/`, the team master list at `/api/master` and the team checklists at `/api/checklists` (same KV, keys `checklists` and `checklists:previous`). `wrangler.jsonc` holds the settings.

1. In Cloudflare, go to **Workers & Pages → Create → Import a repository** and pick this repository.
2. Build settings:
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy`
3. The Worker name in Cloudflare must match `name` in `wrangler.jsonc` (`getech-qc-app`).
4. Every push to the main branch deploys a new version.

### Team master list (one-time)

The KV storage bound as `MASTER` is created by Cloudflare on the first deploy.

### Team code (one-time)

Nothing is served until the team code is entered. Set it in the Worker: **Settings → Variables and Secrets → Add**, type **Secret**, name `TEAM_CODE`. Never put the code in this repository.

- A correct entry sets an HttpOnly cookie for a year. It holds a signature made with the code, never the code itself.
- Changing `TEAM_CODE` signs every phone out; the app then shows **Enter team code**. Photos already on phones stay.
- Ten wrong tries from one address lock it out for 15 minutes.
- Without `TEAM_CODE`, nobody gets in.
- An installed app that checks for updates without the code (e.g. one installed before the code existed) is sent a stand-in service worker that takes it to the code page; after the code, the real app and its offline copy come back. Photos on the phone are untouched. The Excel is read on the publisher's device; only machine, folder and photo names are sent. The previous list is kept in KV under `master:previous`.

To try it locally: `npm run build`, put `TEAM_CODE=<any test code>` in `.dev.vars` (ignored by git), then `npx wrangler dev`.

`public/_headers` stops the service worker from being cached, so phones pick up new versions. Phones show an **Update** prompt when a new version is ready.

## Install on a phone

- **iPhone:** open the link in Safari → Share → Add to Home Screen. Install before you start work: on iPhone, data saved in a Safari tab is kept apart from the installed app.
- **Android:** open the link in Chrome → menu → Install app.

## Where things are

```text
src/
├── app/          App shell, routes, first-run and install gates
├── core/         Types, master list reading, naming and zip paths (pure, unit-tested)
├── data/         IndexedDB access (db.ts), the app store (store.ts), team list fetch/publish (remote.ts)
├── camera/       Landscape 16:9 framing (turn, fill/fit, drag; up to 4096 px), time stamp, EXIF removal, background worker
├── export/       Evidence zip builder, split planning, share and download
├── components/   Shared UI (app bar, sheets, toasts, thumbnails, camera, machine lists)
└── screens/      One file per screen
worker/
├── index.ts      Cloudflare Worker: gate, then the app, /api/master and /api/checklists
├── gate.ts       Team code gate in front of every request
├── master.ts     Team master list (KV storage)
└── checklists.ts Team checklists (same KV storage)
```

## Master Excel

| Function Verification | Machine Verification | ESD Measurement |
|---|---|---|
| Arm reached limit_Loader | CCTV | ESD > Drive Drop Pad |
| Vision Master > ET_Inspection_{fixture}_ResultOK | EPSON > Loader Robot Specification | Ground > EPSON_Loader |

- The sheet name is the machine name (for example `SSDLV`).
- Row 1 holds the main folders. Every cell below a heading is one photo for that folder.
- `A > B` puts photo `B` in subfolder `A`. Without `>`, the cell is the photo name.
- Every row is kept as written. A name the list repeats becomes a second photo to take and is numbered with it: `Name (1).jpg`, `Name (2).jpg`. A name with one photo stays `Name.jpg`. A heading with nothing under it stays as an empty folder.
- A number in braces at the end asks for that many photos: `CCTV {3}` is taken three times (`CCTV (1).jpg` … `CCTV (3).jpg`), and the app stays on it until all three are taken. It works with fixtures too: `Gripper_{fixture} {4}`.
- `{fixture}` is a fixture's FT number. After taking such a photo the app asks for its FT number; one name can have photos for many fixtures (`Gripper_FT01.jpg`, `Gripper_FT02.jpg`).

The zip for the table above, for machine `SSDLV133` and fixture `FT07`, is `SSDLV133.zip`:

```text
Function Verification/Arm reached limit_Loader.jpg
Function Verification/Vision Master/ET_Inspection_FT07_ResultOK.jpg
Machine Verification/CCTV.jpg
Machine Verification/EPSON/Loader Robot Specification.jpg
ESD Measurement/ESD/Drive Drop Pad.jpg
ESD Measurement/Ground/EPSON_Loader.jpg
```

Publishing again replaces the team list; a machine missing from the file is removed for everyone. Photo evidence already started keeps its names until someone taps **Apply new names** on that machine: new names are added, removed names without photos disappear, and photos are never deleted.

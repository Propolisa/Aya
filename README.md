# Aya

Aya is a character motion tool in the browser: Characters built from motion capture by pipelines of methods and
layers, played and judged in a Blender-style interface. Start with the Manual (`docs.html`, Help > Manual): Getting
Started, then the Examples.

## Run

```
npm ci
npm run dev          # http://localhost:5515
npm test
```

## Layout

| Folder | What it holds |
| --- | --- |
| `src/` | The app. Each folder is one part of it: |
| `src/motion/` | Characters: the runtime, its methods, layers, rules, traversal and the Gym |
| `src/corpus/` | The motion capture corpus: its sets and licences, reading, retargeting, per-clip analysis, taxonomy and obstacle labels |
| `src/training/` | Training: the pipeline that turns the corpus into exports, and the Training workspace |
| `src/viewport/` | The 3D Viewport's stage: engine, scene, camera views and the world drawn from a scene |
| `src/scenes/` | The scenes Characters play in, one module each (see `src/scenes/index.js` to add one) |
| `src/models/` | The character models (their files are in `public/models/`) |
| `src/ui/`, `src/components/` | The interface: Blender-style areas, panels and editors, and the shared components |
| `src/core/`, `src/store/` | Datablocks, commands, undo, projects and where they are saved |
| others | One workspace or editor each: `atlas`, `data`, `mocap`, `motions`, `nodes`, `playground`, `playtest`, `timeline` |
| `server/` | The dev server's plugins: projects, the corpus routes, training and Gym runs, certificates |
| `scripts/` | Command-line checks and tools run against the dev server: the course, the Gym runner, realism, lint |
| `tools/` | Offline tools: dataset importers to BVH, the learned-model trainer, model conversion |
| `projects/` | Example projects, opened with `?project=<name>` |
| `examples/` | A small game made with an exported Character |
| `docs/` | The manual (`docs/manual`, Help > Manual opens it as `docs.html`), the glossary (`docs/terms`: a term, its aliases, the page that explains it and an optional picture) and design notes. `src/docs/pages.js` reads them for the Manual, the term cards (`terms.js`) and the `docs.*` commands the assistant searches and opens them with |
| `data/` | Not in git: your projects (`project` and `projects/`), Global, the motion capture, caches and exports |

## As a static site (GitHub Pages)

`npx vite build` makes a static Aya in `dist/`: it runs from any folder, as GitHub Pages serves it, and needs no server.
The examples ship read-only beside the app, with their models built (`projects/<example>/models`, refreshed by
`node scripts/example-models.mjs` after a model build). What only a server has (the Gym, Mocap, Data, Atlas, the
assistant) is left out.

A static Aya keeps its files in an **Aya folder** laid out as this checkout: `data/project`, `data/projects`,
`data/global`, `data/media`, `data/exports`, `data/mocap` and `data/cache`. It is the browser's own storage (OPFS)
until the visitor picks a folder on disk in Preferences > Storage (Choose Folder), for large or loss-sensitive files.
The browser remembers that folder and asks once in each new session. A checkout of Aya can be its own Aya folder, shared
with the dev server.

Training runs where Aya runs (`src/training/trainer.js`): on the dev server in a process of its own, or in the
browser's workers over the Aya folder. Both run the same pipeline through a host (`src/training/host.js`:
`host.node.mjs` or `host.browser.js`). `node scripts/datasets.mjs [folder]` lists the clip sets a folder holds, their
licences and where to get the rest. `node scripts/train-check.mjs` trains two sets in Node and in a real browser and
checks they agree. The page is cross-origin isolated (SharedArrayBuffer, WASM threads): the dev server sends
the headers, and on a host that cannot, `public/isolation-sw.js` adds them. On a first visit `index.html` stops before
the app loads and loads again once the worker controls the page, some 30 ms. `.github/workflows/pages.yml` deploys it on a push to main, once Settings >
Pages > Source is GitHub Actions. `node scripts/pages-check.mjs` builds it, serves it under `/Aya/` with no API and
checks it in a real browser.

Where projects live is a Backend (`src/store/backend.js`): `dev-server-backend.js` on the dev server, `local-backend.js`
in a static Aya (`?backend=local` tries it on the dev server). Each gives a project as a ProjectStore (`store.js`):
`devServerStore`, `localStore` or, for a shipped example, `staticStore`. `src/store/backend.test.mjs` runs the one
contract on both.

## On a phone (HTTPS)

A page over plain HTTP on a network address is not a secure context, so WebGPU, the browser's project storage, the
camera and Install as an app are off. Serve HTTPS next to the HTTP server:

```
npm run dev          # http://<IP>:5515
npm run dev:https    # https://<IP>:5516
```

The first start makes a certificate authority for this checkout ("Aya local CA (<name>)", in `.certs`, never
committed) and a server certificate it signs for localhost, the machine's name, `<name>.local` and every LAN address.
A new address gets a new server certificate without a restart. Nothing is added to the PC's trust store.

Help > Use on Phone shows the steps. A phone on the network that doesn't trust the authority yet is offered them when
Aya opens:

1. Scan the HTTP setup code and open Aya over plain HTTP, which needs no certificate.
2. Download the authority: `/ca/aya-ca.crt` for Android, `/ca/aya-ca.mobileconfig` for iOS, `/ca/aya-ca.pem` for
   other devices (both servers serve them).
   - Android: Settings > Security > Encryption and credentials > Install a certificate > CA certificate.
   - iOS: install the profile in Settings > General > VPN & Device Management, then turn on full trust in
     Settings > General > About > Certificate Trust Settings.
3. Open the HTTPS address. The panel's check shows a secure context, a trusted certificate and WebGPU.

## Install as an app

Chrome and Edge offer Install Aya (the icon at the end of the address bar, or Install Aya in Use on Phone) at
http://localhost:5515 and on any trusted HTTPS address. On a phone: Chrome menu > Add to Home screen > Install, or in
Safari: Share > Add to Home Screen. Help > Reset to Factory Defaults brings this browser's preferences back and keeps projects.

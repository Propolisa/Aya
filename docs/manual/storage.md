---
id: storage
title: Where Your Work Lives
summary: One Aya folder holds your projects, Global, exports and motion capture, in the browser's storage or a folder on your disk you pick once.
order: 8
ui:
  - USERPREF_PT_storage
  - USERPREF_PT_saveload*
operators:
  - storage.choose_aya_folder
  - storage.allow_aya_folder
  - storage.forget_aya_folder
  - storage.export_aya_folder
  - storage.import_aya_folder
  - storage.import_apply
  - storage.clear_browser_data
---

# Where Your Work Lives

Everything Aya keeps for you sits in one **Aya folder**, laid out as Aya's own repository:

| Folder | What it holds |
| --- | --- |
| `data/project` | The project you work in |
| `data/projects` | Your other projects |
| `data/global` | Global: reviews, presets and what every project shares |
| `data/media` | Videos and pictures, such as mocap takes |
| `data/exports` | What Training and engine exports make, and built models |
| `data/mocap` | Motion capture clip sets, for Training |
| `data/cache` | What Aya can work out again, kept to save time |

## In the browser or on your disk

Aya starts with its Aya folder in the browser's own storage (OPFS). Nothing to set up, and it survives reloads. But
the browser may clear it when space runs low, and you can't open it from your file manager. On a site that hosts other
apps too, such as a github.io project site, they share that storage: clearing the site's data clears all of them, and
Aya says so when it starts.

For work you can't afford to lose, or files too large for the browser, choose a folder on your disk:
Preferences > Storage > Aya Folder > Choose Folder. Aya asks for permission once and remembers the folder. In a new
session the browser asks again with one click, Allow.

> **Tip** Point Aya at a checkout of Aya itself and the dev server and the browser share the same projects, Global and
> clip sets.

Forget goes back to the browser's storage. The folder on disk keeps its files.

## Where am I?

The badge beside the project's name in the top bar always says where this window keeps your work: **Dev Server**
(green), **This Browser** (amber, since a browser can clear its storage) or the name of your folder. Hover it for the
full location.

## Moving to an Aya you run yourself

Say you sketched a rooftop chase in Aya on the web, then installed Aya from its repository to train your own model.
Your work moves across in three steps, and nothing is lost or written over along the way.

1. **Export.** In the web Aya, Preferences > Storage > Export writes the Aya folder as one .zip, with every file's
   hash in it. If your Aya folder is already a folder on disk, there is nothing to export: use that folder.
2. **Import.** In your own Aya, Preferences > Storage > Import... takes the .zip, or the folder's path. It checks every
   file arrived whole and shows a plan: each project, clip set and Global datablock is **New**, **Same as here**,
   **Adds files** or **Differs**. New things come in. Things that differ stay as they are unless you choose Keep both
   (as a new project) or Replace (the old one is moved into `data/imports`, never deleted). The web Aya's own
   project always comes in as a project of its own, `browser-project`.
3. **Clear, if you want.** The import shows a receipt. Back in the web Aya, Clear Browser Data takes that receipt and
   empties the browser's copy. It refuses if the receipt is wrong or anything changed since the export.

The .zip stays unpacked in `data/imports` as it arrived, so even what you left out can be brought in later.

## Saving and recovery

A project saves when you press Ctrl S. Until then, changes are kept as recovery snapshots in the same folder, so a
crash or a closed tab loses nothing: File > Recover brings them back. Each save keeps a revision, so an older version
is never more than a click away.

On the dev server, projects live in the checkout's `data/` folder, the same layout.

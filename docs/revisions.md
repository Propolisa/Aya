# Revisions, links and locks

Iterate freely without losing anything, and let what depends on a graph keep working while it changes. The model
follows Observable's notebooks: every save is a revision, imports pin a version or follow the latest, `with` injects your
own values into what you import, and a fork starts from any revision and remembers its parent.

## Revisions

- Every saved change to a datablock (a graph, Group, Clip, Character, Pipeline) adds a revision: its number, its time,
  its author and a hash of its content. A revision is never changed or deleted by an edit.
- The History pane lists them, compares any two (a diff of values and of nodes and wires), and restores one. A restore
  is a new revision, so it can be undone too.
- A revision can be named (a tag such as "v2" or "shipped"); a name points at one revision.
- Undo stays per session, on top of this; recovery snapshots stay as they are (`aya-overrides-and-recovery`).

## Where revisions live

Through the store contract (`src/store/store.js`), never a backend of its own: a store keeps a revisions area beside
the project, as it keeps `.recovery`, with each datablock content stored once by hash (as recovery's blobs are) and a
small log per datablock of its revisions. So the dev server's folder, OPFS, a folder the user picks, and a server
later all keep history the same way, and syncing between them is copying the blobs one lacks.

## Links follow or lock

A link to another datablock (`src/core/library.js`) names a revision or not:

```js
{ link: { library, id, version } }   // version: a number or a name; left out, it follows the latest
```

- **Following** is for iterating: your own graph used in your own project reads its latest revision.
- **Locked** is for depending: instancing someone else's graph locks to its revision then, as Observable locks an
  import. When a newer revision exists, the link shows it, with the diff; Update moves the lock in one undoable step.
- Overrides and input bindings stay with the instance (as Observable's `import {chart} with {data} from ...` replaces
  the imported notebook's `data` for that import only), so updating keeps them; one that no longer applies is kept and
  reported as a conflict, as overrides already are.

## Processes keep a lockfile

A run that must not change under it (an export, a game build, a training job, a Recording, a trial) keeps a lock: every
datablock it resolved, by id, to the revision and hash it used. Running it again resolves through the lock, so it plays
the same whatever was edited since; replaying a Recording uses its lock, and `--branch` can replay it under the latest
instead to compare.

## Forks

Fork any revision: a new datablock with `forkedFrom: { id, version }`. It compares with its parent at any time, and
offers its changes back as a suggestion the parent's owner merges whole or change by change.

## Cycles and dynamic links

- **A graph that uses itself**, directly or through others, is found when links resolve and compile: the instancing
  node reports the cycle's path (A uses B uses A) and plays its inputs' defaults, instead of looping or crashing. A
  locked link can never form a new cycle by an edit elsewhere, because the revision it names is fixed.
- **A wire loop inside a graph** is an error on the wires that close it, as Observable rejects a circular definition,
  unless it passes through a node that holds state (a value from the frame before), which is how feedback stays
  deterministic.
- **Dynamic links**, a link chosen at runtime (an input of type `block` or `asset` bound from a node's output, such as
  `glb_links`), resolve through the process's lock when it has one, and otherwise by the instance's rule (follow or
  lock). While one loads, its input plays its default; the revision it resolved to is kept in the lock, so a replay
  resolves it the same.

## In Aya

- `src/store/revisions.js`: a store's revisions area (`.revisions`: `logs/<collection>/<id>.json` and `blobs/<hash>.gz`,
  the blob store recovery uses, `src/store/blobs.js`). Each save appends one (`src/store/saving.js`), Global's writes too;
  a kind with `history: false` (Recordings, Reviews, Takes) keeps none.
- `src/core/library.js`: `Link.version`, `linkRevisions` (current, latest, newer); another project is the library
  `project:<name>` (`src/store/project-library.js`), linked locked by default when its author is not yours.
- Commands: `history.list`, `history.compare`, `history.restore`, `history.tag`, `data.link_update`, `data.fork`,
  `data.suggest`, `history.suggestions`, `history.merge`. Tags and merges undo with the rest (`doc.setOutside`). The
  History editor shows the datablock last made active, with the suggestions its forks made to merge whole or change by
  change; Properties shows `r1 > r2` on a link with a newer revision.
- Suggestions live in the parent's revisions area (`suggestions/<collection>/<id>.json`). A merge applies the changes
  as a link's override applies (`applyChanges`): a value changed here too since, or an item gone, is kept out and
  reported as a conflict; on a linked datablock the changes are overrides.
- Sync targets (`src/store/sync.js`) copy the blobs the other lacks and merge logs by revision (`syncRevisions`).
- `src/store/locks.js`: a Recording, an exported package and a trial keep `lock`; `scripts/replay.mjs` resolves through
  it, `--latest` under the latest. A saved Recording keeps the content its lock names in Global's revisions area; a
  package holds its content itself. Loading a page never writes Global.
- `src/core/cycles.js`: `usesOf`, `cycleThrough`, `cyclesIn` and `usable(data, from, to)` for what inlines a graph;
  cycles are reported when a project loads, and `data.link_update` refuses a revision that would use itself.

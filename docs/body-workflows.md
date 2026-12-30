# Who the Body workspace is for

Each way in below should be easy on its own, and lead into the others: all of them end in the same Body, with the same sliders,
maps and overlays. Check a change against every row it touches.

| An artist wants to | Starts from | It is easy when |
|---|---|---|
| Match a character they have | This Model | One click, seen as it happens, and Model's Materials and Gap to Model show at once whether it is them |
| Make someone from photos or a video | Pictures dropped in | Several views and lights are fine; the head, skin and light are worked out together, each shown beside its picture and each correctable |
| Invent someone | A preset or a variation | Every start is a plausible person, sliders are named as people speak, and nothing can break a face |
| Stylise | Any body | Sliders go past life on request, and the likeness and skin follow |
| Mix people | Two or more faces | Each face is one slider, and what it replaces lets go |
| Make a family or a crowd | Any body | Variations keep the kinship; many are made and saved at once, by hand or by script |
| Change skin | Any body | Tone, age, freckles, make-up, sweat and scars are sliders over the maps, and maps can be painted or swapped |
| Shape by hand | A spot on the body | Point and drag what is seen; the shapes and numbers are one level down for who wants them |
| Dress and animate | A Body in the Character workspace | Clothes, jaw, eyes and expressions work on it as it is, with no step in between |
| Ship it | A finished Body | Levels of detail, maps at chosen sizes and a rig leave together, with their budget shown |
| Check and automate | Overlays and scripts | Every number an overlay draws can be read, and every button is a command |

What holds for all of them:

- Something is on screen at once and gets better; no one waits at a blank view. A long step says what it is doing and can be stopped.
- Every change undoes, and Before shows what it was.
- A starting point is never a dead end: whatever made a Body, all of it can still be turned.
- What is guessed (a hidden ear, a light, a skin's true colour) is marked as guessed and can be set by hand.
- Artists see faces, skin and light. Shapes, layers and the graphics card stay out of the words, one level down.

## On its own

In time a link opens Aya as a character tool alone: this workspace, the SDF Editor in it for the shapes, and import, export and
saving. It is the same app from the same files, opened on one workspace with the rest left closed, never a copy or a second build.
The link is there already (`?workspace=body`); what is left is to begin without a project and to keep the other workspaces out of
sight.

- A model dropped in is enough to begin: no project to set up first, no Character to play.
- It runs as static files; no step needs the dev server.
- What it does not use, it does not wait for.

## Opened again

What a Body is worked out to be is kept in its project (`.derived`), so it opens as it was left and is not fitted, laid out
and meshed anew. Each file is named by all it was made from (`creator/kept-parts.js`, `creator/jobs.js`):

| Kept | Made from |
| --- | --- |
| `likeness` | the fitted shapes, the model's skin about a part, and the part's place |
| `parts` | the shapes about the part and its likeness: its mesh, and what its skin is like there |
| `stands` | the part, and the shapes as its sliders have them: where its skin lies |
| `heads` | the face part: how GNM's head lies under it, for its expressions |
| `teeth` | the jaws' shapes: each jaw's mesh |

A slider moves where parts stand and leaves the rest. A fit makes all of it again. Only the newest of each part is kept, and
the folder may be deleted at any time.

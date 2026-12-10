# Drag and drop

Drag and drop works as in Blender's window manager (`src/ui/input/dnd.js`). A drag carries items, and editors
register drop boxes that say what they take and what a drop does. While you drag, a label by the pointer says what
the drop will do and the area that takes it is outlined. Esc or the right button cancels.

## Items

An item is `{ type, value, label }`. The types in use:

| Type        | Value                      | Dragged from                                 |
| ----------- | -------------------------- | -------------------------------------------- |
| `clip`      | a Clip's key               | the Library, the Outliner's Clips     |
| `datablock` | `{ collection, id }`       | the Outliner                                 |
| `file`      | a `File` (`mime`, `name`)  | the system: files dragged onto the window    |

## Starting a drag

- A list that uses the shared selection (`defineSelection`) gives a `drag(keys)` that turns keys into items. A drag
  from an item then drags the selection, or that item alone when it is not selected. A drag from empty space still
  draws a box.
- Any element can drag with `v-drag="() => items"`.
- Code that handles its own press can call `startDrag(items)`.

## Taking a drop

```js
import { defineDropBox } from '@/ui/input/index.js';

defineDropBox({
  id: 'clip.strips', type: 'clip', editor: 'clip',
  poll: (items, at) => !!clipEditor.path,
  label: (items, at) => `Add ${items[0].value}`,
  command: 'clip.strip_add',
  input: (items, at) => items.map((i) => ({ clip: i.value })),
});
```

- `at` is the place under the pointer: `{ el, x, y, area, editor }`.
- `input` may give one input or a list, each run in turn. A box with `drop(items, at)` runs code instead of a command.
- The first box whose type, editor and poll match takes the drop, with the items of its type.
- A failed drop shows a toast. A linked datablock asks for a local copy, as any edit to it does.

## Boxes so far

- Clip editor, `clip`: a strip where it falls, on the track under the pointer or a new one.
- 3D Viewport, `clip`: a Clip layer on the playing Character.
- Mocap editor, `file` (video): read into the Clip shown, as Open Video does.

`scripts/dnd-check.mjs` drags each in the app and takes pictures.

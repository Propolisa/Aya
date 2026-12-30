---
id: scripting
title: Scripting
summary: Add your own nodes, layers, checks and rules as small Scripts kept in the project, written in Aya or in your own editor.
order: 10
ui:
  - TEXT_MT*
  - TEXT_PT*
operators:
  - script.new
---

# Scripting

Throw a stone at the Archer's practice dummy and it shouts "Ow!", then "Rude.", then "Seriously?". That is a Script:
a page of JavaScript in the project, not a feature of Aya. Everything the Archer does beyond walking (the bow string,
the arrows' flight, the score, the slow-motion follow cam) is a Script like it.

## Write one

The Scripting workspace has the 3D Viewport above the Text Editor. Text > New Script asks what kind:

| Kind | What it does | For example |
| --- | --- | --- |
| Node | Runs each frame in the motion graph: inputs in, outputs out | The Archer's score |
| Layer | Changes the motion or the pose, in a layer stack | A limp |
| Stage Method | A new way for a pipeline stage to work | A different turn |
| Check | A value over time the Gym judges | Hand height while carrying |
| Rule Situation | What calls for a move, and how well a move fits | A ledge worth looking at |
| Module | Helpers the others import | |

Save and it runs. An error points at its line, and fixing it reloads only what uses it. A node's `step` gets the
time, its inputs and its own state, and returns its outputs:

```js
export function step(ctx, { struck }, state) {
  if (struck) state.score += struck.data?.points ?? 0;
  ctx.hud('Score', state.score);
  return { score: state.score };
}
```

## The model's pieces and gear

A node can change what the Character's model shows as it plays. `ctx.pieces` lists the model's mesh pieces, and
`ctx.hide` hides some this step, by id. `ctx.wear(id).show(n)` shows only the first n items of a Wearable the Body
wears, such as the arrows left in a quiver made with Extract Wearable:

```js
export function step(ctx, { arrows }) {
  ctx.wear('quiver').show(arrows);
  return {};
}
```

These play the same in every engine a project is exported to.

## In your own editor

Scripts are plain files in the project's `scripts/` folder, with types for VS Code and other editors. Edit them there
and Aya picks up the change. Since Scripts are project data, they travel with the project and its exports.

The [motion graph](../motion-graph.md) notes explain what a Script can read and how it is placed in a graph.

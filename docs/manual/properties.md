---
id: properties
title: Properties
summary: Edit the active Character and everything it uses, a tab for each, as Blender's Properties editor does for the active object.
order: 2
ui:
  - SCENE_PT_project
  - CHARACTER_PT*
  - PIPELINE_PT*
  - SKELETON_PT*
  - PARKOUR_PT*
  - RULE_PT*
  - STYLE_PT*
  - CAMERA_PT*
  - TIME_PT*
operators:
  - properties.context
  - wm.project_set
  - data.set
  - data.make_local
  - data.make_local_copy
  - data.override_reset
---

# Properties

The Properties editor shows the active Character and what it uses, one tab for each. The tabs are grouped and coloured
as Blender's: the project and the scene's settings first (Project, Time, Camera, Input, Items), then the Character's own (the Character, its
Pipeline, Parkour, Rules and Skeleton), then its looks (Styles).

## The active Character's tabs

The Pipeline, Skeleton and Parkour tabs show the ones the active Character uses. Choosing another from a tab's browse
menu gives it to the Character, as choosing a mesh in Blender's Data tab does for the active object.

**Shoulder Breadth**, in the Skeleton tab's Proportions, says how long the collarbones are, 1 as modelled. Many models have
their shoulder joints set wider than people do: at 0.9 the arms sit closer to the trunk, the skin follows, and hands
still reach what they hold. The model's file is never changed, and exported games draw the same.

A Gym, a Recording, a Review or a Script has an editor of its own. Its tab shows only while you have chosen one, from
the Outliner for example.

## Panels

Each tab's settings are in panels. Click a panel's header to fold it, drag over headers to fold several, and drag a
panel by its grip to move it. Settings that belong together fold out under their own heading inside a panel.

## Presets and overrides

A Character made from a preset links to it: it follows the preset, and a value you change is an override, shown in its
own colour. Right-click a value to reset it to the preset's. The link button at the top of a tab makes a local copy when
you want to add, remove or reorder what the preset has.

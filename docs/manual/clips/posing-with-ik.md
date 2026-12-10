---
id: posing-with-ik
title: Posing with IK
summary: Turn on IK for a Clip's arms and legs, pose by moving hands and feet, and make a boxing guard, punches and a combo.
order: 5
ui:
  - VIEW3D_MT_pose*
  - VIEW3D_PT_pose_ik
operators:
  - pose.ik_add
  - pose.ik_clear
  - pose.ik_influence
  - pose.mode_toggle
  - pose.translate
  - clip.key_insert
  - pose.apply
---

# Posing with IK

IK holds a hand or foot where you put it and bends the elbow or knee to reach it, as Blender's IK constraint does. It
is the quickest way to pose a Character: move the fist to where the punch lands, lower the hips and the feet stay on
the floor.

The Boxing example has the poses and animations made in this tutorial. Open it from File > New > Boxing.

![The guard, jab, cross, hook and uppercut](../../media/boxing-poses.png)

## Turn IK on

1. Open a Clip in the Clip Editor. IK works on Clips kept as keys: if it is samples or components, use Clip > Convert to Keys.
2. In the 3D Viewport, press Ctrl Tab or click Pose Mode in the header.
3. Click a hand or foot (or any bone of the limb) and press Shift I, Add IK to Bone. The sidebar's Pose tab has the
   same switch for each limb in the Inverse Kinematics panel.

Adding IK keeps the pose. Each limb with IK shows its target: a ring with a dashed line to the hand or foot.

![Pose > Inverse Kinematics and the IK panel](../../media/pose-ik-menu.png)

## Pose with targets

- G on a hand or foot moves its target, and the limb follows. Type a distance as in Blender: G X 0.1 Enter moves it
  10 cm to the Character's right. Y is up, Z is ahead.
- Move or turn the hips and chest freely. Targets stay where they are, so planted feet stay planted and a fist stays on
  its mark.
- A straight limb bends the natural way: knees forward, elbows down and back. Once bent, a limb keeps bending the way
  you posed it.
- I keys the pose, as usual. The target is keyed with it.
- Influence in the IK panel blends between the keyed rotations (0) and the target (1).

The keys always hold the pose you see. Ctrl Alt I, Clear IK, removes the targets and keeps the pose, so you can turn IK
on for a few edits and off again.

## Make a guard

1. Add IK to all four limbs: A selects every bone, then Shift I.
2. G the left foot ahead and the right foot back to set an orthodox stance.
3. Select Hips, G Y -0.08 Enter to sink into the stance, and R Y 25 Enter to turn side on. The feet stay down.
4. G each hand up by the chin, the lead hand a little further out.
5. Select all and apply the `fist` pose from the Pose Library to close the hands. A pose applied or pasted carries the
   IK targets of the limbs it keys.
6. Press I.

## Punches

Each punch is the guard with a hand's target moved. Copy the guard (A, Ctrl C), open a new Clip, add IK, paste it
(Ctrl V), then:

- **Jab**: G the left hand Z 0.28, straight ahead.
- **Cross**: R Y -60 on Hips to turn into the punch, then G the right hand ahead to where the jab landed.
- **Hook**: R Y -20 on Hips, R Z -35 on the left upper arm to lift the elbow, then G the left hand across. IK holds the
  hand while the upper arm turns, so the elbow swings up around it.
- **Uppercut**: lower the Hips a little more, R Y -20, then G the right hand up and ahead.

## Animate a combo

An animation is poses keyed at times. With IK on all four limbs, apply the guard at 0 s, the jab at 0.15 s, the guard
at 0.3 s, the cross at 0.5 s and the guard at 0.75 s and 0.9 s. Each pose brings its targets, so the lead foot keeps
its place through every punch. The guard bounce is the guard at 0, 0.3 and 0.6 s with Hips raised 3 cm at 0.3 s.

![The jab-cross](../../media/boxing-jab-cross.png)

## Under the hood

IK is part of the Clip's own graph: one Two Bone IK node per limb, reading a point input keyed in the Clip. Nothing
else changes, so the Clip plays the same in the Timeline, a strip or a Character's pipeline. Open the Clip's graph in a
Node Editor to see the nodes or add a pole target, but the panel is all a normal posing session needs.

# Make a High Five from Touch Things

A new behaviour made the way Blender makes a variant: duplicate one that is close, then edit the copy. Here Touch
Things becomes High Five. The result ships as the `high-five` preset (`src/motion/interact/presets.js`), and the town
has a raised hand on a post by the start to try it on.

## Steps

1. In the Motion workspace, select the Touch Things node and press Shift D. The copy, Touch Things.001, follows the
   pointer; click to place it. It is a local Behaviour with its own copy of the touch rule, not yet followed.

   ![Touch Things.001 placed under the behaviours](media/high-five-1.png)

2. Press Tab to enter it and click its rule. In Properties set Name and Label to High Five (the label is what the
   context prompt and the touch button say), Tag to `high-five` (it reaches only for things marked so) and Height to
   1.2 to 2 m. In its Action field, pin the one-handed right reaches (the SingleHandAR moves whose hand rises over the
   head and shoulder): the other reaches lift both arms or use the left hand.

   ![The rule edited in Properties](media/high-five-2.png)

3. Edit its layers: delete Left Hand; on Right Hand set Timing to Strike (in quickly, held a moment, sprung back) and
   Palm to Ahead (palm to the target, fingers up). Add a Transform Bone layer named Lean In before it: bone `spine`,
   rotation 8 degrees on X in the character's space.

   ![The layers: Lean In and Right Hand](media/high-five-3.png)

4. Press Tab to leave the behaviour, rename it High Five (Outliner, Behaviours) and drag from its output to the Warp
   node's Rules input. The Character now follows it.

   ![High Five linked to the Warp](media/high-five-4.png)

5. Play and walk to the raised hand. The prompt offers High Five; press 1 (or tap the High Five touch button).

   ![The prompt](media/high-five-5.png)

6. The right hand comes up and meets the hand palm first, holds, and springs back.

   ![The reach](media/high-five-6.png)
   ![The contact](media/high-five-7.png)

To ship it for every project, a developer copies the rule into `RULE_PRESETS` in `src/motion/interact/presets.js`, as
`high-five` is. Alt D shares instead of copying; Ctrl C and Ctrl V copy nodes to another Character.

Another Character's hand is not a target yet: Play runs one Character, so a target is markup in the level.

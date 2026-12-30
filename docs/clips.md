# Clips: the Design

A Clip is motion: recorded data, tracks of strips that play other Clips, or both. A take, a composed action and a whole
film are all Clips, and a strip's Clip can hold strips of its own to any depth. Clips are kept in Global by default,
keyed `<dataset>/<name>`, so every project can use them.

## Stories it meets

Each story names how it is done. The Clips test (`src/clips/clips.test.mjs`) covers the ones marked with a check;
`scripts/clips-check.mjs` shows the editor ones in the app.

### Animator

1. Record a wave and a head turn, scrub back to the wave, and record a face pass from the playhead onto a new track,
   watching the result on the Character in the 3D Viewport as it records (its Head, Torso and Body views frame the
   part to watch). Record (Shift R) starts a strip growing from the playhead while the Clip plays on, and stopping
   keeps everything the camera saw, the body with its fingers and the face, as one Clip, `mocap/<take>` in Global,
   placed there: every channel as captured, beside the compressed copy it plays (Motion Quality). Perform At (beside Record) records at a slower pace, steadier and sharper on a webcam: the
   Clip plays along at that pace, and the take's strip plays it back at full speed (its Speed). The sidebar's Preview
   panel plays the Clip over the Character's own motion, over a base Clip (adding or replacing as the Clip's Blend
   says) or alone over the Rest Pose: then it plays as its data has it, its root moving the Character and setting the
   hips' height, after every other layer and with no balance, as the Motions viewer shows it. The Character's facing
   or the Clip's is kept. The playhead is the stage's clock: Play and Pause are the stage's, a paused playhead scrubs
   to the frame that played that time, and a time not yet played is a seek kept in the frame's input, so replays and
   the Onion Skins show it. While a Clip editor shows a Clip, the 3D Viewport's top left says so; click it to turn the
   Clip editor's influence off and on (`clip.influence_toggle`). The Onion Skins and Motion Curves draw while playing
   too, snapped to their steps. In the Mocap workspace the Clip editor sits under the video, on a new Clip each time
   the workspace opens. A new Clip is kept, as `mine/clip-<time>`, only once a take is recorded or a strip is added or
   dropped into it. ✓
2. Build an action from library clips: one clip's upper body over another's legs. Each strip masks bones and groups. ✓
3. Layer a look or a breath over an idle without replacing it: an additive strip adds its change from its first frame. ✓
   Choose what a Clip moves and how much: its Influence (the Clip editor's Clip tab, or Weight Paint in the 3D
   Viewport's header, Alt W) is a weight per bone and a Blend, Auto, Add or Replace. Auto adds when the Clip moves only
   part of the body: a weight below 1, or a bone it has no channels for. Weight Paint paints the weights on the body in
   Blender's blue to red as Blender's Weight Paint does: Draw, Add, Subtract or Blur with a Weight, a Strength (Shift
   F), a Radius (F) and a falloff; Ctrl subtracts, Shift blurs. The pose plays the stroke as it paints, and each stroke
   is one undoable step. The panel's sliders set exact values (`clip.influence_set`, `clip.influence_clear`,
   `clip.influence_paint`). ✓
4. Trim, retime and loop a strip: `from`, `to`, `speed` and `repeat` in the strip's properties, or a drag to move it. ✓
5. Blend from one action to the next: two strips on separate tracks overlap, the upper one eased in. ✓
6. Reuse a greeting in several scenes and fix it once: a strip follows a Clip by key, so a fix reaches every user.
   Make Local copies it into the strip to change one use only. ✓
7. See a whole film at once: unfold any composite strip to see its tracks in place, in this Clip's time. Tab enters
   it to edit, and the header's trail leads back out. ✓
8. Ship a finished composite: Bake turns a strip or a whole Clip into data that plays the same. Unbake restores the
   strips, or the key a strip followed. ✓
9. Audition: mute a strip or a track, or solo tracks. ✓
10. Undo any step. ✓
    Name and tag a Clip at any time: the sidebar's Clip panel (F2 names it; its key, which strips play it by, stays).
    Tags in use are offered as you type, each in a colour made from its name; right click a tag to set its own colour,
    kept in Global's `tags` for every project (`clip.name_set`, `clip.tags_set`, `tag.colour_set`). ✓
11. Tell at a glance what each strip is: data, basic or composite by colour, a link mark and dashed rim when it
    follows a Clip by key, a stripe when baked, + when additive, red when it plays nothing (a missing Clip, or one
    that would play itself) with the reason in its tooltip. The rows' head says the same of the Clip shown. ✓
12. Block out a move in a minute, as in Blender's pose mode. Clip > New in the Clip editor makes a Clip kept as keys,
    played alone over the Rest Pose. Ctrl Tab over the 3D Viewport, or Pose Mode in its header, poses the Clip editor's
    Clip; the header names the active bone and the sidebar's Pose tab keys it. Click a joint or bone to select it (Shift
    adds, A all, Alt A none). R turns the selected bones as the pointer turns about them: X, Y or Z constrains it to that
    axis, again to the bone's own, a typed number gives degrees; a click or Enter keeps it, Esc or a right click puts it
    back. G moves the root the same way; Alt R and Alt G clear them. The pose shows at once and is never kept until I
    keys the selected bones at the playhead (the Hips key the root too); Alt I deletes their keys there, T sets their
    keys' interpolation (Constant to block, Linear, Bezier), Up and Down jump between keys. Moving the playhead drops a
    pose not keyed. Keys show as diamonds on the Clip editor's ruler, lit where a selected bone has one and filled under
    the playhead; click one to go there, drag it to move those keys in time. Each key change is one undoable step
    (`pose.mode_toggle`, `pose.select`, `pose.rotate`, `pose.translate`, `clip.key_insert`, `clip.key_delete`,
    `clip.key_interpolation_set`, `clip.keys_move`, `clip.key_jump`). ✓

### Game developer

13. Play a Clip on a Character over its locomotion: a Clip layer in the stack, masked and weighted like any layer, its
    weight driven by a rule or a script through its data path. ✓
14. Play long sequences cheaply: inactive strips cost nothing, and a frame of a 1,500 strip film takes about 20 µs. ✓
15. Script everything: `clip.new`, `clip.strip_add`, `clip.record`, `clip.bake`, `clip.unbake`, `clip.make_local`,
    and `data.set` on any strip field. ✓
16. Use corpus clips: a strip plays a span of any library clip (`100style/...`) as it plays an authored one. ✓
17. Turn a mocap Take into a Clip, the camera's confidence per bone kept as its coverage. ✓
18. Capture a face: the Face mode records MediaPipe's 478 face points as offsets from the performer's rest face, in
    the canonical face's frame (`face`). The rest is locked from their neutral frames as they come, with how the
    Landmarker's mesh leans as the head turns, so turning or nodding does not read as expression. Also recorded: its
    52 ARKit blend shapes (`shapes`) and the head's turn, added over the neck and head. The Blueprint panel draws the
    Clip at the playhead on no Character: the face's mesh, the body's bones and the strongest shapes. A Character's
    morph targets play the shapes by name (`eyeBlink_L` and `EyeBlinkLeft` are `eyeBlinkLeft`); a Clip layer's Morphs
    setting makes any other target from shapes, weighted. ✓
19. Keep captures small: a part that moves less than a tolerance is kept once, in its data's `rest`, and plays still.
    A capture keeps its channels whole (`raw`); the copy it plays keeps only the points that move. The rest is kept as its principal components over time
    (`spectral`): its frames measured from its mean pose, the few directions it moves in found by PCA, and each
    direction's curve kept as the leading terms of its cosine series (Fourier compression for clips that need not
    loop). The directions are turned within the space they span until each moves as few parts as it can (varimax), so
    a component is local and falls off smoothly over its neighbours; parts a component barely moves are left out of
    it. Every part stays within a tolerance: 2 mm or 0.1 degree of the body, 0.002 eye widths of the face, 0.004 of a
    shape. ✓ Edit them in the Graph Editor's Clip mode (`graph.mode_set`): the Clip editor's Clip in any format (keys,
    components or samples, `src/clips/formats.js`), a lane for each of the eight channels of the kind chosen that move
    the most (Show All gives every one a lane). A keys Clip shows its F-curves and their keys. Components and samples
    show the curve as captured faint under the reshaped one, with a few Bezier keys fitted to its broad shape, not one
    per wave; the Bezier's change from its fit is added over the curve, so its detail rides along and what was
    captured stays as it was. Drag a key up or down, or select it and drag a handle to change its slope; click the
    curve to add a key. X deletes a key, Reset clears a captured channel's edit (`clip.curves_set`). The Clip menu
    converts a Clip to samples, components or keys (`clip.convert`) and folds its edits in (`clip.fold_edits`); Unbake
    restores it. A dataset's clip (parkour/..., cmu/...) is edited as a copy: Edit as Clip in the Motions viewer
    (`clip.edit`), or a drop on the Graph Editor, keeps it in Global as mine/<its name>, kept as components, and opens
    it in the Clips workspace with its curves in the Graph Editor, played over the Rest Pose. Dropped on the Clip
    editor or the 3D Viewport it plays that copy too. The copy is made once and taken again after. ✓ Or in the 3D
    Viewport: Onion Skins > Motion Curves draws where the Clips playing at the frame shown move the joints over the
    span the ghosts cover, fading as they do, for a Clip kept in any format. A composite Clip's curves are those of
    the Clips its strips play there, followed down by key. Each curve passes through its joint as the Character holds
    it, with ticks for its twist; Curves Of picks the most active joints, the most active channels (components,
    F-curves or bone turns), or the joint selected. Its dashes are equal steps of time (Dash Every, in the Clip's
    frames; 0 draws it whole), so long dashes are fast and short ones slow, and a tube or ribbon is thinner where the
    joint moves faster (Thin Fast). Both are built once with the curve, so nothing is rebuilt as it plays. The Curve
    Tool says what a drag does, as Blender's curve editing and sculpt brushes do:
    - Point: each curve has control points at the frame shown and at the Clip's keys in the span (authored, or fitted
      to its broad shape); click the curve between them to add a point there. Hover or click a point to show its two
      handles, the curve's velocity there as a key's handles are in time. Drag a point to move its joint then, or a
      handle's end to turn its velocity. The point chosen has a ring about its joint's twist axis: drag it to turn the
      joint about that axis there.
    - Grab pulls the curve from any point. Move does the same with the grip going along with the pointer. Smear slides
      the motion along its own path, so what the joint did there happens earlier or later.
    Every edit is one brush in space and time (proportional editing, docs/clip-authoring.md): Space Size reaches the
    joints near the grip, along the skeleton (Connected) or through space, and Time Size the frames near it, in
    seconds, along each joint's path (Along Path), or to the neighbouring points (0, Auto). The joints just outside
    hold. A drag on the Character's body, with no point chosen, grips the skin there.
    G, S and R move the point chosen, scale or turn the curve about it, as Blender's transform: X, Y or Z keeps it to
    that axis, again to the joint's own axis, a third time free; Shift X, Y or Z keeps a move or scale off that axis.
    Typed numbers give it exactly (metres, a factor or degrees), Ctrl snaps it (1 cm, 0.1, 5 degrees), Shift makes the
    pointer finer. G again slides the point in time instead (Ctrl snaps to whole frames). A drag works the same way
    until released. What the pointer is over lights up, the status bar names the keys, the mouse wheel changes
    Space Size (a ring shows it) and Alt with the wheel Time Size. Each reached curve shows its weight in the weight
    paint colours, and the span of time shows on the Clip editor's ruler and in the Graph Editor. Esc or the right
    button puts the curve back. Clicking empty space deselects. Confirmed, it is one change (`clip.curves_set`), and
    the timeline replays from the frame before the playhead under it (Clips count as settings), so the pose and the
    ghosts show it; the point chosen stays chosen. ✓
    Every tool shares one model, each part its own module. A tool (curve-tools.js) makes a gesture into a Field, a
    joint's move (and turn) over a time window. The model (curve-edit.js) solves the Field at each frame into the
    channels that move the joint there (its Jacobian, damped least squares), and the Clip's format keeps the change in
    its own form (formats.js `edited`). A new tool is a new Field; the model and the data stay as they are.
20. Play a face on any Character, with or without morph targets: its face cage (MediaPipe's face mesh) is fitted to
    its face by the Face Landmarker, on a picture taken square on in rest pose, each point placed on the skin under
    it. The skin near the cage is bound to it as Blender's Surface Deform binds a mesh, and follows the face's offsets,
    turned and sized to its face, before skinning. ✓
21. Adjust the cage in the Face editor (`face.edit`, View > Edit Face in the 3D Viewport, or any area set
    to it): a view of its own on a copy of the Character's model in rest pose, its face as modelled with the cage over
    it, while the Character in the 3D Viewport plays on. It and the result beside it navigate as the 3D Viewport
    does (the right button also pans). Click, Shift click, box (B), circle (C) or lasso select points; G or a drag moves them, S scales them (X, Y, Z
    along the face's axes); A selects all, Alt A none. Mirror (Shift X) mirrors each change across the face;
    Symmetrize copies one side onto the other; Fit to Face fits again. Cage, at the top right of the editor and of the
    result, draws the cage on that side or hides it (`face.cage_shown`). Reach sets how far from the cage the skin
    follows: 0.3 eye widths by default, the skin under the cage and not a hood or hair over it. The Landmarker places
    the forehead, temples and jaw where the skull is, under hair or a hood; S on the outline pulls them in. Each
    change is kept on the Character's `face.cage` and undoes as one. Proportional editing (O; Shift O or the header
    picks its falloff) moves the points near the selection too, as far as the falloff says by their distance; the
    wheel or Page Up and Down size its reach while a move runs, ringed and shaded on screen. Selected points and
    their edges take Blender's edit colours. Wireframe (Shift Z) draws the model's mesh in a colour of its own under
    the cage. As Played shows the face beside the editor as the cage deforms it, playing what the Character plays,
    live as points move. Done closes the editor. ✓
    Pin (or Ctrl click) pins the selected point to the face where clicked, as at a lip corner or along the lash line:
    the cage bends smoothly so each pinned point lies where it is pinned, never across the lips or lids, and the lip
    and lid cuts follow it. Pins show green, are kept on `face.pins` and hold through Fit to Face; Unpin (Alt P) frees
    the selected. A GNM cage keeps the identity GNM fitted it with (`face.identity`, `face.axes`) and the expression
    its face rests with (`face.neutral`), so a mouth modelled a little open plays shut when GNM's does. Identity, in
    the sidebar, lists the identity components moving the selected point most and the teeth's, each a slider that
    reshapes the cage, teeth and tongue as GNM shapes a face, edits and pins kept. A model may set its own components
    (Sophie's teeth), which Fit to Face applies. Fit to Face fits GNM's head to the face's own skin after the pictures
    place it (its identity, turn, size and place), then lays it on the skin: each point onto the nearest point of the
    skin's surface, and where the lips and lids meet onto the skin's own edge. It sets each jaw's teeth touching the
    inside of its lip. The
    Procedural Mouth shows its teeth, gums and tongue only through the gap between the face's own lips, its edges
    moving with them; the teeth are kept behind her lips as they move, and her own mouth's lining is not drawn while
    the mouth is. Its teeth are GNM's average ones, as a closed mouth shows none to fit. Each lip binds only to its own
    side of the cage, its side taken from the cage it lies on and, where the lips meet, from the way its skin faces. Where her lips touch they move
    with GNM's touching lips, and where her lips' skin changes what it follows its moves are smoothed along each lip.
    The teeth, gums and tongue darken with depth into the mouth, the teeth warm at the gum line and grey at the edge.
    The lids turn about each eyeball, a sphere fitted to it, by how shut the performer's eye is, and come back to rest
    exactly when it opens. A closing lid closes by the same share of its opening from corner to corner and meets the other
    on a smooth arc near the lower lid, as real lids do. The lids open as far as the performer's do, a share of their opening at rest, whatever the expression
    does to the skin about them. Each eye opens and shuts by its own amount, so winks and wide eyes play. Each
    eyeball turns where the performer looks (`gazePitch`, `gazeYaw`), the lids following it up and down, less toward the
    corners.
    Procedural Lashes (a Geometry kind) grow from the lid margins and turn with them, in place of the model's own. A
    GNM face plays against the performer's rest, taken from their still frames before and after speaking; each eye's
    opening is measured between its lids' edges as GLR sees them. A recorded face is smoothed forward and back, so it keeps
    its timing with the audio. A Body's `face.intensity` plays the performer's expression from their rest stronger or
    weaker: at 1 exactly as performed, past 1 what it adds eased so it stays a face one can make; blinks and gaze play
    as performed. A performer's rest is taken from all their takes, as one take may hold one expression throughout. ✓
22. Mark moments and spans, as Blender's markers: a marker is a named time in a Clip, a range two ends with its span
    shaded between, each with a colour, a note, its source and an event it may fire (`src/clips/markers.js`). They show
    in a band along the bottom of the Clip editor and the Graph Editor, a line up through the rows, and on the Timeline
    where the Clips played passed them. M adds one at the playhead, Shift M a range; over the band a click selects
    (Shift adds), a drag or G moves (on a range's end, that end), X deletes, F2 or Ctrl M renames; the Marker menu jumps
    between them. A name shows where it fits before the next marker, a computed footfall as L or R; the selected and
    hovered markers show theirs over the rest, and a hover gives a tooltip. The Clip editor's Markers tab lists them and
    sets the active one. Label Motion (the Marker menu or the Markers tab) computes them from the motion: each footfall,
    firing the runtime's footfall event for that foot, and ranges of gait, posture, jumps, steps and climbs from the
    corpus detectors, the reason in the note. Computed markers are hollow and dashed; editing one makes it manual, and
    labelling again replaces only computed ones. An event is the runtime's Event: an output by name (declared in the
    Clip's outputs, read by the nodes after its layer) or a footfall or contact. It fires as the Clip's time passes it,
    a range its value as it starts and 0 as it ends, an end before the next loop's start, never on a seek. A strip shows
    and fires the markers of the Clip it plays, mapped into its time by the strip's one time map (`graph.js` intoStrip
    and outOfStrip), and a bake keeps them so. Ctrl while dragging in time (the playhead, keys, strips, marker ends)
    snaps to the nearest marker end within 8 px, else to frames. Each change is one undoable step (`clip.marker_add`,
    `clip.marker_set`, `clip.marker_rename`, `clip.markers_move`, `clip.markers_remove`, `clip.markers_label`). ✓
23. Resize in time by dragging ends, as video editors trim. A strip's ends, the time selection's ends and the ends
    of the Graph Editor's box of selected keys light with a resize cursor under the pointer. A strip's end trims or
    extends it (past its Clip's end it plays again, its repeat growing); Alt stretches it about its other end (its
    speed). A Ctrl drag on the Clip editor's or Graph Editor's ruler selects a span of time, its ends snapping to
    markers and frames (a plain drag still scrubs, Ctrl held during it snaps the playhead); Ctrl click or Esc clears it.
    Its ends move it; Alt retimes what lies in it about the other end (`src/clips/retime.js` retimeSpan: keys, markers
    and strips' starts move, handles scaled; a Clip kept as samples or components has no keys to move, so its Time
    Warp is scaled over the span). The key box's ends scale the keys in it in time about the other end, as Unity's box handles
    and Unreal's Retime Tool. In each, R ripples: what lies beyond the end dragged moves with it. Typed numbers and Ctrl
    snapping work as in every modal transform, Shift is finer, and the status bar names Alt and R with R's state. Each
    is one undoable step, shown live while dragged (`clip.strip_resize`, `clip.span_retime`, `clip.curves_set`). ✓
24. Time Warp: a Clip's own time scale, as an F-curve over the time its content is kept in, its value how slowly
    that moment plays (1 normal, 2 half speed, 0.5 double; `src/clips/time-warp.js`). The Clip plays the inverse of its
    integral, so it lasts as long as that says, and whatever plays it (strips, the Timeline, the runtime's layer) sees
    played time: markers fire where it puts them, a Clip's nodes step by its dt. Its keys, markers and strips stay where
    they are kept, so editing the warp never moves them under the pointer. The Graph Editor's Time Warp lane, above the
    curves, edits it as a small graph of its own, always in content time (1× normal at the middle): I keys it at the
    playhead (eased: Bezier, auto clamped), a click picks a key, a drag or G moves it, S scales the slowing, T sets the
    interpolation (constant or linear only when picked), X deletes, a right click opens its menu. Alt on a time
    selection of a Clip kept as samples or components writes its span into the warp, easing in and out over a short
    ramp at each end so motion never jolts, its level found so the span lasts as long as the drag made it. Warped Time (Shift W, the clock in either editor's header, View > Warped Time) shows the Clip where it plays,
    ruler in played seconds, still editable; off, a "warped" badge on the ruler says played time differs. Apply Time
    Warp (Clip menu, the lane's menu) bakes it in, as Blender applies a modifier: keys and markers move to where they
    play, captured frames are resampled there in their format at as many times their rate as keep every joint within
    the Tolerance (0.5 cm, 0.5°) of the warped Clip and skip no captured frame (Reduce Keys thins them after), strips are laid where they play, and the warp is cleared
    (`clip.warp_set`, `clip.warp_apply`). ✓
25. Pin a hand or foot, and switch the space it is held in, as animators do (`src/clips/pin.js`). In pose mode, Pose >
    Pin (or the right-click menu) holds the selected hands and feet over the time selection, else the selected range
    marker, else from the playhead to the next key: a Two Bone IK node of the Clip's own, its target where the limb's
    end is as the range starts, fixed in the Clip's own space (Clip), so it stays still in the world wherever the Clip
    plays. Any node can apply during a range marker (a layer's `during`): in full within it, eased in before and out
    after (smoothstep over 0.1 s), so the limb never jolts. The node keeps the marker's id, so retiming, a Time Warp or
    applying it carries the range along. The range draws on the band in the node's colour, dimmed while it is muted;
    its right-click menu mutes it. Switch Space at the playhead splits the range there: the rest is held by a bone
    (the hips, chest, head or a wrist), the Clip or the world, aiming where the limb is at that moment, so it never
    pops. Unpin lets go. Bake keeps what the pins do in the frames and mutes them, or with Clear Constraints takes them
    off, as Blender's Bake Action (`pose.pin`, `pose.unpin`, `pose.space_switch`, `clip.bake`). ✓
## How it evaluates

A Clip is a graph of five node kinds: Data, Clip (a source, entered as a group is), Strip, Track and Output
(`src/clips/graph.js`). Every node gives a partial pose: for each part a premultiplied value, a coverage and an
additive difference. Placing one over another is associative, so a nested Clip plays exactly as its strips would
inlined, and a bake plays as what it baked.

The graph compiles to a flat program (`src/clips/program.js`), as a layer stack does. A strip that is not playing
jumps past its whole subtree.

One blend places and adds partial poses wherever a Clip plays (`src/clips/blend.js`): a strip in a Clip and a Clip
layer on a Character alike. Replacing turns as slerp does by the weight, so a painted gradient falls off smoothly;
adding adds the change from the first frame played. A strip's weight, its mask and its Clip's influence are one weight
per part, and a strip adds when it says so or its Clip's influence does.

Channel kinds say what a Clip's data holds (`src/clips/channels.js`): `body` (the root's place and each bone's turn),
`face` (the face's points), `shapes` (blend shapes, 0 to 1), `hands` (finger bones in their palm) and `points` (point
inputs keyed over time, such as IK targets). Each part is a rotation, a vector or a scalar, and the
program blends by part type alone, so a new kind only names its parts and how a mask picks them.

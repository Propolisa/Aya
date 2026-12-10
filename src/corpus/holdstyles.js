// A style for each HOLD take (the original-scale, unmirrored files), so a fit can pick. HOLD names many takes by code
// only; those were sorted by what their motion and props show (a survey of the takes): the heading of travel against
// the pelvis, speed, hip and foot heights, and the props (Box, Crate_Low/Medium/High, Chair).
const STYLES = [
  ['HOLD walk', /^(A\d_\d_blade|B[1-4]_\d_blade|S[01357]_(slow|normal|fast)_walk_\d)$/], // forward walks; B1 to B4 veer by up to 45 degrees
  ['HOLD omni walk', /^(S(4|6|8|10)_(slow|normal|fast)_walk(_\d)?|u4_(slow|normal|fast)_walk|Walk_Random_Take_\d+)$/], // every heading against the pelvis
  ['HOLD backward', /^(B6_\d_blade|Backward_Walk_(Align|Strafe)_Take_\d+|s13_\w+)$/], // s13: backward walks and a backward jog
  ['HOLD sidestep', /^(B5_\d_blade|s11_\w+|(slow|normal|fast|sprint)_sidestep)$/],
  ['HOLD turn', /^(N\d|S9_\w+|shuffle_\w+)$/], // turning on the spot and shuffling
  ['HOLD jog', /^(s[0-9]+_jog_\d+|u4_jog_\d+)$/],
  ['HOLD sprint', /^(s[0-9]+_sprint_\d+|S[01357]_sprint(_\d)?|u4_sprint(_?\d+)?|u4_mixed_\w+|sprint_full_room_\d+)$/], // in a room: runs curve; sprint_full_room is the straight dash
  ['HOLD omni run', /^S(4|6|8|10)_sprint(_\d)?$/],
  ['HOLD start-stop', /^[CD]\d_(Slow|Medium|Fast)(_\d)?$/], // from rest to a run and back; D3 and D4 diagonal, D5 sideways, D6 backward
  ['HOLD transitions', /^(Walk_Jog_Random_Take_\d+|Walk_Random_Speed_Transitions_Take_\d+|unstructured_u\d)$/],
  ['HOLD jump', /^(F\d|G\d(_\d)?)$/], // F standing jumps forward, G running jumps
  ['HOLD climb', /^I\d+$/], // onto a crate: Low (I1 to I6), Medium (I7 to I12), High (I13 to I16)
  ['HOLD box', /^(J\d(_Shoulder_Push)?|K\d|L\d|M\d)$/], // push, carry, lift, and a box with a crate
  ['HOLD chair', /^E\d$/],
  ['HOLD floor', /^H\d+$/], // down to the floor and up
  ['HOLD reach', /^(BiNarrowAR_\d+|BiWideAR_\d+|BimanualARStepAndReach_\d+|SingleHandAR_\d+|natural_reach_\w+|stand_and_reach_\w+|unstructured_reach_\w+)$/],
  ['HOLD other', /^(squat+ing_\d+|push_recover_from_stand|unstructured_step_\d+|ROM_blade)$/],
];
export const HOLD_STYLES = STYLES.map(([style]) => style);
export const holdStyle = (take) => STYLES.find(([, re]) => re.test(take))?.[0] ?? null;

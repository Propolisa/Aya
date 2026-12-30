// Game Clips: the Clips an exported game can play on a Character by name (GameCharacter playClip), picked in the Clip
// editor's Clip menu or the Character's properties, each brought into the project with the Clips it plays
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { ref } from '@/core/refs.js';
import { state } from '@/aya.js';
import { playing } from '@/playground/character.js';
import { playedBy } from '@/motion/game/package.js';
import { chosen, useClip } from './clips.commands.js';
import { resolver } from './library.js';

const shownKey = () => chosen.clip()?.match(/^clips\["(.+)"\]$/)?.[1];
export const isGameClip = (clip = shownKey(), character = playing.character) => !!state.value.characters?.[character]?.clips?.includes(clip);

defineCommand({
  name: 'clip.game_clip', label: 'Play in Games', effect: 'edit',
  describe: "Whether an exported game can play this Clip on the Character by name: character.playClip('wave'), over what it does, on the parts the Clip moves alone",
  input: z.object({ clip: ref('clips', 'The Clip; the one the Clip editor shows when left out').optional(), character: ref('characters', 'The Character; the playing one when left out').optional(),
    on: z.boolean().optional().meta({ description: 'In its Game Clips or not; the other of the two when left out' }) }),
  poll: () => !!playing.character,
  run: (ctx, { clip = shownKey(), character = playing.character, on }) => {
    const was = ctx.doc.data.characters?.[character]?.clips ?? [];
    if (!clip) throw new CommandError('no Clip shown: open one in the Clip editor');
    if (!ctx.doc.data.characters?.[character]) throw new CommandError('no Character plays: pick one in the top bar');
    const add = on ?? !was.includes(clip);
    if (add) bring(ctx, clip);
    ctx.doc.set(['characters', character, 'clips'], [...was.filter((id) => id !== clip), ...(add ? [clip] : [])]);
    return add ? `${character} plays ${clip.split('/').pop()} in games` : `${character} no longer plays ${clip.split('/').pop()} in games`;
  },
});
function bring(ctx, key, seen = new Set()) {
  if (seen.has(key)) return;
  seen.add(key); useClip(ctx, key);
  for (const id of playedBy(resolver(ctx.doc.data)(key) ?? {})) bring(ctx, id, seen);
}

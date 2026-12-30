// The Body workspace: the character large in a 3D Viewport in its Rest Position, and the Body creator beside it.
import { PersonStanding } from '@lucide/vue';
import { defineEditor, defineWorkspace } from '@/ui/registry.js';
import BodyCreator from './BodyCreator.vue';
import './creator.commands.js';
import { DEV_SERVER } from '@/core/dev-server.js';
import './pointing.js';
import { defineBodyDrawing, unseenWhile } from '@/playground/character.js';
import { creating } from './creator.js';
import { drawnBody, dressModel } from './dress.js';
import { room } from './studio.js';

// (its own test, so a build leaves it out; and no .commands file, for those are all in one)
if (import.meta.env.DEV && DEV_SERVER) import('./photo-person.js');

unseenWhile(creating);
defineBodyDrawing((p, placed) => { if (!creating()) return null; dressModel(); const drawn = drawnBody(placed()); room(); return drawn; });

defineEditor({ id: 'body_creator', name: 'Body Creator', icon: PersonStanding, group: 'Character', main: BodyCreator, single: true });
defineWorkspace({ id: 'body', name: 'Body', icon: PersonStanding, layout: { dir: 'row', size: 70, children: [{ editor: 'view3d' }, { editor: 'body_creator' }] } });

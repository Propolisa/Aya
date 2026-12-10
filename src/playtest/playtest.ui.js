// Preferences > Input > Playtest Reports: speech or typing from a controller, the speech model and the seconds a
// report opens on.
import { definePanel } from '@/ui/registry.js';
import { rows } from '@/ui/preferences/preferences.ui.js';
import { Model, PadText, Seconds, playtest } from './report.commands.js';

definePanel({ id: 'USERPREF_PT_input_playtest', editor: 'preferences', region: 'main', category: 'input', label: 'Playtest Reports',
  component: rows(playtest, 'preferences.playtest_set', { padText: PadText, model: Model, seconds: Seconds }) });

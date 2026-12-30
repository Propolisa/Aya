// the tracks (motion/tracks.js) of a character's model as its pipeline plays them, outside any character
import { choiceFor } from '../../motion/stages.js';
import '../../motion/methods/index.js';
import { tracksFor } from '../../motion/runtime.js';

const made = (model, stage) => { const { method, settings } = choiceFor({ stages: model.header.pipeline }, stage); return method.make(settings); };
export const tracksOfSetup = ({ model }) => tracksFor(model, made(model, 'synthesis'), made(model, 'travel')).tracks;

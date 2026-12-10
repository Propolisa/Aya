// ffmpeg for the scripts that write videos and GIFs: $FFMPEG, else .tools/ffmpeg, else the one on the PATH.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TOOL = fileURLToPath(new URL(`../.tools/ffmpeg/ffmpeg${process.platform === 'win32' ? '.exe' : ''}`, import.meta.url));
export const FFMPEG = process.env.FFMPEG ?? (existsSync(TOOL) ? TOOL : 'ffmpeg');

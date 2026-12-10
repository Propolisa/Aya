// A calibration solved in a worker, so the page never waits on it: each { tracks, cameras, height, grabs } answered
// with its rig
import { calibrate } from './calibrate.js';

onmessage = ({ data }) => postMessage(calibrate(data.tracks, data.cameras, data.height, data.grabs));

// The sprite sheet's layout: the grid around the frame shown, reading order, wrapping, bands, and a ghost's placement
import assert from 'node:assert/strict';
import { sheetGrid, cellOf, offsetsFrom, placement, sheetTurn, transform, viewTurn, yawTurn, rotate } from './sheet.js';

const near = (a, b, why) => assert.ok(a.every((v, k) => Math.abs(v - b[k]) < 1e-5), `${why}: ${a} vs ${b}`);

// 2D: odd columns and rows, so the frame shown sits in the centre cell; frames read left to right, then wrap
{
  const grid = sheetGrid({ width: 1000, height: 600, cell: 200, wrap: true });
  assert.equal(grid.cols, 5, 'as many odd columns as fit');
  assert.equal(grid.rows, 5, 'rows covering the view and one more above and below');
  assert.equal(grid.before + grid.after + 1, grid.cols * grid.rows, 'every cell holds a frame');
  near(cellOf(0, 0, grid), [0, 0], 'the frame shown in the centre cell');
  near(cellOf(1, 0, grid), [1, 0], 'the next frame to its right');
  near(cellOf(-1, 0, grid), [-1, 0], 'the one before to its left');
  near(cellOf(3, 0, grid), [-2, 1], 'past the row end, the next row from the left');
  near(cellOf(-3, 0, grid), [2, -1], 'before the row start, the row above from the right');
  near(cellOf(-grid.before, 0, grid), [-2, -2], 'the first frame top left');
  near(cellOf(grid.after, 0, grid), [2, 2], 'the last bottom right');
}

// 1D: one row, no wrapping, a column more either side to pan into
{
  const grid = sheetGrid({ width: 1000, height: 600, cell: 200, wrap: false });
  assert.equal(grid.rows, 1, 'one row');
  assert.equal(grid.cols, 7, 'odd columns covering the view and one more either side');
  near(cellOf(5, 0, grid), [5, 0], 'no wrapping');
  near(cellOf(2, 1, grid), [2, 1], 'a second track a row below');
}

// tracks: a band of rows each, the shown track's centred
{
  const grid = sheetGrid({ width: 1000, height: 1000, cell: 200, wrap: true, bands: 2 });
  assert.equal(grid.rows, 2, 'five rows shared by two tracks');
  near(cellOf(0, 0, grid), [0, 0], 'the shown track in the centre cell');
  near(cellOf(0, 1, grid), [0, 2], 'the next track a band below');
  near(cellOf(0, -1, grid), [0, -2], 'the one before a band above');
}

// offsets: earlier frames counted back from the frame shown, later ones on
{
  const frames = [40, 10, 30, 70, 50].map((s) => ({ s })), at = offsetsFrom(frames, 45);
  assert.deepEqual(frames.map((f) => at.get(f)), [-1, -3, -2, 2, 1]);
}

// placement: the world at 0, the cell at 1, half way at 0.5, turned about the pivot
{
  const pivot = [3, 1, -2], to = [10, 2, 0], turn = yawTurn(Math.PI / 2), hand = [3.5, 1, -2];
  near(transform(placement(pivot, to, turn, 0), hand), hand, 'at 0 the ghost stays in the world');
  near(transform(placement(pivot, to, turn, 1), pivot), to, 'at 1 its pivot is the cell centre');
  near(transform(placement(pivot, to, turn, 1), hand), [10, 2, -0.5], 'and it turned about it');
  near(transform(placement(pivot, to, turn, 0.5), pivot), [6.5, 1.5, -1], 'half way: the pivot half way');
  const half = transform(placement(pivot, to, turn, 0.5), hand), mid = [6.5, 1.5, -1];
  near([Math.hypot(half[0] - mid[0], half[2] - mid[2])], [0.5], 'half way: the arm kept its length');
  near([Math.atan2(-(half[2] - mid[2]), half[0] - mid[0])], [Math.PI / 4], 'half way: turned half as far');
}

// Align Root: every frame turned to the shown frame's heading, off it keeps its own; the orbit turns each ghost as if
// the camera orbited it, the sheet unturned when the orbit is the sheet's own
{
  const sheet = viewTurn(-Math.PI / 2, 1.3), base = { shownHeading: 0.4, sheet, orbit: sheet };
  const facing = (q) => rotate(q, rotate(yawTurn(1.1), [0, 0, 1]));
  near(facing(sheetTurn({ ...base, heading: 1.1, align: true })), rotate(yawTurn(0.4), [0, 0, 1]), 'aligned: faces as the frame shown');
  near(facing(sheetTurn({ ...base, heading: 1.1, align: false })), rotate(yawTurn(1.1), [0, 0, 1]), 'not aligned: its own heading');
  const orbit = viewTurn(0, 1.3), seen = sheetTurn({ ...base, orbit, heading: 0, align: false });
  near(rotate(seen, rotate(orbit, [0, 0, 1])), rotate(sheet, [0, 0, 1]), 'what the orbit looks along, the sheet camera looks along');
}
console.log('sprite sheet layout ok');

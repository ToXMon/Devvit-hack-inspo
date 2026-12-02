import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BIN_COUNT, LAND, TRAIL, binOf, dayNumber, recapLine, shiftDay, trainWeights, uniformWeights } from '../src/shared/game.ts';
import { Grid } from '../src/shared/grid.ts';

test('closing a trail claims the pocket without a hunter', () => {
  const g = new Grid(10, 10);
  // Vertical cut down column 3, from the top border to the bottom border.
  for (let r = 1; r < 9; r++) g.set(3, r, TRAIL);
  const claimed = g.closeTrail([{ c: 6, r: 5 }]);
  // Trail (8) plus the left pocket (columns 1-2, rows 1-8 = 16).
  assert.equal(claimed.length, 24);
  assert.equal(g.get(1, 1), LAND);
  assert.equal(g.get(6, 5), 0);
});

test('a pocket holding a hunter stays open on both sides', () => {
  const g = new Grid(10, 10);
  for (let r = 1; r < 9; r++) g.set(3, r, TRAIL);
  const claimed = g.closeTrail([
    { c: 1, r: 1 },
    { c: 6, r: 5 },
  ]);
  assert.equal(claimed.length, 8);
});

test('claimed percentage counts only the interior', () => {
  const g = new Grid(10, 10);
  assert.equal(g.claimedPct(), 0);
  for (let r = 1; r < 9; r++) g.set(3, r, TRAIL);
  g.closeTrail([{ c: 6, r: 5 }]);
  assert.equal(g.claimedPct(), (24 / 64) * 100);
});

test('training moves weights toward activity, but only a bounded amount', () => {
  const prev = uniformWeights();
  const cuts = new Array<number>(BIN_COUNT).fill(0);
  const deaths = new Array<number>(BIN_COUNT).fill(0);
  cuts[binOf(2, 2)] = 40;
  deaths[binOf(30, 50)] = 20;
  const next = trainWeights(prev, cuts, deaths);
  const hot = next[binOf(30, 50)] ?? 0;
  const warm = next[binOf(2, 2)] ?? 0;
  const cold = next[binOf(20, 20)] ?? 0;
  assert.ok(hot > warm && warm > cold, `${hot} > ${warm} > ${cold}`);
  for (let i = 0; i < BIN_COUNT; i++) assert.ok(Math.abs((next[i] ?? 0) - (prev[i] ?? 0)) <= 0.35 + 1e-9);
});

test('no play leaves the hunter unchanged', () => {
  const prev = uniformWeights();
  const zeros = new Array<number>(BIN_COUNT).fill(0);
  assert.deepEqual(trainWeights(prev, zeros, zeros), prev);
  assert.equal(recapLine(zeros, zeros), null);
});

test('recap names the busiest region', () => {
  const cuts = new Array<number>(BIN_COUNT).fill(0);
  cuts[binOf(1, 25)] = 10;
  const line = recapLine(cuts, new Array<number>(BIN_COUNT).fill(0));
  assert.match(line ?? '', /left side/);
});

test('day helpers', () => {
  assert.equal(dayNumber('2026-12-01'), 1);
  assert.equal(dayNumber('2026-12-08'), 8);
  assert.equal(shiftDay('2026-12-01', -1), '2026-11-30');
});

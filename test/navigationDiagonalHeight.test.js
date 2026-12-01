import test from 'node:test';
import assert from 'node:assert/strict';
import { NavigationGrid } from '../src/ai/Navigation.js';

function steppedGrid() {
  const grid = new NavigationGrid([{floor:true,minX:100,maxX:101,minZ:100,maxZ:101,minY:0,maxY:1}], 1, 1, 0);
  // Cell heights in row-major order: 1 0 / 0 2.
  grid.height.set([1,0,0,2]);
  return grid;
}

test('bots cannot cut diagonally past a high step bordering their destination', () => {
  const grid = steppedGrid();
  assert.deepEqual(grid.findPath(grid.position(0,0),grid.position(1,1)), []);
});

test('bots can use a diagonal when all four bordering height transitions are climbable', () => {
  const grid = steppedGrid(); grid.height.set([1,1.1,1.2,2]);
  assert.deepEqual(grid.findPath(grid.position(0,0),grid.position(1,1)), [grid.position(1,1)]);
});

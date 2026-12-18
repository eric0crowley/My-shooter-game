import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
execFileSync('git',['merge-base','--is-ancestor','396a1463e3da5be9cd24692c03c1ac1178960155','HEAD']);
assert.match(readFileSync('src/match/WorldBootSetup.js','utf8'), /WebGLRenderer/);
assert.match(readFileSync('src/maps/Qayen.js','utf8'), /Qayen/);
console.log('WebGL r157 ancestry verified');

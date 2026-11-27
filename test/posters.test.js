'use strict';
// Run: node --test            (UPDATE=1 node --test to accept new snapshots)
const test = require('node:test');
const assert = require('node:assert');
const {loadPosterMask, loadDemo, normalizeIds, matchSnapshot} = require('./helpers');

const PM = loadPosterMask();
const demo = loadDemo();

// Golden SVGs for every demo poster, with knockout off and on.
demo.examples.forEach((p, i) => {
  const slug = `${i + 1}-${p.name.toLowerCase().replace(/[^a-z]+/g, '-')}`;
  for (const knockout of [false, true]) {
    test(`snapshot: ${p.name}${knockout ? ' (knockout)' : ''}`, () => {
      demo.state[i].knockout = knockout;
      matchSnapshot(assert, slug + (knockout ? '-knockout' : ''), PM.compile(demo.buildScene(i)));
      demo.state[i].knockout = false;
    });
  }
  test(`snapshot: ${p.name} (full poster)`, () => {
    matchSnapshot(assert, 'posters/' + slug, demo.buildPoster(i));
  });
});

const regions = {A: {type: 'rect', x: 0, y: 0, width: 100, height: 100}, B: {type: 'rect', x: 50, y: 50, width: 100, height: 100}};
const patterns = {dots: {type: 'dots', spacing: 10, radius: 2}};
const scene = objects => ({width: 200, height: 200, background: '#eee', regions, patterns, objects});
const disc = effects => ({id: 'disc', type: 'circle', cx: 100, cy: 100, r: 80, fill: '#c00', effects});

test('compile is deterministic once IDs are normalized', () => {
  const s = demo.buildScene(0);
  assert.strictEqual(normalizeIds(PM.compile(s)), normalizeIds(PM.compile(s)));
});

test('all-ignore circle renders its original geometry and nothing region-shaped', () => {
  const svg = PM.compile(scene([disc([{region: 'A', mode: 'ignore'}, {region: 'B', mode: 'ignore'}])]));
  assert.match(svg, /<circle fill="#c00" cx="100" cy="100" r="80"\/>/);
  assert.doesNotMatch(svg, /data-object="disc"[\s\S]*<rect x="0" y="0" width="100"/);
  assert.doesNotMatch(svg, /<pattern/);
});

test('pattern gaps are transparent (no background rect inside <pattern>)', () => {
  const svg = PM.compile(scene([disc([{region: 'A', mode: 'pattern', pattern: 'dots'}])]));
  const pats = svg.match(/<pattern[\s\S]*?<\/pattern>/g);
  assert.ok(pats && pats.length);
  for (const p of pats) assert.doesNotMatch(p, /<rect/);
});

test('knockout:below creates a mask only on lower objects', () => {
  const back = {id: 'back', type: 'rect', x: 0, y: 0, width: 200, height: 200, fill: '#00c', effects: []};
  const svg = normalizeIds(PM.compile(scene([back, disc([{region: 'A', mode: 'pattern', pattern: 'dots', knockout: 'below'}])])));
  assert.match(svg, /id="ID0-knock-back"/);
  assert.doesNotMatch(svg, /knock-disc/);
});

test('objects are emitted in painter order', () => {
  const a = {id: 'a', type: 'rect', x: 0, y: 0, width: 10, height: 10, fill: '#000', effects: []};
  const svg = PM.compile(scene([a, disc([])]));
  assert.ok(svg.indexOf('data-object="a"') < svg.indexOf('data-object="disc"'));
});

test('validate rejects unknown regions and shape types', () => {
  assert.throws(() => PM.validate(scene([disc([{region: 'Z', mode: 'cutout'}])])));
  assert.throws(() => PM.validate(scene([{id: 'x', type: 'star', effects: []}])));
});

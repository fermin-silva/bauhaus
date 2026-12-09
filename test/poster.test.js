'use strict';
// Scene rules (PosterMask) and the flat-spec facade (Poster).
const test = require('node:test');
const assert = require('node:assert/strict');
const {loadPoster, testPalette, normalizeIds} = require('./helpers');

const {PosterMask: PM, Poster} = loadPoster();
const plain = v => JSON.parse(JSON.stringify(v));   // vm-realm objects -> this realm

const rect = (x, y, width, height, fill) => ({type: 'rect', x, y, width, height, fill});
const scene = (rules, extra = {}) => ({
  background: '$paper',
  objects: [
    {id: 'disc', name: 'Disc', type: 'circle', cx: 180, cy: 225, r: 150, fill: '$primary'},
    {id: 'bar', name: 'Bar', ...rect(0, 180, 360, 90, '$ink')},
  ],
  regions: {A: rect(0, 0, 180, 450), B: rect(180, 0, 180, 450)},
  ...(rules === undefined ? {} : {rules}), ...extra,
});
const effects = (s, id) => plain(PM.expandRules(s).objects.find(o => o.id === id).effects);

/* --- rules ------------------------------------------------------------- */

test('a string rule expands to the default look', () => {
  const [outline, fill, dots] = effects(scene({disc: {A: 'outline', B: 'fill'}, bar: {A: 'dots'}}), 'disc')
    .concat(effects(scene({bar: {A: 'dots'}}), 'bar'));
  assert.deepEqual(outline, {region: 'A', mode: 'outline', color: '$paper', width: 5});
  assert.deepEqual(fill, {region: 'B', mode: 'fill', color: '$accent'});
  assert.deepEqual(dots, {region: 'A', mode: 'pattern', pattern: 'dots', knockout: 'none'});
});

test('an object rule overrides only the params it names', () => {
  const [a, b] = effects(scene({disc: {A: {mode: 'outline', width: 8}, B: {mode: 'rings', color: '$ink'}}}), 'disc');
  assert.deepEqual(a, {region: 'A', mode: 'outline', color: '$paper', width: 8});
  assert.deepEqual(b, {region: 'B', mode: 'pattern', pattern: 'rings', knockout: 'none', color: '$ink'});
});

test('knockout and spacing are scene-wide', () => {
  const s = PM.expandRules(scene({disc: {A: 'grid'}}, {knockout: true, spacing: 20}));
  assert.equal(s.objects[0].effects[0].knockout, 'below');
  assert.equal(s.patterns.dots.radius, 20 * .22);
  assert.equal(s.patterns.grid.strokeWidth, 2.5);
});

test('changing the palette recolors the default outline and fill', () => {
  const s = {...scene({disc: {A: 'outline', B: 'fill'}}), width: 360, height: 450};
  const white = PM.compile({...s, palette: testPalette});
  const other = PM.compile({...s, palette: {...testPalette, paper: '#eeeeee', accent: '#00ff00'}});
  assert.match(white, /stroke="#ffffff" stroke-width="5"/);
  assert.match(white, /fill="#ff8800"/);
  assert.match(other, /stroke="#eeeeee"/);
  assert.match(other, /fill="#00ff00"/);
});

test('a scene with no rules renders like one with every rule ignore', () => {
  const base = {palette: testPalette, width: 360, height: 450};
  const none = PM.compile({...scene(undefined), ...base});
  const ignore = PM.compile({...scene({disc: {A: 'ignore', B: 'ignore'}, bar: {A: 'ignore'}}), ...base});
  assert.equal(normalizeIds(none), normalizeIds(ignore));
});

test('rules reject unknown objects and choices', () => {
  assert.throws(() => PM.compile(scene({nope: {A: 'dots'}})), /Unknown object in rules: nope/);
  assert.throws(() => PM.compile(scene({disc: {A: 'blur'}})), /Unsupported rule: blur/);
});

/* --- Poster.validate ----------------------------------------------------- */

const spec = (extra = {}) => ({palette: testPalette, scene: scene({disc: {A: 'dots'}}), ...extra});
const paths = s => plain(Poster.validate(s)).map(e => e.path);

test('validate accepts a minimal spec and rejects a missing scene', () => {
  assert.deepEqual(paths(spec()), []);
  assert.deepEqual(paths({}), ['scene']);
});

test('validate rejects unknown rule choices and unknown object or region ids', () => {
  assert.deepEqual(paths(spec({scene: scene({disc: {A: 'blur'}})})), ['scene.rules.disc.A']);
  assert.deepEqual(paths(spec({scene: scene({ghost: {A: 'dots'}})})), ['scene.rules.ghost']);
  assert.deepEqual(paths(spec({scene: scene({disc: {Z: 'dots'}})})), ['scene.rules.disc.Z']);
});

test('validate rejects out-of-range values and unknown fields', () => {
  assert.deepEqual(paths(spec({text: {height: 1.5}})), ['text.height']);
  assert.deepEqual(paths(spec({frame: {cols: 0, rows: 1.5}})), ['frame.cols', 'frame.rows']);
  assert.deepEqual(paths(spec({frame: {margin: [1, 2]}})), ['frame.margin']);
  assert.deepEqual(paths(spec({background: {type: 'split-h', colors: ['paper', '#fff']}})), ['background.colors.1']);
  assert.deepEqual(paths(spec({palette: 'nope', colour: 1})), ['colour', 'palette']);
});

test('validate checks that a scene array has cols × rows entries', () => {
  const s = scene({});
  assert.deepEqual(paths(spec({frame: {cols: 2}, scene: [s]})), ['scene']);
  assert.deepEqual(paths(spec({frame: {cols: 2}, scene: [s, s]})), []);
});

/* --- rendering ----------------------------------------------------------- */

test('render uses the defaults: one full-bleed cell, solid paper, no text', () => {
  const svg = Poster.render(spec());
  assert.match(svg, /^<svg [^>]*viewBox="0 0 800 1000"/);
  assert.match(svg, /<rect x="0" y="0" width="800" height="1000" fill="#ffffff"\/>/);
  assert.equal(svg.match(/data-slot=/g).length, 1);
  assert.doesNotMatch(svg, /<text [^>]*data-role/);
  assert.throws(() => Poster.render({}), /scene a scene is required/);
});

test('frame toggles use palette roles and fixed widths', () => {
  const svg = Poster.render(spec({frame: {margin: .1, fill: true, border: true, sceneBorder: true}}));
  assert.match(svg, /fill="none" stroke="#000000" stroke-width="5"/);
  assert.match(svg, /fill="none" stroke="#000000" stroke-width="3"/);
});

test('a scene array fills the cells in order', () => {
  const a = scene({}), b = {...scene({}), background: '$secondary'};
  const svg = Poster.render(spec({frame: {cols: 2}, scene: [a, b]}));
  const cells = svg.split('data-slot=').slice(1);
  assert.equal(cells.length, 2);
  assert.match(cells[1], /fill="#0000ff"/);
});

test('defaults and choices are plain lists for a form', () => {
  assert.equal(Poster.defaults().scene, undefined);
  assert.deepEqual(plain(Poster.defaults().size), [800, 1000]);
  const values = list => plain(list).map(o => o.value);
  assert.deepEqual(values(Poster.choices.rule),
    ['ignore', 'cutout', 'inside', 'dots', 'grid', 'stripes', 'horizontal', 'checker', 'rings', 'fill', 'outline']);
  assert.deepEqual(values(Poster.choices.background), ['solid', 'split-h', 'split-v']);
  assert.deepEqual(values(Poster.choices.position), ['top', 'bottom', 'none']);
  assert.ok(values(Poster.choices.palette).includes('bauhaus'));
  assert.ok(Poster.choices.margin.every(o => o.label));
});

/* --- Poster object ------------------------------------------------------- */

test('set writes by path and re-renders; invalid values are reported', () => {
  const poster = Poster.create(spec());
  const before = poster.svg;
  poster.set('scene.rules.bar.B', 'cutout');
  assert.notEqual(poster.svg, before);
  assert.equal(poster.spec.scene.rules.bar.B, 'cutout');
  poster.set('text.position', 'sideways');
  assert.deepEqual(plain(poster.errors).map(e => e.path), ['text.position']);
  assert.throws(() => poster.svg, /text.position/);
});

test('create clones its spec and reset restores it', () => {
  const original = spec();
  const poster = Poster.create(original);
  poster.set('frame.margin', .2).set('scene.rules.disc.A', 'rings');
  assert.equal(original.frame, undefined);
  assert.equal(original.scene.rules.disc.A, 'dots');
  poster.reset();
  assert.deepEqual(plain(poster.toJSON()), plain(original));
});

test('moveObject swaps painter order', () => {
  const poster = Poster.create(spec());
  assert.deepEqual(plain(poster.objects), [{id: 'disc', name: 'Disc'}, {id: 'bar', name: 'Bar'}]);
  poster.moveObject('disc', +1);
  assert.deepEqual(plain(poster.objects).map(o => o.id), ['bar', 'disc']);
  const svg = poster.svg;
  assert.ok(svg.indexOf('data-object="bar"') < svg.indexOf('data-object="disc"'));
  poster.moveObject('disc', +1);   // already at the front
  assert.deepEqual(plain(poster.objects).map(o => o.id), ['bar', 'disc']);
});

test('objects and regions match the scene; cell(i) reads other cells', () => {
  const poster = Poster.create(spec({frame: {rows: 2}, scene: [scene({}), {...scene({}), regions: {Q: rect(0, 0, 9, 9)}}]}));
  assert.deepEqual(plain(poster.regions), ['A', 'B']);
  assert.deepEqual(plain(poster.cell(1).regions), ['Q']);
});

test('values fills every default and expands the background', () => {
  const v = plain(Poster.create(spec({background: 'split-v'})).values);
  assert.deepEqual(v.background, {colors: ['paper', 'accent2'], type: 'split-v'});
  assert.equal(v.frame.cols, 1);
  assert.equal(v.text.position, 'bottom');
  assert.equal(v.scene.spacing, 18);
  assert.deepEqual(plain(Poster.create(spec()).values.background), {colors: ['paper'], type: 'solid'});
});

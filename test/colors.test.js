'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {loadPosterColor, loadPosterMask, loadPosterLayout, loadDemo, normalizeIds} = require('./helpers');
const PC = loadPosterColor(), PM = loadPosterMask(), PL = loadPosterLayout(true);

test('resolve returns one color, supports custom roles, and leaves palettes unchanged', () => {
  const colors = Object.freeze({custom: '#123456'});
  assert.equal(PC.resolve('$custom', colors), '#123456');
  assert.equal(PC.resolve('$primary', 'bauhaus'), '#C8302A');
  for (const value of ['#fff', 'none', 'transparent', 'currentColor', 'url(#paint)', null, undefined])
    assert.equal(PC.resolve(value, colors), value);
  assert.deepEqual(colors, {custom: '#123456'});
});

test('unknown roles, palettes and aliases have clear errors', () => {
  assert.throws(() => PC.resolve('$missing', 'bauhaus'), /Unknown color role: \$missing/);
  assert.throws(() => PC.resolve('$ink', 'missing'), /Unknown palette: missing/);
  assert.throws(() => PC.resolve('$ink'), /Unknown color role/);
  assert.throws(() => PC.resolve('$ink', {ink: '$paper'}), /must be a literal/);
  assert.throws(() => PC.resolve('$toString', 'bauhaus'), /Unknown color role/);
});

test('scene rendering resolves paints at output without touching scene data or words', () => {
  const scene = {palette: 'bauhaus', background: [{type: 'rect', width: 200, height: 200, fill: '$paper', stroke: '$accent2'}],
    regions: {A: {type: 'rect', width: 100, height: 100}},
    patterns: {dots: {type: 'dots'}}, objects: [
      {id: 'disc', type: 'circle', r: 80, fill: '$primary', stroke: '$secondary', opacity: .5,
        effects: [{mode: 'pattern', region: 'A', pattern: 'dots'}]},
      {id: '$primary', type: 'text', text: '$primary', fill: '$ink',
        effects: [{mode: 'fill', region: 'A', color: '$tertiary'}, {mode: 'outline', region: 'A', color: '$accent'}]},
    ]};
  const before = JSON.stringify(scene), svg = PM.compile(scene);
  for (const color of Object.values(PC.palettes.bauhaus.colors)) assert.ok(svg.includes(color), color);
  assert.match(svg, /<pattern[^>]*><circle[^>]*fill="#C8302A"/);
  assert.match(svg, /data-object="\$primary"/);
  assert.match(svg, />\$primary<\/text>/);
  assert.doesNotMatch(svg, /(?:fill|stroke)="\$/);
  assert.equal(PM.validate(scene)[0].fill, '$primary'); // validation normalizes structure, not paints
  assert.equal(JSON.stringify(scene), before);
  const explicit = {...scene, objects: [{...scene.objects[0], effects: [{mode: 'pattern', region: 'A', pattern: 'dots', color: '$secondary'}]}]};
  assert.match(PM.compile(explicit), /<pattern[^>]*><circle[^>]*fill="#1E3878"/);
});

test('composition resolves canvas, frame, text and border paints without mutating layout data', () => {
  const canvas = {palette: 'bauhaus', background: {type: 'split-v', colors: ['$paper', '$accent2']}, frame: {
    background: '$tertiary', border: {color: '$ink', width: 3}, sceneBorder: {color: '$secondary', width: 2},
    layout: {type: 'cells', padding: .07, text: {title: '$primary', color: '$primary'}},
  }};
  const before = JSON.stringify(canvas), resolved = PL.layout(canvas), layoutBefore = JSON.stringify(resolved);
  const svg = PL.compose(resolved, [PM.compile({objects: [], background: 'none'})]);
  for (const role of ['paper', 'accent2', 'tertiary', 'ink', 'secondary', 'primary'])
    assert.ok(svg.includes(PC.palettes.bauhaus.colors[role]), role);
  assert.match(svg, />\$primary<\/text>/);
  assert.doesNotMatch(svg, /(?:fill|stroke)="\$/);
  assert.equal(JSON.stringify(canvas), before);
  assert.equal(JSON.stringify(resolved), layoutBefore);
  const transparent = PL.layout({...canvas, background: {type: 'solid', color: '$paper'}, frame: {...canvas.frame, background: null}});
  assert.equal(transparent.frame.background, null);
  assert.ok(PL.compose(transparent, [PM.compile({objects: []})]).includes('#F5F2E8'));
});

test('standalone PosterLayout supports literal paints and explains missing palette support', () => {
  const standalone = loadPosterLayout();
  assert.ok(standalone.compose(standalone.layout(), [PM.compile({objects: []})]).includes('<svg'));
  assert.throws(() => standalone.compose(standalone.layout({palette: 'bauhaus', background: {type: 'solid', color: '$paper'}}),
    [PM.compile({objects: []})]), /Palette references require poster-framework.js/);
});

test('every preset recolors all demo exports and preserves geometry and current controls', () => {
  const demo = loadDemo();
  const geometry = svg => normalizeIds(svg).replace(/#[0-9a-f]{6}/gi, '#COLOR');
  const base = demo.posters.map(p => geometry(p.svg));
  demo.posters[0].set('scene.knockout', true);
  demo.posters[1].set('scene.spacing', 29);
  const specsBefore = JSON.stringify(demo.posters.map(p => p.spec));
  for (const [name, preset] of Object.entries(PC.palettes)) {
    assert.equal(Object.keys(preset.colors).length, 7);
    demo.posters.forEach((p, i) => {
      const svg = p.set('palette', name).svg;
      assert.doesNotMatch(svg, /\$(?:paper|ink|primary|secondary|tertiary|accent2?)/);
      assert.ok(svg.includes(preset.colors.primary), `${name} poster ${i} uses primary`);
      assert.ok(svg.includes(preset.colors.paper), `${name} poster ${i} uses paper`);
      if (i > 1) assert.equal(geometry(svg), base[i]);
    });
  }
  assert.equal(JSON.stringify(demo.posters.map(p => ({...p.spec, palette: undefined}))),
    JSON.stringify(JSON.parse(specsBefore).map(s => ({...s, palette: undefined}))));
});

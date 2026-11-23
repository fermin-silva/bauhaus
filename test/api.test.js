'use strict';
// Public builder/registry API: shape(), pattern(), effect(), list(), define*().
const test = require('node:test');
const assert = require('node:assert');
const {loadPosterMask, matchSnapshot} = require('./helpers');

const PM = loadPosterMask();

test('list() exposes every registered shape, pattern and effect by name', () => {
  const l = PM.list();
  assert.deepStrictEqual([...l.shapes], ['rect', 'circle', 'ellipse', 'polygon', 'path', 'text']);
  assert.deepStrictEqual([...l.patterns], ['dots', 'grid', 'stripes', 'horizontal', 'checker', 'rings']);
  assert.deepStrictEqual([...l.effects], ['ignore', 'cutout', 'inside', 'pattern', 'fill', 'outline']);
});

test('registry entries carry labels and defaults for building UIs', () => {
  for (const table of [PM.shapes, PM.patterns, PM.effects])
    for (const [name, def] of Object.entries(table)) assert.ok(def.label, `${name} has a label`);
  assert.strictEqual(PM.patterns.dots.defaults.spacing, 18);
});

test('builders merge defaults under caller props', () => {
  assert.deepStrictEqual({...PM.shape('circle', {r: 10})}, {type: 'circle', cx: 50, cy: 50, r: 10});
  assert.deepStrictEqual({...PM.pattern('grid', {spacing: 9})}, {type: 'grid', spacing: 9, strokeWidth: 2});
  assert.deepStrictEqual({...PM.effect('cutout', 'A')}, {region: 'A', mode: 'cutout'});
  assert.deepStrictEqual({...PM.effect('pattern', 'B', {pattern: 'rings'})}, {region: 'B', mode: 'pattern', pattern: 'rings', knockout: 'none'});
});

test('builders reject unknown names', () => {
  assert.throws(() => PM.shape('star'), /Unknown shape: star/);
  assert.throws(() => PM.pattern('waves'), /Unknown pattern: waves/);
  assert.throws(() => PM.effect('blur', 'A'), /Unknown effect: blur/);
});

test('builder-made scene compiles the same as a hand-written one', () => {
  const regions = {A: PM.shape('rect', {width: 120, height: 120})};
  const hand = {width: 200, height: 200, regions, patterns: {dots: {type: 'dots', spacing: 12, radius: 2}},
    objects: [{id: 'c', type: 'circle', cx: 100, cy: 100, r: 80, fill: '#c00', effects: [{region: 'A', mode: 'pattern', pattern: 'dots'}]}]};
  const built = {width: 200, height: 200, regions, patterns: {dots: PM.pattern('dots', {spacing: 12, radius: 2})},
    objects: [{id: 'c', ...PM.shape('circle', {cx: 100, cy: 100, r: 80}), fill: '#c00', effects: [PM.effect('pattern', 'A', {pattern: 'dots'})]}]};
  const strip = s => s.replace(/pm[a-z0-9]+/g, 'ID');
  assert.strictEqual(strip(PM.compile(built)), strip(PM.compile(hand)));
});

test('define* validates hooks', () => {
  assert.throws(() => PM.defineShape('bad', {}));
  assert.throws(() => PM.definePattern('bad', {render: 1}));
  assert.throws(() => PM.defineEffect('bad', {stage: 'material'}));
});

// Fresh instance so custom definitions don't leak into the other tests.
test('custom shape, pattern and effect plug into compile', () => {
  const pm = loadPosterMask();
  const {tag, num} = pm.svg;
  pm.defineShape('star', {
    defaults: {cx: 50, cy: 50, r: 40},
    render: (it, common) => {
      const pts = Array.from({length: 10}, (_, i) => {
        const a = Math.PI / 5 * i - Math.PI / 2, rr = i % 2 ? num(it.r) / 2 : num(it.r);
        return `${(num(it.cx) + rr * Math.cos(a)).toFixed(1)},${(num(it.cy) + rr * Math.sin(a)).toFixed(1)}`;
      });
      return tag('polygon', {...common, points: pts.join(' ')});
    },
  });
  pm.definePattern('cross', {
    defaults: {spacing: 14, strokeWidth: 2},
    render: ({spacing, stroke, color}) => tag('path', {d: `M ${spacing / 2} 0 V ${spacing} M 0 ${spacing / 2} H ${spacing}`, stroke: color, 'stroke-width': stroke, fill: 'none'}),
  });
  pm.defineEffect('fade', {
    stage: 'material', defaults: {opacity: 0.4},
    paint: c => c.object.fill,
    defs: () => '',
  });
  assert.ok(pm.list().shapes.includes('star'));
  const scene = {width: 220, height: 220, background: '#f2e8cf',
    regions: {A: pm.shape('rect', {x: 20, y: 20, width: 120, height: 120}), S: pm.shape('star', {cx: 150, cy: 150, r: 60})},
    patterns: {cross: pm.pattern('cross')},
    objects: [
      {id: 'disc', ...pm.shape('circle', {cx: 110, cy: 110, r: 85}), fill: '#c84638',
        effects: [pm.effect('pattern', 'A', {pattern: 'cross'}), pm.effect('cutout', 'S')]},
      {id: 'star', ...pm.shape('star', {cx: 70, cy: 160, r: 50}), fill: '#245985', effects: [pm.effect('fade', 'A')]},
    ]};
  const svg = pm.compile(scene);
  assert.match(svg, /<pattern[^>]*><path d="M 7 0 V 14/);
  assert.match(svg, /data-object="star"/);
  matchSnapshot(assert, 'api/custom-definitions', svg);
});

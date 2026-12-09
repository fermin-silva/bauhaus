'use strict';
// PosterLayout: deterministic canvas/frame/layout resolution and composition.
// Run: node --test            (UPDATE=1 node --test to accept new snapshots)
const test = require('node:test');
const assert = require('node:assert');
const {loadPosterMask, loadPosterLayout, loadDemo, matchSnapshot} = require('./helpers');

const PM = loadPosterMask();
const PL = loadPosterLayout();
const demo = loadDemo();
const scenes = n => Array.from({length: n}, (_, i) => PM.compile(demo.sceneOf(i % demo.examples.length)));
const text = {title: 'GESTALT', subtitle: 'Form und Farbe', caption: 'Dessau 1926'};
// A canvas whose layout carries the shared test text.
const withText = (layout, frame = {}) => ({frame: {...frame, layout: {...layout, text}}});
const plain = v => JSON.parse(JSON.stringify(v));   // vm-realm objects -> this realm

test('layout is deterministic and contains no randomness', () => {
  const spec = withText({padding: .07}, {margin: .1});
  assert.deepStrictEqual(plain(PL.layout(spec)), plain(PL.layout(spec)));
  const src = require('node:fs').readFileSync(require.resolve('../poster-layout.js'), 'utf8');
  assert.doesNotMatch(src, /Math\.random|seed|rng/);
});

test('empty spec is a full-bleed single scene on a solid canvas', () => {
  const canvas = PL.layout(), {frame} = canvas;
  assert.deepStrictEqual(plain(frame.layout.slots), [{x: 0, y: 0, width: 800, height: 1000, align: 'xMidYMid'}]);
  assert.strictEqual(canvas.background, PL.canvases.solid.defaults.color);
  assert.strictEqual(frame.border, null);
});

test('every margin × cells × text position yields slots inside the frame', () => {
  const margins = [0, .1, [.07, .07, .2, .07], [.08, -.06, .37, .34]];
  const grids = [[1, 1], [1, 2], [2, 2], [3, 1]];
  for (const margin of margins) for (const [cols, rows] of grids) for (const textPosition of ['top', 'bottom', 'none']) {
    const {frame} = PL.layout(withText({padding: .05, gap: .03, cols, rows, textPosition}, {margin}));
    assert.strictEqual(frame.layout.slots.length, cols * rows);
    for (const s of frame.layout.slots) {
      assert.ok(s.width > 0 && s.height > 0);
      assert.ok(s.x >= -1e-6 && s.y >= -1e-6 && s.x + s.width <= frame.width + 1e-6 && s.y + s.height <= frame.height + 1e-6,
        `${JSON.stringify(margin)}/${cols}x${rows}/${textPosition} slot inside frame`);
    }
  }
});

test('margin places the frame: number, per side, and negative bleed', () => {
  const box = margin => { const f = PL.layout({frame: {margin}}).frame; return [f.x, f.y, f.width, f.height]; };
  assert.deepStrictEqual(box(.25), [200, 200, 400, 600]);
  assert.deepStrictEqual(box([.07, .07, .2, .07]).map(Math.round), [56, 56, 688, 784]);
  // The old offset placement (top-right corner, bleeding off the right edge).
  assert.deepStrictEqual(box([.08, -.06, .37, .34]).map(Math.round), [272, 64, 576, 640]);
});

test('padding takes a number or [top, right, bottom, left]', () => {
  const [s] = PL.layout({frame: {layout: {padding: [.1, .2, .3, .05]}}}).frame.layout.slots;
  assert.deepStrictEqual([s.x, s.y, s.width, s.height].map(Math.round), [40, 80, 600, 680]);
  assert.strictEqual(PL.layout({frame: {layout: {cols: 3, rows: 1}}}).frame.layout.slots.length, 3);
});

test('text band follows position; none hides all text; caption reserves its own line', () => {
  const at = textPosition => PL.layout(withText({padding: .05, textPosition})).frame.layout;
  const top = at('top'), bottom = at('bottom'), none = at('none');
  assert.ok(top.slots[0].y > bottom.slots[0].y);
  assert.deepStrictEqual(plain(top.text.map(t => t.role)), ['title', 'subtitle', 'subtitle']);
  assert.deepStrictEqual(plain(none.text), []);
  assert.strictEqual(none.slots[0].height, 1000 - 80);
  const captionOnly = PL.layout({frame: {layout: {text: {caption: 'Dessau'}}}}).frame.layout;
  assert.deepStrictEqual(plain(captionOnly.text.map(t => t.text)), ['DESSAU']);
  assert.strictEqual(captionOnly.slots[0].height, 1000 * .91);
});

test('frame background and border only add their own fill/stroke', () => {
  const base = withText({padding: .07}, {margin: .1});
  const styled = {...base, frame: {...base.frame, background: '#fff', border: {color: '#000', width: 4}}};
  const a = plain(PL.layout(base)), b = plain(PL.layout(styled));
  assert.deepStrictEqual({...b, frame: {...b.frame, background: null, border: null}}, a);
});

test('scene border draws one inset stroke per slot, separate from the frame border', () => {
  const sceneBorder = {color: '#123456', width: 6};
  const layout = PL.layout({frame: {layout: {cols: 2, rows: 2, gap: .03}}});
  const styled = PL.layout({frame: {layout: {cols: 2, rows: 2, gap: .03}, sceneBorder, border: {color: '#abcdef', width: 4}}});
  assert.strictEqual(PL.layout({frame: {sceneBorder}}).frame.sceneBorder.width, 6);
  const svg = PL.compose(styled, scenes(4));
  const strokes = svg.match(/<rect [^>]*stroke="#123456"[^>]*\/>/g);
  assert.strictEqual(strokes.length, 4);
  // First slot sits at the frame origin; its stroke is inset by half the width.
  assert.match(strokes[0], /x="3" y="3"/);
  assert.strictEqual((svg.match(/stroke="#abcdef"/g) || []).length, 1);
  assert.doesNotMatch(PL.compose(layout, scenes(4)), /<rect [^>]*fill="none" stroke=/);
});

test('text band carries title and subtitle text', () => {
  const {frame} = PL.layout({frame: {layout: {text: {...text, caption: ''}}}});
  assert.deepStrictEqual(plain(frame.layout.text.map(t => t.text)), ['GESTALT', 'FORM UND FARBE']);
  const colored = PL.layout({frame: {layout: {text: {...text, color: '#c84638'}}}});
  assert.ok(colored.frame.layout.text.every(t => t.fill === '#c84638'));
});

test('compose embeds scenes with cover scaling, own viewBox and clipping', () => {
  const layout = PL.layout({frame: {layout: {cols: 2, rows: 2}}});
  const svg = PL.compose(layout, scenes(4));
  const embedded = svg.match(/<svg [^>]*data-slot="\d+"[^>]*>/g);
  assert.strictEqual(embedded.length, 4);
  for (const e of embedded) {
    assert.match(e, /viewBox="0 0 360 450"/);
    assert.match(e, /preserveAspectRatio="xMidYMid slice"/);
    assert.match(e, /overflow="hidden"/);
  }
});

test('compose keeps each scene\'s mask IDs isolated', () => {
  const canvas = PL.layout({frame: {layout: {rows: 3}}});
  const rendered = [];
  const svg = PL.compose(canvas, index => {
    rendered.push(index);
    return PM.compile(demo.sceneOf(index));
  });
  assert.deepStrictEqual(rendered, [0, 1, 2]);
  const ids = svg.match(/ id="[^"]+"/g);
  assert.strictEqual(new Set(ids).size, ids.length);
});

test('compose rejects too few scenes', () => {
  assert.throws(() => PL.compose(PL.layout(), []), /needs 1 scene/);
});

test('transparent scene background reveals frame', () => {
  const svg = PM.compile({...demo.sceneOf(0), background: 'none'});
  assert.match(svg, /<rect x="0" y="0" width="360" height="450" fill="none"\/>/);
});

test('unknown types are rejected; define* validates and registers', () => {
  assert.throws(() => PL.layout({frame: {layout: {type: 'nope'}}}), /Unknown layout/);
  assert.throws(() => PL.layout({background: {type: 'nope'}}), /Unknown canvas/);
  const pl = loadPosterLayout();
  assert.throws(() => pl.defineLayout('bad', {}));
  pl.defineLayout('half', {defaults: {}, build: (p, {width, height}) => ({slots: [{x: 0, y: 0, width: width / 2, height}], text: []})});
  assert.strictEqual(pl.layout({frame: {layout: {type: 'half'}}}).frame.layout.slots[0].width, 400);
});

// Golden compositions on a styled centered frame. The names are the old
// layouts each cells/text combination replaces; their snapshots are unchanged.
const variants = {
  single: [{textPosition: 'none'}, {}],
  stack: [{rows: 2}, {caption: text.caption}],
  grid: [{cols: 2, rows: 2, textPosition: 'none'}, {}],
  editorial: [{padding: .07}, {title: text.title, subtitle: text.subtitle}],
};
Object.entries(variants).forEach(([name, [params, words]]) => {
  test(`snapshot: layout ${name}`, () => {
    const layout = PL.layout({background: {type: 'split-v', colors: ['#f2e8cf', '#c84638'], at: .62},
      frame: {margin: .1, background: '#f4ead7', border: {color: '#1f2422', width: 4}, sceneBorder: {color: '#1f2422', width: 3},
        layout: {...params, text: words}}});
    matchSnapshot(assert, `layouts/${name}`, PL.compose(layout, scenes(layout.frame.layout.slots.length)));
  });
});

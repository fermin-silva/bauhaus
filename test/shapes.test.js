'use strict';
// Snapshot fixtures covering every shape type × effect mode, plus combinations.
// Run: node --test            (UPDATE=1 node --test to accept new snapshots)
const test = require('node:test');
const assert = require('node:assert');
const {loadPosterMask, matchSnapshot} = require('./helpers');

const PM = loadPosterMask();

const regions = {
  A: {type: 'rect', x: 20, y: 20, width: 120, height: 120},
  B: {type: 'rect', x: 80, y: 80, width: 120, height: 120},
  O: {type: 'circle', cx: 150, cy: 70, r: 50},
  T: {type: 'polygon', points: '20,200 110,30 200,200'},
};
const patterns = Object.fromEntries(['dots', 'grid', 'stripes', 'horizontal', 'checker', 'rings']
  .map(type => [type, {type, spacing: 12, radius: 3, strokeWidth: 2}]));
const scene = (objects, background = '#f2e8cf') => ({width: 220, height: 220, background, regions, patterns, objects});

const SHAPES = {
  rect: {type: 'rect', x: 30, y: 30, width: 160, height: 160, fill: '#285c88'},
  circle: {type: 'circle', cx: 110, cy: 110, r: 85, fill: '#c84638'},
  ellipse: {type: 'ellipse', cx: 110, cy: 110, rx: 95, ry: 60, fill: '#dfad42'},
  polygon: {type: 'polygon', points: '110,15 205,200 15,200', fill: '#245985'},
  path: {type: 'path', d: 'M 10 180 L 180 10 L 210 40 L 40 210 Z', fill: '#252c29'},
  text: {type: 'text', x: 10, y: 150, text: 'BAU', fontSize: 90, fontWeight: 900, letterSpacing: -4, fill: '#1e3431'},
};
const EFFECTS = {
  ignore: [{region: 'A', mode: 'ignore'}],
  cutout: [{region: 'A', mode: 'cutout'}],
  inside: [{region: 'A', mode: 'inside'}],
  fill: [{region: 'A', mode: 'fill', color: '#f4db83'}],
  outline: [{region: 'A', mode: 'outline', color: '#ffffff', width: 4}],
  'pattern-dots': [{region: 'A', mode: 'pattern', pattern: 'dots'}],
};

// Every shape with every single effect.
for (const [shape, geom] of Object.entries(SHAPES)) {
  for (const [name, effects] of Object.entries(EFFECTS)) {
    test(`shape ${shape} / ${name}`, () => {
      matchSnapshot(assert, `shapes/${shape}-${name}`, PM.compile(scene([{id: shape, ...geom, effects}])));
    });
  }
}

// Every pattern type on a circle.
for (const pattern of Object.keys(patterns)) {
  test(`pattern ${pattern}`, () => {
    matchSnapshot(assert, `patterns/${pattern}`,
      PM.compile(scene([{id: 'c', ...SHAPES.circle, effects: [{region: 'A', mode: 'pattern', pattern}]}])));
  });
}

// Non-rect regions.
for (const region of ['O', 'T']) {
  for (const mode of ['cutout', 'inside', 'outline']) {
    test(`region ${region} / ${mode}`, () => {
      matchSnapshot(assert, `regions/${region}-${mode}`,
        PM.compile(scene([{id: 'r', ...SHAPES.rect, effects: [{region, mode}]}])));
    });
  }
}

const back = {id: 'back', ...SHAPES.rect, effects: []};
const COMBOS = {
  'inside-intersection': [{id: 'c', ...SHAPES.circle, effects: [{region: 'A', mode: 'inside'}, {region: 'B', mode: 'inside'}]}],
  'inside-minus-cutout': [{id: 'c', ...SHAPES.circle, effects: [{region: 'A', mode: 'inside'}, {region: 'O', mode: 'cutout'}]}],
  'later-material-wins': [{id: 'c', ...SHAPES.circle, effects: [
    {region: 'A', mode: 'fill', color: '#000'}, {region: 'B', mode: 'pattern', pattern: 'stripes'}]}],
  'later-material-wins-reversed': [{id: 'c', ...SHAPES.circle, effects: [
    {region: 'B', mode: 'pattern', pattern: 'stripes'}, {region: 'A', mode: 'fill', color: '#000'}]}],
  'all-modes-one-object': [{id: 'c', ...SHAPES.circle, effects: [
    {region: 'A', mode: 'pattern', pattern: 'grid'}, {region: 'B', mode: 'cutout'}, {region: 'O', mode: 'outline', color: '#fff', width: 3}]}],
  'same-region-different-objects': [
    {id: 'a', ...SHAPES.rect, effects: [{region: 'A', mode: 'cutout'}]},
    {id: 'b', ...SHAPES.circle, effects: [{region: 'A', mode: 'pattern', pattern: 'dots'}]},
    {id: 'c', ...SHAPES.polygon, effects: [{region: 'A', mode: 'outline', color: '#fff', width: 4}]}],
  'overlap-no-knockout': [back, {id: 'c', ...SHAPES.circle, effects: [{region: 'A', mode: 'pattern', pattern: 'dots', knockout: 'none'}]}],
  'overlap-knockout': [back, {id: 'c', ...SHAPES.circle, effects: [{region: 'A', mode: 'pattern', pattern: 'dots', knockout: 'below'}]}],
  'knockout-three-layers': [back, {id: 'mid', ...SHAPES.ellipse, effects: []},
    {id: 'top', ...SHAPES.polygon, effects: [{region: 'B', mode: 'pattern', pattern: 'grid', knockout: 'below'}]}],
  'two-knockouts': [back,
    {id: 'mid', ...SHAPES.ellipse, effects: [{region: 'A', mode: 'pattern', pattern: 'stripes', knockout: 'below'}]},
    {id: 'top', ...SHAPES.circle, effects: [{region: 'B', mode: 'pattern', pattern: 'dots', knockout: 'below'}]}],
  'knockout-with-cutout-source': [back, {id: 'c', ...SHAPES.circle, effects: [
    {region: 'A', mode: 'pattern', pattern: 'checker', knockout: 'below'}, {region: 'O', mode: 'cutout'}]}],
  'reorder-front-back': [{id: 'c', ...SHAPES.circle, effects: []}, back],
};
for (const [name, objects] of Object.entries(COMBOS)) {
  test(`combo ${name}`, () => matchSnapshot(assert, `combos/${name}`, PM.compile(scene(objects))));
}

test('combo knockout over two-color shape background', () => {
  const bg = [{type: 'rect', x: 0, y: 0, width: 220, height: 110, fill: '#f0e5ca'}, {type: 'rect', x: 0, y: 110, width: 220, height: 110, fill: '#dab984'}];
  matchSnapshot(assert, 'combos/knockout-two-color-background', PM.compile(scene(COMBOS['overlap-knockout'], bg)));
});

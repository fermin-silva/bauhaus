/**
 * Poster 0.1 — one flat, JSON-serializable spec for a whole poster.
 *
 * Needs poster-framework.js and poster-layout.js loaded first. This file
 * contains NO artwork: the scene is plain data the caller puts in the spec.
 * It splits the spec into a PosterLayout canvas and PosterMask scenes and
 * passes the palette to both.
 *
 * PUBLIC API: window.Poster
 *   create(spec)   -> poster object (below)       render(spec) -> SVG string
 *   validate(spec) -> [{path, message}]           defaults()   -> spec without scene
 *   choices        -> {rule, background, role, palette, position, margin}: [{value, label}]
 *                     (background entries also carry their default color roles)
 *
 * POSTER OBJECT
 *   set(path, value)       write by dotted path ('scene.rules.circle.A'); invalid
 *                          values are stored and reported in `errors`
 *   svg                    rendered SVG string (throws while `errors` is not empty)
 *   reset()                back to the spec it was created from
 *   moveObject(id, delta)  restack one object (+1 = one step toward the front)
 *   toJSON() / spec        the current spec
 *   values                 the spec with every default filled in (for form controls)
 *   objects, regions       [{id, name}] / ['A', ...] of the first cell
 *   cell(i)                {objects, regions} of cell i
 *   errors                 [{path, message}]; empty when valid
 *
 * SPEC (every key optional except scene; see config.md)
 * {
 *   palette: 'bauhaus', size: [800, 1000],
 *   background: 'solid' | 'split-h' | 'split-v' | {type, colors: [role, role], at},
 *   frame: {margin, padding, gap, cols, rows, fill, border, sceneBorder},
 *   text: {title, subtitle, caption, position: 'top'|'bottom'|'none', height},
 *   scene: {background, objects, regions, rules, spacing, knockout} | [scene, ...],
 * }
 */
(function (root) {
  'use strict';

  const PM = root.PosterMask, PL = root.PosterLayout, PC = root.PosterColor;
  if (!PM || !PL || !PC) throw new Error('poster.js needs poster-framework.js and poster-layout.js');

  // Scenes are drawn in this fixed unit space (4:5).
  const SCENE_SIZE = [360, 450];

  const DEFAULTS = {
    palette: 'bauhaus',
    size: [800, 1000],
    background: 'solid',
    frame: {margin: 0, padding: 0, gap: 0, cols: 1, rows: 1, fill: false, border: false, sceneBorder: false},
    text: {title: '', subtitle: '', caption: '', position: 'bottom', height: .24},
  };
  const SCENE_DEFAULTS = {rules: {}, spacing: 18, knockout: false};

  // What each part looks like when switched on: palette roles and fixed widths.
  const LOOK = {
    background: {solid: ['paper'], 'split-h': ['paper', 'accent2'], 'split-v': ['paper', 'accent2']},
    fill: '$paper', border: {color: '$ink', width: 5}, sceneBorder: {color: '$ink', width: 3}, text: '$ink',
  };

  const defaultColors = type => LOOK.background[type] || ['paper'];

  const list = (table, keys = Object.keys(table)) => keys.map(value => ({value, label: table[value].label}));
  const choices = Object.freeze({
    rule: [...list(PM.effects, ['ignore', 'cutout', 'inside']), ...list(PM.patterns), ...list(PM.effects, ['fill', 'outline'])],
    background: list(PL.canvases).map(o => ({...o, colors: defaultColors(o.value)})),
    role: PC.roles.map(value => ({value, label: value})),
    palette: list(PC.palettes),
    position: [{value: 'top', label: 'Top'}, {value: 'bottom', label: 'Bottom'}, {value: 'none', label: 'None'}],
    margin: [
      {value: 0, label: 'Full bleed'},
      {value: .08, label: 'Centered'},
      {value: [.07, .07, .2, .07], label: 'Deep bottom'},
      {value: [.08, -.06, .37, .34], label: 'Corner'},
    ],
  });

  const clone = v => JSON.parse(JSON.stringify(v));
  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const isNum = v => typeof v === 'number' && Number.isFinite(v);

  /* ======================================================================
   * VALIDATION — every problem as {path, message}; never throws.
   * ==================================================================== */
  function validate(spec) {
    const errors = [];
    const err = (path, message) => errors.push({path, message});
    if (!isObj(spec)) return [{path: '', message: 'spec must be an object'}];
    const known = (obj, keys, at) => Object.keys(obj).forEach(k => keys.includes(k) || err(at + k, 'unknown field'));
    known(spec, ['palette', 'size', 'background', 'frame', 'text', 'scene'], '');

    const {palette} = spec;
    if (palette !== undefined) {
      if (typeof palette === 'string') { if (!PC.palettes[palette]) err('palette', `unknown palette: ${palette}`); }
      else if (!isObj(palette)) err('palette', 'must be a palette name or {role: paint}');
      else PC.roles.forEach(r => typeof palette[r] === 'string' || err(`palette.${r}`, 'missing color'));
    }

    if (spec.size !== undefined && !(Array.isArray(spec.size) && spec.size.length === 2 && spec.size.every(v => isNum(v) && v > 0)))
      err('size', 'must be [width, height] in px');

    const bg = spec.background;
    if (bg !== undefined) {
      const {type, colors, at, ...rest} = typeof bg === 'string' ? {type: bg} : isObj(bg) ? bg : {};
      if (!PL.canvases[type]) err('background', `unknown background: ${type}`);
      known(rest, [], 'background.');
      if (colors !== undefined) {
        const n = LOOK.background[type]?.length;
        if (!Array.isArray(colors) || (n && colors.length !== n)) err('background.colors', `must list ${n || 'the'} palette role(s)`);
        else colors.forEach((c, i) => PC.roles.includes(c) || err(`background.colors.${i}`, `unknown color role: ${c}`));
      }
      if (at !== undefined && !(isNum(at) && at >= 0 && at <= 1)) err('background.at', 'must be between 0 and 1');
    }

    const frame = spec.frame;
    if (frame !== undefined) {
      if (!isObj(frame)) err('frame', 'must be an object');
      else {
        known(frame, Object.keys(DEFAULTS.frame), 'frame.');
        for (const k of ['margin', 'padding'])
          if (frame[k] !== undefined && !isNum(frame[k]) && !(Array.isArray(frame[k]) && frame[k].length === 4 && frame[k].every(isNum)))
            err(`frame.${k}`, 'must be a number or [top, right, bottom, left]');
        if (frame.gap !== undefined && !(isNum(frame.gap) && frame.gap >= 0)) err('frame.gap', 'must be a number ≥ 0');
        for (const k of ['cols', 'rows'])
          if (frame[k] !== undefined && !(Number.isInteger(frame[k]) && frame[k] > 0)) err(`frame.${k}`, 'must be a positive integer');
        for (const k of ['fill', 'border', 'sceneBorder'])
          if (frame[k] !== undefined && typeof frame[k] !== 'boolean') err(`frame.${k}`, 'must be true or false');
      }
    }

    const text = spec.text;
    if (text !== undefined) {
      if (!isObj(text)) err('text', 'must be an object');
      else {
        known(text, Object.keys(DEFAULTS.text), 'text.');
        for (const k of ['title', 'subtitle', 'caption'])
          if (text[k] !== undefined && typeof text[k] !== 'string') err(`text.${k}`, 'must be a string');
        if (text.position !== undefined && !choices.position.some(c => c.value === text.position))
          err('text.position', 'must be top, bottom or none');
        if (text.height !== undefined && !(isNum(text.height) && text.height >= 0 && text.height <= 1))
          err('text.height', 'must be between 0 and 1');
      }
    }

    const scene = spec.scene;
    if (scene === undefined) err('scene', 'a scene is required');
    else if (Array.isArray(scene)) {
      const cells = (frame?.cols || 1) * (frame?.rows || 1);
      if (scene.length !== cells) err('scene', `needs ${cells} scene(s) for cols × rows, got ${scene.length}`);
      scene.forEach((s, i) => validateScene(s, `scene.${i}`, err));
    } else validateScene(scene, 'scene', err);
    return errors;
  }

  const isRule = rule => {
    const mode = typeof rule === 'string' ? rule : isObj(rule) ? rule.mode : undefined;
    return !!(PM.effects[mode] || PM.patterns[mode]);
  };

  function validateScene(scene, at, err) {
    if (!isObj(scene)) return err(at, 'must be an object');
    const ids = new Set();
    if (!Array.isArray(scene.objects)) err(`${at}.objects`, 'must be a list of shapes');
    else scene.objects.forEach((o, i) => {
      if (!o?.id || ids.has(o.id)) err(`${at}.objects.${i}.id`, 'object ids must be present and unique');
      else ids.add(o.id);
      if (!PM.shapes[o?.type]) err(`${at}.objects.${i}.type`, `unknown shape: ${o?.type}`);
    });
    const regions = scene.regions || {};
    if (!isObj(regions)) err(`${at}.regions`, 'must be {regionId: shape}');
    const rules = scene.rules;
    if (rules !== undefined) {
      if (!isObj(rules)) err(`${at}.rules`, 'must be {objectId: {regionId: rule}}');
      else Object.entries(rules).forEach(([id, row]) => {
        if (!ids.has(id)) err(`${at}.rules.${id}`, `unknown object: ${id}`);
        if (!isObj(row)) return err(`${at}.rules.${id}`, 'must be {regionId: rule}');
        Object.entries(row).forEach(([region, rule]) => {
          if (!isObj(regions) || !regions[region]) err(`${at}.rules.${id}.${region}`, `unknown region: ${region}`);
          if (!isRule(rule)) err(`${at}.rules.${id}.${region}`, `unknown rule: ${JSON.stringify(rule)}`);
        });
      });
    }
    if (scene.spacing !== undefined && !(isNum(scene.spacing) && scene.spacing > 0)) err(`${at}.spacing`, 'must be a positive number');
    if (scene.knockout !== undefined && typeof scene.knockout !== 'boolean') err(`${at}.knockout`, 'must be true or false');
  }

  /* ======================================================================
   * RENDERING — flat spec -> PosterLayout canvas + PosterMask scenes.
   * ==================================================================== */
  // The spec with every default filled in; the background is always {type, colors, ...}.
  function withDefaults(spec) {
    const bg = spec.background ?? DEFAULTS.background, background = typeof bg === 'string' ? {type: bg} : bg;
    const scene = s => ({...SCENE_DEFAULTS, ...s});
    return {
      ...DEFAULTS, ...spec, background: {colors: defaultColors(background.type), ...background},
      frame: {...DEFAULTS.frame, ...spec.frame}, text: {...DEFAULTS.text, ...spec.text},
      scene: Array.isArray(spec.scene) ? spec.scene.map(scene) : scene(spec.scene),
    };
  }

  function toCanvas(s) {
    const {colors, ...bg} = s.background, roles = colors.map(r => '$' + r);
    const {frame: f, text: t} = s;
    return {
      palette: s.palette, width: s.size[0], height: s.size[1],
      background: {...bg, color: roles[0], colors: roles},
      frame: {
        margin: f.margin,
        background: f.fill ? LOOK.fill : null,
        border: f.border ? LOOK.border : null,
        sceneBorder: f.sceneBorder ? LOOK.sceneBorder : null,
        layout: {
          type: 'cells', padding: f.padding, gap: f.gap, cols: f.cols, rows: f.rows,
          textPosition: t.position, textHeight: t.height,
          text: {title: t.title, subtitle: t.subtitle, caption: t.caption, color: LOOK.text},
        },
      },
    };
  }

  const toScene = (scene, palette) => ({...scene, palette, width: SCENE_SIZE[0], height: SCENE_SIZE[1]});

  function render(spec) {
    const errors = validate(spec);
    if (errors.length) throw new Error(`Invalid poster spec: ${errors.map(e => `${e.path || 'spec'} ${e.message}`).join('; ')}`);
    const s = withDefaults(spec);
    const scenes = [].concat(s.scene);
    const canvas = PL.layout(toCanvas(s));
    return PL.compose(canvas, i => PM.compile(toScene(scenes[i % scenes.length], s.palette)));
  }

  /* ======================================================================
   * POSTER OBJECT
   * ==================================================================== */
  const sceneInfo = scene => ({
    objects: (scene?.objects || []).map(o => ({id: o.id, name: o.name || o.id})),
    regions: Object.keys(scene?.regions || {}),
  });

  function create(spec) {
    const original = clone(spec);
    let current = clone(spec), cached = null;
    const changed = () => { cached = null; };
    const scenes = () => [].concat(current.scene || []);

    return {
      get spec() { return current; },
      get values() { return withDefaults(current); },
      get errors() { return validate(current); },
      get svg() { return cached ??= render(current); },
      get objects() { return sceneInfo(scenes()[0]).objects; },
      get regions() { return sceneInfo(scenes()[0]).regions; },
      cell: i => sceneInfo(scenes()[i]),
      set(path, value) {
        const keys = String(path).split('.');
        let obj = current;
        for (const k of keys.slice(0, -1)) obj = isObj(obj[k]) || Array.isArray(obj[k]) ? obj[k] : (obj[k] = {});
        if (value === undefined) delete obj[keys.at(-1)];
        else obj[keys.at(-1)] = clone(value);
        changed();
        return this;
      },
      reset() { current = clone(original); changed(); return this; },
      moveObject(id, delta) {
        for (const scene of scenes()) {
          const list = scene.objects || [], i = list.findIndex(o => o.id === id);
          const j = Math.max(0, Math.min(list.length - 1, i + delta));
          if (i >= 0 && j !== i) list.splice(j, 0, ...list.splice(i, 1));
        }
        changed();
        return this;
      },
      toJSON: () => clone(current),
    };
  }

  root.Poster = Object.freeze({
    create, render, validate, choices, version: '0.1.0',
    defaults: () => clone(DEFAULTS),
  });
})(window);

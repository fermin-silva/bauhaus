/**
 * PosterMask 1.3 — dependency-free declarative SVG scene compiler.
 *
 * This file contains NO poster examples, UI, or sample data.
 * It can be used from any plain browser page via <script src="poster-framework.js">.
 *
 * PUBLIC COLOR API: window.PosterColor (in this same file)
 *   roles / palettes                    -> seven role names / reusable palette presets
 *   resolve(color, palette)              -> literal SVG paint; no mutation or traversal
 * Palette: preset name or a custom {role: SVG paint} map. References use "$role".
 * Scene rendering uses scene.palette; poster composition uses canvas.palette.
 * Literal paints pass through unchanged, including null and SVG paint keywords.
 *
 * FILE LAYOUT (top to bottom)
 *   0. COLORS    — shared palette presets and explicit color-role resolution
 *   1. SHAPES    — named geometry renderers   (rect, circle, ellipse, polygon, path, text)
 *   2. PATTERNS  — named transparent tiles    (dots, grid, stripes, horizontal, checker, rings)
 *   3. EFFECTS   — named cutout algorithms    (ignore, cutout, inside, pattern, fill, outline)
 *   4. CORE      — compiler internals and the public API (rarely changes)
 * To add a shape/pattern/effect, add an entry to its table below, or call
 * PosterMask.defineShape / definePattern / defineEffect from outside.
 *
 * PUBLIC API: window.PosterMask
 *   compile(scene) -> SVG string        render(scene, el) -> <svg>
 *   download(scene, filename)           validate(scene) -> normalized objects
 *   expandRules(scene)                  -> scene with `rules` turned into objects[].effects
 *   shape(type, props)                  -> object/region with the shape's defaults applied
 *   pattern(type, props)                -> pattern definition with the pattern's defaults applied
 *   effect(mode, region, props)         -> effect entry, e.g. effect('pattern','A',{pattern:'dots'})
 *   shapes / patterns / effects         -> the registries ({label, defaults, ...} per name)
 *   list()                              -> {shapes:[names], patterns:[names], effects:[names]}
 *   defineShape / definePattern / defineEffect(name, def)
 *   svg.{tag,num,esc}                   -> markup helpers for custom definitions
 *
 * SCENE FORMAT
 * {
 *   width: 360, height: 440,
 *   background: '#f2e8cf' | [{type:'rect',...}],
 *   regions: { A:{type:'rect',x:...,y:...,width:...,height:...}, ... },
 *   patterns: { dots:{type:'dots', spacing:16, radius:3}, ... },
 *   objects: [ // array is painter's order: first is back, last is front
 *     { id:'red', type:'circle', cx:...,cy:...,r:..., fill:'#c44',
 *       effects:[
 *         {region:'A',mode:'pattern',pattern:'dots',knockout:'none'|'below'},
 *         {region:'B',mode:'cutout'|'inside'|'ignore'},
 *         {region:'C',mode:'outline',color:'#fff',width:3}
 *       ] }
 *   ]
 * }
 *
 * RULES (optional, the form-friendly alternative to writing effects by hand)
 * {
 *   ...scene, rules: {objectId: {regionId: rule}}, spacing: 18, knockout: false,
 * }
 * A rule is a string ('ignore', 'cutout', 'inside', 'fill', 'outline' or a
 * pattern name) or {mode, ...params} to override the default look. The
 * default look uses palette roles (see RULE_LOOKS), so the scene needs a
 * palette. Rules are appended to any hand-written objects[].effects.
 *
 * Effects are local to objects by default. A pattern can optionally carry
 * knockout:'below': the area assigned to that pattern cuts through ALL lower
 * objects, revealing the scene background in transparent pattern gaps.
 *
 * RESOLUTION / PASS ORDER
 * 1. Normalize/validate scene and effects.
 * 2. Create all reusable clip paths, visibility masks and material masks.
 * 3. Propagate each knockout effect to objects below its source in z-order.
 * 4. Render every object in normal SVG painter's order.
 *
 * Material rules use LAST ASSIGNMENT WINS for overlapping regions.
 * Pattern gaps are truly transparent — NEVER painted with a background color.
 * Region intersections are always restricted to the object's original shape.
 *
 * Caveats: this is a visual/compositing system, not a Boolean path engine.
 * A knockout affects whole lower objects but not the base background.
 * Text layout depends on the available browser fonts.
 */
(function (root) {
  'use strict';

  // Shared color API. Resolve one paint value; renderers call it at output time.
  const COLOR_ROLES = Object.freeze(['paper', 'ink', 'primary', 'secondary', 'tertiary', 'accent', 'accent2']);
  const palette = (label, values) => Object.freeze({label,
    colors: Object.freeze(Object.fromEntries(COLOR_ROLES.map((role, i) => [role, values[i]])))});
  const PALETTES = Object.freeze({
    bauhaus: palette('Bauhaus', ['#F5F2E8', '#1A1A18', '#C8302A', '#1E3878', '#E8C018', '#C89620', '#8A8680']),
    leCorbusier: palette('Le Corbusier', ['#F2EDE4', '#2C4A8C', '#A06830', '#6A7840', '#C8902A', '#96928A', '#C8BFB0']),
    frankLloydWright: palette('Frank Lloyd Wright', ['#FAEBD7', '#A0522D', '#824E4A', '#4682B4', '#CDA885', '#808000', '#808080']),
    eames: palette('Eames', ['#E0D5C0', '#7A5230', '#D4612A', '#78B0A8', '#D4BE20', '#A8AAAC', '#B5A898']),
    warm: palette('Warm', ['#F6EBDD', '#352820', '#BA4935', '#925237', '#E1A63B', '#CC7555', '#D5B894']),
    neutral: palette('Neutral', ['#F2F0E9', '#292B29', '#686B64', '#8E9188', '#B9AC96', '#A48770', '#D4CEC1']),
    coastal: palette('Coastal', ['#EEF3EF', '#193B47', '#287D8E', '#355C87', '#E7BC65', '#C56E53', '#AAC6C0']),
    botanical: palette('Botanical', ['#F2EEDD', '#25382D', '#52734D', '#326C68', '#C9AC53', '#B56847', '#B8C2A0']),
  });

  function resolveColor(value, selection) {
    if (typeof value !== 'string' || !value.startsWith('$')) return value;
    const colors = typeof selection === 'string' ? PALETTES[selection]?.colors : selection;
    if (typeof selection === 'string' && !colors) throw new Error(`Unknown palette: ${selection}`);
    const role = value.slice(1);
    if (!colors || !Object.prototype.hasOwnProperty.call(colors, role))
      throw new Error(`Unknown color role: ${value}`);
    const color = colors[role];
    if (typeof color !== 'string' || !color || color.startsWith('$'))
      throw new Error(`Color role ${value} must be a literal SVG paint`);
    return color;
  }

  root.PosterColor = Object.freeze({roles: COLOR_ROLES, palettes: PALETTES, resolve: resolveColor});

  /* ======================================================================
   * 1. SHAPES
   * Each entry: { label, defaults, render(item, common) -> SVG element string }
   * `common` already holds fill/opacity/stroke attributes; spread it first.
   * Shapes are used for objects, regions and background layers alike.
   * ==================================================================== */
  const SHAPES = {
    rect: {
      label: 'Rectangle', defaults: {x: 0, y: 0, width: 100, height: 100},
      render: (it, common) => tag('rect', {...common, x: num(it.x), y: num(it.y), width: num(it.width), height: num(it.height), rx: it.rx}),
    },
    circle: {
      label: 'Circle', defaults: {cx: 50, cy: 50, r: 50},
      render: (it, common) => tag('circle', {...common, cx: num(it.cx), cy: num(it.cy), r: num(it.r)}),
    },
    ellipse: {
      label: 'Ellipse', defaults: {cx: 50, cy: 50, rx: 60, ry: 40},
      render: (it, common) => tag('ellipse', {...common, cx: num(it.cx), cy: num(it.cy), rx: num(it.rx), ry: num(it.ry)}),
    },
    polygon: {
      label: 'Polygon', defaults: {points: '50,0 100,100 0,100'},
      render: (it, common) => tag('polygon', {...common, points: it.points}),
    },
    path: {
      label: 'Path', defaults: {d: 'M 0 0 H 100 V 100 Z'},
      render: (it, common) => tag('path', {...common, d: it.d}),
    },
    text: {
      label: 'Text', defaults: {x: 0, y: 48, text: 'TEXT', fontSize: 48, fontFamily: 'Arial, sans-serif', fontWeight: 800},
      render: (it, common) => tag('text', {
        ...common, x: num(it.x), y: num(it.y),
        'font-size': it.fontSize || 48, 'font-family': it.fontFamily || 'Arial, sans-serif', 'font-weight': it.fontWeight || 800,
        'letter-spacing': it.letterSpacing, 'text-anchor': it.anchor,
        transform: it.rotate ? `rotate(${num(it.rotate)} ${num(it.x)} ${num(it.y)})` : null,
      }, esc(it.text || '')),
    },
  };

  /* ======================================================================
   * 2. PATTERNS
   * Each entry: { label, defaults, render({spacing, stroke, r, color, p}) -> tile body }
   * The tile is a `spacing`×`spacing` cell in user space. Never paint a
   * background rect: the gaps between marks must stay transparent.
   * ==================================================================== */
  const PATTERNS = {
    dots: {
      label: 'Dots', defaults: {spacing: 18, radius: 3.6},
      render: ({spacing, r, color}) => tag('circle', {cx: spacing / 2, cy: spacing / 2, r, fill: color}),
    },
    grid: {
      label: 'Grid', defaults: {spacing: 18, strokeWidth: 2},
      render: ({spacing, stroke, color}) => tag('path', {d: `M 0 0 H ${spacing} M 0 0 V ${spacing}`, stroke: color, 'stroke-width': stroke, fill: 'none'}),
    },
    stripes: {
      label: 'Stripes', defaults: {spacing: 18, strokeWidth: 2},
      render: ({spacing, stroke, color}) => tag('path', {d: `M ${-spacing} ${spacing} L ${spacing} ${-spacing} M 0 ${spacing * 2} L ${spacing * 2} 0`, stroke: color, 'stroke-width': stroke * 1.7, fill: 'none'}),
    },
    horizontal: {
      label: 'Lines', defaults: {spacing: 18, strokeWidth: 2},
      render: ({spacing, stroke, color}) => tag('path', {d: `M 0 ${spacing / 2} H ${spacing}`, stroke: color, 'stroke-width': stroke, fill: 'none'}),
    },
    checker: {
      label: 'Checker', defaults: {spacing: 18},
      render: ({spacing, color}) => tag('path', {d: `M 0 0 h ${spacing / 2} v ${spacing / 2} h ${spacing / 2} v ${spacing / 2} h ${-spacing / 2} v ${-spacing / 2} h ${-spacing / 2} Z`, fill: color}),
    },
    rings: {
      label: 'Rings', defaults: {spacing: 18, strokeWidth: 2},
      render: ({spacing, stroke, color}) => tag('circle', {cx: spacing / 2, cy: spacing / 2, r: Math.max(1, spacing * .35), fill: 'none', stroke: color, 'stroke-width': stroke}),
    },
  };

  /* ======================================================================
   * 3. EFFECTS (cutout algorithms)
   * Each entry declares a `stage` and the hook for that stage:
   *   'none'       — dropped during normalization.
   *   'visibility' — visibility(v, ctx): edit v.permitted (white = visible)
   *                  and/or append black areas to v.removed.
   *   'material'   — paint(ctx) -> fill value for the region; optional
   *                  defs(ctx) -> extra <defs> markup; knockout:true lets
   *                  knockout:'below' propagate to lower objects.
   *   'decoration' — decorate(ctx) -> markup drawn on top, clipped to shape.
   * Optional validate(effect, scene) throws on bad parameters.
   * ctx: {object, effect, region, scene, clip, rect, geometry, color, defId(kind,key)}
   * color(value) resolves one paint against scene.palette for custom hooks.
   * ==================================================================== */
  const EFFECTS = {
    ignore: {label: 'Ignore', stage: 'none'},
    cutout: {
      label: 'Cutout', stage: 'visibility',
      visibility: (v, c) => { v.removed += c.clip(c.region, c.rect('black')); },
    },
    inside: {
      label: 'Inside', stage: 'visibility',
      visibility: (v, c) => { v.permitted = c.clip(c.region, v.permitted); },
    },
    pattern: {
      label: 'Pattern', stage: 'material', knockout: true, defaults: {pattern: 'dots', knockout: 'none'},
      validate: (e, scene) => { if (!scene.patterns?.[e.pattern]) throw new Error(`Unknown pattern: ${e.pattern}`); },
      paint: c => `url(#${c.defId('pattern', c.effect.pattern)})`,
      defs: c => patternSVG(c.defId('pattern', c.effect.pattern), c.scene.patterns[c.effect.pattern], c.color(c.effect.color || c.object.fill || '#111')),
    },
    fill: {
      label: 'Recolor', stage: 'material', defaults: {color: '#f4db83'},
      paint: c => c.effect.color || c.object.fill || '#000',
    },
    outline: {
      label: 'Outline', stage: 'decoration', defaults: {color: '#fff', width: 3},
      decorate: c => c.geometry({...c.scene.regions[c.effect.region], fill: 'none', stroke: c.effect.color || '#fff', strokeWidth: c.effect.width || 3}),
    },
  };

  /* ======================================================================
   * 3b. RULE LOOKS — the default look of a string rule, as palette roles.
   * Pattern marks scale with the scene's spacing.
   * ==================================================================== */
  const RULE_LOOKS = {
    outline: {color: '$paper', width: 5},
    fill: {color: '$accent'},
  };
  const PATTERN_LOOK = {radius: .22, strokeWidth: 2.5};   // radius is a fraction of spacing

  /* ======================================================================
   * 4. CORE — framework internals. Normally nothing below needs to change
   * when adding shapes, patterns or effects.
   * ==================================================================== */

  const uid = () => 'pm' + Math.random().toString(36).slice(2, 10);
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const num = (v, fallback = 0) => Number.isFinite(Number(v)) ? Number(v) : fallback;
  const attr = (k, v) => v == null ? '' : ` ${k}="${esc(v)}"`;
  const tag = (name, attrs = {}, inner = null) => '<' + name + Object.entries(attrs).map(([k, v]) => attr(k, v)).join('') + (inner === null ? '/>' : '>' + inner + '</' + name + '>');

  function patternSVG(id, p, color) {
    const def = PATTERNS[p.type];
    if (!def) throw new Error('Unknown pattern type: ' + p.type);
    const spacing = Math.max(3, num(p.spacing, 18));
    const stroke = num(p.strokeWidth, 2);
    const r = Math.max(.5, num(p.radius, spacing * .20));
    return tag('pattern', {id, patternUnits: 'userSpaceOnUse', width: spacing, height: spacing}, def.render({spacing, stroke, r, color, p}));
  }

  // One rule (string or {mode, ...params}) -> one effect entry.
  function ruleToEffect(region, rule, knockout) {
    const {mode, ...params} = typeof rule === 'string' ? {mode: rule} : rule || {};
    if (PATTERNS[mode]) return ruleToEffect(region, {mode: 'pattern', pattern: mode, ...params}, knockout);
    if (!EFFECTS[mode]) throw new Error(`Unsupported rule: ${mode}`);
    const look = mode === 'pattern' ? {knockout: knockout ? 'below' : 'none'} : RULE_LOOKS[mode];
    return {region, mode, ...EFFECTS[mode].defaults, ...look, ...params};
  }

  function expandRules(scene) {
    if (!scene || scene.rules === undefined) return scene;
    const {rules, spacing = 18, knockout = false, ...rest} = scene;
    for (const id of Object.keys(rules || {}))
      if (!scene.objects?.some(o => o.id === id)) throw new Error(`Unknown object in rules: ${id}`);
    const patterns = Object.fromEntries(Object.entries(PATTERNS).map(([name, def]) => [name,
      {type: name, ...def.defaults, spacing, radius: spacing * PATTERN_LOOK.radius, strokeWidth: PATTERN_LOOK.strokeWidth}]));
    return {
      ...rest, patterns: {...patterns, ...scene.patterns},
      objects: (scene.objects || []).map(o => ({
        ...o, effects: [...(o.effects || []),
          ...Object.entries(rules?.[o.id] || {}).map(([region, rule]) => ruleToEffect(region, rule, knockout))],
      })),
    };
  }

  function normalize(scene) {
    scene = expandRules(scene);
    if (!scene || !Array.isArray(scene.objects)) throw new Error('scene.objects must be an array');
    const regionMap = scene.regions || {};
    const ids = new Set();
    return scene.objects.map((o, i) => {
      if (!o.id || ids.has(o.id)) throw new Error('Object ids must be present and unique');
      ids.add(o.id);
      if (!SHAPES[o.type]) throw new Error('Unsupported shape type: ' + o.type);
      const effects = (o.effects || []).filter(e => e && EFFECTS[e.mode]?.stage !== 'none').map(e => {
        if (!EFFECTS[e.mode]) throw new Error(`Unsupported effect mode: ${e.mode}`);
        if (!regionMap[e.region]) throw new Error(`Unknown region: ${e.region}`);
        EFFECTS[e.mode].validate?.(e, scene);
        return {...e};
      });
      return {...o, effects, index: i};
    });
  }

  function compile(scene) {
    scene = expandRules(scene);
    const objects = normalize(scene);
    const color = value => resolveColor(value, scene.palette);
    function geometry(item, fill) {
      const common = {fill: color(fill ?? (item.fill || 'none'))};
      if (item.opacity != null) common.opacity = item.opacity;
      if (item.stroke != null) common.stroke = color(item.stroke);
      if (item.strokeWidth != null) common['stroke-width'] = item.strokeWidth;
      return SHAPES[item.type]?.render(item, common);
    }
    const w = num(scene.width, 360), h = num(scene.height, 440);
    const prefix = uid();
    const regions = scene.regions || {};
    const defs = [];
    const output = [];
    const regId = n => `${prefix}-region-${n}`;
    const shapeId = o => `${prefix}-shape-${o.id}`;
    const visId = o => `${prefix}-vis-${o.id}`;
    const matId = o => `${prefix}-mat-${o.id}`;
    const passId = (o, i) => `${prefix}-pass-${o.id}-${i}`;
    const knockoutId = o => `${prefix}-knock-${o.id}`;
    const clip = (id, inner) => tag('g', {'clip-path': `url(#${id})`}, inner);
    const mask = (id, inner) => tag('g', {mask: `url(#${id})`}, inner);
    const rect = fill => tag('rect', {x: 0, y: 0, width: w, height: h, fill: color(fill)});
    const maskDef = (id, body) => tag('mask', {id, maskUnits: 'userSpaceOnUse', maskContentUnits: 'userSpaceOnUse', x: 0, y: 0, width: w, height: h}, body);
    const stage = s => o => o.effects.filter(e => EFFECTS[e.mode].stage === s);
    const ctx = (o, e) => ({
      object: o, effect: e, region: regId(e.region), scene, clip, rect, geometry, color,
      defId: (kind, key) => `${prefix}-${kind}-${o.id}-${key}-${e.index}`,
    });

    Object.entries(regions).forEach(([k, r]) => {
      if (!SHAPES[r.type]) throw new Error('Invalid region type: ' + r.type);
      defs.push(tag('clipPath', {id: regId(k), clipPathUnits: 'userSpaceOnUse'}, geometry(r, 'white')));
    });

    // Original shapes exist as reusable clip paths. Every material pass is
    // clipped by the shape — a mask can never turn a circle into a rectangle.
    objects.forEach(o => defs.push(tag('clipPath', {id: shapeId(o), clipPathUnits: 'userSpaceOnUse'}, geometry(o, 'white'))));

    objects.forEach(o => {
      o.effects.forEach((e, i) => { e.index = i; });
      const materials = stage('material')(o);
      // Visibility: intersection of all 'inside' regions, minus every cutout.
      const v = {permitted: rect('white'), removed: ''};
      for (const e of stage('visibility')(o)) EFFECTS[e.mode].visibility(v, ctx(o, e));
      defs.push(maskDef(visId(o), rect('black') + v.permitted + v.removed));

      // Remove ALL assigned material areas from base. The gaps in patterned
      // fills are thereby actually transparent rather than exposing base fill.
      let baseMask = rect('white');
      for (const e of materials) baseMask += clip(regId(e.region), rect('black'));
      defs.push(maskDef(matId(o), baseMask));

      // Later replacement materials win in their region, including the empty
      // cells of a pattern (rather than revealing an earlier material).
      for (const e of materials) {
        let body = rect('white');
        for (const later of materials.filter(m => m.index > e.index)) body += clip(regId(later.region), rect('black'));
        defs.push(maskDef(passId(o, e.index), body));
      }
      for (const e of materials) {
        const extra = EFFECTS[e.mode].defs?.(ctx(o, e));
        if (extra) defs.push(extra);
      }
      o._materials = materials;
    });

    // GLOBAL PASS: discover material effects with knockout=below, then
    // propagate their *actual affected areas* to all lower objects.
    // Each area includes source shape, source visibility and material priority.
    objects.forEach((lower, lowerIndex) => {
      let cutouts = '';
      objects.slice(lowerIndex + 1).forEach(upper => {
        upper._materials.forEach(e => {
          if (!EFFECTS[e.mode].knockout || e.knockout !== 'below') return;
          cutouts += mask(visId(upper), mask(passId(upper, e.index), clip(shapeId(upper), clip(regId(e.region), rect('black')))));
        });
      });
      if (cutouts) defs.push(maskDef(knockoutId(lower), rect('white') + cutouts));
      lower._knocked = !!cutouts;
    });

    const background = Array.isArray(scene.background) ? scene.background.map(b => geometry(b)).join('') : rect(typeof scene.background === 'string' ? scene.background : '#f2e8cf');
    output.push(background);

    objects.forEach(o => {
      // Base and material passes are evaluated INSIDE ONE OBJECT group.
      // Normal painter's order applies ONLY between completed objects.
      let contents = mask(matId(o), geometry(o));
      for (const e of o._materials) {
        const material = clip(regId(e.region), rect(EFFECTS[e.mode].paint(ctx(o, e))));
        contents += mask(passId(o, e.index), material);
      }
      contents = mask(visId(o), clip(shapeId(o), contents));
      // Decorations are drawn on top, clipped to the ORIGINAL source shape.
      for (const e of stage('decoration')(o)) contents += clip(shapeId(o), EFFECTS[e.mode].decorate(ctx(o, e)));
      if (o._knocked) contents = mask(knockoutId(o), contents);
      output.push(tag('g', {'data-object': o.id}, contents));
    });

    // The <defs> tag appears before scene artwork, and every ID is unique per
    // compiled instance so multiple interactive posters can share one document.
    return tag('svg', {
      xmlns: 'http://www.w3.org/2000/svg', viewBox: `0 0 ${w} ${h}`,
      width: w, height: h, role: 'img', 'aria-label': scene.label || 'Vector poster',
      preserveAspectRatio: 'xMidYMid meet',
    }, tag('defs', {}, defs.join('')) + output.join(''));
  }

  function render(scene, element) {
    if (!element) throw new Error('render(scene, element): missing mount element');
    element.innerHTML = compile(scene);
    return element.querySelector('svg');
  }

  function download(scene, filename = 'poster.svg') {
    const blob = new Blob([compile(scene)], {type: 'image/svg+xml;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // Builders: merge a registry entry's defaults under the caller's props.
  const lookup = (table, kind, name) => {
    if (!table[name]) throw new Error(`Unknown ${kind}: ${name}`);
    return table[name];
  };
  const shape = (type, props = {}) => ({type, ...lookup(SHAPES, 'shape', type).defaults, ...props});
  const pattern = (type, props = {}) => ({type, ...lookup(PATTERNS, 'pattern', type).defaults, ...props});
  const effect = (mode, region, props = {}) => ({region, mode, ...lookup(EFFECTS, 'effect', mode).defaults, ...props});

  const define = (table, kind, check) => (name, def) => {
    if (!name || !def || typeof def[check] !== 'function') throw new Error(`define${kind}(name, def): def.${check} must be a function`);
    table[name] = {label: name, defaults: {}, ...def};
    return name;
  };
  const defineEffect = (name, def) => {
    const hook = {visibility: 'visibility', material: 'paint', decoration: 'decorate'}[def?.stage];
    if (!name || !hook || typeof def[hook] !== 'function') throw new Error(`defineEffect(name, def): needs stage + matching hook`);
    EFFECTS[name] = {label: name, defaults: {}, ...def};
    return name;
  };

  root.PosterMask = Object.freeze({
    compile, render, download, validate: normalize, version: '1.3.0',
    expandRules, shape, pattern, effect,
    shapes: SHAPES, patterns: PATTERNS, effects: EFFECTS,
    list: () => ({shapes: Object.keys(SHAPES), patterns: Object.keys(PATTERNS), effects: Object.keys(EFFECTS)}),
    defineShape: define(SHAPES, 'Shape', 'render'),
    definePattern: define(PATTERNS, 'Pattern', 'render'),
    defineEffect,
    svg: Object.freeze({tag, num, esc}),
  });
})(window);

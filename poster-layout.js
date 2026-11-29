/**
 * PosterLayout 0.4 — canvas / frame / layout composition for PosterMask scenes.
 *
 * Works standalone with literal paints; palette references use PosterColor
 * from poster-framework.js. Otherwise independent: this file never builds or compiles
 * scenes, and it contains NO randomness or examples. Every value
 * comes from the caller; the same canvas always yields the same poster.
 *
 *   layout(canvas)            -> resolved canvas (plain data: boxes in px)
 *   compose(resolved, scenes) -> final SVG string
 *   scenes: array of SVG strings or (slotIndex) => SVG string
 *   Each embedded scene root has a zero-based data-slot attribute.
 *
 * FILE LAYOUT (top to bottom)
 *   1. CANVASES    — canvas background types            (solid, splitH, splitV)
 *   2. PLACEMENTS  — frame property: where it sits   (fullBleed, centered, asymmetric, offset)
 *   3. LAYOUTS     — frame property: how it arranges (single, editorial, stack, grid, minimal)
 *                    its scenes and editorial text
 *   4. LAYOUT KIT  — slot(), title(), subtitle(): building blocks for layouts
 *   5. CORE        — layout(), compose(), markup helpers (rarely changes)
 * Each entry: { label, defaults, build(params, ctx) }. Missing params fall
 * back to `defaults`. Lengths are fractions: placements of the canvas width,
 * layout padding/gaps of the frame width.
 * To add one, add an entry to its table below, or call
 * PosterLayout.defineCanvas / definePlacement / defineLayout from outside
 * (PosterLayout.kit exposes the layout kit for external layouts).
 *
 * MODEL (each level contains the next)
 *   canvas  the poster surface: size + background. Contains exactly one frame.
 *   frame   placement, background, border, scene border. Contains the layout;
 *           its contents are clipped to its bounds.
 *   layout  arranges scene slots and its text, in FRAME-LOCAL coordinates.
 *   scene   any SVG with a viewBox, cover-scaled and clipped into its slot
 *           (passed to compose, one per slot).
 *
 * CANVAS (input of layout)
 * {
 *   width: 800, height: 1000,
 *   palette: 'bauhaus' | {role: literalPaint}, // optional shared color selection
 *   background: {type: 'solid', color} | {type: 'splitH'|'splitV', colors: [a, b], at: .5},
 *   frame: {
 *     placement: {type: 'centered', margin: .1},
 *     background: '#hex' | null,
 *     border: {color, width} | null,        // around the frame
 *     sceneBorder: {color, width} | null,   // around every scene slot
 *     layout: {
 *       type: 'editorial', pad: .07, textHeight: .24, textPosition: 'bottom',
 *       text: {title, subtitle, caption, color: '#1f2422'},
 *     },
 *   },
 * }
 *
 * RESOLVED CANVAS (output of layout, input of compose) — same nesting, in px
 * {
 *   palette?, width, height, background: '#hex' | [{x,y,width,height,fill}],
 *   frame: {placement, x, y, width, height, background, border, sceneBorder,
 *     layout: {type,
 *       slots: [{x,y,width,height, align:'xMidYMid'}],
 *       text:  [{role, text, x, y, fontSize, fontWeight, letterSpacing, fill, anchor}]}}
 * }
 * Slots are boxes only: whatever a scene paints (including whether it has a
 * background) is the scene's own business.
 */
(function (root) {
  'use strict';

  /* ======================================================================
   * 1. CANVASES — the poster surface behind the frame.
   * build(params, {width, height}) -> '#color' | [{x, y, width, height, fill}]
   * ==================================================================== */
  const CANVASES = {
    /** One flat color.  params: color */
    solid: {
      label: 'Solid', defaults: {color: '#f2e8cf'},
      build: p => p.color,
    },
    /** Two bands stacked top/bottom.  params: colors [top, bottom], at = split height (0–1) */
    splitH: {
      label: 'Split horizontal', defaults: {colors: ['#f2e8cf', '#dcc9a3'], at: .5},
      build: ({colors: [a, b], at}, {width, height}) => [
        {x: 0, y: 0, width, height: height * at, fill: a},
        {x: 0, y: height * at, width, height: height * (1 - at), fill: b},
      ],
    },
    /** Two bands side by side.  params: colors [left, right], at = split width (0–1) */
    splitV: {
      label: 'Split vertical', defaults: {colors: ['#f2e8cf', '#dcc9a3'], at: .5},
      build: ({colors: [a, b], at}, {width, height}) => [
        {x: 0, y: 0, width: width * at, height, fill: a},
        {x: width * at, y: 0, width: width * (1 - at), height, fill: b},
      ],
    },
  };

  /* ======================================================================
   * 2. PLACEMENTS — where the frame sits on the canvas.
   * build(params, {width, height}) -> {x, y, width, height} in canvas units.
   * All lengths are fractions of the canvas WIDTH. A frame may extend past
   * the canvas; the canvas clips it.
   * ==================================================================== */
  const PLACEMENTS = {
    /** Frame covers the whole canvas. */
    fullBleed: {
      label: 'Full bleed', defaults: {},
      build: (p, {width, height}) => ({x: 0, y: 0, width, height}),
    },
    /** Same margin on all four sides.  params: margin */
    centered: {
      label: 'Centered', defaults: {margin: .1},
      build: ({margin}, {width, height}) => {
        const m = width * margin;
        return {x: m, y: m, width: width - 2 * m, height: height - 2 * m};
      },
    },
    /** Independent margin per side (typically a deeper bottom).  params: top, right, bottom, left */
    asymmetric: {
      label: 'Asymmetric', defaults: {top: .07, right: .07, bottom: .18, left: .07},
      build: ({top, right, bottom, left}, {width, height}) => ({
        x: width * left, y: width * top,
        width: width * (1 - left - right), height: height - width * (top + bottom),
      }),
    },
    /**
     * A smaller frame pushed into one corner.
     * params: width, height (fractions of canvas width/height),
     *         corner 'top-left'|'top-right'|'bottom-left'|'bottom-right',
     *         inset = distance from the edges, bleed = how far it runs off the side edge
     */
    offset: {
      label: 'Offset', defaults: {width: .7, height: .6, corner: 'top-right', inset: .08, bleed: 0},
      build: (p, {width, height}) => {
        const w = width * p.width, h = height * p.height, inset = width * p.inset, bleed = width * p.bleed;
        const right = p.corner.endsWith('right'), bottom = p.corner.startsWith('bottom');
        return {x: right ? width - w + bleed : inset - bleed, y: bottom ? height - h - inset : inset, width: w, height: h};
      },
    },
  };

  /* ======================================================================
   * 3. LAYOUTS — how the frame arranges its scenes and text.
   * build(params, {width, height, text, ink}) -> {slots: [slot], text: [textItem]}
   * width/height are the FRAME size and every result is frame-local.
   * Lengths (pad, gap, size) are fractions of the frame WIDTH.
   * The number of slots is the number of scenes the layout needs.
   * Use the LAYOUT KIT (section 4) for slots and type.
   * ==================================================================== */
  const LAYOUTS = {
    /**
     * One scene filling the frame.                                   1 scene
     * params: pad = margin around the scene
     */
    single: {
      label: 'Single scene', defaults: {pad: 0},
      build: ({pad}, {width, height}) => {
        const p = width * pad;
        return {slots: [slot(p, p, width - 2 * p, height - 2 * p)], text: []};
      },
    },
    /**
     * Scene plus a title/subtitle block, magazine-cover style.        1 scene
     * params: pad, textHeight = share of frame height for text,
     *         textPosition 'top'|'bottom', titleWidth = max title width (share of inner width)
     */
    editorial: {
      label: 'Editorial', defaults: {pad: .07, textHeight: .24, textPosition: 'bottom', titleWidth: .85},
      build: ({pad, textHeight, textPosition, titleWidth}, {width, height, text, ink}) => {
        const p = width * pad, innerW = width - 2 * p;
        const textH = height * textHeight, sceneH = height - 2 * p - textH;
        const top = textPosition === 'top';
        const ty = top ? p : p + sceneH + textH * .18;
        const t = title(text.title, p, ty, innerW * titleWidth, textH * .5, ink);
        const s = subtitle(text.subtitle, p, t.y + t.fontSize * .35, innerW * .9, t.fontSize * .32, ink);
        return {slots: [slot(p, top ? p + textH : p, innerW, sceneH)], text: [t, s]};
      },
    },
    /**
     * Scenes stacked vertically, one per weight.             weights.length scenes
     * params: pad, gap, weights = relative heights (e.g. [2, 1]),
     *         caption = show text.caption under the stack
     */
    stack: {
      label: 'Stacked scenes', defaults: {pad: 0, gap: 0, weights: [1, 1], caption: false},
      build: ({pad, gap, weights, caption}, {width, height, text, ink}) => {
        const p = width * pad, g = width * gap, n = weights.length;
        const withCaption = caption && text.caption;
        const capH = withCaption ? height * .09 : 0;
        const innerW = width - 2 * p, avail = height - 2 * p - capH - g * (n - 1);
        const total = weights.reduce((a, b) => a + b, 0);
        let y = p;
        const slots = weights.map(wt => {
          const h = avail * wt / total, s = slot(p, y, innerW, h);
          y += h + g;
          return s;
        });
        const txt = withCaption ? [subtitle(text.caption, p, height - p - capH * .75, innerW * .8, capH * .45, ink)] : [];
        return {slots, text: txt};
      },
    },
    /**
     * Equal cells, filled row by row.                          cols × rows scenes
     * params: pad, gap, cols, rows
     */
    grid: {
      label: 'Grid', defaults: {pad: 0, gap: 0, cols: 2, rows: 2},
      build: ({pad, gap, cols, rows}, {width, height}) => {
        const p = width * pad, g = width * gap;
        const cw = (width - 2 * p - g * (cols - 1)) / cols, ch = (height - 2 * p - g * (rows - 1)) / rows;
        const slots = [];
        for (let r = 0; r < rows; r++)
          for (let c = 0; c < cols; c++) slots.push(slot(p + c * (cw + g), p + r * (ch + g), cw, ch));
        return {slots, text: []};
      },
    },
    /**
     * One small scene floating in empty space.                        1 scene
     * params: size = scene width, aspect = height/width, cx, cy = scene center
     *         (fractions of frame width/height), pad = caption margin, caption
     */
    minimal: {
      label: 'Minimal', defaults: {pad: .08, size: .4, aspect: 1.25, cx: 1 / 2, cy: 2 / 5, caption: false},
      build: ({pad, size, aspect, cx, cy, caption}, {width, height, text, ink}) => {
        const w = width * size, h = w * aspect, p = width * pad;
        const txt = caption && text.caption ? [subtitle(text.caption, p, height - p - width * .03, width * .5, width * .022, ink)] : [];
        return {slots: [slot(width * cx - w / 2, height * cy - h / 2, w, h)], text: txt};
      },
    },
  };

  /* ======================================================================
   * 4. LAYOUT KIT — building blocks for layout build() functions.
   * ==================================================================== */

  /** A scene box. extra: {align}. */
  function slot(x, y, width, height, extra) {
    return {x, y, width, height, align: 'xMidYMid', ...extra};
  }

  /** Bold title whose top edge sits at y, shrunk to fit maxWidth (never above maxSize). */
  function title(str, x, y, maxWidth, maxSize, ink, anchor = 'start') {
    const fontSize = fitSize(str, maxWidth, maxSize, .66, -.02);
    return {role: 'title', text: str, x, y: y + fontSize * .8, fontSize, fontWeight: 900, letterSpacing: -.02 * fontSize, fill: ink, anchor};
  }

  /** Uppercase, widely tracked subtitle/caption whose top edge sits at y. */
  function subtitle(str, x, y, maxWidth, maxSize, ink, anchor = 'start') {
    const fontSize = fitSize(str, maxWidth, maxSize, .62, .3);
    return {role: 'subtitle', text: str.toUpperCase(), x, y: y + fontSize * .8, fontSize, fontWeight: 500, letterSpacing: .3 * fontSize, fill: ink, anchor};
  }

  /** Largest font size (<= maxSize) for which str fits maxWidth; `em` = approx. advance per char. */
  function fitSize(str, maxWidth, maxSize, em = .64, tracking = 0) {
    return Math.min(maxSize, maxWidth / Math.max(1, String(str).length * (em + tracking)));
  }

  /* ======================================================================
   * 5. CORE
   * ==================================================================== */
  const FONT = "'Helvetica Neue', Helvetica, Arial, sans-serif";

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function tag(name, attrs = {}, inner = null) {
    const r2 = v => Math.round(v * 100) / 100;
    return '<' + name +
      Object.entries(attrs).map(([k, v]) => v == null ? '' : ` ${k}="${esc(typeof v === 'number' ? r2(v) : v)}"`).join('') +
      (inner === null ? '/>' : '>' + inner + '</' + name + '>');
  }

  const entry = (table, kind, type) => {
    if (!table[type]) throw new Error(`Unknown ${kind}: ${type}`);
    return table[type];
  };
  const run = (table, kind, spec, ctx) => {
    const def = entry(table, kind, spec.type);
    return def.build({...def.defaults, ...spec}, ctx);
  };

  function layout(canvas = {}) {
    const width = canvas.width || 800, height = canvas.height || 1000;
    const frame = canvas.frame || {};
    const placement = frame.placement || {type: 'fullBleed'};
    const {text: words, ...arrangement} = {type: 'single', ...frame.layout};
    const {color: ink, ...text} = {title: '', subtitle: '', caption: '', color: '#1f2422', ...words};
    const box = run(PLACEMENTS, 'placement', placement, {width, height});
    return {
      ...(canvas.palette !== undefined ? {palette: canvas.palette} : {}),
      width, height, background: run(CANVASES, 'canvas', canvas.background || {type: 'solid'}, {width, height}),
      frame: {
        placement: placement.type, ...box, background: frame.background || null, border: frame.border || null,
        sceneBorder: frame.sceneBorder || null,
        layout: {type: arrangement.type, ...run(LAYOUTS, 'layout', arrangement, {width: box.width, height: box.height, text, ink})},
      },
    };
  }

  // Place one compiled scene SVG into a slot: the scene keeps its own viewBox
  // (local coordinates, top-left origin) and is uniformly scaled to COVER the
  // slot, then clipped to it. Nothing inside the scene is rewritten.
  function embed(sceneSVG, slot, index) {
    const open = String(sceneSVG).match(/<svg\b[^>]*>/);
    if (!open) throw new Error('compose: scene is not an <svg> string');
    const viewBox = open[0].match(/viewBox="([^"]+)"/)?.[1];
    if (!viewBox) throw new Error('compose: scene <svg> needs a viewBox');
    const inner = sceneSVG.slice(open.index + open[0].length, sceneSVG.lastIndexOf('</svg>'));
    return tag('svg', {
      x: slot.x, y: slot.y, width: slot.width, height: slot.height, viewBox,
      preserveAspectRatio: `${slot.align || 'xMidYMid'} slice`, overflow: 'hidden', 'data-slot': index,
    }, inner);
  }

  // Border stroke drawn fully INSIDE a box, so it never spills onto neighbours.
  function inset(box, {color, width}, paint) {
    return tag('rect', {x: box.x + width / 2, y: box.y + width / 2, width: box.width - width, height: box.height - width,
      fill: 'none', stroke: paint(color), 'stroke-width': width});
  }

  function textSVG(t, paint) {
    return tag('text', {
      x: t.x, y: t.y, fill: paint(t.fill), 'font-family': FONT, 'font-size': t.fontSize, 'font-weight': t.fontWeight,
      'letter-spacing': t.letterSpacing, 'text-anchor': t.anchor, 'data-role': t.role,
    }, esc(t.text));
  }

  function compose(canvas, scenes, label = 'Poster') {
    const paint = value => {
      if (root.PosterColor) return root.PosterColor.resolve(value, canvas.palette);
      if (typeof value !== 'string' || !value.startsWith('$')) return value;
      throw new Error('Palette references require poster-framework.js');
    };
    const {frame} = canvas;
    const {slots, text} = frame.layout;
    const isSceneFactory = typeof scenes === 'function';
    if (!isSceneFactory && (!Array.isArray(scenes) || scenes.length < slots.length))
      throw new Error(`compose: layout needs ${slots.length} scene(s), got ${scenes?.length || 0}`);
    const sceneAt = isSceneFactory ? scenes : index => scenes[index];
    const {width: W, height: H} = canvas;
    const bg = Array.isArray(canvas.background)
      ? canvas.background.map(b => tag('rect', {x: b.x, y: b.y, width: b.width, height: b.height, fill: paint(b.fill)})).join('')
      : tag('rect', {x: 0, y: 0, width: W, height: H, fill: paint(canvas.background)});

    let body = frame.background ? tag('rect', {x: 0, y: 0, width: frame.width, height: frame.height, fill: paint(frame.background)}) : '';
    body += slots.map((s, i) => embed(sceneAt(i), s, i)).join('');
    if (frame.sceneBorder) body += slots.map(s => inset(s, frame.sceneBorder, paint)).join('');
    body += text.map(t => textSVG(t, paint)).join('');
    if (frame.border) body += inset({x: 0, y: 0, width: frame.width, height: frame.height}, frame.border, paint);
    // The frame is its own viewport so its contents clip to its bounds.
    const frameSVG = tag('svg', {x: frame.x, y: frame.y, width: frame.width, height: frame.height, overflow: 'hidden', 'data-frame': frame.placement}, body);

    return tag('svg', {
      xmlns: 'http://www.w3.org/2000/svg', viewBox: `0 0 ${W} ${H}`, width: W, height: H,
      role: 'img', 'aria-label': label, preserveAspectRatio: 'xMidYMid meet',
    }, bg + frameSVG);
  }

  const define = table => (name, def) => {
    if (!name || typeof def?.build !== 'function') throw new Error('define(name, def): def.build must be a function');
    table[name] = {label: name, defaults: {}, ...def};
    return name;
  };

  root.PosterLayout = Object.freeze({
    layout, compose, version: '0.4.0',
    kit: Object.freeze({slot, title, subtitle, fitSize}),
    canvases: CANVASES, placements: PLACEMENTS, layouts: LAYOUTS,
    list: () => ({canvases: Object.keys(CANVASES), placements: Object.keys(PLACEMENTS), layouts: Object.keys(LAYOUTS)}),
    defineCanvas: define(CANVASES), definePlacement: define(PLACEMENTS), defineLayout: define(LAYOUTS),
  });
})(window);

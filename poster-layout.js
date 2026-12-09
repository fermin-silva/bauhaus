/**
 * PosterLayout 0.5 — canvas / frame / layout composition for PosterMask scenes.
 *
 * Works standalone with literal paints; palette references use PosterColor
 * from poster-framework.js. Otherwise independent: this file never builds or compiles
 * scenes, and it contains NO randomness or examples. Every value
 * comes from the caller; the same canvas always yields the same poster.
 * Most callers use the flat spec in poster.js, which builds this canvas.
 *
 *   layout(canvas)            -> resolved canvas (plain data: boxes in px)
 *   compose(resolved, scenes) -> final SVG string
 *   scenes: array of SVG strings or (slotIndex) => SVG string
 *   Each embedded scene root has a zero-based data-slot attribute.
 *
 * FILE LAYOUT (top to bottom)
 *   1. CANVASES    — canvas background types            (solid, split-h, split-v)
 *   2. LAYOUTS     — how the frame arranges its scenes and text (cells)
 *   3. LAYOUT KIT  — slot(), title(), subtitle(), sides(): building blocks for layouts
 *   4. CORE        — layout(), compose(), markup helpers (rarely changes)
 * Each entry: { label, defaults, build(params, ctx) }. Missing params fall
 * back to `defaults`. Lengths are fractions: the frame margin of the canvas
 * width, layout padding/gaps of the frame width.
 * To add one, add an entry to its table below, or call
 * PosterLayout.defineCanvas / defineLayout from outside
 * (PosterLayout.kit exposes the layout kit for external layouts).
 *
 * MODEL (each level contains the next)
 *   canvas  the poster surface: size + background. Contains exactly one frame.
 *   frame   margin, background, border, scene border. Contains the layout;
 *           its contents are clipped to its bounds.
 *   layout  arranges scene slots and its text, in FRAME-LOCAL coordinates.
 *   scene   any SVG with a viewBox, cover-scaled and clipped into its slot
 *           (passed to compose, one per slot).
 *
 * CANVAS (input of layout)
 * {
 *   width: 800, height: 1000,
 *   palette: 'bauhaus' | {role: literalPaint}, // optional shared color selection
 *   background: {type: 'solid', color} | {type: 'split-h'|'split-v', colors: [a, b], at: .5},
 *   frame: {
 *     margin: .1 | [top, right, bottom, left],  // canvas edge -> frame; negative bleeds
 *     background: '#hex' | null,
 *     border: {color, width} | null,        // around the frame
 *     sceneBorder: {color, width} | null,   // around every scene slot
 *     layout: {
 *       type: 'cells', padding: .07, gap: 0, cols: 1, rows: 1,
 *       textPosition: 'bottom', textHeight: .24,
 *       text: {title, subtitle, caption, color: '#1f2422'},
 *     },
 *   },
 * }
 *
 * RESOLVED CANVAS (output of layout, input of compose) — same nesting, in px
 * {
 *   palette?, width, height, background: '#hex' | [{x,y,width,height,fill}],
 *   frame: {margin, x, y, width, height, background, border, sceneBorder,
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
    'split-h': {
      label: 'Split horizontal', defaults: {colors: ['#f2e8cf', '#dcc9a3'], at: .5},
      build: ({colors: [a, b], at}, {width, height}) => [
        {x: 0, y: 0, width, height: height * at, fill: a},
        {x: 0, y: height * at, width, height: height * (1 - at), fill: b},
      ],
    },
    /** Two bands side by side.  params: colors [left, right], at = split width (0–1) */
    'split-v': {
      label: 'Split vertical', defaults: {colors: ['#f2e8cf', '#dcc9a3'], at: .5},
      build: ({colors: [a, b], at}, {width, height}) => [
        {x: 0, y: 0, width: width * at, height, fill: a},
        {x: width * at, y: 0, width: width * (1 - at), height, fill: b},
      ],
    },
  };

  /* ======================================================================
   * 2. LAYOUTS — how the frame arranges its scenes and text.
   * build(params, {width, height, text, ink}) -> {slots: [slot], text: [textItem]}
   * width/height are the FRAME size and every result is frame-local.
   * The number of slots is the number of scenes the layout needs.
   * Use the LAYOUT KIT (section 3) for slots and type.
   * ==================================================================== */
  const LAYOUTS = {
    /**
     * Equal cells (filled row by row) plus an optional text band and caption.
     * params: padding = number or [top, right, bottom, left], fractions of frame width
     *         gap = space between cells (fraction of frame width), cols, rows
     *         textPosition 'top'|'bottom'|'none', textHeight = share of frame height
     *         for the band, titleWidth = max title width (share of inner width)
     * The band appears when there is a title or subtitle; the caption is a small
     * line at the bottom of the padded area. 'none' hides all text.
     */
    cells: {
      label: 'Cells', defaults: {padding: 0, gap: 0, cols: 1, rows: 1, textPosition: 'bottom', textHeight: .24, titleWidth: .85},
      build: ({padding, gap, cols, rows, textPosition, textHeight, titleWidth}, {width, height, text, ink}) => {
        const [pt, pr, pb, pl] = sides(padding).map(v => v * width), g = width * gap;
        const innerW = width - pl - pr, shown = textPosition !== 'none';
        const band = shown && (text.title || text.subtitle), caption = shown && text.caption;
        const textH = band ? height * textHeight : 0, capH = caption ? height * .09 : 0;
        const cellsH = height - pt - pb - textH - capH, top = textPosition === 'top';
        const y0 = top ? pt + textH : pt;
        const cw = (innerW - g * (cols - 1)) / cols, ch = (cellsH - g * (rows - 1)) / rows;
        const slots = [], txt = [];
        for (let r = 0; r < rows; r++)
          for (let c = 0; c < cols; c++) slots.push(slot(pl + c * (cw + g), y0 + r * (ch + g), cw, ch));
        if (band) {
          const t = title(text.title, pl, top ? pt : pt + cellsH + textH * .18, innerW * titleWidth, textH * .5, ink);
          txt.push(t, subtitle(text.subtitle, pl, t.y + t.fontSize * .35, innerW * .9, t.fontSize * .32, ink));
        }
        if (caption) txt.push(subtitle(text.caption, pl, height - pb - capH * .75, innerW * .8, capH * .45, ink));
        return {slots, text: txt.filter(t => t.text)};
      },
    },
  };

  /* ======================================================================
   * 3. LAYOUT KIT — building blocks for layout build() functions.
   * ==================================================================== */

  /** A length given as one number or [top, right, bottom, left]. */
  function sides(v) {
    return Array.isArray(v) ? [0, 1, 2, 3].map(i => v[i] || 0) : [v, v, v, v];
  }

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
   * 4. CORE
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

  // Frame box from its margin (fractions of canvas width; negative bleeds).
  function place(margin, width, height) {
    const [top, right, bottom, left] = sides(margin);
    return {x: width * left, y: width * top, width: width * (1 - left - right), height: height - width * (top + bottom)};
  }

  function layout(canvas = {}) {
    const width = canvas.width || 800, height = canvas.height || 1000;
    const frame = canvas.frame || {};
    const {text: words, ...arrangement} = {type: 'cells', ...frame.layout};
    const {color: ink, ...text} = {title: '', subtitle: '', caption: '', color: '#1f2422', ...words};
    const margin = frame.margin || 0, box = place(margin, width, height);
    return {
      ...(canvas.palette !== undefined ? {palette: canvas.palette} : {}),
      width, height, background: run(CANVASES, 'canvas', canvas.background || {type: 'solid'}, {width, height}),
      frame: {
        margin, ...box, background: frame.background || null, border: frame.border || null,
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
    const frameSVG = tag('svg', {x: frame.x, y: frame.y, width: frame.width, height: frame.height, overflow: 'hidden'}, body);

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
    layout, compose, version: '0.5.0',
    kit: Object.freeze({slot, title, subtitle, fitSize, sides}),
    canvases: CANVASES, layouts: LAYOUTS,
    list: () => ({canvases: Object.keys(CANVASES), layouts: Object.keys(LAYOUTS)}),
    defineCanvas: define(CANVASES), defineLayout: define(LAYOUTS),
  });
})(window);

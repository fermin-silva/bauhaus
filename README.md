# PosterMask — agent development guide

> **Audience:** coding agents and maintainers extending or debugging the framework. This is a technical handoff, not a gallery walkthrough. Read this file and the header of `poster-framework.js` before modifying rendering behavior.
>
> **Every setting** (the poster spec, canvas, frame, layout, text, scene, rules, shapes, patterns, effects), with defaults and JSON samples, is listed in **[config.md](config.md)**.

## Mission and non-negotiable requirements

Build a small, dependency-free, declarative **SVG poster compositor** for geometric/Bauhaus-style graphics. The model consists of independent ordered shapes, reusable mask *regions*, and per-object region effects. This is **not** a CAD engine, path editor, image generator, or special algorithm for ordinary object-on-object overlaps.

1. **Original geometry is authoritative.** A rectangular region can never turn a circular object into a rectangle. With all effects set to `ignore`, the rendered object must be identical to the original shape.
2. **Effects are assigned per object.** The same region can cut out one object, pattern another, outline a third, and be ignored by a fourth.
3. **Ordinary object overlap uses SVG painter's order.** First `objects[]` entry is back, last is front. Compile each object's internal passes as a unit, then draw the objects in that order.
4. **Pattern gaps are genuinely transparent.** Do not silently insert an opaque cream/paper-color fill behind dots, grid lines, etc. A transparent pattern normally reveals lower objects.
5. **Knockout is explicit.** `knockout: 'below'` clears lower artwork objects in the affected source region, revealing the distinct canvas background. It must never be simulated by painting the current background color over existing objects.
6. **Separate runtime from examples.** `poster-framework.js`, `poster-layout.js` and `poster.js` must contain no examples, controls, or page-specific code. `index.html` owns the six demo scenes, UI, and CSS.
7. **No build system or third-party runtime dependencies.** A modern browser should load the three runtime files directly.

## Runtime files / ownership

| File | Responsibility | Agent edit guidance |
| --- | --- | --- |
| `poster-framework.js` | Public `PosterMask` and `PosterColor` APIs; scene validation; geometry markup; mask/clip/pattern compilation; knockout propagation; SVG export | Change for **reusable semantics** or fixes that affect all posters. Never insert examples here. |
| `poster-layout.js` | Public `PosterLayout` API: canvas backgrounds, frame margin, the `cells` layout, composition of scenes into a poster | Change for reusable composition behavior. |
| `poster.js` | Public `Poster` facade: one flat JSON spec, validation, `Poster.create` objects, `Poster.choices` for forms | Change for spec fields, defaults and validation. |
| `index.html` | Six example specs, 3×3 interaction controls, preview guides, z-order controls, export buttons | Change for **demo composition, UX, and examples**. Every control is a `poster.set(path, value)`; avoid rendering logic here. |
| `README.md` | This contract, developer orientation, and regression checklist | Keep updated with any new API or semantics. |

Development screenshots and sample SVGs may exist locally; they are **not** runtime dependencies. Ship only the runtime files (`poster-framework.js`, `poster-layout.js`, `poster.js`) plus this README and `config.md` in the release ZIP.

## Running / validating

Open `index.html` next to the runtime files in a modern browser. No installation necessary. If opening from disk is restricted, serve the folder:

```sh
python3 -m http.server 8000
# http://localhost:8000
```

Run `npm test` (Node `--test`, golden SVG snapshots in `test/snapshots/`; `npm run test:update` accepts intentional changes). Snapshots check markup, not pixels — verify visual changes in a browser too.

## Public API

### Posters — `Poster` (poster.js)

Most callers only need this. One JSON spec describes a whole poster; see [config.md](config.md) §0 for every field and default.

```js
const poster = Poster.create({palette: 'eames', frame: {margin: .08, fill: true},
  text: {title: 'ORBIT'}, scene: {background: '$paper', objects, regions, rules: {disc: {A: 'dots'}}}});
poster.set('frame.cols', 2);           // write by path
poster.svg;                            // SVG string
poster.errors;                         // [{path, message}]
Poster.render(spec); Poster.validate(spec); Poster.defaults(); Poster.choices;
```

### Scenes — `PosterMask` (poster-framework.js)

The script is a non-module IIFE exposing `window.PosterMask`:

```js
PosterMask.compile(scene)                 // -> complete standalone SVG XML string
PosterMask.render(scene, mountElement)    // -> generated <svg> element; replaces mount.innerHTML
PosterMask.download(scene, 'poster.svg')  // browser-side download
PosterMask.validate(scene)                // -> normalized OBJECT ARRAY, not true/false
PosterMask.expandRules(scene)             // -> scene with `rules` turned into effects
PosterMask.version                        // '1.3.0'

// Builders: registry defaults merged under your props
PosterMask.shape('circle', {cx: 100, cy: 100, r: 80, fill: '#c00'})
PosterMask.pattern('dots', {spacing: 14})
PosterMask.effect('pattern', 'A', {pattern: 'dots', knockout: 'below'})

// Registries ({label, defaults, ...hooks} per name) and their names
PosterMask.shapes / .patterns / .effects
PosterMask.list()                         // -> {shapes:[...], patterns:[...], effects:[...]}

// Extension
PosterMask.defineShape('star', {defaults, render(item, common)})
PosterMask.definePattern('cross', {defaults, render({spacing, stroke, r, color, p})})
PosterMask.defineEffect('x', {stage: 'visibility'|'material'|'decoration', visibility|paint|decorate})
PosterMask.svg.{tag, num, esc}            // markup helpers for custom definitions
```

`poster-framework.js` is laid out top to bottom as **COLORS → SHAPES → PATTERNS → EFFECTS (cutout algorithms) → CORE**. Add built-ins by adding an entry to the relevant table; the core below should rarely change. See the comment above each table for the hook contract.

A `compile()` call generates unique definition IDs for that SVG instance. Do **not** compare SVG output byte-for-byte across independent compilations unless IDs are normalized.

### Shared palettes — `PosterColor`

`poster-framework.js` also exposes `window.PosterColor`. It owns reusable color presets and resolves `$role` references before rendering. The seven roles are `paper`, `ink`, `primary`, `secondary`, `tertiary`, `accent`, and `accent2`. Literal SVG paints still work without a palette.

```js
PosterColor.roles                       // ordered role names (also the swatch order)
PosterColor.palettes                    // {name: {label, colors}}
PosterColor.resolve('$primary', 'bauhaus') // '#C8302A'
PosterColor.resolve('$custom', {custom: '#123456'}) // '#123456'
PosterColor.resolve('none', 'bauhaus')    // 'none' (literals pass through)

const palette = 'leCorbusier';
const canvas = PosterLayout.layout({
  palette,
  background: {type: 'solid', color: '$paper'},
  frame: {layout: {padding: .07, text: {title: 'FORM', color: '$ink'}}},
});
const scene = {
  palette,
  background: '$paper',
  objects: [{id: 'disc', type: 'circle', cx: 160, cy: 180, r: 125, fill: '$primary'}],
};
const svg = PosterLayout.compose(canvas, () => PosterMask.compile(scene));
```

`PosterColor.resolve(color, palette)` is a pure lookup returning one paint value, with no schema traversal or mutation. The palette argument accepts a preset name or custom `{role: literalPaint}` map; custom maps can define their own roles. Unknown roles throw a clear error, and role aliases are not supported. Literal paints and `null` pass through unchanged.

Renderers call it internally when writing SVG paints: `PosterMask` uses `scene.palette` for shape fills/strokes, background shapes, patterns and effects; `PosterLayout.compose` uses `canvas.palette` for canvas/frame backgrounds, text and borders. `layout` carries the palette through to composition. No caller SVG hooks or data preprocessing are needed. Words, IDs and paths are never inspected. Exported SVGs contain concrete paints and have no palette CSS dependency.

`PosterLayout` works standalone with literal paints; load `poster-framework.js` as well to use `$role` references. Custom scene effect hooks can use `ctx.color(value)` to resolve a paint against the scene palette. `validate` normalizes scene structure and leaves color values intact; paints are resolved at rendering time.

Built-ins: `bauhaus`, `leCorbusier`, `frankLloydWright`, `eames`, `warm`, `neutral`, `coastal`, `botanical`. The three designer presets use the seven listed colors from Hue Atlas: [Bauhaus](https://hueatlas.com/color-palettes/bauhaus-color-palette/), [Le Corbusier](https://hueatlas.com/color-palettes/le-corbusier-color-palette/), [Frank Lloyd Wright](https://hueatlas.com/color-palettes/frank-lloyd-wright-color-palette/). Role assignments are framework choices; Eames uses the seven colors supplied by the user; the remaining presets are original combinations.

The demo has one palette selector above the gallery, with seven named swatches beside it. Changing it recolors all six previews, object markers, and subsequent exports without resetting effects, spacing, stack order, or frame choices. Per-poster Reset retains the shared palette.

### Scene schema (current implemented contract)

```js
const scene = {
  width: 360,
  height: 440,
  label: 'Example poster',
  background: '#f2e8cf', // OR array of shape objects, rendered behind all objects

  regions: {               // reusable shapes; a region is not itself a visible layer
    A: {type: 'rect', x: 40, y: 80, width: 180, height: 150},
    B: {type: 'rect', x: 110, y: 70, width: 160, height: 200},
    C: {type: 'rect', x: 170, y: 130, width: 130, height: 170},
  },
  patterns: {
    dots: {type: 'dots', spacing: 18, radius: 4},
    grid: {type: 'grid', spacing: 20, strokeWidth: 2},
  },
  objects: [
    {
      id: 'disc', type: 'circle', cx: 160, cy: 180, r: 125,
      fill: '#c84638',
      effects: [
        {region: 'A', mode: 'pattern', pattern: 'dots', knockout: 'none'},
        {region: 'B', mode: 'cutout'},
        {region: 'C', mode: 'outline', color: '#ffffff', width: 4},
      ],
    },
    {id: 'bar', type: 'rect', x: 115, y: 70, width: 190, height: 250,
      fill: '#285c88', effects: [{region: 'A', mode: 'inside'}]},
  ],
};

const svg = PosterMask.compile(scene);
PosterMask.render(scene, document.querySelector('#poster'));
```

### Supported shape types

`rect`, `circle`, `ellipse`, `polygon` (`points` string), `path` (`d` string), `text` (text content, x/y, font settings). Some optional appearance properties: `fill`, `opacity`, `stroke`, `strokeWidth`. Text placement depends on installed fonts. Shape and region types are checked; numeric values are generally coerced with defaults, **not rigorously bounds-validated**.

### Supported effects

| Mode | Behavior |
| --- | --- |
| `ignore` | Omitted during normalization; original shape untouched by that rule |
| `cutout` | Subtract region from target's visible alpha |
| `inside` | Keep only portion inside region; multiple `inside` effects intersect |
| `pattern` | Replace target material within region using named SVG pattern; gaps remain transparent |
| `fill` | Replace target material within region with a solid color |
| `outline` | Draw region's boundary clipped to the **original** target geometry |

Pattern types: `dots`, `grid`, `stripes`, `horizontal`, `checker`, `rings`. Pattern replacement supports `knockout: 'none' | 'below'` (only `'below'` activates propagation). The demonstration UI calls `horizontal` **Lines** and `fill` **Recolor**. Rule values such as `dots` are **not** effect modes: `scene.rules` translates them into `{mode:'pattern', pattern:'dots'}` (see `ruleToEffect` / `expandRules`).

## Composition layer — `poster-layout.js`

Full parameter reference with JSON samples: [config.md](config.md).

`window.PosterLayout` is independent of `PosterMask` (palette references use the separate `PosterColor` API): it never builds or compiles scenes. Like the scene framework, it is **deterministic and contains no randomness or examples**: every value comes from the caller.

- **`layout(canvas)`** resolves a canvas into plain data. The config nests the way the poster does: the **canvas** (size, background) contains exactly one **frame** (margin, background, border, scene border), which contains its **layout** (type and params), which contains its **text** (`{title, subtitle, caption, color}`). The result has the same nesting with px boxes: scene `slots` and positioned `text` in frame-local coordinates. See the CANVAS block at the top of `poster-layout.js`.
- **`compose(resolvedCanvas, scenes, label)`** accepts an array of compiled SVG strings or a function called once per slot with its zero-based index. Return a fresh compilation for each slot to keep SVG IDs unique. Each scene becomes a clipped nested `<svg>` scaled to cover its slot. Its root exposes `data-slot` with the zero-based index, which preview controls can use to attach overlays.

Registries (`{label, defaults, build(params, ctx)}`): `canvases` (solid, split-h, split-v) and `layouts` (cells: padding, gap, cols × rows, text band, caption). The frame's `margin` is a number or `[top, right, bottom, left]`. Add entries with `defineCanvas/defineLayout`; custom layouts can use `PosterLayout.kit.{slot, title, subtitle, fitSize, sides}`. Slots are plain boxes; scenes are always opaque. Only the frame can be transparent (`background: null`). Only one frame per canvas is supported.

In `index.html`, each example is one poster spec and each card holds `Poster.create(spec)`; `Poster` splits the spec into a canvas and scenes and passes a scene compiler callback to `compose`. Full-poster snapshots live in `test/snapshots/posters/`.

## Compilation pipeline — source map

Read the functions in `poster-framework.js` in this order:

1. `geometry(item, fill)` inside `compile` emits one SVG primitive and resolves fill and stroke against the scene palette.
2. `patternSVG(id, pattern, color)`: emits transparent `<pattern>` definitions; do **not** add an implicit background rectangle.
3. `normalize(scene)`: validates object IDs, shape types, referenced regions/patterns, and filters `ignore` effects. Returns a **new array of objects**.
4. `compile(scene)`: generates isolated IDs; reusable region and original-shape `clipPath`s; per-object visibility masks; base/material masks; pattern definitions; global lower-object knockout masks; then background and completed object groups.
5. `render(scene, element)`: compiles and injects SVG in mount element.
6. `download(scene, filename)`: compiles and downloads as `image/svg+xml`.

Inside `compile()`, important generated structures:

- `shapeId(object)`: clip to **original object geometry**. All fill and pattern passes are clipped to this.
- `regId(region)`: shared region clip.
- `visId(object)`: `inside` intersection minus all `cutout`s.
- `matId(object)`: removes assigned replacement regions from the base fill.
- `passId(object, index)`: masks earlier replacement passes under later material assignments. **Later material effect wins** even where a later pattern has empty cells.
- `knockoutId(lowerObject)`: clears lower objects under eligible higher-object pattern replacement regions.

Render the scene background **first** and outside all knockout-bearing object groups. Every object then emits its base and material passes, visibility mask, optional outlines, and optional lower-layer knockout mask within a single `<g data-object="...">`.

### Where to modify things

- New primitive: extend `SHAPES` and `geometry()`; test object and region use.
- New repeating pattern: extend `patternSVG()`, then add its demo choice/definition in `index.html` if desired.
- New effect mode: extend `MODES`, `normalize()` validation, pass assignment and rendering in `compile()`; explicitly define semantics with overlapping effects.
- New selective knockout behavior: modify knockout propagation in `compile()` **not** the scene background color; cover interactions with source visibility, z-order, and multiple mask regions.
- New poster: add a spec to `examples` in `index.html`. New control: bind it to `poster.set(path, value)`. New spec field: `poster.js` (defaults, validation, `toCanvas`). Never place examples in the framework.

## Interaction semantics / priorities

1. Object geometry limits **every** render pass (`object ∩ region`).
2. Visibility restriction: `intersection(all inside regions) − union(all cutout regions)`; an empty `inside` list imposes no inside restriction.
3. Base fill is suppressed wherever replacement material is assigned.
4. For overlapping material effects on **the same object**, last material assignment in `effects[]` wins. Each material pass is painted under one object's shared visibility clip.
5. Outlines are separate decorations clipped to original object shape; they are not recomputed Boolean boundaries of the remaining cutout.
6. **Different objects do not have bespoke overlap rules**: the browser paints them in `objects[]` order. Object groups keep their passes together.
7. `knockout:'below'` is a cross-object exception: after seeing the entire scene, the compiler propagates an eligible upper object's pattern region to all objects below it, leaving `background` unaffected.

### Known limitations / caveats (do not silently change)

- This is a **visual SVG compositor**, not a computational path Boolean engine. It does not output simplified geometric boundaries.
- Background is a special scene property (color or list of shapes), not a maskable object. A knockout reveals **that** background, including its separate color blocks.
- `knockout:'below'` clears the affected source **region**, not just individual sparse-pattern gaps. The source pattern is drawn afterward, exposing the background between pattern marks.
- The current knockout propagation accounts for source shape, source visibility, and replacement priority; it does **not** guarantee all combinations of multiple global knockouts and arbitrary decoration order are modeled as an independent scene graph. Add targeted regression cases before extending it.
- `inside` and `cutout` apply to object visibility globally; they are not sequentially ordered with material fills.
- The rendered SVG uses unique random ID prefixes, so stable identifiers are not guaranteed across rerenders.
- Only provide trusted scene data: color/path/markup and `innerHTML` use have not been security-reviewed for hostile arbitrary inputs. Do not market this as a safe untrusted SVG sanitizer.
- There is no `npm` package, TypeScript definitions, persisted interactive state, undo/redo, image import, or accessible visual editor.

## Agent regression checklist

**Run these checks before shipping changes to compilation:**

- [ ] **All-ignore invariant:** one red circle with three regions all `ignore` renders as a solid red circle, with no rectangular artifact.
- [ ] Rectangular regions overlap all three demo objects; changing one object's rule does not silently alter another's local rule.
- [ ] Pattern replacement is confined to `original shape ∩ region`; nothing appears outside the original shape.
- [ ] Dots/grid/stripes have genuinely transparent gaps. With knockout OFF, lower objects show through those gaps.
- [ ] With knockout ON, affected lower objects are cleared while the background remains intact (including two-color backgrounds).
- [ ] `cutout` removes alpha rather than painting a fake background color.
- [ ] Multiple `inside` effects combine by intersection; `cutout`s subtract from that result.
- [ ] Two replacement regions overlap: later assignment wins, including in a sparse pattern's empty cells.
- [ ] Changing `objects[]` order changes normal overlap predictably, without splitting an object's material passes across other objects.
- [ ] Changing spacing affects the pattern but does not rescale the underlying shape or mask region.
- [ ] Six demos render; each matrix changes its own poster; Reset, guides, order controls, and Export SVG work.
- [ ] Exported SVG contains no guide overlays, and opens in a regular browser.
- [ ] No example-specific data or UI code leaks into `poster-framework.js`; gallery still works without external dependencies.

## Suggested next development steps

Prioritize correctness over adding effects: introduce reproducible automated fixture tests for all-ignore, intersect/cutout, transparent materials, and knockout-on-lower-objects. Then consider an explicit intermediate representation for per-object material regions and cross-object knockouts, to make complex multi-mask combinations easier to inspect/debug. Update this README when semantics change.

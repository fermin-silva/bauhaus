# Configuration reference

This page lists every setting, where it lives and what values it accepts. The config nests the same way the poster does, so each level contains the next:

```
canvas            width, height, background
└─ frame          placement, background, border, sceneBorder
   └─ layout      type + params
      ├─ text     title, subtitle, caption, color
      └─ slots → scenes   (one compiled scene per slot)
```

Two renderers read these settings; both use the shared `PosterColor` API for palette references:

| Part | Read by | Entry point |
|---|---|---|
| canvas, with frame, layout and text inside | `poster-layout.js` | `PosterLayout.layout(canvas)` then `PosterLayout.compose(resolved, scenes)` |
| scene | `poster-framework.js` | `PosterMask.compile(scene)` returns an SVG string |

A poster is a canvas plus the scenes placed into its slots. Set the same `palette` on the canvas and each scene to share colors.

Every value comes from the caller, and nothing is random, so the same config always produces the same poster. Any parameter you leave out falls back to its registry entry's `defaults` (shown as *default* below). `PosterLayout.layout()` with no argument returns an 800×1000 solid canvas holding one full-bleed scene.

---

## Shared color configuration

`PosterColor` is included in `poster-framework.js`. Every documented paint field accepts a literal SVG paint or a `$role` reference. Choose one shared palette for the whole poster or gallery:

```js
const palette = 'frankLloydWright';
const canvas = {
  palette,
  background: {type: 'splitH', colors: ['$paper', '$accent2']},
  frame: {background: null, border: {color: '$ink', width: 4},
    layout: {type: 'editorial', text: {title: 'FORM', color: '$ink'}}},
};
const scene = {
  palette,
  background: '$paper',
  objects: [{id: 'disc', type: 'circle', cx: 160, cy: 180, r: 125, fill: '$primary'}],
};
// PosterLayout.layout(canvas); PosterMask.compile(scene);
```

| Role | Intended use |
|---|---|
| `paper` | Background surfaces and light outlines |
| `ink` | Text, borders, dark shapes |
| `primary` | Dominant graphic color |
| `secondary` | Second graphic color |
| `tertiary` | Third graphic color |
| `accent` | Recolor effects and small details |
| `accent2` | Alternate surfaces and additional details |

`PosterColor.palettes` contains `bauhaus`, `leCorbusier`, `frankLloydWright`, `eames`, `warm`, `neutral`, `coastal`, and `botanical`, each with `{label, colors}`. `PosterColor.roles` gives the display order. The designer colors come from Hue Atlas ([Bauhaus](https://hueatlas.com/color-palettes/bauhaus-color-palette/), [Le Corbusier](https://hueatlas.com/color-palettes/le-corbusier-color-palette/), [Frank Lloyd Wright](https://hueatlas.com/color-palettes/frank-lloyd-wright-color-palette/)); their assignment to roles is specific to this framework. Eames uses the seven colors supplied by the user; the remaining combinations are original presets.

`PosterColor.resolve(color, palette)` returns a single literal paint, e.g. `PosterColor.resolve('$primary', 'bauhaus')` returns `'#C8302A'`. Pass a preset name or custom `{role: literalPaint}` map; custom maps can use additional role names. Literal colors, SVG paint keywords, and `null` pass through unchanged. Missing roles throw a clear error. Role values must be literal SVG paints, not aliases.

Set `scene.palette` for `PosterMask` and `canvas.palette` for `PosterLayout`. The renderers resolve color attributes internally when producing SVG; callers do not preprocess scene/canvas objects or hook into SVG code. `layout` preserves the palette for `compose`. No input data is mutated, and text content, IDs and geometry are not inspected. `validate` normalizes scene structure without replacing paints. Colors omitted from a configuration keep the existing registry defaults. Exported SVGs use concrete colors.

`PosterLayout` supports literal paints on its own; palette references require loading `poster-framework.js`, which provides `PosterColor`.

In the demo, the top selector controls all posters and their exports, with the seven swatches beside it. Palette changes preserve each poster's current controls; Reset applies only to that poster.

---

## 1. Canvas (input to `PosterLayout.layout`)

```json
{
  "width": 800,
  "height": 1000,
  "background": { "type": "splitH", "colors": ["#f3ebd7", "#1e3431"], "at": 0.62 },
  "frame": {
    "placement": { "type": "centered", "margin": 0.1 },
    "background": "#f4ead7",
    "border": { "color": "#1f2422", "width": 5 },
    "sceneBorder": null,
    "layout": {
      "type": "editorial", "pad": 0.07, "textHeight": 0.24, "textPosition": "bottom", "titleWidth": 0.85,
      "text": { "title": "KOLLISION", "subtitle": "Primärformen", "caption": "Bauhaus · Weimar · 1923", "color": "#1f2422" }
    }
  }
}
```

| Key | Type | Default |
|---|---|---|
| `width`, `height` | px | 800, 1000 |
| `background` | `{type, ...}` | `{type: "solid"}` |
| `frame` | object (§2) | full-bleed frame with a `single` layout |

### Canvas background types (registry `PosterLayout.canvases`)

| `type` | Params (*default*) | Result |
|---|---|---|
| `solid` | `color` (*`#f2e8cf`*) | One flat colour |
| `splitH` | `colors: [top, bottom]` (*`["#f2e8cf", "#dcc9a3"]`*), `at` (*0.5*): split height, 0–1 | Two bands, top and bottom |
| `splitV` | `colors: [left, right]` (*same*), `at` (*0.5*): split width, 0–1 | Two bands, left and right |

You can add more with `PosterLayout.defineCanvas(name, {label, defaults, build(params, {width, height})})`. `build` returns either a colour or a list of rects `[{x, y, width, height, fill}]`.

---

## 2. Frame (`canvas.frame`)

The frame is a box on the canvas, and its contents are clipped to it. There is exactly one per canvas.

```json
{
  "placement": { "type": "offset", "width": 0.7, "height": 0.6, "corner": "top-right", "inset": 0.08, "bleed": 0.05 },
  "background": null,
  "border": { "color": "#1f2422", "width": 5 },
  "sceneBorder": { "color": "#1f2422", "width": 3 },
  "layout": { "type": "single", "pad": 0 }
}
```

| Key | Type | Default | Meaning |
|---|---|---|---|
| `placement` | `{type, ...}` | `{type: "fullBleed"}` | Where the frame sits on the canvas |
| `background` | colour or `null` | `null` | Frame fill. `null` is transparent and lets the canvas show through. **This is the only transparency in the system.** |
| `border` | `{color, width}` or `null` | `null` | Stroke drawn inside the frame edge |
| `sceneBorder` | `{color, width}` or `null` | `null` | Stroke drawn inside every scene slot |
| `layout` | `{type, ..., text}` | `{type: "single"}` | How scenes and text are arranged (§3) |

### Placements (registry `PosterLayout.placements`)

All lengths are fractions of the **canvas width**. A frame may run past the canvas edge, and the canvas clips it.

| `type` | Params (*default*) |
|---|---|
| `fullBleed` | none. The frame is the whole canvas. |
| `centered` | `margin` (*0.1*): the same margin on all sides |
| `asymmetric` | `top` (*0.07*), `right` (*0.07*), `bottom` (*0.18*), `left` (*0.07*) |
| `offset` | `width` (*0.7*), `height` (*0.6*) as fractions of the canvas width/height; `corner`: `top-left`, `top-right` (*default*), `bottom-left` or `bottom-right`; `inset` (*0.08*): distance from the edges; `bleed` (*0*): how far it runs off the side |

You can add more with `PosterLayout.definePlacement(name, {label, defaults, build(params, {width, height}) → {x, y, width, height}})`.

---

## 3. Layout (`canvas.frame.layout`)

A layout works in **frame-local** coordinates, so it never knows where the frame sits on the canvas. It returns scene `slots` and positioned `text` items. The number of slots is the number of scenes the poster needs. Lengths are fractions of the **frame width**.

```json
{ "type": "stack", "pad": 0.04, "gap": 0.02, "weights": [2, 1], "caption": true,
  "text": { "caption": "Bauhaus · Dessau · 1926" } }
```

| `type` | Scenes | Params (*default*) | Text used |
|---|---|---|---|
| `single` | 1 | `pad` (*0*) | none |
| `editorial` | 1 | `pad` (*0.07*), `textHeight` (*0.24*): share of frame height, `textPosition`: `bottom` (*default*) or `top`, `titleWidth` (*0.85*) | title, subtitle |
| `stack` | `weights.length` | `pad` (*0*), `gap` (*0*), `weights` (*[1, 1]*): relative heights, `caption` (*false*) | caption, if `caption: true` |
| `grid` | `cols × rows` | `pad` (*0*), `gap` (*0*), `cols` (*2*), `rows` (*2*) | none |
| `minimal` | 1 | `size` (*0.4*): scene width, `aspect` (*1.25*): height ÷ width, `cx` (*0.5*), `cy` (*0.4*): scene centre as fractions of frame width/height, `pad` (*0.08*): caption margin, `caption` (*false*) | caption, if `caption: true` |

You can add more with `PosterLayout.defineLayout(name, {label, defaults, build(params, {width, height, text, ink}) → {slots, text}})`. `ctx.text` holds the words and `ctx.ink` holds `text.color`. The building blocks are in `PosterLayout.kit`: `slot`, `title`, `subtitle` and `fitSize`.

Placement and layout are independent, so any placement works with any layout.

### Text (`canvas.frame.layout.text`)

```json
{ "title": "KOLLISION", "subtitle": "Primärformen", "caption": "Bauhaus · Weimar · 1923", "color": "#1f2422" }
```

| Key | Default | Meaning |
|---|---|---|
| `title`, `subtitle`, `caption` | `""` | Words. Each layout uses only the fields listed in the table above. |
| `color` | `#1f2422` | Colour of all text |

Title and subtitle shrink to fit their space. Subtitles and captions are set in upper case.

---

## 4. Scene (input to `PosterMask.compile`)

A scene is self-contained artwork with its own viewBox. When composed, it is scaled to **cover** its slot and clipped to it. The layout never looks inside it. Scenes are always opaque.

```json
{
  "width": 360, "height": 450, "label": "Primary Collision",
  "background": [
    { "type": "rect", "x": 0, "y": 0, "width": 360, "height": 230, "fill": "#f0e5ca" },
    { "type": "rect", "x": 0, "y": 230, "width": 360, "height": 220, "fill": "#dab984" }
  ],
  "regions": {
    "A": { "type": "rect", "x": 43, "y": 115, "width": 170, "height": 185 },
    "B": { "type": "rect", "x": 112, "y": 64, "width": 165, "height": 249 }
  },
  "patterns": {
    "dots": { "type": "dots", "spacing": 18, "radius": 4 }
  },
  "objects": [
    { "id": "circle", "type": "circle", "cx": 132, "cy": 207, "r": 123, "fill": "#c84638",
      "effects": [
        { "region": "A", "mode": "pattern", "pattern": "dots", "knockout": "none" },
        { "region": "B", "mode": "cutout" }
      ] }
  ]
}
```

| Key | Type | Meaning |
|---|---|---|
| `width`, `height` | px | The viewBox. The examples use 360×450 (4:5). |
| `label` | string | Accessible name |
| `background` | colour or list of shapes | Painted first |
| `regions` | `{name: shape}` | Mask areas that effects refer to |
| `patterns` | `{name: {type, ...}}` | Pattern definitions that `pattern` effects refer to |
| `objects` | list of shapes plus `id` and `effects` | Painted in order: first is at the back, last at the front |

### Shapes (registry `PosterMask.shapes`)

Shapes are used for objects, regions and background layers. Every shape also accepts `fill`, `opacity`, `stroke` and `strokeWidth`.

| `type` | Params |
|---|---|
| `rect` | `x`, `y`, `width`, `height`, `rx` |
| `circle` | `cx`, `cy`, `r` |
| `ellipse` | `cx`, `cy`, `rx`, `ry` |
| `polygon` | `points` |
| `path` | `d` |
| `text` | `x`, `y`, `text`, `fontSize`, `fontFamily`, `fontWeight`, `letterSpacing`, `anchor`, `rotate` |

### Patterns (registry `PosterMask.patterns`)

Patterns are tiles with transparent gaps. A pattern is drawn in the object's `fill` unless the effect sets a `color`.

| `type` | Params (*default*) |
|---|---|
| `dots` | `spacing` (*18*), `radius` (*3.6*) |
| `grid`, `stripes`, `horizontal`, `rings` | `spacing` (*18*), `strokeWidth` (*2*) |
| `checker` | `spacing` (*18*) |

### Effects (registry `PosterMask.effects`): `{region, mode, ...}`

| `mode` | Params (*default*) | What happens inside the region |
|---|---|---|
| `ignore` | none | Nothing |
| `cutout` | none | The object is removed |
| `inside` | none | Only the part of the object inside the region is kept |
| `pattern` | `pattern` (*`dots`*), `color`, `knockout`: `none` (*default*) or `below` | The object is painted with the pattern. With `below`, the pattern's gaps also cut through lower objects. |
| `fill` | `color` (*`#f4db83`*) | The object is recoloured |
| `outline` | `color` (*`#fff`*), `width` (*3*) | The region's outline is drawn, clipped to the object |

You can add more with `PosterMask.defineShape`, `definePattern` and `defineEffect`. The builders `PosterMask.shape(type, props)`, `pattern(type, props)` and `effect(mode, region, props)` apply the defaults for you.

---

## 5. The `index.html` examples (demo only)

Each example is plain data that combines the parts above, plus a `rules` table that is shorthand for effects:

```json
{
  "name": "Primary Collision",
  "note": "Interlocking primitives",
  "canvas": {
    "width": 800, "height": 1000,
    "background": { "type": "solid", "color": "#f0e5ca" },
    "frame": {
      "placement": { "type": "fullBleed" }, "background": null, "border": null, "sceneBorder": null,
      "layout": { "type": "single", "pad": 0,
        "text": { "title": "KOLLISION", "subtitle": "Primärformen", "caption": "Bauhaus · Weimar · 1923", "color": "#1f2422" } }
    }
  },
  "scene": {
    "background": "…", "objects": ["…"], "regions": { "A": "…", "B": "…", "C": "…" },
    "rules": { "circle": { "A": "dots", "B": "ignore", "C": "cutout" } }
  }
}
```

- `rules[objectId][region]` is an effect mode (`ignore`, `cutout`, `inside`, `fill` or `outline`) or a pattern name. `buildScene(i)` turns it into `effects` and adds every pattern to `patterns`. The look of outline, recolour and patterns comes from the shared `style` block.
- The card controls edit a per-card copy of the example:
  - canvas background type
  - frame placement and layout
  - frame background, border and scene border toggles
  - the effect for each object and region
  - knockout (`below` vs `none`)
  - pattern spacing
  - object order
  - mask guides
- Each type dropdown restores the example's settings when you return to its original type. For other types the framework supplies defaults, and the demo chooses `$paper` and `$accent2` for canvas colors. A layout switch keeps the example's `text`.
- `buildPoster(i)` calls `layout(canvas)` and gives `compose` a callback that compiles a fresh scene for each slot.

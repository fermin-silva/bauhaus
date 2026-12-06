# Configuration reference

This page lists every setting, where it lives and what values it accepts. Most callers write one flat **poster spec** (§0) and hand it to `Poster.create(spec)` in `poster.js`. The sections after it describe the lower-level inputs that the facade builds for the two renderers, for custom code.

```
canvas  (palette, size, background)
└─ frame  (margin, fill, border)
   └─ padding
      ├─ text band   ← text
      └─ cells (cols × rows, with gap)   ← scene, one per cell
```

| Part | Read by | Entry point |
|---|---|---|
| the whole poster spec | `poster.js` | `Poster.create(spec)` or `Poster.render(spec)` |
| canvas, with frame, layout and text inside | `poster-layout.js` | `PosterLayout.layout(canvas)` then `PosterLayout.compose(resolved, scenes)` |
| scene | `poster-framework.js` | `PosterMask.compile(scene)` returns an SVG string |

Every value comes from the caller, and nothing is random, so the same config always produces the same poster.

---

## 0. Poster spec (input to `Poster.create`)

One JSON object, at most one level of nesting. Everything is optional except `scene`.

```js
Poster.create({
  palette: 'bauhaus',                       // color preset for the whole poster
  size: [800, 1000],                        // canvas in px
  background: 'split-h',                    // canvas surface: solid | split-h | split-v

  frame: {
    margin: .1,                             // canvas edge → frame
    padding: .07,                           // frame edge → contents
    gap: .03,                               // space between cells
    cols: 1, rows: 1,                       // scene cells; scene count = cols × rows
    fill: true,                             // frame fill
    border: true,                           // frame outline
    sceneBorder: false,                     // outline around each scene
  },

  text: {
    title: 'KOLLISION', subtitle: 'Primärformen', caption: 'Weimar · 1923',
    position: 'bottom',                     // top | bottom | none
    height: .24,                            // share of frame height for the band
  },

  scene: {                                  // the artwork: plain data, see §4
    background: [ /* shapes */ ],
    objects:    [ /* shapes with id and name; first is back, last is front */ ],
    regions:    { /* A, B, C: shapes */ },
    rules:      {circle: {A: 'dots', B: 'cutout'}},   // what each region does to each object
    spacing:    18,                         // pattern spacing
    knockout:   false,                      // patterns also cut lower objects
  },
})
```

- **Colors are never set directly.** The `palette` assigns them and every part picks a role (paper, ink, …). Changing the palette recolors the whole poster.
- **Only the canvas has a pixel size.** Scenes are drawn in a fixed 360×450 unit space; each is scaled to cover its cell and clipped.
- **Lengths are fractions.** `margin`, `padding` and `gap` are fractions of the width; `text.height` is a share of the frame height.
- **One word, one meaning.** The canvas surface is `background`; the frame's fill is `frame.fill`; a scene's `background` is its own artwork layer.

### Defaults

| Field | Default |
|---|---|
| `palette` | `'bauhaus'` |
| `size` | `[800, 1000]` |
| `background` | `'solid'` (paper). `split-h` and `split-v` use paper and accent2, split at `at: .5`. |
| `frame.margin`, `padding`, `gap` | `0` |
| `frame.cols`, `rows` | `1`, `1` |
| `frame.fill` | `false`. When `true`: paper. |
| `frame.border` | `false`. When `true`: ink, width 5. |
| `frame.sceneBorder` | `false`. When `true`: ink, width 3. |
| `text.title`, `subtitle`, `caption` | empty (nothing is drawn) |
| `text.position` | `'bottom'` |
| `text.height` | `.24` |
| text color | ink |
| `scene.rules` | `{}`: every region is `ignore` for every object |
| `scene.spacing` | `18` |
| `scene.knockout` | `false` |

`Poster.defaults()` returns this table as a spec (without the scene).

### Field reference

| Field | Type | Meaning |
|---|---|---|
| `palette` | preset name or `{role: paint}` | Applied to canvas, frame, text and scene. |
| `size` | `[w, h]` px | Canvas size. |
| `background` | `'solid'`, `'split-h'`, `'split-v'`, or `{type, colors, at}` | Canvas surface. `colors` lists palette role names (one for `solid`, two for splits), never hex values; `at` is the split point, 0–1. |
| `frame.margin` | number or `[top, right, bottom, left]` | Canvas edge → frame, as a fraction of canvas width. Negative values bleed off the edge. |
| `frame.padding` | number or `[top, right, bottom, left]` | Frame edge → contents, as a fraction of frame width. |
| `frame.gap` | number | Space between cells, as a fraction of frame width. |
| `frame.cols`, `frame.rows` | positive integers | Equal scene cells, filled row by row. |
| `frame.fill`, `border`, `sceneBorder` | boolean | Toggles; colors and widths come from the defaults above. |
| `text.title`, `subtitle`, `caption` | strings | The words. |
| `text.position` | `'top'`, `'bottom'`, `'none'` | Where the band goes. `'none'` hides all text, caption included. |
| `text.height` | number, 0–1 | Share of the frame height the band takes. |
| `scene` | object, or array of `cols × rows` objects | One scene repeats in every cell; an array fills the cells in order. See §4. |

**Text band and caption.** The band appears at `position` when there is a title or subtitle and takes `text.height` of the frame height; the cells fill the rest. The caption is a small upper-case line at the bottom of the padded area; it takes 9% of the frame height away from the cells. Text that shouldn't show is left empty.

**Margin presets.** `Poster.choices.margin` lists named values for a dropdown: Full bleed (`0`), Centered (`.08`), Deep bottom (`[.07, .07, .2, .07]`) and Corner (`[.08, -.06, .37, .34]`).

### The `Poster` object

```js
const poster = Poster.create(spec);            // deep-clones the spec

poster.set('scene.rules.circle.A', 'dots');    // write by dotted path; returns the poster
poster.svg                                     // rendered SVG string (cached until the next change)
poster.errors                                  // [{path, message}]; empty when valid
poster.reset();                                // back to the spec it was created from
poster.moveObject('circle', +1);               // restack one step toward the front
poster.toJSON();                               // the current spec, to save or share
poster.values                                  // the spec with every default filled in, for form controls
poster.objects                                 // [{id, name}]  → rule matrix rows
poster.regions                                 // ['A', 'B', 'C'] → rule matrix columns
poster.cell(i)                                 // {objects, regions} of cell i (for a scene array)
```

`set` stores invalid values too and reports them in `errors`, so a form can show the message beside the field; reading `svg` while `errors` is not empty throws.

| Call | Returns |
|---|---|
| `Poster.create(spec)` | a poster object |
| `Poster.render(spec)` | SVG string; throws on an invalid spec |
| `Poster.validate(spec)` | `[{path, message}]`: missing scene, unknown fields, palettes, roles, rule choices, object or region ids, out-of-range numbers, a scene array whose length isn't `cols × rows` |
| `Poster.defaults()` | the defaults as a spec |
| `Poster.choices` | `{rule, background, palette, position, margin}`, each `[{value, label}]` |

---

## Shared color configuration

`PosterColor` is included in `poster-framework.js`. Every documented paint field accepts a literal SVG paint or a `$role` reference. Choose one shared palette for the whole poster or gallery:

```js
const palette = 'frankLloydWright';
const canvas = {
  palette,
  background: {type: 'split-h', colors: ['$paper', '$accent2']},
  frame: {background: null, border: {color: '$ink', width: 4},
    layout: {padding: .07, text: {title: 'FORM', color: '$ink'}}},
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

With the poster spec, `palette` is set once and passed to both. At the lower level, set `scene.palette` for `PosterMask` and `canvas.palette` for `PosterLayout`. The renderers resolve color attributes internally when producing SVG; callers do not preprocess scene/canvas objects or hook into SVG code. `layout` preserves the palette for `compose`. No input data is mutated, and text content, IDs and geometry are not inspected. `validate` normalizes scene structure without replacing paints. Colors omitted from a configuration keep the existing registry defaults. Exported SVGs use concrete colors.

`PosterLayout` supports literal paints on its own; palette references require loading `poster-framework.js`, which provides `PosterColor`.

In the demo, the top selector controls all posters and their exports, with the seven swatches beside it. Palette changes preserve each poster's current controls; Reset applies only to that poster and keeps the shared palette.

---

## 1. Canvas (input to `PosterLayout.layout`)

`Poster` builds this from the spec. Use it directly only in custom code.

```json
{
  "width": 800,
  "height": 1000,
  "background": { "type": "split-h", "colors": ["#f3ebd7", "#1e3431"], "at": 0.62 },
  "frame": {
    "margin": 0.1,
    "background": "#f4ead7",
    "border": { "color": "#1f2422", "width": 5 },
    "sceneBorder": null,
    "layout": {
      "type": "cells", "padding": 0.07, "gap": 0, "cols": 1, "rows": 1, "textPosition": "bottom", "textHeight": 0.24,
      "text": { "title": "KOLLISION", "subtitle": "Primärformen", "caption": "Bauhaus · Weimar · 1923", "color": "#1f2422" }
    }
  }
}
```

| Key | Type | Default |
|---|---|---|
| `width`, `height` | px | 800, 1000 |
| `background` | `{type, ...}` | `{type: "solid"}` |
| `frame` | object (§2) | full-bleed frame with one cell |

### Canvas background types (registry `PosterLayout.canvases`)

| `type` | Params (*default*) | Result |
|---|---|---|
| `solid` | `color` (*`#f2e8cf`*) | One flat colour |
| `split-h` | `colors: [top, bottom]` (*`["#f2e8cf", "#dcc9a3"]`*), `at` (*0.5*): split height, 0–1 | Two bands, top and bottom |
| `split-v` | `colors: [left, right]` (*same*), `at` (*0.5*): split width, 0–1 | Two bands, left and right |

You can add more with `PosterLayout.defineCanvas(name, {label, defaults, build(params, {width, height})})`. `build` returns either a colour or a list of rects `[{x, y, width, height, fill}]`.

---

## 2. Frame (`canvas.frame`)

The frame is a box on the canvas, and its contents are clipped to it. There is exactly one per canvas.

| Key | Type | Default | Meaning |
|---|---|---|---|
| `margin` | number or `[top, right, bottom, left]` | `0` | Canvas edge → frame, fractions of the **canvas width**. Negative values run past the edge; the canvas clips them. |
| `background` | colour or `null` | `null` | Frame fill. `null` is transparent and lets the canvas show through. **This is the only transparency in the system.** |
| `border` | `{color, width}` or `null` | `null` | Stroke drawn inside the frame edge |
| `sceneBorder` | `{color, width}` or `null` | `null` | Stroke drawn inside every scene slot |
| `layout` | `{type, ..., text}` | `{type: "cells"}` | How scenes and text are arranged (§3) |

---

## 3. Layout (`canvas.frame.layout`)

A layout works in **frame-local** coordinates, so it never knows where the frame sits on the canvas. It returns scene `slots` and positioned `text` items. The number of slots is the number of scenes the poster needs. Lengths are fractions of the **frame width**.

There is one built-in layout, `cells`:

| Param (*default*) | Meaning |
|---|---|
| `padding` (*0*) | Number or `[top, right, bottom, left]`: frame edge → contents |
| `gap` (*0*) | Space between cells |
| `cols`, `rows` (*1*, *1*) | Equal cells, filled row by row |
| `textPosition` (*`bottom`*) | `top`, `bottom` or `none` (no text at all) |
| `textHeight` (*0.24*) | Share of the frame height for the title band, used when there is a title or subtitle |
| `titleWidth` (*0.85*) | Max title width, as a share of the inner width |

The caption, when set, is a line at the bottom of the padded area that takes 9% of the frame height.

You can add more with `PosterLayout.defineLayout(name, {label, defaults, build(params, {width, height, text, ink}) → {slots, text}})`. `ctx.text` holds the words and `ctx.ink` holds `text.color`. The building blocks are in `PosterLayout.kit`: `slot`, `title`, `subtitle`, `fitSize` and `sides`.

### Text (`canvas.frame.layout.text`)

| Key | Default | Meaning |
|---|---|---|
| `title`, `subtitle`, `caption` | `""` | Words. Empty fields are not drawn. |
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
| `rules` | `{objectId: {regionId: rule}}` | Optional shorthand for effects (below) |
| `spacing` | number (*18*) | Pattern spacing, used with `rules` |
| `knockout` | boolean (*false*) | With `rules`: patterns cut through lower objects |

In a poster spec, `width`, `height`, `label` and `palette` are supplied by `Poster`; a spec scene carries only artwork and rules.

### Rules

A rule is one value per object and region, either a string or an object:

```json
"rules": {
  "circle":   { "A": "dots",    "B": "ignore", "C": "cutout" },
  "diagonal": { "A": "outline", "B": { "mode": "outline", "color": "$accent", "width": 8 }, "C": "ignore" }
}
```

- **String:** `ignore`, `cutout`, `inside`, `fill`, `outline` or a pattern name, with the default look: outline `{color: '$paper', width: 5}`, fill `{color: '$accent'}`, patterns with radius `.22 × spacing` and stroke width `2.5`. Patterns get `knockout: 'below'` when the scene's `knockout` is on.
- **Object:** `{mode, ...params}` overrides only the params it names. `mode` may be a pattern name.
- The default look uses palette roles, so a scene with rules needs a palette. Rules are appended to any hand-written `effects`. `PosterMask.expandRules(scene)` returns the expanded scene.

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

`index.html` keeps one `examples` array. Each entry is `{name, note, spec}`: `name` and `note` belong to the page's card, and `spec` is a poster spec (§0) with the scene written inline. Layout fields come first and list only what differs from the defaults; the scene comes last.

```js
{name: 'Orbit & Echo', note: 'Offset discs and rotations', spec: {
  // layout
  background: {type: 'solid', colors: ['secondary']},
  frame: {margin: .08, padding: .07, fill: true},
  text: {title: 'ORBIT', subtitle: 'Kreis und Bahn'},
  // scene
  scene: {background: '$paper', objects: [/* … */], regions: {/* … */}, rules: {/* … */}},
}}
```

Each card holds `Poster.create(spec)`. Every control writes one value with `poster.set(path, value)` and re-renders `poster.svg`; dropdowns come from `Poster.choices`, the rule matrix from `poster.objects` and `poster.regions`, stack order from `poster.moveObject`, and Reset from `poster.reset()`. Mask guides read `poster.spec.scene.regions` and are never exported.

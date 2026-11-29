// Test helpers: load the browser runtime and demo examples into Node without a DOM.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

function loadFramework() {
  const ctx = {window: {}};
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'poster-framework.js'), 'utf8'), ctx);
  return ctx.window;
}

const loadPosterMask = () => loadFramework().PosterMask;
const loadPosterColor = () => loadFramework().PosterColor;

function loadPosterLayout(withColors = false) {
  const ctx = {window: withColors ? {PosterColor: loadPosterColor()} : {}};
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'poster-layout.js'), 'utf8'), ctx);
  return ctx.window.PosterLayout;
}

// Evaluates the demo data portion of index.html (everything before the UI banner)
// so snapshots track the real six scenes instead of a copy.
function loadDemo() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const script = html.split('<script>')[1].split('</script>')[0];
  const dataOnly = script.split(/\/\* =+\n \* UI —/)[0];
  const ctx = {structuredClone, document: null, PosterColor: loadPosterColor(), PosterMask: loadPosterMask(), PosterLayout: loadPosterLayout(true)};
  vm.runInNewContext(dataOnly + ';this.examples=examples;this.state=state;this.buildScene=buildScene;this.buildPoster=buildPoster;this.setPalette=value=>{selectedPalette=value};', ctx);
  return ctx;
}

// compile() uses random 'pm' ID prefixes; rename them by first appearance.
function normalizeIds(svg) {
  const seen = new Map();
  return svg.replace(/pm[a-z0-9]{1,8}(?=-)/g, id => {
    if (!seen.has(id)) seen.set(id, 'ID' + seen.size);
    return seen.get(id);
  });
}

// Golden-file snapshot stored as a viewable .svg. Run with UPDATE=1 to (re)write.
function matchSnapshot(assert, name, svg) {
  const file = path.join(__dirname, 'snapshots', name + '.svg');
  const pretty = normalizeIds(svg).replace(/></g, '>\n<') + '\n';
  if (process.env.UPDATE || !fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file, pretty);
    return;
  }
  assert.strictEqual(pretty, fs.readFileSync(file, 'utf8'), `snapshot mismatch: ${name} (UPDATE=1 to accept)`);
}

module.exports = {loadPosterColor, loadPosterMask, loadPosterLayout, loadDemo, normalizeIds, matchSnapshot};

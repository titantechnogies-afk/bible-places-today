// Joins js/config.js, every data/*.js file and js/app.js (in the order index.html lists them) into one file, js/bundle.js,
// so a phone makes 1 request instead of 24. Rewrites index.html to load the bundle (deferred) and sw.js to cache it.
// Run in the build before the version stamp: node tools/build-bundle.mjs
import fs from 'node:fs';
let html = fs.readFileSync('index.html', 'utf8');
const tags = [...html.matchAll(/<script src="([^"?]+)\?v=__V__"><\/script>\n?/g)];
if (!tags.length) { console.log('No script tags to bundle'); process.exit(0); }
const files = tags.map(m => m[1]);
let out = '';
for (const f of files) { const src = fs.readFileSync(f, 'utf8'); out += `\n/* ---- ${f} ---- */\n;${src}\n`; }
fs.writeFileSync('js/bundle.js', out);
html = html.replace(tags[0][0], '<script src="js/bundle.js?v=__V__" defer></script>\n');
for (const m of tags.slice(1)) html = html.replace(m[0], '');
fs.writeFileSync('index.html', html);
let sw = fs.readFileSync('sw.js', 'utf8');
sw = sw.replace(/const SHELL = \[([\s\S]*?)\];/, (all, list) => { const keep = list.split(',').map(s => s.trim()).filter(s => s && !files.includes(s.replace(/'/g, ''))); return `const SHELL = [${[...keep, "'js/bundle.js'"].join(', ')}];`; });
fs.writeFileSync('sw.js', sw);
console.log(`Bundled ${files.length} files into js/bundle.js (${Math.round(out.length / 1024)} KB before shrinking)`);

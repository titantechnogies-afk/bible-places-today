// Builds the Shona Bible for the app: Biblica® Bhaibheri Dzvene Rakasununguka MuChiShona Chanhasi (Open Shona Contemporary Bible),
// © 2005, 2018 Biblica, Inc., CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/). Text is used unmodified.
// Source: eBible.org via the BibleNLP/ebible corpus (corpus/sna-sna.txt + metadata/vref.txt).
// Usage: node tools/build-sna.mjs <path-to-BibleNLP/ebible>
// Output: data/sna/<Code>.<ch>.json = [[verse, text], ...]
import fs from 'node:fs'; import path from 'node:path';
const src = process.argv[2]; if (!src) { console.error('pass the repo path'); process.exit(1); }
const books = JSON.parse(fs.readFileSync('data/concordance/books.json', 'utf8'));
const text = fs.readFileSync(path.join(src, 'corpus/sna-sna.txt'), 'utf8').split('\n');
const vref = fs.readFileSync(path.join(src, 'metadata/vref.txt'), 'utf8').split('\n');
const order = [...new Set(vref.map(l => l.split(' ')[0]).filter(Boolean))].slice(0, 66);
const codeOf = Object.fromEntries(order.map((u, i) => [u, books[i][0]]));
const out = 'data/sna'; fs.mkdirSync(out, { recursive: true });
const ch = new Map(); let verses = 0;
vref.forEach((r, i) => { const m = r.match(/^(\w+) (\d+):(\d+)$/); const t = (text[i] || '').trim();
  if (!m || !codeOf[m[1]] || !t || t === '<range>') return;
  const k = `${codeOf[m[1]]}.${+m[2]}`; if (!ch.has(k)) ch.set(k, []); ch.get(k).push([+m[3], t.replace(/\s+/g, ' ')]); verses++; });
for (const [k, rows] of ch) fs.writeFileSync(path.join(out, k + '.json'), JSON.stringify(rows));
console.log(`Shona: ${ch.size} chapters, ${verses} verses`);

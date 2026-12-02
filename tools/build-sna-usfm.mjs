// Complete Shona Bible from eBible.org USFM (run at deploy time; the build machine can reach ebible.org).
// Biblica® Bhaibheri Dzvene Rakasununguka MuChiShona Chanhasi, © 2005, 2018 Biblica, Inc., CC BY-SA 4.0. Text used unmodified.
// Also used for Setswana (Biblica Open Tswana Living New Testament, CC BY-SA 4.0): node tools/build-sna-usfm.mjs /tmp/tsn data/tsn 7000 Setswana
// Usage: curl -sSL https://ebible.org/Scriptures/sna_usfm.zip -o /tmp/sna.zip && unzip -q -o /tmp/sna.zip -d /tmp/sna && node tools/build-sna-usfm.mjs /tmp/sna
// Writes data/sna/<Code>.<ch>.json only if the whole Bible parsed (otherwise the files already in the repo stay).
import fs from 'node:fs'; import path from 'node:path';
const dir = process.argv[2]; if (!dir) { console.error('pass the unzipped USFM folder'); process.exit(1); }
const books = JSON.parse(fs.readFileSync('data/concordance/books.json', 'utf8'));
const U = ['GEN','EXO','LEV','NUM','DEU','JOS','JDG','RUT','1SA','2SA','1KI','2KI','1CH','2CH','EZR','NEH','EST','JOB','PSA','PRO','ECC','SNG','ISA','JER','LAM','EZK','DAN','HOS','JOL','AMO','OBA','JON','MIC','NAM','HAB','ZEP','HAG','ZEC','MAL',
  'MAT','MRK','LUK','JHN','ACT','ROM','1CO','2CO','GAL','EPH','PHP','COL','1TH','2TH','1TI','2TI','TIT','PHM','HEB','JAS','1PE','2PE','1JN','2JN','3JN','JUD','REV'];
const codeOf = Object.fromEntries(U.map((u, i) => [u, books[i][0]]));
const HEAD = /^\\(id|ide|h|toc\d*|toca\d*|mt\d*|mte\d*|imt\d*|is\d*|ip|ipr|iot|io\d*|ie|rem|s\d*|ms\d*|mr|r|sr|sp|d|cl|cd|sd\d*|periph|usfm|sts|restore)\b.*$/gm;
const OUT = process.argv[3] || 'data/sna', LABEL = process.argv[5] || 'Shona';
const MIN = +(process.argv[4] ?? process.env.SNA_MIN ?? 30900);
const out = {}; let verses = 0;
for (const f of fs.readdirSync(dir).filter(f => /\.(usfm|sfm)$/i.test(f))) {
  let s = fs.readFileSync(path.join(dir, f), 'utf8'); const id = (s.match(/^\\id\s+(\w{3})/m) || [])[1]; const code = codeOf[id]; if (!code) continue;
  s = s.replace(/\\f\s.*?\\f\*/gs, '').replace(/\\fe\s.*?\\fe\*/gs, '').replace(/\\x\s.*?\\x\*/gs, '').replace(/\\fig\s.*?\\fig\*/gs, '')
       .replace(/\\(\+?)w\s+([^|\\]*?)(\|[^\\]*)?\\\1w\*/g, '$2').replace(HEAD, '').replace(/\\(vp|ca|va)\s.*?\\\1\*/gs, '');
  let ch = 0, v = 0;
  for (const p of s.split(/(\\c\s+\d+|\\v\s+\d+(?:-\d+)?)/)) {
    const c = p.match(/^\\c\s+(\d+)/), vv = p.match(/^\\v\s+(\d+)/);
    if (c) { ch = +c[1]; v = 0; continue; } if (vv) { v = +vv[1]; continue; }
    if (!ch || !v) continue; const t = p.replace(/\\\+?[a-z]+\d*\*?/g, ' ').replace(/\s+/g, ' ').replace(/\s+([,.;:?!”’])/g, '$1').trim(); if (!t) continue;
    const k = `${code}.${ch}`; const arr = out[k] || (out[k] = []); const last = arr[arr.length - 1];
    if (last && last[0] === v) last[1] += ' ' + t; else { arr.push([v, t]); verses++; }
  }
}
const chapters = Object.keys(out).length;
if (verses < MIN) { console.log(`${LABEL} USFM: only ${chapters} chapters / ${verses} verses parsed — keeping the files already in the repo`); process.exit(0); }
fs.mkdirSync(OUT, { recursive: true });
for (const [k, rows] of Object.entries(out)) fs.writeFileSync(`${OUT}/${k}.json`, JSON.stringify(rows));
console.log(`${LABEL} USFM: ${chapters} chapters, ${verses} verses`);

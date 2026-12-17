/* BIBLE PLACES TODAY — application script (no build step, no API keys).
   Live sources: Wikipedia REST + Action API, Wikimedia Commons API, Wikidata Query Service, bible-api.com (World English Bible),
   OpenStreetMap / Esri / OpenTopoMap tiles via Leaflet, optional OpenBible.info gazetteer. Everything degrades to the
   built-in curated dataset when the network is unavailable. */
/* Guard: slow-loading extras may try to add content next to an element the user has already navigated away from. Skip quietly instead of crashing. */
(() => { const o = Element.prototype.insertAdjacentHTML; Element.prototype.insertAdjacentHTML = function (pos, html) { if ((pos === 'beforebegin' || pos === 'afterend') && !this.parentNode) return; return o.call(this, pos, html); }; })();

{
'use strict';
const PLACES = window.BPT_PLACES || [], DISCS = window.BPT_DISCOVERIES || [], JOURNEYS = window.BPT_JOURNEYS || [];
const byId = Object.fromEntries(PLACES.map(p => [p.id, p]));
const discById = Object.fromEntries(DISCS.map(d => [d.id, d]));
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const main = $('#main');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const strip = h => { const d = document.createElement('div'); d.innerHTML = String(h || '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ''); return (d.textContent || '').replace(/\s+/g, ' ').trim(); };
const yr = y => y < 0 ? `${-y} BC` : (y < 1000 ? `AD ${y}` : `${y}`);
const km = (a, b) => { const R = 6371, t = Math.PI / 180, dLa = (b.lat - a.lat) * t, dLo = (b.lon - a.lon) * t; const h = Math.sin(dLa/2)**2 + Math.cos(a.lat*t)*Math.cos(b.lat*t)*Math.sin(dLo/2)**2; return 2*R*Math.asin(Math.sqrt(h)); };
const wikiLink = t => 'https://en.wikipedia.org/wiki/Special:Search?go=Go&search=' + encodeURIComponent(t);
/* Andrew Wommack's notes: link out to AWMI's own free pages (their notes are © AWMI, so we never copy them into the app).
   The free online commentary covers Matthew to 2 Timothy; other books go to Andrew's Bible reading plan, which has notes on thousands of verses. */
const AWMI_FREE = ['matthew','mark','luke','john','acts','romans','1 corinthians','2 corinthians','galatians','ephesians','philippians','colossians','1 thessalonians','2 thessalonians','1 timothy','2 timothy'];
const awmiBook = ref => String(ref).replace(/\s+\d+(?::[\d\s:–-]*)?\s*$/, '').trim().toLowerCase().replace(/^(i{1,3})\s/, (x, r) => r.length + ' ');
const awmiFree = ref => AWMI_FREE.includes(awmiBook(ref));
const awmiLink = ref => awmiFree(ref) ? 'https://www.awmi.net/?p=11963' : 'https://bibleplan.awmi.net/';
const nkjvLink = ref => 'https://www.biblegateway.com/passage/?version=NKJV&search=' + encodeURIComponent(String(ref).replace(/–/g, '-'));
const gwLink = ref => 'https://www.biblegateway.com/passage/?version=WEB&search=' + encodeURIComponent(ref.replace(/–/g, '-'));
const scholarLink = q => 'https://scholar.google.com/scholar?q=' + encodeURIComponent(q);
const commonsSearchLink = q => 'https://commons.wikimedia.org/w/index.php?search=' + encodeURIComponent(q) + '&title=Special:MediaSearch&type=image';
const STATUS = {
  confirmed:['Confirmed','An authentic find whose mainstream reading is accepted by specialists.'],
  interpretation:['Interpretation','The find is real; linking it to a specific biblical person, place or event is an interpretation many scholars hold.'],
  disputed:['Disputed','Its date, reading or identification is seriously contested among specialists.'],
  speculative:['Speculative','A claim most specialists have not accepted or could not verify.'],
  tradition:['Tradition','The identification rests on early tradition rather than excavated proof.']};
const PREC = {certain:['Location certain','Identified by inscriptions, continuous names or broad consensus.'],probable:['Location probable','Most scholars accept this identification.'],disputed:['Location disputed','Several candidate sites are proposed.'],traditional:['Traditional site','Marked by long tradition; not proven archaeologically.']};
const RELN = {direct:'Directly related',indirect:'Indirectly related',contextual:'Contextual background'};
const CATS = [['all','All places'],['jesus','Jesus'],['paul','Paul'],['ot','Old Testament'],['nt','New Testament'],['israel','Israel\'s history'],['patriarchs','Patriarchs'],['exodus','Exodus'],['mountain','Mountains'],['water','Seas & rivers'],['empire','Empires']];
const KINDLBL = {b:'Biblical account',h:'History & rulers',x:'Excavation',d:'Discovery'};
const state = { live: null, liveP: null, gaz: null, gazP: null, lastQuery: '' };

/* ---------------- storage & fetch ---------------- */
const mem = new Map();
const store = {
  get(k) { try { const v = localStorage.getItem('bpt:' + k); if (!v) return null; const o = JSON.parse(v); if (o.e && o.e < Date.now()) return null; return o.v; } catch { return null; } },
  set(k, v, days = 7) { try { const s = JSON.stringify({ v, e: Date.now() + days * 864e5 }); if (s.length < 300000) localStorage.setItem('bpt:' + k, s); } catch {} }
};
async function getJSON(url, { timeout = 15000, cache = true, days = 7 } = {}) {
  if (mem.has(url)) return mem.get(url);
  const c = cache && store.get(url); if (c) { mem.set(url, c); return c; }
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { 'Accept': 'application/json' } });
    if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
    const j = await r.json(); mem.set(url, j); if (cache) store.set(url, j, days); return j;
  } finally { clearTimeout(t); }
}
function isLive() {
  if (!state.liveP) state.liveP = getJSON('https://en.wikipedia.org/api/rest_v1/page/summary/Jerusalem', { timeout: 7000 })
    .then(() => true, () => false).then(v => { state.live = v; if (!v) showNet(); return v; });
  return state.liveP;
}
function showNet() {
  const n = $('#netnote'); try { if (sessionStorage.getItem('jom:netx')) return; } catch {} n.hidden = false; n.classList.add('netchip');
  n.innerHTML = '<span>Offline mode · photos and maps are simplified</span><button type="button" aria-label="Dismiss">×</button>';
  $('button', n).onclick = () => { n.hidden = true; try { sessionStorage.setItem('jom:netx', '1'); } catch {} };
}

/* ---------------- Wikimedia ---------------- */
const WAPI = 'https://en.wikipedia.org/w/api.php?format=json&formatversion=2&origin=*';
const CAPI = 'https://commons.wikimedia.org/w/api.php?format=json&formatversion=2&origin=*';
const META = 'Artist|LicenseShortName|LicenseUrl|ImageDescription|Credit|DateTimeOriginal';
async function wikiSummary(title) {
  if (!(await isLive())) return null;
  try { return await getJSON('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title.replace(/ /g, '_')) + '?redirect=true'); }
  catch { // resolve by search
    try { const s = await getJSON(WAPI + '&action=query&list=search&srlimit=1&srsearch=' + encodeURIComponent(title));
      const t = s?.query?.search?.[0]?.title; if (t && t !== title) return await getJSON('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(t.replace(/ /g, '_'))); } catch {}
    return null; }
}
function fileFromUrl(u) {
  if (!u || !/upload\.wikimedia\.org\/wikipedia\/commons\//.test(u)) return null; // free Commons files only
  const p = u.split('/'); const i = p.indexOf('thumb'); const f = i > -1 ? p[i + 3] : p[p.length - 1];
  try { return decodeURIComponent(f); } catch { return f; }
}
function imgFromInfo(page) {
  const ii = page?.imageinfo?.[0]; if (!ii) return null; const m = ii.extmetadata || {};
  return { title: page.title, src: ii.thumburl || ii.url, full: ii.url, page: ii.descriptionurl,
    author: strip(m.Artist?.value).slice(0, 120), license: strip(m.LicenseShortName?.value), licenseUrl: m.LicenseUrl?.value || '',
    desc: strip(m.ImageDescription?.value).slice(0, 260), mime: ii.mime || '', w: ii.thumbwidth || ii.width || 0, h: ii.thumbheight || ii.height || 0 };
}
async function commonsInfo(files, width = 900) {
  const out = {}; files = [...new Set(files.filter(Boolean))];
  for (let i = 0; i < files.length; i += 40) {
    const chunk = files.slice(i, i + 40).map(f => 'File:' + f);
    try { const j = await getJSON(CAPI + '&action=query&prop=imageinfo&iiprop=url|extmetadata|mime&iiurlwidth=' + width + '&iiextmetadatafilter=' + META + '&titles=' + encodeURIComponent(chunk.join('|')));
      for (const p of j?.query?.pages || []) { const im = imgFromInfo(p); if (im) out[p.title.replace(/^File:/, '').replace(/_/g, ' ')] = im; } } catch {}
  }
  return out;
}
const BAD = /\.(svg|pdf|tiff?|djvu|ogg|ogv|webm|mp3|wav|gif|stl)$/i, BADW = /\b(map|karte|carte|locator|location|flag|coat of arms|logo|diagram|plan of|chart|icon|stamp|banknote|signature|relief map|topographic)\b/i;
function goodImg(im) { return im && im.src && /image\/(jpeg|png|webp)/.test(im.mime || 'image/jpeg') && !BAD.test(im.title) && !BADW.test(im.title + ' ' + im.desc); }
async function commonsGeo(lat, lon, radius = 5000, limit = 40) {
  if (!(await isLive())) return [];
  try { const j = await getJSON(CAPI + `&action=query&generator=geosearch&ggscoord=${lat}|${lon}&ggsradius=${radius}&ggslimit=${limit}&ggsnamespace=6&prop=imageinfo&iiprop=url|extmetadata|mime&iiurlwidth=900&iiextmetadatafilter=${META}`);
    return (j?.query?.pages || []).map(imgFromInfo).filter(goodImg); } catch { return []; }
}
async function commonsSearch(q, limit = 24) {
  if (!(await isLive())) return [];
  try { const j = await getJSON(CAPI + `&action=query&generator=search&gsrnamespace=6&gsrlimit=${limit}&gsrsearch=${encodeURIComponent(q + ' filetype:bitmap')}&prop=imageinfo&iiprop=url|extmetadata|mime&iiurlwidth=900&iiextmetadatafilter=${META}`);
    return (j?.query?.pages || []).sort((a, b) => (a.index || 0) - (b.index || 0)).map(imgFromInfo).filter(goodImg); } catch { return []; }
}
/* lead images for many Wikipedia titles at once → {requestedTitle: img} */
let W2ID = null;
async function leadImages(titles) {
  const out = {}; titles = titles.filter(Boolean); if (!titles.length) return out;
  const L = window.JOM_IMAGES || {}; if (!W2ID) { W2ID = {}; for (const p of PLACES) { W2ID[p.wiki || p.n] = p.id; W2ID[p.n] = W2ID[p.n] || p.id; } }
  for (const t of titles) { const x = L[W2ID[t]]; if (x) out[t] = { src: x.f, full: x.f, author: x.a, license: x.l, licenseUrl: x.lu, page: x.u, title: t, desc: '', mime: 'image/jpeg' }; }
  titles = titles.filter(t => !out[t]); if (!titles.length || !(await isLive())) return out;
  const uniq = [...new Set(titles)];
  const fileOf = {};
  for (let i = 0; i < uniq.length; i += 45) {
    const chunk = uniq.slice(i, i + 45);
    try {
      const j = await getJSON(WAPI + '&action=query&redirects=1&prop=pageimages&piprop=thumbnail|name&pithumbsize=900&titles=' + encodeURIComponent(chunk.join('|')));
      const map = {}; chunk.forEach(t => map[t] = t);
      for (const n of j?.query?.normalized || []) for (const k in map) if (map[k] === n.from) map[k] = n.to;
      for (const r of j?.query?.redirects || []) for (const k in map) if (map[k] === r.from) map[k] = r.to;
      const pages = Object.fromEntries((j?.query?.pages || []).map(p => [p.title, p]));
      for (const t of chunk) { const p = pages[map[t]]; if (p?.thumbnail?.source && fileFromUrl(p.thumbnail.source)) fileOf[t] = p.pageimage?.replace(/_/g, ' ') || fileFromUrl(p.thumbnail.source); }
    } catch {}
  }
  const info = await commonsInfo(Object.values(fileOf));
  for (const t in fileOf) { const im = info[fileOf[t]]; if (im) out[t] = im; }
  return out;
}
async function wikiExtractRefs(title) {
  try { const j = await getJSON(WAPI + '&action=query&redirects=1&prop=extracts&explaintext=1&titles=' + encodeURIComponent(title));
    const txt = j?.query?.pages?.[0]?.extract || ''; return findRefs(txt); } catch { return []; }
}
async function wikiSearch(q, n = 8) {
  if (!(await isLive())) return [];
  try { const j = await getJSON(WAPI + '&action=query&list=search&srlimit=' + n + '&srprop=snippet&srsearch=' + encodeURIComponent(q + ' bible OR biblical OR ancient'));
    return (j?.query?.search || []).map(s => ({ title: s.title, snippet: strip(s.snippet) })); } catch { return []; }
}
async function wikidataItem(title) {
  try { const j = await getJSON(WAPI + '&action=query&redirects=1&prop=pageprops&ppprop=wikibase_item&titles=' + encodeURIComponent(title));
    return j?.query?.pages?.[0]?.pageprops?.wikibase_item || null; } catch { return null; }
}
const SPARQL = 'https://query.wikidata.org/sparql?format=json&query=';
async function wikidataLinks(qid) {
  if (!qid) return {};
  const q = `SELECT ?pleiades ?heritageLabel ?osm WHERE { OPTIONAL{wd:${qid} wdt:P1584 ?pleiades} OPTIONAL{wd:${qid} wdt:P1435 ?heritage} OPTIONAL{wd:${qid} wdt:P402 ?osm} SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } } LIMIT 10`;
  try { const j = await getJSON(SPARQL + encodeURIComponent(q), { timeout: 20000 }); const b = j?.results?.bindings || [];
    return { pleiades: b.find(x => x.pleiades)?.pleiades?.value, heritage: [...new Set(b.map(x => x.heritageLabel?.value).filter(Boolean))], osm: b.find(x => x.osm)?.osm?.value }; } catch { return {}; }
}
async function nearbyArchSites(lat, lon, radiusKm = 12) {
  if (!(await isLive())) return [];
  const q = `SELECT ?item ?itemLabel ?lat ?lon ?article WHERE { SERVICE wikibase:around { ?item wdt:P625 ?loc . bd:serviceParam wikibase:center "Point(${lon} ${lat})"^^geo:wktLiteral . bd:serviceParam wikibase:radius "${radiusKm}" . } ?item wdt:P31/wdt:P279* wd:Q839954 . BIND(geof:latitude(?loc) AS ?lat) BIND(geof:longitude(?loc) AS ?lon) OPTIONAL { ?article schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> . } SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } } LIMIT 80`;
  try { const j = await getJSON(SPARQL + encodeURIComponent(q), { timeout: 25000, days: 30 });
    const seen = new Set();
    return (j?.results?.bindings || []).map(b => ({ q: b.item.value.split('/').pop(), name: b.itemLabel?.value, lat: +b.lat.value, lon: +b.lon.value, article: b.article?.value }))
      .filter(s => s.name && !/^Q\d+$/.test(s.name) && !seen.has(s.q) && seen.add(s.q)); } catch { return []; }
}

/* ---------------- Bible text ---------------- */
const BOOKS = ['Genesis','Exodus','Leviticus','Numbers','Deuteronomy','Joshua','Judges','Ruth','1 Samuel','2 Samuel','1 Kings','2 Kings','1 Chronicles','2 Chronicles','Ezra','Nehemiah','Esther','Job','Psalm','Psalms','Proverbs','Ecclesiastes','Song of Solomon','Song of Songs','Isaiah','Jeremiah','Lamentations','Ezekiel','Daniel','Hosea','Joel','Amos','Obadiah','Jonah','Micah','Nahum','Habakkuk','Zephaniah','Haggai','Zechariah','Malachi','Matthew','Mark','Luke','John','Acts','Romans','1 Corinthians','2 Corinthians','Galatians','Ephesians','Philippians','Colossians','1 Thessalonians','2 Thessalonians','1 Timothy','2 Timothy','Titus','Philemon','Hebrews','James','1 Peter','2 Peter','1 John','2 John','3 John','Jude','Revelation'];
const REF_RE = new RegExp('\\b(' + BOOKS.slice().sort((a, b) => b.length - a.length).map(b => b.replace(/ /g, '\\s')).join('|') + ')\\s+(\\d{1,3}):(\\d{1,3})(?:\\s?[-–]\\s?(\\d{1,3}))?', 'g');
function findRefs(txt) {
  const out = new Set(); let m; REF_RE.lastIndex = 0;
  while ((m = REF_RE.exec(txt)) && out.size < 40) out.add(`${m[1].replace(/\s+/g, ' ')} ${m[2]}:${m[3]}${m[4] ? '-' + m[4] : ''}`);
  return [...out];
}
async function bibleText(ref, tr = 'web') {
  const key = tr + ':' + ref; const c = store.get(key); if (c) return c;
  if (tr === 'web' || tr === 'sna' || tr === 'tsn') { try { const v = await webLocal(ref, tr); if (v) return v; } catch {} if (tr === 'sna') throw new Error('Shona text not available'); if (tr === 'tsn') throw new Error('Setswana text not available'); }
  if (!(await isLive())) throw new Error('offline');
  const j = await getJSON('https://bible-api.com/' + encodeURIComponent(ref.replace(/–/g, '-').toLowerCase()) + '?translation=' + tr, { cache: false, timeout: 15000 });
  const v = { ref: j.reference || ref, verses: (j.verses || []).map(x => ({ c: x.chapter, v: x.verse, t: String(x.text || '').trim() })), text: j.text };
  store.set(key, v, 90); return v;
}
const WEBC = {};
async function webChapter(code, ch, dir = 'web') { const k = code + '.' + ch, ck = dir + ':' + k; if (!WEBC[ck]) WEBC[ck] = fetch(`data/${dir}/${k}.json`).then(r => { if (!r.ok) throw new Error('no local text'); return r.json(); }).catch(e => { delete WEBC[ck]; throw e; }); return WEBC[ck]; }
async function webLocal(ref, dir = 'web') { await loadConc(); const p = parseRef(ref); if (!p) return null; const rows = await webChapter(p.book.code, p.ch, dir);
  const vs = rows.filter(([v]) => v >= p.v1 && v <= p.v2).map(([v, t]) => ({ c: p.ch, v, t })); if (!vs.length) return null; return { ref, verses: vs, text: vs.map(x => x.t).join(' '), local: 1 }; }
function verseHTML(v) { return v.verses.length ? v.verses.map(x => `<sup>${x.v}</sup>${esc(x.t)} `).join('') : esc(v.text); }

/* ---------------- search ---------------- */
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/['’`ʼ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const phon = s => norm(s).replace(/ph/g, 'f').replace(/ck|q|k/g, 'c').replace(/z/g, 's').replace(/[yj]/g, 'i').replace(/w/g, 'v').replace(/([bcdfgstvr])h/g, '$1').replace(/ae|oe/g, 'e').replace(/(.)\1+/g, '$1');
function dl(a, b) { // Damerau-Levenshtein (optimal string alignment)
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]); for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
    const c = a[i-1] === b[j-1] ? 0 : 1; d[i][j] = Math.min(d[i-1][j] + 1, d[i][j-1] + 1, d[i-1][j-1] + c);
    if (i > 1 && j > 1 && a[i-1] === b[j-2] && a[i-2] === b[j-1]) d[i][j] = Math.min(d[i][j], d[i-2][j-2] + 1);
  } return d[m][n];
}
function scoreName(q, name) {
  const n = norm(name), qn = q.n; if (!n || !qn) return 0;
  if (n === qn) return 100; if (n.startsWith(qn)) return 92 - Math.min(10, n.length - qn.length) / 2;
  if ((' ' + n).includes(' ' + qn)) return 84; if (qn.length >= 3 && n.includes(qn)) return 74;
  const pn = phon(name); if (pn === q.p) return 88; if (q.p.length >= 3 && pn.startsWith(q.p)) return 80;
  if (q.n.length < 3) return 0;
  let best = 0;
  for (const w of [pn, ...pn.split(' ')]) { const cut = w.slice(0, Math.max(q.p.length, Math.min(w.length, q.p.length + 2))); const d = Math.min(dl(q.p, w), dl(q.p, cut)); const sim = 1 - d / Math.max(q.p.length, 1); if (sim > best) best = sim; }
  return best >= .6 ? 30 + best * 45 : 0;
}
function bestScore(q, names) { let s = 0; names.forEach((nm, i) => { const v = scoreName(q, nm) - (i ? 2 : 0); if (v > s) s = v; }); return s; }
function searchAll(raw, lim = 40) {
  const q = { n: norm(raw), p: phon(raw) }; if (!q.n) return { places: [], discs: [], gaz: [] };
  const places = PLACES.map(p => ({ p, s: bestScore(q, [p.n, ...(p.alt || []), p.mn || '']) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, lim);
  const discs = DISCS.map(d => ({ d, s: Math.max(bestScore(q, [d.n]), d.kind && norm(d.kind) === q.n ? 70 : 0) })).filter(x => x.s >= 55).sort((a, b) => b.s - a.s).slice(0, lim);
  const curNames = new Set(PLACES.flatMap(p => [norm(p.n), ...(p.alt || []).map(norm)]));
  const gaz = (state.gaz || []).map(g => ({ g, s: bestScore(q, [g.n, ...(g.a || [])]) })).filter(x => x.s > 0 && !curNames.has(norm(x.g.n))).sort((a, b) => b.s - a.s).slice(0, lim);
  return { places, discs, gaz };
}

/* ---------------- OpenBible.info gazetteer (optional, all ~1,300 Bible places) ---------------- */
const GAZ_REMOTE = ['https://raw.githubusercontent.com/openbibleinfo/Bible-Geocoding-Data/main/data/ancient.jsonl', 'https://raw.githubusercontent.com/openbibleinfo/Bible-Geocoding-Data/main/ancient.jsonl'];
function osisToRef(o) { const [b, c, v] = String(o).split('.'); const map = {Gen:'Genesis',Exod:'Exodus',Lev:'Leviticus',Num:'Numbers',Deut:'Deuteronomy',Josh:'Joshua',Judg:'Judges',Ruth:'Ruth','1Sam':'1 Samuel','2Sam':'2 Samuel','1Kgs':'1 Kings','2Kgs':'2 Kings','1Chr':'1 Chronicles','2Chr':'2 Chronicles',Ezra:'Ezra',Neh:'Nehemiah',Esth:'Esther',Job:'Job',Ps:'Psalm',Prov:'Proverbs',Eccl:'Ecclesiastes',Song:'Song of Solomon',Isa:'Isaiah',Jer:'Jeremiah',Lam:'Lamentations',Ezek:'Ezekiel',Dan:'Daniel',Hos:'Hosea',Joel:'Joel',Amos:'Amos',Obad:'Obadiah',Jonah:'Jonah',Mic:'Micah',Nah:'Nahum',Hab:'Habakkuk',Zeph:'Zephaniah',Hag:'Haggai',Zech:'Zechariah',Mal:'Malachi',Matt:'Matthew',Mark:'Mark',Luke:'Luke',John:'John',Acts:'Acts',Rom:'Romans','1Cor':'1 Corinthians','2Cor':'2 Corinthians',Gal:'Galatians',Eph:'Ephesians',Phil:'Philippians',Col:'Colossians','1Thess':'1 Thessalonians','2Thess':'2 Thessalonians','1Tim':'1 Timothy','2Tim':'2 Timothy',Titus:'Titus',Phlm:'Philemon',Heb:'Hebrews',Jas:'James','1Pet':'1 Peter','2Pet':'2 Peter','1John':'1 John','2John':'2 John','3John':'3 John',Jude:'Jude',Rev:'Revelation'}; return `${map[b] || b} ${c}:${v}`; }
function slimRecord(r) { // tolerant of schema variations
  const id = r.id, n = r.friendly_id || r.name; if (!id || !n) return null;
  const ident = (r.identifications || [])[0] || {};
  const res = (r.resolutions || ident.resolutions || [])[0] || {};
  let ll = null; const s = res.lonlat || ident.lonlat; if (typeof s === 'string' && s.includes(',')) { const [lo, la] = s.split(',').map(Number); if (isFinite(la) && isFinite(lo)) ll = [+la.toFixed(5), +lo.toFixed(5)]; }
  const v = (r.verses || []).map(x => x.readable || (x.osis ? osisToRef(x.osis) : null)).filter(Boolean);
  const ld = r.linked_data || {}; const wd = ld.wikidata?.id; const wp = ld.wikipedia?.url || ld.wikipedia_article?.url || ld.wikipedia?.id;
  const alts = Object.keys(r.translation_name_counts || {}).filter(a => a !== n).slice(0, 6);
  return { i: id, n: String(n).replace(/\s+\d+$/, ''), f: n, a: alts, t: r.type || '', ll, v: v.slice(0, 200), vc: v.length, ids: (r.identifications || []).length, d: strip(res.description || ident.description || '').slice(0, 200), wd, wp };
}
async function loadGazetteer(onProgress) {
  if (state.gaz) return state.gaz; if (state.gazP) return state.gazP;
  state.gazP = (async () => {
    try { const r = await fetch('data/gazetteer.json'); if (r.ok) { state.gaz = await r.json(); return state.gaz; } } catch {}
    if (!(await isLive())) throw new Error('offline');
    for (const url of GAZ_REMOTE) {
      try {
        const r = await fetch(url); if (!r.ok || !r.body) continue;
        const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '', out = [], bytes = 0;
        for (;;) { const { done, value } = await rd.read(); if (done) break; bytes += value.length; buf += dec.decode(value, { stream: true });
          let i; while ((i = buf.indexOf('\n')) > -1) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line && line[0] === '{') { try { const s = slimRecord(JSON.parse(line)); if (s) out.push(s); } catch {} } }
          onProgress && onProgress(bytes, out.length); }
        if (buf.trim().startsWith('{')) { try { const s = slimRecord(JSON.parse(buf)); if (s) out.push(s); } catch {} }
        if (out.length > 50) { state.gaz = out; return out; }
      } catch {}
    }
    throw new Error('unavailable');
  })();
  state.gazP.catch(() => { state.gazP = null; });
  return state.gazP;
}

/* ---------------- map component (Leaflet when live, schematic SVG otherwise) ---------------- */
const KCOL = { main: '#ffffff', place: '#00d1ff', disc: '#ff7a3d', site: '#39ff9c', near: '#7aa8ff', stop: '#00d1ff' };
let LEAF = null;
function loadLeaflet() { if (window.L) return Promise.resolve(true); if (!LEAF) LEAF = new Promise(res => { const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'; document.head.prepend(css);
  const js = document.createElement('script'); js.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js'; js.onload = () => res(!!window.L); js.onerror = () => { LEAF = null; res(false); }; document.head.append(js); setTimeout(() => res(!!window.L), 9000); }); return LEAF; }
async function makeMap(box, { markers = [], lines = [], fitPad = 40, maxZoom = 13, overlays = {}, areas = [] } = {}) {
  const live = await isLive(); if (live) await loadLeaflet();
  if (live && window.L) return leafletMap(box, { markers, lines, fitPad, maxZoom, overlays, areas });
  return svgMap(box, { markers, lines, areas });
}
function popupHTML(m) { return `<b>${esc(m.label)}</b>${m.sub ? `<br><span>${esc(m.sub)}</span>` : ''}${m.go ? `<br><a href="#${esc(m.go)}">Explore this place →</a>` : ''}${m.url ? `<br><a href="${esc(m.url)}" target="_blank" rel="noopener">Read more ↗</a>` : ''}`; }
function leafletMap(box, { markers, lines, fitPad, maxZoom, overlays, areas = [] }) {
  box.innerHTML = ''; const L = window.L;
  const map = L.map(box, { scrollWheelZoom: false, worldCopyJump: true, zoomControl: true });
  const base = {
    'Night': L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, className: 'tiles-night', attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }),
    'Map': L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }),
    'Satellite': L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics and the GIS user community' }),
    'Terrain': L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 17, attribution: '© OpenStreetMap contributors, SRTM | © <a href="https://opentopomap.org">OpenTopoMap</a> (CC BY-SA)' })
  };
  base['Night'].addTo(map);
  const groups = {}; const all = [];
  const icon = m => L.divIcon({ className: '', html: `<div class="mk ${m.kind}" style="width:${m.size || 14}px;height:${m.size || 14}px">${m.num ?? ''}</div>`, iconSize: [m.size || 14, m.size || 14], iconAnchor: [(m.size || 14) / 2, (m.size || 14) / 2] });
  function add(list, gname = 'Places') {
    const g = groups[gname] || (groups[gname] = L.layerGroup().addTo(map));
    for (const m of list) { const mk = L.marker([m.lat, m.lon], { icon: icon(m), title: m.label, zIndexOffset: m.kind === 'main' ? 1000 : m.kind === 'stop' ? 500 : 0 }).bindPopup(popupHTML(m)); if (m.onClick) mk.on('click', () => m.onClick(m)); mk.addTo(g); all.push([m.lat, m.lon]); m._mk = mk; }
    return g;
  }
  for (const a of areas) { L.polygon(a.pts, { color: a.color, weight: 2, opacity: .9, fillColor: a.color, fillOpacity: .22, dashArray: a.dash || null }).bindTooltip(a.label, { permanent: !!a.permanent, direction: 'center', className: 'arealbl' }).addTo(map); a.pts.forEach(pt => all.push(pt)); }
  for (const ln of lines) L.polyline(ln.pts, { color: ln.color || '#00d1ff', weight: ln.weight || 3, opacity: .9, dashArray: ln.dash || null }).addTo(map);
  add(markers);
  const ctl = L.control.layers(base, {}, { collapsed: true }).addTo(map);
  const fit = () => { if (all.length === 1) map.setView(all[0], Math.min(maxZoom, 12)); else if (all.length) map.fitBounds(all, { padding: [fitPad, fitPad], maxZoom }); else map.setView([31.8, 35.2], 6); };
  fit(); map.on('focus', () => map.scrollWheelZoom.enable()); map.on('blur', () => map.scrollWheelZoom.disable());
  new ResizeObserver(() => map.invalidateSize()).observe(box);
  return { kind: 'leaflet', map, add(list, name) { const g = add(list, name); ctl.addOverlay(g, name); return g; }, toggle(name, on) { const g = groups[name]; if (!g) return; on ? g.addTo(map) : map.removeLayer(g); }, focus(m, zoom = 11) { map.setView([m.lat, m.lon], zoom); m._mk?.openPopup(); }, fit };
}
function svgMap(box, { markers, lines, areas = [] }) {
  box.innerHTML = '<div class="svgmap"><svg role="img" aria-label="Schematic map"></svg><div class="note">Schematic map (live map tiles unavailable) — positions are true latitude/longitude</div></div>';
  const svg = $('svg', box); const sets = { Places: markers.slice() }; const hidden = new Set(); let focusId = null;
  const draw = () => {
    const W = box.clientWidth || 600, H = box.clientHeight || 400;
    const pts = Object.entries(sets).filter(([k]) => !hidden.has(k)).flatMap(([, v]) => v).concat(lines.flatMap(l => l.pts.map(p => ({ lat: p[0], lon: p[1] }))), areas.flatMap(a => a.pts.map(p => ({ lat: p[0], lon: p[1] }))));
    if (!pts.length) { svg.innerHTML = ''; return; }
    let la0 = Math.min(...pts.map(p => p.lat)), la1 = Math.max(...pts.map(p => p.lat)), lo0 = Math.min(...pts.map(p => p.lon)), lo1 = Math.max(...pts.map(p => p.lon));
    const minSpan = .08; if (la1 - la0 < minSpan) { la0 -= minSpan; la1 += minSpan; } if (lo1 - lo0 < minSpan) { lo0 -= minSpan; lo1 += minSpan; }
    const k = Math.cos((la0 + la1) / 2 * Math.PI / 180), pad = 46;
    const sx = (W - pad * 2) / ((lo1 - lo0) * k), sy = (H - pad * 2) / (la1 - la0), s = Math.min(sx, sy);
    const ox = (W - (lo1 - lo0) * k * s) / 2, oy = (H - (la1 - la0) * s) / 2;
    const X = lon => ox + (lon - lo0) * k * s, Y = lat => H - oy - (lat - la0) * s;
    const span = Math.max(la1 - la0, lo1 - lo0), step = span > 20 ? 5 : span > 8 ? 2 : span > 3 ? 1 : span > 1 ? .5 : .1;
    let g = `<rect width="${W}" height="${H}" fill="#031019"/>`;
    const gLo0 = Math.floor((lo0 - span) / step) * step, gLa0 = Math.floor((la0 - span) / step) * step;
    for (let lo = gLo0; lo <= lo1 + span; lo += step) { const x = X(lo); if (x < 0 || x > W) continue; g += `<line x1="${x}" y1="0" x2="${x}" y2="${H}" stroke="#0f2a36"/><text x="${x + 3}" y="${H - 6}" fill="#4f7f8f" font-size="10">${(+lo.toFixed(1))}°E</text>`; }
    for (let la = gLa0; la <= la1 + span; la += step) { const y = Y(la); if (y < 0 || y > H) continue; g += `<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="#0f2a36"/><text x="4" y="${y - 3}" fill="#4f7f8f" font-size="10">${(+la.toFixed(1))}°N</text>`; }
    for (const a of areas) { const cx = a.pts.reduce((s, p) => s + X(p[1]), 0) / a.pts.length, cy = a.pts.reduce((s, p) => s + Y(p[0]), 0) / a.pts.length;
      g += `<polygon points="${a.pts.map(p => X(p[1]) + ',' + Y(p[0])).join(' ')}" fill="${a.color}" fill-opacity=".22" stroke="${a.color}" stroke-width="2"/><text x="${cx}" y="${cy}" text-anchor="middle" font-size="12" font-weight="700" fill="#fff" paint-order="stroke" stroke="#031019" stroke-width="3">${esc(a.label)}</text>`; }
    for (const l of lines) g += `<polyline points="${l.pts.map(p => X(p[1]) + ',' + Y(p[0])).join(' ')}" fill="none" stroke="${l.color || '#00d1ff'}" stroke-width="2.5" ${l.dash ? 'stroke-dasharray="6 5"' : ''} opacity=".9"/>`;
    const labels = []; const narrow = W < 520;
    const vis = Object.entries(sets).filter(([k]) => !hidden.has(k)).flatMap(([, v]) => v).sort((a, b) => (a.kind === 'main') - (b.kind === 'main'));
    vis.forEach((m, i) => {
      const x = X(m.lon), y = Y(m.lat), r = m.kind === 'main' ? 8 : m.kind === 'stop' ? 9 : 5;
      const shape = m.kind === 'disc' ? `<rect x="${x - 5}" y="${y - 5}" width="10" height="10" transform="rotate(45 ${x} ${y})" fill="${KCOL.disc}" stroke="#020a10" stroke-width="2"/>` : `<circle cx="${x}" cy="${y}" r="${r}" fill="${KCOL[m.kind] || '#00d1ff'}" stroke="${m.kind === 'main' ? '#ffc72c' : '#020a10'}" stroke-width="${m.kind === 'main' ? 4 : 2}"/>`;
      g += `<g class="pt" data-i="${i}" tabindex="0" role="button" aria-label="${esc(m.label)}">${shape}${m.num != null ? `<text x="${x}" y="${y + 4}" text-anchor="middle" font-size="10" font-weight="700" fill="#021219">${m.num}</text>` : ''}<title>${esc(m.label)}</title></g>`;
      if ((m.kind === 'main' || m.kind === 'stop' || m.kind === 'place' || (!narrow && m.kind === 'near')) ) labels.push({ x, y, t: m.label, main: m.kind === 'main' });
    });
    const placed = [];
    for (const L1 of labels.sort((a, b) => b.main - a.main)) {
      const w = Math.min(L1.t.length * 6.6, 170), cand = [[10, 4], [-w - 10, 4], [10, -10], [-w - 10, -10], [10, 18]];
      for (const [dx, dy] of cand) { const bx = L1.x + dx, by = L1.y + dy - 11; if (bx < 2 || bx + w > W - 2 || by < 2 || by + 14 > H - 18) continue;
        if (placed.some(p => bx < p.x + p.w && bx + w > p.x && by < p.y + 14 && by + 14 > p.y)) continue;
        placed.push({ x: bx, y: by, w }); g += `<text x="${bx}" y="${by + 11}" font-size="${L1.main ? 13 : 11.5}" font-weight="${L1.main ? 700 : 600}" fill="${L1.main ? '#fff' : '#cfe7ee'}" paint-order="stroke" stroke="#031019" stroke-width="3">${esc(L1.t.length > 26 ? L1.t.slice(0, 25) + '…' : L1.t)}</text>`; break; }
    }
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.innerHTML = g;
    $$('.pt', svg).forEach(el => { const m = vis[+el.dataset.i]; const act = () => { if (m.onClick) m.onClick(m); else if (m.go) location.hash = m.go; else if (m.url) window.open(m.url, '_blank', 'noopener'); };
      el.addEventListener('click', act); el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); } }); });
  };
  const ro = new ResizeObserver(draw); ro.observe(box); draw();
  return { kind: 'svg', add(list, name) { sets[name] = list; draw(); }, toggle(name, on) { on ? hidden.delete(name) : hidden.add(name); draw(); }, focus(m) { focusId = m; }, fit: draw };
}

/* ---------------- dialog, lightbox, verse viewer ---------------- */
const dlg = $('#dlg'), dlgBody = $('#dlgBody');
function openDlg(html, label = 'Details') { dlgBody.innerHTML = html; dlg.setAttribute('aria-label', label); if (!dlg.open) { try { dlg.showModal(); } catch { dlg.setAttribute('open', ''); } } return dlgBody; }
dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); });
dlg.addEventListener('close', () => { dlgBody.innerHTML = ''; });
function credit(im) { return `${im.author ? esc(im.author) : 'Unknown author'}${im.license ? ' · ' + (im.licenseUrl ? `<a href="${esc(im.licenseUrl)}" target="_blank" rel="noopener">${esc(im.license)}</a>` : esc(im.license)) : ''} · <a href="${esc(im.page)}" target="_blank" rel="noopener">Wikimedia Commons</a>`; }
function lightbox(list, i) {
  const show = () => { const im = list[i];
    const b = openDlg(`<div class="lb"><img src="${esc(im.src)}" alt="${esc(im.desc || im.title)}"><p class="small" style="margin-top:10px">${esc(im.desc || im.title.replace(/^File:/, '').replace(/\.\w+$/, ''))}</p><p class="small muted">Photo: ${credit(im)}</p>
      <div class="nav2"><button class="btn ghost sm" data-p ${list.length < 2 ? 'disabled' : ''}>← Previous</button><span class="small muted">${i + 1} / ${list.length}</span><button class="btn ghost sm" data-n ${list.length < 2 ? 'disabled' : ''}>Next →</button></div></div>`, 'Photograph');
    $('[data-p]', b).onclick = () => { i = (i - 1 + list.length) % list.length; show(); }; $('[data-n]', b).onclick = () => { i = (i + 1) % list.length; show(); }; };
  show();
}
document.addEventListener('keydown', e => { if (!dlg.open) return; if (e.key === 'ArrowRight') $('[data-n]', dlgBody)?.click(); if (e.key === 'ArrowLeft') $('[data-p]', dlgBody)?.click(); });
function chapterKey(ref) { const m = String(ref).match(/^(.+?)\s+(\d+)/); return m ? m[1] + ' ' + m[2] : ref; }
async function openVerse(ref, ctx) {
  const ck = chapterKey(ref);
  const others = PLACES.filter(p => (p.v || []).some(v => chapterKey(v[0]) === ck)).slice(0, 12);
  const b = openDlg(`<p class="kicker">World English Bible</p><h2>${esc(ref)}</h2>${ctx ? `<p class="muted">${esc(ctx)}</p>` : ''}<div class="vtext" id="vt"><span class="spin sk-on"></span>Loading verse text…</div>
    ${verseTools(ref)}
    ${(() => { const m = ck.match(/^(.+)\s(\d+)$/), t = m ? chapterTeach(m[1], +m[2]).slice(0, 4) : []; return t.length ? `<h3 style="margin-top:20px">Teachings on ${esc(ck)}</h3>${teachList(t)}` : ''; })()}
    ${others.length ? `<h3 style="margin-top:20px">Places in ${esc(ck)}</h3><div class="chips">${others.map(p => `<button class="chip" data-go="place-${p.id}">${esc(p.n)}</button>`).join('')}</div>` : ''}`, 'Bible verse');
  let vtxt = ''; wireVerseTools(b, ref, () => vtxt);
  loadConc().then(() => { const pr = parseRef(ref); if (!pr) return; const ns = graceNotesFor(pr.book.code, pr.ch, pr.v1); if (!ns.length || !b.isConnected) return; $('#vt', b)?.insertAdjacentHTML('afterend', `<details class="gracepanel" open><summary><h3 style="display:inline">Grace lens</h3></summary>${ns.map(n => graceNoteHTML(pr.book, pr.ch, n)).join('')}</details>`); }).catch(() => {});
  loadConc().then(() => { const pr = parseRef(ref); if (!pr || !b.isConnected) return; const [tag] = covenantNote(pr.book, pr.ch); const hs = hardFor(pr.book.code, pr.ch, pr.v1);
    $('h2', b)?.insertAdjacentHTML('afterend', `<p class="covrow"><button class="gtag covtag" data-cov="${pr.book.code}.${pr.ch}">${esc(tag)} ⓘ</button></p>${hs.map(x => `<p><button class="covhard" data-go="hard-verses-${x.id}">⚠ Does this verse scare you? Read it through grace →</button></p>`).join('')}`);
    const cb = $('[data-cov]', b); if (cb) cb.onclick = () => covDlg(pr.book, pr.ch); }).catch(() => {});
  b.insertAdjacentHTML('beforeend', '<div id="vil" style="margin-top:18px"><p class="muted small"><span class="spin sk-on"></span>Loading the Hebrew/Greek…</p></div>');
  interlinearHTML(ref).then(h => { const e = $('#vil', b); if (e) e.innerHTML = h || ''; }, () => { const e = $('#vil', b); if (e) e.innerHTML = ''; });
  try { const v = await bibleText(ref); vtxt = v.verses.map(x => x.t).join(' ') || v.text || ''; $('#vt', b).innerHTML = verseHTML(v); }
  catch (e) { try { const g = await glossVerse(ref); if (g) { vtxt = g; $('#vt', b).innerHTML = `${esc(g)}<br><span class="small muted">Word-for-word English from the Hebrew/Greek (the World English Bible text needs a connection).</span>`; return; } } catch {}
    $('#vt', b).innerHTML = `<span class="small muted">${e.status === 429 ? 'The free Bible text service is busy (rate limit). Wait a few seconds and try again, or' : 'Verse text could not be loaded here.'} Use the link below to read ${esc(ref)} in the World English Bible.</span>`; }
}
document.addEventListener('click', e => {
  const g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); if (dlg.open) dlg.close(); go(g.dataset.go); return; }
  const cq = e.target.closest('[data-cq]'); if (cq && !location.hash.includes('concordance')) { e.preventDefault(); try { sessionStorage.setItem('bpt:cq', cq.dataset.cq); } catch {} go('concordance'); return; }
  const v = e.target.closest('[data-verse]'); if (v) { e.preventDefault(); openVerse(v.dataset.verse, v.dataset.ctx); }
});
function go(h) { if (location.hash.slice(1) === h) render(); else location.hash = h; }

/* ---------------- shared bits ---------------- */
const stBadge = s => `<span class="st ${s}" title="${esc(STATUS[s]?.[1] || '')}">${esc(STATUS[s]?.[0] || s)}</span>`;
const prBadge = s => `<span class="st ${s}" title="${esc(PREC[s]?.[1] || '')}">${esc(PREC[s]?.[0] || s)}</span>`;
const refBtn = (r, ctx = '') => `<button class="vref" data-verse="${esc(r)}" data-ctx="${esc(ctx)}">${esc(r)}</button>`;
const monogram = n => esc(n.replace(/^(The|Mount|Sea of|Valley of)\s+/i, '').slice(0, 1));
function placeCard(p) {
  const cats = (p.cat || []).map(c => CATS.find(x => x[0] === c)?.[1]).filter(Boolean).slice(0, 3);
  return `<button class="pcard" data-go="place-${p.id}" data-wiki="${esc(p.wiki || p.n)}"><div class="ph"><div class="mono">${monogram(p.n)}</div></div><div class="bd"><h3>${esc(p.n)}</h3><p>${esc(p.mn && p.mn !== p.n ? p.mn + ' · ' : '')}${esc((p.loc || '').split(/[,;.]/)[0])}</p><div class="tags">${cats.map(c => `<span class="tag">${esc(c)}</span>`).join('')}</div></div></button>`;
}
const IMGS = window.JOM_IMAGES || {};
const localImg = id => { const x = IMGS[id]; return x ? { src: x.f, author: x.a, license: x.l, licenseUrl: x.lu, page: x.u, title: '', desc: '' } : null; };
async function fillCardImages(root) {
  const cards = $$('[data-wiki]', root); if (!cards.length) return;
  for (const c of cards) { const id = (c.dataset.go || '').replace(/^place-/, '') || Object.keys(IMGS).find(k => byId[k] && (byId[k].wiki || byId[k].n) === c.dataset.wiki); const im = localImg(id); const ph = $('.ph', c);
    if (im && ph && !$('img', ph)) { const img = new Image(); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.src = im.src; img.title = 'Photo: ' + (im.author || 'Wikimedia Commons') + (im.license ? ' (' + im.license + ')' : ''); ph.prepend(img); c.dataset.wiki = ''; } }
  if (!$$('[data-wiki]', root).some(c => c.dataset.wiki)) return;
  const imgs = await leadImages(cards.map(c => c.dataset.wiki));
  for (const c of cards) { const im = imgs[c.dataset.wiki]; const ph = $('.ph', c); if (im && ph && !$('img', ph)) { const img = new Image(); img.alt = ''; img.loading = 'lazy'; img.src = im.src; img.title = 'Photo: ' + (im.author || 'Wikimedia Commons') + (im.license ? ' (' + im.license + ')' : ''); ph.prepend(img); } }
}
function discsFor(pid) { return DISCS.filter(d => d.place === pid || (d.also || []).includes(pid)); }
function journeysWith(pid) { return JOURNEYS.filter(j => j.stops.some(s => s[0] === pid)); }
/* the top bar has a few clear sections; every older page name is lit under the section it belongs to */
const NAV_OF = { read: 'bible', study: 'bible', concordance: 'bible', gospel: 'discover', teachings: 'discover', library: 'profile', home: 'home', 'hub-read': 'bible', 'hub-grace': 'discover', 'hub-grow': 'discover', 'hub-explore': 'discover', 'hub-connect': 'community', 'hub-share': 'community',
  plans: 'discover', quiz: 'discover', community: 'community', gallery: 'community', love: 'community', atlas: 'discover', journeys: 'discover', discoveries: 'discover', timeline: 'discover' };
function setNav(name) { const k = NAV_OF[name] || name; $$('.nav button').forEach(b => { if (k && b.dataset.go === k) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }); }
function nearest(p, n = 6, maxKm = 120) { return PLACES.filter(o => o.id !== p.id).map(o => ({ o, d: km(p, o) })).filter(x => x.d <= maxKm).sort((a, b) => a.d - b.d).slice(0, n); }

/* ---------------- views ---------------- */
function heroSVG() {
  const rays = Array.from({ length: 18 }, (_, i) => { const a = (-80 + i * 9.4) * Math.PI / 180, b = a + 0.05 + (i % 3) * 0.02, R = 1400;
    return `<path d="M1060 330 L${(1060 + Math.sin(a) * R).toFixed(0)} ${(330 - Math.cos(a) * R).toFixed(0)} L${(1060 + Math.sin(b) * R).toFixed(0)} ${(330 - Math.cos(b) * R).toFixed(0)}Z" opacity="${(0.05 + (i % 4) * 0.03).toFixed(2)}"/>`; }).join('');
  return `<svg viewBox="${innerWidth < 760 ? '640 0 840 800' : '0 0 1600 800'}" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#02080d"/><stop offset=".45" stop-color="#0b2430"/><stop offset=".75" stop-color="#6b4a1c"/><stop offset="1" stop-color="#d98d2b"/></linearGradient>
  <radialGradient id="sun" cx="1060" cy="330" r="520" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff6d8"/><stop offset=".08" stop-color="#ffd88a" stop-opacity=".95"/><stop offset=".3" stop-color="#ffb347" stop-opacity=".45"/><stop offset="1" stop-color="#ff9a2b" stop-opacity="0"/></radialGradient>
  <filter id="clouds" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".0026 .009" numOctaves="6" seed="7"/><feColorMatrix values="0 0 0 0 .05  0 0 0 0 .1  0 0 0 0 .13  0 0 0 2.6 -1.15"/></filter>
  <filter id="cloudsLit" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".004 .014" numOctaves="5" seed="3"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 .72  0 0 0 0 .35  0 0 0 2.2 -1.1"/></filter>
  <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".9 .03" numOctaves="3" seed="2"/><feColorMatrix values="0 0 0 0 .16  0 0 0 0 .1  0 0 0 0 .05  0 0 0 .45 0"/><feComposite in2="SourceGraphic" operator="in"/></filter>
  <filter id="blur"><feGaussianBlur stdDeviation="3"/></filter>
  <linearGradient id="rim" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="#ffcf7a" stop-opacity=".9"/><stop offset=".12" stop-color="#ffcf7a" stop-opacity="0"/></linearGradient>
  <radialGradient id="vig" cx=".5" cy=".5" r=".75"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".75"/></radialGradient></defs>
  <rect width="1600" height="800" fill="url(#sky)"/>
  <rect width="1600" height="800" fill="url(#sun)"/>
  <g fill="#ffe2a6">${rays}</g>
  <rect width="1600" height="560" filter="url(#cloudsLit)" opacity=".55"/>
  <rect width="1600" height="620" filter="url(#clouds)"/>
  <rect width="1600" height="800" fill="url(#sun)" opacity=".7"/>
  <g fill="#fff">${Array.from({ length: 30 }, (_, i) => `<circle cx="${(i * 397) % 900}" cy="${(i * 131) % 180}" r="${i % 5 ? .7 : 1.3}" opacity=".5"/>`).join('')}</g>
  <path d="M0 660 C220 610 420 640 640 600 S960 560 1110 572 1380 610 1600 590 V800 H0Z" fill="#120c06"/>
  <path d="M640 600 C760 560 900 548 1060 556 C1180 562 1300 590 1420 610" fill="none" stroke="#ffb347" stroke-width="2" opacity=".55" filter="url(#blur)"/>
  <g transform="translate(1060 0)">
    <path d="M-18 150 L18 150 L20 562 L-20 562Z" fill="#0d0805"/>
    <path d="M-128 240 L128 236 L128 268 L-128 272Z" fill="#0d0805"/>
    <path d="M-18 150 L18 150 L20 562 L-20 562Z M-128 240 L128 236 L128 268 L-128 272Z" filter="url(#grain)" fill="#000"/>
    <path d="M-18 150 L18 150 L20 562 L-20 562Z M-128 240 L128 236 L128 268 L-128 272Z" fill="url(#rim)"/>
    <path d="M-18 150 L18 150 M-128 240 L128 236" stroke="#ffd88a" stroke-width="1.5" opacity=".7"/>
  </g>
  <path d="M0 720 C300 680 600 700 900 690 S1400 700 1600 680 V800 H0Z" fill="#070402"/>
  <rect width="1600" height="800" fill="url(#vig)"/></svg>`;
}
/* hero picture: a self-hosted file first (img/hero.webp), else a dramatic cross photo from Wikimedia Commons */
const HERO_KIND = innerHeight >= innerWidth ? 'cross' : 'stripes', HERO_FILE = `img/hero-${HERO_KIND}.webp`, HERO_CREDIT = '';
const HERO_ALT = { cross: 'A rugged wooden cross on a hill above Jerusalem, blood-stained and marked with nail holes, with “For You” scratched into it, as light breaks through the clouds', stripes: 'The whipping post, stained with blood, with “By his stripes you were healed” carved in the stone, below Jerusalem' };
async function heroCrossImage() {
  const local = await new Promise(r => { const i = new Image(); i.onload = () => r(i.naturalWidth > 0); i.onerror = () => r(false); i.src = HERO_FILE; });
  if (local) return { src: HERO_FILE, local: true };
  if (!(await isLive())) return null;
  try { const c = JSON.parse(localStorage.getItem('jom:heroCross') || 'null'); if (c && c.src && Date.now() - c.t < 7 * 864e5) return c; } catch {}
  const OK = /\b(cross|crucifix|calvary|golgotha|kreuz|gipfelkreuz|croix|cruz|krzyż)\b/i, NO = /\b(red cross|grave|gravestone|cemetery|tomb|pharmacy|road|traffic|railway|stitch|swiss|flag|hospital|church interior|necklace|pendant|tattoo|celtic knot|cross-section|crossing)\b/i;
  for (const q of ['Christian cross silhouette sunset', 'wooden cross hill sunset', 'cross silhouette dramatic sky', 'Gipfelkreuz Sonnenuntergang']) {
    try { const j = await getJSON(CAPI + `&action=query&generator=search&gsrnamespace=6&gsrlimit=40&gsrsearch=${encodeURIComponent(q + ' filetype:bitmap')}&prop=imageinfo&iiprop=url|extmetadata|mime|size&iiurlwidth=1920&iiextmetadatafilter=${META}`);
      const pick = (j?.query?.pages || []).sort((a, b) => (a.index || 0) - (b.index || 0)).map(imgFromInfo)
        .filter(im => goodImg(im) && im.w >= 1400 && im.h && im.w / im.h >= 1.25 && OK.test(im.title) && !NO.test(im.title + ' ' + im.desc))[0];
      if (pick) { try { localStorage.setItem('jom:heroCross', JSON.stringify({ ...pick, t: Date.now() })); } catch {} return pick; }
    } catch {}
  }
  return null;
}
/* ---------- one matching line-icon set (aqua to gold), used in the tab bar, menu and home shortcuts ---------- */
const ICN = {
  home: 'M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10', bible: 'M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3M12 6.5v6M9.5 9h5',
  cross: 'M12 3v18M6.5 8.5h11', chat: 'M4 5h16v11H9.5L5 20v-4H4z', menu: 'M4 7h16M4 12h16M4 17h16', plans: 'M4 6h16v14H4zM4 10.5h16M8.5 3v5M15.5 3v5M8 14h3',
  pray: 'M12 4.5c-1.4 2-3 4.6-3 7.5v3.5L6 20M12 4.5c1.4 2 3 4.6 3 7.5v3.5l3 4.5M12 4.5V16', play: 'M3 5h18v12H3zM10 8.5l4.5 2.5-4.5 2.5zM8 20.5h8',
  map: 'M3 6.5l6-3 6 3 6-3v14l-6 3-6-3-6 3zM9 3.5v14M15 6.5v14', heart: 'M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0 1 12 7.3a4.2 4.2 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z',
  help: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM5.6 5.6l3.6 3.6M14.8 14.8l3.6 3.6M18.4 5.6l-3.6 3.6M9.2 14.8l-3.6 3.6',
  shield: 'M12 3l7.5 3v5.5c0 4.7-3.3 8.2-7.5 9.5-4.2-1.3-7.5-4.8-7.5-9.5V6zM8.8 12l2.2 2.2 4.4-4.4', star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z',
  user: 'M12 12a4 4 0 1 0 0-8a4 4 0 1 0 0 8zM4.5 20.5c1-3.8 4-5.8 7.5-5.8s6.5 2 7.5 5.8', kids: 'M12 3a5 5 0 0 1 5 5c0 3.6-2.8 6.2-5 6.2S7 11.6 7 8a5 5 0 0 1 5-5zM12 14.2l-1.2 1.8h2.4zM12 16c0 1.8 1.6 2.6 0 5',
  share: 'M18 8a3 3 0 1 0 0-6a3 3 0 1 0 0 6zM6 15a3 3 0 1 0 0-6a3 3 0 1 0 0 6zM18 22a3 3 0 1 0 0-6a3 3 0 1 0 0 6zM8.6 13.5l6.8 4M15.4 6.5l-6.8 4',
  sun: 'M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM12 2.5v2M12 19.5v2M4.6 4.6L6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4'
};
const ico = n => ICN[n] ? `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICN[n]}"/></svg>` : '';
function fillIcons(root = document) { root.querySelectorAll('[data-ic]').forEach(el => { if (!el.firstChild) el.innerHTML = ico(el.dataset.ic); }); }

async function viewHome() {
  setNav('home'); document.title = 'Just One More Lord — Explore the world of the Bible';
  main.innerHTML = `
  <section class="hero homehero"><div class="bg">${heroSVG()}</div><div class="credit" id="heroCredit" hidden></div>
    <div class="wrap in">${greetHTML()}${homeSearchHTML()}</div></section>
  ${homeJomHTML()}
  ${homeNextHTML()}
  <div id="votdslot"></div>
  ${homeFeelHTML()}
  ${homePrayerHTML()}
  ${homeRecentHTML()}
  <section class="band homeall"><div class="wrap"><button class="homeallbtn" data-menu="1"><span aria-hidden="true">☰</span><span><b>Everything in the app</b><span>Bible places, journeys, study tools, kids' corner, friends and more.</span></span><span aria-hidden="true">→</span></button>
    <div class="linkrow homeshare"><button class="btn ghost sm" data-go="invite">🔗 Share the app with a friend</button></div></div></section>`;
  wireHomeSearch(); wireFeelPop(main);
  const hb = $('.hero .bg'), im = await heroCrossImage();
  if (im && hb) { const img = new Image(); img.alt = im.local ? HERO_ALT[HERO_KIND] : 'The cross'; img.onload = () => { img.classList.add('on'); $('.hero .bg svg')?.remove(); }; img.src = im.src; hb.prepend(img); hb.style.setProperty('--hero-img', `url("${im.src}")`);
    const c = $('#heroCredit'); c.hidden = !(im.local ? HERO_CREDIT : 1); c.innerHTML = im.local ? esc(HERO_CREDIT) : 'Photo: ' + credit(im); if (im.local) heroLife(hb, HERO_KIND); heroSlides(hb, img); }
  heroVideo(hb);
}
/* moving wallpaper: the home picture and the Passion pictures take turns, each slowly pushing in, crossfading every 7 seconds */
const HERO_WALL = [
  ['img/wall/carry-cross.webp', '44% 40%', 'Jesus carrying the cross up the hill to Golgotha'],
  ['img/wall/crown-thorns.webp', '55% 35%', 'The crown of thorns pressed onto the head of Jesus'],
  ['img/wall/stripes.webp', '42% 40%', 'Jesus scourged at the whipping post. By his stripes you were healed'],
  ['img/wall/mocked.webp', '30% 40%', 'Jesus mocked and spat upon, for you']];
function heroSlides(hb, first) {
  if (!hb || !first || hb.dataset.slides) return; hb.dataset.slides = '1'; hb.classList.add('slides'); first.classList.add('hs');
  const list = [first]; let cur = 0;
  const add = () => { for (const [src, pos, alt] of HERO_WALL) { const i = new Image(); i.className = 'hs w'; i.alt = alt; i.decoding = 'async'; i.style.objectPosition = pos; i.src = src; first.after(i); list.push(i); } };
  if (first.complete) add(); else first.addEventListener('load', add, { once: true });
  const tick = setInterval(() => {
    if (!hb.isConnected) return clearInterval(tick); if (document.hidden || list.length < 2) return;
    let n = cur; do { n = (n + 1) % list.length; } while (n !== cur && !(list[n].complete && list[n].naturalWidth));
    if (n === cur) return; const nx = list[n];
    nx.style.animation = 'none'; void nx.offsetWidth; nx.style.animation = ''; // restart the slow push-in
    nx.classList.add('on'); list[cur].classList.remove('on'); hb.style.setProperty('--hero-img', `url("${nx.getAttribute('src')}")`); cur = n;
  }, 7000);
}
/* the home picture comes alive: a 7-second slow push-in, a breathing shaft of light and dust drifting in it */
function heroLife(hb, kind) {
  if (!hb || $('.hlight', hb)) return; hb.classList.add('alive', 'k-' + kind);
  hb.insertAdjacentHTML('beforeend', '<div class="hlight" aria-hidden="true"></div><canvas class="hdust" aria-hidden="true"></canvas>');
  if (PREF.rm || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const cv = $('.hdust', hb), x = cv.getContext('2d'); let W = 0, H = 0, raf = 0; const t0 = performance.now(), T = 7;
  const src = kind === 'cross' ? [.78, .05] : [.4, .12];
  const motes = Array.from({ length: 46 }, (_, i) => ({ a: (i * 97 % 100) / 100, d: (i * 61 % 100) / 100, r: .6 + (i * 37 % 10) / 7, n: 1 + i % 2, ph: (i * 13 % 7) }));
  const size = () => { const r = cv.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2); W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr; x.setTransform(dpr, 0, 0, dpr, 0, 0); };
  const frame = now => { if (!cv.isConnected) return; const f = (((now - t0) / 1000) % T) / T, w = f * 6.2832; x.clearRect(0, 0, W, H);
    for (const m of motes) { const k = ((m.d + f * m.n) % 1), ang = (kind === 'cross' ? 2.1 : 1.35) + (m.a - .5) * .5, dist = k * H * 1.05;
      const px = src[0] * W + Math.cos(ang) * dist + Math.sin(w + m.ph) * 6, py = src[1] * H + Math.sin(ang) * dist, al = Math.sin(k * Math.PI) * (.35 + .4 * (.5 + .5 * Math.sin(w * 2 + m.ph)));
      x.fillStyle = `rgba(255,236,190,${al})`; x.beginPath(); x.arc(px, py, m.r, 0, 7); x.fill(); }
    raf = requestAnimationFrame(frame); };
  size(); new ResizeObserver(size).observe(cv); raf = requestAnimationFrame(frame);
  document.addEventListener('visibilitychange', () => { cancelAnimationFrame(raf); if (!document.hidden && cv.isConnected) raf = requestAnimationFrame(frame); });
}
/* silent looping video behind the home greeting (video/hero.mp4). Skipped for reduce-motion and data-saver; the picture stays as the fallback. */
const HERO_VIDEO = 'video/hero.mp4';
function heroVideo(hb) {
  if (!hb || $('video', hb)) return; const cn = navigator.connection || {};
  if (PREF.rm || matchMedia('(prefers-reduced-motion: reduce)').matches || cn.saveData || /(^|-)2g$/.test(cn.effectiveType || '')) return;
  const v = document.createElement('video'); Object.assign(v, { muted: true, defaultMuted: true, loop: true, autoplay: true, playsInline: true, preload: 'auto' });
  ['muted', 'playsinline', 'webkit-playsinline', 'disablepictureinpicture'].forEach(a => v.setAttribute(a, '')); v.setAttribute('aria-hidden', 'true'); v.tabIndex = -1;
  v.onerror = () => v.remove(); v.addEventListener('playing', () => { v.classList.add('on'); hb.classList.add('hasvid'); const c = $('#heroCredit'); if (c) c.hidden = true; }, { once: true });
  v.src = HERO_VIDEO; hb.prepend(v); v.play?.().catch(() => {});
}
/* the home greeting: personal, grace-first */
function greetHTML() {
  const hr = new Date().getHours(), part = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
  let nm = ''; try { nm = String((typeof AUTH === 'object' && AUTH.profile?.name) || MY.name || '').trim().split(/\s+/)[0]; } catch {}
  const st = (() => { try { return streak(); } catch { return 0; } })();
  const LINES = ['Forgiven, made new and never alone. It is finished.', 'Nothing can separate you from the love of God (Romans 8:39).', 'You are his workmanship, created in Christ Jesus (Ephesians 2:10).', 'There is now no condemnation for you in Christ Jesus (Romans 8:1).', 'By his stripes you were healed (1 Peter 2:24).', 'You are a new creation. The old has gone (2 Corinthians 5:17).', 'The Father himself loves you (John 16:27).'];
  const line = LINES[(typeof dayIndex === 'function' ? dayIndex() : new Date().getDate()) % LINES.length];
  return `<p class="kicker eyebrow"><span class="ico-sm">${ico('sun')}</span>${part}${st ? ` <span class="streakchip">🔥 ${st}-day streak</span>` : ''}</p>
    <h1 class="greet">${nm ? esc(nm) + ', you' : 'You'} are <span class="neon-txt">loved.</span></h1>
    <p class="glede">${esc(line)}</p><p class="livenow" id="liveNow" hidden></p>`;
}
/* quick shortcuts under the hero: continue reading first */
function homeQuick() {
  let last = ''; try { last = MY.last || ''; } catch {}
  const [lc, lch] = String(last).split('.'); const bn = lc && conc.byCode?.[lc]?.name;
  if (lc && !bn) loadConc().then(() => { const el = $('#qcont'), nm = conc.byCode?.[lc]?.name; if (el && nm) el.querySelector('.ql').textContent = `Continue ${nm} ${lch}`; }).catch(() => {});
  const Q = [[last ? 'read-' + last : 'read', 'bible', last ? `Continue ${bn ? bn + ' ' + lch : 'reading'}` : 'Read the Bible'], ['gospel', 'cross', 'Grace'], ['teachings', 'play', 'Teachings'], ['plans', 'plans', 'Reading plans'], ['prayer', 'pray', 'Prayer'], ['library', 'star', 'Saved']];
  return `<section class="band quickband"><div class="wrap"><h2 class="quickh">Where would you like to go?</h2><div class="quickgrid six">${Q.map(([g, ic, l], i) => `<button data-go="${g}"${i ? '' : ' id="qcont"'}>${ico(ic)}<span class="ql">${esc(l)}</span></button>`).join('')}</div></div></section>`;
}
/* the places, archaeology and journeys (moved off the home screen so it stays short) */
async function viewExplore() {
  setNav('atlas'); document.title = 'Explore the Bible lands — Just One More Lord';
  const feat = ['jerusalem','bethlehem','nazareth','capernaum','sea-of-galilee','jericho','ephesus','babylon'].map(id => byId[id]).filter(Boolean);
  main.innerHTML = `<section class="band"><div class="wrap"><p class="kicker">Explore the places · discover the evidence</p><h1>The Bible <span class="neon-txt">lands</span></h1>
    <p class="lead">What each place looks like today, where it is, what archaeologists found there and how it connects to Scripture.</p>
    <form class="bigsearch" id="bigSearch" role="search"><label class="sr" for="bq">Search for a Bible place</label><input id="bq" type="search" placeholder="Try Capernaum, Ninevah, Sinai, Ephesus…" spellcheck="false"><button class="btn" type="submit">Search</button></form>
    <div class="linkrow" style="margin-top:12px"><button class="btn ghost sm" data-go="atlas">🧭 Atlas</button><button class="btn ghost sm" data-go="places">🌍 All 1,300 places</button><button class="btn ghost sm" data-go="near">📍 Near me</button><button class="btn ghost sm" data-go="people">👥 People</button><button class="btn ghost sm" data-go="kingdoms">🗺 Kingdoms</button><button class="btn ghost sm" data-go="museums">🏛 Museums</button></div></div></section>
  <section class="band"><div class="wrap"><div class="sh"><div><h2>Featured places</h2><p>Each page brings together photographs of the site today, an interactive map, the Bible passages, documented discoveries, a timeline and sources.</p></div><button class="btn ghost" data-go="atlas">Open the atlas</button></div>
    <div class="grid" id="feat">${feat.map(placeCard).join('')}</div></div></section>
  <section class="band" style="background:var(--bg2)"><div class="wrap"><div class="sh"><div><h2>How the evidence is graded</h2><p>Every archaeological entry carries one of five labels, so you can see at a glance what a find shows and what remains debated. Archaeology is kept separate from theological interpretation.</p></div><button class="btn ghost" data-go="discoveries">Browse ${DISCS.length} discoveries</button></div>
    <div class="legend5">${Object.entries(STATUS).map(([k, v]) => `<div>${stBadge(k)}<p>${esc(v[1])}</p><p class="small"><b>${DISCS.filter(d => d.status === k).length}</b> entries</p></div>`).join('')}</div></div></section>
  <section class="band"><div class="wrap"><div class="sh"><div><h2>Journeys through Scripture</h2><p>Follow Abraham, the Exodus, Jesus\' ministry, Paul\'s voyages and the apostles across the map.</p></div><button class="btn ghost" data-go="journeys">All journeys</button></div>
    <div class="grid">${JOURNEYS.slice(0, 4).map(journeyCard).join('')}</div></div></section>
  <section class="band" style="background:var(--bg2)"><div class="wrap"><div class="sh"><div><h2>Strong's Concordance</h2><p>Look up any English word to find the Hebrew and Greek words behind it, their meanings and every verse where they occur, with a word-by-word view of each verse.</p></div><button class="btn" data-go="concordance">Open the concordance</button></div>
    <div class="chips">${[['love','אָהַב · ἀγαπάω'],['peace','שָׁלוֹם · εἰρήνη'],['grace','חֵן · χάρις'],['word','דָּבָר · λόγος']].map(([w, o]) => `<button class="chip" data-cq="${w}"><b>${w}</b> <span class="muted">${o}</span></button>`).join('')}</div></div></section>
  <section class="band"><div class="wrap"><div class="sh"><div><h2>Browse all ${PLACES.length} places</h2><p>Cities, mountains, seas, regions and journey stops — or search above for any of the 1,300+ places named in the Bible.</p></div></div>
    <div class="chips" id="cats" role="group" aria-label="Filter places">${CATS.map(([k, l], i) => `<button class="chip" data-cat="${k}" aria-pressed="${i === 0}">${esc(l)}</button>`).join('')}</div>
    <div class="grid" id="allp" style="margin-top:18px"></div></div></section>`;
  const allp = $('#allp'); let cur = 'all', shown = 24;
  const showCat = (c, n = 24) => { cur = c; shown = n; const list = PLACES.filter(p => c === 'all' || (p.cat || []).includes(c)); allp.innerHTML = list.slice(0, n).map(placeCard).join(''); fillCardImages(allp);
    $('#allmore').hidden = list.length <= n; $('#allmore').textContent = `Show more places (${list.length - n} more)`; };
  allp.insertAdjacentHTML('afterend', '<div class="linkrow" style="margin-top:16px;justify-content:center"><button class="btn ghost" id="allmore">Show more</button></div>');
  $('#allmore').onclick = () => showCat(cur, shown + 24);
  $('#cats').onclick = e => { const b = e.target.closest('[data-cat]'); if (!b) return; $$('#cats .chip').forEach(x => x.setAttribute('aria-pressed', x === b)); showCat(b.dataset.cat); };
  showCat('all');
  $('#bigSearch').onsubmit = e => { e.preventDefault(); doSearch($('#bq').value); };
  attachSuggest($('#bq'));
  fillCardImages($('#feat'));
}
function journeyCard(j) {
  const pts = j.stops.map(s => byId[s[0]]).filter(Boolean);
  const la0 = Math.min(...pts.map(p => p.lat)), la1 = Math.max(...pts.map(p => p.lat)), lo0 = Math.min(...pts.map(p => p.lon)), lo1 = Math.max(...pts.map(p => p.lon));
  const W = 300, H = 90, k = Math.cos((la0 + la1) / 2 * Math.PI / 180), s = Math.min((W - 20) / Math.max((lo1 - lo0) * k, .01), (H - 20) / Math.max(la1 - la0, .01));
  const ox = (W - (lo1 - lo0) * k * s) / 2, oy = (H - (la1 - la0) * s) / 2, P = p => `${(ox + (p.lon - lo0) * k * s).toFixed(1)},${(H - oy - (p.lat - la0) * s).toFixed(1)}`;
  return `<button class="jcard" data-go="journey-${j.id}"><svg viewBox="0 0 ${W} ${H}" aria-hidden="true"><polyline points="${pts.map(P).join(' ')}" fill="none" stroke="${j.color}" stroke-width="2.5" stroke-linejoin="round"/>${pts.map(p => `<circle cx="${P(p).split(',')[0]}" cy="${P(p).split(',')[1]}" r="3.5" fill="${j.color}" stroke="#020a10" stroke-width="1.5"/>`).join('')}</svg><h3>${esc(j.n)}</h3><p class="muted small" style="margin:0">${esc(j.ref)} · ${j.stops.length} stages</p></button>`;
}

async function viewPlace(id, focusDisc) {
  const p = byId[id]; if (!p) return viewNotFound();
  setNav(''); document.title = `${p.n} — Just One More Lord`;
  const ds = discsFor(p.id), js = journeysWith(p.id), near = nearest(p);
  const secs = [['ov','Overview'],['photos','Photographs'],['map','Map'],['bible','Bible references'],['arch','Discoveries'],['time','Timeline'],['hist','History'],['related','Related'],['src','Sources']];
  main.innerHTML = `
  <section class="phero"><div class="bg" id="pbg"></div><div class="wrap in"><div class="crumbs"><button data-go="home">Explore</button> › ${esc((p.cat || []).includes('ot') && (p.cat || []).includes('nt') ? 'Old and New Testament' : (p.cat || []).includes('nt') ? 'New Testament' : 'Old Testament')} › ${esc(p.ty || 'Place')}</div>
    <h1>${esc(p.n)}</h1><p class="sub">${esc(p.mn || '')}${p.loc ? ' · ' + esc(p.loc) : ''}</p><div class="tags" style="margin-top:12px">${prBadge(p.pr || 'probable')}${(p.alt || []).slice(0, 5).map(a => `<span class="tag">${esc(a)}</span>`).join('')}</div></div></section>
  <nav class="rail" aria-label="Sections"><div class="scroll">${secs.map(([k, l], i) => `<button data-sec="${k}" aria-current="${i === 0}">${esc(l)}</button>`).join('')}</div></nav>
  <section class="sec" id="s-ov"><div class="wrap two"><div><p class="lead">${esc(p.sum || '')}</p>
    <dl class="facts"><div><dt>Biblical name</dt><dd>${esc(p.bn || p.n)}</dd></div><div><dt>Modern name</dt><dd>${esc(p.mn || '—')}</dd></div><div><dt>Where it is today</dt><dd>${esc(p.loc || '—')}</dd></div><div><dt>Coordinates</dt><dd>${p.lat.toFixed(4)}° N, ${p.lon.toFixed(4)}° E <span class="small muted">(${esc(PREC[p.pr]?.[0] || '')})</span></dd></div></dl>
    <div class="statrow"><div><b>${(p.v || []).length}</b><span>Bible passages</span></div><div><b>${ds.length}</b><span>Documented discoveries</span></div><div><b>${js.length}</b><span>Journeys through here</span></div></div></div>
    <aside class="wikibox" id="wikibox"><h3>From Wikipedia</h3><p class="muted small"><span class="spin sk-on"></span>Loading summary…</p></aside></div></section>
  <section class="sec" id="s-photos"><div class="wrap"><div class="sh"><div><h2>The place today</h2><p>Real photographs taken at and around the site, from Wikimedia Commons. Each shows its photographer and licence.</p></div></div><div id="gal"><p class="muted"><span class="spin"></span>Finding photographs…</p></div>
    <div class="linkrow"><a class="btn ghost sm" href="${commonsSearchLink(p.n)}" target="_blank" rel="noopener">More on Wikimedia Commons ↗</a><a class="btn ghost sm" href="https://www.mapillary.com/app/?lat=${p.lat}&lng=${p.lon}&z=15" target="_blank" rel="noopener">Street-level imagery (Mapillary) ↗</a><a class="btn ghost sm" href="https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${p.lat},${p.lon}" target="_blank" rel="noopener">Google Street View ↗</a></div></div></section>
  <section class="sec" id="s-map"><div class="wrap"><div class="sh"><div><h2>Interactive map</h2><p>Switch between map, satellite and terrain views with the layer button. Diamonds mark documented discoveries; green dots are archaeological sites recorded in Wikidata.</p></div></div>
    <div class="mapbox" id="pmap"></div><div class="maplegend" id="mlg"><span><span class="dot" style="background:#fff;box-shadow:0 0 0 2px var(--gold)"></span> ${esc(p.n)}</span><label><input type="checkbox" data-g="Discoveries" checked><span class="dot" style="background:var(--clay);border-radius:2px"></span> Discoveries (${ds.length})</label><label><input type="checkbox" data-g="Nearby Bible places" checked><span class="dot" style="background:var(--sky)"></span> Nearby Bible places</label><label><input type="checkbox" data-g="Archaeological sites (Wikidata)" checked><span class="dot" style="background:var(--olive)"></span> Archaeological sites <span id="siteCount"></span></label></div>
    <div class="linkrow"><a class="btn ghost sm" href="https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=14/${p.lat}/${p.lon}" target="_blank" rel="noopener">OpenStreetMap ↗</a><a class="btn ghost sm" href="https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}" target="_blank" rel="noopener">Google Maps ↗</a></div></div></section>
  <section class="sec" id="s-bible"><div class="wrap"><div class="sh"><div><h2>Bible references</h2><p>Select a reference to read it in the World English Bible (public domain). Context notes summarise what happens there in the biblical account.</p></div><button class="btn ghost sm" id="loadAll">Show all verse texts</button></div>
    <div class="verses" id="vlist">${(p.v || []).map((v, i) => `<div class="verse"><div class="row">${refBtn(v[0], v[1])}<span>${esc(v[1])}</span></div><div class="vtext" id="vt-${i}" hidden></div><div class="small" style="margin-top:6px"><a class="vlink" href="${gwLink(v[0])}" target="_blank" rel="noopener">Read in context ↗</a></div></div>`).join('') || '<p class="empty">No curated references.</p>'}</div>
    <div id="morerefs"></div></div></section>
  <section class="sec" id="s-arch"><div class="wrap"><div class="sh"><div><h2>Archaeological discoveries</h2><p>Documented finds at or connected with ${esc(p.n)}. Each is graded, dated, attributed and sourced. Hover a label to see what it means.</p></div></div>
    <div class="dlist" id="dl">${ds.map(discCard).join('') || `<p class="empty">No discoveries are curated for this place yet. The map above lists archaeological sites recorded nearby in Wikidata, and the sources section links to further reading.</p>`}</div></div></section>
  <section class="sec" id="s-time"><div class="wrap"><div class="sh"><div><h2>Timeline</h2><p>Biblical events, rulers, discoveries and excavations in one sequence. Select a period to narrow it; dates before about 900 BC are approximate and debated.</p></div></div><div id="tlbox"></div></div></section>
  <section class="sec" id="s-hist"><div class="wrap two"><div class="prose"><h2>Biblical and modern history</h2>
    <h3>Historical importance</h3><p>${esc(p.hist || p.sum || '')}</p><h3>Biblical importance</h3><p>${esc(p.bib || p.sum || '')}</p>
    <h3>What remains visible today</h3><p>${esc(p.vis || '—')}</p>
    ${ds.length ? `<h3>Archaeological findings</h3><ul>${ds.map(d => `<li><button class="inl" data-disc="${d.id}">${esc(d.n)}</button> — ${stBadge(d.status)}</li>`).join('')}</ul>` : ''}</div>
    <div><h3 style="margin-bottom:10px">Who occupied the region</h3>${(p.civ || []).length ? `<ol class="tl" style="--x:0">${p.civ.map(c => `<li class="h"><span class="yr">${esc(yr(c[1]))}</span><span class="nd"></span><span class="tx"><b>${esc(c[0])}</b><span class="kd">${esc(yr(c[1]))} – ${c[2] >= 2026 ? 'today' : esc(yr(c[2]))}</span></span></li>`).join('')}</ol>` : '<p class="muted">Not recorded for this entry.</p>'}</div></div></section>
  <section class="sec" id="s-related"><div class="wrap"><h2>Related places</h2>
    <div class="grid" style="margin-top:16px" id="relg">${(p.rel || []).map(r => byId[r]).filter(Boolean).map(placeCard).join('')}</div>
    ${near.length ? `<h3 style="margin:28px 0 10px">Nearest places in this atlas</h3><div class="rlist">${near.map(x => `<button class="ritem" data-go="place-${x.o.id}"><div><b>${esc(x.o.n)}</b><span>${esc(x.o.sum || '')}</span></div><span class="tag">${x.d.toFixed(0)} km</span></button>`).join('')}</div>` : ''}
    ${js.length ? `<h3 style="margin:28px 0 10px">Journeys that pass through ${esc(p.n)}</h3><div class="grid">${js.map(journeyCard).join('')}</div>` : ''}</div></section>
  <section class="sec" id="s-src"><div class="wrap prose"><h2>Sources and further reading</h2><ul id="srcl">
    <li>Wikipedia: <a href="${wikiLink(p.wiki || p.n)}" target="_blank" rel="noopener">${esc(p.wiki || p.n)}</a> (summary text, CC BY-SA; the article\'s own citations point to excavation reports)</li>
    ${ds.map(d => `<li>${esc(d.n)}: <a href="${wikiLink(d.wiki)}" target="_blank" rel="noopener">Wikipedia — ${esc(d.wiki)}</a>${d.held ? `; held at ${esc(d.held)}` : ''}; <a href="${scholarLink(d.n + ' ' + (d.who || '').split(/[(;,.]/)[0])}" target="_blank" rel="noopener">search scholarly literature</a></li>`).join('')}
    <li>Photographs: <a href="${commonsSearchLink(p.n)}" target="_blank" rel="noopener">Wikimedia Commons</a> (licence on each image)</li>
    <li>Map data: <a href="https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=13/${p.lat}/${p.lon}" target="_blank" rel="noopener">OpenStreetMap</a>; archaeological sites from <a href="https://www.wikidata.org/" target="_blank" rel="noopener">Wikidata</a> (CC0)</li>
    <li>Scripture: World English Bible (public domain), via <a href="https://bible-api.com/" target="_blank" rel="noopener">bible-api.com</a></li>
    <li><a href="https://pleiades.stoa.org/search?SearchableText=${encodeURIComponent(p.n.replace(/\s*\(.*\)/, ''))}" target="_blank" rel="noopener">Pleiades gazetteer of ancient places</a> · <a href="https://www.openbible.info/geo/" target="_blank" rel="noopener">OpenBible.info Bible geocoding</a> · <a href="${scholarLink(p.n.replace(/\s*\(.*\)/, '') + ' excavation')}" target="_blank" rel="noopener">Google Scholar: excavation reports</a></li>
  </ul><p class="small muted">Spotted an error? Please report it with a source; corrections are welcome (see About & Sources).</p></div></section>`;
  // rail behaviour
  const rail = $('.rail'); rail.style.setProperty('--railTop', $('.top').offsetHeight + 'px');
  rail.onclick = e => { const b = e.target.closest('[data-sec]'); if (!b) return; $('#s-' + b.dataset.sec).scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };
  const io = new IntersectionObserver(es => { for (const en of es) if (en.isIntersecting) { const k = en.target.id.slice(2); $$('.rail button').forEach(b => b.setAttribute('aria-current', b.dataset.sec === k)); $(`.rail button[data-sec="${k}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } }, { rootMargin: '-40% 0px -55% 0px' });
  $$('.sec').forEach(s => io.observe(s));
  main.onclick = e => { const d = e.target.closest('[data-disc]'); if (d) { const el = $('#d-' + d.dataset.disc); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } };
  // timeline
  renderTimeline($('#tlbox'), p, ds);
  // verses (all)
  $('#loadAll').onclick = async e => { const btn = e.target; btn.disabled = true; btn.textContent = 'Loading…';
    for (let i = 0; i < (p.v || []).length; i++) { const box = $('#vt-' + i); if (!box) return; box.hidden = false; box.innerHTML = '<span class="spin"></span>';
      try { const v = await bibleText(p.v[i][0]); box.innerHTML = verseHTML(v); } catch (er) { box.innerHTML = `<span class="small muted">${er.status === 429 ? 'Rate limit reached — wait a moment and try again.' : 'Not available offline.'}</span>`; if (er.status === 429) break; }
      if (!store.get('web:' + p.v[i + 1]?.[0])) await new Promise(r => setTimeout(r, 2100)); }
    btn.textContent = 'Verse texts shown'; };
  if (focusDisc) setTimeout(() => $('#d-' + focusDisc)?.scrollIntoView({ block: 'start' }), 60);
  // map
  const markers = [{ lat: p.lat, lon: p.lon, label: p.n, sub: p.mn, kind: 'main', size: 18 }];
  const dm = ds.filter(d => d.lat && km(p, d) < 400).map(d => ({ lat: d.lat, lon: d.lon, label: d.n, sub: (STATUS[d.status]?.[0] || '') + ' · ' + d.date, kind: 'disc', onClick: () => $('#d-' + d.id)?.scrollIntoView({ behavior: 'smooth' }) }));
  const nm = near.map(x => ({ lat: x.o.lat, lon: x.o.lon, label: x.o.n, sub: `${x.d.toFixed(0)} km away`, kind: 'near', go: 'place-' + x.o.id }));
  const relLines = (p.rel || []).map(r => byId[r]).filter(o => o && km(p, o) < 150).map(o => ({ pts: [[p.lat, p.lon], [o.lat, o.lon]], color: '#8fb8ff', dash: '4 6', weight: 1.5 }));
  const mp = await makeMap($('#pmap'), { markers, lines: relLines, maxZoom: 13 });
  if (!$('#pmap')) return;
  if (dm.length) mp.add(dm, 'Discoveries'); if (nm.length) mp.add(nm, 'Nearby Bible places');
  $('#mlg').onchange = e => { const c = e.target.closest('[data-g]'); if (c) mp.toggle(c.dataset.g, c.checked); };
  // async live enrichments
  enrichPlace(p, mp);
}
async function enrichPlace(p, mp) {
  const live = await isLive(); const wb = $('#wikibox');
  if (!live) { if (wb) wb.innerHTML = `<h3>Further reading</h3><p class="small">Open the <a href="${wikiLink(p.wiki || p.n)}" target="_blank" rel="noopener">Wikipedia article on ${esc(p.wiki || p.n)}</a> for a fuller account and its references.</p>`;
    const g = $('#gal'); if (g) g.innerHTML = `<p class="empty">Photographs load live from Wikimedia Commons when the site is online. <a href="${commonsSearchLink(p.n)}" target="_blank" rel="noopener">Open photographs of ${esc(p.n)} on Commons ↗</a></p>`;
    $$('.dcard .noimg').forEach(n => n.textContent = 'Photograph loads when online'); return; }
  // summary + hero
  wikiSummary(p.wiki || p.n).then(async s => {
    if (!$('#wikibox')) return;
    if (s?.extract) $('#wikibox').innerHTML = `<h3>From Wikipedia</h3><p>${esc(s.extract)}</p><p class="small"><a href="${esc(s.content_urls?.desktop?.page || wikiLink(p.wiki))}" target="_blank" rel="noopener">Read the full article ↗</a> <span class="muted">· CC BY-SA</span></p>`;
    else $('#wikibox').innerHTML = `<h3>Further reading</h3><p class="small"><a href="${wikiLink(p.wiki || p.n)}" target="_blank" rel="noopener">Wikipedia: ${esc(p.wiki || p.n)} ↗</a></p>`;
    const f = fileFromUrl(s?.originalimage?.source || s?.thumbnail?.source);
    if (f) { const im = (await commonsInfo([f], 1600))[f.replace(/_/g, ' ')]; if (im && $('#pbg')) { $('#pbg').innerHTML = `<img src="${esc(im.src)}" alt="${esc(p.n)} today">`; $('.phero .in').insertAdjacentHTML('beforeend', `<p class="small" style="color:#d8ccb4;margin-top:10px">Photo: ${credit(im)}</p>`); } }
  });
  // gallery: geo-tagged photos around the site + text search
  (async () => {
    const radius = /lake|sea|river|valley|mountain|island|region/i.test(p.ty) ? 10000 : 3000;
    const [geo, txt] = await Promise.all([commonsGeo(p.lat, p.lon, radius), commonsSearch(p.n.replace(/\s*\(.*\)/, '') + (/(ancient|tel|mount|sea|river)/i.test(p.n) ? '' : ' ancient'), 18)]);
    const seen = new Set(), list = [];
    for (const im of [...geo, ...txt]) if (!seen.has(im.title)) { seen.add(im.title); list.push(im); }
    const g = $('#gal'); if (!g) return;
    if (!list.length) { g.innerHTML = `<p class="empty">No freely licensed photographs were found automatically. <a href="${commonsSearchLink(p.n)}" target="_blank" rel="noopener">Search Wikimedia Commons ↗</a></p>`; return; }
    const show = list.slice(0, 24);
    g.innerHTML = `<div class="gallery big">${show.map((im, i) => `<button data-i="${i}" aria-label="Open photo: ${esc(im.desc || im.title)}"><img src="${esc(im.src)}" alt="${esc(im.desc || im.title)}" loading="lazy"><span class="cap">${esc(im.author || '')}${im.license ? ' · ' + esc(im.license) : ''}</span></button>`).join('')}</div><p class="small muted" style="margin-top:8px">${list.length} photographs found (geotagged within ${radius / 1000} km, plus matching titles). Select one to enlarge and see its full credit.</p>`;
    g.onclick = e => { const b = e.target.closest('[data-i]'); if (b) lightbox(show, +b.dataset.i); };
  })();
  // discovery images
  (async () => { const ds = $$('.dcard[data-wiki]'); const imgs = await leadImages(ds.map(d => d.dataset.wiki));
    for (const d of ds) { const im = imgs[d.dataset.wiki], ph = $('.ph', d); if (!ph) continue;
      if (im) ph.innerHTML = `<img src="${esc(im.src)}" alt="${esc(im.desc || d.dataset.name)}" loading="lazy"><div class="credit">${credit(im)}</div>`;
      else ph.innerHTML = `<div class="noimg">No free photograph found automatically. <a href="${commonsSearchLink(d.dataset.name)}" target="_blank" rel="noopener">Search Commons ↗</a></div>`; } })();
  // nearby archaeological sites
  (async () => { const radius = /lake|sea|river|valley|mountain|region/i.test(p.ty) ? 25 : 12; const sites = await nearbyArchSites(p.lat, p.lon, radius);
    const sc = $('#siteCount'); if (sc) sc.textContent = `(${sites.length} within ${radius} km)`;
    if (sites.length && $('#pmap')) mp.add(sites.map(s => ({ lat: s.lat, lon: s.lon, label: s.name, sub: 'Archaeological site · Wikidata ' + s.q, kind: 'site', size: 11, url: s.article || 'https://www.wikidata.org/wiki/' + s.q })), 'Archaeological sites (Wikidata)'); })();
  // identifiers
  (async () => { const qid = await wikidataItem(p.wiki || p.n); if (!qid) return; const l = await wikidataLinks(qid); const ul = $('#srcl'); if (!ul) return;
    ul.insertAdjacentHTML('beforeend', `<li>Linked data: <a href="https://www.wikidata.org/wiki/${esc(qid)}" target="_blank" rel="noopener">Wikidata ${esc(qid)}</a>${l.pleiades ? ` · <a href="https://pleiades.stoa.org/places/${esc(l.pleiades)}" target="_blank" rel="noopener">Pleiades ${esc(l.pleiades)}</a>` : ''}${l.heritage?.length ? ` · Heritage status: ${esc(l.heritage.join(', '))}` : ''}</li>`); })();
  // more references from OpenBible gazetteer if loaded
  if (state.gaz) showGazRefs(p);
}
function showGazRefs(p) {
  const box = $('#morerefs'); if (!box || !state.gaz) return;
  const names = new Set([norm(p.n.replace(/\s*\(.*\)/, '')), ...(p.alt || []).map(norm)]);
  const hits = state.gaz.filter(g => names.has(norm(g.n)) && g.ll && km(p, { lat: g.ll[0], lon: g.ll[1] }) < 30);
  const have = new Set((p.v || []).map(v => v[0]));
  const refs = [...new Set(hits.flatMap(h => h.v))].filter(r => !have.has(r));
  if (refs.length) box.innerHTML = `<h3 style="margin:24px 0 10px">Every other verse naming ${esc(p.n)} <span class="small muted">(${refs.length}, from OpenBible.info)</span></h3><div class="chips">${refs.slice(0, 300).map(r => `<button class="chip" data-verse="${esc(r)}">${esc(r)}</button>`).join('')}</div>`;
}
function discCard(d) {
  const pl = byId[d.place];
  return `<article class="dcard" id="d-${d.id}" data-wiki="${esc(d.wiki)}" data-name="${esc(d.n)}"><div class="ph"><div class="noimg"><span class="spin"></span></div></div><div class="bd">
    <p class="kicker">${esc(d.kind)}${pl ? ` · <button class="inl" data-go="place-${pl.id}">${esc(pl.n)}</button>` : ''}</p><h3>${esc(d.n)}</h3>
    <div class="meta">${stBadge(d.status)}<span class="rel">${esc(RELN[d.rel] || d.rel)}</span></div>
    <dl><dt>What it shows</dt><dd>${esc(d.shows)}</dd><dt>Where found</dt><dd>${esc(d.found)}</dd><dt>Date / period</dt><dd>${esc(d.date)}</dd>
    <dt>Discovered by</dt><dd>${esc(d.who)}${d.exy ? ` <span class="muted">(${d.exy})</span>` : ''}</dd><dt>Held / visible at</dt><dd>${esc(d.held || '—')}</dd>
    <dt>Scholarly assessment</dt><dd>${esc(d.accepted)}</dd><dt>Bible passages</dt><dd>${(d.verses || []).map(v => refBtn(v)).join(' · ')}</dd>
    <dt>Sources</dt><dd><a href="${wikiLink(d.wiki)}" target="_blank" rel="noopener">Wikipedia: ${esc(d.wiki)} ↗</a> · <a href="${scholarLink(d.n)}" target="_blank" rel="noopener">Scholarly literature ↗</a></dd></dl></div></article>`;
}
function renderTimeline(box, p, ds) {
  const ev = [...(p.tl || []).map(t => ({ y: t[0], l: t[1], t: t[2], k: t[3] })),
    ...ds.filter(d => d.yr != null).map(d => ({ y: d.yr, l: d.date.split(/[;(]/)[0].trim(), t: d.n, k: 'd', disc: d.id })),
    ...ds.filter(d => d.exy && !(p.tl || []).some(t => t[0] === d.exy && t[3] === 'x')).map(d => ({ y: d.exy, l: String(d.exy), t: `${d.n} discovered (${(d.who || '').split(/[.;(]/)[0]}).`, k: 'x', disc: d.id }))]
    .sort((a, b) => a.y - b.y);
  if (!ev.length) { box.innerHTML = '<p class="empty">No timeline events recorded.</p>'; return; }
  const civ = p.civ || []; let kind = 'all', per = null;
  box.innerHTML = `${civ.length ? `<div class="ribbon" role="group" aria-label="Periods">${civ.map((c, i) => `<button data-per="${i}" aria-pressed="false"><b>${esc(c[0])}</b><span>${esc(yr(c[1]))} – ${c[2] >= 2026 ? 'today' : esc(yr(c[2]))}</span></button>`).join('')}</div>` : ''}
    <div class="chips" role="group" aria-label="Event types" style="margin:0 0 10px">${[['all', 'Everything'], ['b', 'Biblical accounts'], ['h', 'History & rulers'], ['d', 'Discoveries'], ['x', 'Excavations']].map(([k, l], i) => `<button class="chip" data-k="${k}" aria-pressed="${i === 0}">${esc(l)}</button>`).join('')}</div><ol class="tl" id="tlol"></ol>`;
  const draw = () => {
    const c = per != null ? civ[per] : null;
    const list = ev.filter(e => (kind === 'all' || e.k === kind) && (!c || (e.k === 'x' ? false : e.y >= c[1] && e.y <= c[2])));
    $('#tlol', box).innerHTML = list.map(e => `<li class="${e.k}"><span class="yr">${esc(e.l)}</span><span class="nd"></span><span class="tx">${e.disc ? `<button class="inl" data-disc="${e.disc}">${esc(e.t)}</button>` : esc(e.t)}<span class="kd">${esc(KINDLBL[e.k] || '')}</span></span></li>`).join('') || '<li><span></span><span></span><span class="tx muted">Nothing recorded for this filter.</span></li>';
  };
  box.onclick = e => { const k = e.target.closest('[data-k]'), pr = e.target.closest('[data-per]');
    if (k) { kind = k.dataset.k; $$('[data-k]', box).forEach(b => b.setAttribute('aria-pressed', b === k)); draw(); }
    if (pr) { const i = +pr.dataset.per; per = per === i ? null : i; $$('[data-per]', box).forEach(b => b.setAttribute('aria-pressed', +b.dataset.per === per)); draw(); } };
  draw();
}

async function viewAtlas() {
  setNav('atlas'); document.title = 'Atlas — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><h1>Atlas of Bible places</h1><p>All ${PLACES.length} curated places on one map. Select a marker to open its page. Filter by theme below.</p></div></div>
    <div class="chips" id="acats" style="margin:0 0 14px">${CATS.map(([k, l], i) => `<button class="chip" data-cat="${k}" aria-pressed="${i === 0}">${esc(l)}</button>`).join('')}</div>
    <div class="mapbox tall" id="amap"></div><p class="small muted" style="margin-top:10px">Marker colour: cyan = certain or probable location; blue = disputed or traditional location.</p></div></section>`;
  const mk = c => PLACES.filter(p => c === 'all' || (p.cat || []).includes(c)).map(p => ({ lat: p.lat, lon: p.lon, label: p.n, sub: p.mn, kind: /disputed|traditional/.test(p.pr) ? 'near' : 'place', go: 'place-' + p.id }));
  let mp = await makeMap($('#amap'), { markers: mk('all'), maxZoom: 9 });
  $('#acats').onclick = async e => { const b = e.target.closest('[data-cat]'); if (!b) return; $$('#acats .chip').forEach(x => x.setAttribute('aria-pressed', x === b)); if (mp.map) mp.map.remove(); mp = await makeMap($('#amap'), { markers: mk(b.dataset.cat), maxZoom: 9 }); };
}

function viewJourneys() {
  setNav('journeys'); document.title = 'Biblical journeys — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><h1>Journeys through Scripture</h1><p>Each route links the places in the order Scripture describes. Lines show sequence, not the exact roads or sea lanes travelled.</p></div></div><div class="grid">${JOURNEYS.map(journeyCard).join('')}</div></div></section>`;
}
async function viewJourney(id) {
  const j = JOURNEYS.find(x => x.id === id); if (!j) return viewNotFound();
  setNav('journeys'); document.title = `${j.n} — Just One More Lord`;
  const stops = j.stops.map((s, i) => ({ p: byId[s[0]], ref: s[1], note: s[2], i })).filter(s => s.p);
  main.innerHTML = `<section class="band"><div class="wrap"><div class="crumbs"><button data-go="journeys">Journeys</button> › ${esc(j.ref)}</div><h1>${esc(j.n)}</h1><p class="lead" style="max-width:70ch">${esc(j.intro)}</p>
    <div class="jlayout" style="margin-top:20px"><div class="mapbox tall" id="jmap"></div><ol class="stops" id="stops">${stops.map(s => `<li><button data-i="${s.i}"><span class="n">${s.i + 1}</span><span><b>${esc(s.p.n)}</b><span>${esc(s.ref)}${s.note ? ' — ' + esc(s.note) : ''}</span></span></button></li>`).join('')}</ol></div>
    <div id="stopcard"></div></div></section>`;
  const seen = {}; const markers = stops.map(s => { const n = (seen[s.p.id] = (seen[s.p.id] || 0) + 1); return { lat: s.p.lat, lon: s.p.lon, label: `${s.i + 1}. ${s.p.n}`, sub: s.ref, kind: 'stop', num: n > 1 ? null : s.i + 1, size: 22, onClick: () => pick(s.i) }; }).filter(m => m.num != null);
  const mp = await makeMap($('#jmap'), { markers, lines: [{ pts: stops.map(s => [s.p.lat, s.p.lon]), color: j.color, weight: 3 }], maxZoom: 9 });
  async function pick(i) {
    const s = stops.find(x => x.i === i); if (!s) return; $$('#stops button').forEach(b => b.setAttribute('aria-current', +b.dataset.i === i));
    const ds = discsFor(s.p.id);
    $('#stopcard').innerHTML = `<div class="stopcard"><div class="ph" id="scph"></div><div class="bd"><p class="kicker">Stage ${i + 1} · ${esc(s.ref)}</p><h2>${esc(s.p.n)}</h2><p>${esc(s.note || '')}</p><p class="muted">${esc(s.p.sum || '')}</p>
      <div class="tags">${prBadge(s.p.pr)}<span class="tag">${(s.p.v || []).length} Bible passages</span><span class="tag">${ds.length} discover${ds.length === 1 ? 'y' : 'ies'}</span></div>
      <div class="linkrow">${refBtn(s.ref, s.note)}<button class="btn sm" data-go="place-${s.p.id}">Explore ${esc(s.p.n)} →</button></div>
      ${ds.length ? `<p class="small" style="margin-top:12px">Discoveries: ${ds.slice(0, 4).map(d => `<button class="inl" data-go="disc-${d.id}">${esc(d.n)}</button>`).join(' · ')}</p>` : ''}</div></div>`;
    if (mp.kind === 'leaflet') mp.map.flyTo([s.p.lat, s.p.lon], Math.max(mp.map.getZoom(), 7), { duration: .6 });
    const im = (await leadImages([s.p.wiki || s.p.n]))[s.p.wiki || s.p.n]; if (im && $('#scph')) $('#scph').innerHTML = `<img src="${esc(im.src)}" alt="${esc(s.p.n)}"><div class="credit" style="position:absolute;left:0;right:0;bottom:0;font-size:11px;padding:14px 8px 5px;background:linear-gradient(transparent,rgba(0,0,0,.8))">${credit(im)}</div>`;
  }
  $('#stops').onclick = e => { const b = e.target.closest('[data-i]'); if (b) { pick(+b.dataset.i); $('#stopcard').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } };
  pick(0);
}

function viewDiscoveries() {
  setNav('discoveries'); document.title = 'Archaeological discoveries — Just One More Lord';
  const kinds = [...new Set(DISCS.map(d => d.kind))].sort();
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><h1>Archaeological discoveries</h1><p>${DISCS.length} documented finds, each graded for how securely it relates to the biblical account. Archaeology can confirm places, people and customs; it rarely proves theological claims, and this catalogue does not present it as doing so.</p></div></div>
    <div class="filters"><label class="sr" for="fq">Filter discoveries</label><input id="fq" type="search" placeholder="Filter by name, place, verse…">
    <label class="sr" for="fs">Evidence grade</label><select id="fs"><option value="">All grades</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${esc(v[0])}</option>`).join('')}</select>
    <label class="sr" for="fr">Relation</label><select id="fr"><option value="">Any relation</option>${Object.entries(RELN).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select>
    <label class="sr" for="fk">Type</label><select id="fk"><option value="">All types</option>${kinds.map(k => `<option>${esc(k)}</option>`).join('')}</select>
    <label class="sr" for="fo">Sort</label><select id="fo"><option value="date">Oldest first</option><option value="name">A–Z</option><option value="found">Most recently discovered</option></select><span class="small muted" id="fc"></span></div>
    <div class="dlist" id="dall"></div></div></section>`;
  const draw = () => {
    const q = norm($('#fq').value), s = $('#fs').value, r = $('#fr').value, k = $('#fk').value, o = $('#fo').value;
    let list = DISCS.filter(d => (!s || d.status === s) && (!r || d.rel === r) && (!k || d.kind === k) && (!q || norm([d.n, d.found, byId[d.place]?.n, d.verses.join(' '), d.who, d.shows].join(' ')).includes(q)));
    list.sort(o === 'name' ? (a, b) => a.n.localeCompare(b.n) : o === 'found' ? (a, b) => (b.exy || 0) - (a.exy || 0) : (a, b) => a.yr - b.yr);
    $('#fc').textContent = `${list.length} shown`; $('#dall').innerHTML = list.map(discCard).join('') || '<p class="empty">No discoveries match these filters.</p>';
    isLive().then(async live => { const cards = $$('#dall .dcard'); if (!live) { cards.forEach(c => { const n = $('.noimg', c); if (n) n.textContent = 'Photograph loads when online'; }); return; }
      const imgs = await leadImages(cards.map(c => c.dataset.wiki)); for (const c of cards) { const ph = $('.ph', c), im = imgs[c.dataset.wiki]; if (!ph || !c.isConnected) continue; ph.innerHTML = im ? `<img src="${esc(im.src)}" alt="${esc(c.dataset.name)}" loading="lazy"><div class="credit">${credit(im)}</div>` : `<div class="noimg"><a href="${commonsSearchLink(c.dataset.name)}" target="_blank" rel="noopener">Search Commons for a photo ↗</a></div>`; } });
  };
  let t; $('.filters').oninput = () => { clearTimeout(t); t = setTimeout(draw, 160); }; draw();
}

async function doSearch(q) { q = String(q || '').trim(); if (!q) return; state.lastQuery = q; try { sessionStorage.setItem('bpt:q', q); } catch {} $('#q').value = q; hideSugg(); go('search'); }
async function viewSearch() {
  setNav(''); let q = state.lastQuery; if (!q) { try { q = sessionStorage.getItem('bpt:q') || ''; } catch {} }
  document.title = `Search: ${q} — Just One More Lord`;
  const r = searchAll(q);
  const strong = r.places.filter(x => x.s >= 70);
  main.innerHTML = `<section class="band"><div class="wrap"><p class="kicker">Search everything</p><h1>${esc(q || 'Search')}</h1><div id="sall"></div>
    ${r.places.length && !strong.length ? `<p class="muted">No exact match. Did you mean <button class="inl" data-go="place-${r.places[0].p.id}">${esc(r.places[0].p.n)}</button>?</p>` : ''}
    <h2 style="font-size:28px;margin:26px 0 12px">Places in this atlas</h2><div class="rlist">${r.places.slice(0, 15).map(x => `<button class="ritem" data-go="place-${x.p.id}"><div><b>${esc(x.p.n)}</b><span>${esc(x.p.mn || '')} · ${esc(x.p.sum || '')}</span></div>${prBadge(x.p.pr)}</button>`).join('') || '<p class="empty">No curated place matches. See the wider results below.</p>'}</div>
    ${r.discs.length ? `<h2 style="font-size:28px;margin:30px 0 12px">Discoveries</h2><div class="rlist">${r.discs.slice(0, 10).map(x => `<button class="ritem" data-go="disc-${x.d.id}"><div><b>${esc(x.d.n)}</b><span>${esc(byId[x.d.place]?.n || '')} · ${esc(x.d.date)}</span></div>${stBadge(x.d.status)}</button>`).join('')}</div>` : ''}
    <h2 style="font-size:28px;margin:30px 0 12px">All places named in the Bible <span class="small muted">(OpenBible.info)</span></h2><div id="gazres"></div>
    <h2 style="font-size:28px;margin:30px 0 12px">Wikipedia</h2><div id="wres" class="rlist"><p class="muted"><span class="spin"></span>Searching…</p></div></div></section>`;
  const gr = $('#gazres');
  const showGaz = () => { const res = searchAll(q).gaz.slice(0, 15); gr.innerHTML = res.length ? `<div class="rlist">${res.map(x => `<button class="ritem" data-go="og-${x.g.i}"><div><b>${esc(x.g.f)}</b><span>${esc(x.g.t)} · ${x.g.vc} verse${x.g.vc === 1 ? '' : 's'}${x.g.ll ? '' : ' · location unknown'}</span></div><span class="tag">${x.g.ids > 1 ? x.g.ids + ' proposed sites' : x.g.ll ? 'mapped' : '—'}</span></button>`).join('')}</div>` : '<p class="empty">No further matches in the full index.</p>'; };
  if (state.gaz) showGaz();
  else gr.innerHTML = `<p class="muted small" style="margin-bottom:10px">The full index of every place named in the Bible (about 1,300) can be loaded from OpenBible.info. It is a large download, so it loads only when you ask.</p><button class="btn ghost sm" id="gazbtn">Search all Bible places</button>`;
  $('#gazbtn')?.addEventListener('click', async e => { e.target.disabled = true; e.target.innerHTML = '<span class="spin"></span>Loading index…';
    try { await loadGazetteer((b, n) => { if ($('#gazbtn')) $('#gazbtn').innerHTML = `<span class="spin"></span>${(b / 1048576).toFixed(1)} MB · ${n} places`; }); showGaz(); }
    catch { gr.innerHTML = '<p class="empty">The OpenBible.info index could not be loaded from here. Curated places and Wikipedia results are still available.</p>'; } });
  const w = await wikiSearch(q); const wr = $('#wres'); if (!wr) return;
  wr.innerHTML = w.length ? w.map(x => `<button class="ritem" data-go="w-${encodeURIComponent(x.title)}"><div><b>${esc(x.title)}</b><span>${esc(x.snippet)}</span></div><span class="tag">Wikipedia</span></button>`).join('') : `<p class="empty">${state.live ? 'No Wikipedia results.' : 'Wikipedia search needs a live connection.'}</p>`;
}
async function viewWiki(title) {
  setNav(''); document.title = `${title} — Just One More Lord`;
  main.innerHTML = `<section class="phero"><div class="bg" id="pbg"></div><div class="wrap in"><div class="crumbs"><button data-go="search">Search</button> › Live page</div><h1>${esc(title)}</h1><p class="sub" id="wsub"><span class="spin sk-on"></span>Loading from Wikipedia…</p></div></section>
   <section class="sec"><div class="wrap two"><div><p class="notice warn">This page is assembled live from Wikipedia, Wikimedia Commons and Wikidata. It has not been curated, so check claims against the sources.</p><div id="wtext" style="margin-top:14px"></div></div><div><div class="mapbox" id="wmap" style="height:340px"></div><p class="small muted" id="wcoord"></p></div></div></section>
   <section class="sec"><div class="wrap"><h2>Photographs</h2><div id="gal" style="margin-top:14px"></div></div></section>
   <section class="sec"><div class="wrap"><h2>Bible references cited in the article</h2><div id="wrefs" style="margin-top:14px"></div></div></section>`;
  const s = await wikiSummary(title);
  if (!s) { $('#wsub').textContent = 'This page could not be loaded.'; return; }
  $('#wsub').textContent = s.description || '';
  $('#wtext').innerHTML = `<p class="lead">${esc(s.extract)}</p><p><a href="${esc(s.content_urls?.desktop?.page || wikiLink(title))}" target="_blank" rel="noopener">Read the full article on Wikipedia ↗</a> <span class="muted small">CC BY-SA</span></p>`;
  const f = fileFromUrl(s.originalimage?.source || s.thumbnail?.source); if (f) { const im = (await commonsInfo([f], 1600))[f.replace(/_/g, ' ')]; if (im) $('#pbg').innerHTML = `<img src="${esc(im.src)}" alt="">`; }
  const refs = await wikiExtractRefs(s.title);
  $('#wrefs').innerHTML = refs.length ? `<div class="chips">${refs.map(r => `<button class="chip" data-verse="${esc(r)}">${esc(r)}</button>`).join('')}</div><p class="small muted">References found in the text of the Wikipedia article. <a href="https://www.biblegateway.com/quicksearch/?version=WEB&quicksearch=${encodeURIComponent(title.replace(/\s*\(.*\)/, ''))}" target="_blank" rel="noopener">Search the World English Bible for "${esc(title.replace(/\s*\(.*\)/, ''))}" ↗</a></p>` : `<p class="empty">The article cites no verse references. <a href="https://www.biblegateway.com/quicksearch/?version=WEB&quicksearch=${encodeURIComponent(title.replace(/\s*\(.*\)/, ''))}" target="_blank" rel="noopener">Search the World English Bible ↗</a></p>`;
  if (s.coordinates) {
    const c = { lat: s.coordinates.lat, lon: s.coordinates.lon }; $('#wcoord').textContent = `${c.lat.toFixed(4)}° N, ${c.lon.toFixed(4)}° E (Wikipedia coordinates)`;
    const near = PLACES.map(o => ({ o, d: km(c, o) })).filter(x => x.d < 60).sort((a, b) => a.d - b.d).slice(0, 8);
    const mp = await makeMap($('#wmap'), { markers: [{ ...c, label: title, kind: 'main', size: 18 }, ...near.map(x => ({ lat: x.o.lat, lon: x.o.lon, label: x.o.n, kind: 'near', go: 'place-' + x.o.id, sub: x.d.toFixed(0) + ' km' }))], maxZoom: 12 });
    nearbyArchSites(c.lat, c.lon, 10).then(sites => { if (sites.length && $('#wmap')) mp.add(sites.map(x => ({ lat: x.lat, lon: x.lon, label: x.name, kind: 'site', size: 11, url: x.article || 'https://www.wikidata.org/wiki/' + x.q })), 'Archaeological sites'); });
    const [geo, txt] = await Promise.all([commonsGeo(c.lat, c.lon, 3000), commonsSearch(title, 12)]);
    const list = [...new Map([...geo, ...txt].map(i => [i.title, i])).values()].slice(0, 20);
    $('#gal').innerHTML = list.length ? `<div class="gallery">${list.map((im, i) => `<button data-i="${i}"><img src="${esc(im.src)}" alt="${esc(im.desc || im.title)}" loading="lazy"><span class="cap">${esc(im.author)}${im.license ? ' · ' + esc(im.license) : ''}</span></button>`).join('')}</div>` : '<p class="empty">No photographs found.</p>';
    $('#gal').onclick = e => { const b = e.target.closest('[data-i]'); if (b) lightbox(list, +b.dataset.i); };
  } else { $('#wmap').innerHTML = '<p class="empty" style="margin:16px">Wikipedia gives no coordinates for this article.</p>'; const txt = await commonsSearch(title, 12); $('#gal').innerHTML = txt.length ? `<div class="gallery">${txt.map((im, i) => `<button data-i="${i}"><img src="${esc(im.src)}" alt="" loading="lazy"><span class="cap">${esc(im.author)}</span></button>`).join('')}</div>` : '<p class="empty">No photographs found.</p>'; $('#gal').onclick = e => { const b = e.target.closest('[data-i]'); if (b) lightbox(txt, +b.dataset.i); }; }
}
async function viewGaz(id) {
  setNav(''); main.innerHTML = '<div class="loading"><span class="spin"></span>Loading the OpenBible.info index…</div>';
  try { await loadGazetteer(); } catch { main.innerHTML = '<section class="band"><div class="wrap"><p class="empty">The OpenBible.info index is unavailable here.</p></div></section>'; return; }
  const g = state.gaz.find(x => x.i === id); if (!g) return viewNotFound();
  document.title = `${g.f} — Just One More Lord`;
  const c = g.ll ? { lat: g.ll[0], lon: g.ll[1] } : null;
  const near = c ? PLACES.map(o => ({ o, d: km(c, o) })).filter(x => x.d < 80).sort((a, b) => a.d - b.d).slice(0, 8) : [];
  main.innerHTML = `<section class="phero" style="min-height:300px"><div class="bg" id="pbg"></div><div class="wrap in"><div class="crumbs"><button data-go="search">Search</button> › OpenBible.info index</div><h1>${esc(g.f)}</h1><p class="sub">${esc(g.t)}${g.a?.length ? ' · also ' + esc(g.a.join(', ')) : ''}</p></div></section>
   <section class="sec"><div class="wrap two"><div><p class="notice">${g.ids > 1 ? `Scholars have proposed <b>${g.ids}</b> possible locations; the map shows the leading one.` : g.ll ? 'Location shown is the leading identification in the OpenBible.info dataset.' : 'This place has no established location.'} ${g.d ? esc(g.d) : ''}</p>
     <h2 style="margin:22px 0 10px">Every verse that names it <span class="small muted">(${g.vc})</span></h2><div class="chips">${g.v.map(r => `<button class="chip" data-verse="${esc(r)}">${esc(r)}</button>`).join('')}</div>
     <div class="linkrow"><a class="btn ghost sm" href="https://www.openbible.info/geo/" target="_blank" rel="noopener">OpenBible.info Bible geocoding ↗</a>${g.wd ? `<a class="btn ghost sm" href="https://www.wikidata.org/wiki/${esc(g.wd)}" target="_blank" rel="noopener">Wikidata ${esc(g.wd)} ↗</a>` : ''}<a class="btn ghost sm" href="${wikiLink(g.n)}" target="_blank" rel="noopener">Wikipedia ↗</a></div></div>
     <div>${c ? `<div class="mapbox" id="gmap" style="height:360px"></div><p class="small muted">${c.lat.toFixed(4)}° N, ${c.lon.toFixed(4)}° E</p>` : '<p class="empty">No coordinates.</p>'}
     ${near.length ? `<h3 style="margin:18px 0 8px">Nearby places in this atlas</h3><div class="rlist">${near.map(x => `<button class="ritem" data-go="place-${x.o.id}"><div><b>${esc(x.o.n)}</b></div><span class="tag">${x.d.toFixed(0)} km</span></button>`).join('')}</div>` : ''}</div></div></section>
   <section class="sec"><div class="wrap"><h2>Photographs near this location</h2><div id="gal" style="margin-top:14px"></div></div></section>
   <section class="sec"><div class="wrap small muted">Data: OpenBible.info Bible Geocoding Data (CC BY 4.0). Photographs: Wikimedia Commons.</div></section>`;
  if (c) { const mp = await makeMap($('#gmap'), { markers: [{ ...c, label: g.f, kind: 'main', size: 18 }, ...near.map(x => ({ lat: x.o.lat, lon: x.o.lon, label: x.o.n, kind: 'near', go: 'place-' + x.o.id }))], maxZoom: 12 });
    const list = (await commonsGeo(c.lat, c.lon, 2500, 24)).slice(0, 16); $('#gal').innerHTML = list.length ? `<div class="gallery">${list.map((im, i) => `<button data-i="${i}"><img src="${esc(im.src)}" alt="${esc(im.desc || im.title)}" loading="lazy"><span class="cap">${esc(im.author)}</span></button>`).join('')}</div>` : `<p class="empty">${state.live ? 'No geotagged photographs nearby.' : 'Photographs need a live connection.'}</p>`; $('#gal').onclick = e => { const b = e.target.closest('[data-i]'); if (b) lightbox(list, +b.dataset.i); };
    nearbyArchSites(c.lat, c.lon, 8).then(sites => { if (sites.length && $('#gmap')) mp.add(sites.map(x => ({ lat: x.lat, lon: x.lon, label: x.name, kind: 'site', size: 11, url: x.article || 'https://www.wikidata.org/wiki/' + x.q })), 'Archaeological sites'); });
  } else $('#gal').innerHTML = '<p class="empty">No location to search around.</p>';
}
function viewAbout() {
  setNav('about'); document.title = 'About & sources — Just One More Lord';
  const nc = DISCS.reduce((a, d) => (a[d.status] = (a[d.status] || 0) + 1, a), {});
  main.innerHTML = `<section class="band"><div class="wrap prose"><h1>About and sources</h1>
  <p class="lead">Just One More Lord brings together what each biblical place looks like now, where it is, what has been excavated there, and how those finds relate to the biblical text — without overstating what the evidence proves.</p>
  <h3>How the information is built</h3><ul>
  <li><b>Curated core.</b> ${PLACES.length} places, ${DISCS.length} discoveries and ${JOURNEYS.length} journeys were written for this site with coordinates, verse references, timelines and evidence grades (${Object.entries(nc).map(([k, v]) => `${v} ${STATUS[k][0].toLowerCase()}`).join(', ')}). Each discovery links to its Wikipedia article, whose footnotes cite the excavation reports and scholarly publications.</li>
  <li><b>Photographs</b> come live from Wikimedia Commons: images geotagged near each site plus images matching its name. Only freely licensed Commons files are shown, with author and licence.</li>
  <li><b>Maps</b> use Leaflet with OpenStreetMap, Esri World Imagery (satellite) and OpenTopoMap tiles. Nearby archaeological sites are queried live from Wikidata. Street-level imagery links to Mapillary and Google Street View.</li>
  <li><b>Scripture</b> is the World English Bible (public domain), fetched from bible-api.com when you select a reference.</li>
  <li><b>Strong's Concordance.</b> Every Hebrew and Greek word of the Bible, with transliteration, English translation, grammar and Strong's number, comes from STEPBible.org's Translators Amalgamated Hebrew OT and Greek NT (Tyndale House, Cambridge; CC BY 4.0). Definitions are from Strong's dictionaries (1890/1894, public domain; OpenScriptures edition, CC BY-SA). Greek words found only in some manuscripts are marked.</li>
  <li><b>Any other place.</b> The search covers every curated name and spelling variant with fuzzy matching, the OpenBible.info index of about 1,300 places named in the Bible (CC BY 4.0, loaded on request), and Wikipedia.</li></ul>
  <h3>Evidence grades</h3><ul>${Object.entries(STATUS).map(([k, v]) => `<li>${stBadge(k)} — ${esc(v[1])}</li>`).join('')}</ul>
  <p>Relation to Scripture is marked separately: <b>direct</b> (names a biblical person, place or event, or is the place itself), <b>indirect</b> (illuminates an account without naming it) or <b>contextual</b> (background to the biblical world).</p>
  <h3>Limitations</h3><ul><li>Dates for the patriarchs, the Exodus and the conquest are debated; the site gives alternatives rather than choosing one.</li><li>Some locations (Mount Sinai, Bethsaida, Cana, Golgotha) are disputed or traditional and are labelled as such.</li><li>Free services have rate limits: bible-api.com allows about 15 requests per 30 seconds, so loading many verses is paced.</li><li>Automatically found photographs are matched by location and name; occasionally an image shows a nearby place rather than the exact site.</li><li>Live pages built from Wikipedia for uncurated places are not reviewed.</li></ul>
  <h3>Licences</h3><p>Site code: MIT. Curated text: CC BY 4.0. Wikipedia text: CC BY-SA. Commons images: as stated on each image. Wikidata: CC0. OpenBible.info: CC BY 4.0. OpenStreetMap: ODbL. World English Bible: public domain.</p>
  <h3>Corrections</h3><p>Errors in a verse reference, a date or an attribution should be reported with a source. In the source code, every place and discovery lives in plain JavaScript files under <code>data/</code>, so corrections are easy to make.</p></div></section>`;
}
function viewNotFound() { main.innerHTML = `<section class="band"><div class="wrap"><h1>Not found</h1><p>That page does not exist. <button class="inl" data-go="home">Return home</button>.</p></div></section>`; }


/* ---------------- Strong's concordance (STEPBible TAHOT/TAGNT + Strong's dictionary) ---------------- */
const CONC = 'data/concordance/';
const conc = { p: null, lex: null, books: null, byName: {}, byCode: {}, starts: [], occ: {}, text: {} };
const ALIAS = { 'psalm': 'psalms', 'song of songs': 'song of solomon', 'canticles': 'song of solomon' };
async function getLocal(path) { if (conc.text[path]) return conc.text[path]; const r = await fetch(CONC + path); if (!r.ok) throw new Error('Not found: ' + path); const j = await r.json(); conc.text[path] = j; return j; }
let HEBF = false;
function hebFont() { if (HEBF) return; HEBF = true; const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=Noto+Serif+Hebrew:wght@400;600&display=swap'; document.head.append(l); }
function loadConc() {
  hebFont();
  if (!conc.p) conc.p = Promise.all(['lex-h.json', 'lex-g.json', 'books.json'].map(f => fetch(CONC + f).then(r => { if (!r.ok) throw new Error('Concordance data missing'); return r.json(); })))
    .then(([h, g, books]) => {
      conc.lex = Object.assign({}, h, g); conc.books = books; let acc = 0;
      books.forEach((b, i) => { const [code, name, counts] = b; const row = { i, code, name, counts, start: acc }; acc += counts.reduce((a, n) => a + n, 0); conc.byName[name.toLowerCase()] = row; conc.byCode[code] = row; conc.starts.push(row); });
      conc.keys = Object.keys(conc.lex); return conc;
    }).catch(e => { conc.p = null; throw e; });
  return conc.p;
}
function vidToRef(vid) {
  let lo = 0, hi = conc.starts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (conc.starts[m].start <= vid) lo = m; else hi = m - 1; }
  const b = conc.starts[lo]; let r = vid - b.start, c = 0; while (c < b.counts.length && r >= b.counts[c]) { r -= b.counts[c]; c++; }
  return { book: b, ch: c + 1, v: r + 1, ref: `${b.name} ${c + 1}:${r + 1}` };
}
function parseRef(ref) {
  const m = String(ref).replace(/–/g, '-').match(/^\s*(.+?)\s+(\d+)(?::(\d+)(?:\s*-\s*(\d+)(?::(\d+))?)?)?\s*$/); if (!m) return null;
  const nm = m[1].toLowerCase().replace(/\s+/g, ' '); const b = conc.byName[ALIAS[nm] || nm] || conc.byName[nm.replace(/^(i{1,3})\s/, (x, r) => r.length + ' ')]; if (!b) return null;
  const ch = +m[2], v1 = m[3] ? +m[3] : 1; let v2 = m[3] ? (m[5] ? 999 : (m[4] ? +m[4] : v1)) : 999;
  return { book: b, ch, v1, v2 };
}
const isHeb = k => k[0] === 'H';
const lexOf = k => conc.lex?.[k];
const origSpan = (t, k) => `<span class="${isHeb(k) ? 'heb' : 'grk'}" lang="${isHeb(k) ? 'he' : 'el'}">${esc(t)}</span>`;
const linkStrongs = txt => esc(txt).replace(/\b([HG])(\d{1,4})\b/g, (m, l, n) => `<button class="inl" data-go="strong-${l}${+n}">${l}${+n}</button>`);
const foldLat = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯʼʻʾʿ'’ʼʽᵉ-ᶿ-]/g, '').replace(/[^a-z]/g, '');
const foldOrig = s => String(s || '').normalize('NFD').replace(/[̀-֑ͯ-ׇ]/g, '').replace(/[^Ͱ-Ͽἀ-῿א-ת]/g, '').toLowerCase();
function concSearch(raw) {
  const q = raw.trim(); if (!q) return [];
  const sm = q.match(/^([hg])\s*0*(\d{1,4})$/i); if (sm) { const k = sm[1].toUpperCase() + (+sm[2]); return lexOf(k) ? [{ k, s: 1000 }] : []; }
  const ql = q.toLowerCase().replace(/[^a-z' ]/g, ' ').trim(), STOPW = /^(the|a|an|of|to|in|and|for|with|by|on|at|from|my|his|her|your|our|their|is|be)$/, qw = ql.split(/\s+/).filter(w => w && !STOPW.test(w)), qlat = foldLat(q), qo = foldOrig(q);
  const out = [];
  for (const k of conc.keys) {
    const L = conc.lex[k]; let s = 0;
    if (qo && foldOrig(L[0]) === qo) s += 900;
    if (qlat.length >= 3) { const x = foldLat(L[1]); if (x === qlat) s += 800; else if (x.startsWith(qlat) || (qlat.length >= 4 && dl(qlat, x) <= 1)) s += 400; }
    if (qw.length) {
      const tot = L[9].reduce((a, x) => a + x[1], 0) || 1;
      for (const [w, n] of L[9]) { for (const t of qw) { if (w === t) s += 60 + 120 * n / tot; else if (t.length >= 3 && w.startsWith(t) && w.length - t.length <= 3) s += 20 + 60 * n / tot; } }
      if (qw.length > 1) for (const [p, n] of L[8]) if (p === ql) s += 200 + n;
      const kd = (L[5] + ' ' + L[3]).toLowerCase(); for (const t of qw) if (new RegExp('\\b' + t.replace(/[^a-z']/g, '') + '\\b').test(kd)) s += 25;
    }
    if (s) out.push({ k, s: s + 8 * Math.log10(1 + L[7]) });
  }
  return out.sort((a, b) => b.s - a.s);
}
function strongCard(k, { full = false } = {}) {
  const L = lexOf(k); if (!L) return '';
  const [lemma, xlit, pron, gloss, def, kjv, deriv, n, phr, wds] = L;
  return `<article class="scard"><div class="shead"><div><p class="kicker">Strong's ${isHeb(k) ? 'Hebrew' : 'Greek'} ${esc(k)}</p><div class="lemma">${origSpan(lemma, k)}</div><p class="xl"><b>${esc(xlit)}</b>${pron ? ` · <span class="muted">${esc(pron)}</span>` : ''}${gloss ? ` · “${esc(gloss)}”` : ''}</p></div>
    <div class="scount"><b>${n.toLocaleString()}</b><span>occurrence${n === 1 ? '' : 's'}</span></div></div>
    ${def ? `<p><span class="muted small">Meaning (Strong's):</span> ${linkStrongs(def)}</p>` : ''}
    ${phr?.length ? `<p class="small"><span class="muted">Translated as:</span> ${phr.slice(0, full ? 8 : 5).map(([w, c]) => `<span class="tag">${esc(w)} <b>${c}</b></span>`).join(' ')}</p>` : ''}
    ${full && kjv ? `<p class="small"><span class="muted">KJV renderings (Strong's):</span> ${esc(kjv)}</p>` : ''}
    ${full && deriv ? `<p class="small"><span class="muted">Origin:</span> ${linkStrongs(deriv)}</p>` : ''}
    ${full ? '' : `<div class="linkrow"><button class="btn sm" data-go="strong-${k}">Meaning & all ${n.toLocaleString()} verses →</button></div>`}</article>`;
}
async function viewConcordance() {
  setNav('concordance'); document.title = "Strong's Concordance — Just One More Lord";
  let q = ''; try { q = sessionStorage.getItem('bpt:cq') || ''; } catch {}
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><h1>Strong's Concordance</h1><p>Search an English word to find the Hebrew and Greek words behind it, what they mean and every verse where they occur. You can also search a Strong's number (H7965, G26) or a Hebrew or Greek word (shalom, agape).</p></div></div>
    <form class="bigsearch" id="cform" role="search" style="max-width:760px"><label class="sr" for="cq">Search the concordance</label><input id="cq" type="search" placeholder="love, peace, grace, H7965, logos…" value="${esc(q)}" spellcheck="false"><button class="btn" type="submit">Search</button></form>
    <div class="chips">${['love', 'peace', 'grace', 'faith', 'mercy', 'word', 'spirit', 'H7965', 'G26', 'logos'].map(w => `<button class="chip" data-cq="${w}">${w}</button>`).join('')}</div>
    <div class="filters" style="margin-top:18px"><label class="sr" for="clang">Language</label><select id="clang"><option value="">Hebrew and Greek</option><option value="H">Hebrew (Old Testament)</option><option value="G">Greek (New Testament)</option></select><span class="small muted" id="ccount"></span></div>
    <div id="cres" class="slist"><p class="muted"><span class="spin sk-on"></span>Loading the concordance…</p></div></div></section>`;
  try { await loadConc(); } catch { $('#cres').innerHTML = '<p class="empty">The concordance data could not be loaded.</p>'; return; }
  const run = (submitted) => { const v = $('#cq').value.trim(); try { sessionStorage.setItem('bpt:cq', v); } catch {}
    if (!v) { $('#cres').innerHTML = `<p class="muted">Type a word above. The concordance covers ${conc.keys.length.toLocaleString()} Hebrew and Greek words and every word of the Bible.</p>`; $('#ccount').textContent = ''; return; }
    const lang = $('#clang').value; const r = concSearch(v).filter(x => !lang || x.k[0] === lang);
    if (submitted && r.length === 1 && r[0].s >= 1000) { go('strong-' + r[0].k); return; }
    $('#ccount').textContent = r.length ? `${r.length} Hebrew/Greek word${r.length === 1 ? '' : 's'} found` : '';
    $('#cres').innerHTML = r.slice(0, 40).map(x => strongCard(x.k)).join('') || `<p class="empty">No Hebrew or Greek word is translated “${esc(v)}”. Try a shorter or related word.</p>`; };
  $('#cform').onsubmit = e => { e.preventDefault(); run(true); };
  $('#clang').onchange = run;
  main.querySelector('.chips').onclick = e => { const b = e.target.closest('[data-cq]'); if (b) { $('#cq').value = b.dataset.cq; run(true); } };
  run();
}
async function loadOcc(k) { const shard = `occ/${k[0]}-${Math.floor(+k.slice(1) / 250)}.json`; const d = await getLocal(shard); return d[k] || []; }
async function viewStrong(k) {
  k = k.toUpperCase().replace(/^([HG])0*/, '$1'); setNav('concordance');
  main.innerHTML = `<section class="band"><div class="wrap"><div class="crumbs"><button data-go="concordance">Concordance</button> › ${esc(k)}</div><div id="sc"><p class="muted"><span class="spin sk-on"></span>Loading…</p></div>
    <h2 style="margin:30px 0 8px">Every occurrence</h2><p class="muted small" id="occnote"></p><div class="filters"><label class="sr" for="obk">Book</label><select id="obk"><option value="">All books</option></select><label class="sr" for="oen">Rendering</label><select id="oen"><option value="">Any translation</option></select></div><div id="occ"></div></div></section>`;
  try { await loadConc(); } catch { $('#sc').innerHTML = '<p class="empty">The concordance data could not be loaded.</p>'; return; }
  const L = lexOf(k); if (!L) { $('#sc').innerHTML = `<p class="empty">${esc(k)} is not a Strong's number in this concordance.</p>`; return; }
  document.title = `${k} ${L[1]} — Strong's Concordance`;
  $('#sc').innerHTML = strongCard(k, { full: true });
  const occ = (await loadOcc(k)).map(([vid, e]) => ({ ...vidToRef(vid), e, vid }));
  const books = [...new Map(occ.map(o => [o.book.code, o.book])).values()];
  const ens = [...new Set(occ.map(o => o.e.toLowerCase()))].map(e => [e, occ.filter(o => o.e.toLowerCase() === e).length]).sort((a, b) => b[1] - a[1]).slice(0, 40);
  $('#obk').innerHTML += books.map(b => `<option value="${b.code}">${esc(b.name)} (${occ.filter(o => o.book.code === b.code).length})</option>`).join('');
  $('#oen').innerHTML += ens.map(([e, c]) => `<option value="${esc(e)}">${esc(e)} (${c})</option>`).join('');
  $('#occnote').textContent = `${occ.length.toLocaleString()} occurrences in ${books.length} book${books.length === 1 ? '' : 's'}. The English shown is how this word is translated in that verse (STEPBible). Select a verse to see it word by word with the World English Bible text.`;
  let limit = 400;
  const draw = () => {
    const bk = $('#obk').value, en = $('#oen').value; const list = occ.filter(o => (!bk || o.book.code === bk) && (!en || o.e.toLowerCase() === en));
    let html = '', cur = null;
    for (const o of list.slice(0, limit)) { if (o.book.code !== cur) { if (cur) html += '</div>'; cur = o.book.code; html += `<h3 class="obk">${esc(o.book.name)}</h3><div class="occs">`; }
      html += `<button class="occ" data-il="${esc(o.ref)}" data-k="${k}"><b>${o.ch}:${o.v}</b> ${esc(o.e)}</button>`; }
    if (cur) html += '</div>';
    if (list.length > limit) html += `<div class="linkrow"><button class="btn ghost sm" id="more">Show more (${(list.length - limit).toLocaleString()} left)</button></div>`;
    $('#occ').innerHTML = html || '<p class="empty">No occurrences for this filter.</p>';
    $('#more')?.addEventListener('click', () => { limit += 800; draw(); });
  };
  $('#obk').onchange = $('#oen').onchange = () => { limit = 400; draw(); }; draw();
}
async function interlinearHTML(ref, hl) {
  await loadConc(); const p = parseRef(ref); if (!p) return '';
  const data = await getLocal(`text/${p.book.code}.${p.ch}.json`);
  const verses = data.filter(([v]) => v >= p.v1 && v <= p.v2).slice(0, 12); if (!verses.length) return '';
  const heb = p.book.i < 39;
  return `<div class="ilin">${verses.map(([v, rows]) => `<div class="ilv"><p class="kicker">${esc(p.book.name)} ${p.ch}:${v} · ${heb ? 'Hebrew' : 'Greek'} word by word</p><div class="words${heb ? ' rtl' : ''}">${rows.map(r => {
    const nums = r[3].split('/').filter(Boolean); const main = (nums.find(x => x.startsWith('{')) || '').replace(/[{}]/g, '');
    const L = lexOf(main);
    return `<div class="w${main && main === hl ? ' hl' : ''}${r[5] ? ' var' : ''}"${r[5] ? ' title="Not in the NA28 critical text (found in other manuscripts such as the Textus Receptus)"' : ''}><div class="o ${heb ? 'heb' : 'grk'}" lang="${heb ? 'he' : 'el'}">${esc(r[0])}</div><div class="t">${esc(r[1])}</div><div class="e">${esc(r[2])}</div>${main && L ? `<button class="sn" data-go="strong-${main}" title="${esc(L[1] + ' — ' + (L[3] || ''))}">${main}</button>` : ''}<div class="m">${esc(r[4])}</div></div>`; }).join('')}</div></div>`).join('')}
    <p class="small muted">Hebrew and Greek text with transliteration, translation and Strong's numbers: STEPBible.org (Tyndale House, CC BY 4.0). Select a Strong's number for its meaning and every occurrence.</p></div>`;
}
async function openInterlinear(ref, hl) {
  const b = openDlg(`<p class="kicker">Interlinear · World English Bible</p><h2>${esc(ref)}</h2><div class="vtext" id="ivt"><span class="spin sk-on"></span>Loading verse text…</div><div id="iil" style="margin-top:16px"><p class="muted"><span class="spin sk-on"></span>Loading Hebrew/Greek…</p></div>
    ${verseTools(ref)}`, 'Verse word by word');
  let vtxt = ''; wireVerseTools(b, ref, () => vtxt);
  bibleText(ref).then(v => { vtxt = v.verses.map(x => x.t).join(' ') || v.text || ''; const e = $('#ivt', b); if (e) e.innerHTML = verseHTML(v); }, () => { const e = $('#ivt', b); if (e) e.innerHTML = '<span class="small muted">English text not available right now; the word-by-word translation is below.</span>'; });
  try { const h = await interlinearHTML(ref, hl); const e = $('#iil', b); if (e) e.innerHTML = h || '<p class="empty">No interlinear text for this reference.</p>'; } catch { const e = $('#iil', b); if (e) e.innerHTML = '<p class="empty">Interlinear data could not be loaded.</p>'; }
}
document.addEventListener('click', e => { const il = e.target.closest('[data-il]'); if (il) { e.preventDefault(); openInterlinear(il.dataset.il, il.dataset.k); } });

/* ---------------- suggestions ---------------- */
const sugg = $('#sugg'); let suggFor = null, suggSel = -1, suggItems = [];
function hideSugg() { sugg.hidden = true; suggSel = -1; }
function attachSuggest(inp) {
  inp.addEventListener('input', () => showSugg(inp));
  inp.addEventListener('keydown', e => {
    if (sugg.hidden || suggFor !== inp) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); suggSel = (suggSel + (e.key === 'ArrowDown' ? 1 : -1) + suggItems.length) % suggItems.length; $$('button', sugg).forEach((b, i) => b.setAttribute('aria-selected', i === suggSel)); }
    else if (e.key === 'Enter' && suggSel > -1) { e.preventDefault(); $$('button', sugg)[suggSel].click(); }
    else if (e.key === 'Escape') hideSugg();
  });
  inp.addEventListener('blur', () => setTimeout(() => { if (suggFor === inp) hideSugg(); }, 200));
}
function showSugg(inp) {
  const q = inp.value.trim(); suggFor = inp;
  if (q.length < 2) return hideSugg();
  const r = searchAll(q, 8);
  let items = [...r.places.slice(0, 6).map(x => ({ sc: x.s, go: 'place-' + x.p.id, t: x.p.n, s: x.p.mn !== x.p.n ? x.p.mn : (x.p.loc || '').split(/[,;.]/)[0], k: 'Place' })),
    ...r.discs.slice(0, 3).map(x => ({ sc: x.s - 1, go: 'disc-' + x.d.id, t: x.d.n, s: byId[x.d.place]?.n, k: 'Discovery' })),
    ...r.gaz.slice(0, 4).map(x => ({ sc: x.s - 2, go: 'og-' + x.g.i, t: x.g.f, s: x.g.t, k: 'All Bible places' }))].sort((a, b) => b.sc - a.sc);
  if (items.length && items[0].sc >= 70) items = items.filter(x => x.sc >= 50);
  const sn = q.match(/^([hg])\s*0*(\d{1,4})$/i);
  if (!sn && /^[a-z' ]{3,30}$/i.test(q) && (items[0]?.sc || 0) < 80) items = [{ conc: q, t: `“${q}” in Hebrew and Greek`, s: "Strong's Concordance: original words and meanings", k: 'Concordance' }, ...items.filter(x => x.sc >= 60).slice(0, 4)];
  if (!conc.books) loadConc().catch(() => {});
  const rj = refJump(q), ap = searchApp(q, 3), mn = searchMine(q, 2);
  if (/^#\S/.test(q)) items = searchMine(q, 8).map(x => ({ go: 'read-' + readHash(x.v), t: x.t, s: x.sn, k: 'My note' }));
  else items = [...(rj ? [{ go: rj.go, t: 'Open ' + rj.ref, s: 'Bible reader with study tools', k: 'Bible', sc: 999 }] : []), ...items.slice(0, 5), ...ap.map(x => ({ go: x.go, t: x.t, s: x.k === 'Tool in the app' ? x.body : x.k, k: x.k.split(' · ')[0] })), ...mn.map(x => ({ go: x.go || ('read-' + readHash(x.v)), t: x.t, s: x.sn, k: x.k }))];
  suggItems = [...(sn ? [{ go: 'strong-' + sn[1].toUpperCase() + (+sn[2]), t: `Strong's ${sn[1].toUpperCase()}${+sn[2]}`, s: 'Meaning and every occurrence', k: 'Concordance' }] : []), ...items.slice(0, 8),
    ...(!sn && /^[a-z' ]{3,30}$/i.test(q) && (items[0]?.sc || 0) >= 80 ? [{ conc: q, t: `“${q}” in Hebrew and Greek`, s: "Strong's Concordance: original words and meanings", k: 'Concordance' }] : []),
    { search: q, t: `Search everything for “${q}”`, s: 'Verses, teachings, places, people, your notes and Wikipedia', k: '↵' }];
  if (inp.id === 'q') { const f = inp.closest('form'); f.appendChild(sugg); } else { inp.closest('form').style.position = 'relative'; inp.closest('form').appendChild(sugg); }
  sugg.innerHTML = suggItems.map((it, i) => `<button type="button" role="option" aria-selected="false" data-n="${i}"><span><span class="t">${esc(it.t)}</span>${it.s ? `<br><span class="s">${esc(it.s)}</span>` : ''}</span><span class="k">${esc(it.k)}</span></button>`).join('');
  sugg.hidden = false; suggSel = -1;
}
sugg.addEventListener('mousedown', e => e.preventDefault());
sugg.addEventListener('click', e => { const b = e.target.closest('[data-n]'); if (!b) return; const it = suggItems[+b.dataset.n]; hideSugg(); if (it.conc) { try { sessionStorage.setItem('bpt:cq', it.conc); } catch {} suggFor.value = ''; go('concordance'); } else if (it.search) doSearch(it.search); else { suggFor.value = ''; go(it.go); } });
$('#topSearch').addEventListener('submit', e => { e.preventDefault(); doSearch($('#q').value); });
attachSuggest($('#q'));

/* ======================================================================================
   APP FEATURES: Bible reader, My Library (saved places, verses, highlights, notes, backup),
   verse of the day, reading plans, quizzes, near me, sharing, display settings, install/offline.
   Everything is stored on the device (localStorage); nothing needs an account or an API key.
   ====================================================================================== */
const SITE = 'https://titantechnogies-afk.github.io/bible-places-today/';
/* a note shared with a verse travels in the link (?n=note&by=name#read-…) so the friend sees it when they open it */
(() => { try { const q = new URLSearchParams(location.search), n = q.get('n'); if (!n) return;
  localStorage.setItem('jom:snote', JSON.stringify({ h: decodeURIComponent(location.hash.slice(1)), t: n.slice(0, 1500), by: (q.get('by') || '').slice(0, 40), at: Date.now() }));
  q.delete('n'); q.delete('by'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); } catch {} })();
function myFirstName() { try { return String((typeof AUTH === 'object' && AUTH.profile?.name) || MY.name || '').trim().split(/\s+/)[0]; } catch { return ''; } }
function noteLink(hash, note) { const q = note ? `?n=${encodeURIComponent(String(note).slice(0, 1500))}${myFirstName() ? '&by=' + encodeURIComponent(myFirstName()) : ''}` : ''; return SITE + q + (hash ? '#' + hash : ''); }
function notesFor(refs) { const ns = refs.map(r => [r, MY.notes?.[r]?.t]).filter(x => x[1]); return ns.length === 1 ? ns[0][1] : ns.map(([r, t]) => `${r}: ${t}`).join('\n'); }
const MY = (() => { let d = {}; try { d = JSON.parse(localStorage.getItem('jom:my') || '{}') || {}; } catch {}
  for (const k of ['places', 'verses', 'notes', 'hl', 'plans', 'quiz', 'friends']) if (!d[k] || typeof d[k] !== 'object') d[k] = {}; return d; })();
let saveMy = () => { try { localStorage.setItem('jom:my', JSON.stringify(MY)); } catch {} };
function toast(msg) { let t = $('#toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.append(t); }
  t.textContent = msg; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 2400); }
async function shareIt({ title, text = '', hash = '' }) {
  const pm = hash.match(/^place-(.+)$/), jm = hash.match(/^journey-(.+)$/);
  const url = pm ? `${SITE}p/${pm[1]}.html` : jm ? `${SITE}p/journey-${jm[1]}.html` : SITE + (hash ? '#' + hash : '');
  if (navigator.share) { try { await navigator.share({ title, text, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(`${text ? text + '\n' : ''}${url}`); toast('Link copied — paste it anywhere to share'); } catch { prompt('Copy this link:', url); }
}
const ICON = {
  star: f => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9 6.8 19.6l1-5.8L3.5 9.7l5.9-.9z" fill="${f ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`,
  share: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 13v6h14v-6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  note: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h10l4 4v12H5z M14 4v5h5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`
};
const HLC = [['gold', 'Gold'], ['aqua', 'Aqua'], ['green', 'Green'], ['rose', 'Rose']];

/* ---------- verse tools (added to every verse window) ---------- */
function verseTools(ref) {
  const saved = !!MY.verses[ref];
  return `<div class="vtools" data-ref="${esc(ref)}">
    <button class="pill${saved ? ' on' : ''}" data-act="save" aria-pressed="${saved}">${ICON.star(saved)}<span>${saved ? 'Saved' : 'Save verse'}</span></button>
    <span class="hlrow" role="group" aria-label="Highlight colour">${HLC.map(([c, l]) => `<button class="hl-dot hl-${c}${MY.hl[ref] === c ? ' on' : ''}" data-hl="${c}" aria-label="Highlight ${l}" aria-pressed="${MY.hl[ref] === c}"></button>`).join('')}<button class="hl-dot hl-none" data-hl="" aria-label="Remove highlight">×</button></span>
    <button class="pill" data-act="share">${ICON.share}<span>Share</span></button>
    <button class="pill" data-act="read">Read chapter</button><button class="pill" data-act="cmp">Compare translations</button><a class="pill" href="${esc(nkjvLink(ref))}" target="_blank" rel="noopener">Read in NKJV ↗</a><button class="pill" data-act="mem">Memorise</button><button class="pill" data-act="cmt">Commentary</button><a class="pill" data-act="awmi" href="${esc(awmiLink(ref))}" target="_blank" rel="noopener">Andrew\'s notes ↗</a><button class="pill" data-act="pic">Make a picture</button><button class="pill" data-go="deep-${esc(readHash(ref))}">Explore connections</button><button class="pill aionly" data-go="ask-${esc(readHash(ref))}">Ask about this verse</button><button class="pill" data-act="journal">✏️ Journal</button><button class="pill" data-act="friend">Send to a friend</button><button class="pill" data-act="les">Add to lesson</button></div>
    <label class="notebox"><span class="kicker">My note</span><textarea rows="2" placeholder="Write a thought, prayer or question… Add #tags like #healing to group your notes" data-note>${esc(MY.notes[ref]?.t || '')}</textarea></label>`;
}
function wireVerseTools(box, ref, getText) {
  const t = $('.vtools', box); if (!t) return;
  t.onclick = async e => {
    const hb = e.target.closest('[data-hl]'); if (hb) { const c = hb.dataset.hl; if (c) { MY.hl[ref] = c; (MY.hlAt ||= {})[ref] = Date.now(); } else delete MY.hl[ref]; saveMy();
      $$('[data-hl]', t).forEach(b => { b.classList.toggle('on', b.dataset.hl === c && !!c); b.setAttribute('aria-pressed', b.dataset.hl === c && !!c); });
      $$(`.rverse[data-ref="${CSS.escape(ref)}"]`).forEach(v => v.dataset.hl = c || ''); toast(c ? 'Highlighted' : 'Highlight removed'); return; }
    const a = e.target.closest('[data-act]')?.dataset.act; if (!a) return;
    if (a === 'save') { if (MY.verses[ref]) delete MY.verses[ref]; else MY.verses[ref] = { t: (await getText?.()) || '', d: Date.now() }; saveMy();
      const on = !!MY.verses[ref]; const b = $('[data-act=save]', t); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.innerHTML = `${ICON.star(on)}<span>${on ? 'Saved' : 'Save verse'}</span>`;
      $$(`.rverse[data-ref="${CSS.escape(ref)}"]`).forEach(v => v.classList.toggle('saved', on)); toast(on ? 'Saved to your library' : 'Removed from your library'); }
    if (a === 'share') { const txt = (await getText?.()) || '', hash = 'read-' + readHash(ref); if (dlg.open) dlg.close(); const note = notesFor([ref]); showSel({ mode: 'one', label: ref, hash, first: ref, note, msg: shareMsg(`“${txt}”`, ref, hash, '', note) }); }
    if (a === 'read') { if (dlg.open) dlg.close(); go('read-' + readHash(ref)); }
    if (a === 'journal') { if (dlg.open) dlg.close(); go('journal-' + encodeURIComponent(ref)); }
    if (a === 'friend') { const t = (await getText?.()) || ''; if (!(sbOn() && signedIn())) { toast('Sign in first to message friends'); return; } if (dlg.open) dlg.close(); shareToFriend({ mode: 'verse', label: ref, note: notesFor([ref]), msg: t ? `“${t}”\n— ${ref}` : ref }); }
    if (a === 'awmi') { try { navigator.clipboard?.writeText(ref); } catch {} toast(awmiFree(ref) ? `Andrew's notes open on AWMI's site: pick ${ref} in the Book, Chapter and Verse menus (copied)` : `This book isn't in Andrew's free online commentary, so his Bible reading plan opens: tap “Andrew's Notes” on any day`); return; }
    if (a === 'mem') addMemory(ref, (await getText?.()) || '');
    if (a === 'les') lessonAdd({ k: 'verse', ref, t: (await getText?.()) || '' });
    if (a === 'pic') { if (dlg.open) dlg.close(); go('versepic-' + encodeURIComponent(ref)); }
    if (a === 'cmt') { const old = $('.cmtbox', box); if (old) { old.remove(); return; } await loadConc(); const pr = parseRef(ref); if (!pr) return; const c = document.createElement('div'); c.className = 'cmtbox'; c.innerHTML = `<div class="linkrow">${commPicker()}</div><div class="cmtin"><p class="small muted"><span class="spin sk-on"></span>Loading commentary…</p></div>`; t.after(c);
      const load = async () => { $('.cmtin', c).innerHTML = await commentaryHTML(pr.book.i, pr.ch, pr.v1); }; $('#commSel', c).onchange = e => { localStorage.setItem('jom:comm', e.target.value); load(); }; load(); }
    if (a === 'cmp') { const old = $('.cmpbox', box); if (old) { old.remove(); return; } const c = document.createElement('div'); c.className = 'cmpbox'; c.innerHTML = '<p class="muted small"><span class="spin sk-on"></span>Loading translations…</p>'; t.after(c); c.innerHTML = await compareHTML(ref); }
  };
  const ta = $('[data-note]', box); let tm;
  ta.oninput = () => { clearTimeout(tm); tm = setTimeout(() => { const v = ta.value.trim(); if (v) MY.notes[ref] = { t: v, d: Date.now() }; else delete MY.notes[ref]; saveMy();
    $$(`.rverse[data-ref="${CSS.escape(ref)}"]`).forEach(x => x.classList.toggle('noted', !!v)); checkBadges(); }, 400); };
  addXrefs(box, ref); addDictChips(box, () => { const v = getText?.(); return typeof v === 'string' ? v : ''; });
}
function verseSpanNums(spec) { const out = []; for (const part of String(spec).split(',')) { const [a, z] = part.split('-').map(Number); if (a) for (let n = a; n <= (z && z >= a && z - a < 200 ? z : a); n++) out.push(n); } return out; }
function readHash(ref) { const p = conc.books ? parseRef(ref) : null; if (p) return `${p.book.code}.${p.ch}${/:\d/.test(ref) ? '.' + p.v1 : ''}`; const m = String(ref).match(/^(.+?)\s+(\d+)(?::(\d+))?/); return m ? `${m[1].replace(/\s+/g, '_')}.${m[2]}${m[3] ? '.' + m[3] : ''}` : ''; }

/* ---------- Bible reader ---------- */
const NAMES_SKIP = /^(god|lord|the|sea|river|land|city|mount|valley|east|west|south|north|great|king|salt|tower)$/i;
let placeNameRe = null;
function placesInText(txt) {
  if (!placeNameRe) { const pairs = []; for (const p of PLACES) for (const n of [p.n, p.bn, ...(p.alt || [])].filter(Boolean)) { const nn = String(n).trim(); if (nn.length >= 4 && !NAMES_SKIP.test(nn) && !/[()]/.test(nn)) pairs.push([nn, p.id]); }
    pairs.sort((a, b) => b[0].length - a[0].length); placeNameRe = { re: new RegExp('\\b(' + pairs.map(([n]) => n.replace(/[.*+?^${}|[\]\\]/g, '\\$&')).join('|') + ')\\b', 'g'), map: Object.fromEntries(pairs.map(([n, id]) => [n, id])) }; }
  const found = new Set(); let m; placeNameRe.re.lastIndex = 0; while ((m = placeNameRe.re.exec(txt))) { const id = placeNameRe.map[m[1]]; if (id) found.add(id); } return [...found];
}
async function glossVerse(ref) { await loadConc(); const p = parseRef(ref); if (!p) return ''; const d = await getLocal(`text/${p.book.code}.${p.ch}.json`);
  return d.filter(([v]) => v >= p.v1 && v <= p.v2).map(([, rows]) => rows.map(r => r[2]).filter(Boolean).join(' ').replace(/[<>]/g, '')).join(' '); }
async function chapterText(b, ch) {
  try { const v = await bibleText(`${b.name} ${ch}`, curTr()); if (v.verses.length) return { src: curTr(), verses: v.verses.map(x => ({ v: x.v, t: x.t })) }; } catch {}
  if (curTr() === 'tsn') { try { const v = await bibleText(`${b.name} ${ch}`, 'web'); if (v.verses.length) return { src: 'web', note: 'tsn', verses: v.verses.map(x => ({ v: x.v, t: x.t })) }; } catch {} }
  const data = await getLocal(`text/${b.code}.${ch}.json`);
  return { src: 'gloss', verses: data.map(([v, rows]) => ({ v, t: rows.map(r => r[2]).filter(Boolean).join(' ').replace(/\s+([,.;:?!])/g, '$1').replace(/[<>]/g, '') })) };
}
function sharedNoteBox(h) {
  let sn; try { sn = JSON.parse(localStorage.getItem('jom:snote') || 'null'); } catch {} if (!sn?.t) return;
  if (Date.now() - (sn.at || 0) > 864e5) { localStorage.removeItem('jom:snote'); return; }
  if (sn.h !== h) return; localStorage.removeItem('jom:snote');
  const box = document.createElement('div'); box.className = 'panel snote';
  box.innerHTML = `<p class="kicker">📝 ${sn.by ? esc(sn.by) + '\'s note' : 'A note shared with you'}</p><p style="white-space:pre-wrap">${esc(sn.t)}</p><div class="linkrow"><button class="btn ghost sm" data-snx>Close</button></div>`;
  box.onclick = e => { if (e.target.closest('[data-snx]')) box.remove(); };
  const m = String(h).match(/^read-[^.]+\.\d+\.([\d,-]+)/), last = m ? verseSpanNums(m[1]).map(n => $('#v' + n)).filter(Boolean).pop() : null;
  if (last) last.after(box); else $('#rtext')?.before(box);
}
async function viewRead(arg) {
  setNav('read');
  main.innerHTML = `<section class="band"><div class="wrap"><p class="muted"><span class="spin sk-on sk-lg"></span>Opening the Bible…</p></div></section>`;
  try { await loadConc(); } catch { main.innerHTML = `<section class="band"><div class="wrap"><p class="empty">The Bible data could not be loaded.</p></div></section>`; return; }
  const books = conc.starts; let [code, ch, hv] = String(arg || MY.last || 'Jhn.1').split('.');
  let b = conc.byCode[code] || parseRef(String(code).replace(/_/g, ' ') + ' ' + (+ch || 1))?.book || conc.byCode.Jhn;
  ch = Math.min(Math.max(+ch || 1, 1), b.counts.length); hv = /^\d/.test(hv || '') ? hv : 0;
  MY.last = `${b.code}.${ch}`; saveMy(); document.title = `${b.name} ${ch} — Bible — Just One More Lord`;
  const prev = ch > 1 ? `${b.code}.${ch - 1}` : (b.i > 0 ? `${books[b.i - 1].code}.${books[b.i - 1].counts.length}` : null);
  const next = ch < b.counts.length ? `${b.code}.${ch + 1}` : (b.i < books.length - 1 ? `${books[b.i + 1].code}.1` : null);
  main.innerHTML = `<section class="band reader-band"><div class="wrap">
    <div class="readbar"><label class="sr" for="rbk">Book</label><select id="rbk">${['Old Testament', 'New Testament'].map((g, gi) => `<optgroup label="${g}">${books.filter(x => (x.i >= 39) === !!gi).map(x => `<option value="${x.code}"${x.code === b.code ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</optgroup>`).join('')}</select>
      <label class="sr" for="rch">Chapter</label><select id="rch">${b.counts.map((_, i) => `<option value="${i + 1}"${i + 1 === ch ? ' selected' : ''}>Chapter ${i + 1}</option>`).join('')}</select>
      <label class="sr" for="rtr">Translation</label><select id="rtr">${TRANS.map(([k, n]) => `<option value="${k}"${k === curTr() ? ' selected' : ''}>${k.toUpperCase()} · ${esc(n)}</option>`).join('')}</select>
      <button class="btn ghost sm raa" id="raa" aria-expanded="false" aria-controls="rmodes" title="Reading mode">Aa</button>
      <span class="grow"></span><button class="btn ghost sm" ${prev ? `data-go="read-${prev}"` : 'disabled'} aria-label="Previous chapter">←</button><button class="btn ghost sm" ${next ? `data-go="read-${next}"` : 'disabled'} aria-label="Next chapter">→</button>
      <div class="rmodewrap" id="rmodes" hidden>${readModeBar()}
        <span class="rmodes rjump"><button class="rm" ${b.i > 0 ? `data-go="read-${books[b.i - 1].code}.1"` : 'disabled'}>← ${esc(b.i > 0 ? books[b.i - 1].name : '')}</button><button class="rm" ${b.i < books.length - 1 ? `data-go="read-${books[b.i + 1].code}.1"` : 'disabled'}>${esc(b.i < books.length - 1 ? books[b.i + 1].name : '')} →</button></span>
        <form class="goto" id="rgo"><label class="sr" for="rgoq">Go to a verse</label><input id="rgoq" placeholder="Go to… e.g. ${esc(b.name)} ${ch}:12 or Psalm 23" autocomplete="off"><button class="btn sm" type="submit">Go</button></form></div></div>
    <div class="readmini" id="rmini" hidden><button class="btn ghost sm" ${prev ? `data-go="read-${prev}"` : 'disabled'} aria-label="Previous chapter">←</button><button class="rmt" id="rmtop" aria-label="Show Bible options">${esc(b.name)} ${ch} ▾</button><button class="btn ghost sm" ${next ? `data-go="read-${next}"` : 'disabled'} aria-label="Next chapter">→</button></div>
    <div class="readlayout"><article class="reader"><p class="kicker" id="rsrc">World English Bible</p><h1>${esc(b.name)} <span class="neon-txt">${ch}</span></h1>
      ${writtenLine(b.i)}<p class="covrow"><button class="gtag covtag" id="rcov" aria-label="Who is this chapter written to?">${esc(covenantNote(b, ch)[0])} ⓘ</button>${hardFor(b.code, ch).length ? `<button class="covhard" data-go="hard-verses-${hardFor(b.code, ch)[0].id}">⚠ Scared by a verse here? Read it through grace</button>` : ''}</p><p class="small muted">Tap verses to select them, then highlight, copy or share them on WhatsApp, Facebook or TikTok. Tap <b>Study</b> for the Hebrew or Greek, notes and more.</p>${chapterHub(b, ch)}${ttsBar(next)}<div id="rtext"><p class="muted"><span class="spin sk-on sk-lg"></span>Loading the chapter…</p></div>
      <div class="linkrow"><button class="btn ghost sm" ${prev ? `data-go="read-${prev}"` : 'disabled'}>← Previous</button><button class="btn sm" ${next ? `data-go="read-${next}"` : 'disabled'}>Next chapter →</button></div></article>
      <aside class="readside"><details class="gracepanel" open><summary><h2 style="display:inline">Grace lens</h2></summary><div id="rgrace"></div></details><details class="cmtpanel"><summary><h2 style="display:inline">Commentary</h2></summary><div class="linkrow">${commPicker()}</div><div id="rcmt"></div></details><h2>Places in this chapter</h2><div class="mapbox" id="rmap" style="height:320px"></div><div class="chips" id="rplaces"></div></aside></div></div></section>`;
  { const rb = $('.readbar'), rm = $('#rmini'); if (rb && rm && 'IntersectionObserver' in window) { const tp = $('.top'); rm.style.top = (tp && getComputedStyle(tp).position === 'sticky' ? tp.offsetHeight : 0) + 8 + 'px'; new IntersectionObserver(([e]) => { rm.hidden = e.isIntersecting || e.boundingClientRect.top > 0; }).observe(rb); $('#rmtop').onclick = () => rb.scrollIntoView({ behavior: 'smooth', block: 'center' }); } }
  $('#rgrace').innerHTML = graceHTML(b, ch); fillGraceChapter(); $('#rgo').onsubmit = e => { e.preventDefault(); const q = $('#rgoq').value.trim(), n = q.match(/^\d+$/) ? `${b.name} ${ch}:${q}` : q, p = parseRef(n); if (p) go(`read-${p.book.code}.${p.ch}${/:\d/.test(n) ? '.' + p.v1 : ''}`); else toast('Type a reference like John 3:16'); };
  $('#raa').onclick = e => { const m = $('#rmodes'); m.hidden = !m.hidden; e.currentTarget.setAttribute('aria-expanded', !m.hidden); }; if (localStorage.getItem('jom:gopen') === '0') $('.gracepanel').open = false; $('.gracepanel').addEventListener('toggle', e => localStorage.setItem('jom:gopen', e.target.open ? '1' : '0'));
  $('#rcov').onclick = () => covDlg(b, ch);
  $('#rbk').onchange = e => go(`read-${e.target.value}.1`); $('#rch').onchange = e => go(`read-${b.code}.${e.target.value}`);
  const ct = await chapterText(b, ch); const ref = v => `${b.name} ${ch}:${v}`;
  $('#rtr').onchange = e => { localStorage.setItem('jom:tr', e.target.value); localStorage.setItem('jom:ws', '0'); viewRead(`${b.code}.${ch}`); };
  $('#rsrc').textContent = (TRANS.find(t => t[0] === ct.src) || [, 'World English Bible'])[1];
  if (ct.src === 'tsn') $('#rsrc').innerHTML = 'Setswana · Biblica® Open Lefoko: La Botshelo Kgolagano e Ntsha™ © 1993 Biblica, Inc. · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a> · eBible.org';
  if (ct.note === 'tsn') $('#rsrc').textContent = 'Setswana has the New Testament only · showing the World English Bible for this chapter';
  if (ct.src === 'sna') $('#rsrc').innerHTML = 'Shona · Biblica® Bhaibheri Dzvene Rakasununguka MuChiShona Chanhasi™ © 2005, 2018 Biblica, Inc. · <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener">CC BY-SA 4.0</a> · <a href="https://open.bible" target="_blank" rel="noopener">open.bible</a>';
  if (ct.src === 'gloss') $('#rsrc').textContent = 'Word-for-word English (offline) · from the Hebrew/Greek';
  $('#rtext').innerHTML = ct.verses.map(x => `<span class="rverse${MY.verses[ref(x.v)] ? ' saved' : ''}${MY.notes[ref(x.v)] ? ' noted' : ''}" data-ref="${esc(ref(x.v))}" data-hl="${MY.hl[ref(x.v)] || ''}" id="v${x.v}" tabindex="0" role="button"><sup>${x.v}</sup>${esc(x.t)} </span>`).join('');
  Object.assign($('#rtext').dataset, { book: b.name, code: b.code, ch, tr: ct.src === 'gloss' ? '' : String(ct.src).toUpperCase(), trc: ct.src }); hideSel();
  wireTTS(); track('readCh', `${b.name} ${ch}`);
  { const det = $('.cmtpanel'); const load = async () => { $('#rcmt').innerHTML = '<p class="small muted"><span class="spin sk-on"></span>Loading…</p>'; $('#rcmt').innerHTML = await commentaryHTML(b.i, ch); }; det.addEventListener('toggle', () => { if (det.open && !$('#rcmt').dataset.l) { $('#rcmt').dataset.l = 1; load(); } }); $('#commSel', det).onchange = e => { localStorage.setItem('jom:comm', e.target.value); load(); }; }
  if (localStorage.getItem('jom:ws') === '1') { $('#rsrc').textContent = `Word study · ${b.i < 39 ? 'Hebrew' : 'Greek'} with literal English`; $('.ttsbar')?.remove(); $('#rtext').innerHTML = await wordStudyHTML(b, ch); $('#rtext').onclick = null; }
  $('#rtext').onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('rverse')) { e.preventDefault(); openVerse(e.target.dataset.ref); } };
  sharedNoteBox('read-' + arg);
  if (hv) { const els = verseSpanNums(hv).map(n => $('#v' + n)).filter(Boolean); els.forEach(el => { el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 2600); }); els[0]?.scrollIntoView({ block: 'center' }); }
  const key = `${b.name} ${ch}`; const fromRefs = PLACES.filter(p => (p.v || []).some(v => chapterKey(v[0]) === key || chapterKey(v[0]).replace(/^Psalm /, 'Psalms ') === key)).map(p => p.id);
  const ids = [...new Set([...fromRefs, ...placesInText(ct.verses.map(x => x.t).join(' '))])].slice(0, 30); const ps = ids.map(i => byId[i]).filter(Boolean);
  $('#rplaces').innerHTML = ps.length ? ps.map(p => `<button class="chip" data-go="place-${p.id}">${esc(p.n)}</button>`).join('') : '<p class="muted small">No mapped places are named in this chapter.</p>';
  if (ps.length) makeMap($('#rmap'), { markers: ps.map(p => ({ lat: p.lat, lon: p.lon, label: p.n, sub: p.mn, kind: 'place', go: 'place-' + p.id })), maxZoom: 9 }); else $('#rmap').remove();
  wireHub(b, ch, ps.length); try { trackReading(b, ch); } catch {}
  markPlanProgress(`${b.name} ${ch}`);
}

/* ---------- select verses (or letter lines) and share them, like the Bible app ----------
   Tap verses to select them → a bar slides up: highlight, Copy, WhatsApp, Facebook, TikTok, More, Picture, Study.
   Drag-selecting words inside the Bible text or the love letter works too. Every share carries a link back to the app. */
const SHICON = {
  copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M5 15V6a2 2 0 0 1 2-2h9" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
  wa: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#25D366" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2z"/><path fill="#fff" d="M17.3 14.4c-.3-.1-1.6-.8-1.9-.9-.2-.1-.4-.1-.6.1l-.9 1c-.1.2-.3.2-.6.1a8 8 0 0 1-4-3.5c-.3-.5.3-.5.8-1.6.1-.2 0-.3 0-.5l-.8-2c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.5.1-.7.3-.3.3-1 1-1 2.3s1 2.7 1.1 2.9c.2.2 2 3 4.7 4.1 1.8.7 2.5.8 3.3.7.5-.1 1.6-.7 1.8-1.3.2-.6.2-1.2.2-1.3-.1-.1-.3-.2-.5-.3z"/></svg>',
  fb: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#1877F2"/><path fill="#fff" d="M13.4 22v-7.3h2.4l.4-2.9h-2.8V10c0-.8.2-1.4 1.4-1.4h1.5V6.1a20 20 0 0 0-2.2-.1c-2.2 0-3.7 1.3-3.7 3.8v2H8v2.9h2.4V22z"/></svg>',
  tt: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#25F4EE" d="M15.2 2.5h-3v12.6a2.6 2.6 0 1 1-2.6-2.6c.3 0 .5 0 .8.1V9.5a5.6 5.6 0 1 0 4.8 5.6V8.6a7 7 0 0 0 4.1 1.3v-3a4.1 4.1 0 0 1-4.1-4.4z" transform="translate(-.8 -.6)"/><path fill="#FE2C55" d="M15.2 2.5h-3v12.6a2.6 2.6 0 1 1-2.6-2.6c.3 0 .5 0 .8.1V9.5a5.6 5.6 0 1 0 4.8 5.6V8.6a7 7 0 0 0 4.1 1.3v-3a4.1 4.1 0 0 1-4.1-4.4z" transform="translate(.8 .6)"/><path fill="#fff" d="M15.2 2.5h-3v12.6a2.6 2.6 0 1 1-2.6-2.6c.3 0 .5 0 .8.1V9.5a5.6 5.6 0 1 0 4.8 5.6V8.6a7 7 0 0 0 4.1 1.3v-3a4.1 4.1 0 0 1-4.1-4.4z"/></svg>',
  pic: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="1.9"/><circle cx="9" cy="10" r="2" fill="currentColor"/><path d="M4 18l5-5 4 4 3-3 4 4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>',
  friend: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M12 13.2s-3-1.8-3-3.6a1.6 1.6 0 0 1 3-.8 1.6 1.6 0 0 1 3 .8c0 1.8-3 3.6-3 3.6z" fill="#ff7aa8"/></svg>',
  study: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h6a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h6z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>'
};
const SEL = { mode: '', label: '', msg: '', hash: '', refs: [], first: '' };
function shareMsg(quote, label, hash, intro, note) {
  return `${intro ? intro + '\n\n' : ''}${quote}${label ? '\n— ' + label : ''}${note ? '\n\n📝 My note:\n' + note : ''}\n\nRead more on Just One More Lord 👉 ${noteLink(hash, note)}`;
}
function selBar() {
  let b = $('#selbar'); if (b) return b;
  b = document.createElement('div'); b.id = 'selbar'; b.className = 'selbar noprint'; b.setAttribute('role', 'toolbar'); b.setAttribute('aria-label', 'Share what you selected');
  b.innerHTML = `<div class="selhead"><b id="sellbl"></b><button class="selx" data-s="close" aria-label="Close">×</button></div>
    <div class="hlrow selhl" role="group" aria-label="Highlight colour">${HLC.map(([c, l]) => `<button class="hl-dot hl-${c}" data-shl="${c}" aria-label="Highlight ${l}"></button>`).join('')}<button class="hl-dot hl-none" data-shl="" aria-label="Remove highlight">×</button></div>
    <div class="selbtns"><button data-s="note" class="vonly"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h10l4 4v12H5zM14 4v5h5M8 13h8M8 17h5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Note</span></button><button data-s="copy">${SHICON.copy}<span>Copy</span></button><button data-s="wa">${SHICON.wa}<span>WhatsApp</span></button><button data-s="fb">${SHICON.fb}<span>Facebook</span></button><button data-s="pic" class="vonly">${SHICON.pic}<span>Picture</span></button><button data-s="study" class="vonly">${SHICON.study}<span>Study</span></button><button data-s="awmi" class="vonly"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h11a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 8h7M8 12h7M8 16h4" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Andrew\'s notes</span></button><button data-s="friend">${SHICON.friend}<span>Friend</span></button><button data-s="tt">${SHICON.tt}<span>TikTok</span></button><button data-s="more">${ICON.share}<span>More</span></button></div>`;
  b.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); }); // keep a drag-selection alive while tapping the bar
  b.onclick = e => { const h = e.target.closest('[data-shl]'); if (h) return selHighlight(h.dataset.shl); const a = e.target.closest('[data-s]')?.dataset.s; if (a) sendShare(a, SEL); };
  document.body.append(b); return b;
}
function showSel(o) {
  Object.assign(SEL, { refs: [], first: '' }, o); const b = selBar();
  $('#sellbl', b).textContent = SEL.label || 'Share';
  b.classList.toggle('verses', SEL.mode === 'verse'); b.classList.add('on'); document.body.classList.add('selon');
}
function hideSel(clear = true) {
  $('#selbar')?.classList.remove('on'); document.body.classList.remove('selon');
  if (clear) { $$('.rverse.sel, .lline.sel').forEach(x => x.classList.remove('sel')); SEL.mode = ''; }
}
function selHighlight(c) {
  for (const r of SEL.refs) { if (c) { MY.hl[r] = c; (MY.hlAt ||= {})[r] = Date.now(); } else delete MY.hl[r]; $$(`.rverse[data-ref="${CSS.escape(r)}"]`).forEach(v => v.dataset.hl = c || ''); }
  saveMy(); toast(c ? 'Highlighted' : 'Highlight removed'); hideSel();
}
function copyText(t) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(t).then(() => true, () => legacyCopy(t));
  return Promise.resolve(legacyCopy(t));
}
function legacyCopy(t) { const ta = document.createElement('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;opacity:0'; document.body.append(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch {} ta.remove(); return ok; }
/* a = copy | wa | fb | tt | more | pic | study ; s = { msg, label, hash, first } */
async function sendShare(a, s) {
  const url = noteLink(s.hash, s.note), msg = s.msg;
  if (a === 'close') return hideSel();
  if (a === 'copy') { copyText(msg).then(ok => toast(ok ? 'Copied with the link — paste it anywhere' : 'Could not copy on this phone')); }
  if (a === 'wa') window.open('https://wa.me/?text=' + encodeURIComponent(msg), '_blank', 'noopener');
  if (a === 'fb') { // Facebook does not allow apps to fill in your post, so the words are copied for you to paste
    copyText(msg); toast('Copied! Paste it into your Facebook post'); window.open('https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(url), '_blank', 'noopener'); }
  if (a === 'tt') { // TikTok has no web share link: copy the words, then open TikTok to paste them as a text post or caption
    copyText(msg); toast('Copied! In TikTok tap + → Text, then paste'); setTimeout(() => window.open('https://www.tiktok.com/', '_blank', 'noopener'), 900); }
  if (a === 'more') { if (navigator.share) { try { await navigator.share({ title: s.label || 'Just One More Lord', text: msg }); } catch (e) { if (e.name !== 'AbortError') copyText(msg).then(() => toast('Copied with the link — paste it anywhere')); } }
    else copyText(msg).then(() => toast('Copied with the link — paste it anywhere')); }
  if (a === 'pic' && s.first) { hideSel(); const ref = (s.label || s.first).replace(/\s*\([^)]*\)\s*$/, '').replace(/–/g, '-'); try { sessionStorage.setItem('jom:vp', JSON.stringify({ ref, tr: s.tr || curTr(), verses: s.verses || null })); } catch {} go('versepic-' + encodeURIComponent(ref)); }
  if (a === 'study' && s.first) openVerse(s.first);
  if (a === 'awmi' && s.first) { const r = String(s.first).replace(/\s*\([^)]*\)\s*$/, ''); window.open(awmiLink(r), '_blank', 'noopener'); copyText(r); toast(awmiFree(r) ? `Andrew's notes open on AWMI's site: pick ${r} in the Book, Chapter and Verse menus (copied)` : `This book isn't in Andrew's free online commentary, so his Bible reading plan opens: tap “Andrew's Notes” on any day`); }
  if (a === 'note' && s.first) { const r = s.first; hideSel(); openVerse(r); let n = 0; const f = () => { const ta = $('#dlg [data-note]'); if (ta) { ta.scrollIntoView({ block: 'center' }); ta.focus(); } else if (n++ < 40) setTimeout(f, 100); }; setTimeout(f, 150); }
  if (a === 'friend') shareToFriend(s);
  if (s === SEL && a !== 'more') hideSel(a !== 'copy');
}
/* "John 3:16-18" / "John 3:16, 18" from verse numbers */
function verseSpan(nums) { const n = [...new Set(nums)].sort((a, b) => a - b), out = []; for (let i = 0; i < n.length; i++) { let j = i; while (j + 1 < n.length && n[j + 1] === n[j] + 1) j++; out.push(j > i ? `${n[i]}-${n[j]}` : `${n[i]}`); i = j; } return out; }
function readerSelection(vs, partial) {
  const rt = $('#rtext'); if (!rt || !vs.length) return null; const { book, ch, tr } = rt.dataset;
  const nums = vs.map(v => +v.id.slice(1)).filter(Boolean); const span = verseSpan(nums);
  const label = `${book} ${ch}:${span.join(', ')}${tr ? ' (' + tr + ')' : ''}`;
  const text = partial || vs.sort((a, b) => +a.id.slice(1) - +b.id.slice(1)).map(v => { const c = v.cloneNode(true); $$('sup', c).forEach(x => x.remove()); return c.textContent.trim(); }).join(' ');
  const hash = `read-${rt.dataset.code}.${ch}.${span.join(',')}`;
  const verses = partial ? null : vs.sort((a, b) => +a.id.slice(1) - +b.id.slice(1)).map(v => { const c = v.cloneNode(true); $$('sup', c).forEach(x => x.remove()); return { v: +v.id.slice(1), t: c.textContent.trim().replace(/^\d+\s*/, '') }; });
  const note = notesFor(vs.map(v => v.dataset.ref));
  return { mode: 'verse', label, hash, tr: rt.dataset.trc || curTr(), verses, refs: vs.map(v => v.dataset.ref), first: vs[0].dataset.ref, note, msg: shareMsg(`“${partial ? '…' + text.trim() + '…' : text}”`, label, hash, '', note) };
}
function letterSelection(ls, partial) {
  const lines = partial ? [partial.trim()] : ls.sort((a, b) => a.dataset.i - b.dataset.i).map(l => { const [t, r] = LOVE.letter[+l.dataset.i] || []; return t ? t + (r ? ` (${r})` : '') : ''; }).filter(Boolean);
  if (!lines.length) return null;
  return { mode: 'letter', label: 'A love letter from your Father', hash: 'love-letter', msg: shareMsg(lines.join('\n'), '', 'love-letter', '💌 A love letter from your Father') };
}
function refreshSel() {
  const vs = $$('#rtext .rverse.sel'), ls = $$('.letter .lline.sel');
  const o = vs.length ? readerSelection(vs) : ls.length ? letterSelection(ls) : null;
  if (o) showSel(o); else hideSel();
}
document.addEventListener('click', e => {
  if (e.target.closest('#selbar, button, a, input, select, textarea')) return;
  const v = e.target.closest('#rtext .rverse'), l = e.target.closest('.letter .lline');
  if (!v && !l) return; if (String(getSelection()).trim().length > 1) return; // they are drag-selecting words
  e.stopPropagation(); (v || l).classList.toggle('sel'); try { (v || l).blur(); } catch {} refreshSel();
}, true);
/* drag-select words → share exactly those words */
let selT; document.addEventListener('selectionchange', () => { clearTimeout(selT); selT = setTimeout(() => {
  const s = getSelection(), t = String(s).replace(/\s+/g, ' ').trim(); if (t.length < 3 || !s.rangeCount) return;
  const r = s.getRangeAt(0), host = (n => n?.nodeType === 1 ? n : n?.parentElement)(r.commonAncestorContainer);
  const inRead = host?.closest('#rtext'), inLetter = host?.closest('.letter'); if (!inRead && !inLetter) return;
  if (inRead) { const vs = $$('#rtext .rverse').filter(v => r.intersectsNode(v)); const o = readerSelection(vs, t); if (o) showSel(o); }
  else { const o = letterSelection([], t); if (o) showSel(o); }
}, 400); });
window.addEventListener('hashchange', () => hideSel());
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#selbar.on')) hideSel(); });
/* a row of share buttons for whole pages (used by the love letter) */
function shareRow(id) { return `<div class="sharerow" id="${id}"><span class="kicker">Share it</span><div class="selbtns"><button data-s="wa">${SHICON.wa}<span>WhatsApp</span></button><button data-s="fb">${SHICON.fb}<span>Facebook</span></button><button data-s="tt">${SHICON.tt}<span>TikTok</span></button><button data-s="copy">${SHICON.copy}<span>Copy</span></button><button data-s="friend">${SHICON.friend}<span>Friend</span></button><button data-s="more">${ICON.share}<span>More</span></button></div></div>`; }
function wireShareRow(id, get) { const r = document.getElementById(id); if (r) r.onclick = e => { const a = e.target.closest('[data-s]')?.dataset.s; if (a) sendShare(a, get()); }; }

/* ---------- My Library ---------- */
function viewLibrary() {
  setNav('library'); document.title = 'My library — Just One More Lord';
  const pl = Object.keys(MY.places).map(id => byId[id]).filter(Boolean);
  const vs = Object.entries(MY.verses).sort((a, b) => b[1].d - a[1].d);
  const hls = Object.entries(MY.hl); const ns = Object.entries(MY.notes).sort((a, b) => b[1].d - a[1].d);
  const plans = Object.entries(MY.plans).map(([id, d]) => [ALLPLANS.find(j => j.id === id), d]).filter(x => x[0]);
  const vbtn = (r, extra = '') => `<button class="ritem" data-verse="${esc(r)}"><div><b>${esc(r)}</b>${extra}</div><span class="tag">Open</span></button>`;
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">Saved on this device</p><h1>My library</h1><p>Your saved places, verses, highlights, notes and reading plans. Nothing is uploaded; use the backup below to move them to another phone.</p></div>
    <div class="linkrow"><button class="btn ghost sm" id="bk">Download backup</button><label class="btn ghost sm" for="rs">Restore backup</label><input id="rs" type="file" accept="application/json" hidden></div></div>
    <div class="statrow">${[[pl.length, 'places'], [vs.length, 'verses'], [hls.length, 'highlights'], [ns.length, 'notes'], [plans.length, 'plans']].map(([n, l]) => `<div><b>${n}</b><span>${l}</span></div>`).join('')}</div>
    <h2 class="libh">My progress</h2>${progressHTML()}
    <div class="linkrow" style="margin-top:14px"><button class="btn sm" data-go="memory">Scripture memory (${Object.keys(MY.mem || {}).length})</button><button class="btn ghost sm" data-go="prayer">Prayer journal</button><button class="btn ghost sm" data-go="plan-year">Bible in a year</button><button class="btn ghost sm" data-go="progress">My Bible progress map</button><button class="btn ghost sm" data-go="journal">My journal</button><button class="btn ghost sm" data-go="wrapped">My year in the Word</button></div>
    <h2 class="libh">Saved places</h2>${pl.length ? `<div class="grid" id="libp">${pl.map(placeCard).join('')}</div>` : '<p class="empty">Tap “Save place” on any place page.</p>'}
    <h2 class="libh">Saved verses</h2>${vs.length ? `<div class="rlist">${vs.map(([r, x]) => vbtn(r, x.t ? `<span>${esc(x.t.slice(0, 160))}${x.t.length > 160 ? '…' : ''}</span>` : '')).join('')}</div>` : '<p class="empty">Tap any verse, then “Save verse”.</p>'}
    <h2 class="libh">Highlights</h2>${hls.length ? `<div class="chips">${hls.map(([r, c]) => `<button class="chip hlchip hl-${c}" data-verse="${esc(r)}">${esc(r)}</button>`).join('')}</div>` : '<p class="empty">No highlights yet.</p>'}
    <h2 class="libh">Notes</h2>${notesByTagHTML()}
    <h2 class="libh">Reading plans</h2>${plans.length ? `<div class="rlist">${plans.map(([j, d]) => `<button class="ritem" data-go="plan-${j.id}"><div><b>${esc(j.n)}</b><span>${(d.done || []).length} of ${j.stops.length} days done</span></div><span class="tag">${Math.round(100 * (d.done || []).length / j.stops.length)}%</span></button>`).join('')}</div>` : '<p class="empty">Start a plan from the <button class="inl" data-go="plans">Plans</button> page.</p>'}
    <h2 class="libh">Offline Bible</h2><p class="muted">Save the whole English Bible (World English Bible) plus the Hebrew and Greek with word-by-word English (about 45 MB), so the reader, search and concordance work without signal.</p>
    <div class="linkrow"><button class="btn sm" id="offl">Save the Bible for offline use</button><span class="small muted" id="offp"></span></div></div></section>`;
  fillCardImages($('#libp') || main);
  $('#bk').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(MY, null, 1)], { type: 'application/json' })); a.download = `just-one-more-lord-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click(); };
  $('#rs').onchange = async e => { try { const d = JSON.parse(await e.target.files[0].text()); for (const k of ['places', 'verses', 'notes', 'hl', 'plans', 'quiz']) Object.assign(MY[k], d[k] || {}); if (Array.isArray(d.prayers)) MY.prayers = [...MY.prayers, ...d.prayers.filter(p => !MY.prayers.some(x => x.id === p.id))]; saveMy(); toast('Backup restored'); viewLibrary(); } catch { toast('That file is not a valid backup'); } };
  $('#offl').onclick = async () => { const reg = await navigator.serviceWorker?.ready; if (!reg?.active) { toast('Offline saving needs the installed site — open it online first'); return; }
    await loadConc(); const files = ['lex-h.json', 'lex-g.json']; conc.starts.forEach(b => b.counts.forEach((_, i) => files.push(`text/${b.code}.${i + 1}.json`))); const webs = []; conc.starts.forEach(b => b.counts.forEach((_, i) => webs.push(new URL(`data/web/${b.code}.${i + 1}.json`, location.href).href))); conc.starts.forEach(b => webs.push(new URL(`data/gracech/${b.code}.json`, location.href).href));
    const base = new URL(CONC, location.href).href; navigator.serviceWorker.onmessage = m => { if (m.data?.type === 'cache-progress') { $('#offp') && ($('#offp').textContent = m.data.done >= m.data.total ? 'Saved — the Bible now works offline.' : `Saving… ${Math.round(100 * m.data.done / m.data.total)}%`); } };
    reg.active.postMessage({ type: 'cache-bible', files: [...webs, ...files.map(f => base + f)] }); $('#offp').textContent = 'Starting…'; };
}
function placeTools(p) {
  const on = !!MY.places[p.id];
  return `<div class="ptools"><button class="pill${on ? ' on' : ''}" id="savePlace" aria-pressed="${on}">${ICON.star(on)}<span>${on ? 'Saved' : 'Save place'}</span></button><button class="pill" id="sharePlace">${ICON.share}<span>Share</span></button><button class="pill" data-go="quiz-${p.id}">Quiz</button><button class="pill" data-go="study-${p.id}">Group study</button><button class="pill" data-go="present-place-${p.id}">Present</button><button class="pill" id="lessPlace">Add to lesson</button><button class="pill" data-go="embed">Add to a website</button></div>`;
}
function enhancePlace(id) {
  const p = byId[id]; const host = $('.phero .in'); if (!p || !host || $('.ptools', host)) return; track('visited', id);
  const li = localImg(id), pb = $('#pbg'); if (li && pb && !$('img', pb)) pb.innerHTML = `<img src="${esc(li.src)}" alt="${esc(p.n)} today">`;
  host.insertAdjacentHTML('beforeend', placeTools(p));
  $('#savePlace').onclick = e => { if (MY.places[p.id]) delete MY.places[p.id]; else MY.places[p.id] = Date.now(); saveMy(); const on = !!MY.places[p.id]; const b = e.currentTarget; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.innerHTML = `${ICON.star(on)}<span>${on ? 'Saved' : 'Save place'}</span>`; toast(on ? 'Saved to your library' : 'Removed from your library'); };
  $('#lessPlace').onclick = () => lessonAdd({ k: 'place', ref: p.id, t: p.n });
  $('#sharePlace').onclick = () => shareIt({ title: `${p.n} — Just One More Lord`, text: `${p.n}: ${p.sum || ''}`.slice(0, 220), hash: 'place-' + p.id });
  connectPlace(p);
}

/* ---------- verse of the day ---------- */
const ALLV = PLACES.flatMap(p => (p.v || []).filter(v => /:\d/.test(v[0])).map(v => ({ ref: v[0], ctx: v[1], p })));
function dayIndex() { const d = new Date(); return Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(2026, 0, 1)) / 864e5); }
/* verse of the day: a hand-picked grace verse (data/votd.js), the same one the 05:30 phone notification sends; linked to a Bible place when that chapter names one */
const VOTD = window.JOM_VOTD || [];
function votdDay() { const d = new Date(); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5); }
function votd() {
  if (!VOTD.length) { const n = ALLV.length; if (!n) return null; const x = ALLV[((dayIndex() * 7919) % n + n) % n]; return Object.assign({ at: readHash(x.ref) }, x); }
  const [ref, cc, v1, v2] = VOTD[votdDay() % VOTD.length]; const ck = chapterKey(ref);
  const p = PLACES.find(q => (q.v || []).some(v => chapterKey(v[0]) === ck || chapterKey(v[0]).replace(/^Psalm /, 'Psalms ') === ck.replace(/^Psalm /, 'Psalms ')));
  return { ref, at: `${cc}.${v1}`, p: p || null, ctx: '' };
}
async function homeVotd() {
  const x = votd(); const feat = $('#votdslot') || $('#feat')?.closest('.band'); if (!x || !feat) return;
  feat.insertAdjacentHTML(feat.id === 'votdslot' ? 'afterend' : 'beforebegin', `<section class="band votd"><div class="wrap"><div class="votdcard"><div><p class="kicker">Verse of the day · ${new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}${streak() ? ` <span class="streakchip">🔥 ${streak()}-day streak</span>` : ''}</p>
    <blockquote class="vtext" id="votdt"><span class="spin sk-on"></span>Loading…</blockquote><p class="votdref"><button class="vref" data-verse="${esc(x.ref)}">${esc(x.ref)}</button>${x.ctx ? ` <span class="muted">· ${esc(x.ctx)}</span>` : ''}</p>
    <div class="linkrow"><button class="btn sm" data-go="read-${esc(x.at)}">Read the chapter</button>${x.p ? `<button class="btn ghost sm" data-go="place-${x.p.id}">Visit ${esc(x.p.n)} →</button>` : ''}<button class="btn ghost sm" id="votdShare">${ICON.share} Share</button><a class="btn ghost sm" id="votdCal" download="verse-of-the-day.ics">Daily reminder</a></div></div>
    ${x.p ? `<button class="votdph" data-go="place-${x.p.id}" data-wiki="${esc(x.p.wiki || x.p.n)}" aria-label="${esc(x.p.n)}"><div class="ph"><div class="mono">${monogram(x.p.n)}</div></div><span>${esc(x.p.n)}</span></button>` : ''}</div></div></section>`);
  fillCardImages($('.votd'));
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Just One More Lord//EN', 'BEGIN:VEVENT', 'UID:votd-' + Date.now() + '@justonemorelord', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z',
    'DTSTART:' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + 'T070000', 'DURATION:PT10M', 'RRULE:FREQ=DAILY', 'SUMMARY:Verse of the day — Just One More Lord', 'DESCRIPTION:Open today\'s verse and place: ' + SITE, 'URL:' + SITE,
    'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', 'DESCRIPTION:Verse of the day', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  $('#votdCal').href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  let txt = ''; try { const v = await bibleText(x.ref); txt = v.verses.map(y => y.t).join(' ') || v.text; $('#votdt').innerHTML = esc(txt); } catch { $('#votdt').innerHTML = `<span class="muted">${esc(x.ctx || 'Tap Read the chapter to open today\'s verse.')}</span>`; }
  $('#votdShare').onclick = () => shareIt({ title: 'Verse of the day', text: txt ? `“${txt}” — ${x.ref}` : x.ref, hash: 'read-' + x.at });
}

/* ---------- reading plans (one day per journey stage) ---------- */
function viewPlans() {
  setNav('plans'); document.title = 'Reading plans — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">Read and travel</p><h1>Reading plans</h1><p>Walk through Scripture one stage at a time: each day gives you a passage, the place where it happened and a map. Your progress is saved on this device.</p></div></div>
    <div class="grid">${ALLPLANS.map(j => { const d = MY.plans[j.id]?.done || []; const pc = Math.round(100 * d.length / j.stops.length);
      return `<button class="jcard plancard" data-go="plan-${j.id}"><h3>${esc(j.n)}</h3><p class="muted small" style="margin:0">${j.stops.length} days · ${esc(j.ref)}</p><div class="prog" aria-label="${pc}% complete"><i style="width:${pc}%"></i></div><span class="small">${d.length ? `${d.length} of ${j.stops.length} days done` : 'Start this plan →'}</span></button>`; }).join('')}</div></div></section>`;
}
function planDayLinks(ref) { const ck = chapterKey(ref), m = ck.match(/^(.+)\s(\d+)$/); if (!m) return '';
  const t = chapterTeach(m[1], +m[2])[0], pl = PLACES.filter(p => (p.v || []).some(v => chapterKey(v[0]) === ck || chapterKey(v[0]).replace(/^Psalm /, 'Psalms ') === ck)).slice(0, 2);
  return `${t ? `<button class="btn ghost sm" data-go="${esc(t[0])}">✝ Grace lesson</button>` : ''}${pl.map(p => `<button class="btn ghost sm" data-go="place-${p.id}">📍 ${esc(p.n)}</button>`).join('')}`; }
function viewPlan(id) {
  const j = ALLPLANS.find(x => x.id === id); if (!j) return viewNotFound(); setNav('plans'); document.title = `${j.n} — reading plan`;
  const st = MY.plans[j.id] || (MY.plans[j.id] = { done: [], start: Date.now() }); saveMy();
  const draw = () => { const d = st.done; const nextDay = j.stops.findIndex((_, i) => !d.includes(i)); const pc = Math.round(100 * d.length / j.stops.length);
    main.innerHTML = `<section class="band"><div class="wrap"><div class="crumbs"><button data-go="plans">Plans</button> › ${esc(j.n)}</div><h1>${esc(j.n)}</h1><p class="lead">${esc(j.intro || j.ref)}</p>
      <div class="prog big"><i style="width:${pc}%"></i></div><p class="small muted">${d.length} of ${j.stops.length} days done${nextDay >= 0 ? '' : ' — plan complete! 🎉'}</p>
      <ol class="days">${j.stops.map((s, i) => { const p = byId[s[0]]; return `<li class="${d.includes(i) ? 'done' : ''}${i === nextDay ? ' today' : ''}"><label class="chk"><input type="checkbox" data-day="${i}" ${d.includes(i) ? 'checked' : ''}><span>Day ${i + 1}</span></label>
        <div>${p ? `<b>${esc(p.n)}</b> · ` : ''}${s[3] ? `<b>${esc(s[2])}</b>` : `<button class="vref" data-verse="${esc(s[1])}">${esc(s[1])}</button><p class="muted small">${esc(s[2] || '')}</p>`}
        <div class="linkrow"><button class="btn ghost sm" data-go="read-${esc(readHash(s[1]))}">Read</button>${p ? `<button class="btn ghost sm" data-go="place-${p.id}">The place</button>` : planDayLinks(s[1])}</div></div></li>`; }).join('')}</ol>
      <div class="linkrow">${byId[j.stops[0][0]] ? `<button class="btn ghost sm" data-go="journey-${j.id}">See the whole journey on the map</button><button class="btn ghost sm" data-go="fly-${j.id}">3D fly-over</button>` : ''}<button class="btn ghost sm" id="rstPlan">Restart plan</button></div>
      <div class="panel planrem"><h2>Daily reminder</h2><p class="small muted">Get a reminder on your phone every day at the time you choose, with a link straight to today's reading. It goes into your phone's calendar, so it works even when the app is closed.</p>
        <div class="linkrow"><label class="sr" for="prt">Reminder time</label><input type="time" id="prt" value="${esc(st.rt || '07:00')}"><a class="btn sm" id="prcal" download="${esc(j.id)}-reminder.ics">Add daily reminder</a></div>
        ${st.rt ? `<p class="small okt">Reminder set for ${esc(st.rt)} every day.</p>` : ''}</div></div></section>`;
    main.querySelector('.days').onchange = e => { const i = +e.target.dataset.day; if (e.target.checked) { if (!st.done.includes(i)) st.done.push(i); } else st.done = st.done.filter(x => x !== i); saveMy(); draw(); track(); if (e.target.checked) toast(st.done.length === j.stops.length ? 'Plan complete — well done!' : `Day ${i + 1} done`); };
    $('#rstPlan').onclick = () => { if (confirm('Clear your progress for this plan?')) { st.done = []; saveMy(); draw(); } };
    const mk = () => { const [hh, mm] = ($('#prt').value || '07:00').split(':'), d = new Date(), day = d.toISOString().slice(0, 10).replace(/-/g, '');
      const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Just One More Lord//EN', 'BEGIN:VEVENT', `UID:plan-${j.id}-${Date.now()}@justonemorelord`, 'DTSTAMP:' + d.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z',
        `DTSTART:${day}T${hh}${mm}00`, 'DURATION:PT15M', `RRULE:FREQ=DAILY;COUNT=${Math.max(1, j.stops.length - st.done.length)}`, `SUMMARY:Today's reading: ${j.n.replace(/[,;]/g, ' ')}`,
        `DESCRIPTION:Open today's reading in Just One More Lord: ${SITE}#plan-${j.id}`, `URL:${SITE}#plan-${j.id}`, 'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', "DESCRIPTION:Time for today's reading", 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
      $('#prcal').href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })); };
    mk(); $('#prt').onchange = mk; $('#prcal').onclick = () => { st.rt = $('#prt').value || '07:00'; saveMy(); setTimeout(() => { toast(`Open the file to add the reminder for ${st.rt} every day`); draw(); }, 400); }; };
  draw();
}
function markPlanProgress(chapter) { // reading a plan's chapter in the reader ticks that day
  for (const j of ALLPLANS) { const st = MY.plans[j.id]; if (!st) continue; j.stops.forEach((s, i) => { if ((s[3] ? s[3].includes(chapter) && s[3].every(c => MY.readCh[c] || c === chapter) : chapterKey(s[1]) === chapter) && !st.done.includes(i)) { st.done.push(i); saveMy(); toast(`${j.n}: day ${i + 1} marked as read`); } }); }
}

/* ---------- quizzes ---------- */
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [a[i], a[k]] = [a[k], a[i]]; } return a; };
const pickN = (arr, n, not) => shuffle(arr.filter(x => !not.includes(x))).slice(0, n);
const bookOf = r => (String(r).match(/^(.+?)\s+\d/) || [])[1];
function questionsFor(p) {
  const qs = []; const others = PLACES.filter(o => o.id !== p.id);
  const locOf = o => (o.loc || '').split(/[;.]/)[0].trim();
  if (locOf(p)) { const wrong = [...new Set(others.map(locOf).filter(l => l && l !== locOf(p)))]; if (wrong.length >= 3) qs.push({ q: `Where is ${p.n} today?`, a: locOf(p), o: pickN(wrong, 3, []), go: 'place-' + p.id }); }
  const bks = [...new Set((p.v || []).map(v => bookOf(v[0])).filter(Boolean))];
  if (bks.length) { const allB = [...new Set(ALLV.map(x => bookOf(x.ref)).filter(Boolean))]; const w = pickN(allB, 3, bks); if (w.length === 3) qs.push({ q: `Which book of the Bible mentions ${p.n}?`, a: shuffle(bks)[0], o: w, go: 'place-' + p.id }); }
  const v = shuffle(p.v || [])[0]; if (v && v[1]) { const w = pickN(others.filter(o => o.v?.length).map(o => o.n), 3, [p.n]); qs.push({ q: `Where did this happen? “${v[1]}” (${v[0]})`, a: p.n, o: w, go: 'place-' + p.id }); }
  const ds = discsFor(p.id); if (ds.length) { const d = shuffle(ds)[0]; const w = pickN(DISCS.filter(x => x.place !== p.id).map(x => x.n), 3, [d.n]); if (w.length === 3) qs.push({ q: `Which discovery is connected with ${p.n}?`, a: d.n, o: w, go: 'disc-' + d.id }); }
  const js = journeysWith(p.id); if (js.length) { const w = pickN(JOURNEYS.filter(x => !js.includes(x)).map(x => x.n), 3, []); if (w.length) qs.push({ q: `${p.n} is a stop on which journey?`, a: js[0].n, o: w, go: 'journey-' + js[0].id }); }
  if (p.pr && PREC[p.pr]) qs.push({ q: `How sure are scholars about the location of ${p.n}?`, a: PREC[p.pr][0], o: Object.values(PREC).map(x => x[0]).filter(x => x !== PREC[p.pr][0]), go: 'place-' + p.id });
  return qs;
}
function viewQuiz(id) {
  setNav('quiz'); const p = id ? byId[id] : null;
  let qs = p ? questionsFor(p) : shuffle(PLACES.filter(x => x.v?.length)).slice(0, 14).flatMap(x => shuffle(questionsFor(x)).slice(0, 1)).slice(0, 10);
  qs = qs.map(q => ({ ...q, opts: shuffle([q.a, ...q.o.slice(0, 3)]) }));
  const title = p ? `Quiz: ${p.n}` : 'Bible places quiz'; document.title = title + ' — Just One More Lord';
  let i = 0, score = 0;
  const draw = () => {
    if (i >= qs.length) { const best = MY.quiz[id || 'all'] = Math.max(MY.quiz[id || 'all'] || 0, score); if (score === qs.length) MY.quizPerfect = 1; saveMy(); track();
      main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">${esc(title)}</p><h1>You scored <span class="neon-txt">${score} / ${qs.length}</span></h1><p class="lead">${score === qs.length ? 'Perfect — outstanding!' : score >= qs.length * .7 ? 'Excellent knowledge of the Bible lands.' : 'Good effort — explore the places and try again.'}</p><p class="muted small">Your best: ${best} / ${qs.length}</p>
        <div class="linkrow"><button class="btn" id="again">Play again</button><button class="btn ghost" id="shq">${ICON.share} Challenge a friend</button><button class="btn ghost" data-go="battle">Quiz battle</button>${p ? `<button class="btn ghost" data-go="place-${p.id}">Back to ${esc(p.n)}</button>` : ''}</div></div></section>`;
      $('#again').onclick = () => viewQuiz(id); $('#shq').onclick = () => shareIt({ title, text: `I scored ${score}/${qs.length} on the ${title} — can you beat me?`, hash: id ? 'quiz-' + id : 'quiz' }); return; }
    const q = qs[i];
    main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">${esc(title)} · question ${i + 1} of ${qs.length}</p><div class="prog"><i style="width:${100 * i / qs.length}%"></i></div>
      <h2 class="qq">${esc(q.q)}</h2><div class="qopts">${q.opts.map((o, k) => `<button class="qopt" data-k="${k}">${esc(o)}</button>`).join('')}</div><div id="qfb" aria-live="polite"></div></div></section>`;
    $('.qopts').onclick = e => { const b = e.target.closest('.qopt'); if (!b || $('.qopts').dataset.done) return; $('.qopts').dataset.done = 1; const ok = q.opts[+b.dataset.k] === q.a; if (ok) score++;
      $$('.qopt').forEach(x => { if (q.opts[+x.dataset.k] === q.a) x.classList.add('right'); else if (x === b) x.classList.add('wrong'); x.disabled = true; });
      $('#qfb').innerHTML = `<p class="${ok ? 'notice' : 'notice warn'}">${ok ? 'Correct!' : `The answer is <b>${esc(q.a)}</b>.`} <button class="inl" data-go="${q.go}">Learn more</button></p><div class="linkrow"><button class="btn" id="qn">${i + 1 < qs.length ? 'Next question →' : 'See my score'}</button></div>`;
      $('#qn').onclick = () => { i++; draw(); }; $('#qn').focus(); };
  };
  if (!qs.length) { main.innerHTML = `<section class="band"><div class="wrap"><p class="empty">No quiz is available for this place yet.</p></div></section>`; return; }
  draw();
}

/* ---------- near me ---------- */
function viewNear() {
  setNav(''); document.title = 'Bible places near me — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">Travelling?</p><h1>Bible places near me</h1><p>Find the nearest biblical sites to where you are now — useful in Israel, Jordan, Egypt, Turkey, Greece, Italy or anywhere else. Your location stays on your device.</p></div></div>
    <div class="linkrow"><button class="btn" id="locate">Use my location</button></div><div id="nearres" style="margin-top:20px"></div></div></section>`;
  $('#locate').onclick = () => { if (!navigator.geolocation) { $('#nearres').innerHTML = '<p class="empty">This device cannot share its location.</p>'; return; }
    $('#nearres').innerHTML = '<p class="muted"><span class="spin"></span>Finding you…</p>';
    navigator.geolocation.getCurrentPosition(async pos => { const me = { lat: pos.coords.latitude, lon: pos.coords.longitude };
      const list = PLACES.map(p => ({ p, d: km(me, p) })).sort((a, b) => a.d - b.d).slice(0, 12); const fmt = d => d < 10 ? d.toFixed(1) + ' km' : Math.round(d).toLocaleString() + ' km';
      $('#nearres').innerHTML = `<div class="jlayout"><div class="mapbox tall" id="nmap"></div><div class="rlist">${list.map(x => `<button class="ritem" data-go="place-${x.p.id}"><div><b>${esc(x.p.n)}</b><span>${esc(x.p.loc || '')}</span></div><span class="tag">${fmt(x.d)}</span></button>`).join('')}</div></div>`;
      const mp = await makeMap($('#nmap'), { markers: [{ ...me, label: 'You are here', kind: 'main' }, ...list.map(x => ({ lat: x.p.lat, lon: x.p.lon, label: x.p.n, sub: fmt(x.d), kind: 'place', go: 'place-' + x.p.id }))], maxZoom: 11 }); },
    err => { $('#nearres').innerHTML = `<p class="empty">${err.code === 1 ? 'Location permission was declined. Allow location for this site in your browser settings, then try again.' : 'Your location could not be found right now. Try again outdoors or with Wi-Fi on.'}</p>`; }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 }); };
}

/* ---------- display settings, install, offline ---------- */
const PREF = (() => { try { return JSON.parse(localStorage.getItem('jom:pref') || '{}') || {}; } catch { return {}; } })();
function applyPrefs() { const r = document.documentElement; r.style.setProperty('--fs', PREF.size || 1); r.dataset.contrast = PREF.hc ? 'high' : ''; r.dataset.motion = PREF.rm ? 'reduce' : '';
  const th = PREF.theme === 'auto' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : '') : PREF.theme === 'light' ? 'light' : ''; r.dataset.theme = th;
  const tc = $('meta[name="theme-color"]'); if (tc) tc.content = th === 'light' ? '#f3fbfd' : '#020a10'; const lt = $('#ltTog'); if (lt) lt.checked = th === 'light';
  $$('#aaPanel [data-size]').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.size === +(PREF.size || 1)))); const hc = $('#hcTog'), rm = $('#rmTog'); if (hc) hc.checked = !!PREF.hc; if (rm) rm.checked = !!PREF.rm; }
function savePrefs() { try { localStorage.setItem('jom:pref', JSON.stringify(PREF)); } catch {} applyPrefs(); }
(() => { const btn = $('#aaBtn'), pan = $('#aaPanel'); if (!btn) return; applyPrefs();
  btn.onclick = e => { e.stopPropagation(); pan.hidden = !pan.hidden; btn.setAttribute('aria-expanded', !pan.hidden); };
  document.addEventListener('click', e => { if (!pan.hidden && !e.target.closest('.tools')) { pan.hidden = true; btn.setAttribute('aria-expanded', 'false'); } });
  pan.onclick = e => { const s = e.target.closest('[data-size]'); if (s) { PREF.size = +s.dataset.size; savePrefs(); } };
  $('#hcTog').onchange = e => { PREF.hc = e.target.checked; savePrefs(); }; const lt = $('#ltTog'); if (lt) lt.onchange = e => { PREF.theme = e.target.checked ? 'light' : 'dark'; savePrefs(); };
  try { matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { if (PREF.theme === 'auto') applyPrefs(); }); } catch {} $('#rmTog').onchange = e => { PREF.rm = e.target.checked; savePrefs(); };
  let deferred = null; const ib = $('#installBtn');
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; ib.hidden = false; showInstallBanner(); });
  ib.onclick = async () => { if (deferred) { deferred.prompt(); await deferred.userChoice; deferred = null; ib.hidden = true; } };
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !navigator.standalone;
  function showInstallBanner() { if (document.documentElement.classList.contains('embed') || window.top !== window || localStorage.getItem('jom:noinstall') || matchMedia('(display-mode: standalone)').matches || $('#instb')) return;
    document.body.insertAdjacentHTML('beforeend', `<div class="instb" id="instb" role="dialog" aria-label="Install the app"><img src="icons/app-192.png" alt=""><div><b>Install Just One More Lord</b><span>${ios ? 'Tap the Share button, then “Add to Home Screen”.' : 'Add it to your home screen — it works offline too.'}</span></div>${ios ? '' : '<button class="btn sm" id="instgo">Install</button>'}<button class="dx" id="instx" aria-label="Not now">×</button></div>`);
    $('#instgo')?.addEventListener('click', () => { ib.click(); $('#instb')?.remove(); }); $('#instx').onclick = () => { localStorage.setItem('jom:noinstall', 1); $('#instb').remove(); }; }
  if (ios) setTimeout(showInstallBanner, 20000);
/* "A new version is ready" — so nobody is stuck on an old copy of the app */
let UPD_SHOWN = false;
function updBanner() {
  if (UPD_SHOWN || document.body.classList.contains('chatmode')) return; UPD_SHOWN = true;
  const b = document.createElement('div'); b.className = 'updbar'; b.setAttribute('role', 'status');
  b.innerHTML = `<span>✨ <b>A new version of the app is ready</b></span><button class="btn sm" id="updGo">Update now</button><button class="selx" id="updX" aria-label="Later">×</button>`;
  document.body.append(b); requestAnimationFrame(() => b.classList.add('on'));
  $('#updGo').onclick = () => location.reload(); $('#updX').onclick = () => b.remove();
}
function updWatch(reg) {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) updBanner(); });
  reg.addEventListener('updatefound', () => { const w = reg.installing; if (w) w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) updBanner(); }); });
}
  if ('serviceWorker' in navigator && location.protocol === 'https:') addEventListener('load', () => navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => { updWatch(reg); const chk = () => reg.update().catch(() => {}); setInterval(chk, 30 * 60e3); document.addEventListener('visibilitychange', () => { if (!document.hidden) chk(); }); }).catch(() => {}));
  if ('serviceWorker' in navigator) { const had = !!navigator.serviceWorker.controller; let reloaded = false; navigator.serviceWorker.addEventListener('controllerchange', () => { if (!had || reloaded) return; reloaded = true; try { sessionStorage.setItem('jom:updated', '1'); } catch {} location.reload(); }); }
  try { if (sessionStorage.getItem('jom:updated')) { sessionStorage.removeItem('jom:updated'); setTimeout(() => toast('✨ The app has been updated'), 1200); } } catch {}
})();

/* ======================================================================================
   STAGE 2: Bible timeline, family tree, group study, chapter reading plans, then & now, 3D fly-overs.
   ====================================================================================== */
const TL = window.JOM_TIMELINE || [], FAM = window.JOM_FAMILY || [];
const LANES = [['em', 'Empires'], ['ld', 'Leaders & kings'], ['pr', 'Prophets'], ['ev', 'Events']];
const yrLbl = y => y < 0 ? `${-y} BC` : `AD ${y || 1}`;
function viewTimeline() {
  setNav('timeline'); document.title = 'Bible timeline — Just One More Lord';
  let pxy = +(localStorage.getItem('jom:tlz') || 0.5); const Y0 = -2100, Y1 = 110;
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">From Abraham to Revelation</p><h1>Bible timeline</h1><p>Empires, kings, prophets and events side by side. Zoom in, scroll sideways and tap anything to read about it. Dates are approximate; items marked ≈ are debated.</p></div>
    <div class="linkrow"><button class="btn ghost sm" data-go="chronology">From Adam to today</button><button class="btn ghost sm" data-go="feasts">Feasts</button><button class="btn ghost sm" data-go="kingdoms">Kingdom maps</button><button class="btn ghost sm" id="tlout" aria-label="Zoom out">−</button><button class="btn ghost sm" id="tlin" aria-label="Zoom in">+</button><button class="btn sm" data-go="family">Family tree</button></div></div>
    <div class="chips" id="tljump">${[['Patriarchs', -2000], ['Exodus', -1460], ['Judges', -1380], ['Kings', -1060], ['Exile', -620], ['Return', -545], ['Jesus', -10], ['Apostles', 30]].map(([l, y]) => `<button class="chip" data-y="${y}">${l}</button>`).join('')}</div>
    </div><div class="tlwrap" id="tlw" tabindex="0" aria-label="Timeline, scroll sideways"><div class="tlin" id="tli"></div></div>
    <div class="wrap"><h2 class="libh">The story in order</h2><ol class="tllist">${TL.filter(r => r[3] === 'ev' || r[3] === 'ld').slice().sort((a, b) => a[0] - b[0]).map(r => `<li><span class="yr">${r[7] ? '≈ ' : ''}${yrLbl(r[0])}</span><button class="inl" data-tl="${TL.indexOf(r)}">${esc(r[2])}</button>${r[4] ? ` <button class="vref sm" data-verse="${esc(r[4])}">${esc(r[4])}</button>` : ''}</li>`).join('')}</ol></div></section>`;
  const draw = () => {
    const W = (Y1 - Y0) * pxy, X = y => (y - Y0) * pxy; let html = `<div class="tlaxis" style="width:${W}px">`;
    const step = pxy >= 2 ? 50 : pxy >= 1 ? 100 : 200;
    for (let y = Math.ceil(Y0 / step) * step; y <= Y1; y += step) html += `<span style="left:${X(y)}px">${y === 0 ? 'BC | AD' : yrLbl(y)}</span>`;
    html += '</div>';
    for (const [lane, lbl] of LANES) {
      const rows = TL.map((r, i) => [r, i]).filter(([r]) => r[3] === lane); const ends = [];
      const items = rows.map(([r, i]) => { const x = X(r[0]), w = Math.max(r[1] != null ? (r[1] - r[0]) * pxy : 0, 8); const lab = r[2].length * 7.8 + 22, est = (lane === 'em' || lane === 'ld') ? Math.max(w, lab) : w + 6 + lab;
        let row = ends.findIndex(e => e < x - 4); if (row < 0) { row = ends.length; ends.push(0); } ends[row] = x + est;
        return `<button class="tli ${lane}${r[1] == null ? ' pt' : ''}" data-tl="${i}" style="left:${x}px;top:${row * 38}px;--w:${w}px" title="${esc(r[2])} (${yrLbl(r[0])}${r[1] != null ? '–' + yrLbl(r[1]) : ''})"><i></i><span>${r[7] ? '≈ ' : ''}${esc(r[2])}</span></button>`; });
      html += `<div class="tllane" style="width:${W}px;height:${Math.max(1, ends.length) * 38 + 8}px"><b class="tlname">${lbl}</b>${items.join('')}</div>`;
    }
    $('#tli').innerHTML = html;
  };
  const zoom = f => { const w = $('#tlw'); const mid = (w.scrollLeft + w.clientWidth / 2) / pxy + Y0; pxy = Math.min(6, Math.max(0.25, pxy * f)); localStorage.setItem('jom:tlz', pxy); draw(); w.scrollLeft = (mid - Y0) * pxy - w.clientWidth / 2; };
  $('#tlin').onclick = () => zoom(1.6); $('#tlout').onclick = () => zoom(1 / 1.6);
  $('#tljump').onclick = e => { const b = e.target.closest('[data-y]'); if (b) $('#tlw').scrollTo({ left: (+b.dataset.y - Y0) * pxy - 20, behavior: 'smooth' }); };
  draw();
}
document.addEventListener('click', e => { const t = e.target.closest('[data-tl]'); if (!t) return; e.preventDefault(); const r = TL[+t.dataset.tl]; if (!r) return; const p = byId[r[5]];
  openDlg(`<p class="kicker">${r[7] ? 'Approximate · debated · ' : 'Approximate · '}${yrLbl(r[0])}${r[1] != null ? ' – ' + yrLbl(r[1]) : ''}</p><h2>${esc(r[2])}</h2><p class="lead">${esc(r[6] || '')}</p>
    <div class="linkrow">${r[4] ? `<button class="btn sm" data-verse="${esc(r[4])}">Read ${esc(r[4])}</button>` : ''}${p ? `<button class="btn ghost sm" data-go="place-${p.id}">Visit ${esc(p.n)}</button>` : ''}</div>`, r[2]); });

/* ---------- family tree ---------- */
function viewFamily() {
  setNav('timeline'); document.title = 'Family tree from Adam to Jesus — Just One More Lord';
  const kids = {}; FAM.forEach(r => { (kids[r[2]] ||= []).push(r); });
  const node = (r, depth) => { const ch = kids[r[0]] || []; const main = r[5]; const open = main || depth < 1;
    return `<li class="fnode${main ? ' main' : ''}" data-name="${esc(r[1].toLowerCase())}"><div class="fcard"><b>${esc(r[1])}</b>${r[4] ? `<span>${esc(r[4])}</span>` : ''}<span class="frow">${r[3] ? `<button class="vref sm" data-verse="${esc(r[3])}">${esc(r[3])}</button>` : ''}${ch.length ? `<button class="ftog" aria-expanded="${open}">${ch.length} ${ch.length === 1 ? 'child' : 'children'}</button>` : ''}</span></div>${ch.length ? `<ul${open ? '' : ' hidden'}>${ch.sort((a, b) => (a[5] || 0) - (b[5] || 0)).map(c => node(c, depth + 1)).join('')}</ul>` : ''}</li>`; };
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">Genesis 5 & 11 · Ruth 4 · Matthew 1 · Luke 3</p><h1>Family tree: Adam to Jesus</h1><p>The highlighted line runs from Adam to Jesus as Genesis, Ruth and Matthew record it. Tap “children” to open other branches — the twelve tribes, Moses and Aaron, Lot and more.</p></div>
    <div class="linkrow"><button class="btn ghost sm" data-go="timeline">Timeline</button></div></div>
    <div class="filters"><label class="sr" for="fq">Find a person</label><input id="fq" type="search" placeholder="Find a person — e.g. Ruth, Boaz, Levi" style="flex:1;max-width:420px"><button class="btn ghost sm" id="fall">Open all</button><button class="btn ghost sm" id="fmain">Main line only</button></div>
    <ul class="ftree">${(kids[null] || kids['null'] || []).map(r => node(r, 0)).join('')}</ul></div></section>`;
  const tree = $('.ftree');
  tree.onclick = e => { const t = e.target.closest('.ftog'); if (!t) return; const ul = t.closest('li').querySelector(':scope > ul'); ul.hidden = !ul.hidden; t.setAttribute('aria-expanded', !ul.hidden); };
  const setAll = (fn) => $$('.fnode', tree).forEach(li => { const ul = li.querySelector(':scope > ul'); if (ul) { ul.hidden = !fn(li); const t = li.querySelector(':scope > .fcard .ftog'); t && t.setAttribute('aria-expanded', !ul.hidden); } });
  $('#fall').onclick = () => setAll(() => true); $('#fmain').onclick = () => setAll(li => li.classList.contains('main'));
  $('#fq').oninput = e => { const q = e.target.value.trim().toLowerCase(); $$('.fnode', tree).forEach(li => li.classList.remove('hit')); if (q.length < 2) return;
    const hits = $$('.fnode', tree).filter(li => li.dataset.name.includes(q)); hits.forEach(li => { li.classList.add('hit'); let p = li.parentElement; while (p && p !== tree) { if (p.tagName === 'UL') p.hidden = false; p = p.parentElement; } });
    hits[0]?.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
}

/* ---------- group study (printable, shareable) ---------- */
function viewStudy(id) {
  const p = byId[id]; if (!p) return viewNotFound(); setNav(''); document.title = `Group study: ${p.n} — Just One More Lord`;
  const vs = (p.v || []).slice(0, 3); const ds = discsFor(p.id).slice(0, 2); const js = journeysWith(p.id);
  const qs = [`Read ${vs.map(v => v[0]).join(', ') || 'the passages'} aloud. What happens at ${p.n}? Who is there, and what do they do?`,
    vs[0] ? `${vs[0][1]} — what does this show us about God's character?` : `Why do you think ${p.n} matters in the Bible's story?`,
    `Look at the map. What would it have been like to live in or travel to ${p.n}?`,
    ds.length ? `Archaeologists found “${ds[0].n}”. How does knowing the real place help you read the Bible?` : `What does ${p.n} look like today? What has changed, and what has stayed the same?`,
    `What is one thing from this passage you want to remember or put into practice this week?`];
  main.innerHTML = `<section class="band study"><div class="wrap prose"><div class="crumbs noprint"><button data-go="place-${p.id}">${esc(p.n)}</button> › Group study</div>
    <p class="kicker">Small group study · about 45 minutes</p><h1>${esc(p.n)}</h1><p class="lead">${esc(p.sum || '')}</p>
    <div class="linkrow noprint"><button class="btn sm" onclick="print()">Print or save as PDF</button><button class="btn ghost sm" id="stsh">${ICON.share} Send to the group</button></div>
    <h3>1 · Open (5 min)</h3><p>Pray together. Ask: <i>Have you ever visited a place that made a story come alive?</i></p>
    <h3>2 · Read (10 min)</h3><div class="verses">${vs.map(v => `<div class="verse"><div class="row"><button class="vref" data-verse="${esc(v[0])}">${esc(v[0])}</button><span>${esc(v[1])}</span></div><div class="vtext stv" data-ref="${esc(v[0])}"></div></div>`).join('')}</div>
    <h3>3 · See the place (10 min)</h3><div class="mapbox" id="stmap" style="height:300px"></div><p>${esc((p.vis || p.hist || '').slice(0, 420))}</p>
    ${ds.length ? `<p><b>Archaeology:</b> ${ds.map(d => `${esc(d.n)} (${esc(STATUS[d.status]?.[0] || d.status)})`).join('; ')}.</p>` : ''}${js.length ? `<p><b>Journeys:</b> ${js.map(j => esc(j.n)).join(', ')}.</p>` : ''}
    <h3>4 · Discuss (15 min)</h3><ol>${qs.map(q => `<li>${esc(q)}</li>`).join('')}</ol>
    <h3>5 · Pray and go (5 min)</h3><p>Pray for one another, and for the people who live in ${esc((p.loc || p.n).split(/[,;.]/)[0])} today.</p>
    <p class="small muted">From Just One More Lord · ${SITE}p/${p.id}.html</p></div></section>`;
  $('#stsh').onclick = () => shareIt({ title: `Group study: ${p.n}`, text: `This week's group study: ${p.n}`, hash: 'study-' + p.id });
  makeMap($('#stmap'), { markers: [{ lat: p.lat, lon: p.lon, label: p.n, kind: 'main' }, ...nearest(p, 5, 60).map(x => ({ lat: x.o.lat, lon: x.o.lon, label: x.o.n, kind: 'near', go: 'place-' + x.o.id }))], maxZoom: 10 });
  $$('.stv').forEach(async el => { try { const v = await bibleText(el.dataset.ref); el.innerHTML = verseHTML(v); } catch { try { const g = await glossVerse(el.dataset.ref); el.textContent = g; } catch {} } });
}

/* ---------- chapter reading plans ---------- */
const chapters = (book, from, to, note = '') => Array.from({ length: to - from + 1 }, (_, i) => [null, `${book} ${from + i}`, note]);
const EXTRA_PLANS = [
  { id: 'john21', n: 'The Gospel of John in 21 days', ref: 'John 1–21', intro: 'Meet Jesus through the eyes of the beloved disciple, one chapter a day.', stops: chapters('John', 1, 21) },
  { id: 'mark16', n: 'Mark in 16 days', ref: 'Mark 1–16', intro: 'The fastest-moving Gospel — perfect for a first read.', stops: chapters('Mark', 1, 16) },
  { id: 'acts28', n: 'Walk with Paul: Acts in 28 days', ref: 'Acts 1–28', intro: 'From Jerusalem to Rome: the church spreads across the Roman world. The places in each chapter appear on the map as you read.', stops: chapters('Acts', 1, 28) },
  { id: 'genesis50', n: 'Genesis in 50 days', ref: 'Genesis 1–50', intro: 'Creation, the flood, and the journeys of Abraham, Isaac, Jacob and Joseph.', stops: chapters('Genesis', 1, 50) },
  { id: 'psalms30', n: '30 Psalms of hope', ref: 'Psalms', intro: 'A Psalm a day for comfort and praise.', stops: [1, 4, 8, 16, 19, 23, 27, 30, 31, 32, 34, 37, 40, 42, 46, 51, 62, 63, 84, 90, 91, 96, 100, 103, 112, 116, 121, 139, 145, 150].map(n => [null, `Psalms ${n}`, '']) }
];
const ALLPLANS = [...JOURNEYS, ...EXTRA_PLANS];

/* ---------- then & now (historic photograph vs today) ---------- */
async function thenAndNow(p) {
  if (!(await isLive())) return; const host = $('#s-photos'); if (!host || $('#tnn')) return;
  const name = p.wiki || p.n; const OLD = /(18[4-9]\d|19[0-3]\d|photochrom|american colony|bonfils|frith|matson|g\. ?eric|antique|historic|old photograph)/i;
  let old = null;
  for (const q of [`${p.n} photochrom`, `${p.n} American Colony`, `${p.n} 1890`, `${p.n} 19th century photograph`]) {
    const r = (await commonsSearch(q, 30)).filter(im => OLD.test(im.title + ' ' + im.desc) && new RegExp(p.n.split(/[\s(]/)[0], 'i').test(im.title + ' ' + im.desc));
    if (r.length) { old = r[0]; break; } }
  if (!old) return; const now = (await leadImages([name]))[name]; if (!now) return;
  host.insertAdjacentHTML('afterend', `<section class="sec" id="tnn"><div class="wrap"><div class="sh"><div><h2>Then and now</h2><p>Drag the slider to compare an early photograph of ${esc(p.n)} with the place today.</p></div></div>
    <div class="tnn"><img src="${esc(now.src)}" alt="${esc(p.n)} today"><div class="tnn-old"><img src="${esc(old.src)}" alt="${esc(p.n)} in an early photograph"></div><i class="tnn-bar"></i><span class="tnn-l">Then</span><span class="tnn-r">Now</span>
    <input type="range" min="0" max="100" value="50" aria-label="Compare then and now"></div><p class="small muted">Then: ${credit(old)} · Now: ${credit(now)}</p></div></section>`);
  const box = $('.tnn'); const upd = v => box.style.setProperty('--x', v + '%'); $('input', box).oninput = e => upd(e.target.value); upd(50);
}

/* ---------- 3D fly-overs (MapLibre GL, free terrain and imagery, no keys) ---------- */
let mlP = null;
function loadMapLibre() {
  if (window.maplibregl) return Promise.resolve(window.maplibregl);
  if (mlP) return mlP;
  const add = (tag, attrs) => new Promise((res, rej) => { const el = document.createElement(tag); Object.assign(el, attrs); el.onload = res; el.onerror = rej; document.head.append(el); });
  const V = '4.7.1', tryFrom = base => Promise.all([add('link', { rel: 'stylesheet', href: base + 'maplibre-gl.css' }), add('script', { src: base + 'maplibre-gl.js' })]);
  mlP = tryFrom(`https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/${V}/`).catch(() => tryFrom(`https://unpkg.com/maplibre-gl@${V}/dist/`)).then(() => window.maplibregl).catch(e => { mlP = null; throw e; });
  return mlP;
}
async function viewFly(id) {
  const j = ALLPLANS.find(x => x.id === id && x.stops?.[0]?.[0]) || JOURNEYS[0]; setNav('journeys'); document.title = `3D fly-over: ${j.n} — Just One More Lord`;
  const stops = j.stops.map(s => ({ p: byId[s[0]], ref: s[1], note: s[2] })).filter(s => s.p);
  main.innerHTML = `<section class="flywrap"><div id="fly" class="flymap" role="region" aria-label="3D map"></div>
    <div class="flyhud"><div class="crumbs"><button data-go="journey-${j.id}">${esc(j.n)}</button> › 3D fly-over</div><p class="kicker" id="flyn">Stage 1 of ${stops.length}</p><h2 id="flyt">${esc(stops[0]?.p.n || '')}</h2><p id="flyd" class="small"></p>
      <div class="linkrow"><button class="btn ghost sm" id="flyprev" aria-label="Previous stage">←</button><button class="btn sm" id="flyplay">▶ Play</button><button class="btn ghost sm" id="flynext" aria-label="Next stage">→</button><button class="btn ghost sm" id="flyread">Read</button></div>
      <div class="chips" id="flyj">${JOURNEYS.map(x => `<button class="chip" data-go="fly-${x.id}" aria-pressed="${x.id === j.id}">${esc(x.n)}</button>`).join('')}</div></div></section>`;
  const setInfo = i => { const s = stops[i]; $('#flyn').textContent = `Stage ${i + 1} of ${stops.length}`; $('#flyt').textContent = s.p.n; $('#flyd').textContent = `${s.ref}${s.note ? ' — ' + s.note : ''}`; $('#flyread').onclick = () => openVerse(s.ref); };
  setInfo(0);
  let ml; try { if (!(await isLive())) throw 0; ml = await loadMapLibre(); } catch { $('#fly').innerHTML = '<p class="empty" style="margin:20px">The 3D map needs an internet connection. Showing the flat map instead.</p><div class="mapbox tall" id="flyflat"></div>';
    makeMap($('#flyflat'), { markers: stops.map((s, i) => ({ lat: s.p.lat, lon: s.p.lon, label: `${i + 1}. ${s.p.n}`, kind: 'stop', num: i + 1, go: 'place-' + s.p.id })), lines: [{ pts: stops.map(s => [s.p.lat, s.p.lon]), color: j.color }] }); return; }
  let map; try { map = new ml.Map({ container: 'fly', pitch: 60, bearing: 0, center: [stops[0].p.lon, stops[0].p.lat], zoom: 7, maxPitch: 80, attributionControl: { compact: true },
    style: { version: 8, sources: {
      sat: { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, maxzoom: 18, attribution: 'Imagery © Esri, Maxar, Earthstar Geographics' },
      dem: { type: 'raster-dem', tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], tileSize: 256, encoding: 'terrarium', maxzoom: 14, attribution: 'Terrain: Mapzen / AWS Terrain Tiles' } },
      layers: [{ id: 'sat', type: 'raster', source: 'sat' }], terrain: { source: 'dem', exaggeration: 1.6 },
      sky: { 'sky-color': '#0b2a36', 'horizon-color': '#c77a1a', 'fog-color': '#020a10', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.4 } } });
  } catch { $('#fly').innerHTML = '<p class="empty" style="margin:20px">This device cannot show 3D maps (WebGL is unavailable).</p>'; return; }
  map.addControl(new ml.NavigationControl({ visualizePitch: true }), 'top-right');
  map.on('load', () => {
    map.addSource('route', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: stops.map(s => [s.p.lon, s.p.lat]) } } });
    map.addLayer({ id: 'route-glow', type: 'line', source: 'route', paint: { 'line-color': j.color || '#00d1ff', 'line-width': 10, 'line-opacity': 0.35, 'line-blur': 6 } });
    map.addLayer({ id: 'route', type: 'line', source: 'route', paint: { 'line-color': j.color || '#00d1ff', 'line-width': 3 } });
    stops.forEach((s, i) => { const el = document.createElement('button'); el.className = 'mk stop flymk'; el.textContent = i + 1; el.title = s.p.n; el.onclick = () => { stop(); goTo(i); };
      new ml.Marker({ element: el }).setLngLat([s.p.lon, s.p.lat]).addTo(map); });
  });
  let cur = 0, playing = false, timer = null;
  const bearingTo = (a, b) => { if (!b) return map.getBearing(); const t = Math.PI / 180, y = Math.sin((b.lon - a.lon) * t) * Math.cos(b.lat * t), x = Math.cos(a.lat * t) * Math.sin(b.lat * t) - Math.sin(a.lat * t) * Math.cos(b.lat * t) * Math.cos((b.lon - a.lon) * t); return Math.atan2(y, x) / t; };
  const goTo = i => { cur = (i + stops.length) % stops.length; setInfo(cur); const s = stops[cur].p, nx = stops[cur + 1]?.p;
    map.flyTo({ center: [s.lon, s.lat], zoom: 10.5, pitch: 68, bearing: bearingTo(s, nx), speed: 0.6, curve: 1.6, essential: true }); };
  const stop = () => { playing = false; clearTimeout(timer); $('#flyplay').textContent = '▶ Play'; };
  const step = () => { if (!playing) return; goTo(cur + 1); map.once('moveend', () => { timer = setTimeout(step, 3500); }); if (cur === stops.length - 1) stop(); };
  $('#flyplay').onclick = () => { if (playing) return stop(); playing = true; $('#flyplay').textContent = '❚❚ Pause'; if (cur >= stops.length - 1) cur = -1; step(); };
  $('#flynext').onclick = () => { stop(); goTo(cur + 1); }; $('#flyprev').onclick = () => { stop(); goTo(cur - 1); };
  map.once('load', () => goTo(0));
  const off = () => { stop(); try { map.remove(); } catch {} window.removeEventListener('hashchange', off); }; window.addEventListener('hashchange', off);
}

/* ---------- explore-more tiles on home ---------- */
function appTiles() {
  const T = [['read', 'Read the Bible', 'Every chapter, with its places on a map and the Hebrew & Greek behind each verse.'], ['timeline', 'Bible timeline', 'Empires, kings, prophets and events from Abraham to Revelation.'], ['family', 'Family tree', 'The line from Adam to Jesus, with the twelve tribes and more.'],
    ['invite', 'Share the app', 'Copy a link for Facebook, TikTok and WhatsApp so people can join.'], ['messages', 'Messages', 'Private messages with your friends: encouragement, prayer and verses.'], ['help', 'Need help or prayer?', 'Send our team a private message. We will pray for you and get back to you.'], ['freedom', 'Jesus is the ONE step', 'Freedom from drugs, alcohol, violence and addiction, with a private help message.'], ['love', 'Share the love', 'The gospel in 1 minute, blessings to send, a love letter from the Father and more.'], ['church-family', 'Our church family', 'Baptisms, men\'s groups, Sundays and outreach.'], ['install', 'Add the app to your Home Screen', 'Step-by-step pictures for iPhone and Android.'], ['guide', 'How to use the app', 'A one-minute tour: getting around, reading the Bible and where to find everything.'], ['identity', 'Who you are in Christ', 'Your new creation identity broken down: spirit, soul and body, 12 truths and daily declarations.'], ['receive', 'Receive Jesus & the Holy Spirit', 'A simple prayer, what just happened, and your next steps.'], ['miracles', 'Miracles of Jesus', 'All the miracles on the map, with what each shows about the Father\'s heart.'], ['parables', 'Parables of Jesus', 'Every parable explained through grace, with a question to think about.'], ['names', 'Names of God', 'El Shaddai, Jehovah Jireh, Abba and more, with the Hebrew and Greek.'], ['measures', 'Bible money & measures', 'A denarius in rand, a cubit in centimetres, and every unit in today\'s terms.'], ['grace-minute', 'Grace minute', 'One minute a day: a verse, the finished work, a reflection and a prayer.'], ['grace', 'Grace lens', 'Every passage in the light of the finished work of Jesus and the love of God.'], ['hard-verses', 'Verses that scare people', 'Hebrews 6, the unpardonable sin, 1 John 1:9 and other hard verses, explained through grace.'], ['journal', 'Bible journal', 'Draw, write and add stickers on any verse.'], ['wrapped', 'My year in the Word', 'Your chapters, streaks and favourite verses this year — share it.'], ['friends', 'Friends', 'See who is online and pray for each other.'], ['testimonies', 'Testimonies', 'Answered prayers and healings.'], ['churches', 'Church finder', 'Find a grace-teaching church near you.'], ['concordance', 'Strong\'s Concordance', 'Every Hebrew and Greek word, its meaning and every place it appears.'], ['fly-' + (JOURNEYS.find(j => j.id === 'apostles') || JOURNEYS[0])?.id, '3D fly-overs', 'Fly over the real terrain of the journeys of Abraham, Moses, Jesus and Paul.'], ['kingdoms', 'Kingdom maps', 'See the borders change from David to the Romans.'], ['distance', 'How far was it?', 'Distances and walking days between Bible places.'], ['kids', 'Kids\' corner', 'Stories, a fun quiz and pictures to colour.'], ['plans', 'Reading plans', 'John in 21 days, Acts with Paul, Psalms of hope and journey plans.'], ['quiz', 'Quiz', 'Test yourself and challenge a friend.'], ['near', 'Near me', 'Find Bible places close to where you are.'], ['library', 'My library', 'Your saved places, verses, highlights and notes.'], ['books', 'Books of the Bible', 'An introduction to all 66 books: author, date, themes and outline.'], ['tabernacle', 'Tabernacle & Temple', 'Tap each part and see how it points to Jesus.'], ['jerusalem', 'Jerusalem through time', 'The city from David to Jesus on the map.'], ['learn', 'Learn Hebrew & Greek', 'Alphabets, the 100 most common words and flashcards.'], ['family-devotion', 'Family devotion', 'A 10-minute story, questions and prayer for the whole family.'], ['fasting', 'Fasting', 'Track a fast with Scripture and prayer reminders.'], ['battle', 'Quiz battles', 'Same questions, beat your friend\'s score.'], ['study', 'Study tools', 'Commentaries, topical Bible, dictionary, prophecy and the four Gospels side by side.'], ['daily', 'Daily challenge', 'One Bible question a day — keep your streak going.'], ['versepic', 'Verse pictures', 'Make a verse picture on a photo of a real Bible place.'], ['groups', 'Church groups', 'Read the same plan and pray together as a church.'], ['places', 'Every Bible place', 'All 1,300 Bible places on one map, plus the events map.'], ['people', 'People of the Bible', 'Look up anyone in the Bible: family, age, map, journeys and every verse.'], ['chronology', 'From Adam to today', 'Lifespans from Adam to Jesus and the age of mankind in the Bible.'], ['memory', 'Scripture memory', 'Learn verses by heart with a few minutes\' practice a day.'], ['devotionals', 'Devotionals', 'Short reflections and prayers from the Bible lands.'], ['feasts', 'Feasts & holy days', 'Passover, Pentecost, Tabernacles and Easter — dates for the year ahead.'], ['teachings', 'Teachings', 'Marc Strydom, Andrew Wommack, Richard Olivier, Dan Mohler, Creflo Dollar and Grace Lubega from their official channels.'], ['prayer', 'Prayer', 'A private prayer journal and a shared prayer wall.'], ['community', 'Friends & community', 'Invite friends, read plans together and join the conversation.'], ['embed', 'For churches', 'Put any Bible place or journey on your church or school website.'], ['devnotes', 'Developer notes', 'What\'s new, what\'s next, and a place for your feedback.']];
  return T;
}
function homeMore() {}

/* ======================================================================================
   COMMUNITY: friends & invitations, comments (giscus), developer notes.
   ====================================================================================== */
const CFG = window.JOM_CONFIG || {}; const GZ = CFG.giscus || {};
const commentsOn = () => !!(GZ.repo && GZ.repoId && GZ.categoryId);
function giscus(host, term, { title = 'Comments' } = {}) {
  if (!host) return;
  if (!commentsOn()) { host.innerHTML = `<div class="empty">Comments are almost ready — the site owner needs to switch them on (see <code>js/config.js</code>).</div>`; return; }
  host.innerHTML = `<p class="small muted">Sign in with a free GitHub account to comment. Please be kind — comments are public.</p>`;
  const s = document.createElement('script'); s.src = 'https://giscus.app/client.js'; s.async = true; s.crossOrigin = 'anonymous';
  Object.entries({ 'data-repo': GZ.repo, 'data-repo-id': GZ.repoId, 'data-category': GZ.category || 'General', 'data-category-id': GZ.categoryId, 'data-mapping': 'specific', 'data-term': term,
    'data-strict': '1', 'data-reactions-enabled': '1', 'data-emit-metadata': '0', 'data-input-position': 'top', 'data-theme': 'transparent_dark', 'data-lang': 'en', 'data-loading': 'lazy' }).forEach(([k, v]) => s.setAttribute(k, v));
  host.append(s);
}
function placeComments(id) { if (!commentsOn() || $('#s-comments')) return; const last = $$('main .sec').pop(); if (!last) return;
  last.insertAdjacentHTML('afterend', `<section class="sec" id="s-comments"><div class="wrap"><h2>Comments and questions</h2><div id="pcm"></div></div></section>`); giscus($('#pcm'), 'place-' + id); }

/* friends: a personal name + invite links + study-together invitations, all without an account */
function myName() { return MY.name || ''; }
function viewCommunity() {
  setNav('community'); document.title = 'Community — Just One More Lord';
  const plans = Object.entries(MY.plans).map(([id, d]) => [ALLPLANS.find(j => j.id === id), d]).filter(x => x[0]);
  const friends = Object.values(MY.friends || {});
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">Grow together</p><h1>Community</h1><p>Pray together, share what God has done and encourage one another.</p></div></div>
    ${communityHubHTML()}<div id="cmm"></div>
    <details class="toolgroup" style="margin-top:22px"><summary>Invite friends and study together</summary>
    <div class="commgrid">
      <div id="alertsSlot"></div>
      <div class="panel"><h2>Your name</h2><p class="small muted">Shown on the invitations you send.</p><div class="filters"><label class="sr" for="mynm">Your first name</label><input id="mynm" type="text" maxlength="40" placeholder="Your first name" value="${esc(myName())}" style="flex:1"><button class="btn sm" id="mynmS">Save</button></div></div>
      <div class="panel"><h2>Invite a friend</h2><p class="small muted">Send a personal invitation by WhatsApp, SMS or email.</p><div class="linkrow"><button class="btn" id="invite">${ICON.share} Invite a friend</button>${CFG.whatsappGroup ? `<a class="btn ghost" href="${esc(CFG.whatsappGroup)}" target="_blank" rel="noopener">Join our WhatsApp community</a>` : ''}</div></div>
      <div class="panel"><h2>Study together</h2><p class="small muted">Pick a plan and invite friends to start it with you. When they open your link, it starts the same plan for them.</p>
        <div class="filters"><label class="sr" for="tplan">Plan</label><select id="tplan" style="flex:1">${ALLPLANS.map(j => `<option value="${j.id}">${esc(j.n)}</option>`).join('')}</select><button class="btn sm" id="tinv">Invite</button></div>
        ${plans.length ? `<p class="small">Your plans: ${plans.map(([j, d]) => `<button class="inl" data-go="plan-${j.id}">${esc(j.n)}</button> (${(d.done || []).length}/${j.stops.length})`).join(' · ')}</p>` : ''}</div>
      <div class="panel"><h2>Friends</h2><p class="small muted">People whose invitations you accepted on this phone.</p>${friends.length ? `<ul class="flist">${friends.map(f => `<li><b>${esc(f.n)}</b><span class="small muted"> · since ${new Date(f.d).toLocaleDateString()}${f.plan ? ' · studying ' + esc(ALLPLANS.find(j => j.id === f.plan)?.n || '') : ''}</span></li>`).join('')}</ul>` : '<p class="empty">No friends yet — send an invitation.</p>'}</div>
    </div></details></div></section>`;
  $('#mynmS').onclick = () => { MY.name = $('#mynm').value.trim().slice(0, 40); saveMy(); toast('Saved'); };
  const nm = () => myName() || 'A friend';
  $('#invite').onclick = () => go('invite');
  $('#tinv').onclick = () => { const j = ALLPLANS.find(x => x.id === $('#tplan').value); if (!MY.plans[j.id]) { MY.plans[j.id] = { done: [], start: Date.now() }; saveMy(); }
    shareIt({ title: `Study ${j.n} with me`, text: `${nm()} invites you to read “${j.n}” together on Just One More Lord. Tap to start the same plan:`, hash: `friend-${encodeURIComponent(nm())}-${j.id}` }); };
  alertsPanel().then(h => { const el = $('#alertsSlot'); if (el) el.outerHTML = h; }); giscus($('#cmm'), 'community');
}
function acceptInvite(arg) { // #friend-<name>[-<planId>]
  const parts = String(arg).split('-'); let plan = null; if (parts.length > 1 && ALLPLANS.find(j => j.id === parts[parts.length - 1])) plan = parts.pop();
  const name = decodeURIComponent(parts.join('-')).slice(0, 40) || 'A friend'; const j = plan && ALLPLANS.find(x => x.id === plan);
  setNav(''); document.title = 'You have been invited — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">Invitation</p><h1><span class="neon-txt">${esc(name)}</span> invited you</h1>
    <p class="lead">${j ? `to read <b>${esc(j.n)}</b> together — ${esc(j.intro || j.ref)}` : 'to explore the places of the Bible: maps, photographs, archaeology, a Bible reader and Hebrew & Greek word meanings.'}</p>
    <div class="linkrow"><button class="btn" id="acc">${j ? 'Start the plan together' : 'Accept and explore'}</button><button class="btn ghost" data-go="home">Just look around</button></div></div></section>`;
  $('#acc').onclick = () => { MY.friends ||= {}; MY.friends[name.toLowerCase()] = { n: name, d: Date.now(), plan }; if (j && !MY.plans[j.id]) MY.plans[j.id] = { done: [], start: Date.now() }; saveMy();
    toast(`${name} added to your friends`); checkBadges(); go(j ? 'plan-' + j.id : 'home'); };
}

/* developer notes: what's new, what's next, and a feedback thread */
const DEVNOTES = [
  ['2026-11-26', 'Grace lens and the biggest update yet', ['Grace lens on every chapter and a daily Grace minute', 'Offline English Bible, parallel Bible and advanced search', 'Cross-reference rainbow, when each book was written, Bible progress map', 'Profile pictures, friends with online status, prayer partners', 'Testimonies, grace church finder, live group reading', 'Bible journaling and My year in the Word', 'Choose your notification time; display and accessibility settings']],
  ['2026-11-26', 'Notifications, books and more', ['Notification bell and phone notifications', 'Introductions to all 66 books', 'Interactive Tabernacle and Temple', 'Jerusalem through time', 'Learn Hebrew and Greek', 'Fasting tracker', 'Family devotion every day', 'Paper, sepia and night reading modes', 'Quiz battles with friends', 'Share your badges and streak']],
  ['2026-11-26', 'Study tools and church groups', ['New logo and app icon', 'Commentary on every chapter (Matthew Henry, JFB, Clarke, Gill, Keil-Delitzsch, Tyndale)', 'Topical Bible: 5,000 topics', 'Bible dictionary and the meaning of names', 'Prophecy and fulfilment', 'Gospel harmony', 'Every Bible place (1,300) and a map of 500 events', 'Bible finds in museums', 'Verse picture maker', 'Lesson builder', 'Daily challenge', 'Church groups', 'Daily verse alerts']],
  ['2026-11-26', 'People of the Bible', ['Look up any of 3,000+ people: family, dates and age, birthplace and place of death, a map of where they lived, journeys, life events, biography and every verse', 'Hebrew and Greek spelling of names', '“From Adam to today”: lifespans from Adam to Jesus and the age of mankind by traditional Bible chronology']],
  ['2026-11-25', 'Profiles, memory verses and a year in the Bible', ['Free profiles with sign-up and sync across devices', 'The whole Bible in a year plan', 'Scripture memory with daily practice', 'Devotionals from 13 Bible places', 'Feasts and holy days for the year ahead', 'A photograph for every place, and a share picture for every place', 'Faster loading', 'Privacy policy and app-store preparation']],
  ['2026-11-25', 'Kingdom maps, distances, kids\' corner and languages', ['Kingdom maps for six eras, from David and Solomon to the time of Jesus', '“How far was it?” — distances and walking days, and totals for every journey', 'Kids\' corner: stories read aloud, a fun quiz and pictures to colour', '360° views of places where a panorama is available', 'Save a journey for offline travel', 'Menus in Afrikaans, isiZulu and isiXhosa (help us improve them!)']],
  ['2026-11-25', 'Prayer, translations and smarter search', ['Prayer journal (mark prayers as answered) and a shared prayer wall', 'Choose WEB, KJV, ASV, Basic English or Young\'s Literal in the reader, and compare them verse by verse', 'Word study: tap any word for its Hebrew or Greek meaning', 'Ask questions in the search box, e.g. “Where was Paul shipwrecked?”']],
  ['2026-11-25', 'Listen, badges, cross-references, presenting', ['Listen to any chapter read aloud', 'Daily streaks and 17 badges to earn', '250,000 cross-references between verses', 'Present any place or journey full-screen for church and class', 'Churches can put Bible places on their own websites']],
  ['2026-11-25', 'Community and developer notes', ['Invite friends and study plans together', 'Community board and comments on every place (once switched on)', 'This page: developer notes and feedback']],
  ['2026-11-25', 'Stage 2: timeline, family tree, 3D', ['Zoomable Bible timeline: empires, kings, prophets and events', 'Family tree from Adam to Jesus with all twelve tribes', '3D fly-overs of the journeys over real terrain', 'Then-and-now photo slider on place pages', 'Group study pages you can print or send', 'New plans: John, Mark, Acts with Paul, Genesis, Psalms of hope']],
  ['2026-11-25', 'Stage 1: a real app', ['Install to your home screen; works offline', 'Bible reader with a live map of every chapter\'s places', 'Save places and verses, highlight, write notes, backup', 'Verse of the day with a daily reminder', 'Reading plans, quizzes, “near me”, sharing previews', 'Text size, high contrast and reduce motion']],
  ['2026-11-25', 'New look', ['Aqua-and-gold neon design', 'Shepherd and flock home picture', 'Dark night map']]
];
const ROADMAP = ['Bible text in Afrikaans, isiZulu and isiXhosa', 'More places, journeys and discoveries', 'More kids\' stories and colouring pages'];
function viewDevNotes() {
  setNav(''); document.title = 'Developer notes — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap prose"><p class="kicker">From the developer${CFG.developer ? ' · ' + esc(CFG.developer) : ''}</p><h1>Developer notes</h1>
    <p class="lead">What's new, what's coming next, and a place to send ideas, report a mistake or say hello.</p>
    <h3>Coming next</h3><ul>${ROADMAP.map(r => `<li>${esc(r)}</li>`).join('')}</ul>
    ${DEVNOTES.map(([d, t, items]) => `<h3>${esc(t)} <span class="small muted">· ${new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}</span></h3><ul>${items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>`).join('')}
    <h3>Feedback and comments</h3><div id="dcm"></div>
    <p class="small muted">Prefer email or a private message? Use the GitHub repository's Issues tab: <a href="https://github.com/${esc(GZ.repo || 'titantechnogies-afk/bible-places-today')}/issues" target="_blank" rel="noopener">report an issue or idea ↗</a></p></div></section>`;
  giscus($('#dcm'), 'developer-notes');
}

/* ======================================================================================
   STAGE 3: listen (read aloud), streaks & badges, cross-references, presentation mode, church embeds.
   ====================================================================================== */
/* ---------- activity, streaks and badges ---------- */
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
for (const k of ['days', 'readCh', 'visited', 'strongs', 'badges', 'journal', 'grace', 'saved']) if (!MY[k] || typeof MY[k] !== 'object') MY[k] = {};
function streak() { let n = 0; const d = new Date(); if (!MY.days[today()]) d.setDate(d.getDate() - 1);
  for (;;) { const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; if (!MY.days[k]) break; n++; d.setDate(d.getDate() - 1); } return n; }
function bestStreak() { const ks = Object.keys(MY.days).sort(); let best = 0, run = 0, prev = null;
  for (const k of ks) { const t = Date.parse(k + 'T12:00:00'); run = prev && t - prev < 1.5 * 864e5 ? run + 1 : 1; prev = t; best = Math.max(best, run); } return best; }
const countCh = book => Object.keys(MY.readCh).filter(k => k.startsWith(book + ' ')).length;
const planDone = () => ALLPLANS.filter(j => (MY.plans[j.id]?.done || []).length >= j.stops.length);
const BADGES = [
  ['first', '📖', 'First steps', 'Read your first chapter', () => Object.keys(MY.readCh).length >= 1],
  ['s3', '🔥', 'On fire', 'A 3-day reading streak', () => bestStreak() >= 3],
  ['s7', '⭐', 'Faithful week', 'A 7-day streak', () => bestStreak() >= 7],
  ['s30', '👑', 'Thirty days', 'A 30-day streak', () => bestStreak() >= 30],
  ['ch10', '📚', 'Bookworm', 'Read 10 chapters', () => Object.keys(MY.readCh).length >= 10],
  ['ch100', '🏛️', 'Scholar', 'Read 100 chapters', () => Object.keys(MY.readCh).length >= 100],
  ['john', '✝️', 'Beloved disciple', 'Read all 21 chapters of John', () => countCh('John') >= 21],
  ['mark', '🦁', 'Straight away', 'Read all 16 chapters of Mark', () => countCh('Mark') >= 16],
  ['acts', '⛵', 'With Paul', 'Read all 28 chapters of Acts', () => countCh('Acts') >= 28],
  ['p10', '🧭', 'Explorer', 'Visit 10 Bible places', () => Object.keys(MY.visited).length >= 10],
  ['p50', '🗺️', 'Pilgrim', 'Visit 50 Bible places', () => Object.keys(MY.visited).length >= 50],
  ['jour', '👣', 'Footsteps', 'Visit every stop of a journey', () => JOURNEYS.some(j => j.stops.every(s => MY.visited[s[0]]))],
  ['plan', '🏁', 'Finisher', 'Complete a reading plan', () => planDone().length >= 1],
  ['quiz', '🧠', 'Quiz master', 'Get a perfect quiz score', () => !!MY.quizPerfect],
  ['heb', '🔤', 'Word digger', 'Study 10 Hebrew or Greek words', () => Object.keys(MY.strongs).length >= 10],
  ['note', '✍️', 'Journaler', 'Write 10 notes', () => Object.keys(MY.notes).length >= 10],
  ['friend', '🤝', 'Together', 'Accept a friend\'s invitation', () => Object.keys(MY.friends || {}).length >= 1]
];
function checkBadges() { for (const [id, ic, name, , ok] of BADGES) { if (!MY.badges[id] && ok()) { MY.badges[id] = Date.now(); saveMy(); setTimeout(() => toast(`${ic} Badge earned: ${name}`), 600); } } }
function track(kind, key) { MY.days[today()] = (MY.days[today()] || 0) + 1; if (kind && key) MY[kind][key] = MY[kind][key] || Date.now(); saveMy(); checkBadges(); }
function progressHTML() { const s = streak(), got = BADGES.filter(b => MY.badges[b[0]]).length;
  return `<div class="progbox"><div class="streak${s ? ' hot' : ''}"><b>${s ? '🔥 ' + s : '0'}</b><span>day streak</span>${s ? '<button class="inl small" data-sharebadge="streak">Share</button>' : ''}</div><div class="statrow">${[[Object.keys(MY.readCh).length, 'chapters read'], [Object.keys(MY.visited).length, 'places visited'], [got + '/' + BADGES.length, 'badges'], [bestStreak(), 'best streak']].map(([n, l]) => `<div><b>${n}</b><span>${l}</span></div>`).join('')}</div></div>
    <div class="badges">${BADGES.map(([id, ic, n, d]) => `<div class="badge${MY.badges[id] ? ' on' : ''}" title="${esc(d)}"><i>${ic}</i><b>${esc(n)}</b><span>${esc(d)}</span>${MY.badges[id] ? `<button class="bshare" data-sharebadge="${id}" aria-label="Share badge ${esc(n)}">${ICON.share}</button>` : ''}</div>`).join('')}</div>`; }

/* ---------- listen: read the chapter aloud with the device's own voices ---------- */
const TTS = { on: false, i: 0 };
/* ---------- reliable read-aloud on iPhone and Android ----------
   iPhones mute the speaking voice when the silent switch is on, drop speech that starts right after a stop,
   and can stop long passages part-way. This wraps the browser's voice once so every Listen button in the app benefits:
   it asks for "playback" audio (plays even on silent where the phone allows it), plays a tiny silent sound inside the tap
   to wake the audio, splits long text into sentences, and retries once if the voice does not start. */
const SILENT_WAV = 'data:audio/wav;base64,UklGRkQDAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YSADAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA==';
const IOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function audioUnlock() {
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
  try { const a = new Audio(SILENT_WAV); a.volume = 0.01; a.play().catch(() => {}); } catch {}
}
if ('speechSynthesis' in window && !speechSynthesis.__jom) {
  const S = speechSynthesis, rawSpeak = S.speak.bind(S), rawCancel = S.cancel.bind(S); let cancelledAt = 0;
  S.__jom = true;
  S.cancel = () => { cancelledAt = Date.now(); try { rawCancel(); } catch {} };
  const chunks = t => { const out = []; let cur = ''; for (const part of String(t).replace(/\s+/g, ' ').replace(/([.!?;:])\s+/g, '$1\u0001').split('\u0001')) { if ((cur + ' ' + part).length > 220 && cur) { out.push(cur); cur = part; } else cur = cur ? cur + ' ' + part : part; } if (cur) out.push(cur); return out.length ? out : [String(t)]; };
  S.speak = u => {
    audioUnlock(); try { S.resume(); } catch {}
    if (IOS && !localStorage.getItem('jom:ttshint')) { try { localStorage.setItem('jom:ttshint', '1'); } catch {} setTimeout(() => toast('🔊 Can\'t hear it? Turn off silent mode on the side of your phone and turn the volume up.'), 700); }
    const parts = chunks(u.text); let list = [u];
    if (parts.length > 1) list = parts.map((t, i) => { const x = new SpeechSynthesisUtterance(t); for (const k of ['voice', 'lang', 'rate', 'pitch', 'volume']) if (u[k] != null && u[k] !== '') try { x[k] = u[k]; } catch {} if (i === 0 && u.onstart) x.onstart = u.onstart; if (i === parts.length - 1) x.onend = u.onend; x.onerror = u.onerror; return x; });
    if (!list[0].lang) list[0].lang = 'en-GB';
    let started = false; list[0].addEventListener('start', () => { started = true; });
    const go = () => list.forEach(x => rawSpeak(x));
    go();
    setTimeout(() => { if (!started && !S.speaking && Date.now() - cancelledAt > 50) { try { rawCancel(); } catch {} go(); } }, Date.now() - cancelledAt < 300 ? 250 : 900);
  };
}
function ttsVoice() { const all = speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang)), loc = all.filter(v => v.localService !== false), vs = loc.length ? loc : all; return vs.find(v => /en-ZA/i.test(v.lang)) || vs.find(v => /natural|premium|enhanced|google/i.test(v.name)) || vs.find(v => /en-GB/i.test(v.lang)) || vs[0] || null; }
function ttsStop() { TTS.on = false; try { speechSynthesis.cancel(); } catch {} $$('.rverse.speaking').forEach(x => x.classList.remove('speaking')); const b = $('#ttsPlay'); if (b) b.innerHTML = '▶ Listen'; }
function ttsSpeak(i) {
  const vs = $$('#rtext .rverse'); if (i >= vs.length) { ttsStop(); if ($('#ttsCont')?.checked && TTS.next) { try { sessionStorage.setItem('jom:autoplay', '1'); } catch {} go('read-' + TTS.next); } return; }
  TTS.i = i; $$('.rverse.speaking').forEach(x => x.classList.remove('speaking')); const el = vs[i]; el.classList.add('speaking'); el.scrollIntoView({ block: 'center', behavior: PREF.rm ? 'auto' : 'smooth' });
  const u = new SpeechSynthesisUtterance(el.textContent.replace(/^\s*\d+\s*/, '').replace(/[/\[\]<>]/g, ' ')); const v = ttsVoice(); if (v) u.voice = v; u.lang = v?.lang || 'en-GB'; u.rate = +(localStorage.getItem('jom:rate') || 1);
  u.onend = () => { if (TTS.on) ttsSpeak(i + 1); }; u.onerror = e => { if (e.error !== 'interrupted' && e.error !== 'canceled') ttsStop(); };
  speechSynthesis.speak(u);
}
function ttsBar(next) {
  TTS.next = next; if (!('speechSynthesis' in window)) return '';
  return `<div class="ttsbar"><button class="btn sm" id="ttsPlay">▶ Listen</button><label class="sr" for="ttsRate">Speed</label><select id="ttsRate">${[[0.8, 'Slow'], [1, 'Normal'], [1.2, 'Faster'], [1.5, 'Fast']].map(([r, l]) => `<option value="${r}"${+(localStorage.getItem('jom:rate') || 1) === r ? ' selected' : ''}>${l}</option>`).join('')}</select>
    <label class="tog small"><input type="checkbox" id="ttsCont" ${localStorage.getItem('jom:cont') === '1' ? 'checked' : ''}> Keep going to the next chapter</label></div>`;
}
function wireTTS() {
  const b = $('#ttsPlay'); if (!b) return;
  b.onclick = () => { if (TTS.on) { ttsStop(); return; } TTS.on = true; b.innerHTML = '❚❚ Pause'; speechSynthesis.cancel(); ttsSpeak(TTS.i || 0); };
  $('#ttsRate').onchange = e => { localStorage.setItem('jom:rate', e.target.value); if (TTS.on) { speechSynthesis.cancel(); ttsSpeak(TTS.i); } };
  $('#ttsCont').onchange = e => localStorage.setItem('jom:cont', e.target.checked ? '1' : '0');
  TTS.i = 0; let auto = false; try { auto = sessionStorage.getItem('jom:autoplay') === '1'; sessionStorage.removeItem('jom:autoplay'); } catch {}
  if (auto) setTimeout(() => b.click(), 400);
}
window.addEventListener('hashchange', () => { if (TTS.on) ttsStop(); try { hideSel(); } catch {} });

/* ---------- cross-references (OpenBible.info, CC BY) ---------- */
const xrefCache = {};
async function xrefsFor(ref) { await loadConc(); const p = parseRef(ref); if (!p) return [];
  const code = p.book.code; if (!(code in xrefCache)) xrefCache[code] = fetch(`data/xrefs/${code}.json`).then(r => r.ok ? r.json() : {}).catch(() => ({}));
  const m = await xrefCache[code]; return m[`${p.ch}:${p.v1}`] || []; }
async function addXrefs(box, ref) {
  const host = document.createElement('div'); host.className = 'xrefs'; const nb = $('.notebox', box); (nb || $('.vtools', box))?.after(host); if (!host.isConnected) return;
  const list = await xrefsFor(ref); if (!list.length) { host.remove(); return; }
  host.innerHTML = `<p class="kicker">Related verses</p><div class="chips">${list.map(r => `<button class="chip xr" data-verse="${esc(r)}">${esc(r)}</button>`).join('')}</div><p class="small muted">Cross-references: OpenBible.info (CC BY), most-voted first.</p>`;
}

/* ---------- presentation mode (projector / big screen) ---------- */
async function viewPresent(arg) {
  const [kind, ...rest] = String(arg).split('-'); const id = rest.join('-'); const slides = [];
  const p = kind === 'place' ? byId[id] : null, j = kind === 'journey' ? JOURNEYS.find(x => x.id === id) : null;
  if (!p && !j) return viewNotFound();
  if (p) {
    slides.push({ cls: 'title', bg: p.wiki || p.n, html: `<p class="kicker">Just One More Lord</p><h1>${esc(p.n)}</h1><p class="sub">${esc(p.mn && p.mn !== p.n ? p.mn + ' · ' : '')}${esc((p.loc || '').split(/[;.]/)[0])}</p>` });
    if (p.sum) slides.push({ html: `<h2>About ${esc(p.n)}</h2><p class="big">${esc(p.sum)}</p>` });
    (p.v || []).slice(0, 4).forEach(v => slides.push({ verse: v[0], html: `<p class="kicker">${esc(v[1])}</p><blockquote class="pv" data-ref="${esc(v[0])}">…</blockquote><p class="pvref">${esc(v[0])}</p>` }));
    slides.push({ map: { markers: [{ lat: p.lat, lon: p.lon, label: p.n, kind: 'main' }, ...nearest(p, 6, 80).map(x => ({ lat: x.o.lat, lon: x.o.lon, label: x.o.n, kind: 'near' }))], maxZoom: 10 }, html: `<h2>Where is ${esc(p.n)}?</h2>` });
    const ds = discsFor(p.id).slice(0, 4); if (ds.length) slides.push({ html: `<h2>What archaeologists found</h2><ul class="big">${ds.map(d => `<li><b>${esc(d.n)}</b> — ${esc(STATUS[d.status]?.[0] || '')}</li>`).join('')}</ul>` });
    if (p.vis) slides.push({ bg: p.wiki || p.n, html: `<h2>${esc(p.n)} today</h2><p class="big">${esc(p.vis.slice(0, 380))}</p>` });
  } else {
    const st = j.stops.map(s => ({ p: byId[s[0]], ref: s[1], note: s[2] })).filter(s => s.p);
    slides.push({ cls: 'title', html: `<p class="kicker">Journey · ${esc(j.ref)}</p><h1>${esc(j.n)}</h1><p class="sub">${esc(j.intro || '')}</p>` });
    slides.push({ map: { markers: st.map((s, i) => ({ lat: s.p.lat, lon: s.p.lon, label: `${i + 1}. ${s.p.n}`, kind: 'stop', num: i + 1 })), lines: [{ pts: st.map(s => [s.p.lat, s.p.lon]), color: j.color }] }, html: `<h2>The route</h2>` });
    st.forEach((s, i) => slides.push({ bg: s.p.wiki || s.p.n, verse: s.ref, html: `<p class="kicker">Stage ${i + 1} of ${st.length}</p><h2>${esc(s.p.n)}</h2><blockquote class="pv" data-ref="${esc(s.ref)}">…</blockquote><p class="pvref">${esc(s.ref)}${s.note ? ' — ' + esc(s.note) : ''}</p>` }));
  }
  slides.push({ cls: 'title', html: `<h2>Explore more</h2><p class="big">${esc(SITE.replace(/^https:\/\//, ''))}</p><p class="sub">Maps · photographs · archaeology · Hebrew & Greek</p>` });
  document.title = `Present: ${(p || j).n}`;
  $('#deck')?.remove(); document.body.insertAdjacentHTML('beforeend', `<div class="deck" id="deck" role="dialog" aria-label="Presentation"><div class="slides">${slides.map((s, i) => `<section class="slide ${s.cls || ''}" data-i="${i}" ${i ? 'hidden' : ''}><div class="sbg"></div><div class="sin">${s.html}${s.map ? '<div class="smap"></div>' : ''}</div></section>`).join('')}</div>
    <div class="dctl"><button id="dprev" aria-label="Previous slide">←</button><span id="dnum">1 / ${slides.length}</span><button id="dnext" aria-label="Next slide">→</button><button id="dfs" aria-label="Full screen">⛶</button><button id="dx" aria-label="Close presentation">✕</button></div></div>`);
  const deck = $('#deck'); let cur = 0; const back = () => { deck.remove(); document.removeEventListener('keydown', key); if (document.fullscreenElement) document.exitFullscreen?.(); history.length > 1 ? history.back() : go(p ? 'place-' + p.id : 'journey-' + j.id); };
  const show = async i => { cur = Math.max(0, Math.min(slides.length - 1, i)); $$('.slide', deck).forEach((el, k) => el.hidden = k !== cur); $('#dnum').textContent = `${cur + 1} / ${slides.length}`;
    const s = slides[cur], el = $(`.slide[data-i="${cur}"]`, deck);
    if (s.map && !s.mapDone) { s.mapDone = 1; await makeMap($('.smap', el), s.map); }
    if (s.verse && !s.vDone) { s.vDone = 1; const q = $('.pv', el); let t = ''; try { const v = await bibleText(s.verse); t = v.verses.map(x => x.t).join(' ') || v.text; } catch { try { t = await glossVerse(s.verse); } catch {} }
      if (t.length > 420) t = t.slice(0, 400).replace(/\s+\S*$/, '') + ' …'; q.textContent = t; q.classList.toggle('long', t.length > 200); }
    if (s.bg && !s.bgDone) { s.bgDone = 1; const im = (await leadImages([s.bg]))[s.bg]; if (im) $('.sbg', el).style.backgroundImage = `url("${im.src.replace(/\/\d+px-/, '/1600px-')}")`; } };
  const key = e => { if (['ArrowRight', 'PageDown', ' '].includes(e.key)) { e.preventDefault(); show(cur + 1); } if (['ArrowLeft', 'PageUp'].includes(e.key)) show(cur - 1); if (e.key === 'Escape' && !document.fullscreenElement) back(); };
  document.addEventListener('keydown', key);
  $('#dnext').onclick = () => show(cur + 1); $('#dprev').onclick = () => show(cur - 1); $('#dx').onclick = back;
  $('#dfs').onclick = () => document.fullscreenElement ? document.exitFullscreen() : deck.requestFullscreen?.().catch(() => {});
  let x0 = null; deck.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true }); deck.addEventListener('touchend', e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) show(cur + (dx < 0 ? 1 : -1)); x0 = null; });
  deck.querySelector('.slides').addEventListener('click', e => { if (e.target.closest('a,button,.leaflet-container')) return; show(cur + 1); });
  main.innerHTML = `<section class="band"><div class="wrap"><p class="muted">Presenting ${esc((p || j).n)}… <button class="inl" id="reopen">Open the slides again</button></p></div></section>`;
  $('#reopen').onclick = () => viewPresent(arg);
  show(0);
}
window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#present-')) $('#deck')?.remove(); });

/* ---------- embed: a compact card any church or school website can show ---------- */
function viewEmbed(arg) {
  document.documentElement.classList.add('embed'); const [kind, ...rest] = String(arg).split('-'); const id = rest.join('-');
  const p = kind === 'place' ? byId[id] : null, j = kind === 'journey' ? JOURNEYS.find(x => x.id === id) : null; if (!p && !j) { main.innerHTML = '<p class="empty">Not found.</p>'; return; }
  const it = p || j; const link = SITE + '#' + (p ? 'place-' + p.id : 'journey-' + j.id); const v = p ? (p.v || [])[0] : [j.stops[0][1], j.stops[0][2]];
  main.innerHTML = `<article class="emb"><div class="emb-ph" data-wiki="${esc(p ? (p.wiki || p.n) : (byId[j.stops[0][0]]?.wiki || ''))}"><div class="ph"></div></div><div class="emb-bd"><p class="kicker">${p ? 'Bible place' : 'Bible journey · ' + esc(j.ref)}</p><h1>${esc(it.n)}</h1>
    <p>${esc((p ? p.sum : j.intro) || '')}</p>${v ? `<p class="emb-v"><b>${esc(v[0])}</b> · ${esc(v[1] || '')}</p>` : ''}<div class="mapbox emb-map" id="embmap"></div>
    <a class="btn sm" href="${esc(link)}" target="_blank" rel="noopener">Explore on Just One More Lord ↗</a></div></article>`;
  const ph = $('.emb-ph'); leadImages([ph.dataset.wiki].filter(Boolean)).then(m => { const im = m[ph.dataset.wiki]; if (im) ph.querySelector('.ph').style.backgroundImage = `url("${im.src}")`; else { ph.remove(); $('.emb')?.classList.add('nophoto'); } });
  if (p) makeMap($('#embmap'), { markers: [{ lat: p.lat, lon: p.lon, label: p.n, kind: 'main' }], maxZoom: 9 });
  else { const st = j.stops.map(s => byId[s[0]]).filter(Boolean); makeMap($('#embmap'), { markers: st.map((x, i) => ({ lat: x.lat, lon: x.lon, label: `${i + 1}. ${x.n}`, kind: 'stop', num: i + 1 })), lines: [{ pts: st.map(x => [x.lat, x.lon]), color: j.color }] }); }
}
function viewEmbedMaker() {
  setNav(''); document.title = 'Add Just One More Lord to your website';
  const opts = [...PLACES.slice().sort((a, b) => a.n.localeCompare(b.n)).map(p => [`place-${p.id}`, p.n]), ...JOURNEYS.map(j => [`journey-${j.id}`, 'Journey: ' + j.n])];
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">For churches, schools and bloggers</p><h1>Put a Bible place on your website</h1><p>Choose a place or journey, copy the code and paste it into your website (WordPress, Wix, Squarespace or any HTML page). It shows a photo, a short description, a key verse and a live map, with a link to explore more. Free, no sign-up.</p></div></div>
    <div class="commgrid"><div class="panel"><h2>1 · Choose</h2><div class="filters"><label class="sr" for="emw">What to show</label><select id="emw" style="flex:1">${opts.map(([v, l]) => `<option value="${v}"${v === 'place-jerusalem' ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>
      <label class="sr" for="emh">Height</label><select id="emh"><option value="560">Normal</option><option value="680">Tall</option><option value="440">Short</option></select></div>
      <h2 style="margin-top:14px">2 · Copy the code</h2><textarea id="emc" rows="5" readonly class="codebox"></textarea><div class="linkrow"><button class="btn sm" id="emcp">Copy code</button></div></div>
      <div class="panel"><h2>Preview</h2><iframe id="emp" title="Preview" style="width:100%;height:560px;border:0;border-radius:14px;background:#020a10" loading="lazy"></iframe></div></div></div></section>`;
  const upd = () => { const v = $('#emw').value, h = $('#emh').value, src = `${SITE}#embed-${v}`;
    $('#emc').value = `<iframe src="${src}" title="${esc($('#emw').selectedOptions[0].textContent)} — Just One More Lord" style="width:100%;max-width:720px;height:${h}px;border:0;border-radius:16px" loading="lazy" allow="fullscreen"></iframe>`;
    $('#emp').src = location.href.split('#')[0] + '#embed-' + v; $('#emp').style.height = h + 'px'; };
  $('#emw').onchange = $('#emh').onchange = upd; upd();
  $('#emcp').onclick = async () => { try { await navigator.clipboard.writeText($('#emc').value); toast('Code copied — paste it into your website'); } catch { $('#emc').select(); document.execCommand('copy'); toast('Code copied'); } };
}

/* ======================================================================================
   STAGE 4: prayer journal & wall, translations, word study, smart search answers.
   ====================================================================================== */
/* ---------- prayer journal (private) and prayer wall (shared) ---------- */
if (!Array.isArray(MY.prayers)) MY.prayers = [];
function viewPrayer() {
  setNav('community'); document.title = 'Prayer — Just One More Lord';
  let show = 'open';
  const draw = () => {
    const list = MY.prayers.filter(p => show === 'all' || (show === 'open' ? !p.a : p.a)).sort((a, b) => b.d - a.d);
    const nOpen = MY.prayers.filter(p => !p.a).length, nAns = MY.prayers.filter(p => p.a).length;
    main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">“Pray without ceasing” · 1 Thessalonians 5:17</p><h1>Prayer</h1><p>Keep a private prayer journal on this phone, mark prayers as answered, and pray with others on the prayer wall.</p></div></div>
      <div class="commgrid"><div class="panel"><h2>My prayer journal</h2><p class="small muted">Private — saved only on this phone (included in your library backup).</p>
        <label class="notebox"><span class="sr">New prayer</span><textarea id="pnew" rows="3" placeholder="Write a prayer, a request or a thanksgiving…"></textarea></label>
        <div class="filters"><label class="sr" for="pfor">For</label><input id="pfor" type="text" maxlength="60" placeholder="For whom? (optional)" style="flex:1"><button class="btn sm" id="padd">Add prayer</button></div>
        <div class="chips" id="pfil"><button class="chip" data-f="open" aria-pressed="${show === 'open'}">Praying (${nOpen})</button><button class="chip" data-f="ans" aria-pressed="${show === 'ans'}">Answered (${nAns})</button><button class="chip" data-f="all" aria-pressed="${show === 'all'}">All</button></div>
        <ul class="plist">${list.map(p => `<li class="${p.a ? 'ans' : ''}" data-id="${p.id}"><p>${esc(p.t)}</p><span class="small muted">${p.f ? 'For ' + esc(p.f) + ' · ' : ''}${new Date(p.d).toLocaleDateString()}${p.a ? ' · answered ' + new Date(p.a).toLocaleDateString() : ''}</span>
          ${p.a ? '' : prayerScriptures(p.t + ' ' + (p.f || ''))}<div class="linkrow"><button class="btn ghost sm" data-act="ans">${p.a ? 'Mark as still praying' : '✓ Answered'}</button><button class="btn ghost sm" data-act="share">${ICON.share} Ask friends to pray</button><button class="btn ghost sm" data-act="del">Delete</button></div></li>`).join('') || `<li class="emptyli"><p class="muted">${show === 'ans' ? 'Answered prayers will appear here — a record of God\'s faithfulness.' : 'No prayers yet.'}</p></li>`}</ul>
        <div class="linkrow"><a class="btn ghost sm" id="pcal" download="prayer-reminder.ics">Daily prayer reminder</a></div></div>
        <div class="panel"><h2>Prayer wall</h2><p class="small muted">Share a request and pray for others. Posts are public — share only what you are happy for anyone to read.</p><div id="pwall"></div></div></div></div></section>`;
    $('#padd').onclick = () => { const t = $('#pnew').value.trim(); if (!t) { $('#pnew').focus(); return; } MY.prayers.push({ id: Date.now().toString(36), t, f: $('#pfor').value.trim(), d: Date.now(), a: 0 }); saveMy(); track(); toast('Prayer added'); show = 'open'; draw(); };
    $('#pfil').onclick = e => { const b = e.target.closest('[data-f]'); if (b) { show = b.dataset.f; draw(); } };
    $('.plist').onclick = e => { const b = e.target.closest('[data-act]'); if (!b) return; const id = b.closest('li').dataset.id, p = MY.prayers.find(x => x.id === id); if (!p) return;
      if (b.dataset.act === 'ans') { p.a = p.a ? 0 : Date.now(); saveMy(); if (p.a) toast('Praise God — marked as answered'); draw(); }
      if (b.dataset.act === 'del' && confirm('Delete this prayer?')) { MY.prayers = MY.prayers.filter(x => x.id !== id); saveMy(); draw(); }
      if (b.dataset.act === 'share') shareIt({ title: 'Please pray with me', text: `Please pray with me${p.f ? ' for ' + p.f : ''}: ${p.t}`, hash: 'prayer' }); };
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Just One More Lord//EN', 'BEGIN:VEVENT', 'UID:prayer-' + Date.now() + '@justonemorelord', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z',
      'DTSTART:' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + 'T200000', 'DURATION:PT10M', 'RRULE:FREQ=DAILY', 'SUMMARY:Time to pray', 'DESCRIPTION:Open your prayer journal: ' + SITE + '#prayer', 'URL:' + SITE + '#prayer',
      'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', 'DESCRIPTION:Time to pray', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    $('#pcal').href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
    giscus($('#pwall'), 'prayer-wall');
  };
  draw();
}

/* ---------- Bible translations (public domain, via bible-api.com) ---------- */
const TRANS = [['web', 'World English Bible'], ['kjv', 'King James Version'], ['asv', 'American Standard Version'], ['bbe', 'Bible in Basic English'], ['ylt', 'Young\'s Literal Translation'], ['tsn', 'Setswana · Lefoko (New Testament)'], ['sna', 'Shona · Bhaibheri Dzvene']];
const curTr = () => { const t = localStorage.getItem('jom:tr'); return TRANS.some(x => x[0] === t) ? t : 'web'; };
async function compareHTML(ref) {
  const rows = await Promise.all(TRANS.map(async ([k, n]) => { try { const v = await bibleText(ref, k); return `<div class="cmp"><b>${esc(n)}</b><p>${esc(v.verses.map(x => x.t).join(' ') || v.text)}</p></div>`; } catch { return `<div class="cmp"><b>${esc(n)}</b><p class="muted small">Not available offline.</p></div>`; } }));
  return rows.join('');
}

/* ---------- word study: tap any word for its Hebrew or Greek ---------- */
async function wordStudyHTML(b, ch) {
  const data = await getLocal(`text/${b.code}.${ch}.json`); const heb = b.i < 39;
  return data.map(([v, rows]) => `<p class="wsv" id="v${v}"><sup>${v}</sup>${rows.map(r => { const k = ((r[3] || '').split('/').find(x => x.startsWith('{')) || '').replace(/[{}]/g, '');
    return `<button class="gw" ${k ? `data-k="${k}"` : 'disabled'} data-o="${esc(r[0])}" data-x="${esc(r[1])}">${esc(String(r[2] || '').replace(/[<>]/g, ''))}</button>`; }).join(' ')}</p>`).join('') + `<p class="small muted">${heb ? 'Hebrew' : 'Greek'} words with literal English from STEPBible.org (CC BY 4.0). Tap a word for its meaning.</p>`;
}
document.addEventListener('click', async e => { const w = e.target.closest('.gw[data-k]'); if (!w) return; e.preventDefault(); await loadConc(); const k = w.dataset.k;
  openDlg(`<p class="kicker">Word study</p><div class="lemma">${origSpan(w.dataset.o, k)}</div><p class="xl"><b>${esc(w.dataset.x)}</b> · translated here as “${esc(w.textContent)}”</p>${strongCard(k)}`, 'Word study'); track('strongs', k); });

/* ---------- smart search: answer questions from the atlas ---------- */
const QSTOP = new Set('where what which who whom whose when why how was were is are am be been did does do the a an of in on at to for from by with and or about tell me show find there their his her its it this that bible place places happen happened located location city town site story'.split(' '));
const stem = w => w.replace(/(ings|ing|edly|ed|es|s)$/, m => w.length - m.length >= 4 ? '' : m);
const toks = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
let QIDX = null;
function buildQIdx() {
  const docs = [];
  for (const p of PLACES) docs.push({ go: 'place-' + p.id, title: p.n, kind: 'Place', name: [p.n, p.bn, p.mn, ...(p.alt || [])].join(' '), text: [p.sum, p.hist, p.bib, p.loc, p.vis, ...(p.v || []).map(v => v.join(' ')), ...(p.tl || []).map(t => t[1] + ' ' + t[2])].join(' '), snip: [p.sum, ...(p.v || []).map(v => `${v[1]} (${v[0]})`), p.hist] });
  for (const d of DISCS) { const txt = Object.values(d).filter(v => typeof v === 'string').join(' '); docs.push({ go: 'disc-' + d.id, title: d.n, kind: 'Discovery', name: d.n, text: txt, snip: Object.values(d).filter(v => typeof v === 'string' && v.length > 40) }); }
  for (const j of JOURNEYS) j.stops.forEach(s => { const p = byId[s[0]]; if (p) docs.push({ go: 'place-' + p.id, title: `${p.n} — ${j.n}`, kind: 'Journey stop', name: p.n, text: `${j.n} ${s[1]} ${s[2]}`, snip: [`${s[2]} (${s[1]})`] }); });
  for (const r of TL) docs.push({ go: r[5] ? 'place-' + r[5] : 'timeline', title: r[2], kind: 'Timeline', name: r[2], text: `${r[2]} ${r[6]} ${r[4]}`, snip: [`${r[6]} (${yrLbl(r[0])}${r[4] ? ', ' + r[4] : ''})`] });
  for (const d of docs) { d.nt = new Set(toks(d.name).map(stem)); d.tt = toks(d.text).map(stem); d.ts = new Set(d.tt); }
  QIDX = docs;
}
function answerSearch(q) {
  q = String(q || '').replace(/\b5,?000\b/g, 'five thousand').replace(/\b4,?000\b/g, 'four thousand').replace(/\b12\b/g, 'twelve');
  const qt = toks(q).filter(w => !QSTOP.has(w)).map(stem); if (!qt.length) return [];
  if (!QIDX) buildQIdx();
  const out = [];
  for (const d of QIDX) { let s = 0, hit = 0; for (const t of qt) { let h = 0; if (d.nt.has(t)) { s += 6; h = 1; } if (d.ts.has(t)) { s += 2 + Math.min(3, d.tt.filter(x => x === t).length) * 0.5; h = 1; } else if (t.length >= 5 && d.tt.some(x => x.startsWith(t.slice(0, 5)))) { s += 1; h = 1; } hit += h; }
    if (hit) { s *= hit / qt.length; if (hit === qt.length) s *= 1.6; out.push({ d, s, hit }); } }
  const seen = new Set();
  return out.sort((a, b) => b.s - a.s).filter(x => x.hit >= Math.min(2, qt.length) && !seen.has(x.d.go + x.d.kind) && seen.add(x.d.go + x.d.kind)).slice(0, 6).map(({ d }) => {
    const snip = (d.snip || []).filter(Boolean).map(String).find(s => qt.some(t => toks(s).map(stem).includes(t))) || (d.snip || [])[0] || '';
    return { ...d, snippet: snip.length > 220 ? snip.slice(0, 217) + '…' : snip }; });
}
function addAnswers(q) {
  const a = answerSearch(q); const h1 = $('main h1'); if (!a.length || !h1) return;
  h1.insertAdjacentHTML('afterend', `<div class="answers"><p class="kicker">Best answers</p><div class="rlist">${a.map(x => `<button class="ritem ans" data-go="${esc(x.go)}"><div><b>${esc(x.title)}</b><span>${esc(x.snippet)}</span></div><span class="tag">${esc(x.kind)}</span></button>`).join('')}</div></div>`);
}

/* ======================================================================================
   STAGE 5: kingdom maps by era, distances, kids' corner, 360° tours, languages, travel pack.
   ====================================================================================== */
/* ---------- kingdom maps by era (deliberately simplified; ancient borders shifted and were often undefined) ---------- */
const ERAS = [
  { id: 'united', n: 'United kingdom of David and Solomon', y: 'c. 1000–931 BC', ref: '1 Kings 4:21', note: 'Israel at its greatest extent, from Dan to Beersheba and beyond the Jordan.',
    areas: [['Israel', '#ffc72c', [[33.35, 35.25], [33.3, 35.85], [32.7, 36.3], [31.9, 36.05], [31.2, 35.85], [30.6, 35.3], [30.9, 34.45], [31.45, 34.75], [32.2, 34.85], [33.05, 35.1]]], ['Philistines', '#ff7276', [[31.85, 34.65], [31.8, 34.85], [31.35, 34.62], [31.25, 34.3]]]] },
  { id: 'divided', n: 'Israel and Judah', y: 'c. 900–722 BC', ref: '1 Kings 12:19-20', note: 'After Solomon the kingdom splits: Israel in the north (capital Samaria), Judah in the south (capital Jerusalem).',
    areas: [['Israel', '#00d1ff', [[33.35, 35.25], [33.3, 35.8], [32.65, 36.15], [32.0, 35.95], [31.95, 35.3], [32.15, 34.9], [32.95, 35.05]]], ['Judah', '#ffc72c', [[31.95, 35.3], [31.95, 35.55], [31.4, 35.48], [30.9, 35.4], [30.55, 35.1], [30.9, 34.5], [31.45, 34.8], [31.8, 34.95]]], ['Philistines', '#ff7276', [[31.85, 34.65], [31.8, 34.85], [31.35, 34.62], [31.25, 34.3]]], ['Moab', '#8fb8ff', [[31.75, 35.6], [31.7, 36.1], [31.05, 36.1], [31.1, 35.55]]], ['Edom', '#39ff9c', [[31.0, 35.45], [31.0, 35.9], [30.0, 35.6], [29.6, 35.0], [30.4, 35.1]]], ['Aram (Damascus)', '#b49cff', [[33.9, 35.9], [33.9, 36.8], [33.0, 36.8], [32.8, 36.2], [33.3, 35.9]]]] },
  { id: 'assyria', n: 'The Assyrian Empire', y: 'c. 670 BC', ref: '2 Kings 17:6', note: 'Assyria destroys Israel (722 BC) and dominates Judah; at its height it briefly ruled Egypt.',
    areas: [['Assyria', '#ffa62b', [[37.6, 35.8], [37.9, 40], [37.6, 44], [36.2, 45.8], [33.6, 46.8], [31.2, 47.5], [32.6, 44.5], [34.1, 41.2], [33.2, 38.2], [31.2, 36.3], [30.1, 32.8], [31.3, 31.6], [31.5, 34.3], [33.5, 35.3], [36.2, 35.9]]], ['Judah (vassal)', '#ffc72c', [[31.95, 35.3], [31.95, 35.55], [31.4, 35.48], [30.9, 35.4], [30.9, 34.9], [31.45, 34.85], [31.8, 34.95]]]] },
  { id: 'babylon', n: 'The Babylonian Empire', y: 'c. 560 BC', ref: '2 Kings 25:8-11', note: 'Nebuchadnezzar takes Jerusalem (586 BC) and carries Judah into exile.',
    areas: [['Babylonia', '#ff7276', [[37.0, 38.2], [36.6, 43.2], [34.2, 45.6], [31.0, 47.8], [29.9, 47.6], [31.4, 44.3], [32.4, 41.2], [30.5, 37.2], [29.5, 34.9], [31.2, 34.2], [33.5, 35.3], [36.1, 35.9]]]] },
  { id: 'persia', n: 'The Persian Empire', y: 'c. 500 BC', ref: 'Esther 1:1', note: 'From India to Cush: the largest empire the world had yet seen. Cyrus lets the exiles return.',
    areas: [['Persia', '#8fb8ff', [[41.2, 27.5], [42.0, 35.0], [41.2, 45.0], [40.5, 55.0], [38.5, 62.0], [36.5, 70.5], [30.0, 70.5], [25.3, 62.0], [26.5, 56.0], [29.8, 48.5], [30.0, 40.5], [24.5, 33.5], [24.0, 31.0], [31.3, 25.5], [31.6, 30.0], [36.5, 27.0]]], ['Yehud (Judah)', '#ffc72c', [[31.95, 35.0], [31.95, 35.5], [31.55, 35.45], [31.55, 35.0]]]] },
  { id: 'jesus', n: 'The land in the time of Jesus', y: 'c. AD 30', ref: 'Luke 3:1', note: 'Judea and Samaria under a Roman prefect (Pontius Pilate); Galilee and Perea under Herod Antipas; the north-east under Philip.',
    areas: [['Galilee', '#39ff9c', [[33.1, 35.2], [33.1, 35.62], [32.9, 35.68], [32.7, 35.62], [32.55, 35.3], [32.75, 35.05]]], ['Samaria', '#8fb8ff', [[32.55, 35.0], [32.55, 35.55], [32.05, 35.55], [32.05, 34.9]]], ['Judea', '#ffc72c', [[32.05, 34.75], [32.05, 35.55], [31.4, 35.45], [31.2, 34.9], [31.6, 34.6]]], ['Perea', '#ff7276', [[32.35, 35.6], [32.3, 35.85], [31.6, 35.75], [31.55, 35.55]]], ['Philip\'s territory', '#b49cff', [[33.3, 35.65], [33.3, 36.5], [32.7, 36.6], [32.75, 35.7]]], ['Decapolis', '#00d1ff', [[32.7, 35.72], [32.7, 36.4], [32.0, 36.2], [32.1, 35.78]]]] }
];
function viewKingdoms(id) {
  setNav('timeline'); const e = ERAS.find(x => x.id === id) || ERAS[0]; document.title = `${e.n} — kingdom maps — Just One More Lord`;
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">Kingdom maps by era</p><h1>${esc(e.n)}</h1><p>${esc(e.y)} · ${esc(e.note)} <button class="vref sm" data-verse="${esc(e.ref)}">${esc(e.ref)}</button></p></div><div class="linkrow"><button class="btn ghost sm" data-go="timeline">Timeline</button></div></div>
    <div class="chips eras">${ERAS.map(x => `<button class="chip" data-go="kingdoms-${x.id}" aria-pressed="${x.id === e.id}">${esc(x.y.replace(/^c\. /, ''))} · ${esc(x.n.replace(/^The /, ''))}</button>`).join('')}</div>
    <div class="mapbox tall" id="kmap" style="margin-top:14px"></div><div class="maplegend">${e.areas.map(([l, c]) => `<span><span class="dot" style="background:${c};color:${c}"></span> ${esc(l)}</span>`).join('')}</div>
    <p class="small muted">Borders are simplified sketches for orientation. Ancient frontiers moved often and were rarely fixed lines; scholars differ on many details.</p>
    <div class="linkrow">${ERAS.indexOf(e) > 0 ? `<button class="btn ghost sm" data-go="kingdoms-${ERAS[ERAS.indexOf(e) - 1].id}">← Earlier</button>` : ''}${ERAS.indexOf(e) < ERAS.length - 1 ? `<button class="btn sm" data-go="kingdoms-${ERAS[ERAS.indexOf(e) + 1].id}">Later →</button>` : ''}</div></div></section>`;
  const keyIds = ['assyria', 'babylon', 'persia'].includes(e.id) ? ['jerusalem', 'babylon', 'nineveh', 'susa', 'damascus', 'memphis'] : e.id === 'jesus' ? ['jerusalem', 'bethlehem', 'nazareth', 'capernaum', 'samaria', 'caesarea', 'jericho'] : ['jerusalem', 'samaria', 'dan', 'beersheba', 'shechem', 'hebron', 'damascus'];
  makeMap($('#kmap'), { areas: e.areas.map(([label, color, pts]) => ({ label, color, pts, permanent: true })), markers: keyIds.map(i => byId[i]).filter(Boolean).map(p => ({ lat: p.lat, lon: p.lon, label: p.n, kind: 'place', go: 'place-' + p.id })), maxZoom: 9, fitPad: 20 });
}

/* ---------- distances ---------- */
const ROADF = 1.25, KMDAY = 30;
const fmtKm = d => d < 10 ? d.toFixed(1) + ' km' : Math.round(d).toLocaleString() + ' km';
function journeyKm(j) { const st = j.stops.map(s => byId[s[0]]).filter(Boolean); let d = 0; for (let i = 1; i < st.length; i++) d += km(st[i - 1], st[i]); return d; }
const DPRESETS = [['nazareth', 'bethlehem', 'Mary and Joseph travel to Bethlehem', 'Luke 2:4'], ['nazareth', 'jerusalem', 'The family goes up for Passover', 'Luke 2:41'], ['capernaum', 'jerusalem', 'Jesus goes up to Jerusalem', 'John 2:13'], ['jericho', 'jerusalem', 'The road of the Good Samaritan', 'Luke 10:30'], ['jerusalem', 'damascus', 'Saul sets out for Damascus', 'Acts 9:2'], ['ur', 'haran', 'Terah and Abram leave Ur', 'Genesis 11:31'], ['jerusalem', 'babylon', 'Judah is taken into exile', '2 Kings 25:11'], ['bethlehem', 'memphis', 'The flight to Egypt (Memphis as a stand-in)', 'Matthew 2:14']];
function viewDistance(arg) {
  setNav(''); document.title = 'How far was it? — Just One More Lord';
  const [a0, b0] = String(arg || 'nazareth.bethlehem').split('.'); const opts = PLACES.slice().sort((x, y) => x.n.localeCompare(y.n));
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">How far was it?</p><h1>Distances in the Bible</h1><p>Pick two places to see how far apart they are and how long the journey would have taken on foot (about ${KMDAY} km a day).</p></div></div>
    <div class="filters"><label class="sr" for="da">From</label><select id="da">${opts.map(p => `<option value="${p.id}"${p.id === a0 ? ' selected' : ''}>${esc(p.n)}</option>`).join('')}</select><span class="muted">to</span><label class="sr" for="db">To</label><select id="db">${opts.map(p => `<option value="${p.id}"${p.id === b0 ? ' selected' : ''}>${esc(p.n)}</option>`).join('')}</select></div>
    <div class="jlayout"><div><div class="statrow" id="dres"></div><div class="mapbox" id="dmap" style="height:380px;margin-top:14px"></div></div>
      <div><h2 class="libh" style="margin-top:0">Famous journeys</h2><div class="rlist">${DPRESETS.filter(([a, b]) => byId[a] && byId[b]).map(([a, b, t, r]) => `<button class="ritem" data-go="distance-${a}.${b}"><div><b>${esc(t)}</b><span>${esc(byId[a].n)} → ${esc(byId[b].n)} · ${esc(r)}</span></div><span class="tag">${fmtKm(km(byId[a], byId[b]) * ROADF)}</span></button>`).join('')}</div>
      <h2 class="libh">Whole journeys</h2><div class="rlist">${JOURNEYS.map(j => `<button class="ritem" data-go="journey-${j.id}"><div><b>${esc(j.n)}</b><span>${j.stops.length} stages · straight-line total</span></div><span class="tag">${fmtKm(journeyKm(j))}</span></button>`).join('')}</div></div></div>
    <p class="small muted">Distances are straight lines between the sites; the road estimate adds a quarter for winding roads and hills. Sea voyages depended on the wind.</p></div></section>`;
  const upd = () => { const a = byId[$('#da').value], b = byId[$('#db').value]; const d = km(a, b), r = d * ROADF, days = r / KMDAY;
    $('#dres').innerHTML = [[fmtKm(d), 'straight line'], ['≈ ' + fmtKm(r), 'by road'], [days < 1 ? '< 1 day' : `≈ ${Math.round(days)} day${Math.round(days) === 1 ? '' : 's'}`, 'on foot'], [`≈ ${Math.max(1, Math.round(r / 5))} h`, 'walking time']].map(([n, l]) => `<div><b>${n}</b><span>${l}</span></div>`).join('');
    makeMap($('#dmap'), { markers: [{ lat: a.lat, lon: a.lon, label: a.n, kind: 'main', go: 'place-' + a.id }, { lat: b.lat, lon: b.lon, label: b.n, kind: 'place', go: 'place-' + b.id }], lines: [{ pts: [[a.lat, a.lon], [b.lat, b.lon]], color: '#ffc72c', dash: '6 6' }], maxZoom: 10 }); };
  $('#da').onchange = $('#db').onchange = upd; upd();
}

/* ---------- kids' corner ---------- */
const KSTORIES = [
  ['🏹', 'Abram trusts God', 'ur', 'Genesis 12:1-4', 'God told Abram to pack up and leave his home for a land he had never seen. Abram did not know the way, but he trusted God and set off with his family, his sheep and his camels. God promised to bless him and to make his family as many as the stars.'],
  ['⛰️', 'Moses on the mountain', 'mount-sinai', 'Exodus 19:20', 'After God rescued his people from Egypt, they camped by a great mountain. Moses climbed up to meet God, and God gave him the Ten Commandments — good rules to help people love God and love each other.'],
  ['🎺', 'The walls of Jericho', 'jericho', 'Joshua 6:20', 'Jericho had big, strong walls. God told Joshua to march around the city for seven days. On the seventh day the priests blew their trumpets, the people shouted — and the walls came tumbling down!'],
  ['🪨', 'David and the giant', 'valley-of-elah', '1 Samuel 17:49', 'Goliath was a giant soldier and everyone was scared of him. But David, a young shepherd boy, trusted God. With a sling and one smooth stone, David knocked the giant down.'],
  ['🐋', 'Jonah and the big fish', 'nineveh', 'Jonah 2:10', 'God asked Jonah to go to the city of Nineveh, but Jonah sailed the other way. A storm came, and a big fish swallowed Jonah! After three days the fish spat him out, and this time Jonah went to Nineveh.'],
  ['⭐', 'Jesus is born', 'bethlehem', 'Luke 2:7', 'Mary and Joseph travelled to the little town of Bethlehem. There was no room at the inn, so baby Jesus was born and laid in a manger. Angels told the shepherds the good news!'],
  ['🌊', 'Jesus calms the storm', 'sea-of-galilee', 'Mark 4:39', 'Jesus and his friends were in a boat when a huge storm came. The friends were afraid, but Jesus stood up and said, “Peace! Be still!” — and the wind and the waves became calm.'],
  ['🌳', 'Zacchaeus climbs a tree', 'jericho', 'Luke 19:4', 'Zacchaeus was too short to see Jesus over the crowd, so he climbed a sycamore tree. Jesus stopped, looked up and said, “Zacchaeus, come down! I’m coming to your house today.”'],
  ['⛵', 'Paul and the shipwreck', 'malta', 'Acts 27:44', 'Paul was sailing to Rome when a terrible storm broke the ship apart. Everyone swam or floated on planks to the island of Malta — and God kept every single person safe!']
];
const KQUIZ = [['Who knocked down a giant with a stone?', 'David', ['Moses', 'Jonah']], ['What swallowed Jonah?', 'A big fish', ['A lion', 'A camel']], ['Where was Jesus born?', 'Bethlehem', ['Rome', 'Nineveh']], ['What did Jesus say to the storm?', 'Peace! Be still!', ['Go away!', 'Hurry up!']], ['Which city\'s walls fell down?', 'Jericho', ['Jerusalem', 'Malta']], ['Who climbed a tree to see Jesus?', 'Zacchaeus', ['Abram', 'Paul']], ['On which island was Paul shipwrecked?', 'Malta', ['Cyprus', 'Crete']], ['What did God give Moses on the mountain?', 'The Ten Commandments', ['A boat', 'A crown']]];
const KCOL_PAGES = [
  ['Boat on the Sea of Galilee', `<rect class="cz" x="0" y="0" width="400" height="190" /><circle class="cz" cx="320" cy="70" r="36"/><path class="cz" d="M0 190 Q50 170 100 190 T200 190 T300 190 T400 190 V300 H0Z"/><path class="cz" d="M90 200 L310 200 L270 250 L130 250Z"/><path class="cz" d="M200 60 L200 195 L130 195Z"/><path class="cz" d="M205 70 L205 195 L270 195Z"/><path d="M200 55 V200" stroke="#000" stroke-width="5" fill="none"/>`],
  ['Star over Bethlehem', `<rect class="cz" x="0" y="0" width="400" height="300"/><path class="cz" d="M200 20 L214 60 L256 60 L222 84 L235 124 L200 100 L165 124 L178 84 L144 60 L186 60Z"/><path class="cz" d="M40 300 V200 H120 V300Z"/><path class="cz" d="M30 205 L80 160 L130 205Z"/><path class="cz" d="M150 300 V180 H260 V300Z"/><path class="cz" d="M140 185 L205 135 L270 185Z"/><path class="cz" d="M280 300 V215 H370 V300Z"/><rect class="cz" x="190" y="240" width="30" height="60"/>`],
  ['The walls of Jericho', `<rect class="cz" x="0" y="0" width="400" height="300"/><path class="cz" d="M20 300 V150 H60 V130 H80 V150 H120 V130 H140 V150 H180 V130 H200 V150 H240 V130 H260 V150 H300 V130 H320 V150 H380 V300Z"/><path class="cz" d="M170 300 V240 A30 30 0 0 1 230 240 V300Z"/><path class="cz" d="M30 60 Q60 40 90 60 L80 80 Q60 70 40 80Z"/><circle class="cz" cx="330" cy="60" r="30"/>`],
  ['A sheep for the Good Shepherd', `<rect class="cz" x="0" y="0" width="400" height="300"/><path class="cz" d="M0 230 Q200 190 400 230 V300 H0Z"/><path class="cz" d="M120 170 q-20 -40 20 -50 q10 -30 45 -20 q25 -25 55 -5 q35 -5 40 30 q35 15 15 50 q5 35 -35 35 h-120 q-35 -5 -20 -40Z"/><ellipse class="cz" cx="285" cy="150" rx="30" ry="24"/><rect class="cz" x="150" y="200" width="14" height="40"/><rect class="cz" x="230" y="200" width="14" height="40"/><circle cx="295" cy="145" r="4" fill="#000"/>`]
];
function viewKids(tab) {
  setNav(''); document.title = 'Kids\' corner — Just One More Lord'; tab = tab || 'stories';
  main.innerHTML = `<section class="band kids"><div class="wrap"><div class="sh"><div><p class="kicker">For children and families</p><h1>Kids' corner</h1><p>Bible stories with the real places on a map, a fun quiz and pictures to colour.</p></div></div>
    <div class="chips" id="ktabs">${[['stories', '📖 Stories'], ['quiz', '❓ Quiz'], ['colour', '🖍️ Colouring']].map(([k, l]) => `<button class="chip" data-k="${k}" aria-pressed="${k === tab}">${l}</button>`).join('')}</div><div id="kbody" style="margin-top:18px"></div></div></section>`;
  $('#ktabs').onclick = e => { const b = e.target.closest('[data-k]'); if (b) viewKids(b.dataset.k); };
  const body = $('#kbody');
  if (tab === 'stories') {
    body.innerHTML = `<div class="kgrid">${KSTORIES.map(([ic, t, pid, ref, txt], i) => { const p = byId[pid]; return `<article class="kcard"><div class="kic">${ic}</div><h3>${esc(t)}</h3><p>${esc(txt)}</p>
      <div class="linkrow"><button class="btn sm" data-ks="${i}">🔊 Read to me</button>${p ? `<button class="btn ghost sm" data-go="place-${p.id}">📍 ${esc(p.n)}</button>` : ''}<button class="btn ghost sm" data-verse="${esc(ref)}">${esc(ref)}</button></div></article>`; }).join('')}</div>`;
    body.onclick = e => { const b = e.target.closest('[data-ks]'); if (!b || !('speechSynthesis' in window)) return; speechSynthesis.cancel(); const s = KSTORIES[+b.dataset.ks]; const u = new SpeechSynthesisUtterance(s[1] + '. ' + s[4]); const v = ttsVoice(); if (v) u.voice = v; u.rate = .92; speechSynthesis.speak(u); };
  } else if (tab === 'quiz') {
    const qs = shuffle(KQUIZ).slice(0, 6); let i = 0, sc = 0;
    const draw = () => { if (i >= qs.length) { body.innerHTML = `<div class="kdone"><div class="kic">${sc >= qs.length - 1 ? '🏆' : '🌟'}</div><h2>You got ${sc} out of ${qs.length}!</h2><p>${sc === qs.length ? 'Amazing — every answer right!' : 'Well done! Try again to get them all.'}</p><button class="btn" id="kagain">Play again</button></div>`; $('#kagain').onclick = () => viewKids('quiz'); if (sc === qs.length) { MY.quizPerfect = 1; saveMy(); checkBadges(); } return; }
      const [q, a, w] = qs[i]; const opts = shuffle([a, ...w]);
      body.innerHTML = `<div class="kq"><p class="kicker">Question ${i + 1} of ${qs.length}</p><h2>${esc(q)}</h2><div class="kopts">${opts.map(o => `<button class="kopt" data-o="${esc(o)}">${esc(o)}</button>`).join('')}</div><div id="kfb"></div></div>`;
      $('.kopts').onclick = e => { const b = e.target.closest('.kopt'); if (!b || $('.kopts').dataset.done) return; $('.kopts').dataset.done = 1; const ok = b.dataset.o === a; if (ok) sc++; b.classList.add(ok ? 'right' : 'wrong'); if (!ok) $$('.kopt').find(x => x.dataset.o === a)?.classList.add('right');
        $('#kfb').innerHTML = `<p class="kfb">${ok ? '🎉 Yes, well done!' : `💡 It was ${esc(a)}.`}</p><button class="btn" id="knext">Next →</button>`; $('#knext').onclick = () => { i++; draw(); }; }; };
    draw();
  } else {
    const COLS = ['#ff4d4d', '#ffa62b', '#ffd23f', '#39d353', '#2bb3ff', '#3a5bff', '#a259ff', '#ff6fb5', '#8b5a2b', '#ffffff', '#9aa5b1', '#222222']; let col = COLS[4], pg = 0;
    const draw = () => { body.innerHTML = `<div class="kcol"><div class="chips">${KCOL_PAGES.map(([t], k) => `<button class="chip" data-p="${k}" aria-pressed="${k === pg}">${esc(t)}</button>`).join('')}</div>
      <div class="palette" role="group" aria-label="Colours">${COLS.map(c => `<button class="sw${c === col ? ' on' : ''}" data-c="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join('')}</div>
      <svg class="colsvg" viewBox="0 0 400 300" role="img" aria-label="${esc(KCOL_PAGES[pg][0])} — tap the shapes to colour them">${KCOL_PAGES[pg][1]}</svg>
      <div class="linkrow"><button class="btn ghost sm" id="kclr">Start again</button><button class="btn ghost sm" onclick="print()">Print</button></div></div>`;
      $$('.colsvg .cz', body).forEach(el => el.setAttribute('fill', '#ffffff'));
      body.onclick = e => { const pb = e.target.closest('[data-p]'); if (pb) { pg = +pb.dataset.p; draw(); return; } const sw = e.target.closest('[data-c]'); if (sw) { col = sw.dataset.c; $$('.sw', body).forEach(x => x.classList.toggle('on', x === sw)); return; }
        const z = e.target.closest('.cz'); if (z) z.setAttribute('fill', col); };
      $('#kclr').onclick = draw; };
    draw();
  }
}

/* ---------- 360° panoramas from Wikimedia Commons ---------- */
let pnP = null;
function loadPannellum() { if (window.pannellum) return Promise.resolve(); if (pnP) return pnP;
  const add = (tag, a) => new Promise((res, rej) => { const el = document.createElement(tag); Object.assign(el, a); el.onload = res; el.onerror = rej; document.head.append(el); });
  pnP = Promise.all([add('link', { rel: 'stylesheet', href: 'https://cdnjs.cloudflare.com/ajax/libs/pannellum/2.5.6/pannellum.css' }), add('script', { src: 'https://cdnjs.cloudflare.com/ajax/libs/pannellum/2.5.6/pannellum.js' })]).catch(e => { pnP = null; throw e; }); return pnP; }
async function pano360(p) {
  if (!(await isLive())) return; const host = $('#s-photos'); if (!host || $('#pano')) return;
  const word = p.n.split(/[\s(]/)[0]; let pick = null;
  for (const q of [`${p.n} 360`, `${p.n} equirectangular`, `${p.n} spherical panorama`]) {
    const r = (await commonsSearch(q, 30)).filter(im => /360|equirect|spheric|photosphere/i.test(im.title + ' ' + im.desc) && new RegExp(word, 'i').test(im.title + ' ' + im.desc) && im.w && im.h && Math.abs(im.w / im.h - 2) < 0.08);
    if (r.length) { pick = r[0]; break; } }
  if (!pick) return;
  host.insertAdjacentHTML('afterend', `<section class="sec" id="pano"><div class="wrap"><div class="sh"><div><h2>360° view</h2><p>Drag to look all around ${esc(p.n)}. Tap the button to load it (it is a large picture).</p></div></div>
    <div class="panobox" id="panov"><button class="btn" id="panogo">Look around in 360°</button></div><p class="small muted">Photo: ${credit(pick)}</p></div></section>`);
  $('#panogo').onclick = async () => { $('#panov').innerHTML = '<p class="muted" style="padding:20px"><span class="spin"></span>Loading the 360° view…</p>';
    try { await loadPannellum(); const src = /\/thumb\//.test(pick.src) ? pick.src.replace(/\/\d+px-/, '/3000px-') : pick.full; $('#panov').innerHTML = '';
      window.pannellum.viewer('panov', { type: 'equirectangular', panorama: src, autoLoad: true, autoRotate: -2, showZoomCtrl: true, compass: false, crossOrigin: 'anonymous' }); }
    catch { $('#panov').innerHTML = '<p class="empty" style="margin:16px">The 360° viewer could not load. Check your connection and try again.</p>'; } };
}

/* ---------- languages (menus and main headings) ---------- */
const I18N = {
  af: { name: 'Afrikaans', nav: { home: 'Tuis', bible: 'Bybel', atlas: 'Atlas', journeys: 'Reise', discoveries: 'Ontdekkings', read: 'Bybel', timeline: 'Tydlyn', concordance: 'Konkordansie', plans: 'Leesplanne', quiz: 'Vasvra', library: 'Gestoor', community: 'Gemeenskap' },
    search: 'Soek enige Bybelse plek…', h1: 'Verken die wêreld van <span class="neon-txt">die Bybel.</span>', lede: 'Sien die plekke waar Bybelse geskiedenis afgespeel het. Verken die plekke soos hulle vandag is. Ontdek die argeologiese bewyse. Stap deur die geskiedenis.', bigsearch: 'Soek', more: 'Meer maniere om te verken', votd: 'Vers van die dag', feat: 'Uitgesoekte plekke' },
  zu: { name: 'isiZulu', nav: { home: 'Ekhaya', bible: 'IBhayibheli', atlas: 'I-Atlasi', journeys: 'Uhambo', discoveries: 'Okutholakele', read: 'IBhayibheli', timeline: 'Isikhathi', concordance: 'Inkomba', plans: 'Izinhlelo', quiz: 'Imibuzo', library: 'Okulondoloziwe', community: 'Umphakathi' },
    search: 'Sesha noma iyiphi indawo yeBhayibheli…', h1: 'Hlola izwe <span class="neon-txt">leBhayibheli.</span>', lede: 'Bona izindawo lapho umlando weBhayibheli wenzeka khona. Hlola lezi zindawo namuhla. Thola ubufakazi bemivubukulo.', bigsearch: 'Sesha', more: 'Ezinye izindlela zokuhlola', votd: 'Ivesi losuku', feat: 'Izindawo ezikhethiwe' },
  xh: { name: 'isiXhosa', nav: { home: 'Ekhaya', bible: 'IBhayibhile', atlas: 'Iatlasi', journeys: 'Uhambo', discoveries: 'Izinto ezifunyenweyo', read: 'IBhayibhile', timeline: 'Ixesha', concordance: 'Isalathiso', plans: 'Izicwangciso', quiz: 'Imibuzo', library: 'Okugciniweyo', community: 'Uluntu' },
    search: 'Khangela nayiphi na indawo yeBhayibhile…', h1: 'Phonononga ihlabathi <span class="neon-txt">leBhayibhile.</span>', lede: 'Bona iindawo apho imbali yeBhayibhile yenzeka khona. Phonononga ezi ndawo namhlanje. Fumana ubungqina bezinto zakudala.', bigsearch: 'Khangela', more: 'Ezinye iindlela zokuphonononga', votd: 'Ivesi yosuku', feat: 'Iindawo ezikhethiweyo' }
};
const EN = {}; const lang = () => I18N[localStorage.getItem('jom:lang')] ? localStorage.getItem('jom:lang') : 'en';
function applyLang() {
  const L = I18N[lang()]; document.documentElement.lang = lang() === 'en' ? 'en' : lang();
  $$('.nav button[data-go]').forEach(b => { if (!(b.dataset.go in EN)) EN[b.dataset.go] = b.textContent; b.textContent = L?.nav[b.dataset.go] || EN[b.dataset.go]; });
  const q = $('#q'); if (q) { EN.search ||= q.placeholder; q.placeholder = L?.search || EN.search; }
  const h1 = $('.hero h1:not(.greet)'); if (h1) { EN.h1 ||= h1.innerHTML; h1.innerHTML = L?.h1 || EN.h1; }
  const ld = $('.hero .lede'); if (ld) { EN.lede ||= ld.textContent; ld.textContent = L?.lede || EN.lede; }
  const bs = $('#bigSearch .btn'); if (bs) { EN.bigsearch ||= bs.textContent; bs.textContent = L?.bigsearch || EN.bigsearch; }
  const mt = $('.moretiles h2'); if (mt) { EN.more ||= mt.textContent; mt.textContent = L?.more || EN.more; }
  const fh = $('#feat')?.closest('.band')?.querySelector('h2'); if (fh) { EN.feat ||= fh.textContent; fh.textContent = L?.feat || EN.feat; }
}
(() => { const pan = $('#aaPanel'); if (!pan) return;
  pan.insertAdjacentHTML('afterbegin', `<label class="tog" style="display:grid;gap:4px"><span class="kicker">Language · Taal · Ulimi · Ulwimi</span><select id="langSel">${[['en', 'English'], ...Object.entries(I18N).map(([k, v]) => [k, v.name])].map(([k, n]) => `<option value="${k}"${k === lang() ? ' selected' : ''}>${n}</option>`).join('')}</select></label><p class="small muted" style="margin:0">Menus and headings are translated; Bible text stays in English for now.</p>`);
  $('#langSel').onchange = e => { localStorage.setItem('jom:lang', e.target.value); applyLang(); toast(e.target.value === 'en' ? 'English' : I18N[e.target.value].name); };
})();

/* ---------- travel pack: save a journey's places, photos and verses for offline use ---------- */
async function travelPack(j, btn) {
  const st = j.stops.map(s => ({ p: byId[s[0]], ref: s[1] })).filter(s => s.p); let done = 0; const tot = st.length;
  btn.disabled = true; const upd = () => btn.textContent = `Saving… ${Math.round(100 * done / tot)}%`; upd();
  for (const s of st) { try { const w = s.p.wiki || s.p.n; await wikiSummary(w); const im = (await leadImages([w]))[w]; if (im) await fetch(im.src, { mode: 'no-cors' }).catch(() => {}); await bibleText(s.ref).catch(() => {}); } catch {} done++; upd(); }
  btn.textContent = '✓ Saved for offline'; toast('Journey saved — photos, summaries and verses now work without signal');
}

/* ======================================================================================
   TEACHINGS: trusted teachers, shown from their own official channels (nothing copied).
   Add favourite videos in js/config.js → teachings: [{ teacher, title, youtube, topic, verse }]
   ====================================================================================== */
const TEACHERS = [
  { id: 'wommack', n: 'Andrew Wommack', org: 'Andrew Wommack Ministries · Charis Bible College', about: 'Bible teacher known for teaching on grace, faith and the believer\'s identity in Christ, through the Gospel Truth broadcast and Charis Bible College.',
    links: [['Official website', 'https://www.awmi.net'], ['YouTube channel', 'https://www.youtube.com/channel/UC8H3lzJU5Qm-s3WVroB87kw'], ['Podcast', 'https://podcasts.apple.com/podcast/id293048670']], uploads: 'UU8H3lzJU5Qm-s3WVroB87kw', face: 'img/teacher-wommack-face.jpg', photo: 'img/teacher-wommack.jpg', photoAlt: 'Andrew Wommack teaching with a Bible in his hand' },
  { id: 'olivier', n: 'Richard Olivier', org: 'Head pastor · Harvest Church, uMhlanga, Durban', about: 'Head pastor of Harvest Church in uMhlanga, Durban. Richard preaches and teaches the finished work of Jesus and the love of God. The church\'s mission is: Know God, Find Freedom, Discover Purpose, Make a Difference. Sunday services at 08:00 and 10:00 (the 10:00 service is live-streamed to YouTube).',
    links: [['Harvest Church', 'https://harvestchurch.co.za/'], ['YouTube channel', 'https://www.youtube.com/@harvestchurchza'], ['Latest message', 'https://harvestchurch.co.za/media.html#latest-message'], ['Message library', 'https://harvestchurch.co.za/media.html#resources'], ['Directions: 1 Wincanton Way, Umhlanga', 'https://www.openstreetmap.org/search?query=1%20Wincanton%20Way%2C%20Umhlanga']], uploads: 'UUZLU13MUaHcWmS9lOpT7mOg', face: 'img/teacher-olivier-face.jpg', photo: 'img/teacher-olivier.jpg', photoAlt: 'Pastors Richard and Tanya Olivier, Harvest Church', caption: 'Richard and his wife Tanya Olivier' },
  { id: 'strydom', n: 'Marc Strydom', org: 'Just One More Lord · Harvest Church, Umhlanga', about: 'Marc started Just One More Lord under the ministry of Richard Olivier, Head Pastor of Harvest Church in Umhlanga. Jesus found him in rehab, out of a life of drugs, violence and brokenness, and one encounter with the love of God changed everything. He teaches that your past is not your identity: in Christ you are a new creation, loved, made righteous and sent as His ambassador.',
    links: [], lessons: true, face: 'img/community/marc.webp', photo: 'img/community/marc.webp', photoAlt: 'Marc Strydom preaching at Harvest Church', caption: 'Marc preaching at Harvest Church · Photo: Harvest Church' },
  { id: 'mohler', n: 'Dan Mohler', org: 'Neck Ministries · Harvest Chapel', about: 'Former firefighter and pastor who travels teaching on loving people, becoming who God made us to be, and praying for the sick. His talks are recorded by the churches he visits.',
    links: [['Ministry page', 'https://sites.google.com/site/danmohlerbecominglove/dan-mohler']], face: 'img/teacher-mohler-face.jpg', photo: 'img/teacher-mohler.jpg', photoAlt: 'Dan Mohler smiling' },
  { id: 'dollar', n: 'Creflo Dollar', org: 'Creflo Dollar Ministries · World Changers Church International', about: 'Founder and senior pastor of World Changers Church International in College Park, Georgia, and World Changers Church New York. His ministry\'s message is "Understanding grace, empowering change": teaching on the grace of God, the finished work of Jesus and living free from sin and condemnation, through the Changing Your World broadcast.',
    links: [['Official website', 'https://creflodollarministries.org'], ['YouTube channel', 'https://www.youtube.com/channel/UCBEcQzSjUXZcoeK7_Yy69sA']], uploads: 'UUBEcQzSjUXZcoeK7_Yy69sA', face: 'img/teacher-dollar-face.jpg', photo: 'img/teacher-dollar.jpg', photoAlt: 'Creflo Dollar preaching' },
  { id: 'lubega', n: 'Grace Lubega', org: 'Apostle · Phaneroo Ministries International, Kampala, Uganda', about: 'Founder and vision bearer of Phaneroo Ministries International in Kampala, Uganda, a ministry with a vision to transform nations and the whole world with the Word of God. His teaching is broadcast weekly and is available free on YouTube and as a podcast.',
    links: [['Phaneroo Ministries', 'https://phaneroo.org'], ['YouTube channel', 'https://www.youtube.com/@phaneroo'], ['Podcast', 'https://podcasts.apple.com/podcast/id1362019869']], face: 'img/teacher-lubega-face.jpg', photo: 'img/teacher-lubega.jpg', photoAlt: 'Apostle Grace Lubega preaching at Phaneroo' },
  { id: 'baker', n: 'Jim Baker', org: 'Senior leader · Zion Christian Fellowship, Powell, Ohio', about: 'Senior leader of Zion Christian Fellowship in Powell, Ohio (near Columbus), alongside his wife Mary, who leads worship. A pastor and author with a heart for teaching, healing the sick and raising up believers to bring the kingdom of God into every sphere of life. His recent series include Life With God, Living From a Different Reality, Heal Like Jesus and Healing is God\'s Idea.',
    links: [['Zion Christian Fellowship', 'https://zionequip.com/'], ['Sermon series', 'https://zionequip.com/podcasts/series/'], ['YouTube channel', 'https://www.youtube.com/zionequip'], ['Podcast', 'https://podcasts.apple.com/podcast/id1272280605']], face: 'img/teacher-baker-face.jpg', photo: 'img/teacher-baker.jpg', photoAlt: 'Pastor Jim Baker' }
];
const ytId = u => (String(u || '').match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/) || [])[1];
function ytFrame(src, title) { return `<button class="ytbox" data-src="${esc(src)}" aria-label="Play: ${esc(title)}"><span class="ytplay">▶</span><span class="yttitle">${esc(title)}</span></button>`; }
document.addEventListener('click', e => { const b = e.target.closest('.ytbox[data-src]'); if (!b) return; e.preventDefault();
  b.outerHTML = `<div class="ytwrap"><iframe src="${esc(b.dataset.src)}${b.dataset.src.includes('?') ? '&' : '?'}autoplay=1&rel=0" title="${esc(b.querySelector('.yttitle')?.textContent || 'Video')}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe></div>`; });
function viewTeachings(id) {
  setNav(''); document.title = 'Teachings — Just One More Lord';
  const extra = (CFG.teachings || []).filter(t => ytId(t.youtube)); const T = id ? TEACHERS.filter(t => t.id === id) : TEACHERS;
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">Grow in the Word</p><h1>Grace teachings</h1><p>Teachers of the finished work of Jesus and the love of God, played straight from their own official channels. Watch with your Bible open.</p></div><div class="linkrow"><button class="btn" data-go="notes">📝 Teaching notes</button><button class="btn ghost" data-go="stories">🙌 Healing testimonies</button></div></div>
    ${T.map(t => { const mine = extra.filter(x => x.teacher === t.id);
      return `<article class="teacher"><div class="thead">${t.face ? `<img class="tav tphoto" src="${esc(t.face)}" alt="${esc(t.n)}">` : `<div class="tav">${esc(t.n.split(' ').map(w => w[0]).join(''))}</div>`}<div><h2>${esc(t.n)}</h2><p class="kicker">${esc(t.org)}</p></div></div>${t.photo ? `<div class="tbio"><figure class="tfig"><img class="tpic" src="${esc(t.photo)}" alt="${esc(t.photoAlt || t.n)}" loading="lazy">${t.caption ? `<figcaption class="small muted">${esc(t.caption)}</figcaption>` : ''}</figure><p>${esc(t.about)}</p></div>` : `<p>${esc(t.about)}</p>`}
        ${t.lessons ? marcSeries() : ''}
        <div class="linkrow">${t.links.map(([l, u]) => `<a class="btn ghost sm" href="${esc(u)}" target="_blank" rel="noopener">${esc(l)} ↗</a>`).join('')}</div>
        ${mine.length ? `<h3 class="libh" style="font-size:20px">Recommended</h3><div class="ytgrid">${mine.map(v => `<div>${ytFrame('https://www.youtube-nocookie.com/embed/' + ytId(v.youtube), v.title || t.n)}<p class="small">${v.topic ? esc(v.topic) + ' · ' : ''}${v.verse ? `<button class="vref sm" data-verse="${esc(v.verse)}">${esc(v.verse)}</button>` : ''}</p></div>`).join('')}</div>` : ''}
        ${t.uploads ? `<h3 class="libh" style="font-size:20px">Latest from the official channel</h3><div class="ytgrid one">${ytFrame('https://www.youtube-nocookie.com/embed/videoseries?list=' + t.uploads, `Latest teachings — ${t.n}`)}</div>` : ''}</article>`; }).join('')}
    <p class="small muted">All teachings belong to the speakers and their ministries and are shown from their own channels; videos only load when you tap play. Teachers are listed by the site owner; as always, test everything against Scripture (Acts 17:11).</p></div></section>`;
}

/* ======================================================================================
   STAGE 6: Bible in a year, Scripture memory, devotionals by place, feasts calendar.
   ====================================================================================== */
const BOOKCH = [["Genesis",50],["Exodus",40],["Leviticus",27],["Numbers",36],["Deuteronomy",34],["Joshua",24],["Judges",21],["Ruth",4],["1 Samuel",31],["2 Samuel",24],["1 Kings",22],["2 Kings",25],["1 Chronicles",29],["2 Chronicles",36],["Ezra",10],["Nehemiah",13],["Esther",10],["Job",42],["Psalms",150],["Proverbs",31],["Ecclesiastes",12],["Song of Solomon",8],["Isaiah",66],["Jeremiah",52],["Lamentations",5],["Ezekiel",48],["Daniel",12],["Hosea",14],["Joel",3],["Amos",9],["Obadiah",1],["Jonah",4],["Micah",7],["Nahum",3],["Habakkuk",3],["Zephaniah",3],["Haggai",2],["Zechariah",14],["Malachi",4],["Matthew",28],["Mark",16],["Luke",24],["John",21],["Acts",28],["Romans",16],["1 Corinthians",16],["2 Corinthians",13],["Galatians",6],["Ephesians",6],["Philippians",4],["Colossians",4],["1 Thessalonians",5],["2 Thessalonians",3],["1 Timothy",6],["2 Timothy",4],["Titus",3],["Philemon",1],["Hebrews",13],["James",5],["1 Peter",5],["2 Peter",3],["1 John",5],["2 John",1],["3 John",1],["Jude",1],["Revelation",22]];
(() => { // Bible in a year: every chapter, in order, over 365 days
  const all = BOOKCH.flatMap(([b, n]) => Array.from({ length: n }, (_, i) => `${b} ${i + 1}`)); const days = 365, stops = [];
  for (let d = 0; d < days; d++) { const a = Math.round(d * all.length / days), z = Math.round((d + 1) * all.length / days); const ch = all.slice(a, z); if (!ch.length) continue;
    const f = ch[0], l = ch[ch.length - 1], fb = f.replace(/ \d+$/, ''), lb = l.replace(/ \d+$/, '');
    const label = ch.length === 1 ? f : fb === lb ? `${f}–${l.split(' ').pop()}` : `${f} – ${l}`; stops.push([null, f, label, ch]); }
  ALLPLANS.unshift({ id: 'year', n: 'The whole Bible in a year', ref: 'Genesis – Revelation', intro: 'Every chapter of the Bible, in order, in 365 days — about three chapters (15 minutes) a day. Days tick off automatically when you read them in the reader.', stops });
})();

/* ---------- Scripture memory (spaced repetition) ---------- */
if (!MY.mem || typeof MY.mem !== 'object') MY.mem = {};
const BOXDAYS = [0, 1, 2, 4, 8, 16, 32, 64];
const firstLetters = t => t.replace(/([A-Za-zÀ-ɏ])[A-Za-zÀ-ɏ'’]*/g, '$1');
async function memText(ref) { const m = MY.mem[ref]; if (m?.t) return m.t; let t = MY.verses[ref]?.t || ''; if (!t) { try { const v = await bibleText(ref); t = v.verses.map(x => x.t).join(' ') || v.text; } catch { try { t = await glossVerse(ref); } catch {} } } if (m && t) { m.t = t; saveMy(); } return t; }
function addMemory(ref, t) { if (!MY.mem[ref]) { MY.mem[ref] = { box: 0, due: Date.now(), t: t || '', d: Date.now() }; saveMy(); toast('Added to Scripture memory'); } else toast('Already in your memory verses'); }
function viewMemory() {
  setNav('library'); document.title = 'Scripture memory — Just One More Lord';
  const refs = Object.keys(MY.mem), due = refs.filter(r => MY.mem[r].due <= Date.now());
  const saved = Object.keys(MY.verses).filter(r => !MY.mem[r]);
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">“I have hidden your word in my heart” · Psalm 119:11</p><h1>Scripture memory</h1><p>Learn verses by heart with short daily practice. Verses you know well come back less often; ones you find hard come back sooner.</p></div></div>
    <div class="statrow"><div><b>${due.length}</b><span>to practise today</span></div><div><b>${refs.length}</b><span>memory verses</span></div><div><b>${refs.filter(r => MY.mem[r].box >= 5).length}</b><span>learned</span></div></div>
    <div class="linkrow" style="margin:16px 0">${due.length ? '<button class="btn" id="mpr">Start practice</button>' : '<span class="notice">All caught up — well done! Come back tomorrow.</span>'}<a class="btn ghost sm" id="mcal" download="memory-reminder.ics">Daily reminder</a></div>
    <div class="filters"><label class="sr" for="madd">Add a verse</label><input id="madd" type="text" placeholder="Add a verse, e.g. John 3:16 or Psalm 23:1" style="flex:1;max-width:420px"><button class="btn sm" id="maddb">Add</button></div>
    ${['John 3:16', 'Psalms 23:1', 'Philippians 4:13', 'Proverbs 3:5', 'Romans 8:28', 'Joshua 1:9', 'Isaiah 40:31', 'Matthew 11:28'].filter(r => !MY.mem[r]).length ? `<p class="small muted">Popular: ${['John 3:16', 'Psalms 23:1', 'Philippians 4:13', 'Proverbs 3:5', 'Romans 8:28', 'Joshua 1:9', 'Isaiah 40:31', 'Matthew 11:28'].filter(r => !MY.mem[r]).map(r => `<button class="inl" data-madd="${r}">${r}</button>`).join(' · ')}</p>` : ''}
    ${saved.length ? `<p class="small muted">From your saved verses: ${saved.slice(0, 12).map(r => `<button class="inl" data-madd="${esc(r)}">${esc(r)}</button>`).join(' · ')}</p>` : ''}
    <h2 class="libh">My memory verses</h2>${refs.length ? `<div class="rlist">${refs.sort((a, b) => MY.mem[a].due - MY.mem[b].due).map(r => `<div class="ritem"><div><b>${esc(r)}</b><span>${MY.mem[r].box >= 5 ? 'Learned ✓' : 'Level ' + MY.mem[r].box + ' of 5'} · next ${MY.mem[r].due <= Date.now() ? 'today' : new Date(MY.mem[r].due).toLocaleDateString()}</span></div><button class="btn ghost sm" data-mdel="${esc(r)}">Remove</button></div>`).join('')}</div>` : '<p class="empty">Add your first verse above.</p>'}</div></section>`;
  const add = async r => { await loadConc(); const p = parseRef(r); if (!p) { toast('Type a reference like John 3:16'); return; } const ref = `${p.book.name} ${p.ch}:${p.v1}${p.v2 !== p.v1 && p.v2 < 999 ? '-' + p.v2 : ''}`; addMemory(ref); await memText(ref); viewMemory(); };
  $('#maddb').onclick = () => add($('#madd').value); $('#madd').onkeydown = e => { if (e.key === 'Enter') add(e.target.value); };
  main.querySelector('.wrap').addEventListener('click', e => { const a = e.target.closest('[data-madd]'); if (a) add(a.dataset.madd); const d = e.target.closest('[data-mdel]'); if (d) { delete MY.mem[d.dataset.mdel]; saveMy(); viewMemory(); } });
  $('#mpr')?.addEventListener('click', () => practise(due));
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Just One More Lord//EN', 'BEGIN:VEVENT', 'UID:memory-' + Date.now() + '@justonemorelord', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z', 'DTSTART:' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + 'T071500', 'DURATION:PT5M', 'RRULE:FREQ=DAILY', 'SUMMARY:Scripture memory practice', 'URL:' + SITE + '#memory', 'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', 'DESCRIPTION:Practise your memory verses', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  $('#mcal').href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
}
async function practise(list) {
  let i = 0, ok = 0; list = shuffle(list);
  const step = async () => { if (i >= list.length) { main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">Practice complete</p><h1>${ok} of ${list.length} remembered</h1><p class="lead">Every verse you practise is going deeper into your heart.</p><div class="linkrow"><button class="btn" data-go="memory">Back to memory verses</button></div></div></section>`; track(); return; }
    const ref = list[i], t = await memText(ref), words = t.split(/\s+/); let mode = 0;
    const draw = () => { const shown = mode === 0 ? `<p class="mhint">${esc(firstLetters(t))}</p><p class="small muted">First letters only — say the verse aloud, then reveal.</p>` : mode === 1 ? `<p class="mtext">${words.map((w, k) => k % 3 === 1 ? `<button class="blank" data-w="${esc(w)}">${'_'.repeat(Math.max(3, w.replace(/\W/g, '').length))}</button>` : esc(w)).join(' ')}</p><p class="small muted">Tap a blank to check it.</p>` : `<p class="mtext full">${esc(t)}</p>`;
      main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">Verse ${i + 1} of ${list.length}</p><h1 class="mref">${esc(ref)}</h1>${shown}
        <div class="linkrow">${mode < 2 ? `<button class="btn ghost" id="mnext">${mode === 0 ? 'Fill in the blanks' : 'Show the whole verse'}</button>` : `<button class="btn" id="mgood">✓ I knew it</button><button class="btn ghost" id="mbad">Not yet</button>`}</div></div></section>`;
      $('#mnext')?.addEventListener('click', () => { mode++; draw(); });
      main.querySelectorAll('.blank').forEach(b => b.onclick = () => { b.textContent = b.dataset.w; b.classList.add('on'); });
      $('#mgood')?.addEventListener('click', () => grade(true)); $('#mbad')?.addEventListener('click', () => grade(false)); };
    const grade = good => { const m = MY.mem[ref]; if (good) { ok++; m.box = Math.min(7, m.box + 1); } else m.box = Math.max(0, m.box - 2); m.due = Date.now() + (good ? BOXDAYS[m.box] * 864e5 : 6e5); saveMy(); i++; step(); };
    draw(); };
  step();
}

/* ---------- devotionals by place (written for this app) ---------- */
const DEVOS = {
  bethlehem: ['Small places, great purposes', 'Micah 5:2', 'Bethlehem was "little among the clans of Judah" — a village, not a capital. Yet God chose it for the birth of David and of Jesus. God often works through what the world overlooks. Your street, your job and your season may feel small, but nothing given to God is insignificant.', 'Lord, help me to be faithful in the small place where you have put me today.'],
  nazareth: ['Can anything good come from Nazareth?', 'John 1:46', 'Nathanael doubted that anything good could come from Nazareth. Philip did not argue; he said, "Come and see." People\'s opinions about where we are from do not define us. Jesus grew up in an ordinary town and was not ashamed of it — and he is not ashamed of us.', 'Jesus, thank you that my past and my background do not limit what you can do in me.'],
  capernaum: ['Jesus at home among us', 'Mark 2:1-5', 'Capernaum became Jesus\' home town. In a crowded house there, four friends dug through a roof to bring a paralysed man to him. Jesus saw their faith. Who could you carry to Jesus today — in prayer, in kindness, or by inviting them to come and see?', 'Lord, show me someone I can bring to you, and give me the courage of those four friends.'],
  'sea-of-galilee': ['Peace in the storm', 'Mark 4:39', 'The disciples were experienced fishermen, yet this storm terrified them. Jesus was asleep in the same boat. He spoke, and the wind and waves obeyed. The storm was real, but so was his presence. Whatever is raging around you, Jesus is in the boat with you.', 'Jesus, speak peace over my storm, and teach me to trust you while I wait.'],
  jericho: ['Walls that fall', 'Joshua 6:20', 'Jericho\'s walls looked impossible. God\'s plan — marching, waiting, shouting — looked foolish. But it was faith in God\'s word, not their strength, that brought them down (Hebrews 11:30). Centuries later, in the same town, Jesus called Zacchaeus down from a tree and the walls around a lonely heart fell too.', 'Father, I bring you the walls I cannot move. Thank you that the battle is yours; I trust your word and watch you work.'],
  'mount-sinai': ['God speaks', 'Exodus 20:2', 'Before God gave a single commandment at Sinai, he reminded Israel who he was: the God who brought them out of slavery. His commands came after his rescue, not before it. We do not obey in order to be loved; we obey because we already are.', 'Lord, thank you for rescuing me. Help me to live as someone who is free and loved.'],
  'valley-of-elah': ['The battle belongs to the Lord', '1 Samuel 17:47', 'An army froze in fear while a shepherd boy remembered what God had already done — the lion, the bear. David\'s courage came from memory. Remembering God\'s past faithfulness is how we face today\'s giants.', 'God, remind me of every time you have helped me, so I can face what is in front of me with courage.'],
  gethsemane: ['Not my will, but yours', 'Luke 22:42', 'In the olive grove Jesus was honest about his anguish and asked if there was another way. Then he surrendered: "Not my will, but yours." Prayer is not pretending to be strong; it is bringing our real feelings to the Father and trusting him with the outcome.', 'Father, here is what I really feel. I trust you with what happens next.'],
  golgotha: ['It is finished', 'John 19:30', 'At Golgotha Jesus cried, "It is finished." Not "I am finished" — but the work is complete. Every sin, every debt, every barrier between us and God was dealt with at the cross. There is nothing left for us to add, only to receive with thanks.', 'Jesus, thank you that what you did on the cross is complete. I receive it with all my heart.'],
  jerusalem: ['He is not here — he is risen', 'Luke 24:6', 'Jerusalem saw Jesus\' trial, death and burial — and then an empty tomb. The city of his suffering became the city of his victory and the birthplace of the church at Pentecost. The place of your deepest loss can become the place where God\'s power is most seen.', 'Risen Lord, bring resurrection life into the places in me that feel dead.'],
  bethany: ['Jesus wept', 'John 11:35', 'At Bethany Jesus knew he was about to raise Lazarus, yet he wept with Mary and Martha. He does not rush past our grief. The Lord of life stands beside us in sorrow, sharing our tears, before he speaks the word that changes everything.', 'Lord, thank you that you understand my sorrow. Stay close to me and bring life.'],
  malta: ['Safe through the shipwreck', 'Acts 27:44', 'God had promised Paul that no life would be lost — and still the ship broke apart. Some swam, some clung to planks, but all reached Malta safely. God\'s promises do not always mean an easy journey, but they do mean a sure arrival.', 'Lord, when my plans break apart, help me hold on to your promise and to whatever plank you give me.'],
  philippi: ['Songs at midnight', 'Acts 16:25', 'Beaten and locked in stocks, Paul and Silas prayed and sang at midnight — and the other prisoners listened. Their worship in the dark led a whole family to faith. Someone is listening to how you respond to your hardest moments.', 'Jesus, put a song in my heart even at midnight, and let others see you in me.']
};
function addDevotional(id) {
  const d = DEVOS[id]; const host = $('#s-ov'); if (!d || !host || $('#devo')) return;
  host.insertAdjacentHTML('afterend', `<section class="sec" id="devo"><div class="wrap"><div class="devo"><p class="kicker">Devotional · ${esc(byId[id]?.n || '')}</p><h2>${esc(d[0])}</h2><p class="pvref" style="font-size:16px"><button class="vref" data-verse="${esc(d[1])}">${esc(d[1])}</button></p><p class="lead">${esc(d[2])}</p><p class="devopray"><b>Pray:</b> ${esc(d[3])}</p>
    <div class="linkrow"><button class="btn ghost sm" id="devosh">${ICON.share} Share</button><button class="btn ghost sm" data-go="devotionals">All devotionals</button></div></div></div></section>`);
  $('#devosh').onclick = () => shareIt({ title: d[0], text: `${d[0]} — ${d[2].slice(0, 160)}… (${d[1]})`, hash: 'place-' + id });
}
function viewDevotionals() {
  setNav(''); document.title = 'Devotionals — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">Short reflections</p><h1>Devotionals from the Bible lands</h1><p>A short reflection, a verse and a prayer from the places where it happened.</p></div></div>
    <div class="kgrid">${Object.entries(DEVOS).map(([id, d]) => `<article class="kcard devocard"><p class="kicker">${esc(byId[id]?.n || id)}</p><h3>${esc(d[0])}</h3><p>${esc(d[2])}</p><p class="devopray"><b>Pray:</b> ${esc(d[3])}</p><div class="linkrow"><button class="btn ghost sm" data-verse="${esc(d[1])}">${esc(d[1])}</button><button class="btn ghost sm" data-go="place-${id}">Visit ${esc(byId[id]?.n || '')}</button></div></article>`).join('')}</div></div></section>`;
}

/* ---------- feasts and holy days (Hebrew dates computed by the device's own calendar) ---------- */
function easter(y) { const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1; return new Date(y, mo - 1, da); }
function hebrewDays(from, to) { let fmt; try { fmt = new Intl.DateTimeFormat('en-u-ca-hebrew', { day: 'numeric', month: 'long' }); } catch { return []; } const out = [];
  for (let d = new Date(from); d <= to; d.setDate(d.getDate() + 1)) { const p = fmt.formatToParts(d); out.push({ date: new Date(d), m: p.find(x => x.type === 'month')?.value || '', day: +(p.find(x => x.type === 'day')?.value || 0) }); } return out; }
const FEASTS = [['Purim', ['Adar', 'Adar II'], 14, 'Esther 9:21-22', 'susa', 'Celebrates the deliverance of the Jewish people in Persia through Queen Esther.'], ['Passover (Pesach)', ['Nisan'], 15, 'Exodus 12:14', 'rameses', 'Remembers the Exodus from Egypt. Jesus\' Last Supper was a Passover meal.'], ['Pentecost (Shavuot)', ['Sivan'], 6, 'Acts 2:1', 'jerusalem', 'Harvest feast fifty days after Passover; the day the Holy Spirit was given.'], ['Feast of Trumpets (Rosh Hashanah)', ['Tishri'], 1, 'Leviticus 23:24', 'jerusalem', 'The Jewish New Year, announced with trumpet blasts.'], ['Day of Atonement (Yom Kippur)', ['Tishri'], 10, 'Leviticus 16:30', 'temple-mount', 'The holiest day: fasting, repentance and atonement.'], ['Feast of Tabernacles (Sukkot)', ['Tishri'], 15, 'John 7:37', 'jerusalem', 'Living in shelters to remember the wilderness; Jesus taught at this feast.'], ['Feast of Dedication (Hanukkah)', ['Kislev'], 25, 'John 10:22-23', 'temple-mount', 'Remembers the rededication of the Temple; Jesus was in Jerusalem at this feast.']];
function viewFeasts() {
  setNav('timeline'); document.title = 'Feasts and holy days — Just One More Lord';
  const now = new Date(); now.setHours(0, 0, 0, 0); const end = new Date(now); end.setFullYear(end.getFullYear() + 1); const list = [];
  for (const h of hebrewDays(now, end)) for (const f of FEASTS) if (f[1].includes(h.m) && h.day === f[2]) list.push({ date: h.date, n: f[0], ref: f[3], pl: f[4], d: f[5], heb: true });
  for (const y of [now.getFullYear(), now.getFullYear() + 1]) { const e = easter(y); const add = (n, off, ref, pl, d) => { const x = new Date(e); x.setDate(x.getDate() + off); list.push({ date: x, n, ref, pl, d }); };
    add('Palm Sunday', -7, 'John 12:13', 'mount-of-olives', 'Jesus rides into Jerusalem.'); add('Good Friday', -2, 'Luke 23:33', 'golgotha', 'The crucifixion of Jesus.'); add('Easter Sunday', 0, 'Luke 24:6', 'jerusalem', 'The resurrection of Jesus.'); add('Ascension Day', 39, 'Acts 1:9', 'mount-of-olives', 'Jesus ascends to heaven.'); add('Pentecost Sunday', 49, 'Acts 2:4', 'jerusalem', 'The church celebrates the coming of the Holy Spirit.');
    list.push({ date: new Date(y, 11, 25), n: 'Christmas', ref: 'Luke 2:11', pl: 'bethlehem', d: 'The birth of Jesus.' }); }
  const items = list.filter(x => x.date >= now && x.date <= end).sort((a, b) => a.date - b.date);
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">The year ahead</p><h1>Feasts and holy days</h1><p>The biblical feasts and the main Christian holy days for the next twelve months, with their Bible readings and places. Jewish feasts begin at sunset the evening before the date shown.</p></div><div class="linkrow"><button class="btn ghost sm" data-go="timeline">Timeline</button></div></div>
    ${items.length ? `<div class="rlist">${items.map(x => `<div class="ritem feast${x.heb ? ' hebfeast' : ''}"><div><b>${esc(x.n)}</b><span>${x.date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · ${esc(x.d)}</span><span class="linkrow" style="margin-top:6px"><button class="btn ghost sm" data-verse="${esc(x.ref)}">${esc(x.ref)}</button>${byId[x.pl] ? `<button class="btn ghost sm" data-go="place-${x.pl}">${esc(byId[x.pl].n)}</button>` : ''}</span></div><span class="tag">${Math.round((x.date - now) / 864e5) === 0 ? 'Today' : 'in ' + Math.round((x.date - now) / 864e5) + ' days'}</span></div>`).join('')}</div>` : '<p class="empty">This device cannot calculate the Hebrew calendar.</p>'}
    <p class="small muted">Hebrew dates are calculated by your device's built-in Hebrew calendar. Some traditions keep feasts on different days (for example, Orthodox Easter).</p></div></section>`;
}

/* ======================================================================================
   ACCOUNTS: sign up / sign in, profile and cloud sync (Supabase, free tier). Switched on by js/config.js → supabase.
   Also: privacy-friendly visitor counts (Cloudflare), donate button, WhatsApp channel.
   ====================================================================================== */
const SB = CFG.supabase || {}; const sbOn = () => !!(SB.url && SB.anonKey);
const AUTH = (() => { try { return JSON.parse(localStorage.getItem('jom:auth') || 'null'); } catch { return null; } })() || {};
const saveAuth = () => { try { localStorage.setItem('jom:auth', JSON.stringify(AUTH)); } catch {} };
async function sbFetch(path, opts = {}, auth = true) {
  if (auth && AUTH.exp && Date.now() > AUTH.exp - 60000) await sbRefresh();
  const r = await fetch(SB.url.replace(/\/$/, '') + path, { ...opts, headers: { apikey: SB.anonKey, 'Content-Type': 'application/json', ...(auth && AUTH.access ? { Authorization: 'Bearer ' + AUTH.access } : {}), ...(opts.headers || {}) } });
  const txt = await r.text(); let j = null; try { j = txt ? JSON.parse(txt) : null; } catch {}
  if (!r.ok) { const e = new Error(j?.msg || j?.error_description || j?.message || j?.error || 'Request failed (' + r.status + ')'); e.status = r.status; throw e; } return j;
}
function setSession(j) { if (!j?.access_token) return false; Object.assign(AUTH, { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000, user: j.user || AUTH.user }); saveAuth(); return true; }
async function sbRefresh() { if (!AUTH.refresh) return; try { setSession(await sbFetch('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: AUTH.refresh }) }, false)); } catch { signOutLocal(); } }
function signOutLocal() { for (const k of Object.keys(AUTH)) delete AUTH[k]; saveAuth(); }
const signedIn = () => !!(AUTH.access && AUTH.user);
function handleAuthRedirect() { // magic-link / confirmation / Google sign-in come back as #access_token=...
  const h = location.hash.slice(1); if (!/access_token=/.test(h) && !/error_description=/.test(h)) return false;
  const q = new URLSearchParams(h); if (q.get('error_description')) { history.replaceState(null, '', location.pathname + '#profile'); setTimeout(() => toast(q.get('error_description')), 500); return true; }
  setSession({ access_token: q.get('access_token'), refresh_token: q.get('refresh_token'), expires_in: +q.get('expires_in') || 3600 });
  history.replaceState(null, '', location.pathname + '#home');
  sbFetch('/auth/v1/user').then(u => { AUTH.user = u; saveAuth(); document.documentElement.classList.remove('gated'); render(); pullProfile().then(() => { toast('Welcome! You are signed in 🎉'); $('#meBtn')?.remove(); profileBtn(); msgBtn(); msgPoll(); }); }).catch(() => {});
  return true;
}
/* sync: the whole library (MY) is stored in your own profile row, merged with what is on this phone */
const SYNC_KEYS = ['places', 'verses', 'notes', 'hl', 'plans', 'quiz', 'friends', 'days', 'readCh', 'visited', 'strongs', 'badges', 'mem', 'hlAt', 'sent'];
function mergeMy(remote) { if (!remote || typeof remote !== 'object') return;
  for (const k of SYNC_KEYS) if (remote[k] && typeof remote[k] === 'object') { MY[k] = MY[k] || {}; for (const [kk, v] of Object.entries(remote[k])) {
    if (k === 'plans') { const a = MY.plans[kk]?.done || [], b = v?.done || []; MY.plans[kk] = { ...(MY.plans[kk] || v), done: [...new Set([...a, ...b])] }; }
    else if (!(kk in MY[k])) MY[k][kk] = v; else if (v && typeof v === 'object' && (v.d || 0) > (MY[k][kk]?.d || 0)) MY[k][kk] = v; } }
  if (Array.isArray(remote.prayers)) MY.prayers = [...(MY.prayers || []), ...remote.prayers.filter(p => !(MY.prayers || []).some(x => x.id === p.id))];
  ['name', 'quizPerfect', 'last', 'lastV'].forEach(k => { if (remote[k] && !MY[k]) MY[k] = remote[k]; });
  if (Array.isArray(remote.recent)) MY.recent = [...new Set([...(MY.recent || []), ...remote.recent])].slice(0, 12);
  try { localStorage.setItem('jom:my', JSON.stringify(MY)); } catch {} }
async function pullProfile() { if (!sbOn() || !signedIn()) return null; try { const rows = await sbFetch(`/rest/v1/profiles?id=eq.${AUTH.user.id}&select=*`); const r = rows?.[0]; if (r) { AUTH.profile = { terms: r.terms_at || AUTH.profile?.terms || (AUTH.user?.user_metadata?.terms ? 'meta' : null), suspended: !!r.suspended, name: r.name, church: r.church, country: r.country || AUTH.profile?.country || AUTH.user?.user_metadata?.country || null, bio: r.bio, public: r.is_public, avatar: r.avatar_url || null, code: r.friend_code || null, online: r.show_online !== false, focus: r.prayer_focus || '', shareNotes: !!r.share_notes }; $('#meBtn')?.remove(); profileBtn(); saveAuth(); mergeMy(r.data); } await pushProfile(); setTimeout(askCountry, 2500); return r; } catch (e) { console.warn(e); return null; } }
let pushT = null, pushing = false;
async function pushProfile() { if (!sbOn() || !signedIn() || pushing) return; pushing = true;
  try { const pr = AUTH.profile || {}; await sbFetch('/rest/v1/profiles', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ id: AUTH.user.id, name: pr.name || MY.name || null, church: pr.church || null, country: pr.country || null, bio: pr.bio || null, is_public: pr.public !== false, data: MY, updated_at: new Date().toISOString() }) }); AUTH.synced = Date.now(); saveAuth(); }
  catch (e) { console.warn('sync', e.message); } finally { pushing = false; } }
const _saveMy = saveMy;
saveMy = () => { _saveMy(); if (sbOn() && signedIn()) { clearTimeout(pushT); pushT = setTimeout(pushProfile, 4000); } };
function profileBtn() { const t = $('.tools'); if (!t || $('#meBtn')) return; const n = (AUTH.profile?.name || MY.name || '').trim();
  t.insertAdjacentHTML('afterbegin', `<button class="tbtn me" id="meBtn" data-go="profile" title="My profile" aria-label="My profile">${AUTH.profile?.avatar ? `<img class="meimg" src="${esc(AUTH.profile.avatar)}" alt="">` : n ? esc(n[0].toUpperCase()) : '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>'}</button>`); }
/* ---------- country (compulsory): picker for sign-up, profile and a one-time prompt for members without one ---------- */
const COUNTRY_CODES = 'ZA AF AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG BF BI CV KH CM CA CF TD CL CN CO KM CG CD CR CI HR CU CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HK HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KI KW KG LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MH MR MU MX FM MD MC MN ME MA MZ MM NA NR NP NL NZ NI NE NG KP MK NO OM PK PW PS PA PG PY PE PH PL PT PR QA RO RU RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SB SO KR SS ES LK SD SR SE CH SY TW TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VA VE VN YE ZM ZW'.split(' ');
const COUNTRIES = (() => { let dn; try { dn = new Intl.DisplayNames(['en'], { type: 'region' }); } catch {} const n = c => (dn && dn.of(c)) || c;
  const [za, ...rest] = COUNTRY_CODES; return [n(za), ...rest.map(n).sort((a, b) => a.localeCompare(b))]; })();
function countrySelect(id, cur = '') { const list = cur && !COUNTRIES.includes(cur) ? [cur, ...COUNTRIES] : COUNTRIES;
  return `<select id="${id}" required autocomplete="country-name"><option value="">Choose your country…</option>${list.map(c => `<option${c === cur ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>`; }
async function askCountry() {
  if (signedIn() && sbOn() && !termsOk() && !dlg.open && !document.documentElement.classList.contains('gated')) {
    const b = openDlg(`<p class="kicker">Updated</p><h2>Our community rules</h2><p class="muted">Friends, profiles and messages are for encouraging one another. Please agree to keep using them.</p>${termsBox()}<div class="linkrow"><button class="btn" id="tacc2">I agree</button></div>`, 'Community rules');
    $('#tacc2', b).onclick = async () => { await acceptTerms(); dlg.close(); toast('Thank you 🙏'); setTimeout(askCountry, 600); }; return; }
  if (!signedIn() || (AUTH.profile || {}).country || dlg.open || document.documentElement.classList.contains('gated')) return;
  const meta = AUTH.user?.user_metadata?.country; if (meta) { AUTH.profile = { ...AUTH.profile, country: meta }; saveAuth(); pushProfile(); return; }
  const b = openDlg(`<p class="kicker">One more thing</p><h2>Which country are you in?</h2><p class="muted">This helps friends find you and shows on your profile.</p>
    <form id="ctyf" class="authform"><label>Country${countrySelect('ctys')}</label><button class="btn" type="submit">Save</button></form>`, 'Your country');
  $('#ctyf', b).onsubmit = async e => { e.preventDefault(); const c = $('#ctys', b).value; if (!c) return; AUTH.profile = { ...AUTH.profile, country: c }; saveAuth(); try { await pushProfile(); } catch {} if (dlg.open) dlg.close(); toast('Thank you! 🌍'); };
  dlg.addEventListener('close', () => { if (!(AUTH.profile || {}).country) setTimeout(askCountry, 60000); }, { once: true });
}

function viewProfile(gate) {
  setNav(''); document.title = gate ? 'Welcome — Just One More Lord' : 'My profile — Just One More Lord';
  if (!sbOn()) { main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">Accounts</p><h1>Profiles are almost ready</h1><p class="lead">Sign-up needs the site owner to connect a free Supabase account (see <code>SETUP.md</code>). Until then, everything you save is kept on this phone — use <button class="inl" data-go="library">My library</button> → Download backup to move it.</p></div></section>`; return; }
  if (!signedIn()) {
    let mode = gate ? 'up' : 'in';
    const draw = () => { main.innerHTML = `<section class="band${gate ? ' gateband' : ''}"><div class="wrap quizwrap">${gate ? `<div class="gatehead"><img src="img/logo-gate.webp" alt="Just One More Lord" width="240" height="302"><p class="kicker">Free · grace-based · no ads</p><h1>Welcome to <span class="neon-txt">Just One More Lord</span></h1>
        <p class="lead">${mode === 'in' ? 'Welcome back! Sign in to continue.' : 'Create your free account to open the app. It takes 30 seconds.'}</p>
        <ul class="gatelist"><li>📖 The Bible with listening, notes and Hebrew &amp; Greek</li><li>✝ The gospel of grace and who you are in Christ</li><li>🗺 Maps, photos and discoveries from the Bible lands</li><li>🤝 Friends, prayer and church family</li></ul>${storyCard()}</div>` : `<p class="kicker">Free account</p><h1>${mode === 'in' ? 'Sign in' : 'Create your profile'}</h1><p class="lead">Keep your saved places, verses, notes, prayers, plans, streaks and badges safe — and on every device you use.</p>`}
      <form class="authform" id="af"><label>Email<input type="email" id="ae" required autocomplete="email"></label><label>Password<input type="password" id="ap" required minlength="8" autocomplete="${mode === 'in' ? 'current-password' : 'new-password'}" placeholder="At least 8 characters"></label>
      ${mode === 'up' ? `<label>Your name<input type="text" id="an" maxlength="40" autocomplete="given-name"></label><label>Country${countrySelect('acty')}</label>${termsBox()}<label class="tog"><input type="checkbox" id="aterms" required> I agree to the <a href="terms.html" target="_blank">terms of use</a> and <a href="privacy.html" target="_blank">privacy policy</a></label>` : ''}<button class="btn" type="submit">${mode === 'in' ? 'Sign in' : 'Create account'}</button><p class="small" id="amsg" aria-live="polite"></p></form>
      ${SB.google ? '<button class="btn ghost" id="agoogle">Continue with Google</button>' : ''}
      <p class="small">${mode === 'in' ? 'New here? <button class="inl" id="asw">Create a free account</button>' : 'Already have an account? <button class="inl" id="asw">Sign in</button>'} · <button class="inl" id="amagic">Email me a sign-in link</button></p>
      <p class="small muted">Your data is never sold. <a href="terms.html" target="_blank">Terms of use</a> · <a href="privacy.html" target="_blank">Privacy policy</a></p>
      ${gate ? '<div class="panel helpcta" style="margin-top:18px"><b>🙏 Need help or prayer right now?</b><span>You can send us a private message without an account.</span><button class="btn sm" data-go="help">Message us</button></div>' : ''}</div></section>`;
      $('#asw').onclick = () => { mode = mode === 'in' ? 'up' : 'in'; draw(); };
      const msg = (t, bad) => { const m = $('#amsg'); m.textContent = t; m.className = 'small ' + (bad ? 'warnt' : 'okt'); };
      $('#af').onsubmit = async e => { e.preventDefault(); const email = $('#ae').value.trim(), password = $('#ap').value; if (mode === 'up' && !$('#acty')?.value) { msg('Please choose your country.', true); $('#acty')?.focus(); return; } if (mode === 'up' && !$('#aterms')?.checked) { msg('Please agree to the terms of use to create your account.', true); return; } msg('Please wait…');
        try { if (mode === 'up') { const j = await sbFetch('/auth/v1/signup?redirect_to=' + encodeURIComponent(SITE), { method: 'POST', body: JSON.stringify({ email, password, data: { name: $('#an')?.value.trim() || '', country: $('#acty')?.value || '', terms: TERMS_V } }) }, false);
            if (!setSession(j)) { msg('Check your email and tap the confirmation link to finish creating your account.'); return; } MY.name = MY.name || $('#an')?.value.trim(); AUTH.profile = { name: MY.name, country: $('#acty')?.value || '', terms: new Date().toISOString() }; rpc('accept_terms').catch(() => {}); }
          else setSession(await sbFetch('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email, password }) }, false));
          await pullProfile(); toast('Welcome!'); $('#meBtn')?.remove(); profileBtn(); afterAuth(gate); }
        catch (er) { msg(/invalid login/i.test(er.message) ? 'Wrong email or password.' : er.message, true); } };
      $('#amagic').onclick = async () => { const email = $('#ae').value.trim(); if (!email) { msg('Type your email first.', true); return; }
        try { await sbFetch('/auth/v1/otp?redirect_to=' + encodeURIComponent(SITE), { method: 'POST', body: JSON.stringify({ email, create_user: true, options: { email_redirect_to: SITE } }) }, false); msg('Check your email for a sign-in link.'); } catch (er) { msg(er.message, true); } };
      $('#agoogle')?.addEventListener('click', () => { location.href = `${SB.url.replace(/\/$/, '')}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(SITE)}`; }); };
    draw(); return;
  }
  const pr = AUTH.profile || {}; const u = AUTH.user || {}; const nm = pr.name || MY.name || 'My profile';
  const yr = String(new Date().getFullYear()), daysYr = Object.keys(MY.days || {}).filter(k => k.startsWith(yr)).length;
  const got = BADGES.filter(b => MY.badges[b[0]]).sort((a, b) => MY.badges[b[0]] - MY.badges[a[0]]), sent = Object.keys(MY.sent || {}).length;
  let tab = 'activity'; try { tab = sessionStorage.getItem('jom:ptab') || 'activity'; } catch {}
  const svg = p => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${p}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const IC = { give: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z', qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2h-2zM14 18h2v2h-2zM18 18h2v2h-2z', gear: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM19.4 13.5l1.6 1.2-2 3.4-1.9-.7a7 7 0 0 1-1.7 1l-.3 2h-4l-.3-2a7 7 0 0 1-1.7-1l-1.9.7-2-3.4 1.6-1.2a7 7 0 0 1 0-3L3 9.3l2-3.4 1.9.7a7 7 0 0 1 1.7-1l.3-2h4l.3 2a7 7 0 0 1 1.7 1l1.9-.7 2 3.4-1.6 1.2a7 7 0 0 1 0 3z', menu: 'M4 7h16M4 12h16M4 17h16', bolt: 'M13 2L5 14h6l-1 8 8-12h-6z', send: 'M21 3L10 14M21 3l-7 18-4-7-7-4z', hl: 'M4 20h6M14 4l6 6-9 9H5v-6z', note: 'M5 4h10l4 4v12H5zM14 4v5h5M8 13h8M8 17h5', plan: 'M4 5h16v15H4zM8 3v4M16 3v4M8 12l2.5 2.5L16 10', star: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9 6.8 19.6l1-5.8L3.5 9.7l5.9-.9z', pray: 'M12 3v8M8 21l4-10 4 10M6 14h12', medal: 'M8 3l4 6 4-6M12 21a6 6 0 1 0 0-12 6 6 0 0 0 0 12z' };
  main.innerHTML = `<section class="band pfband"><div class="wrap">
    <div class="pfhead"><div class="pfwho"><h1 class="pfname">${esc(nm)}</h1>${pr.church ? `<p class="pfchurch">${esc(pr.church)}</p>` : ''}${pr.country ? `<p class="small muted">${esc(pr.country)}</p>` : ''}</div>
      <button class="pfav" data-ptab="profile" aria-label="Edit my profile and photo">${avatarHTML(pr.avatar, nm, 84)}</button></div>
    <div class="pfbar"><button class="pfgive" id="pgive">${svg(IC.give)}<span>Give</span></button>
      <div class="pfpill"><button id="pqr" aria-label="My QR code">${svg(IC.qr)}</button><button data-go="settings" aria-label="Settings">${svg(IC.gear)}</button><button id="pmenu" aria-label="Menu">${svg(IC.menu)}</button></div></div>
    <div class="pftabs" role="tablist">${[['activity', 'Activity'], ['saved', 'Saved'], ['profile', 'Profile']].map(([k, l]) => `<button role="tab" data-ptab="${k}" aria-selected="${tab === k}">${l}</button>`).join('')}</div>

    <div class="pfpane" data-pane="activity"${tab === 'activity' ? '' : ' hidden'}>
      <div class="pfstats"><button class="pfstat" data-go="progress"><span>App streak</span><b>${streak()} <i class="pfbolt">${svg(IC.bolt)}</i></b><small>Best: ${bestStreak()}</small></button>
        <button class="pfstat" data-go="wrapped"><span>Days in the app this year</span><b>${daysYr}</b></button></div>
      <button class="pfstat pfwide" data-go="messages"><div><b>${sent}</b><span>Encouragements sent</span></div><i class="pfsend">${svg(IC.send)}</i></button>
      <button class="pfstat pfbadges" data-go="progress"><div class="pfbrow"><b class="pfbh">Badges</b><span class="pfbn">${got.length} ›</span></div>
        <div class="pfmedals">${got.length ? got.slice(0, 6).map(([id, ic, n]) => `<span class="pfmedal" title="${esc(n)}">${ic}</span>`).join('') : '<span class="small muted">Read, save and share to earn your first badge.</span>'}</div></button>
      <div class="pfchips" role="tablist" aria-label="Show">${[['all', 'All', ''], ['hl', 'Highlights', IC.hl], ['note', 'Notes', IC.note], ['plan', 'Plans', IC.plan], ['verse', 'Saved', IC.star], ['prayer', 'Prayers', IC.pray], ['badge', 'Badges', IC.medal]].map(([k, l, p], i) => `<button class="pfchip" data-pf="${k}" aria-pressed="${!i}">${p ? svg(p) : ''}<span>${l}</span></button>`).join('')}</div>
      <div id="pffeed"></div></div>

    <div class="pfpane" data-pane="saved"${tab === 'saved' ? '' : ' hidden'}><div id="pfsaved"></div></div>

    <div class="pfpane" data-pane="profile"${tab === 'profile' ? '' : ' hidden'}>
    <div class="sh"><div><p class="kicker">Signed in as ${esc(u.email || '')}</p><p>Your library is saved to your account and syncs to every device where you sign in.</p></div></div>
    <div class="commgrid"><form class="panel authform" id="pf"><h2>Profile</h2><label>Name<input id="pn" maxlength="40" value="${esc(pr.name || MY.name || '')}"></label><label>Church (optional)<input id="pc" maxlength="80" value="${esc(pr.church || '')}"></label>
      <label>Country${countrySelect('pco', pr.country || '')}</label><label>About me (optional)<textarea id="pb" rows="3" maxlength="300">${esc(pr.bio || '')}</textarea></label>
      <div class="linkrow"><button class="btn" type="submit">Save profile</button><button class="btn ghost" type="button" data-go="user-${u.id}">👁 See my profile</button><button class="btn ghost" type="button" data-go="invite">🔗 Share the app</button></div></form>
      <div class="panel"><h2>Sync</h2><p class="small muted">Last synced: ${AUTH.synced ? new Date(AUTH.synced).toLocaleString() : 'not yet'}</p><div class="linkrow"><button class="btn sm" id="psync">Sync now</button><button class="btn ghost sm" data-go="library">My library</button></div>
        <h2 style="margin-top:18px">Account</h2><div class="linkrow"><button class="btn ghost sm" id="pout">Sign out</button><button class="btn ghost sm danger" id="pdel">Delete my account</button></div>
        <p class="small muted">Deleting your account permanently removes your login, profile, photo, library, friends and messages from our servers. <a href="terms.html" target="_blank">Terms of use</a> · <a href="privacy.html" target="_blank">Privacy policy</a></p></div></div>${pr.suspended ? '<p class="notice warn">Your account has been paused by the app team after a report. Other members cannot see your profile and you cannot send messages. Use “Need help or prayer?” to talk to us.</p>' : ''}
    <h2 class="libh">My progress</h2>${progressHTML()}</div></div></section>`;
  const setTab = k => { try { sessionStorage.setItem('jom:ptab', k); } catch {} $$('.pftabs [data-ptab]', main).forEach(b => b.setAttribute('aria-selected', b.dataset.ptab === k)); $$('.pfpane', main).forEach(p => p.hidden = p.dataset.pane !== k); };
  main.onclick = e => { const pa = e.target.closest('[data-pact]'); if (pa) { e.stopPropagation(); e.preventDefault(); const r = pa.dataset.r, txt = MY.verses[r]?.t || MY.mem?.[r]?.t || '';
      if (pa.dataset.pact === 'mem') { addMemory(r, txt); pa.textContent = '✓ Memorising'; }
      else if (pa.dataset.pact === 'jr') go('journal-' + encodeURIComponent(r));
      else if (!(sbOn() && signedIn())) toast('Sign in first to message friends'); else shareToFriend({ mode: 'verse', label: r, msg: txt ? `“${txt}”\n— ${r}` : r }); return; }
    const t = e.target.closest('[data-ptab]'); if (t && main.contains(t)) { setTab(t.dataset.ptab); if (t.classList.contains('pfav')) $('#pf')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } };
  /* activity feed, newest first */
  const ago = d => { const m = Math.max(1, Math.round((Date.now() - d) / 6e4)); return m < 60 ? m + 'm' : m < 1440 ? Math.round(m / 60) + 'h' : m < 10080 ? Math.round(m / 1440) + 'd' : m < 525600 ? Math.round(m / 10080) + 'w' : Math.round(m / 525600) + 'y'; };
  const items = [];
  for (const [r, x] of Object.entries(MY.notes || {})) items.push({ k: 'note', d: x.d || 0, ref: r, what: 'added a note on', body: x.t });
  for (const [r, c] of Object.entries(MY.hl || {})) items.push({ k: 'hl', d: MY.hlAt?.[r] || 0, ref: r, what: 'highlighted', c });
  for (const [r, x] of Object.entries(MY.verses || {})) items.push({ k: 'verse', d: x.d || 0, ref: r, what: 'saved', body: x.t, scr: 1 });
  for (const [id, x] of Object.entries(MY.plans || {})) { const j = ALLPLANS.find(p => p.id === id); if (j) items.push({ k: 'plan', d: x.start || 0, go: 'plan-' + id, what: (x.done || []).length >= j.stops.length ? 'completed the plan' : 'started the plan', title: j.n, body: `${(x.done || []).length} of ${j.stops.length} days read` }); }
  for (const p of MY.prayers || []) items.push({ k: 'prayer', d: p.d || 0, go: 'prayer', what: p.a ? 'saw a prayer answered' : 'prayed about', title: (p.t || '').slice(0, 60), body: p.a && typeof p.a === 'string' ? p.a : '' });
  for (const [id, ic, n, desc] of BADGES) if (MY.badges[id]) items.push({ k: 'badge', d: MY.badges[id], go: 'progress', what: 'earned the badge', title: `${ic} ${n}`, body: desc });
  items.sort((a, b) => b.d - a.d);
  const avSm = avatarHTML(pr.avatar, nm, 48);
  const card = x => `<article class="pfitem pf-${x.k}"${x.ref ? ` data-verse="${esc(x.ref)}"` : ` data-go="${esc(x.go)}"`} role="button" tabindex="0">
      <div class="pfitop">${avSm}<p>You ${esc(x.what)} <b>${esc(x.ref || x.title)}</b></p>${x.d ? `<time>${ago(x.d)}</time>` : ''}</div>
      ${x.ref ? `<blockquote class="pfverse${x.c ? ' hlq hl-' + esc(x.c) : ''}" data-fill="${esc(x.ref)}">${x.scr && x.body ? esc(x.body) : '<span class="muted">…</span>'}</blockquote>` : ''}
      ${x.body && !x.scr ? `<p class="pfbody">${esc(String(x.body).slice(0, 280))}</p>` : ''}
      ${x.ref ? `<div class="pfacts"><button data-pact="mem" data-r="${esc(x.ref)}">${MY.mem?.[x.ref] ? '✓ Memorising' : 'Memorise'}</button><button data-pact="jr" data-r="${esc(x.ref)}">Journal</button><button data-pact="send" data-r="${esc(x.ref)}">Send to a friend</button></div>` : ''}</article>`;
  const feed = k => { const L = items.filter(x => k === 'all' || x.k === k).slice(0, 60);
    $('#pffeed').innerHTML = L.length ? L.map(card).join('') : `<p class="empty">${k === 'all' ? 'Your highlights, notes, plans and prayers will show here. Open the Bible and tap a verse to start.' : 'Nothing here yet.'}</p>`;
    $$('#pffeed [data-fill]').forEach(async q => { if (!q.querySelector('.muted')) return; try { const v = await webLocal(q.dataset.fill).catch(() => null) || await bibleText(q.dataset.fill); q.textContent = v?.verses?.length ? v.verses.map(x => x.t).join(' ') : (v?.text || ''); } catch { q.textContent = ''; } if (!q.textContent.trim()) q.remove(); }); };
  $('.pfchips').onclick = e => { const b = e.target.closest('[data-pf]'); if (!b) return; $$('.pfchip').forEach(x => x.setAttribute('aria-pressed', x === b)); feed(b.dataset.pf); };
  feed('all');
  /* saved tab */
  const vs = Object.entries(MY.verses || {}).sort((a, b) => (b[1].d || 0) - (a[1].d || 0)), pl = Object.keys(MY.places || {}).map(id => byId[id]).filter(Boolean), hls = Object.entries(MY.hl || {}).sort((a, b) => (MY.hlAt?.[b[0]] || 0) - (MY.hlAt?.[a[0]] || 0));
  $('#pfsaved').innerHTML = `<div class="statrow">${[[vs.length, 'verses'], [pl.length, 'places'], [hls.length, 'highlights'], [Object.keys(MY.notes || {}).length, 'notes']].map(([n, l]) => `<div><b>${n}</b><span>${l}</span></div>`).join('')}</div>
    <h2 class="libh">Saved verses</h2>${vs.length ? vs.map(([r, x]) => `<article class="pfitem" data-verse="${esc(r)}" role="button" tabindex="0"><div class="pfitop"><p><b>${esc(r)}</b></p>${x.d ? `<time>${ago(x.d)}</time>` : ''}</div>${x.t ? `<blockquote class="pfverse">${esc(x.t)}</blockquote>` : ''}</article>`).join('') : '<p class="empty">Tap ☆ Save on any verse to keep it here.</p>'}
    <h2 class="libh">My notes</h2>${notesByTagHTML()}
    <h2 class="libh">Saved places</h2>${pl.length ? `<div class="chips">${pl.map(p => `<button class="chip" data-go="place-${esc(p.id)}">${esc(p.n)}</button>`).join('')}</div>` : '<p class="empty">Save a Bible place to find it here.</p>'}
    <h2 class="libh">Highlights</h2>${hls.length ? `<div class="chips">${hls.map(([r, c]) => `<button class="chip hlchip hl-${esc(c)}" data-verse="${esc(r)}">${esc(r)}</button>`).join('')}</div>` : '<p class="empty">No highlights yet.</p>'}
    <div class="linkrow" style="margin-top:18px"><button class="btn ghost" data-go="library">Open my library &amp; backup</button></div>`;
  wireNotesByTag($('#pfsaved'));
  /* header buttons */
  $('#pgive').onclick = () => { const url = CFG.giveUrl || CFG.donateUrl; if (url) { window.open(url, '_blank', 'noopener'); return; }
    openDlg(`<p class="kicker">2 Corinthians 9:7 · a cheerful giver</p><h2>Give</h2><p>Just One More Lord is free for everyone, with no ads. Online giving to the ministry is being set up and will open here soon.</p><p>You can already give the gospel away: share the app with someone who needs to know how much the Father loves them.</p><div class="linkrow"><button class="btn" data-go="invite">🔗 Share the app</button><button class="btn ghost" data-go="love">Share the love</button></div>`, 'Give'); };
  $('#pqr').onclick = () => { const url = inviteUrl(); openDlg(`<h2 style="text-align:center">${esc(nm)}</h2><p class="small muted" style="text-align:center">Friends scan this to join the app and connect with you</p><div class="invqr">${QR.svg(url, { px: 8 })}</div>${pr.code ? `<p style="text-align:center">Friend code: <b class="fcode">${esc(pr.code)}</b></p>` : ''}<div class="linkrow" style="justify-content:center"><button class="btn sm" data-go="invite">🔗 Share my link</button><button class="btn ghost sm" data-go="friends">My friends</button></div>`, 'My QR code'); };
  $('#pmenu').onclick = () => $('#menuBtn')?.click();
  main.onkeydown = e => { if (e.key === 'Enter' && e.target.classList?.contains('pfitem')) e.target.click(); };
  $('#pf').onsubmit = async e => { e.preventDefault(); AUTH.profile = { ...AUTH.profile, name: $('#pn').value.trim(), church: $('#pc').value.trim(), country: $('#pco').value.trim(), bio: $('#pb').value.trim(), public: $('#ppub') ? $('#ppub').checked : AUTH.profile?.public !== false }; MY.name = AUTH.profile.name; saveAuth(); _saveMy(); await pushProfile(); toast('Profile saved'); $('#meBtn')?.remove(); profileBtn(); };
  $('#psync').onclick = async () => { await pullProfile(); toast('Synced'); viewProfile(); };
  $('#pout').onclick = async () => { try { await sbFetch('/auth/v1/logout', { method: 'POST' }); } catch {} signOutLocal(); toast('Signed out'); $('#meBtn')?.remove(); profileBtn(); viewProfile(); };
  $('#pdel').onclick = deleteAccountDlg;
}


/* ======================================================================================
   CONNECTED EXPERIENCE: one study hub on every chapter, and "pick up where you left off" on home.
   Everything here is built from data already on the phone (MY, plans, series, notes); nothing is sent anywhere.
   ====================================================================================== */
const refPat = (name, ch) => { const alt = /^Psalms?$/.test(name) ? 'Psalms?' : name.replace(/ /g, '\\s'); return new RegExp(`\\b${alt}\\s${ch}(?::\\d|\\b(?!\\s*[,:]?\\d))`); };
function chapterTeach(name, ch) { // teaching notes, grace-series days and Marc's lessons that use this chapter
  const re = refPat(name, ch), out = [];
  for (const n of TNOTES) if (re.test(JSON.stringify(n))) out.push(['notes-' + n.id, n.title, (TNAME?.[n.t] || 'Teaching notes')]);
  for (const S of SERIES) S.days.forEach((D, k) => { if (re.test((D.v || []).join(' ') + ' ' + (D.p || ''))) out.push([`series-${S.id}-${k + 1}`, D.t, `${S.title} · day ${k + 1}`]); });
  for (const x of MARC) for (const l of x.lessons) if (re.test(JSON.stringify(l))) out.push(['lesson-' + l.id, l.title, 'Marc Strydom']);
  return out; }
const HUBI = { listen: 'M8 5v14l11-7z', grace: 'M12 3v18M7 8h10', compare: 'M4 7h12l-3-3M20 17H8l3 3', words: 'M4 6h16M4 12h10M4 18h7M17 15l3 3-3 3', xref: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1', map: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z', book: 'M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3', teach: 'M3 9l9-5 9 5-9 5zM7 11.5V16c3 2 7 2 10 0v-4.5', note: 'M5 4h10l4 4v12H5zM14 4v5h5M8 13h8M8 17h5', share: 'M12 3v12M7 8l5-5 5 5M5 13v6h14v-6', pen: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4' };
const hubIco = k => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${HUBI[k]}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
function chapterHub(b, ch) {
  const key = `${b.name} ${ch}`, mine = Object.keys({ ...MY.notes, ...MY.hl, ...MY.verses }).filter(r => r.startsWith(key + ':')).length, tch = chapterTeach(b.name, ch).length;
  const T = [['listen', 'listen', 'Listen'], ['grace', 'grace', 'Grace lens'], ['compare', 'compare', 'Compare'], ['nkjv', 'book', 'NKJV ↗'], ['words', 'words', b.i < 39 ? 'Hebrew' : 'Greek'], ['about', 'book', 'About ' + (b.name.length > 9 ? 'book' : b.name)], ['xref', 'xref', 'Cross-refs'], ['deep', 'map', 'Explore'], ['places', 'map', 'Places', '…'], ['cmt', 'book', 'Commentary'], ['teach', 'teach', 'Teachings', tch || ''], ['mine', 'note', 'My notes', mine || ''], ['journal', 'pen', 'Journal'], ['share', 'share', 'Share']];
  return `<nav class="hub" id="rhub" aria-label="Study ${esc(key)}">${T.map(([k, ic, l, n]) => `<button data-hub="${k}"${k === 'words' ? ` aria-pressed="${localStorage.getItem('jom:ws') === '1'}"` : ''}>${hubIco(ic)}<span>${esc(l)}</span>${n !== undefined && n !== '' ? `<i data-n="${k}">${n}</i>` : ''}</button>`).join('')}</nav>`; }
function wireHub(b, ch, nPlaces) {
  const hub = $('#rhub'); if (!hub) return; const key = `${b.name} ${ch}`;
  const pn = $('[data-n=places]', hub); if (pn) { if (nPlaces) pn.textContent = nPlaces; else pn.remove(); }
  const list = (items, empty) => items.length ? `<div class="rlist">${items.join('')}</div>` : `<p class="empty">${empty}</p>`;
  hub.onclick = async e => { const k = e.target.closest('[data-hub]')?.dataset.hub; if (!k) return;
    if (k === 'listen') { if ($('#ttsPlay')) { $('#ttsPlay').scrollIntoView({ block: 'center', behavior: 'smooth' }); $('#ttsPlay').click(); } else { localStorage.setItem('jom:ws', '0'); viewRead(`${b.code}.${ch}`); } }
    else if (k === 'grace') { const g = $('.gracepanel'); if (g) { g.open = true; g.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }
    else if (k === 'about') go('books-' + b.i);
    else if (k === 'deep') { const s1 = $('#rtext .rverse.sel'); go(`deep-${b.code}.${ch}.${s1 ? s1.id.slice(1) : (MY.lastV || '').startsWith(`${b.code}.${ch}.`) ? MY.lastV.split('.')[2] : 1}`); }
    else if (k === 'compare') go(`parallel-${b.code}.${ch}`);
    else if (k === 'nkjv') window.open(nkjvLink(key), '_blank', 'noopener');
    else if (k === 'words') { localStorage.setItem('jom:ws', localStorage.getItem('jom:ws') === '1' ? '0' : '1'); viewRead(`${b.code}.${ch}`); }
    else if (k === 'places') ($('#rmap') || $('#rplaces'))?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    else if (k === 'cmt') { const d = $('.cmtpanel'); if (d) { d.open = true; d.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }
    else if (k === 'journal') go('journal-' + encodeURIComponent(key + ':1'));
    else if (k === 'share') shareIt({ title: `${key} — Just One More Lord`, text: `Read ${key} with me on Just One More Lord`, hash: `read-${b.code}.${ch}` });
    else if (k === 'teach') { const t = chapterTeach(b.name, ch);
      openDlg(`<p class="kicker">${esc(key)}</p><h2>Teachings on this chapter</h2>${list(t.map(([g, ti, s]) => `<button class="ritem" data-go="${esc(g)}"><div><b>${esc(ti)}</b><span>${esc(s)}</span></div></button>`), 'No lesson in the app uses this chapter yet.')}<div class="linkrow"><button class="btn ghost sm" data-go="teachings">All teachings</button><button class="btn ghost sm" data-go="series">Grace series</button></div>`, 'Teachings'); }
    else if (k === 'mine') { const rs = [...new Set(Object.keys({ ...MY.notes, ...MY.hl, ...MY.verses }).filter(r => r.startsWith(key + ':')))].sort((x, y) => (+x.split(':')[1]) - (+y.split(':')[1]));
      openDlg(`<p class="kicker">${esc(key)}</p><h2>My notes &amp; highlights</h2>${list(rs.map(r => `<button class="ritem" data-verse="${esc(r)}"><div><b>${MY.hl[r] ? `<span class="hl-dot hl-${esc(MY.hl[r])}" style="display:inline-block;width:12px;height:12px;min-height:0;margin-right:6px"></span>` : ''}${esc(r)}${MY.verses[r] ? ' ★' : ''}</b><span>${esc(MY.notes[r]?.t || MY.verses[r]?.t || 'Highlighted')}</span></div></button>`), 'Tap a verse in this chapter to highlight it, save it or write a note. It will show here.')}`, 'My notes'); }
    else if (k === 'xref') { const b2 = openDlg(`<p class="kicker">${esc(key)}</p><h2>Cross-references</h2><p class="small muted">Other passages that speak about the same thing, verse by verse (OpenBible.info).</p><div id="hxr"><p class="muted"><span class="spin sk-on"></span>Finding them…</p></div>`, 'Cross-references');
      const n = b.counts[ch - 1] || 0, rows = [];
      for (let v = 1; v <= n && rows.length < 40; v++) { const xs = (await xrefsFor(`${key}:${v}`)).slice(0, 4); if (xs.length) rows.push(`<div class="hxrow"><b>${v}</b><span>${xs.map(x => refBtn(typeof x === 'string' ? x : (x[0] || x.r || ''), '')).join('')}</span></div>`); }
      const box = $('#hxr', b2); if (box) box.innerHTML = rows.length ? rows.join('') : '<p class="empty">No cross-references found for this chapter.</p>'; }
  }; }

function continueHTML() { // honest, optional suggestions from what you have actually done on this phone
  const C = [], now = Date.now(), dayN = Math.floor(now / 864e5);
  const rc = Object.entries(MY.readCh || {}).sort((a, b) => b[1] - a[1])[0];
  if (MY.last && rc) C.push([`read-${MY.last}`, 'book', 'Continue reading', rc[0], 'Pick up the chapter you were in']);
  const ap = Object.entries(MY.plans || {}).map(([id, s]) => [ALLPLANS.find(j => j.id === id), s]).filter(([j, s]) => j && (s.done || []).length < j.stops.length).sort((a, b) => (b[1].start || 0) - (a[1].start || 0))[0];
  if (ap) { const [j, s] = ap, i = j.stops.findIndex((_, k) => !(s.done || []).includes(k)); C.push([`plan-${j.id}`, 'compare', 'Continue your plan', j.n, `Day ${i + 1} of ${j.stops.length}: ${j.stops[i]?.[1] || ''}`]); }
  const due = Object.values(MY.mem || {}).filter(m => m.due <= now).length; if (due) C.push(['memory', 'pen', 'Scripture memory', `${due} verse${due > 1 ? 's' : ''} to review`, 'A few minutes of practice']);
  const sr = SERIES.map(S => [S, (MY.series || {})[S.id] || []]).filter(([S, d]) => d.length && d.length < S.days.length)[0];
  if (sr) C.push([`series-${sr[0].id}`, 'teach', 'Continue the series', sr[0].title, `Day ${sr[1].length + 1} of ${sr[0].days.length}`]);
  if (rc) { const m = rc[0].match(/^(.+)\s(\d+)$/), t = m && chapterTeach(m[1], +m[2])[0]; if (t) C.push([t[0], 'grace', `A grace lesson on ${rc[0]}`, t[1], t[2]]); }
  const sv = Object.entries(MY.verses || {}).sort((a, b) => (b[1].d || 0) - (a[1].d || 0)); if (sv.length) { const [r, x] = sv[dayN % Math.min(sv.length, 5)]; C.push(['', 'listen', 'Revisit a saved passage', r, (x.t || '').slice(0, 90), r]); }
  const ns = Object.entries(MY.notes || {}).filter(([, x]) => now - (x.d || 0) > 3 * 864e5); if (ns.length) { const [r, x] = ns[dayN % ns.length]; C.push(['', 'note', 'Your note from before', r, (x.t || '').slice(0, 90), r]); }
  const fresh = !C.length;
  if (fresh) C.push(['read-Jhn.1', 'book', 'Start reading', 'John 1', 'The best place to begin: Jesus, full of grace and truth'], ['gospel', 'grace', 'Start here', 'The gospel of grace', 'What Jesus did for you, simply explained'], ['grace-minute', 'teach', 'One minute a day', 'Grace minute', 'A verse, a reflection and a prayer'], ['plans', 'compare', 'Grow daily', 'Reading plans', 'John in 21 days, Psalms of hope and more']);
  return `<section class="band contband"><div class="wrap"><div class="sh"><div><p class="kicker">${fresh ? 'New here?' : 'For you'}</p><h2>${fresh ? 'Start here' : 'Pick up where you left off'}</h2></div></div>
    <div class="controw">${C.slice(0, 3).map(([g, ic, k, t, s, v]) => `<button class="contcard" ${v ? `data-verse="${esc(v)}"` : `data-go="${esc(g)}"`}><span class="contic">${hubIco(ic)}</span><span class="kicker">${esc(k)}</span><b>${esc(t)}</b><span>${esc(s)}</span></button>`).join('')}</div></div></section>`; }


/* ======================================================================================
   SIX WAYS IN: the app's tools grouped into six sections, each with its own page (#hub-read, #hub-grace …).
   The menu, the home screen and these pages all use the same groups, so nothing is listed twice.
   ====================================================================================== */
const PILLARS = [
  { id: 'read', ic: 'book', t: 'Read & study', p: 'Read the Bible, hear it, and dig into the Hebrew and Greek.', v: ['Psalm 119:105', 'Your word is a lamp to my feet and a light to my path.'], start: ['read', 'Open the Bible'],
    ids: ['read', 'books', 'study', 'concordance', 'learn', 'dictionary', 'topics', 'harmony', 'prophecy', 'library', 'journal'] },
  { id: 'grace', ic: 'grace', t: 'Grace', p: 'Discover the finished work of Jesus and how much the Father loves you.', v: ['John 1:17', 'Grace and truth came through Jesus Christ.'], start: ['gospel', 'Start with the gospel of grace'],
    ids: ['gospel', 'grace-minute', 'series', 'grace', 'identity', 'receive', 'hard-verses', 'healing', 'freedom', 'feel', 'love-letter', 'names', 'miracles', 'parables', 'stories', 'teachings', 'notes'] },
  { id: 'grow', ic: 'compare', t: 'Grow daily', p: 'A little of the Word every day: plans, memory, prayer and your streak.', v: ['1 Peter 2:2', 'Long for the pure milk of the word, that you may grow.'], start: ['plans', 'Choose a reading plan'],
    ids: ['plans', 'daily', 'memory', 'prayer', 'devotionals', 'fasting', 'progress', 'wrapped', 'family-devotion', 'kids', 'quiz', 'battle'] },
  { id: 'connect', ic: 'teach', t: 'Connect', p: 'Friends, prayer partners, church groups and testimonies.', v: ['Hebrews 10:24', 'Let us consider how to provoke one another to love and good works.'], start: ['friends', 'Find your friends'],
    ids: ['friends', 'messages', 'groups', 'partner', 'testimonies', 'churches', 'church-family', 'community', 'gallery'] },
  { id: 'explore', ic: 'map', t: 'Explore the Bible lands', p: 'Walk where it happened: places, journeys, people and discoveries.', v: ['Luke 24:27', 'He explained to them in all the Scriptures the things concerning himself.'], start: ['explore', 'Explore the places'],
    ids: ['explore', 'atlas', 'places', 'journeys', 'fly', 'discoveries', 'museums', 'people', 'family', 'timeline', 'chronology', 'kingdoms', 'jerusalem', 'tabernacle', 'distance', 'near', 'feasts', 'measures'] },
  { id: 'share', ic: 'share', t: 'Share the love', p: 'Tell someone how much God loves them: links, verse pictures and blessings.', v: ['Mark 16:15', 'Go into all the world and preach the good news.'], start: ['invite', 'Share the app'],
    ids: ['love', 'invite', 'gospel-1min', 'versepic', 'blessing', 'share-faith', 'pray-sick', 'love-challenge', 'flyer', 'embed'] }
];
const ME_IDS = ['profile', 'settings', 'help', 'about-us', 'install', 'guide', 'about', 'devnotes'];
const EXTRA_TILES = { partner: ['Prayer partner', 'Each week you are paired with a believer to pray for each other.'], fly: ['3D fly-overs', 'Fly over the real terrain of the Bible journeys.'] };
function toolInfo() { const T = {}; for (const [h, t, d] of appTiles()) T[h.startsWith('fly-') ? 'fly' : h] = [h, t, d];
  for (const [k, v] of Object.entries(MENU_EXTRA)) if (!T[k]) T[k] = [k, ...v];
  for (const [k, v] of Object.entries(EXTRA_TILES)) if (!T[k]) T[k] = [k === 'fly' ? 'journeys' : k, ...v]; return T; }
function pillarCards(cls = 'pillgrid', skip = '') { return `<div class="${cls}">${PILLARS.filter(P => P.id !== skip).map(P => `<button class="pillcard" data-go="hub-${P.id}"><span class="contic">${hubIco(P.ic)}</span><b>${esc(P.t)}</b><span>${esc(P.p)}</span></button>`).join('')}</div>`; }
function viewPillar(id) {
  const P = PILLARS.find(x => x.id === id); if (!P) { viewNotFound(); return; }
  setNav('hub-' + id); document.title = `${P.t} — Just One More Lord`; const T = toolInfo();
  const tiles = P.ids.map(i => T[i]).filter(Boolean);
  let cont = ''; try { cont = continueHTML(); } catch {}
  const keep = { read: ['Continue reading', 'Revisit a saved passage', 'Your note from before', 'Start reading'], grace: ['Continue the series', 'A grace lesson', 'Start here', 'One minute a day'], grow: ['Continue your plan', 'Scripture memory', 'Grow daily'] }[id];
  if (cont && keep) { const box = document.createElement('div'); box.innerHTML = cont; $$('.contcard', box).forEach(c => { const k = $('.kicker', c)?.textContent || ''; if (!keep.some(x => k.toLowerCase().startsWith(x.toLowerCase()))) c.remove(); }); cont = $$('.contcard', box).length ? `<div class="controw">${$$('.contcard', box).map(c => c.outerHTML).join('')}</div>` : ''; } else cont = '';
  main.innerHTML = `<section class="band pillband"><div class="wrap">
    <div class="pillhead"><span class="contic big">${hubIco(P.ic)}</span><div><p class="kicker">${esc(P.v[0])}</p><h1>${esc(P.t)}</h1><p class="lead">${esc(P.p)}</p></div></div>
    <blockquote class="pillverse">“${esc(P.v[1])}” <button class="inl" data-verse="${esc(P.v[0])}">${esc(P.v[0])}</button></blockquote>
    <button class="pillstart" data-go="${esc(P.start[0])}"><span>${esc(P.start[1])}</span><b aria-hidden="true">→</b></button>
    ${cont ? `<h2 class="libh">Pick up where you left off</h2>${cont}` : ''}
    <h2 class="libh">Everything in ${esc(P.t.split(' ')[0] === 'Explore' ? 'Explore' : P.t)}</h2>
    <div class="tooltiles">${tiles.map(([h, t, d]) => `<button class="tooltile" data-go="${esc(h)}"><b>${esc(t)}</b><span>${esc(d)}</span></button>`).join('')}</div>
    <h2 class="libh">The other five</h2>${pillarCards('pillgrid small', id)}</div></section>`;
}


/* ======================================================================================
   CONNECTED PAGES: places → people, kids' story, teachings · people → their chapters, family tree, teachings ·
   verses → send to a friend, teachings that use this chapter. All from data already in the app.
   ====================================================================================== */
let BYPLACE = null; const peopleByPlace = () => BYPLACE ||= fetch('data/people/byplace.json').then(r => r.ok ? r.json() : {}).catch(() => ({}));
function teachMentioning(word) { if (!word || word.length < 3) return []; const re = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`), out = [];
  for (const n of TNOTES) if (re.test(n.title + ' ' + n.sum + ' ' + (n.pts || []).join(' '))) out.push(['notes-' + n.id, n.title, TNAME?.[n.t] || 'Teaching notes']);
  for (const S of SERIES) S.days.forEach((D, k) => { if (re.test(D.t + ' ' + (D.p || ''))) out.push([`series-${S.id}-${k + 1}`, D.t, `${S.title} · day ${k + 1}`]); });
  for (const x of MARC) for (const l of x.lessons) if (re.test(JSON.stringify(l))) out.push(['lesson-' + l.id, l.title, 'Marc Strydom']);
  return out.slice(0, 8); }
const connBlock = (title, body) => body ? `<div class="connbox"><p class="kicker">${esc(title)}</p>${body}</div>` : '';
const teachList = t => t.length ? `<div class="rlist">${t.map(([g, ti, s]) => `<button class="ritem" data-go="${esc(g)}"><div><b>${esc(ti)}</b><span>${esc(s)}</span></div></button>`).join('')}</div>` : '';
async function connectPlace(p) {
  if (!p || $('#s-conn')) return; const src = $('#s-src'); if (!src) return;
  src.insertAdjacentHTML('beforebegin', `<section class="sec" id="s-conn"><div class="wrap"><h2>Connected to ${esc(p.n)}</h2><div class="conngrid" id="conng"><p class="muted small"><span class="spin sk-on"></span>Finding people and lessons…</p></div></div></section>`);
  const bp = await peopleByPlace(), names = [p.n, p.bn, ...(p.alt || [])].filter(Boolean), seen = new Set(), ppl = [];
  for (const nm of names) for (const r of bp[nm] || []) if (!seen.has(r[0])) { seen.add(r[0]); ppl.push(r); }
  ppl.sort((a, b) => b[2] - a[2]);
  const ks = KSTORIES.filter(k => k[2] === p.id), t = teachMentioning(p.n), box = $('#conng'); if (!box) return;
  const html = connBlock('People of the Bible here', ppl.length ? `<div class="chips">${ppl.slice(0, 12).map(([s, n, c]) => `<button class="chip" data-go="person-${esc(s)}">${esc(n)} <span class="muted">· ${c}</span></button>`).join('')}</div><p class="small muted">Named in the same verses as ${esc(p.n)}.</p>` : '')
    + connBlock('Teachings that mention it', teachList(t))
    + connBlock('For the kids', ks.length ? ks.map(k => `<button class="ritem" data-go="kids-stories"><div><b>${k[0]} ${esc(k[1])}</b><span>${esc(k[3])} · a story read aloud</span></div></button>`).join('') : '')
    + connBlock('Do more with it', `<div class="chips"><button class="chip" data-go="versepic">Make a verse picture here</button><button class="chip" data-go="distance">How far from Jerusalem?</button><button class="chip" data-go="near">Bible places near me</button></div>`);
  box.innerHTML = html; }
function connectPerson(d, slug) {
  if (!d || $('#s-conn')) return; const secs = $$('main .sec'); const last = secs[secs.length - 1]; if (!last) return;
  const chs = {}; for (const o of d.v) { const r = osisToRef(o), k = chapterKey(r); chs[k] = (chs[k] || 0) + 1; }
  const top = Object.entries(chs).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const famHit = FAM.find(f => normName(f[1]) === normName(d.n) && d.vc > 3);
  const t = d.vc >= 15 ? teachMentioning(d.n) : [];
  last.insertAdjacentHTML('beforebegin', `<section class="sec" id="s-conn"><div class="wrap"><h2>Read ${esc(d.n)}'s story</h2><div class="conngrid">
    ${connBlock('The chapters to read', `<div class="rlist">${top.map(([k, c]) => `<button class="ritem" data-go="read-${esc(readHash(k + ':1').replace(/\.1$/, ''))}"><div><b>${esc(k)}</b><span>Named ${c} time${c > 1 ? 's' : ''} · open with the study tools</span></div></button>`).join('')}</div>`)}
    ${connBlock('Teachings that mention them', teachList(t))}
    ${connBlock('Explore more', `<div class="chips">${famHit ? `<button class="chip" data-go="family">See them in the family tree</button>` : ''}<button class="chip" data-go="chronology">From Adam to today</button><button class="chip" data-go="timeline">Bible timeline</button></div>`)}</div></div></section>`); }

/* prayers → the "When you feel…" scriptures for that need (matched on the words of the prayer, on this phone only) */
const NEEDS = [['sick', /\b(sick|ill|illness|heal|healing|pain|cancer|hospital|surgery|operation|health|disease|diagnos\w*|doctor|recover\w*)\b/i], ['grieving', /\b(grief|griev\w*|died|death|passed away|funeral|loss|mourn\w*)\b/i],
  ['anxious', /\b(anxious|anxiety|worr\w*|stress\w*|nervous|panic)\b/i], ['afraid', /\b(fear|afraid|scared|terrified)\b/i], ['money', /\b(money|job|work|debt|financ\w*|rent|bills?|provision|income|business|unemploy\w*|salary)\b/i],
  ['lonely', /\b(lonely|alone|isolated)\b/i], ['guilty', /\b(guilt\w*|shame|ashamed|forgive\w*)\b/i], ['angry', /\b(angry|anger|bitter\w*|resent\w*|rage)\b/i], ['tired', /\b(tired|exhausted|weary|burn\s?out|sleep)\b/i],
  ['rejected', /\b(reject\w*|betray\w*|unloved|abandon\w*)\b/i], ['hopeless', /\b(hopeless|despair|give up|depress\w*)\b/i], ['far', /\b(far from god|distant|doubt\w*)\b/i]];
function prayerScriptures(text) { const L = (typeof LOVE === 'object' && LOVE.feel) || []; const hits = NEEDS.filter(([, re]) => re.test(text)).map(([id]) => L.find(f => f.id === id)).filter(Boolean).slice(0, 2);
  if (!hits.length) return ''; const vs = [...new Set(hits.flatMap(f => f.v.slice(0, 3)))].slice(0, 4);
  return `<div class="prscr"><span class="kicker">Scripture for this</span><div class="chips">${vs.map(v => `<button class="chip xr" data-verse="${esc(v)}">${esc(v)}</button>`).join('')}${hits.map(f => `<button class="chip" data-go="feel-${f.id}">${f.ic} When you feel ${esc(f.l.toLowerCase())}</button>`).join('')}${hits.some(f => f.id === 'sick') ? '<button class="chip" data-go="healing">Healing scriptures</button>' : ''}</div></div>`; }

/* one look everywhere: action buttons carry words, not emoji (emoji stay in stories, cards and chips) */
const LEAD_EMO = /^\s*(?:\p{Extended_Pictographic}\uFE0F?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*|[\u{1F1E6}-\u{1F1FF}]{2})\s+/u;
function tidyUI(root) { if (!root) return; root.querySelectorAll('.btn, .pill').forEach(b => { if (b.dataset.keepemo != null) return; const t = [...b.childNodes].find(n => n.nodeType === 3 && n.textContent.trim());
  if (t && t === [...b.childNodes].find(n => n.nodeType === 3 ? n.textContent.trim() : true) && LEAD_EMO.test(t.textContent) && t.textContent.replace(LEAD_EMO, '').trim()) t.textContent = t.textContent.replace(LEAD_EMO, ''); }); }
new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) tidyUI(n.matches?.('.btn,.pill') ? n.parentElement : n); }).observe(document.getElementById('main') || document.body, { childList: true, subtree: true });
try { new MutationObserver(() => tidyUI(document.getElementById('dlgBody'))).observe(document.getElementById('dlgBody'), { childList: true }); } catch {}

/* ======================================================================================
   ONE SEARCH ACROSS EVERYTHING: a verse reference, the app's teachings and tools, and your own notes and prayers,
   alongside the existing places, people, discoveries and Wikipedia results. Your notes are searched on the phone only.
   ====================================================================================== */
const sWords = q => norm(q).split(' ').filter(w => w.length > 1 && !QSTOP.has(w));
function sScore(words, title, body) { if (!words.length) return 0; const t = norm(title), b = norm(body || ''); let s = 0;
  for (const w of words) { if (new RegExp('\\b' + w).test(t)) s += 3; else if (new RegExp('\\b' + w).test(b)) s += 1; else return 0; } return s + (t.startsWith(words.join(' ')) ? 4 : 0); }
let APPIDX = null;
function appIndex() { if (APPIDX) return APPIDX; const D = []; const add = (go, t, k, body) => D.push({ go, t, k, body: String(body || '') });
  for (const n of TNOTES) add('notes-' + n.id, n.title, 'Teaching · ' + (TNAME?.[n.t] || ''), [n.topic, n.sum, ...(n.pts || [])].join(' '));
  for (const S of SERIES) S.days.forEach((D2, k) => add(`series-${S.id}-${k + 1}`, D2.t, `${S.title} · day ${k + 1}`, (D2.v || []).join(' ') + ' ' + (D2.p || '')));
  for (const x of MARC) for (const l of x.lessons) add('lesson-' + l.id, l.title, 'Marc Strydom', [l.sub, l.tag, l.main, l.sum].join(' '));
  for (const m of MIR) add('miracles-' + m.id, m.t, 'Miracle of Jesus', [m.w, (m.r || []).join(' '), m.s].join(' '));
  for (const p of PARA) add('parables-' + p.id, p.t, 'Parable', [p.tp, (p.r || []).join(' '), p.s].join(' '));
  for (const n of GNAMES) add('names-' + n.id, `${n.n}: ${n.m}`, 'Name of God', [n.tr, n.x].join(' '));
  for (const g of HARD?.groups || []) for (const it of g.items || []) add('hard-verses-' + it.id, `${it.ref}: ${it.fear}`, 'Scary verse through grace', [g.l, it.truth, it.t].join(' '));
  for (const f of (typeof LOVE === 'object' && LOVE.feel) || []) add('feel-' + f.id, `When you feel ${f.l.toLowerCase()}`, 'Verses and a prayer', [f.t, (f.v || []).join(' ')].join(' '));
  BINTRO.forEach((b, i) => add('books-' + i, b[0], 'Book of the Bible', [b[1], b[3], b[4]].join(' ')));
  for (const [h, t, d] of Object.values(toolInfo())) add(h, t, 'Tool in the app', d);
  return APPIDX = D; }
function searchApp(q, n = 8) { const w = sWords(q); return appIndex().map(x => ({ ...x, s: sScore(w, x.t, x.body) + (x.k === 'Tool in the app' ? 1 : 0) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, n); }
function searchMine(q, n = 8) { const w = sWords(q), out = []; const tg = (String(q).trim().match(/^#([\p{L}\p{N}_-]{2,30})$/u) || [])[1]?.toLowerCase();
  if (tg) for (const [r, x] of Object.entries(MY.notes || {})) if (noteTags(x.t).includes(tg)) out.push({ s: 99, v: r, t: r, k: 'My note #' + tg, sn: x.t });
  if (tg) return out.slice(0, n);
  for (const [r, x] of Object.entries(MY.notes || {})) { const s = sScore(w, r, x.t); if (s) out.push({ s: s + 1, v: r, t: r, k: 'My note', sn: x.t }); }
  for (const [r, x] of Object.entries(MY.verses || {})) { const s = sScore(w, r, x.t); if (s) out.push({ s, v: r, t: r, k: 'Saved verse', sn: x.t }); }
  for (const r of Object.keys(MY.hl || {})) { const s = sScore(w, r, ''); if (s) out.push({ s, v: r, t: r, k: 'Highlight', sn: '' }); }
  for (const p of MY.prayers || []) { const s = sScore(w, p.f || '', p.t); if (s) out.push({ s, go: 'prayer', t: (p.t || '').slice(0, 70), k: p.a ? 'Answered prayer' : 'My prayer', sn: p.f ? 'For ' + p.f : '' }); }
  return out.sort((a, b) => b.s - a.s).slice(0, n); }
function refJump(q) { try { const p = conc.books && parseRef(q.trim()); if (!p) return null; const ref = /:\d/.test(q) ? `${p.book.name} ${p.ch}:${p.v1}${p.v2 && p.v2 !== p.v1 ? '-' + p.v2 : ''}` : `${p.book.name} ${p.ch}`; return { ref, go: `read-${p.book.code}.${p.ch}${/:\d/.test(q) ? '.' + p.v1 : ''}` }; } catch { return null; } }
async function addEverything(q) { if (!q) return; await loadConc().catch(() => {}); const h1 = $('main h1'); if (!h1) return;
  const rj = refJump(q), app = searchApp(q), mine = searchMine(q);
  const row = x => `<button class="ritem" ${x.v ? `data-verse="${esc(x.v)}"` : `data-go="${esc(x.go)}"`}><div><b>${esc(x.t)}</b><span>${esc(x.sn ?? x.k)}</span></div><span class="tag">${esc(x.k.split(' · ')[0].replace('Tool in the app', 'Tool'))}</span></button>`;
  const html = (rj ? `<button class="pillstart" data-go="${esc(rj.go)}" style="margin:14px 0"><span>Open ${esc(rj.ref)}</span><b aria-hidden="true">→</b></button>` : '')
    + (app.length ? `<div class="answers"><p class="kicker">In the app</p><div class="rlist">${app.map(x => row({ ...x, sn: x.k === 'Tool in the app' ? x.body : x.k })).join('')}</div></div>` : '')
    + (mine.length ? `<div class="answers"><p class="kicker">Yours · searched on this phone only</p><div class="rlist">${mine.map(row).join('')}</div></div>` : '')
    + (!rj && sWords(q).length ? `<div class="linkrow" style="margin:12px 0"><button class="btn ghost sm" data-go="search-${encodeURIComponent(q)}">Search every Bible verse for “${esc(q)}”</button></div>` : '');
  const host = document.getElementById('sall'); if (!host) return; host.innerHTML = html; h1.after(host); const pj = $('.pillstart', host); if (pj) h1.after(pj); }

/* notes with #tags: any word starting with # in a note is a tag; filter notes by tag in My profile → Saved, and search #tag */
const noteTags = t => [...new Set((String(t || '').match(/#[\p{L}\p{N}_-]{2,30}/gu) || []).map(x => x.slice(1).toLowerCase()))];
function allNoteTags() { const c = {}; for (const x of Object.values(MY.notes || {})) for (const g of noteTags(x.t)) c[g] = (c[g] || 0) + 1; return Object.entries(c).sort((a, b) => b[1] - a[1]); }
function notesByTagHTML(tag = '') { const ns = Object.entries(MY.notes || {}).filter(([, x]) => !tag || noteTags(x.t).includes(tag)).sort((a, b) => (b[1].d || 0) - (a[1].d || 0)), tags = allNoteTags();
  const hi = t => esc(t).replace(/#([\p{L}\p{N}_-]{2,30})/gu, '<b class="ntag">#$1</b>');
  return `<div class="notesbytag">${tags.length ? `<div class="chips ntags"><button class="chip" data-ntag="" aria-pressed="${!tag}">All notes (${Object.keys(MY.notes || {}).length})</button>${tags.map(([g, n]) => `<button class="chip" data-ntag="${esc(g)}" aria-pressed="${g === tag}">#${esc(g)} <span class="muted">${n}</span></button>`).join('')}</div>` : '<p class="small muted">Tip: add #tags to your notes, like #healing or #sermon, and they will be grouped here.</p>'}
    ${ns.length ? `<div class="rlist">${ns.slice(0, 60).map(([r, x]) => `<button class="ritem" data-verse="${esc(r)}"><div><b>${esc(r)}</b><span>${hi(x.t.slice(0, 260))}</span></div></button>`).join('')}</div>` : '<p class="empty">No notes yet. Tap any verse in the Bible and write a note.</p>'}</div>`; }
function wireNotesByTag() {}
document.addEventListener('click', e => { const b = e.target.closest('[data-ntag]'); if (!b) return; const box = b.closest('.notesbytag'); if (box) box.outerHTML = notesByTagHTML(b.dataset.ntag); });

/* ======================================================================================
   BIBLE HOME (#bible): continue at the exact verse, Daily Scripture, quick access, recently opened, any reference.
   ====================================================================================== */
const posLabel = k => { const [c, ch, v] = String(k || '').split('.'); const b = conc.byCode?.[c]; return b ? `${b.name} ${ch}${v ? ':' + v : ''}` : ''; };
function trackReading(b, ch) { const k = `${b.code}.${ch}`; MY.recent = [k, ...(MY.recent || []).filter(x => x !== k)].slice(0, 12);
  const vs = $$('#rtext .rverse'); if (!vs.length || !('IntersectionObserver' in window)) return; let t;
  const io = new IntersectionObserver(es => { const top = es.filter(e => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]; if (!top) return; const v = +top.target.id.slice(1); if (!v) return;
    clearTimeout(t); t = setTimeout(() => { if (!top.target.isConnected) return; MY.lastV = `${b.code}.${ch}.${v}`; saveMy(); }, 600); }, { rootMargin: '-25% 0px -60% 0px' });
  vs.forEach(v => io.observe(v)); }
async function viewBibleHome() {
  setNav('read'); document.title = 'Bible — Just One More Lord'; await loadConc().catch(() => {});
  const lastK = MY.lastV && MY.lastV.startsWith((MY.last || '') + '.') ? MY.lastV : MY.last, x = votd(), rec = (MY.recent || []).filter(k => k !== MY.last).slice(0, 8);
  const Q = [['read-' + (MY.last || 'Jhn.1'), 'book', 'Read', 'Pick any book and chapter', 'books'], ['search-adv', 'xref', 'Search', 'Words, phrases, references'], ['parallel-' + (MY.last || 'Jhn.1'), 'compare', 'Compare', 'Translations side by side'],
    ['study', 'teach', 'Study', 'Hebrew, Greek and word studies'], ['plans', 'compare', 'Reading plans', 'A little every day'], ['library', 'note', 'Saved', 'Verses, highlights and notes'], ['versepic', 'share', 'Share Scripture', 'Make a verse picture'], ['ask', 'teach', 'Ask', 'Questions about the Bible', 'ai']];
  main.innerHTML = `<section class="band bhome"><div class="wrap">
    <p class="kicker">The Word of God</p><h1>Bible</h1>
    <form class="goto" id="bgo" role="search"><label class="sr" for="bgoq">Go to a passage</label><input id="bgoq" placeholder="Go to… e.g. Romans 8:28 or Psalm 23" autocomplete="off"><button class="btn" type="submit">Open</button></form>
    ${lastK ? `<button class="pillstart" data-go="read-${esc(lastK)}"><span><small>Continue reading</small>${esc(posLabel(lastK))}</span><b aria-hidden="true">→</b></button>` : `<button class="pillstart" data-go="read-Jhn.1"><span><small>Start reading</small>The Gospel of John</span><b aria-hidden="true">→</b></button>`}
    ${x ? `<div class="votdcard bvotd"><p class="kicker">Daily Scripture · ${new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      <blockquote class="vtext" id="bvt"><span class="spin sk-on"></span></blockquote><p class="votdref"><b>${esc(x.ref)}</b></p>
      <div class="linkrow"><button class="btn sm" data-go="read-${esc(x.at)}">Read it in context</button><button class="btn ghost sm" id="bvsave">${MY.verses[x.ref] ? '★ Saved' : '☆ Save'}</button><button class="btn ghost sm" data-go="versepic-${encodeURIComponent(x.ref)}">Share picture</button><button class="btn ghost sm" data-verse="${esc(x.ref)}">Related verses</button>${(() => { const pl = relatedPlan(x.ref); return pl ? `<button class="btn ghost sm" data-go="plan-${pl.id}">${esc(pl.n)}</button>` : ''; })()}</div></div>` : ''}
    <div class="bquick">${Q.map(([g, ic, t, d, ai]) => `<button class="bqi${ai ? ' aionly' : ''}" data-go="${esc(g)}"><span class="contic">${hubIco(ic)}</span><b>${esc(t)}</b><span>${esc(d)}</span></button>`).join('')}</div>
    ${rec.length ? `<h2 class="libh">Recently opened</h2><div class="chips">${rec.map(k => `<button class="chip" data-go="read-${esc(k)}">${esc(posLabel(k))}</button>`).join('')}</div>` : ''}
    ${bibleToolsHTML()}
    <h2 class="libh">Books of the Bible</h2>${['Old Testament', 'New Testament'].map((g, gi) => `<p class="vpgl">${g}</p><div class="bbooks">${conc.starts.filter(b => (b.i >= 39) === !!gi).map(b => `<button data-go="read-${b.code}.1">${esc(b.name)}</button>`).join('')}</div>`).join('')}
  </div></section>`;
  $('#bgo').onsubmit = e => { e.preventDefault(); const q = $('#bgoq').value.trim(), p = parseRef(q); if (p) go(`read-${p.book.code}.${p.ch}${/:\d/.test(q) ? '.' + p.v1 + (p.v2 && p.v2 !== p.v1 && p.v2 < 999 ? '-' + p.v2 : '') : ''}`); else if (q) go('search-' + encodeURIComponent(q)); };
  if (x) { try { const v = await bibleText(x.ref); const el = $('#bvt'); if (el) el.textContent = `“${(v.verses?.map(z => z.t).join(' ') || v.text).trim()}”`; } catch { $('#bvt')?.remove(); }
    $('#bvsave').onclick = e => { if (MY.verses[x.ref]) delete MY.verses[x.ref]; else MY.verses[x.ref] = { t: ($('#bvt')?.textContent || '').replace(/^“|”$/g, ''), d: Date.now() }; saveMy(); e.currentTarget.textContent = MY.verses[x.ref] ? '★ Saved' : '☆ Save'; toast(MY.verses[x.ref] ? 'Saved' : 'Removed'); }; }
}
function relatedPlan(ref) { const bk = (ref.match(/^(.+?)\s\d/) || [])[1]; if (!bk) return null; const norm2 = s => s.replace(/^Psalms?$/, 'Psalm');
  return ALLPLANS.find(j => j.stops?.some(s => typeof s[1] === 'string' && norm2((s[1].match(/^(.+?)\s\d/) || [])[1] || '') === norm2(bk))) || null; }


/* ======================================================================================
   EXPLORE THIS PASSAGE (#deep-Mat.3.4): connection map you can follow level by level, prophecy and fulfilment
   side by side, parallel accounts, Hebrew/Greek word by word, people and places named, background, teachings, your note.
   Everything comes from data in the app, each item with its Bible reference. Nothing here is generated or guessed.
   ====================================================================================== */
const isOT = ref => { const p = parseRef(ref); return p ? p.book.i < 39 : false; };
function refContains(big, ref) { const a = parseRef(big), b = parseRef(ref); if (!a || !b || a.book.code !== b.book.code || a.ch !== b.ch) return false; const v2 = a.v2 && a.v2 < 999 ? a.v2 : a.v1; return !/:/.test(big) || (b.v1 >= a.v1 && b.v1 <= v2); }
async function viewDeep(arg) {
  setNav('read'); await loadConc().catch(() => {}); const [c, ch, v] = String(arg || 'Jhn.3.16').split('.'); const bk = conc.byCode[c] || conc.byCode.Jhn;
  const ref = `${bk.name} ${+ch || 1}:${+v || 1}`; document.title = `Explore ${ref} — Just One More Lord`;
  let trail; try { trail = JSON.parse(sessionStorage.getItem('jom:trail') || '[]'); } catch { trail = []; } if (trail[trail.length - 1] !== ref) { const i = trail.indexOf(ref); trail = i >= 0 ? trail.slice(0, i + 1) : [...trail, ref].slice(-8); } try { sessionStorage.setItem('jom:trail', JSON.stringify(trail)); } catch {}
  const proph = (window.JOM_PROPHECY || []).filter(p => refContains(p[1], ref) || refContains(p[2], ref));
  const par = (window.JOM_GOSPELS || []).map((r, i) => [r, i]).filter(([r]) => r.slice(1).some(x => x && refContains(x, ref)));
  const ck = `${bk.name} ${+ch || 1}`, places = PLACES.filter(p => (p.v || []).some(x => chapterKey(x[0]) === ck)).slice(0, 8), teach = chapterTeach(bk.name, +ch || 1).slice(0, 5);
  main.innerHTML = `<section class="band deep"><div class="wrap">
    <div class="crumbs"><button data-go="read-${bk.code}.${+ch || 1}.${+v || 1}">← ${esc(ck)}</button></div>
    <p class="kicker">Explore this passage</p><h1>${esc(ref)}</h1>
    ${trail.length > 1 ? `<nav class="trail" aria-label="Your path through Scripture">${trail.map((r, i) => `${i ? '<span aria-hidden="true">→</span>' : ''}<button data-go="deep-${esc(readHash(r))}"${r === ref ? ' aria-current="true"' : ''}>${esc(r)}</button>`).join('')}<button class="inl" id="trclr">Clear path</button></nav>` : ''}
    <div class="dctx" id="dctx"><span class="spin sk-on"></span></div>
    <div class="dnav chips">${[['map', 'Connections'], ['proph', 'Prophecy', proph.length], ['par', 'Parallel accounts', par.length], ['words', bk.i < 39 ? 'Hebrew' : 'Greek'], ['who', 'People & places'], ['bg', 'Background'], ['teach', 'Teachings', teach.length], ['mynote', 'My note']].filter(x => x[2] !== 0).map(([id, l]) => `<a class="chip" href="#" data-jump="d-${id}">${l}</a>`).join('')}</div>
    <section class="dsec" id="d-map"><h2>Connections</h2><p class="small muted">Tap any passage to read it. <b>Follow</b> makes it the centre so you can keep going, level by level. <span class="lgd ot">Old Testament</span> <span class="lgd nt">New Testament</span></p>
      <div class="cmap" id="cmap"><span class="spin sk-on"></span></div><div class="cpeek" id="cpeek" hidden></div>
      <p class="small muted">These cross-references come from OpenBible.info (CC BY), ranked by how many readers linked them. They show that passages are related; read both to see how. Where Scripture quotes or fulfils another passage, it is listed under Prophecy.</p></section>
    ${proph.length ? `<section class="dsec" id="d-proph"><h2>Prophecy and fulfilment</h2>${proph.map(p => `<div class="dpro"><b>${esc(p[0])}</b><div class="dpro2"><article><p class="kicker">Promised · ${esc(p[1])}</p><div class="vtext" data-load="${esc(p[1])}"><span class="spin"></span></div><button class="inl" data-go="deep-${esc(readHash(p[1]))}">Explore ${esc(p[1])} →</button></article><article><p class="kicker">Fulfilled · ${esc(p[2])}</p><div class="vtext" data-load="${esc(p[2])}"><span class="spin"></span></div><button class="inl" data-go="deep-${esc(readHash(p[2]))}">Explore ${esc(p[2])} →</button></article></div></div>`).join('')}<p class="small muted">From the app's list of ${(window.JOM_PROPHECY || []).length} Messianic prophecies. Christians read some as direct predictions and others as patterns (types) that find their fullest meaning in Jesus.</p></section>` : ''}
    ${par.length ? `<section class="dsec" id="d-par"><h2>Parallel accounts</h2>${par.map(([r, i]) => `<button class="ritem" data-go="harmony-${i}"><div><b>${esc(r[0])}</b><span>${['Matthew', 'Mark', 'Luke', 'John'].map((g, k) => r[k + 1] ? esc(r[k + 1]) : '').filter(Boolean).join(' · ')}</span></div><span class="tag">Side by side</span></button>`).join('')}</section>` : ''}
    <section class="dsec aionly" id="d-ask"><h2>Ask a question</h2><p class="small muted">Ask anything about ${esc(ref)}: its meaning, the original words, the history, or how it connects to the rest of the Bible.</p><button class="btn" data-go="ask-${esc(readHash(ref))}">Ask about ${esc(ref)}</button></section>
    <section class="dsec" id="d-words"><h2>${bk.i < 39 ? 'Hebrew' : 'Greek'} word by word</h2><p class="small muted">The original words with Strong's numbers. Tap a word to see its meaning, every place it appears, and how it is translated (data: STEPBible, CC BY).</p><div id="dwords"><span class="spin sk-on"></span></div></section>
    <section class="dsec" id="d-who"><h2>People & places</h2><div id="dwho"><span class="spin sk-on"></span></div>${places.length ? `<p class="kicker" style="margin-top:12px">Places in ${esc(ck)}</p><div class="chips">${places.map(p => `<button class="chip" data-go="place-${p.id}">${esc(p.n)}</button>`).join('')}</div>` : ''}</section>
    <section class="dsec" id="d-bg"><h2>Background</h2><p class="small muted">Customs, objects, places and ideas in this verse, from Easton's Bible Dictionary (1897). A dictionary is study help, not Scripture.</p><div id="dbg"></div><div class="linkrow"><button class="btn ghost sm" data-go="books-${bk.i}">About the book of ${esc(bk.name)}</button><button class="btn ghost sm" data-go="read-${bk.code}.${+ch || 1}">Commentary on ${esc(ck)}</button></div></section>
    ${teach.length ? `<section class="dsec" id="d-teach"><h2>Teachings on ${esc(ck)}</h2>${teachList(teach)}</section>` : ''}
    <section class="dsec" id="d-mynote"><h2>My study note</h2><label class="notebox"><span class="sr">My note on ${esc(ref)}</span><textarea rows="3" id="dnote" placeholder="What did you discover? Add #tags like #prophecy">${esc(MY.notes[ref]?.t || '')}</textarea></label>
      <div class="linkrow"><button class="btn ghost sm" id="dsave">${MY.verses[ref] ? '★ Saved' : '☆ Save verse'}</button><button class="btn ghost sm" data-go="versepic-${encodeURIComponent(ref)}">Share picture</button><button class="btn ghost sm" data-go="parallel-${bk.code}.${+ch || 1}">Compare translations</button></div></section>
  </div></section>`;
  $('#trclr')?.addEventListener('click', () => { sessionStorage.setItem('jom:trail', JSON.stringify([ref])); viewDeep(arg); });
  $('.dnav').onclick = e => { const a = e.target.closest('[data-jump]'); if (!a) return; e.preventDefault(); document.getElementById(a.dataset.jump)?.scrollIntoView({ behavior: PREF.rm ? 'auto' : 'smooth', block: 'start' }); };
  let tm; $('#dnote').oninput = e => { clearTimeout(tm); tm = setTimeout(() => { const t = e.target.value.trim(); if (t) MY.notes[ref] = { t, d: Date.now() }; else delete MY.notes[ref]; saveMy(); }, 400); };
  $('#dsave').onclick = async e => { if (MY.verses[ref]) delete MY.verses[ref]; else { let t = ''; try { const x = await bibleText(ref); t = x.verses?.map(z => z.t).join(' ') || x.text; } catch {} MY.verses[ref] = { t, d: Date.now() }; } saveMy(); e.currentTarget.textContent = MY.verses[ref] ? '★ Saved' : '☆ Save verse'; };
  // the verse in its surrounding context (two verses either side)
  (async () => { const lo = Math.max(1, (+v || 1) - 2), hi = Math.min(bk.counts[(+ch || 1) - 1] || (+v || 1), (+v || 1) + 2); const box = $('#dctx');
    try { const x = await bibleText(`${ck}:${lo}-${hi}`); box.innerHTML = `<p class="kicker">In context · ${esc(ck)}:${lo}–${hi}</p><p class="vtext">${(x.verses || []).map(z => `<span class="${z.v === +v ? 'dfocus' : 'dfade'}"><sup>${z.v}</sup>${esc(z.t)} </span>`).join('')}</p>`; } catch { box.remove(); } })();
  $$('[data-load]').forEach(async el => { try { const x = await bibleText(el.dataset.load); el.textContent = (x.verses?.map(z => z.t).join(' ') || x.text).trim(); } catch { el.textContent = ''; } });
  drawConnMap(ref);
  interlinearHTML(ref).then(h => { const d = $('#dwords'); if (d) d.innerHTML = h || '<p class="empty">Word-by-word data is not available for this verse yet.</p>'; }).catch(() => { const d = $('#dwords'); if (d) d.innerHTML = '<p class="empty">Word-by-word data is not available offline yet.</p>'; });
  (async () => { const box = $('#dbg'); let txt = ''; try { const x = await bibleText(ref); txt = x.verses?.map(z => z.t).join(' ') || x.text; } catch {} if (box) { await addDictChips(box, () => txt).catch(() => {}); if (!box.innerHTML.trim()) box.innerHTML = '<p class="small muted">No dictionary entries matched words in this verse.</p>'; }
    const who = $('#dwho'); if (!who) return; try { const idx = await peopleIndex(); const caps = new Set((txt.match(/\b[A-Z][a-z]{2,}\b/g) || []).filter(w => !/^(The|And|But|For|God|Lord|Behold|Then|When|This|That|Who|Which|Now|Yahweh|Jesus|Christ)$/.test(w)));
      const best = {}; for (const r of idx) { const nm = String(r[1]).split(/[ (]/)[0]; if (caps.has(nm) && (!best[nm] || (r[5] || 0) > (best[nm][5] || 0))) best[nm] = r; }
      const hit = /Jesus|Christ/.test(txt) ? idx.filter(r => /^Jesus\b/.test(r[1])).sort((a, b) => (b[5] || 0) - (a[5] || 0)).slice(0, 1) : []; const ppl = [...hit, ...Object.values(best)];
      who.innerHTML = ppl.length ? `<p class="kicker">People named in ${esc(ref)}</p><div class="chips">${ppl.map(r => `<button class="chip" data-go="person-${esc(r[0])}">${esc(r[1])}</button>`).join('')}</div><p class="small muted">Each person page traces them through the Bible: family, places, journeys and every verse that names them.</p>` : '<p class="small muted">No people are named in this verse.</p>'; } catch { who.innerHTML = ''; } })();
}
async function drawConnMap(ref) {
  const box = $('#cmap'); if (!box) return; const l1 = (await xrefsFor(ref)).slice(0, 8);
  if (!l1.length) { box.innerHTML = '<p class="empty">No cross-references are listed for this verse.</p>'; return; }
  const W = 360, H = 360, cx = W / 2, cy = H / 2, R = 132, pos = l1.map((r, i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / l1.length; return [cx + R * Math.cos(a), cy + R * Math.sin(a)]; });
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true">${pos.map(([x, y]) => `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}"/>`).join('')}</svg>
    <button class="cnode center ${isOT(ref) ? 'ot' : 'nt'}" style="left:50%;top:50%" data-peek="${esc(ref)}">${esc(ref)}</button>
    ${l1.map((r, i) => `<button class="cnode ${isOT(r) ? 'ot' : 'nt'}" style="left:${pos[i][0] / W * 100}%;top:${pos[i][1] / H * 100}%" data-peek="${esc(r)}">${esc(r)}</button>`).join('')}`;
  box.onclick = async e => { const b = e.target.closest('[data-peek]'); if (!b) return; $$('.cnode', box).forEach(n => n.setAttribute('aria-pressed', n === b)); const r = b.dataset.peek, pk = $('#cpeek'); pk.hidden = false;
    pk.innerHTML = `<p class="kicker">${esc(r)} · ${isOT(r) ? 'Old' : 'New'} Testament</p><p class="vtext" id="cpt"><span class="spin sk-on"></span></p><div class="linkrow">${r !== ref ? `<button class="btn sm" data-go="deep-${esc(readHash(r))}">Follow from here →</button>` : ''}<button class="btn ghost sm" data-go="read-${esc(readHash(r))}">Read in context</button><button class="btn ghost sm" data-verse="${esc(r)}">Verse tools</button></div>`;
    try { const x = await bibleText(r); $('#cpt').textContent = (x.verses?.map(z => z.t).join(' ') || x.text).trim(); } catch { $('#cpt').textContent = ''; } pk.scrollIntoView({ block: 'nearest', behavior: PREF.rm ? 'auto' : 'smooth' }); };
}


/* ======================================================================================
   ASK ABOUT THE BIBLE (#ask, #ask-Mat.3.4): the study helper (Google Gemini via the Supabase function "ask-bible").
   Integrity: every reference in an answer is checked against the Bible's real books, chapters and verse counts before it
   is shown; anything that doesn't exist is removed and the reader is told. Verse text always comes from the app's own Bibles.
   The buttons only appear once the function is deployed and switched on.
   ====================================================================================== */
let AI_READY = null;
async function aiReady() { if (AI_READY !== null) return AI_READY; try { const c = sessionStorage.getItem('jom:ai'); if (c) return AI_READY = c === '1'; } catch {}
  if (!(sbOn() && signedIn())) return false;
  try { const r = await fetch(SB.url.replace(/\/$/, '') + '/functions/v1/ask-bible', { method: 'POST', headers: { apikey: SB.anonKey, Authorization: 'Bearer ' + AUTH.access, 'Content-Type': 'application/json' }, body: '{}' }); AI_READY = r.status === 400; } catch { AI_READY = false; }
  try { sessionStorage.setItem('jom:ai', AI_READY ? '1' : '0'); } catch {} return AI_READY; }
let ASK_RE = null;
function refRegex() { if (ASK_RE) return ASK_RE; const names = [...conc.starts.map(b => b.name), 'Psalm', 'Song of Songs'].sort((a, b) => b.length - a.length).map(n => n.replace(/ /g, '\\s'));
  return ASK_RE = new RegExp(`\\b(?:${names.join('|')})\\s\\d{1,3}(?::\\d{1,3}(?:\\s?[-–]\\s?\\d{1,3})?)?`, 'g'); }
function checkRef(r) { const p = parseRef(String(r).replace(/–/g, '-').trim()); if (!p) return null; const nV = p.book.counts[p.ch - 1]; if (!nV) return null;
  if (/:/.test(r)) { if (p.v1 < 1 || p.v1 > nV) return null; const v2 = p.v2 && p.v2 < 999 ? Math.min(p.v2, nV) : p.v1; return `${p.book.name} ${p.ch}:${p.v1}${v2 > p.v1 ? '-' + v2 : ''}`; } return `${p.book.name} ${p.ch}`; }
function linkRefsIn(text, bad) { const tok = []; let t = String(text || '');
  // anything shaped like "Name 4:2" is checked against the real Bible, including names that are not books at all
  t = t.replace(/\b(?:[1-3]\s)?[A-Z][a-z]+(?:\sof\s[A-Z][a-z]+)?\s\d{1,3}:\d{1,3}(?:\s?[-–]\s?\d{1,3})?/g, m => { const ok = checkRef(m); tok.push(ok ? `<button class="vref" data-verse="${esc(ok)}">${esc(m)}</button>` : (bad.add(m), `<span class="badref" title="Not found in the Bible">${esc(m)}</span>`)); return `\u0000${tok.length - 1}\u0000`; });
  t = t.replace(refRegex(), m => { const ok = checkRef(m); tok.push(ok ? `<button class="vref" data-verse="${esc(ok)}">${esc(m)}</button>` : (bad.add(m), `<span class="badref">${esc(m)}</span>`)); return `\u0000${tok.length - 1}\u0000`; });
  return esc(t).replace(/\u0000(\d+)\u0000/g, (_, i) => tok[+i]); }
const KIND = { scripture: ['Scripture', 'What the Bible says'], background: ['Background', 'History and culture'], language: ['Original language', 'Hebrew / Greek'], prophecy: ['Prophecy', 'Promise and fulfilment'], interpretation: ['Interpretation', 'How Christians understand it'] };
const CTYPE = { quotation: 'Direct quotation', fulfilment: 'Fulfilment stated in Scripture', type: 'Pattern (type)', theme: 'Same theme', 'same event': 'Same event' };
async function viewAsk(arg) {
  setNav('read'); await loadConc().catch(() => {}); document.title = 'Ask about the Bible — Just One More Lord';
  const [c, ch, v] = String(arg || '').split('.'), bk = c && conc.byCode[c], ref = bk ? `${bk.name} ${+ch || 1}${v ? ':' + v : ''}` : '';
  const ready = await aiReady(); const H = []; let passText = '';
  const sugg = ref ? [`What does ${ref} mean?`, `What do the ${bk.i < 39 ? 'Hebrew' : 'Greek'} words in ${ref} mean?`, `Show me other Scriptures connected to ${ref}`, `How does ${ref} relate to the finished work of Christ?`, `What is the historical background of ${ref}?`]
    : ['Why did John the Baptist wear camel’s hair?', 'What does “grace” mean in the Greek?', 'Which prophecies did Jesus fulfil at his birth?', 'Who was Melchizedek?', 'What does “It is finished” mean?'];
  main.innerHTML = `<section class="band askband"><div class="wrap">
    ${ref ? `<div class="crumbs"><button data-go="deep-${esc(readHash(ref))}">← Explore ${esc(ref)}</button></div>` : ''}<p class="kicker">Bible study helper</p><h1>Ask about ${ref ? esc(ref) : 'the Bible'}</h1>
    ${ref ? `<div class="dctx"><p class="vtext" id="askpt"><span class="spin sk-on"></span></p></div>` : ''}
    ${ready ? `<form id="askf" class="askf"><label class="sr" for="askq">Your question</label><textarea id="askq" rows="2" maxlength="600" placeholder="Ask a question about ${ref ? esc(ref) : 'any verse, person, place or word'}…"></textarea><button class="btn" type="submit">Ask</button></form>
      <div class="chips" id="asks">${sugg.map(s => `<button class="chip" data-q="${esc(s)}">${esc(s)}</button>`).join('')}</div><div id="askout"></div>
      <p class="small muted askwarn">Answers are written by an AI (Google Gemini) and can be wrong. Every Bible reference is checked before it is shown, and the verse text always comes from the Bible itself — tap a reference to read it. Scripture is the final word.</p>`
    : `<p class="notice">${sbOn() && signedIn() ? 'The study helper is being set up and will appear here soon.' : 'Sign in to ask questions.'}</p>`}
  </div></section>`;
  if (ref) { try { const x = await bibleText(ref); passText = (x.verses?.map(z => z.t).join(' ') || x.text).trim(); $('#askpt').textContent = `“${passText}” — ${ref}`; } catch { $('#askpt')?.closest('.dctx').remove(); } }
  if (!ready) return;
  const ask = async q => { q = q.trim(); if (q.length < 3) return; const out = $('#askout'); const card = document.createElement('article'); card.className = 'askcard';
    card.innerHTML = `<p class="askq">${esc(q)}</p><p class="muted"><span class="spin sk-on"></span>Searching the Scriptures…</p>`; out.prepend(card); $('#askq').value = ''; card.scrollIntoView({ block: 'start', behavior: PREF.rm ? 'auto' : 'smooth' });
    let res; try { const r = await fetch(SB.url.replace(/\/$/, '') + '/functions/v1/ask-bible', { method: 'POST', headers: { apikey: SB.anonKey, Authorization: 'Bearer ' + AUTH.access, 'Content-Type': 'application/json' }, body: JSON.stringify({ question: q, passage: ref, text: passText, history: H }) }); res = await r.json(); } catch { res = { error: 'No connection. Please try again.' } }
    if (!res?.answer) { card.innerHTML = `<p class="askq">${esc(q)}</p><p class="notice warn">${esc(res?.error || 'Something went wrong. Please try again.')}</p>`; return; }
    const A = res.answer, bad = new Set(), chips = rs => { const ok = [...new Set((rs || []).map(checkRef).filter(Boolean))]; (rs || []).filter(r => !checkRef(r)).forEach(r => bad.add(r)); return ok.length ? `<div class="chips">${ok.map(r => `<button class="chip xr" data-verse="${esc(r)}">${esc(r)}</button>`).join('')}</div>` : ''; };
    const conns = (A.connections || []).map(x => ({ ...x, f: checkRef(x.from), t: checkRef(x.to) })).filter(x => { if (!x.f || !x.t) { bad.add(x.from); bad.add(x.to); return false; } return true; });
    card.innerHTML = `<p class="askq">${esc(q)}</p><p class="asksum">${linkRefsIn(A.summary || '', bad)}</p>
      ${(A.sections || []).map(s => `<section class="asksec k-${esc(s.kind)}"><p class="kicker"><span class="kbadge">${esc((KIND[s.kind] || [s.kind])[0])}</span> ${esc(s.title)}</p><p>${linkRefsIn(s.body, bad)}</p>${chips(s.refs)}</section>`).join('')}
      ${conns.length ? `<section class="asksec"><p class="kicker"><span class="kbadge">Connections</span> How these passages link</p>${conns.map(x => `<div class="askconn"><button class="vref" data-verse="${esc(x.f)}">${esc(x.f)}</button><span aria-hidden="true">→</span><button class="vref" data-verse="${esc(x.t)}">${esc(x.t)}</button><span class="tag">${esc(CTYPE[x.type] || x.type)}</span><p class="small">${linkRefsIn(x.why || '', bad)}</p></div>`).join('')}<button class="btn ghost sm" data-go="deep-${esc(readHash(conns[0].f))}">Open the connection map</button></section>` : ''}
      ${A.views ? `<section class="asksec k-interpretation"><p class="kicker"><span class="kbadge">Different views</span></p><p>${linkRefsIn(A.views, bad)}</p></section>` : ''}
      ${A.uncertain ? `<p class="small muted"><b>Not certain:</b> ${linkRefsIn(A.uncertain, bad)}</p>` : ''}
      ${bad.size ? `<p class="small notice warn">${bad.size} reference${bad.size > 1 ? 's' : ''} in this answer could not be found in the Bible and ${bad.size > 1 ? 'were' : 'was'} not linked: ${[...bad].filter(Boolean).map(esc).join(', ')}.</p>` : ''}
      ${(A.followups || []).length ? `<p class="kicker" style="margin-top:12px">Keep exploring</p><div class="chips">${A.followups.slice(0, 4).map(f => `<button class="chip" data-q="${esc(f)}">${esc(f)}</button>`).join('')}</div>` : ''}
      <div class="linkrow" style="margin-top:10px">${ref ? `<button class="btn ghost sm" data-asksave>Save to my note on ${esc(ref)}</button>` : ''}<button class="btn ghost sm" data-askreport>Report a mistake</button></div>`;
    H.push({ q, a: JSON.stringify(A).slice(0, 2000) });
    $('[data-asksave]', card)?.addEventListener('click', e => { const prev = MY.notes[ref]?.t || ''; MY.notes[ref] = { t: (prev ? prev + '\n\n' : '') + `Q: ${q}\n${A.summary || ''} #study`, d: Date.now() }; saveMy(); e.currentTarget.textContent = '✓ Saved to your note'; });
    $('[data-askreport]', card).addEventListener('click', async e => { const why = prompt('What is wrong with this answer?'); if (why == null) return; try { await sbFetch('/rest/v1/ai_reports', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ question: q, answer: A, reason: why.slice(0, 1000) }) }); e.target.textContent = '✓ Thank you, reported'; } catch { toast('Could not send the report'); } }); };
  $('#askf').onsubmit = e => { e.preventDefault(); ask($('#askq').value); };
  main.addEventListener('click', e => { const b = e.target.closest('[data-q]'); if (b) ask(b.dataset.q); });
}
async function addAskButtons() { if (!(await aiReady())) return; document.documentElement.classList.add('aion'); }

/* ---------- extras switched on in js/config.js ---------- */
(() => {
  if (CFG.cloudflareToken) { const s = document.createElement('script'); s.defer = true; s.src = 'https://static.cloudflareinsights.com/beacon.min.js'; s.setAttribute('data-cf-beacon', JSON.stringify({ token: CFG.cloudflareToken })); document.head.append(s); }
  const f = $('.foot-in > div'); if (f && (CFG.donateUrl || CFG.whatsappChannel)) f.insertAdjacentHTML('beforeend', `<div class="linkrow">${CFG.whatsappChannel ? `<a class="btn ghost sm" href="${esc(CFG.whatsappChannel)}" target="_blank" rel="noopener">Follow on WhatsApp</a>` : ''}${CFG.donateUrl ? `<a class="btn sm" href="${esc(CFG.donateUrl)}" target="_blank" rel="noopener">❤ Support this app</a>` : ''}</div>`);
  if (location.hash.includes('access_token=') || location.hash.includes('error_description=')) handleAuthRedirect();
  profileBtn(); if (sbOn() && signedIn()) setTimeout(pullProfile, 1500);
})();

/* ======================================================================================
   PEOPLE OF THE BIBLE: a searchable profile for all 3,000+ named people.
   Data: Theographic Bible Metadata (CC BY-SA 4.0) and Easton's Bible Dictionary (1897, public domain), built in CI.
   ====================================================================================== */
let PIDX = null; const PSH = {};
async function peopleIndex() { if (PIDX) return PIDX; try { const r = await fetch('data/people/index.json'); if (!r.ok) throw 0; PIDX = await r.json(); } catch { PIDX = []; } return PIDX; }
async function personData(slug) { const row = (await peopleIndex()).find(r => r[0] === slug); if (!row) return null; const L = row[6];
  if (!PSH[L]) PSH[L] = fetch(`data/people/${L}.json`).then(r => r.ok ? r.json() : {}).catch(() => ({})); return (await PSH[L])[slug] || null; }
const pyr = y => y == null ? '' : y < 0 ? `${-y} BC` : `AD ${y}`;
const normName = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z ]/g, '');
function personMatches(q, idx, n = 30) { q = normName(q).trim(); if (!q) return [];
  const sc = r => { const nm = normName(r[1]), al = normName(r[2]); if (nm === q) return 100; if (nm.startsWith(q)) return 60; if (al.split(/\s*,?\s+/).includes(q)) return 50; if (nm.includes(q)) return 30; if (al.includes(q)) return 20; return 0; };
  return idx.map(r => [r, sc(r)]).filter(x => x[1]).sort((a, b) => b[1] - a[1] || b[0][5] - a[0][5]).slice(0, n).map(x => x[0]); }
const prow = r => `<button class="ritem" data-go="person-${esc(r[0])}"><div><b>${esc(r[7] || r[1])}</b><span>${r[2] ? 'Also: ' + esc(r[2].split(',').slice(0, 4).join(', ')) + ' · ' : ''}${esc(r[4])}${r[4].length >= 110 ? '…' : ''}</span></div><span class="tag">${r[5]} verse${r[5] === 1 ? '' : 's'}</span></button>`;
async function viewPeople(q) {
  setNav(''); document.title = 'People of the Bible — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">Who's who in the Bible</p><h1>People of the Bible</h1><p>Look up anyone named in the Bible — over 3,000 people. Each profile brings together their family, dates and age, where they were born, lived and died on a map, their journeys, life events, every verse that mentions them and a biography.</p></div></div>
    <form class="bigsearch" id="pform" role="search" style="max-width:640px"><label class="sr" for="pq">Search for a person</label><input id="pq" type="search" placeholder="Try Abraham, Ruth, David, Mary, Paul…" value="${esc(q || '')}" autocomplete="off"><button class="btn" type="submit">Search</button></form>
    <div id="pres" style="margin-top:18px"><p class="muted"><span class="spin sk-on"></span>Loading people…</p></div></div></section>`;
  const idx = await peopleIndex();
  if (!idx.length) { $('#pres').innerHTML = '<p class="empty">The people data is not available yet. It is added automatically the next time the site is published.</p>'; return; }
  const show = v => { const m = personMatches(v, idx); $('#pres').innerHTML = v.trim() ? (m.length ? `<p class="small muted">${m.length >= 30 ? 'Top 30 matches' : m.length + ' match' + (m.length === 1 ? '' : 'es')}</p><div class="rlist">${m.map(prow).join('')}</div>` : '<p class="empty">No one by that name. Try another spelling.</p>')
    : `<h2 class="libh" style="margin-top:6px">Most mentioned</h2><div class="rlist">${idx.filter(r => r[0] !== 'god_1324').slice(0, 24).map(prow).join('')}</div>
      <h2 class="libh">Browse A–Z</h2><div class="chips">${[...new Set(idx.map(r => r[1][0].toUpperCase()))].sort().map(L => `<button class="chip" data-az="${L}">${L}</button>`).join('')}</div><div id="paz" style="margin-top:12px"></div>`;
    $$('[data-az]').forEach(b => b.onclick = () => { $$('[data-az]').forEach(x => x.setAttribute('aria-pressed', x === b)); $('#paz').innerHTML = `<div class="rlist">${idx.filter(r => r[1][0].toUpperCase() === b.dataset.az).sort((a, c) => a[1].localeCompare(c[1])).map(prow).join('')}</div>`; }); };
  let tm; $('#pq').oninput = e => { clearTimeout(tm); tm = setTimeout(() => show(e.target.value), 150); };
  $('#pform').onsubmit = e => { e.preventDefault(); show($('#pq').value); }; show(q || '');
}
const placeByName = n => { const k = normName(n); return PLACES.find(p => [p.n, p.bn, p.mn, ...(p.alt || [])].some(x => normName(x) === k)); };
async function viewPerson(slug) {
  setNav(''); main.innerHTML = `<section class="band"><div class="wrap"><p class="muted"><span class="spin sk-on"></span>Loading profile…</p></div></section>`;
  const d = await personData(slug); if (!d) { main.innerHTML = `<section class="band"><div class="wrap"><h1>Person not found</h1><p><button class="inl" data-go="people">Search the people of the Bible</button></p></div></section>`; return; }
  const name = d.t || d.n; document.title = `${name} — People of the Bible — Just One More Lord`; track('visited', 'person:' + slug);
  const link = x => `<button class="chip" data-go="person-${esc(x[0])}">${esc(x[1])}</button>`;
  const fam = [['Father', d.f], ['Mother', d.m], [d.g === 'Female' ? 'Husband' : d.g === 'Male' ? 'Wife / wives' : 'Spouse', d.sp], ['Brothers and sisters', d.sib], ['Children', d.ch]].filter(x => x[1].length);
  const vrefs = d.v.map(osisToRef); const first = vrefs[0], last = vrefs[vrefs.length - 1];
  const nm = [d.n, ...d.a].map(normName); const js = JOURNEYS.filter(j => nm.some(x => x.length > 2 && new RegExp('\\b' + x + 's?\\b').test(normName(j.n))));
  const facts = [d.b != null && ['Born', `${pyr(d.b)}${d.bp ? ' · ' + d.bp.n : ''}`], d.b == null && d.bp && ['Birthplace', d.bp.n], d.x != null && ['Died', `${pyr(d.x)}${d.dp ? ' · ' + d.dp.n : ''}`], d.x == null && d.dp && ['Place of death', d.dp.n],
    d.age != null && d.age > 0 && ['Age at death', `${d.age} years`], d.g && ['Gender', d.g], d.a.length && ['Also called', d.a.slice(0, 8).join(', ')], d.gr.length && ['Groups', d.gr.join(', ')],
    d.w.length && ['Wrote', d.w.join(', ')], ['Mentioned', `${d.vc} verse${d.vc === 1 ? '' : 's'}${first ? ` · first in ${first}` : ''}${last && last !== first ? `, last in ${last}` : ''}`], (d.y0 != null) && ['Appears in history', d.y0 === d.y1 ? pyr(d.y0) : `${pyr(d.y0)} – ${pyr(d.y1)}`]].filter(Boolean);
  main.innerHTML = `<section class="phero person"><div class="wrap in"><div class="crumbs"><button data-go="people">People of the Bible</button> › ${esc(d.n)}</div><p class="kicker">${esc(d.gr[0] || (d.g === 'Female' ? 'Woman of the Bible' : d.g === 'Male' ? 'Man of the Bible' : 'Named in the Bible'))}</p>
      <h1>${esc(name)}</h1><p class="sub">${d.a.length ? 'Also called ' + esc(d.a.slice(0, 5).join(', ')) : ''}</p>
      <div class="ptools"><button class="pill" id="pshare">${ICON.share}<span>Share</span></button><button class="pill" id="porig">Hebrew / Greek name</button><button class="pill" id="pless">Add to lesson</button></div><div id="porigbox"></div></div></section>
    <section class="sec"><div class="wrap"><div class="facts pfacts">${facts.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>
      ${d.b != null || d.x != null ? '<p class="small muted">Dates follow a traditional Bible chronology and are approximate; scholars differ, especially for the earliest periods.</p>' : ''}</div></section>
    ${fam.length ? `<section class="sec"><div class="wrap"><h2>Family</h2><div class="famgrid">${fam.map(([k, list]) => `<div class="panel"><p class="kicker">${k}</p><div class="chips">${list.map(link).join('')}</div></div>`).join('')}</div></div></section>` : ''}
    ${d.pl.length || d.bp || d.dp ? `<section class="sec"><div class="wrap"><h2>Where ${esc(d.n)} lived and travelled</h2><p class="muted">Places named in the same verses as ${esc(d.n)}${d.bp ? ', with the birthplace' : ''}${d.dp ? ' and place of death' : ''} highlighted.</p><div class="mapbox tall" id="pmap"></div>
      <div class="maplegend">${d.bp ? '<span><span class="dot" style="background:#fff;color:#ff3ec8"></span> Born</span>' : ''}${d.dp ? '<span><span class="dot" style="background:#ff7a3d;color:#ff7a3d"></span> Died</span>' : ''}<span><span class="dot" style="background:#00d1ff;color:#00d1ff"></span> Places in the story</span></div>
      <div class="chips" style="margin-top:12px">${d.pl.slice(0, 18).map(x => { const pp = placeByName(x.n); return pp ? `<button class="chip" data-go="place-${pp.id}">${esc(x.n)} · ${x.c}</button>` : `<span class="chip static">${esc(x.n)} · ${x.c}</span>`; }).join('')}</div></div></section>` : ''}
    ${js.length ? `<section class="sec"><div class="wrap"><h2>Journeys</h2><div class="rlist">${js.map(j => `<div class="ritem"><div><b>${esc(j.n)}</b><span>${esc(j.ref)} · ${j.stops.length} stages · ≈ ${fmtKm(journeyKm(j))}</span></div><span class="linkrow"><button class="btn sm" data-go="journey-${j.id}">Map</button><button class="btn ghost sm" data-go="fly-${j.id}">3D</button></span></div>`).join('')}</div></div></section>` : ''}
    ${d.tl.length ? `<section class="sec"><div class="wrap"><h2>Life events</h2><ol class="ptl">${d.tl.map(e => `<li><span class="yr">${e.y != null ? pyr(e.y) : ''}</span><div><b>${esc(e.t)}</b>${e.r ? ` <button class="vref sm" data-verse="${esc(e.r)}">${esc(e.r)}</button>` : ''}</div></li>`).join('')}</ol></div></section>` : ''}
    ${d.bio || d.ea ? `<section class="sec"><div class="wrap prose"><h2>Biography</h2>${d.bio ? d.bio.split(/\n+/).map(p => `<p>${esc(p)}</p>`).join('') : ''}
      ${d.ea ? `<details class="easton"${d.bio ? '' : ' open'}><summary>Easton's Bible Dictionary (1897)</summary>${d.ea.split(/\n+/).map(p => `<p>${esc(p)}</p>`).join('')}</details>` : ''}</div></section>` : ''}
    ${d.bk.length ? `<section class="sec"><div class="wrap"><h2>Where ${esc(d.n)} appears in the Bible</h2><div class="bkbars">${d.bk.map(([b, c]) => `<div><span>${esc(b)}</span><i style="width:${Math.max(4, 100 * c / d.bk[0][1])}%"></i><b>${c}</b></div>`).join('')}</div></div></section>` : ''}
    <section class="sec"><div class="wrap"><h2>Every verse that mentions ${esc(d.n)} <span class="small muted">(${vrefs.length})</span></h2><div class="chips" id="pverses">${vrefs.slice(0, 40).map(r => `<button class="chip xr" data-verse="${esc(r)}">${esc(r)}</button>`).join('')}</div>
      ${vrefs.length > 40 ? `<button class="btn ghost sm" id="pmore" style="margin-top:10px">Show all ${vrefs.length}</button>` : ''}</div></section>
    <section class="sec"><div class="wrap"><p class="small muted">Profile data: <a href="https://theographic.netlify.app/" target="_blank" rel="noopener">Theographic Bible Metadata</a> by Robert Rouse (CC BY-SA 4.0) and Easton's Bible Dictionary (1897, public domain). Places are shown where the dataset has coordinates.</p></div></section>`;
  $('#pless').onclick = () => lessonAdd({ k: 'person', ref: slug, t: name }); try { connectPerson(d, slug); } catch (e) { console.warn(e); }
  $('#pmore')?.addEventListener('click', e => { $('#pverses').innerHTML = vrefs.map(r => `<button class="chip xr" data-verse="${esc(r)}">${esc(r)}</button>`).join(''); e.target.remove(); });
  $('#pshare').onclick = () => shareIt({ title: `${name} — People of the Bible`, text: `${name}: ${(d.bio || d.ea).slice(0, 180)}…`, hash: 'person-' + slug });
  $('#porig').onclick = async () => { const box = $('#porigbox'); box.innerHTML = '<p class="small muted"><span class="spin"></span>Looking in the Hebrew and Greek lexicons…</p>';
    try { await loadConc(); const keys = conc.keys.filter(k => { const L = conc.lex[k]; return L && nm.includes(normName(L[3])); }).slice(0, 6);
      box.innerHTML = keys.length ? `<div class="chips" style="margin-top:10px">${keys.map(k => `<button class="chip" data-go="strong-${k}"><span class="${k[0] === 'H' ? 'heb' : 'grk'}">${esc(conc.lex[k][0])}</span> · ${esc(conc.lex[k][1])} · ${k}</button>`).join('')}</div>` : '<p class="small muted">No exact match in the lexicon for this name.</p>'; }
    catch { box.innerHTML = '<p class="small muted">The lexicon could not be loaded.</p>'; } };
  if ($('#pmap')) { const mk = d.pl.filter(x => x.lat && x.lon).map(x => { const pp = placeByName(x.n); return { lat: x.lat, lon: x.lon, label: x.n, sub: `${x.c} verse${x.c === 1 ? '' : 's'} with ${d.n}`, kind: 'place', go: pp ? 'place-' + pp.id : undefined }; });
    if (d.bp?.lat) mk.unshift({ lat: d.bp.lat, lon: d.bp.lon, label: 'Born: ' + d.bp.n, kind: 'main' }); if (d.dp?.lat) mk.unshift({ lat: d.dp.lat, lon: d.dp.lon, label: 'Died: ' + d.dp.n, kind: 'disc' });
    if (mk.length) makeMap($('#pmap'), { markers: mk, maxZoom: 9 }); else $('#pmap').closest('.sec').remove(); }
}
async function addPeopleAnswers(q) { if (!q || q.length < 2) return; const idx = await peopleIndex(); const m = personMatches(q.replace(/^(who (was|is)|tell me about)\s+/i, '').replace(/\?$/, ''), idx, 4).filter(r => r[0] !== 'god_1324'); const h1 = $('main h1'); if (!m.length || !h1) return;
  const html = `<div class="scat" data-cat="people"><h2 class="libh">People of the Bible</h2><div class="rlist">${m.map(prow).join('')}</div></div>`;
  const first = $('main .scat[data-cat="bible"]'); if (first) first.insertAdjacentHTML('afterend', html); else h1.insertAdjacentHTML('afterend', `<div class="answers"><p class="kicker">People</p><div class="rlist">${m.map(prow).join('')}</div></div>`); }

/* ---------- the age of mankind: from Adam to the apostles (traditional Bible chronology) ---------- */
async function viewChronology() {
  setNav('timeline'); document.title = 'From Adam to today — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap"><p class="muted"><span class="spin sk-on"></span>Loading…</p></div></section>`;
  const idx = await peopleIndex(); const dated = idx.filter(r => r[8] != null && r[9] != null && r[9] > r[8]).sort((a, b) => a[8] - b[8]);
  if (!dated.length) { main.innerHTML = `<section class="band"><div class="wrap"><p class="empty">The people data is not available yet.</p></div></section>`; return; }
  const adam = dated.find(r => r[1] === 'Adam') || dated[0]; const creation = adam[8], nowY = new Date().getFullYear(), sinceCreation = nowY - creation - (creation < 0 ? 1 : 0);
  const lastY = Math.max(...idx.map(r => r[10] ?? -9999)); const Y0 = creation, Y1 = Math.max(100, lastY), span = Y1 - Y0;
  const pct = y => (100 * (y - Y0) / span).toFixed(2);
  const byName = n => dated.find(r => r[1] === n);
  const facts = []; const ov = (a, b) => { const A = byName(a), B = byName(b); if (!A || !B) return; const o = Math.min(A[9], B[9]) - Math.max(A[8], B[8]); if (o > 0) facts.push(`${a} and ${b} were alive at the same time for about ${o} years.`); };
  ov('Adam', 'Methuselah'); ov('Methuselah', 'Noah'); ov('Adam', 'Lamech'); ov('Shem', 'Abraham'); ov('Noah', 'Abraham'); ov('Shem', 'Isaac'); ov('Shem', 'Israel');
  const flood = byName('Noah') ? byName('Noah')[8] + 600 : null;
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">The age of mankind in the Bible</p><h1>From Adam to today</h1><p>Adding up the ages in the Bible's genealogies (Genesis 5 and 11) and the reigns of the kings gives a traditional date for creation and for each generation since. This page follows the chronology used by Theographic, which is close to Archbishop James Ussher's famous 1650 calculation.</p></div><div class="linkrow"><button class="btn ghost sm" data-go="timeline">Timeline</button><button class="btn ghost sm" data-go="people">People</button></div></div>
    <div class="statrow"><div><b>${pyr(creation)}</b><span>creation of Adam (traditional)</span></div><div><b>≈ ${sinceCreation.toLocaleString()}</b><span>years from Adam to ${nowY}</span></div>${flood ? `<div><b>${pyr(flood)}</b><span>the Flood (Noah aged 600)</span></div>` : ''}<div><b>${(-creation - 4 + 1).toLocaleString()}</b><span>years from Adam to Jesus' birth</span></div></div>
    <h2 class="libh">Lifespans from Adam to Jesus</h2><p class="small muted">Each bar shows a life from birth to death. Tap a name for the full profile.</p>
    <div class="lifechart">${dated.map(r => `<button class="life" data-go="person-${esc(r[0])}" title="${esc(r[1])}: ${pyr(r[8])} – ${pyr(r[9])}"><span class="lname">${esc(r[1])}<small>${r[9] - r[8]} yrs · ${pyr(r[8])}</small></span><span class="ltrack"><i style="left:${pct(r[8])}%;width:${Math.max(.6, 100 * (r[9] - r[8]) / span).toFixed(2)}%"></i></span></button>`).join('')}
      <div class="laxis">${[-4000, -3000, -2000, -1000, 0].filter(y => y >= Y0).map(y => `<span style="left:${pct(y)}%">${y === 0 ? 'BC | AD' : pyr(y)}</span>`).join('')}</div></div>
    ${facts.length ? `<h2 class="libh">Did you know?</h2><ul class="dyk">${facts.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
    <h2 class="libh">Different ways Christians read these numbers</h2><div class="prose"><ul>
      <li><b>Traditional (Ussher) chronology:</b> reads the genealogies as complete and adds them up to creation in about ${-creation} BC — the dates used on this page.</li>
      <li><b>Septuagint chronology:</b> the ancient Greek Old Testament gives longer ages in Genesis 5 and 11, placing creation around 5500 BC.</li>
      <li><b>Gaps in the genealogies:</b> many scholars note that biblical genealogies sometimes skip generations (compare Matthew 1:8 with 1 Chronicles 3:11-12), so the total may be longer.</li>
      <li><b>Science:</b> mainstream science dates the universe at about 13.8 billion years and modern humans at about 300,000 years; many Christians read Genesis 1–11 in ways that fit these dates.</li></ul>
      <p class="small muted">Dates before about 1000 BC are approximate and debated. Birth and death years and ages come from Theographic Bible Metadata (CC BY-SA 4.0), which derives them from the ages given in Scripture.</p></div></div></section>`;
}

/* ======================================================================================
   STUDY TOOLS: commentaries, topical Bible, Bible dictionary, prophecy & fulfilment, Gospel harmony.
   ====================================================================================== */
const USFM = ['GEN','EXO','LEV','NUM','DEU','JOS','JDG','RUT','1SA','2SA','1KI','2KI','1CH','2CH','EZR','NEH','EST','JOB','PSA','PRO','ECC','SNG','ISA','JER','LAM','EZK','DAN','HOS','JOL','AMO','OBA','JON','MIC','NAM','HAB','ZEP','HAG','ZEC','MAL','MAT','MRK','LUK','JHN','ACT','ROM','1CO','2CO','GAL','EPH','PHP','COL','1TH','2TH','1TI','2TI','TIT','PHM','HEB','JAS','1PE','2PE','1JN','2JN','3JN','JUD','REV'];
const COMMS_NOTE = 'Classic commentaries from historic writers with a range of views. Read them alongside the Grace lens.';
const COMMS = [['matthew-henry', 'Matthew Henry (1706)'], ['jamieson-fausset-brown', 'Jamieson, Fausset & Brown (1871)'], ['adam-clarke', 'Adam Clarke (1832)'], ['john-gill', 'John Gill (1763)'], ['keil-delitzsch', 'Keil & Delitzsch (OT, 1891)'], ['tyndale', 'Tyndale Open Study Notes']];
const curComm = () => { const c = localStorage.getItem('jom:comm'); return COMMS.some(x => x[0] === c) ? c : 'matthew-henry'; };
const flat = x => typeof x === 'string' ? x : Array.isArray(x) ? x.map(flat).join(' ') : x && typeof x === 'object' ? (x.text != null ? flat(x.text) : x.content != null ? flat(x.content) : x.lineBreak ? '\n' : '') : '';
async function commentaryChapter(bookIdx, ch, id = curComm()) {
  const url = `https://bible.helloao.org/api/c/${id}/${USFM[bookIdx]}/${ch}.json`;
  const j = await getJSON(url, { timeout: 15000 }); const c = j?.chapter || j;
  const out = []; if (c?.introduction) out.push({ v: 0, t: flat(c.introduction) });
  for (const it of c?.content || []) { if (it.type === 'verse' || it.number != null) { const t = flat(it.content).replace(/\s+\n/g, '\n').trim(); if (t) out.push({ v: +it.number || 0, t }); } else if (it.type === 'heading') out.push({ v: -1, t: flat(it.content) }); }
  return out;
}
async function commentaryHTML(bookIdx, ch, verse) {
  try { const items = await commentaryChapter(bookIdx, ch); if (!items.length) throw 0;
    let use = items; if (verse) { const before = items.filter(x => x.v > 0 && x.v <= verse); const at = before.length ? before[before.length - 1].v : null; use = items.filter(x => x.v === at); if (!use.length) use = items.filter(x => x.v === 0); }
    return use.map(x => x.v === -1 ? `<h4>${esc(x.t)}</h4>` : `<div class="cmnt">${x.v > 0 ? `<b class="cv">v. ${x.v}</b>` : ''}${x.t.split(/\n+/).map(p => `<p>${esc(p)}</p>`).join('')}</div>`).join('');
  } catch { return `<p class="small muted">The commentary could not be loaded (it needs an internet connection). <a href="https://www.ccel.org/study/${encodeURIComponent((conc.starts?.[bookIdx]?.name || '') + ' ' + ch)}" target="_blank" rel="noopener">Read it on CCEL ↗</a></p>`; }
}
const commPicker = () => `<label class="sr" for="commSel">Commentary</label><select id="commSel" class="commsel">${COMMS.map(([k, n]) => `<option value="${k}"${k === curComm() ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select>`;

/* ---------- topical Bible (Nave's) ---------- */
let TIDX = null; const TSH = {};
async function topicIndex() { if (TIDX) return TIDX; try { TIDX = await (await fetch('data/topics/index.json')).json(); } catch { TIDX = []; } return TIDX; }
async function topicData(subj) { const row = (await topicIndex()).find(r => r[0] === subj); if (!row) return null; if (!TSH[row[2]]) TSH[row[2]] = fetch(`data/topics/${row[2]}.json`).then(r => r.json()).catch(() => ({})); return (await TSH[row[2]])[subj]; }
const tcase = s => s.toLowerCase().replace(/(^|[\s(-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
function topicMatches(q, idx, n = 30) { q = q.trim().toUpperCase(); if (!q) return []; const sc = r => r[0] === q ? 100 : r[0].startsWith(q) ? 60 : r[0].includes(q) ? 30 : 0;
  return idx.map(r => [r, sc(r)]).filter(x => x[1]).sort((a, b) => b[1] - a[1] || b[0][1] - a[0][1]).slice(0, n).map(x => x[0]); }
const POPULAR_TOPICS = ['LOVE', 'FAITH', 'PRAYER', 'FORGIVENESS', 'HOPE', 'PEACE', 'JOY', 'FEAR', 'GRACE', 'SALVATION', 'HEALING', 'MARRIAGE', 'CHILDREN', 'WISDOM', 'HUMILITY', 'PATIENCE', 'REPENTANCE', 'HOLY SPIRIT', 'HEAVEN', 'WORSHIP', 'GIVING', 'FRIENDSHIP'];
async function viewTopics(q) {
  setNav('read'); document.title = 'Topical Bible — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">Nave's Topical Bible</p><h1>Find what the Bible says about…</h1><p>Over 5,000 topics with 100,000 verses, arranged by Orville Nave. Search a subject — love, anxiety, money, marriage, leadership — and open every verse.</p></div></div>
    <form class="bigsearch" id="tform" role="search" style="max-width:640px"><label class="sr" for="tq">Topic</label><input id="tq" type="search" placeholder="Search a topic…" value="${esc(q || '')}" autocomplete="off"><button class="btn" type="submit">Search</button></form><div id="tres" style="margin-top:18px"></div></div></section>`;
  const idx = await topicIndex(); if (!idx.length) { $('#tres').innerHTML = '<p class="empty">The topical Bible is added the next time the site is published.</p>'; return; }
  const show = v => { const m = topicMatches(v, idx); $('#tres').innerHTML = v.trim() ? (m.length ? `<div class="rlist">${m.map(r => `<button class="ritem" data-go="topic-${encodeURIComponent(r[0])}"><div><b>${esc(tcase(r[0]))}</b></div><span class="tag">${r[1]} verses</span></button>`).join('')}</div>` : '<p class="empty">No topic found. Try a simpler word.</p>')
    : `<h2 class="libh" style="margin-top:4px">Popular topics</h2><div class="chips">${POPULAR_TOPICS.filter(t => idx.some(r => r[0] === t)).map(t => `<button class="chip" data-go="topic-${encodeURIComponent(t)}">${esc(tcase(t))}</button>`).join('')}</div>`; };
  let tm; $('#tq').oninput = e => { clearTimeout(tm); tm = setTimeout(() => show(e.target.value), 150); }; $('#tform').onsubmit = e => { e.preventDefault(); show($('#tq').value); }; show(q || '');
}
async function viewTopic(subj) {
  setNav('read'); subj = decodeURIComponent(subj); const lines = await topicData(subj); document.title = `${tcase(subj)} — Topical Bible`;
  if (!lines) { main.innerHTML = `<section class="band"><div class="wrap"><h1>Topic not found</h1><p><button class="inl" data-go="topics">Search topics</button></p></div></section>`; return; }
  const total = lines.reduce((s, l) => s + l[2].length, 0);
  main.innerHTML = `<section class="band"><div class="wrap"><div class="crumbs"><button data-go="topics">Topical Bible</button> › ${esc(tcase(subj))}</div><h1>${esc(tcase(subj))}</h1><p class="muted">${total} verses in Nave's Topical Bible. Tap a verse to read it.</p>
    <div class="linkrow"><button class="btn ghost sm" id="tshare">${ICON.share} Share</button><button class="btn ghost sm" id="tsermon">Add to my lesson</button></div>
    <div class="topic">${lines.map(([ind, label, refs, see]) => see ? `<p class="tsee${ind ? ' ind' : ''}">See: ${see.map(s => `<button class="inl" data-go="topic-${encodeURIComponent(s.toUpperCase().replace(/[.,]$/, ''))}">${esc(tcase(s))}</button>`).join(', ')}</p>`
      : `<div class="tline${ind ? ' ind' : ''}">${label ? `<b>${esc(label)}</b>` : ''}${refs.length ? `<div class="chips">${refs.map(r => `<button class="chip xr" data-verse="${esc(r)}">${esc(r)}</button>`).join('')}</div>` : ''}</div>`).join('')}</div>
    <p class="small muted">Nave's Topical Bible (public domain); digital edition from Bible-Data by Brady Stephenson (CC BY 4.0).</p></div></section>`;
  $('#tshare').onclick = () => shareIt({ title: `What the Bible says about ${tcase(subj)}`, text: `${total} verses on ${tcase(subj)}`, hash: 'topic-' + encodeURIComponent(subj) });
  $('#tsermon').onclick = () => lessonAdd({ k: 'topic', t: tcase(subj), ref: subj });
}

/* ---------- Bible dictionary (Easton's + Hitchcock's names) ---------- */
let DIDX = null; const DSH = {};
async function dictIndex() { if (DIDX) return DIDX; try { DIDX = await (await fetch('data/dict/index.json')).json(); } catch { DIDX = []; } return DIDX; }
async function dictEntry(term) { const k = term.toLowerCase(); const row = (await dictIndex()).find(r => r[0].toLowerCase() === k); if (!row) return null; if (!DSH[row[1]]) DSH[row[1]] = fetch(`data/dict/${row[1]}.json`).then(r => r.json()).catch(() => ({})); return (await DSH[row[1]])[k]; }
function dictHTML(e) { return `${e.h ? `<p class="dmean"><span class="kicker">Name meaning (Hitchcock)</span><br>${esc(e.h)}</p>` : ''}${e.e.map((t, i) => `<div class="dent">${e.e.length > 1 ? `<p class="kicker">${i + 1}.</p>` : ''}${t.split(/\n+/).map(p => `<p>${esc(p)}</p>`).join('')}</div>`).join('')}`; }
async function viewDictionary(q) {
  setNav('read'); document.title = 'Bible dictionary — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">Easton's Bible Dictionary · Hitchcock's Bible Names</p><h1>Bible dictionary</h1><p>Nearly 5,000 entries: people, places, customs, objects and ideas of the Bible, plus the meaning of 2,600 Bible names.</p></div></div>
    <form class="bigsearch" id="dform" role="search" style="max-width:640px"><label class="sr" for="dq">Word</label><input id="dq" type="search" placeholder="Look up a word, e.g. Ark, Tabernacle, Pharisee…" value="${esc(q || '')}" autocomplete="off"><button class="btn" type="submit">Look up</button></form><div id="dres" style="margin-top:18px"></div></div></section>`;
  const idx = await dictIndex(); if (!idx.length) { $('#dres').innerHTML = '<p class="empty">The dictionary is added the next time the site is published.</p>'; return; }
  const show = v => { v = v.trim().toLowerCase(); const m = v ? idx.filter(r => r[0].toLowerCase().startsWith(v)).slice(0, 40).concat(v.length > 2 ? idx.filter(r => !r[0].toLowerCase().startsWith(v) && r[0].toLowerCase().includes(v)).slice(0, 20) : []) : [];
    $('#dres').innerHTML = v ? (m.length ? `<div class="chips">${m.map(r => `<button class="chip" data-go="dict-${encodeURIComponent(r[0])}">${esc(r[0])}</button>`).join('')}</div>` : '<p class="empty">Not found.</p>')
      : `<div class="chips">${['Ark of the covenant', 'Atonement', 'Baptism', 'Covenant', 'Grace', 'Pharisees', 'Passover', 'Sabbath', 'Tabernacle', 'Temple', 'Messiah', 'Redemption'].map(t => `<button class="chip" data-go="dict-${encodeURIComponent(t)}">${t}</button>`).join('')}</div>`; };
  let tm; $('#dq').oninput = e => { clearTimeout(tm); tm = setTimeout(() => show(e.target.value), 150); }; $('#dform').onsubmit = e => { e.preventDefault(); const v = $('#dq').value.trim(); if (idx.some(r => r[0].toLowerCase() === v.toLowerCase())) go('dict-' + encodeURIComponent(v)); else show(v); }; show(q || '');
}
async function viewDictEntry(term) {
  setNav('read'); term = decodeURIComponent(term); const e = await dictEntry(term); document.title = `${term} — Bible dictionary`;
  if (!e) { main.innerHTML = `<section class="band"><div class="wrap"><h1>${esc(term)}</h1><p class="empty">No dictionary entry. <button class="inl" data-go="dictionary">Search the dictionary</button></p></div></section>`; return; }
  const pidx = await peopleIndex(); const person = pidx.find(r => normName(r[1]) === normName(e.t)); const place = placeByName(e.t); const topic = (await topicIndex()).find(r => r[0] === e.t.toUpperCase());
  main.innerHTML = `<section class="band"><div class="wrap prose"><div class="crumbs"><button data-go="dictionary">Bible dictionary</button> › ${esc(e.t)}</div><h1>${esc(e.t)}</h1>
    <div class="linkrow">${person ? `<button class="btn sm" data-go="person-${person[0]}">Person profile</button>` : ''}${place ? `<button class="btn sm" data-go="place-${place.id}">Place page</button>` : ''}${topic ? `<button class="btn ghost sm" data-go="topic-${encodeURIComponent(topic[0])}">Topical verses</button>` : ''}</div>
    ${dictHTML(e)}<p class="small muted">Easton's Bible Dictionary (1897) and Hitchcock's Bible Names (1869), public domain; digital editions via Theographic (CC BY-SA 4.0) and Bible-Data (CC BY 4.0).</p></div></section>`;
}
async function addDictChips(box, getText) { // dictionary words found in a verse
  let t = ''; for (let i = 0; i < 25 && !(t = getText()); i++) await new Promise(r => setTimeout(r, 200)); if (!t || !box.isConnected) return;
  const idx = await dictIndex(); if (!idx.length) return; const set = new Map(idx.map(r => [r[0].toLowerCase(), r[0]]));
  const words = [...new Set(t.replace(/[^A-Za-z' -]/g, ' ').split(/\s+/).filter(w => w.length > 3).map(w => w.replace(/'s$/, '')))]; const hits = [];
  for (const w of words) { const k = w.toLowerCase(); if (set.has(k) && (/^[A-Z]/.test(w) || !['said', 'came', 'went', 'from', 'that', 'with', 'them', 'they', 'there'].includes(k))) hits.push(set.get(k)); }
  if (!hits.length) return; const host = document.createElement('div'); host.className = 'xrefs';
  host.innerHTML = `<p class="kicker">In the dictionary</p><div class="chips">${hits.slice(0, 12).map(h => `<button class="chip xr" data-dict="${esc(h)}">${esc(h)}</button>`).join('')}</div>`;
  ($('.xrefs', box) || $('.notebox', box) || $('.vtools', box))?.after(host);
}
document.addEventListener('click', async e => { const b = e.target.closest('[data-dict]'); if (!b) return; e.preventDefault(); const en = await dictEntry(b.dataset.dict); if (!en) return;
  openDlg(`<p class="kicker">Bible dictionary</p><h2>${esc(en.t)}</h2>${dictHTML(en)}<div class="linkrow"><button class="btn ghost sm" data-go="dict-${encodeURIComponent(en.t)}">Open full entry</button></div>`, en.t); });

/* ---------- prophecy and fulfilment ---------- */
function viewProphecy() {
  setNav('read'); document.title = 'Prophecy and fulfilment — Just One More Lord'; const P = window.JOM_PROPHECY || []; const groups = [...new Set(P.map(p => p[3]))];
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">Promise and fulfilment</p><h1>Prophecy and fulfilment</h1><p>Old Testament promises and the New Testament passages that point back to them — especially the promises about the Messiah. Tap either side to read and compare.</p></div></div>
    ${groups.map(g => `<h2 class="libh">${esc(g)}</h2><div class="proph">${P.filter(p => p[3] === g).map(p => `<div class="pro"><b>${esc(p[0])}</b><div class="pro2"><button class="pside" data-verse="${esc(p[1])}"><span class="kicker">Promised</span>${esc(p[1])}</button><span class="parrow">→</span><button class="pside ful" data-verse="${esc(p[2])}"><span class="kicker">Fulfilled</span>${esc(p[2])}</button></div></div>`).join('')}</div>`).join('')}
    <p class="small muted">${P.length} prophecies. Christians read some of these as direct predictions and others as patterns that find their fullest meaning in Jesus.</p></div></section>`;
}

/* ---------- Gospel harmony ---------- */
function viewHarmony(n) {
  setNav('read'); const G = window.JOM_GOSPELS || [];
  if (n !== '' && n != null && G[+n]) { const r = G[+n]; document.title = `${r[0]} — Gospel harmony`;
    const cols = [['Matthew', r[1]], ['Mark', r[2]], ['Luke', r[3]], ['John', r[4]]].filter(c => c[1]);
    main.innerHTML = `<section class="band"><div class="wrap"><div class="crumbs"><button data-go="harmony">Gospel harmony</button> › ${esc(r[0])}</div><h1>${esc(r[0])}</h1><div class="linkrow">${+n > 0 ? `<button class="btn ghost sm" data-go="harmony-${+n - 1}">← Previous</button>` : ''}${+n < G.length - 1 ? `<button class="btn sm" data-go="harmony-${+n + 1}">Next event →</button>` : ''}</div>
      <div class="hcols" style="--n:${cols.length}">${cols.map(([g, ref]) => `<article class="hcol"><p class="kicker">${g}</p><h3><button class="vref" data-verse="${esc(ref)}">${esc(ref)}</button></h3><div class="vtext htext" data-ref="${esc(ref)}"><span class="spin"></span></div></article>`).join('')}</div></div></section>`;
    $$('.htext').forEach(async el => { try { const v = await bibleText(el.dataset.ref); el.innerHTML = verseHTML(v); } catch { el.innerHTML = '<span class="small muted">Needs an internet connection.</span>'; } }); return; }
  document.title = 'Gospel harmony — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">The four Gospels side by side</p><h1>Gospel harmony</h1><p>The life of Jesus in order, showing where Matthew, Mark, Luke and John each tell the same event. Tap an event to read all the accounts side by side.</p></div></div>
    <div class="htable" role="table"><div class="hrow hhead" role="row"><span>Event</span><span>Matthew</span><span>Mark</span><span>Luke</span><span>John</span></div>
    ${G.map((r, i) => `<button class="hrow" role="row" data-go="harmony-${i}"><span><b>${esc(r[0])}</b></span>${r.slice(1).map(x => `<span class="${x ? 'has' : ''}">${esc(x.replace(/^(Matthew|Mark|Luke|John) /, ''))}</span>`).join('')}</button>`).join('')}</div></div></section>`;
}

/* ======================================================================================
   ALL PLACES & EVENTS, MUSEUMS, VERSE PICTURES, LESSON BUILDER, DAILY CHALLENGE, CHURCH GROUPS, DAILY VERSE ALERTS
   ====================================================================================== */
let SIDX = null, EVTS = null; const SSH = {};
async function siteIndex() { if (SIDX) return SIDX; try { SIDX = await (await fetch('data/sites/index.json')).json(); } catch { SIDX = []; } return SIDX; }
async function siteData(slug) { const r = (await siteIndex()).find(x => x[0] === slug); if (!r) return null; if (!SSH[r[5]]) SSH[r[5]] = fetch(`data/sites/${r[5]}.json`).then(x => x.json()).catch(() => ({})); return (await SSH[r[5]])[slug]; }
async function eventList() { if (EVTS) return EVTS; try { EVTS = await (await fetch('data/events.json')).json(); } catch { EVTS = []; } return EVTS; }
const ERA_RANGES = [['All', -5000, 200], ['Creation to Flood', -5000, -2300], ['Patriarchs', -2299, -1550], ['Exodus & conquest', -1549, -1380], ['Judges', -1379, -1051], ['Kings', -1050, -587], ['Exile & return', -586, -400], ['Jesus', -10, 33], ['Early church', 30, 200]];
async function viewAllPlaces(q) {
  setNav('atlas'); document.title = 'Every Bible place — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">Complete gazetteer</p><h1>Every Bible place</h1><p>All 1,300 places named in the Bible that can be located, on one map. The 100 featured places have full pages with photos and archaeology; every place has its verses and the people connected with it.</p></div><div class="linkrow"><button class="btn ghost sm" data-go="atlas">Featured atlas</button><button class="btn sm" data-go="events">Events map</button></div></div>
    <form class="bigsearch" id="sform" role="search" style="max-width:600px"><label class="sr" for="sq">Place</label><input id="sq" type="search" placeholder="Find a place…" value="${esc(q || '')}"><button class="btn" type="submit">Find</button></form>
    <div class="mapbox tall" id="smap" style="margin-top:14px"></div><div id="sres" style="margin-top:14px"></div></div></section>`;
  const idx = await siteIndex(); if (!idx.length) { $('#sres').innerHTML = '<p class="empty">The full place list is added the next time the site is published.</p>'; return; }
  const draw = v => { v = normName(v); const list = (v ? idx.filter(r => normName(r[1]).includes(v)) : idx).filter(r => r[2]);
    makeMap($('#smap'), { markers: list.slice(0, v ? 300 : 1300).map(r => { const fp = placeByName(r[1]); return { lat: r[2], lon: r[3], label: r[1], sub: `${r[4]} verse${r[4] === 1 ? '' : 's'}`, kind: fp ? 'place' : 'near', go: fp ? 'place-' + fp.id : 'site-' + r[0] }; }), maxZoom: 10 });
    $('#sres').innerHTML = v ? `<div class="rlist">${list.slice(0, 40).map(r => `<button class="ritem" data-go="site-${r[0]}"><div><b>${esc(r[1])}</b></div><span class="tag">${r[4]} verses</span></button>`).join('')}</div>` : ''; };
  $('#sform').onsubmit = e => { e.preventDefault(); draw($('#sq').value); }; draw(q || '');
}
async function viewSite(slug) {
  setNav('atlas'); const d = await siteData(slug); if (!d) return viewNotFound(); const fp = placeByName(d.n); if (fp) { go('place-' + fp.id); return; }
  document.title = `${d.n} — Bible places`; const vr = d.v.map(osisToRef);
  main.innerHTML = `<section class="band"><div class="wrap"><div class="crumbs"><button data-go="places">Every Bible place</button> › ${esc(d.n)}</div><h1>${esc(d.n)}</h1><p class="muted">${vr.length} verse${vr.length === 1 ? '' : 's'}${d.lat ? '' : ' · location unknown'}</p>
    ${d.lat ? '<div class="mapbox" id="sitemap" style="height:340px"></div>' : ''}
    ${d.p.length ? `<h2 class="libh">People connected with ${esc(d.n)}</h2><div class="chips">${d.p.map(x => `<button class="chip" data-go="person-${esc(x[0])}">${esc(x[1])} · ${x[2]}</button>`).join('')}</div>` : ''}
    ${d.d ? `<h2 class="libh">From Easton's Bible Dictionary</h2><div class="prose">${d.d.split(/\n+/).map(p => `<p>${esc(p)}</p>`).join('')}</div>` : ''}
    <h2 class="libh">Verses</h2><div class="chips">${vr.map(r => `<button class="chip xr" data-verse="${esc(r)}">${esc(r)}</button>`).join('')}</div>
    <p class="small muted">Data: Theographic Bible Metadata (CC BY-SA 4.0), locations from OpenBible.info.</p></div></section>`;
  if (d.lat) { const near = (await siteIndex()).filter(r => r[2] && r[0] !== slug).map(r => [r, km({ lat: d.lat, lon: d.lon }, { lat: r[2], lon: r[3] })]).sort((a, b) => a[1] - b[1]).slice(0, 8);
    makeMap($('#sitemap'), { markers: [{ lat: d.lat, lon: d.lon, label: d.n, kind: 'main' }, ...near.map(([r, k]) => ({ lat: r[2], lon: r[3], label: r[1], sub: fmtKm(k), kind: 'near', go: 'site-' + r[0] }))], maxZoom: 10 }); }
}
async function viewEvents(era) {
  setNav('timeline'); document.title = 'Bible events map — Just One More Lord'; const E = await eventList(); const er = ERA_RANGES.find(x => x[0] === decodeURIComponent(era || '')) || ERA_RANGES[0];
  const list = E.filter(e => e[1] != null ? e[1] >= er[1] && e[1] <= er[2] : er[0] === 'All');
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">500 events</p><h1>Bible events map</h1><p>Every major event in the Bible, where and when it happened. Choose an era to see its events on the map.</p></div><div class="linkrow"><button class="btn ghost sm" data-go="timeline">Timeline</button><button class="btn ghost sm" data-go="places">Every place</button></div></div>
    <div class="chips">${ERA_RANGES.map(x => `<button class="chip" data-go="events-${encodeURIComponent(x[0])}" aria-pressed="${x[0] === er[0]}">${esc(x[0])}</button>`).join('')}</div>
    <div class="jlayout" style="margin-top:14px"><div class="mapbox tall" id="emap"></div><div class="rlist evlist">${list.slice(0, 200).map((e, i) => `<button class="ritem" data-ev="${E.indexOf(e)}"><div><b>${esc(e[0])}</b><span>${e[1] != null ? pyr(e[1]) + ' · ' : ''}${esc(e[4].map(l => l[1]).join(', ') || 'place unknown')}</span></div>${e[3] ? `<span class="tag">${esc(e[3].replace(/-$/, ''))}</span>` : ''}</button>`).join('') || '<p class="empty">No events in this era.</p>'}</div></div>
    <p class="small muted">Event dates follow a traditional chronology and are approximate. Data: Theographic Bible Metadata (CC BY-SA 4.0).</p></div></section>`;
  const mk = []; list.forEach(e => e[4].forEach(l => { if (l[2]) mk.push({ lat: l[2], lon: l[3], label: e[0], sub: `${e[1] != null ? pyr(e[1]) + ' · ' : ''}${l[1]}`, kind: 'stop' }); }));
  makeMap($('#emap'), { markers: mk.slice(0, 400), maxZoom: 9 });
  $('.evlist').onclick = ev => { const b = ev.target.closest('[data-ev]'); if (!b) return; const e = E[+b.dataset.ev];
    openDlg(`<p class="kicker">${e[1] != null ? pyr(e[1]) : 'Bible event'}</p><h2>${esc(e[0])}</h2>${e[3] ? `<p><button class="btn sm" data-verse="${esc(e[3].replace(/-$/, ''))}">Read ${esc(e[3].replace(/-$/, ''))}</button></p>` : ''}
      ${e[4].length ? `<p class="kicker">Where</p><div class="chips">${e[4].map(l => `<button class="chip" data-go="site-${esc(l[0])}">${esc(l[1])}</button>`).join('')}</div>` : ''}${e[5].length ? `<p class="kicker">Who</p><div class="chips">${e[5].map(p => `<button class="chip" data-go="person-${esc(p[0])}">${esc(p[1])}</button>`).join('')}</div>` : ''}`, e[0]); };
}

/* ---------- where Bible finds are displayed today ---------- */
const MUSEUMS = [
  ['Israel Museum, Jerusalem', 31.7725, 35.2044, [['Dead Sea Scrolls (Shrine of the Book)', 'Isaiah 40:8'], ['Tel Dan Stele — "House of David"', '2 Samuel 7:16'], ['Pontius Pilate inscription', 'Luke 23:1'], ['Silver Ketef Hinnom scrolls — the priestly blessing', 'Numbers 6:24-26'], ['Caiaphas ossuary', 'Matthew 26:57']]],
  ['British Museum, London', 51.5194, -0.1270, [['Cyrus Cylinder', 'Ezra 1:1-3'], ['Lachish reliefs', '2 Kings 18:13-14'], ['Black Obelisk of Shalmaneser III — King Jehu', '2 Kings 10:34'], ['Babylonian Chronicle — fall of Jerusalem', '2 Kings 24:10-12'], ['Lachish letters', 'Jeremiah 34:7']]],
  ['Louvre, Paris', 48.8606, 2.3376, [['Mesha Stele (Moabite Stone)', '2 Kings 3:4-5'], ['Code of Hammurabi', 'Exodus 21:23-25']]],
  ['Istanbul Archaeology Museums', 41.0117, 28.9813, [['Siloam inscription — Hezekiah\'s tunnel', '2 Kings 20:20'], ['Temple warning inscription', 'Acts 21:28-29'], ['Gezer calendar', 'Ruth 1:22']]],
  ['Oriental Institute, Chicago', 41.7893, -87.5975, [['Sennacherib Prism', '2 Kings 18:13'], ['Lamassu from Khorsabad', 'Isaiah 20:1']]],
  ['Pergamon Museum, Berlin', 52.5212, 13.3967, [['Ishtar Gate of Babylon', 'Daniel 4:30'], ['Altar of Pergamon', 'Revelation 2:13']]],
  ['Vatican Library, Rome', 41.9049, 12.4547, [['Codex Vaticanus — one of the oldest complete Bibles', '2 Timothy 3:16']]],
  ['Chester Beatty Library, Dublin', 53.3425, -6.2675, [['Chester Beatty papyri — early New Testament', 'John 20:31']]],
  ['John Rylands Library, Manchester', 53.4801, -2.2484, [['Rylands Papyrus P52 — oldest known New Testament fragment', 'John 18:31-33']]],
  ['Egyptian Museum, Cairo', 30.0478, 31.2336, [['Merneptah Stele — earliest mention of "Israel"', 'Genesis 32:28']]]
];
function viewMuseums() {
  setNav('discoveries'); document.title = 'Bible finds in museums — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">See them for yourself</p><h1>Bible finds in museums</h1><p>Where some of the most important discoveries connected with the Bible are displayed today — with the passage each one relates to.</p></div><div class="linkrow"><button class="btn ghost sm" data-go="discoveries">All discoveries</button></div></div>
    <div class="mapbox" id="mmap" style="height:380px"></div><div class="kgrid" style="margin-top:16px">${MUSEUMS.map(([n, , , items]) => `<article class="kcard"><h3>${esc(n)}</h3><ul class="mlist">${items.map(([t, r]) => `<li>${esc(t)} <button class="vref sm" data-verse="${esc(r)}">${esc(r)}</button></li>`).join('')}</ul></article>`).join('')}</div>
    <p class="small muted">Displays change and objects travel on loan — check with the museum before you visit.</p></div></section>`;
  makeMap($('#mmap'), { markers: MUSEUMS.map(([n, lat, lon, items]) => ({ lat, lon, label: n, sub: items.length + ' Bible-related finds', kind: 'disc' })), maxZoom: 6 });
}

/* ---------- verse picture maker ---------- */
/* ======================================================================================
   SCRIPTURE IMAGE CREATOR (route #versepic-<ref>). Read → select → create → share.
   Takes the exact verses you selected (in the translation you were reading), or any reference typed in.
   Formats: square, tall (Status/Stories), wide (Facebook). Designed backgrounds drawn in code, your own pictures,
   and photos of real Bible places (with the photographer's credit printed small). Long passages become a series.
   Every share carries a link to the exact passage in the app.
   ====================================================================================== */
const VP_FORMATS = { sq: [1080, 1080, 'Square'], tall: [1080, 1920, 'Status / Stories'], wide: [1200, 630, 'Facebook'] };
const VP_FONTS = { elegant: ['600', '"Cormorant Garamond", Georgia, serif', 'Elegant'], classic: ['500', '"Noto Serif", Georgia, serif', 'Classic'], modern: ['600', 'Sora, system-ui, sans-serif', 'Modern'], simple: ['500', '"Source Sans 3", system-ui, sans-serif', 'Simple'] };
const VP_COLS = { auto: ['Auto', ''], white: ['White', '#ffffff'], cream: ['Cream', '#fff4dc'], gold: ['Gold', '#ffd25e'], aqua: ['Aqua', '#7fefff'], ink: ['Ink', '#10202a'] };
const vpRnd = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
// designs drawn in code: [id, name, light?, draw(x, W, H)]
const VP_DESIGNS = [
  ['sunrise', 'Sunrise', 0, (x, W, H) => { const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0d1b3d'); g.addColorStop(.45, '#7a3b5e'); g.addColorStop(.75, '#f08a3c'); g.addColorStop(1, '#ffd27a'); x.fillStyle = g; x.fillRect(0, 0, W, H);
    const s = x.createRadialGradient(W / 2, H * .92, 10, W / 2, H * .92, H * .6); s.addColorStop(0, 'rgba(255,245,210,.95)'); s.addColorStop(.25, 'rgba(255,200,110,.5)'); s.addColorStop(1, 'rgba(255,160,80,0)'); x.fillStyle = s; x.fillRect(0, 0, W, H); }],
  ['ocean', 'Ocean', 0, (x, W, H) => { const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#04213a'); g.addColorStop(.55, '#0a5c7a'); g.addColorStop(1, '#0f8fa3'); x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.strokeStyle = 'rgba(190,245,255,.10)'; x.lineWidth = Math.max(2, W / 400); for (let i = 0; i < 26; i++) { const y = H * (.45 + i * .022); x.beginPath(); for (let k = 0; k <= 40; k++) { const px = W * k / 40; x.lineTo(px, y + Math.sin(k * .7 + i) * H * .006); } x.stroke(); }
    const s = x.createRadialGradient(W * .7, H * .2, 4, W * .7, H * .2, W * .5); s.addColorStop(0, 'rgba(255,250,225,.35)'); s.addColorStop(1, 'rgba(255,250,225,0)'); x.fillStyle = s; x.fillRect(0, 0, W, H); }],
  ['sky', 'Clouds', 1, (x, W, H) => { const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#6fb2e6'); g.addColorStop(1, '#e9f6ff'); x.fillStyle = g; x.fillRect(0, 0, W, H); const r = vpRnd(11);
    for (let i = 0; i < 18; i++) { const cx = r() * W, cy = r() * H * .85, rad = (.08 + r() * .14) * W; const c = x.createRadialGradient(cx, cy, 2, cx, cy, rad); c.addColorStop(0, 'rgba(255,255,255,.75)'); c.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = c; x.fillRect(0, 0, W, H); } }],
  ['mountains', 'Mountains', 0, (x, W, H) => { const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#1a2b4a'); g.addColorStop(.6, '#c9765a'); g.addColorStop(1, '#f3c27a'); x.fillStyle = g; x.fillRect(0, 0, W, H); const r = vpRnd(5);
    [['rgba(40,40,70,.55)', .62], ['rgba(28,30,52,.75)', .72], ['rgba(14,18,32,.95)', .84]].forEach(([c, base]) => { x.fillStyle = c; x.beginPath(); x.moveTo(0, H); let y = H * base; for (let k = 0; k <= 12; k++) { y = H * (base - .12 * r()); x.lineTo(W * k / 12, y); } x.lineTo(W, H); x.closePath(); x.fill(); }); }],
  ['meadow', 'Nature', 0, (x, W, H) => { const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0e2b16'); g.addColorStop(.6, '#2e6b2a'); g.addColorStop(1, '#a3c75a'); x.fillStyle = g; x.fillRect(0, 0, W, H);
    const s = x.createRadialGradient(W * .8, 0, 4, W * .8, 0, H * .8); s.addColorStop(0, 'rgba(255,240,190,.6)'); s.addColorStop(1, 'rgba(255,240,190,0)'); x.fillStyle = s; x.fillRect(0, 0, W, H); }],
  ['night', 'Night sky', 0, (x, W, H) => { const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#020615'); g.addColorStop(1, '#10264a'); x.fillStyle = g; x.fillRect(0, 0, W, H); const r = vpRnd(3);
    for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(255,255,255,${.2 + r() * .7})`; x.beginPath(); x.arc(r() * W, r() * H, r() * W / 700 + .5, 0, 7); x.fill(); } }],
  ['neon', 'Aqua & gold', 0, (x, W, H) => { x.fillStyle = '#020a10'; x.fillRect(0, 0, W, H); for (const [cx, cy, c] of [[.15, .1, '0,209,255'], [.9, .95, '255,199,44']]) { const s = x.createRadialGradient(W * cx, H * cy, 4, W * cx, H * cy, W * .85); s.addColorStop(0, `rgba(${c},.45)`); s.addColorStop(1, `rgba(${c},0)`); x.fillStyle = s; x.fillRect(0, 0, W, H); } }],
  ['abstract', 'Gold lines', 0, (x, W, H) => { x.fillStyle = '#0b0b10'; x.fillRect(0, 0, W, H); x.strokeStyle = 'rgba(255,205,110,.22)'; x.lineWidth = Math.max(1.5, W / 600);
    for (let i = 0; i < 22; i++) { x.beginPath(); x.arc(W * 1.05, H * 1.05, W * (.35 + i * .045), Math.PI, Math.PI * 1.5); x.stroke(); } }],
  ['paper', 'Light paper', 1, (x, W, H) => { x.fillStyle = '#f6efe0'; x.fillRect(0, 0, W, H); const r = vpRnd(9); for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(120,90,40,${r() * .05})`; x.fillRect(r() * W, r() * H, 2, 2); } }],
  ['white', 'Minimal white', 1, (x, W, H) => { x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H); x.fillStyle = '#c9a24a'; x.fillRect(W * .44, H * .1, W * .12, Math.max(3, H / 360)); }],
  ['black', 'Minimal dark', 0, (x, W, H) => { x.fillStyle = '#0a0a0a'; x.fillRect(0, 0, W, H); x.fillStyle = '#ffc72c'; x.fillRect(W * .44, H * .1, W * .12, Math.max(3, H / 360)); }]
];
const VP_OWN = [['cross', 'The cross · For You', 'img/hero-cross.webp'], ['stripes', 'By his stripes', 'img/hero-stripes.webp']];
function vpPhotoGroups() { const G = { water: [], mountains: [], land: [] };
  for (const [id, im] of Object.entries(window.JOM_IMAGES || {})) { const p = byId[id]; if (!p) continue; const n = p.n + ' ' + (p.bn || '');
    (/sea|galilee|jordan|river|lake|pool|spring|well|brook|gulf|coast|harbou?r|joppa|caesarea|tyre|sidon|water|nile|euphrates|tigris/i.test(n) ? G.water : /mount|hill|carmel|hermon|sinai|tabor|olives|horeb|nebo|zion|gerizim|ebal|gilboa/i.test(n) ? G.mountains : G.land).push([id, p.n, im]); }
  return G; }
async function viewVersePic(arg) {
  setNav(''); document.title = 'Share Scripture — Just One More Lord'; await loadConc().catch(() => {});
  let ref = decodeURIComponent(arg || '') || (votd()?.ref || 'John 3:16'); let pre = null; try { pre = JSON.parse(sessionStorage.getItem('jom:vp') || 'null'); } catch {}
  if (pre && pre.ref !== ref) pre = null;
  const st = Object.assign({ fmt: 'sq', bg: 'd:neon', font: 'elegant', size: 1, col: 'auto', align: 'center', logo: 'bc', page: 0 }, (() => { try { return JSON.parse(localStorage.getItem('jom:vpst') || '{}'); } catch { return {}; } })());
  st.page = 0; const keep = () => { try { const { page, ...s } = st; localStorage.setItem('jom:vpst', JSON.stringify(s)); } catch {} };
  const G = vpPhotoGroups(), thumbs = {};
  const groups = [['Designs', VP_DESIGNS.map(([id, n]) => ['d:' + id, n])], ['Your pictures', VP_OWN.map(([id, n]) => ['o:' + id, n])], ['Water & sea', G.water.map(([id, n]) => ['p:' + id, n])], ['Mountains', G.mountains.map(([id, n]) => ['p:' + id, n])], ['Bible lands', G.land.slice(0, 40).map(([id, n]) => ['p:' + id, n])]].filter(g => g[1].length);
  main.innerHTML = `<section class="band vpband"><div class="wrap">
    <p class="kicker">Share the Word</p><h1>Share Scripture</h1>
    <div class="vpgrid"><div class="vpprev"><canvas id="vpc" class="vpcanvas" role="img" aria-label="Scripture picture preview"></canvas><div class="vppager" id="vppg" hidden><button class="btn ghost sm" id="vpprv" aria-label="Previous picture">‹</button><span id="vppn"></span><button class="btn ghost sm" id="vpnxt" aria-label="Next picture">›</button></div>
      <div class="vpacts"><button class="btn" id="vpsh">${ICON.share} Share picture</button><button class="btn ghost" id="vpdl">Save picture</button><button class="btn ghost" id="vptx">Share as text</button><button class="btn ghost" id="vpcp">Copy</button></div></div>
    <div class="vpctl">
      <div class="vpsec"><p class="kicker">Size</p><div class="segs" id="vpfmt">${Object.entries(VP_FORMATS).map(([k, [, , l]]) => `<button data-v="${k}" aria-pressed="${st.fmt === k}">${l}</button>`).join('')}</div></div>
      <div class="vpsec"><p class="kicker">Background</p>${groups.map(([g, items]) => `<p class="vpgl">${esc(g)}</p><div class="vpbgs">${items.map(([k, n]) => `<button class="vpbg" data-bg="${esc(k)}" title="${esc(n)}" aria-label="${esc(n)}" aria-pressed="${st.bg === k}"></button>`).join('')}</div>`).join('')}</div>
      <div class="vpsec"><p class="kicker">Words</p>
        <label>Font<select id="vpfont">${Object.entries(VP_FONTS).map(([k, [, , l]]) => `<option value="${k}"${st.font === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        <label>Text size<input type="range" id="vpsize" min=".7" max="1.3" step=".05" value="${st.size}"></label>
        <p class="vpgl">Colour</p><div class="segs" id="vpcol">${Object.entries(VP_COLS).map(([k, [l, c]]) => `<button data-v="${k}" aria-pressed="${st.col === k}">${c ? `<i style="background:${c}"></i>` : ''}${l}</button>`).join('')}</div>
        <p class="vpgl">Line up</p><div class="segs" id="vpal"><button data-v="center" aria-pressed="${st.align === 'center'}">Centre</button><button data-v="left" aria-pressed="${st.align === 'left'}">Left</button></div>
        <p class="vpgl">Just One More Lord logo</p><div class="segs" id="vplogo">${[['bc', 'Bottom'], ['bl', 'Bottom left'], ['br', 'Bottom right'], ['tc', 'Top']].map(([k, l]) => `<button data-v="${k}" aria-pressed="${st.logo === k}">${l}</button>`).join('')}</div></div>
      <details class="vpsec"><summary>Change the verse or edit the words</summary><label>Verse<input id="vpr" value="${esc(ref)}"></label><label>Words (you can edit them)<textarea id="vpt" rows="5"></textarea></label></details>
    </div></div></div></section>`;
  // the passage: verses [{v,t}], translation name, link
  let P = { ref, tr: pre?.tr || TRANS.find(t => t[0] === curTr())?.[0] || 'web', verses: pre?.verses || null, edited: '' };
  const trName = () => P.tr === 'gloss' ? 'Word-for-word from the Hebrew/Greek' : (TRANS.find(t => t[0] === P.tr)?.[1] || 'World English Bible').split(' · ')[0];
  const trShort = () => ({ web: 'WEB', kjv: 'KJV', asv: 'ASV', bbe: 'BBE', ylt: 'YLT', sna: 'Shona', tsn: 'Setswana', gloss: 'word-for-word' })[P.tr] || P.tr.toUpperCase();
  const hashOf = () => { const p = parseRef(P.ref); if (!p) return 'read'; return `read-${p.book.code}.${p.ch}${/:/.test(P.ref) ? '.' + p.v1 + (p.v2 && p.v2 !== p.v1 && p.v2 < 999 ? '-' + p.v2 : '') : ''}`; };
  const link = () => SITE + '#' + hashOf();
  async function loadPassage() { try { const v = await bibleText(P.ref, P.tr); P.verses = v.verses?.length ? v.verses.map(x => ({ v: x.v, t: x.t })) : [{ v: 0, t: v.text }]; } catch { try { P.tr = 'gloss'; const t = await glossVerse(P.ref); P.verses = [{ v: 0, t }]; } catch { P.verses = [{ v: 0, t: '' }]; } }
    $('#vpt').value = P.verses.map(x => x.t).join(' '); P.edited = ''; }
  const fontOf = fs => { const [w, f] = VP_FONTS[st.font]; return `${w} ${fs}px ${f}`; };
  const isLight = () => st.bg.startsWith('d:') && VP_DESIGNS.find(d => 'd:' + d[0] === st.bg)?.[2];
  const textCol = () => st.col !== 'auto' ? VP_COLS[st.col][1] : isLight() ? '#10202a' : '#ffffff';
  function wrap(x, text, maxW) { const lines = []; let ln = ''; for (const w of text.split(/\s+/)) { const t = ln ? ln + ' ' + w : w; if (x.measureText(t).width > maxW && ln) { lines.push(ln); ln = w; } else ln = t; } if (ln) lines.push(ln); return lines; }
  // split into pages: as many whole verses as fit at a comfortable size (a long passage becomes a series)
  function pages() { const [W, H] = VP_FORMATS[st.fmt], x = document.createElement('canvas').getContext('2d'), maxW = W * (st.fmt === 'wide' ? .8 : .78), maxH = H * (st.fmt === 'wide' ? .56 : .6), minFs = (st.fmt === 'wide' ? 34 : 46) * st.size;
    const fits = arr => { x.font = fontOf(minFs); return wrap(x, `“${arr.map(v => v.t).join(' ')}”`, maxW).length * minFs * 1.3 <= maxH; };
    // a verse (or edited words) too long for one picture is split at sentence ends, then by words
    const units = []; for (const v of (P.edited ? [{ v: 0, t: P.edited }] : P.verses || [])) { if (fits([v])) { units.push(v); continue; }
      let part = []; for (const sn of v.t.split(/(?<=[.;:?!”])\s+/)) { const words = fits([{ t: sn }]) ? [sn] : sn.split(/\s+/);
        for (const w of words) { if (part.length && !fits([{ t: [...part, w].join(' ') }])) { units.push({ v: v.v, t: part.join(' ') }); part = []; } part.push(w); } }
      if (part.length) units.push({ v: v.v, t: part.join(' ') }); }
    const vs = units, out = []; let cur = [];
    const push = arr => out.push({ text: arr.map(z => z.t).join(' '), a: arr[0]?.v, b: arr[arr.length - 1]?.v });
    for (const v of vs) { if (cur.length && !fits([...cur, v])) { push(cur); cur = [v]; } else cur.push(v); }
    if (cur.length) push(cur); return out.length ? out : [{ text: '' }]; }
  let PG = [{ text: '' }], bgImg = null, logoImg = null;
  function pageRef(i) { const g = PG[i]; if (PG.length < 2 || !g?.a) return P.ref; const p = parseRef(P.ref); return p ? `${p.book.name} ${p.ch}:${g.a}${g.b && g.b !== g.a ? '-' + g.b : ''}` : P.ref; }
  function draw(i = st.page, c = $('#vpc')) { const [W, H] = VP_FORMATS[st.fmt]; c.width = W; c.height = H; const x = c.getContext('2d'); x.save();
    if (st.bg.startsWith('d:')) VP_DESIGNS.find(d => 'd:' + d[0] === st.bg)?.[3](x, W, H);
    else if (bgImg) { const r = Math.max(W / bgImg.width, H / bgImg.height); x.drawImage(bgImg, (W - bgImg.width * r) / 2, (H - bgImg.height * r) / 2, bgImg.width * r, bgImg.height * r); const sh = x.createLinearGradient(0, 0, 0, H); sh.addColorStop(0, 'rgba(2,10,16,.45)'); sh.addColorStop(.5, 'rgba(2,10,16,.6)'); sh.addColorStop(1, 'rgba(2,10,16,.75)'); x.fillStyle = sh; x.fillRect(0, 0, W, H); }
    else { x.fillStyle = '#020a10'; x.fillRect(0, 0, W, H); }
    const col = textCol(), light = col === '#10202a', maxW = W * (st.fmt === 'wide' ? .8 : .78), maxH = H * (st.fmt === 'wide' ? .56 : .6), left = (W - maxW) / 2, ax = st.align === 'left' ? left : W / 2;
    let fs = (st.fmt === 'wide' ? 64 : st.fmt === 'tall' ? 92 : 84) * st.size, lines; const txt = `“${(PG[i]?.text || '').trim()}”`;
    for (;;) { x.font = fontOf(fs); lines = wrap(x, txt, maxW); if (lines.length * fs * 1.3 <= maxH || fs < 22) break; fs -= 2; }
    const lh = fs * 1.3, refFs = Math.round(Math.max(26, fs * .46)), blockH = lines.length * lh + refFs * 2.2, top = (st.logo === 'tc' ? H * .54 : H * .47) - blockH / 2;
    x.textAlign = st.align === 'left' ? 'left' : 'center'; x.textBaseline = 'alphabetic'; x.fillStyle = col; x.shadowColor = light ? 'transparent' : 'rgba(0,0,0,.55)'; x.shadowBlur = light ? 0 : fs * .25;
    lines.forEach((l, k) => x.fillText(l, ax, top + k * lh + fs)); x.shadowBlur = 0;
    x.font = `700 ${refFs}px Sora, sans-serif`; x.fillStyle = light ? '#8a5a00' : '#ffc72c'; const rl = `${pageRef(i)}${PG.length > 1 ? `  ·  ${i + 1}/${PG.length}` : ''}`.toUpperCase();
    x.fillText(rl, ax, top + lines.length * lh + refFs * 1.6); x.font = `500 ${Math.round(refFs * .62)}px Sora, sans-serif`; x.fillStyle = light ? 'rgba(16,32,42,.65)' : 'rgba(255,255,255,.7)'; x.fillText(trName(), ax, top + lines.length * lh + refFs * 2.6);
    // branding, small: logo + name
    const ls = Math.round(Math.min(W, H) * .075), by = st.logo === 'tc' ? H * .05 : H - ls - H * .045, label = 'Just One More Lord'; x.font = `700 ${Math.round(ls * .38)}px Sora, sans-serif`; const tw = x.measureText(label).width, gw = ls * .62 + 12 + tw;
    const bx = st.logo === 'bl' ? W * .06 : st.logo === 'br' ? W * .94 - gw : (W - gw) / 2; x.globalAlpha = .9; if (logoImg) x.drawImage(logoImg, bx, by, ls * .62, ls * .62 * 160 / 127 * .82);
    x.textAlign = 'left'; x.fillStyle = light ? '#10202a' : '#ffffff'; x.fillText(label, bx + ls * .62 + 12, by + ls * .5); x.globalAlpha = 1;
    // photo credit (Creative Commons photos need it)
    if (st.bg.startsWith('p:')) { const im = window.JOM_IMAGES[st.bg.slice(2)], p = byId[st.bg.slice(2)]; if (im) { x.font = `400 ${Math.max(14, Math.round(H / 90))}px "Source Sans 3", sans-serif`; x.fillStyle = 'rgba(255,255,255,.6)'; x.textAlign = st.logo === 'br' ? 'left' : 'right'; x.fillText(`${p?.n || ''} · Photo: ${(im.a || 'Wikimedia Commons').slice(0, 40)} · ${im.l || ''}`, st.logo === 'br' ? W * .03 : W * .97, H - H * .015); } }
    x.restore();
    const pg = $('#vppg'); if (pg) { pg.hidden = PG.length < 2; $('#vppn').textContent = `Picture ${i + 1} of ${PG.length}`; } }
  const redraw = () => { PG = pages(); if (st.page >= PG.length) st.page = 0; draw(); keep(); };
  async function setBg(k) { st.bg = k; $$('.vpbg').forEach(b => b.setAttribute('aria-pressed', b.dataset.bg === k)); bgImg = null;
    if (!k.startsWith('d:')) { const src = k.startsWith('o:') ? VP_OWN.find(o => 'o:' + o[0] === k)?.[2] : window.JOM_IMAGES[k.slice(2)]?.f; if (src) await new Promise(r => { const i = new Image(); i.onload = () => { bgImg = i; r(); }; i.onerror = r; i.src = src; }); }
    redraw(); }
  // thumbnails
  for (const b of $$('.vpbg')) { const k = b.dataset.bg; if (k.startsWith('d:')) { const c = document.createElement('canvas'); c.width = 96; c.height = 96; VP_DESIGNS.find(d => 'd:' + d[0] === k)[3](c.getContext('2d'), 96, 96); b.style.backgroundImage = `url(${c.toDataURL()})`; }
    else b.style.backgroundImage = `url('${esc(k.startsWith('o:') ? VP_OWN.find(o => 'o:' + o[0] === k)[2] : window.JOM_IMAGES[k.slice(2)].f)}')`; }
  const seg = (id, key) => { $('#' + id).onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; st[key] = b.dataset.v; $$(`#${id} [data-v]`).forEach(z => z.setAttribute('aria-pressed', z === b)); if (key === 'fmt') st.page = 0; redraw(); }; };
  seg('vpfmt', 'fmt'); seg('vpcol', 'col'); seg('vpal', 'align'); seg('vplogo', 'logo');
  $('.vpctl').addEventListener('click', e => { const b = e.target.closest('[data-bg]'); if (b) setBg(b.dataset.bg); });
  $('#vpfont').onchange = async e => { st.font = e.target.value; try { await document.fonts.load(fontOf(40)); } catch {} redraw(); };
  $('#vpsize').oninput = e => { st.size = +e.target.value; redraw(); };
  $('#vpt').oninput = e => { P.edited = e.target.value.trim(); redraw(); };
  $('#vpr').onchange = async e => { const p = parseRef(e.target.value); if (!p) { toast('Type a reference like John 3:16'); return; } P.ref = e.target.value.trim(); sessionStorage.removeItem('jom:vp'); await loadPassage(); st.page = 0; redraw(); };
  $('#vpprv').onclick = () => { st.page = (st.page - 1 + PG.length) % PG.length; draw(); }; $('#vpnxt').onclick = () => { st.page = (st.page + 1) % PG.length; draw(); };
  // output
  const blobOf = i => new Promise(r => { const c = document.createElement('canvas'); draw(i, c); c.toBlob(r, 'image/jpeg', .92); });
  const fname = i => `${P.ref.replace(/[^\w]+/g, '-')}${PG.length > 1 ? '-' + (i + 1) : ''}.jpg`;
  const shareText = () => `“${(P.edited || (P.verses || []).map(v => v.t).join(' ')).trim()}”\n— ${P.ref} (${trShort()})\n\nRead it on Just One More Lord 👉 ${link()}`;
  $('#vpsh').onclick = async () => { const files = []; for (let i = 0; i < PG.length; i++) files.push(new File([await blobOf(i)], fname(i), { type: 'image/jpeg' }));
    const data = { files, title: P.ref, text: `${P.ref} (${trShort()}) — read it on Just One More Lord 👉 ${link()}` };
    if (navigator.canShare?.(data)) { try { await navigator.share(data); } catch (e) { if (e.name !== 'AbortError') toast('Sharing was cancelled'); } }
    else { for (let i = 0; i < files.length; i++) { const a = document.createElement('a'); a.href = URL.createObjectURL(files[i]); a.download = files[i].name; a.click(); } copyText(data.text); toast(files.length > 1 ? `${files.length} pictures saved, and the link copied` : 'Picture saved, and the link copied — attach it in WhatsApp or Facebook'); } };
  $('#vpdl').onclick = async () => { for (let i = 0; i < PG.length; i++) { const a = document.createElement('a'); a.href = URL.createObjectURL(await blobOf(i)); a.download = fname(i); a.click(); } toast(PG.length > 1 ? `${PG.length} pictures saved` : 'Picture saved'); };
  $('#vptx').onclick = async () => { const t = shareText(); if (navigator.share) { try { await navigator.share({ title: P.ref, text: t }); return; } catch (e) { if (e.name === 'AbortError') return; } } copyText(t).then(() => toast('Copied with the link — paste it anywhere')); };
  $('#vpcp').onclick = () => copyText(shareText()).then(ok => toast(ok ? 'Copied with the link' : 'Could not copy on this phone'));
  logoImg = await new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = 'img/logo-sm.webp'; });
  try { await Promise.all(Object.values(VP_FONTS).map(([w, f]) => document.fonts.load(`${w} 40px ${f}`))); } catch {}
  if (P.verses) $('#vpt').value = P.verses.map(x => x.t).join(' '); else await loadPassage();
  await setBg(st.bg);
}


/* ---------- lesson & sermon builder ---------- */
if (!Array.isArray(MY.lesson)) MY.lesson = [];
function lessonAdd(item) { MY.lesson.push({ ...item, id: Date.now().toString(36) }); saveMy(); toast('Added to your lesson'); }
function viewLesson() {
  setNav(''); document.title = 'Lesson builder — Just One More Lord'; const L = MY.lesson;
  const render = it => it.k === 'verse' ? `<button class="vref" data-verse="${esc(it.ref)}">${esc(it.ref)}</button>${it.t ? `<blockquote class="vtext">${esc(it.t)}</blockquote>` : ''}` : it.k === 'place' ? `📍 <button class="inl" data-go="place-${esc(it.ref)}">${esc(it.t)}</button>` : it.k === 'person' ? `👤 <button class="inl" data-go="person-${esc(it.ref)}">${esc(it.t)}</button>` : it.k === 'topic' ? `🏷 <button class="inl" data-go="topic-${encodeURIComponent(it.ref)}">${esc(it.t)}</button>` : it.k === 'head' ? `<h3>${esc(it.t)}</h3>` : `<p>${esc(it.t)}</p>`;
  main.innerHTML = `<section class="band study"><div class="wrap"><div class="sh noprint"><div><p class="kicker">For preachers, teachers and small groups</p><h1>Lesson builder</h1><p>Collect verses, places, people and notes into an outline. Add verses from any verse window (“Add to lesson”), places and people from their pages, then print, present or share.</p></div></div>
    <div class="panel noprint" style="max-width:720px"><div class="filters"><input id="lt" placeholder="Lesson title" value="${esc(MY.lessonTitle || '')}" style="flex:1"></div>
      <div class="filters"><input id="lv" placeholder="Add a verse, e.g. John 3:16" style="flex:1"><button class="btn sm" id="lva">Add verse</button></div>
      <div class="filters"><input id="ln" placeholder="Add a heading or a note" style="flex:1"><button class="btn ghost sm" id="lha">Heading</button><button class="btn ghost sm" id="lna">Note</button></div></div>
    <h1 class="onlyprint">${esc(MY.lessonTitle || 'Lesson')}</h1>
    <ol class="lesson">${L.map((it, i) => `<li data-i="${i}"><div class="lbody">${render(it)}</div><span class="lctl noprint"><button aria-label="Move up" data-m="-1">↑</button><button aria-label="Move down" data-m="1">↓</button><button aria-label="Remove" data-m="x">✕</button></span></li>`).join('') || '<p class="empty">Your lesson is empty.</p>'}</ol>
    <div class="linkrow noprint"><button class="btn" onclick="print()">Print or save as PDF</button><button class="btn ghost" id="lpres">Present</button><button class="btn ghost" id="lsh">${ICON.share} Share outline</button><button class="btn ghost" id="lclr">Clear</button></div></div></section>`;
  $('#lt').onchange = e => { MY.lessonTitle = e.target.value; saveMy(); };
  $('#lva').onclick = async () => { await loadConc(); const p = parseRef($('#lv').value); if (!p) { toast('Type a reference like John 3:16'); return; } const r = `${p.book.name} ${p.ch}${/:/.test($('#lv').value) ? ':' + p.v1 + (p.v2 !== p.v1 && p.v2 < 999 ? '-' + p.v2 : '') : ''}`; let t = ''; try { const v = await bibleText(r); t = v.verses.map(x => x.t).join(' '); } catch {} lessonAdd({ k: 'verse', ref: r, t }); viewLesson(); };
  $('#lha').onclick = () => { const t = $('#ln').value.trim(); if (t) { lessonAdd({ k: 'head', t }); viewLesson(); } }; $('#lna').onclick = () => { const t = $('#ln').value.trim(); if (t) { lessonAdd({ k: 'note', t }); viewLesson(); } };
  $('.lesson').onclick = e => { const b = e.target.closest('[data-m]'); if (!b) return; const i = +b.closest('li').dataset.i; if (b.dataset.m === 'x') L.splice(i, 1); else { const j = i + +b.dataset.m; if (j >= 0 && j < L.length) [L[i], L[j]] = [L[j], L[i]]; } saveMy(); viewLesson(); };
  $('#lclr').onclick = () => { if (confirm('Clear this lesson?')) { MY.lesson = []; saveMy(); viewLesson(); } };
  $('#lsh').onclick = () => shareIt({ title: MY.lessonTitle || 'Bible lesson', text: `${MY.lessonTitle || 'Bible lesson'}\n` + L.map(it => it.k === 'verse' ? '• ' + it.ref : it.k === 'head' ? '\n' + it.t : it.k === 'note' ? '  ' + it.t : '• ' + it.t).join('\n') });
  $('#lpres').onclick = () => { const slides = L.filter(it => it.k === 'verse' || it.k === 'head'); if (!slides.length) return;
    let i = 0; document.body.insertAdjacentHTML('beforeend', `<div class="deck" id="deck"><div class="slides"><section class="slide"><div class="sin" id="ls"></div></section></div><div class="dctl"><button id="dprev">←</button><span id="dnum"></span><button id="dnext">→</button><button id="dx">✕</button></div></div>`);
    const show = () => { const it = slides[i]; $('#ls').innerHTML = it.k === 'head' ? `<h1>${esc(it.t)}</h1>` : `<blockquote class="pv${(it.t || '').length > 200 ? ' long' : ''}">${esc(it.t || '')}</blockquote><p class="pvref">${esc(it.ref)}</p>`; $('#dnum').textContent = `${i + 1} / ${slides.length}`; };
    $('#dnext').onclick = () => { i = Math.min(slides.length - 1, i + 1); show(); }; $('#dprev').onclick = () => { i = Math.max(0, i - 1); show(); }; $('#dx').onclick = () => $('#deck').remove(); show(); };
}

/* ---------- daily challenge ---------- */
if (!MY.daily || typeof MY.daily !== 'object') MY.daily = {};
function dailyQuestion() { const pool = PLACES.filter(p => p.v?.length).flatMap(p => questionsFor(p)); const d = dayIndex(); const q = pool[((d * 2654435761) >>> 0) % pool.length];
  const seeded = (a, s) => a.map((x, i) => [x, ((s + i) * 9301 + 49297) % 233280]).sort((x, y) => x[1] - y[1]).map(x => x[0]); return { ...q, opts: seeded([q.a, ...q.o.slice(0, 3)], d) }; }
function dailyStreak() { let n = 0; const d = new Date(); for (;;) { const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; if (!MY.daily[k]?.ok) { if (n === 0 && k === today()) { d.setDate(d.getDate() - 1); continue; } break; } n++; d.setDate(d.getDate() - 1); } return n; }
function viewDaily() {
  setNav('quiz'); document.title = 'Daily challenge — Just One More Lord'; const q = dailyQuestion(), done = MY.daily[today()];
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">Daily challenge · ${new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p><h1>One question a day</h1><p class="muted">Everyone gets the same question today. Correct-answer streak: <b>🔥 ${dailyStreak()}</b></p>
    <h2 class="qq">${esc(q.q)}</h2><div class="qopts">${q.opts.map((o, k) => `<button class="qopt${done ? (o === q.a ? ' right' : o === done.pick ? ' wrong' : '') : ''}" data-k="${k}" ${done ? 'disabled' : ''}>${esc(o)}</button>`).join('')}</div>
    <div id="qfb">${done ? `<p class="notice">${done.ok ? 'You got today\'s question right!' : `Today's answer was <b>${esc(q.a)}</b>.`} Come back tomorrow for a new one.</p>` : ''}</div>
    <div class="linkrow"><button class="btn ghost" id="dsh">${ICON.share} Challenge a friend</button><button class="btn ghost" data-go="quiz">Full quiz</button>${GROUP_ON() ? '<button class="btn ghost" data-go="groups">My group\'s scores</button>' : ''}</div></div></section>`;
  if (!done) $('.qopts').onclick = e => { const b = e.target.closest('.qopt'); if (!b) return; const pick = q.opts[+b.dataset.k]; MY.daily[today()] = { ok: pick === q.a, pick }; saveMy(); track(); groupReport(); viewDaily(); };
  $('#dsh').onclick = () => shareIt({ title: 'Daily Bible challenge', text: `Today's Bible question: ${q.q}`, hash: 'daily' });
}

/* ---------- church groups (Supabase) ---------- */
const GROUP_ON = () => sbOn() && signedIn();
const code6 = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
async function myGroups() { return await sbFetch(`/rest/v1/group_members?user_id=eq.${AUTH.user.id}&select=group_id,role,groups(id,name,code,plan_id,owner)`); }
async function groupReport() { if (!GROUP_ON()) return; try { const gs = await myGroups(); const stats = { streak: streak(), chapters: Object.keys(MY.readCh).length, daily: dailyStreak(), plans: Object.fromEntries(Object.entries(MY.plans).map(([k, v]) => [k, (v.done || []).length])) };
  await Promise.all(gs.map(g => sbFetch(`/rest/v1/group_members?group_id=eq.${g.group_id}&user_id=eq.${AUTH.user.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ name: AUTH.profile?.name || MY.name || 'Member', stats, updated_at: new Date().toISOString() }) }))); } catch {} }
async function viewGroups(id) {
  setNav('community'); document.title = 'Church groups — Just One More Lord';
  if (!sbOn()) { main.innerHTML = `<section class="band"><div class="wrap quizwrap"><h1>Church groups</h1><p class="lead">Groups need accounts to be switched on.</p></div></section>`; return; }
  if (!signedIn()) { main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">Church groups</p><h1>Read and pray together</h1><p class="lead">Create a group for your church, cell group, youth or family. Members join with a code, read the same plan, see each other's progress and share prayer requests.</p><div class="linkrow"><button class="btn" data-go="profile">Sign in or create a free account</button></div></div></section>`; return; }
  main.innerHTML = `<section class="band"><div class="wrap"><p class="muted"><span class="spin sk-on"></span>Loading your groups…</p></div></section>`;
  try { await groupReport(); const gs = await myGroups();
    if (id) { const g = gs.find(x => x.group_id === id)?.groups; if (!g) { go('groups'); return; }
      const [mem, prs] = await Promise.all([sbFetch(`/rest/v1/group_members?group_id=eq.${id}&select=user_id,name,role,stats,updated_at`), sbFetch(`/rest/v1/group_prayers?group_id=eq.${id}&select=id,name,text,created_at,user_id&order=created_at.desc&limit=50`)]);
      const plan = ALLPLANS.find(j => j.id === g.plan_id); const owner = g.owner === AUTH.user.id;
      main.innerHTML = `<section class="band"><div class="wrap"><div class="crumbs"><button data-go="groups">My groups</button> › ${esc(g.name)}</div><h1>${esc(g.name)}</h1>
        <div class="linkrow"><span class="tag">Join code: <b>${esc(g.code)}</b></span><button class="btn ghost sm" id="ginv">${ICON.share} Invite</button><button class="btn sm" data-go="live-${id}">📖 Live reading</button>${plan ? `<button class="btn sm" data-go="plan-${plan.id}">Group plan: ${esc(plan.n)}</button>` : ''}</div>
        ${owner ? `<div class="filters" style="margin-top:12px"><label class="sr" for="gplan">Group plan</label><select id="gplan"><option value="">— choose a reading plan for the group —</option>${ALLPLANS.map(j => `<option value="${j.id}"${j.id === g.plan_id ? ' selected' : ''}>${esc(j.n)}</option>`).join('')}</select></div>` : ''}
        <h2 class="libh">Members (${mem.length})</h2><div class="rlist">${mem.sort((a, b) => (b.stats?.chapters || 0) - (a.stats?.chapters || 0)).map(m => { const st = m.stats || {}; const pd = plan ? (st.plans?.[plan.id] || 0) : null;
          return `<div class="ritem"><div><b>${esc(m.name || 'Member')}${m.role === 'leader' ? ' · leader' : ''}</b><span>🔥 ${st.streak || 0}-day streak · ${st.chapters || 0} chapters read · daily challenge ${st.daily || 0}${pd != null ? ` · plan ${pd}/${plan.stops.length}` : ''}</span></div></div>`; }).join('')}</div>
        <h2 class="libh">Prayer requests</h2><div class="filters"><input id="gpr" placeholder="Share a prayer request with the group" style="flex:1"><button class="btn sm" id="gpra">Post</button></div>
        <ul class="plist">${prs.map(p => `<li><p>${esc(p.text)}</p><span class="small muted">${esc(p.name || '')} · ${new Date(p.created_at).toLocaleDateString()}</span>${p.user_id === AUTH.user.id || owner ? ` <button class="inl" data-del="${p.id}">delete</button>` : ''}</li>`).join('') || '<li class="emptyli"><p class="muted">No prayer requests yet.</p></li>'}</ul>
        <div class="linkrow"><button class="btn ghost sm" id="gleave">Leave group</button></div></div></section>`;
      $('#ginv').onclick = () => shareIt({ title: `Join ${g.name}`, text: `Join our group "${g.name}" on Just One More Lord. Open the app → Community → Church groups → Join, and enter the code ${g.code}`, hash: 'groups' });
      $('#gplan')?.addEventListener('change', async e => { await sbFetch(`/rest/v1/groups?id=eq.${id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ plan_id: e.target.value || null }) }); if (e.target.value && !MY.plans[e.target.value]) { MY.plans[e.target.value] = { done: [], start: Date.now() }; saveMy(); } toast('Group plan updated'); viewGroups(id); });
      $('#gpra').onclick = async () => { const t = $('#gpr').value.trim(); if (!t) return; await sbFetch('/rest/v1/group_prayers', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ group_id: id, user_id: AUTH.user.id, name: AUTH.profile?.name || MY.name || 'Member', text: t.slice(0, 600) }) }); viewGroups(id); };
      $('.plist').onclick = async e => { const b = e.target.closest('[data-del]'); if (b && confirm('Delete this request?')) { await sbFetch(`/rest/v1/group_prayers?id=eq.${b.dataset.del}`, { method: 'DELETE' }); viewGroups(id); } };
      $('#gleave').onclick = async () => { if (!confirm('Leave this group?')) return; await sbFetch(`/rest/v1/group_members?group_id=eq.${id}&user_id=eq.${AUTH.user.id}`, { method: 'DELETE' }); go('groups'); };
      if (plan && !MY.plans[plan.id]) { MY.plans[plan.id] = { done: [], start: Date.now() }; saveMy(); }
      return; }
    main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">Church groups</p><h1>My groups</h1><p>Read the same plan, encourage each other and pray together.</p></div></div>
      ${gs.length ? `<div class="rlist">${gs.map(x => `<button class="ritem" data-go="group-${x.group_id}"><div><b>${esc(x.groups?.name || 'Group')}</b><span>${x.role === 'leader' ? 'Leader' : 'Member'} · code ${esc(x.groups?.code || '')}</span></div></button>`).join('')}</div>` : '<p class="empty">You are not in a group yet.</p>'}
      <div class="commgrid" style="margin-top:18px"><div class="panel"><h2>Join a group</h2><div class="filters"><input id="gcode" placeholder="6-letter code" maxlength="6" style="flex:1;text-transform:uppercase"><button class="btn sm" id="gjoin">Join</button></div></div>
      <div class="panel"><h2>Start a group</h2><div class="filters"><input id="gname" placeholder="e.g. Grace Church youth" maxlength="60" style="flex:1"><button class="btn sm" id="gnew">Create</button></div></div></div></div></section>`;
    $('#gjoin').onclick = async () => { try { const r = await sbFetch('/rest/v1/rpc/join_group', { method: 'POST', body: JSON.stringify({ p_code: $('#gcode').value.trim().toUpperCase(), p_name: AUTH.profile?.name || MY.name || 'Member' }) }); toast('Welcome to the group!'); go('group-' + r); } catch (e) { toast(/not found/i.test(e.message) ? 'No group has that code' : e.message); } };
    $('#gnew').onclick = async () => { const n = $('#gname').value.trim(); if (!n) return; try { const r = await sbFetch('/rest/v1/rpc/create_group', { method: 'POST', body: JSON.stringify({ p_name: n, p_code: code6(), p_member_name: AUTH.profile?.name || MY.name || 'Leader' }) }); toast('Group created'); go('group-' + r); } catch (e) { toast(e.message); } };
  } catch (e) { main.innerHTML = `<section class="band"><div class="wrap"><h1>Church groups</h1><p class="empty">Groups are not set up in the database yet (the site owner needs to run the groups part of <code>supabase/setup.sql</code>). ${esc(e.message)}</p></div></section>`; }
}

/* ---------- daily verse alerts (on-device notifications while the app is installed) ---------- */
async function alertsPanel() { return `<div class="panel"><h2>Notifications</h2><p class="small muted">Verse of the day, reminders, badges and group prayer requests — in the app and on your phone.</p><div class="linkrow"><button class="btn" data-go="notifications">Notification settings</button></div></div>`;
  const ok = 'Notification' in window; const on = localStorage.getItem('jom:alert') === '1';
  return `<div class="panel"><h2>Daily verse alert</h2><p class="small muted">${ok ? 'Shows the verse of the day as a notification each morning when you open the installed app, and through your phone\'s calendar reminder (on the home page) at a fixed time.' : 'This device does not support notifications — use the calendar reminder on the home page instead.'}</p>${ok ? `<button class="btn sm" id="alertBtn">${on ? 'Turn off' : 'Turn on'} verse alerts</button>` : ''}</div>`;
}
async function showDailyAlert() {
  if (localStorage.getItem('jom:alert') !== '1' || !('Notification' in window) || Notification.permission !== 'granted') return; if (localStorage.getItem('jom:alertDay') === today()) return;
  const x = votd(); if (!x) return; let t = ''; try { const v = await bibleText(x.ref); t = v.verses.map(y => y.t).join(' '); } catch {}
  const reg = await navigator.serviceWorker?.getRegistration(); const opts = { body: (t ? `“${t.slice(0, 160)}” ` : '') + `— ${x.ref}`, icon: 'icons/app-192.png', badge: 'icons/app-192.png', tag: 'votd', data: { url: SITE + '#read-' + x.at } };
  try { reg ? await reg.showNotification('Verse of the day', opts) : new Notification('Verse of the day', opts); localStorage.setItem('jom:alertDay', today()); } catch {}
}
document.addEventListener('click', async e => { if (!e.target.closest('#alertBtn')) return; const on = localStorage.getItem('jom:alert') === '1';
  if (on) { localStorage.setItem('jom:alert', '0'); toast('Verse alerts off'); } else { const p = await Notification.requestPermission(); if (p === 'granted') { localStorage.setItem('jom:alert', '1'); localStorage.removeItem('jom:alertDay'); toast('Verse alerts on'); showDailyAlert(); } else toast('Notifications were not allowed'); }
  e.target.closest('#alertBtn').textContent = (localStorage.getItem('jom:alert') === '1' ? 'Turn off' : 'Turn on') + ' verse alerts'; });


function viewStudyHub() {
  setNav('read'); document.title = 'Study tools — Just One More Lord';
  const T = [['books', 'Books of the Bible', 'Introductions to all 66 books.'], ['tabernacle', 'Tabernacle & Temple', 'Interactive plan: how each part points to Jesus.'], ['jerusalem', 'Jerusalem through time', 'The city from David to Jesus.'], ['learn', 'Learn Hebrew & Greek', 'Alphabets, top 100 words, flashcards.'], ['read', 'Bible reader', 'Five translations, listen aloud, word study and commentary on every chapter.'], ['topics', 'Topical Bible', '5,000 topics and 100,000 verses (Nave\'s).'], ['dictionary', 'Bible dictionary', 'Easton\'s dictionary and the meaning of 2,600 names.'], ['people', 'People of the Bible', '3,000+ profiles with family, maps and every verse.'],
    ['grace', 'Grace lens', 'Read every passage through the finished work of Jesus.'], ['search-adv', 'Advanced search', 'Search all 31,102 verses by word, phrase, book or Strong\'s number.'], ['parallel', 'Parallel Bible', 'Two or three translations side by side.'], ['rainbow', 'Cross-reference rainbow', 'See the 7,000 strongest links between chapters.'], ['written', 'When was it written?', 'All 66 books on one timeline.'], ['concordance', 'Hebrew & Greek concordance', 'Strong\'s numbers and every occurrence.'], ['prophecy', 'Prophecy and fulfilment', '44 promises and where they were fulfilled.'], ['harmony', 'Gospel harmony', 'The four Gospels side by side, event by event.'], ['places', 'Every Bible place', '1,300 places on one map.'], ['events', 'Events map', '500 events by era.'], ['museums', 'Bible finds in museums', 'Where to see the discoveries today.'], ['lesson', 'Lesson builder', 'Build, print and present a sermon or lesson.'], ['versepic', 'Verse pictures', 'Share a verse on a photo of a Bible place.'], ['measures', 'Money, weights & measures', 'Every Bible unit in today\'s terms, with money in rand.'], ['names', 'Names of God', 'The Hebrew and Greek names of God and what they mean.'], ['parables', 'Parables of Jesus', 'Every parable through the lens of grace.'], ['miracles', 'Miracles of Jesus', 'The miracles on the map.']];
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">Everything for deeper study</p><h1>Study tools</h1></div></div><div class="tiles">${T.map(([h, t, d]) => `<button class="tile" data-go="${h}"><b>${t}</b><span>${d}</span></button>`).join('')}</div></div></section>`;
}

/* ======================================================================================
   STAGE 8: book introductions, Tabernacle & Temple, Jerusalem through time, learn Hebrew & Greek,
   fasting tracker, family devotions, reading modes, quiz battles, shareable badges.
   ====================================================================================== */
/* ---------- book introductions ---------- */
const BINTRO = window.JOM_BOOKS || [];
function viewBooks(n) {
  setNav('read'); const i = n === '' || n == null ? -1 : +n;
  if (i >= 0 && BINTRO[i]) { const [name, au, dt, to, th, kv, ol, sum] = BINTRO[i]; document.title = `${name} — introduction — Just One More Lord`;
    main.innerHTML = `<section class="band"><div class="wrap prose"><div class="crumbs"><button data-go="books">Books of the Bible</button> › ${esc(name)}</div><p class="kicker">${i < 39 ? 'Old Testament' : 'New Testament'} · book ${i + 1} of 66</p><h1>${esc(name)}</h1><p class="lead">${esc(sum)}</p>
      <div class="facts pfacts">${[['Author', au], ['Written', dt], ['Written to', to], ['Chapters', (conc.byCode ? (conc.starts?.[i]?.counts.length || '') : '') || '']].filter(x => x[1]).map(([k, v]) => `<div><span>${k}</span><b>${esc(String(v))}</b></div>`).join('')}</div>
      <h3>Key themes</h3><div class="chips">${th.split(/;\s*/).map(t => `<span class="chip static">${esc(t)}</span>`).join('')}</div>
      <h3>Key verse</h3><div class="verse"><button class="vref" data-verse="${esc(kv)}">${esc(kv)}</button><div class="vtext" id="bkv"><span class="spin"></span></div></div>
      <h3>Outline</h3><ol class="outline">${ol.map(([s, c]) => { const ch1 = String(c).split(/[–-]/)[0].trim(); return `<li><button class="inl" data-read-book="${i}" data-ch="${ch1}">${esc(s)}</button> <span class="muted">chapter${/[–-]/.test(c) ? 's' : ''} ${esc(c)}</span></li>`; }).join('')}</ol>
      <div class="linkrow"><button class="btn" data-read-book="${i}" data-ch="1">Start reading ${esc(name)}</button>${i > 0 ? `<button class="btn ghost sm" data-go="books-${i - 1}">← ${esc(BINTRO[i - 1][0])}</button>` : ''}${i < 65 ? `<button class="btn ghost sm" data-go="books-${i + 1}">${esc(BINTRO[i + 1][0])} →</button>` : ''}</div>
      <p class="small muted">Authorship and dates follow common evangelical reference works; scholars debate many of them.</p></div></section>`;
    loadConc().then(() => { const c = conc.starts?.[i]; const f = $('.pfacts'); if (c && f && !/Chapters/.test(f.textContent)) f.insertAdjacentHTML('beforeend', `<div><span>Chapters</span><b>${c.counts.length}</b></div>`); }).catch(() => {});
    bibleText(kv).then(v => { $('#bkv').innerHTML = verseHTML(v); }).catch(() => glossVerse(kv).then(t => { $('#bkv').textContent = t; }).catch(() => { $('#bkv').textContent = ''; })); return; }
  document.title = 'Books of the Bible — Just One More Lord';
  const grp = [['The Law', 0, 5], ['History', 5, 17], ['Poetry & wisdom', 17, 22], ['Major prophets', 22, 27], ['Minor prophets', 27, 39], ['Gospels', 39, 43], ['Acts', 43, 44], ['Paul\'s letters', 44, 57], ['Other letters', 57, 65], ['Prophecy', 65, 66]];
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">66 books, one story</p><h1>Books of the Bible</h1><p>An introduction to every book: who wrote it, when and to whom, its key themes, a key verse and an outline.</p></div></div>
    ${grp.map(([g, a, b]) => `<h2 class="libh">${g}</h2><div class="bookgrid">${BINTRO.slice(a, b).map((x, k) => `<button class="bookcard${a + k < 39 ? ' ot' : ' nt'}" data-go="books-${a + k}"><b>${esc(x[0])}</b><span>${esc(x[7])}</span></button>`).join('')}</div>`).join('')}</div></section>`;
}
document.addEventListener('click', async e => { const b = e.target.closest('[data-read-book]'); if (!b) return; e.preventDefault(); await loadConc(); const bk = conc.starts[+b.dataset.readBook]; if (bk) go(`read-${bk.code}.${b.dataset.ch || 1}`); });

/* ---------- Tabernacle and Temple (interactive diagrams) ---------- */
const TAB = [
  ['gate', 'The gate', 'Exodus 27:16', 'The only way into the courtyard — one wide gate facing east, woven in blue, purple and scarlet.', 'Jesus said, "I am the gate; whoever enters through me will be saved" (John 10:9).'],
  ['altar', 'Bronze altar', 'Exodus 27:1-8', 'The altar of burnt offering, where animals were sacrificed for sin. Everyone who came near God came first to the altar.', 'Jesus is the Lamb of God who takes away the sin of the world (John 1:29; Hebrews 10:10).'],
  ['laver', 'Bronze basin', 'Exodus 30:17-21', 'The priests washed their hands and feet here before serving, made from the bronze mirrors of the women (Exodus 38:8).', 'Cleansing by the washing of water with the word (Ephesians 5:26; Titus 3:5).'],
  ['table', 'Table of the bread', 'Exodus 25:23-30', 'Twelve loaves, one for each tribe, always set before the Lord — the "bread of the Presence".', 'Jesus said, "I am the bread of life" (John 6:35).'],
  ['lamp', 'Golden lampstand', 'Exodus 25:31-40', 'A seven-branched lampstand of pure gold, the only light in the Holy Place, kept burning always.', 'Jesus said, "I am the light of the world" (John 8:12).'],
  ['incense', 'Altar of incense', 'Exodus 30:1-10', 'Fragrant incense burned morning and evening before the curtain — a picture of prayer rising to God (Psalm 141:2).', 'Jesus always lives to intercede for us (Hebrews 7:25).'],
  ['veil', 'The curtain', 'Exodus 26:31-33', 'A thick curtain embroidered with cherubim separated the Holy Place from the Most Holy Place.', 'At Jesus\' death the Temple curtain tore from top to bottom — the way to God is open (Matthew 27:51; Hebrews 10:19-20).'],
  ['ark', 'Ark of the covenant', 'Exodus 25:10-22', 'A gold-covered chest holding the tablets of the Law, with the "mercy seat" on top where the high priest sprinkled blood once a year on the Day of Atonement.', 'God put forward Christ as the place of atonement by his blood (Romans 3:25; Hebrews 9:11-12).']
];
function tabSVG(kind) {
  const herod = kind === 'temple';
  const box = (id, x, y, w, h, label, cls = '') => `<g class="tpart ${cls}" data-tp="${id}" tabindex="0" role="button" aria-label="${label}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4"/><text x="${x + w / 2}" y="${y + h / 2 + 5}" text-anchor="middle">${label}</text></g>`;
  return `<svg viewBox="0 0 800 420" class="tabsvg" role="img" aria-label="${herod ? 'Plan of the Temple' : 'Plan of the Tabernacle'}">
    <rect x="10" y="10" width="780" height="400" rx="10" class="court"/><text x="400" y="34" text-anchor="middle" class="clabel">${herod ? 'Courts of the Temple (Solomon\'s Temple followed the same plan)' : 'Courtyard of the Tabernacle (about 50 × 25 metres)'}</text>
    ${box('gate', 14, 170, 34, 80, 'Gate', 'gate')}
    ${box('altar', 110, 175, 90, 70, 'Altar')}
    ${box('laver', 250, 185, 60, 50, 'Basin')}
    <rect x="360" y="110" width="410" height="200" rx="6" class="tent"/><text x="520" y="132" text-anchor="middle" class="clabel">Holy Place</text><text x="700" y="132" text-anchor="middle" class="clabel">Most Holy</text>
    ${box('table', 400, 145, 120, 40, 'Table of bread')}
    ${box('lamp', 400, 245, 120, 40, 'Lampstand')}
    ${box('incense', 545, 190, 70, 40, 'Incense')}
    ${box('veil', 632, 115, 14, 190, '', 'veil')}
    ${box('ark', 665, 180, 90, 60, 'Ark')}
    <text x="400" y="395" text-anchor="middle" class="clabel small">East ← entrance · Tap any part</text></svg>`;
}
function viewTabernacle(kind) {
  setNav('read'); kind = kind === 'temple' ? 'temple' : 'tabernacle'; document.title = (kind === 'temple' ? 'The Temple' : 'The Tabernacle') + ' — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">Exodus 25–40 · 1 Kings 6–8 · Hebrews 8–10</p><h1>${kind === 'temple' ? 'The Temple' : 'The Tabernacle'}</h1><p>${kind === 'temple' ? 'Solomon\'s Temple in Jerusalem (and later the Second Temple rebuilt by Herod) kept the same pattern as the Tabernacle, on a grander scale. Jesus taught in its courts.' : 'The portable tent where God met with Israel in the wilderness. Every part was a picture — and the New Testament shows how each points to Jesus.'} Tap any part of the plan.</p></div>
    <div class="linkrow"><button class="chip" data-go="tabernacle" aria-pressed="${kind !== 'temple'}">Tabernacle</button><button class="chip" data-go="tabernacle-temple" aria-pressed="${kind === 'temple'}">Temple</button><button class="btn ghost sm" data-go="jerusalem">Jerusalem through time</button></div></div>
    <div class="tabwrap">${tabSVG(kind)}</div><div id="tabinfo" class="panel" style="margin-top:14px"><p class="muted">Start at the gate on the left, the way a worshipper would enter, and move towards the Ark.</p></div>
    <h2 class="libh">Walk through in order</h2><ol class="outline">${TAB.map(t => `<li><button class="inl" data-tp="${t[0]}">${esc(t[1])}</button> <span class="muted">${esc(t[2])}</span></li>`).join('')}</ol>
    ${kind === 'temple' ? `<p>Solomon dedicated the first Temple about 960 BC (<button class="vref sm" data-verse="1 Kings 8:10-11">1 Kings 8:10-11</button>). Babylon destroyed it in 586 BC; the returned exiles rebuilt it (<button class="vref sm" data-verse="Ezra 6:15">Ezra 6:15</button>), and Herod the Great rebuilt and enlarged it from about 20 BC. The Romans destroyed it in AD 70, as Jesus foretold (<button class="vref sm" data-verse="Luke 21:6">Luke 21:6</button>). <button class="inl" data-go="place-temple-mount">Visit the Temple Mount →</button></p>` : ''}</div></section>`;
  const show = id => { const t = TAB.find(x => x[0] === id); if (!t) return; $$('.tpart').forEach(g => g.classList.toggle('on', g.dataset.tp === id));
    $('#tabinfo').innerHTML = `<p class="kicker">${esc(t[2])}</p><h2>${esc(t[1])}</h2><p>${esc(t[3])}</p><p class="devopray"><b>Pointing to Jesus:</b> ${esc(t[4])}</p><div class="linkrow"><button class="btn ghost sm" data-verse="${esc(t[2])}">Read ${esc(t[2])}</button>${TAB.indexOf(t) < TAB.length - 1 ? `<button class="btn sm" data-tp="${TAB[TAB.indexOf(t) + 1][0]}">Next: ${esc(TAB[TAB.indexOf(t) + 1][1])} →</button>` : ''}</div>`; };
  main.onclick = e => { const g = e.target.closest('[data-tp]'); if (g) { show(g.dataset.tp); if (!g.closest('svg')) $('#tabinfo').scrollIntoView({ block: 'center', behavior: 'smooth' }); } };
  main.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset?.tp) { e.preventDefault(); show(e.target.dataset.tp); } };
}

/* ---------- Jerusalem through time ---------- */
const JPOLY = { david: [[31.7766, 35.2352], [31.7766, 35.2366], [31.7720, 35.2363], [31.7700, 35.2356], [31.7712, 35.2341], [31.7745, 35.2343]], mount: [[31.7810, 35.2343], [31.7810, 35.2364], [31.7764, 35.2366], [31.7762, 35.2347]],
  west: [[31.7790, 35.2298], [31.7776, 35.2346], [31.7712, 35.2341], [31.7700, 35.2300], [31.7738, 35.2283], [31.7772, 35.2287]], north: [[31.7832, 35.2296], [31.7832, 35.2342], [31.7792, 35.2344], [31.7790, 35.2298]], mount2: [[31.7812, 35.2338], [31.7812, 35.2368], [31.7755, 35.2368], [31.7752, 35.2342]] };
const JSITES = [['Gihon Spring', 31.7732, 35.2366, 'all'], ['Pool of Siloam', 31.7705, 35.2353, 'hez'], ['Hezekiah\'s tunnel', 31.7720, 35.2361, 'hez'], ['Golgotha (Church of the Holy Sepulchre)', 31.7784, 35.2296, 'jesus'], ['Antonia Fortress', 31.7807, 35.2337, 'jesus'], ['Herod\'s palace', 31.7762, 35.2283, 'jesus'], ['Garden of Gethsemane', 31.7795, 35.2397, 'jesus'], ['Pool of Bethesda', 31.7815, 35.2360, 'jesus']];
const JERAS = [
  ['david', 'David\'s city', 'c. 1000 BC', '2 Samuel 5:6-9', 'David captures the Jebusite fortress of Zion on a narrow ridge above the Gihon Spring and makes it his capital — about 4 hectares.', [['City of David', '#ffc72c', 'david']]],
  ['solomon', 'Solomon\'s Jerusalem', 'c. 950 BC', '1 Kings 6:1', 'Solomon extends the city north to Mount Moriah and builds the Temple and his palace there.', [['City of David', '#ffc72c', 'david'], ['Temple and palace', '#00d1ff', 'mount']]],
  ['hez', 'Hezekiah\'s Jerusalem', 'c. 700 BC', '2 Chronicles 32:30', 'Refugees from the fallen north swell the city onto the western hill. Hezekiah builds a broad wall and cuts a tunnel to bring the Gihon water inside before the Assyrian siege.', [['City of David', '#ffc72c', 'david'], ['Temple Mount', '#00d1ff', 'mount'], ['Western hill (Mishneh)', '#39ff9c', 'west']]],
  ['neh', 'Nehemiah\'s Jerusalem', 'c. 445 BC', 'Nehemiah 6:15', 'After the exile the returned community is small. Nehemiah rebuilds the walls around the old City of David and the rebuilt Temple in 52 days.', [['Rebuilt city', '#ffc72c', 'david'], ['Second Temple', '#00d1ff', 'mount']]],
  ['jesus', 'Jerusalem in the time of Jesus', 'c. AD 30', 'Luke 19:41', 'Herod the Great has doubled the Temple platform and built palaces and towers. The city covers both hills and is spreading north. Golgotha lies just outside the wall.', [['Lower city', '#ffc72c', 'david'], ['Herod\'s Temple platform', '#00d1ff', 'mount2'], ['Upper city', '#39ff9c', 'west'], ['New northern quarter', '#ff7aa8', 'north']]]
];
function viewJerusalem(id) {
  setNav('atlas'); const e = JERAS.find(x => x[0] === id) || JERAS[JERAS.length - 1]; document.title = `${e[1]} — Jerusalem through time`;
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">Jerusalem through time</p><h1>${esc(e[1])}</h1><p>${esc(e[2])} · ${esc(e[4])} <button class="vref sm" data-verse="${esc(e[3])}">${esc(e[3])}</button></p></div><div class="linkrow"><button class="btn ghost sm" data-go="place-jerusalem">Jerusalem today</button><button class="btn ghost sm" data-go="tabernacle-temple">The Temple</button></div></div>
    <div class="chips">${JERAS.map(x => `<button class="chip" data-go="jerusalem-${x[0]}" aria-pressed="${x[0] === e[0]}">${esc(x[2])} · ${esc(x[1].replace(/'s Jerusalem|Jerusalem in the time of /, ''))}</button>`).join('')}</div>
    <div class="mapbox tall" id="jmap" style="margin-top:14px"></div><div class="maplegend">${e[5].map(([l, c]) => `<span><span class="dot" style="background:${c};color:${c}"></span> ${esc(l)}</span>`).join('')}</div>
    <p class="small muted">Outlines are simplified sketches based on archaeological reconstructions; the exact lines of the ancient walls are still debated.</p>
    <div class="linkrow">${JERAS.indexOf(e) > 0 ? `<button class="btn ghost sm" data-go="jerusalem-${JERAS[JERAS.indexOf(e) - 1][0]}">← Earlier</button>` : ''}${JERAS.indexOf(e) < JERAS.length - 1 ? `<button class="btn sm" data-go="jerusalem-${JERAS[JERAS.indexOf(e) + 1][0]}">Later →</button>` : ''}</div></div></section>`;
  const order = JERAS.map(x => x[0]), at = order.indexOf(e[0]);
  makeMap($('#jmap'), { areas: e[5].map(([label, color, k]) => ({ label, color, pts: JPOLY[k], permanent: true })), markers: JSITES.filter(s => s[3] === 'all' || order.indexOf(s[3]) <= at).map(s => ({ lat: s[1], lon: s[2], label: s[0], kind: 'place' })), maxZoom: 16, fitPad: 30 });
}

/* ---------- learn Hebrew and Greek ---------- */
const HEB = [['א', 'Aleph', 'silent', 'ox'], ['ב', 'Bet', 'b / v', 'house'], ['ג', 'Gimel', 'g', 'camel'], ['ד', 'Dalet', 'd', 'door'], ['ה', 'He', 'h', 'window'], ['ו', 'Vav', 'v / o / u', 'hook'], ['ז', 'Zayin', 'z', 'weapon'], ['ח', 'Het', 'ch (as in Bach)', 'fence'], ['ט', 'Tet', 't', 'basket'], ['י', 'Yod', 'y', 'hand'], ['כ', 'Kaf', 'k / kh', 'palm'], ['ל', 'Lamed', 'l', 'ox-goad'], ['מ', 'Mem', 'm', 'water'], ['נ', 'Nun', 'n', 'fish'], ['ס', 'Samekh', 's', 'prop'], ['ע', 'Ayin', 'silent (throat)', 'eye'], ['פ', 'Pe', 'p / f', 'mouth'], ['צ', 'Tsadi', 'ts', 'fish-hook'], ['ק', 'Qof', 'q', 'back of head'], ['ר', 'Resh', 'r', 'head'], ['שׁ', 'Shin', 'sh / s', 'tooth'], ['ת', 'Tav', 't', 'mark']];
const GRK = [['Α α', 'Alpha', 'a'], ['Β β', 'Beta', 'b'], ['Γ γ', 'Gamma', 'g'], ['Δ δ', 'Delta', 'd'], ['Ε ε', 'Epsilon', 'e (short)'], ['Ζ ζ', 'Zeta', 'z / dz'], ['Η η', 'Eta', 'ē (long)'], ['Θ θ', 'Theta', 'th'], ['Ι ι', 'Iota', 'i'], ['Κ κ', 'Kappa', 'k'], ['Λ λ', 'Lambda', 'l'], ['Μ μ', 'Mu', 'm'], ['Ν ν', 'Nu', 'n'], ['Ξ ξ', 'Xi', 'x'], ['Ο ο', 'Omicron', 'o (short)'], ['Π π', 'Pi', 'p'], ['Ρ ρ', 'Rho', 'r'], ['Σ σ ς', 'Sigma', 's'], ['Τ τ', 'Tau', 't'], ['Υ υ', 'Upsilon', 'u / y'], ['Φ φ', 'Phi', 'ph'], ['Χ χ', 'Chi', 'ch'], ['Ψ ψ', 'Psi', 'ps'], ['Ω ω', 'Omega', 'ō (long)']];
async function viewLearn(arg) {
  setNav('read'); const [lang, tab] = String(arg || 'hebrew').split('-'); const heb = lang !== 'greek'; document.title = `Learn ${heb ? 'Hebrew' : 'Greek'} — Just One More Lord`;
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">Read the Bible in its original languages</p><h1>Learn ${heb ? 'Biblical Hebrew' : 'New Testament Greek'}</h1><p>${heb ? 'The Old Testament was written mostly in Hebrew, read from right to left.' : 'The New Testament was written in Koine (common) Greek.'} Start with the alphabet, then learn the most common words — the top 100 cover about half of all the words in the ${heb ? 'Old' : 'New'} Testament.</p></div></div>
    <div class="chips"><button class="chip" data-go="learn-hebrew" aria-pressed="${heb}">Hebrew</button><button class="chip" data-go="learn-greek" aria-pressed="${!heb}">Greek</button><span style="width:16px"></span>${[['abc', 'Alphabet'], ['words', 'Top 100 words'], ['cards', 'Flashcards']].map(([k, l]) => `<button class="chip" data-go="learn-${heb ? 'hebrew' : 'greek'}-${k}" aria-pressed="${(tab || 'abc') === k}">${l}</button>`).join('')}</div><div id="lbody" style="margin-top:18px"><p class="muted"><span class="spin"></span></p></div></div></section>`;
  const body = $('#lbody'); const t = tab || 'abc';
  if (t === 'abc') { body.innerHTML = `<div class="abcgrid${heb ? ' rtl' : ''}">${(heb ? HEB : GRK).map(l => `<div class="abc"><b class="${heb ? 'heb' : 'grk'}">${l[0]}</b><span>${esc(l[1])}</span><small>${esc(l[2])}${l[3] ? ' · “' + esc(l[3]) + '”' : ''}</small></div>`).join('')}</div>
    <p class="small muted">${heb ? 'Five letters have a different form at the end of a word: ך ם ן ף ץ. Vowels are written as small marks above and below the letters.' : 'Σ is written ς at the end of a word. Breathing marks (῾ ᾿) show whether a word starts with an "h" sound.'}</p>`; return; }
  await loadConc(); const top = conc.keys.filter(k => k[0] === (heb ? 'H' : 'G') && conc.lex[k][7] > 0 && /[a-z]{2}/.test(conc.lex[k][3] || '') && !/^(of |to |the |a |and )?[A-Z]/.test(conc.lex[k][3]) && !/^(the |[^a-z])$/.test(conc.lex[k][3])).sort((a, b) => conc.lex[b][7] - conc.lex[a][7]).slice(0, 100);
  if (t === 'words') { body.innerHTML = `<div class="rlist">${top.map((k, i) => { const L = conc.lex[k]; return `<button class="ritem" data-go="strong-${k}"><div><b><span class="${heb ? 'heb' : 'grk'}">${esc(L[0])}</span> · ${esc(L[1])}</b><span>${i + 1}. ${esc(L[3])} — ${esc(String(L[4] || '').slice(0, 90))}</span></div><span class="tag">${L[7].toLocaleString()}×</span></button>`; }).join('')}</div>`; return; }
  if (!MY.lang || typeof MY.lang !== 'object') MY.lang = {}; let deck = shuffle(top.filter(k => !(MY.lang[k] >= 3))).slice(0, 20), i = 0, known = 0;
  const card = () => { if (i >= deck.length) { body.innerHTML = `<div class="kdone"><div class="kic">🎓</div><h2>${known} of ${deck.length} known</h2><p>${Object.values(MY.lang).filter(v => v >= 3).length} of 100 words learned so far.</p><button class="btn" data-go="learn-${heb ? 'hebrew' : 'greek'}-cards">Another round</button></div>`; track(); return; }
    const k = deck[i], L = conc.lex[k];
    body.innerHTML = `<div class="flash" id="fc" tabindex="0"><p class="kicker">Card ${i + 1} of ${deck.length}</p><div class="fw ${heb ? 'heb' : 'grk'}">${esc(L[0])}</div><div class="fb" hidden><p class="xl"><b>${esc(L[3])}</b> · ${esc(L[1])}</p><p class="small muted">${esc(String(L[4] || '').slice(0, 160))} · used ${L[7].toLocaleString()} times</p></div>
      <div class="linkrow" style="justify-content:center"><button class="btn ghost" id="fshow">Show meaning</button><button class="btn" id="fyes" hidden>✓ I knew it</button><button class="btn ghost" id="fno" hidden>Not yet</button></div></div>`;
    $('#fshow').onclick = () => { $('.fb').hidden = false; $('#fshow').hidden = true; $('#fyes').hidden = $('#fno').hidden = false; };
    $('#fyes').onclick = () => { MY.lang[k] = (MY.lang[k] || 0) + 1; known++; saveMy(); i++; card(); }; $('#fno').onclick = () => { MY.lang[k] = 0; saveMy(); i++; card(); }; };
  card();
}

/* ---------- fasting tracker ---------- */
if (!Array.isArray(MY.fasts)) MY.fasts = [];
const FTYPES = [['water', 'Water fast', 'Water only.'], ['daniel', 'Daniel fast', 'Vegetables, fruit, grains and water — no meat, sweets or wine (Daniel 1:12; 10:3).'], ['meal', 'Skip a meal', 'Give up one or more meals and pray instead.'], ['media', 'Media fast', 'Put down phone, TV or social media and seek God.'], ['partial', 'Sunrise to sunset', 'No food during daylight hours.']];
const FVERSES = ['Matthew 6:16-18', 'Isaiah 58:6', 'Joel 2:12', 'Ezra 8:23', 'Matthew 4:4', 'Acts 13:2-3', 'Esther 4:16', 'Daniel 9:3', 'Psalms 35:13', 'Nehemiah 1:4'];
function viewFasting() {
  setNav('community'); document.title = 'Fasting — Just One More Lord'; const cur = MY.fasts.find(f => !f.end);
  const hrs = ms => { const h = Math.floor(ms / 36e5), m = Math.floor(ms % 36e5 / 6e4); return `${h} h ${String(m).padStart(2, '0')} min`; };
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">"When you fast…" · Matthew 6:17</p><h1>Fasting</h1><p>Set aside food or distractions to seek God. Track your fast, read encouraging Scripture and record what God shows you. Please check with a doctor first if you have a medical condition, are pregnant or take medication, and never fast from water.</p></div></div>
    ${cur ? `<div class="panel fastnow"><p class="kicker">Fasting now · ${esc(FTYPES.find(t => t[0] === cur.type)?.[1] || '')}</p><div class="fclock" id="fclock">${hrs(Date.now() - cur.start)}</div><div class="prog big"><i style="width:${Math.min(100, 100 * (Date.now() - cur.start) / (cur.goal * 36e5)).toFixed(1)}%"></i></div><p class="small muted">Goal: ${cur.goal} hours${cur.for ? ' · praying for ' + esc(cur.for) : ''}</p>
      <div class="verse"><button class="vref" data-verse="${esc(FVERSES[Math.floor((Date.now() - cur.start) / 36e5) % FVERSES.length])}">${esc(FVERSES[Math.floor((Date.now() - cur.start) / 36e5) % FVERSES.length])}</button><span class="small muted"> · a new verse each hour</span></div>
      <label class="notebox"><span class="kicker">What is God showing you?</span><textarea id="fnote" rows="3">${esc(cur.note || '')}</textarea></label><div class="linkrow"><button class="btn" id="fend">End fast</button></div></div>`
      : `<div class="panel authform" style="max-width:560px"><h2>Start a fast</h2><label>Type<select id="ftype">${FTYPES.map(t => `<option value="${t[0]}">${t[1]} — ${t[2]}</option>`).join('')}</select></label><label>Length<select id="fgoal">${[12, 16, 24, 36, 48, 72, 168, 504].map(h => `<option value="${h}"${h === 24 ? ' selected' : ''}>${h < 168 ? h + ' hours' : h / 24 + ' days'}</option>`).join('')}</select></label><label>Praying for (optional)<input id="ffor" maxlength="80"></label><button class="btn" id="fstart">Start fasting</button><a class="btn ghost sm" id="fcal" download="fast-reminders.ics">Add hourly prayer reminders to my calendar</a></div>`}
    <h2 class="libh">My fasts</h2>${MY.fasts.filter(f => f.end).length ? `<div class="rlist">${MY.fasts.filter(f => f.end).reverse().map(f => `<div class="ritem"><div><b>${esc(FTYPES.find(t => t[0] === f.type)?.[1] || 'Fast')} · ${hrs(f.end - f.start)}</b><span>${new Date(f.start).toLocaleDateString()}${f.for ? ' · for ' + esc(f.for) : ''}${f.note ? ' — ' + esc(f.note.slice(0, 120)) : ''}</span></div></div>`).join('')}</div>` : '<p class="empty">No fasts recorded yet.</p>'}</div></section>`;
  if (cur) { const t = setInterval(() => { const el = $('#fclock'); if (!el) return clearInterval(t); el.textContent = hrs(Date.now() - cur.start); }, 30000);
    $('#fnote').oninput = e => { cur.note = e.target.value; saveMy(); }; $('#fend').onclick = () => { cur.end = Date.now(); saveMy(); toast('Fast ended — well done'); notify('Fast completed', `You fasted for ${hrs(cur.end - cur.start)}.`, 'fasting'); viewFasting(); }; }
  else { $('#fstart').onclick = () => { MY.fasts.push({ type: $('#ftype').value, goal: +$('#fgoal').value, for: $('#ffor').value.trim(), start: Date.now() }); saveMy(); track(); toast('Fast started — God bless you'); viewFasting(); };
    const mk = () => { const g = +$('#fgoal').value, n = Math.min(g, 72); const s = new Date(); const ev = []; for (let h = 3; h <= n; h += 3) { const d = new Date(s.getTime() + h * 36e5); const z = d.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
        ev.push('BEGIN:VEVENT', `UID:fast-${h}-${Date.now()}@justonemorelord`, `DTSTAMP:${z}`, `DTSTART:${z}`, 'DURATION:PT5M', `SUMMARY:Fasting: pause and pray (${h} h)`, 'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', 'DESCRIPTION:Pause and pray', 'END:VALARM', 'END:VEVENT'); }
      $('#fcal').href = URL.createObjectURL(new Blob([['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Just One More Lord//EN', ...ev, 'END:VCALENDAR'].join('\r\n')], { type: 'text/calendar' })); };
    $('#fgoal').onchange = mk; mk(); }
}

/* ---------- family devotions ---------- */
function familyToday() { const d = dayIndex(); const s = KSTORIES[((d % KSTORIES.length) + KSTORIES.length) % KSTORIES.length]; const dv = Object.entries(DEVOS); const v = dv[((d % dv.length) + dv.length) % dv.length]; return { s, v }; }
function viewFamily2() {
  setNav(''); document.title = 'Family devotion — Just One More Lord'; const { s: [ic, title, pid, ref, txt], v: [vid, dvv] } = familyToday(); const p = byId[pid];
  const qs = [`What happened in the story of “${title}”?`, `How did the people in this story trust God — or not?`, `When do you need to trust God like this?`, `What is one thing we can thank God for today?`];
  const acts = ['Find the place on the map together and guess how long it would take to walk there.', 'Act out the story — everyone takes a part!', 'Draw a picture of the story and put it on the fridge.', 'Say the key verse together three times, then try it without looking.', 'Each person names one thing they want to pray about this week.'];
  main.innerHTML = `<section class="band kids"><div class="wrap prose"><p class="kicker">Family devotion · ${new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })} · about 10 minutes</p><h1>${ic} ${esc(title)}</h1>
    <div class="linkrow"><button class="btn sm" id="fread">🔊 Read the story aloud</button>${p ? `<button class="btn ghost sm" data-go="place-${p.id}">📍 ${esc(p.n)}</button>` : ''}<button class="btn ghost sm" data-verse="${esc(ref)}">${esc(ref)}</button></div>
    <h3>1 · Read</h3><p class="lead">${esc(txt)}</p>
    <h3>2 · Talk about it</h3><ol>${qs.map(q => `<li>${esc(q)}</li>`).join('')}</ol>
    <h3>3 · For the grown-ups</h3><p><b>${esc(dvv[0])}</b> — ${esc(dvv[2])}</p>
    <h3>4 · Do it together</h3><p>${esc(acts[dayIndex() % acts.length])}</p>
    <h3>5 · Pray</h3><p class="devopray">${esc(dvv[3])} Amen.</p>
    <div class="linkrow"><button class="btn" id="fdone">✓ We did it today</button><button class="btn ghost sm" data-go="kids">Kids' corner</button><a class="btn ghost sm" id="fcal2" download="family-devotion.ics">Daily reminder</a></div>
    <p class="small muted">A new story and reflection every day.</p></div></section>`;
  $('#fread').onclick = () => { if (!('speechSynthesis' in window)) return; speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(title + '. ' + txt); const vv = ttsVoice(); if (vv) u.voice = vv; u.rate = .92; speechSynthesis.speak(u); };
  $('#fdone').onclick = () => { MY.famDays = MY.famDays || {}; MY.famDays[today()] = 1; saveMy(); track(); toast(`Family devotions: ${Object.keys(MY.famDays).length} day${Object.keys(MY.famDays).length === 1 ? '' : 's'} together`); };
  $('#fcal2').href = URL.createObjectURL(new Blob([['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Just One More Lord//EN', 'BEGIN:VEVENT', 'UID:family-' + Date.now() + '@justonemorelord', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z', 'DTSTART:' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + 'T183000', 'DURATION:PT15M', 'RRULE:FREQ=DAILY', 'SUMMARY:Family devotion', 'URL:' + SITE + '#family-devotion', 'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', 'DESCRIPTION:Family devotion time', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')], { type: 'text/calendar' }));
}

/* ---------- reading modes (reader) ---------- */
const RMODES = [['', 'Neon'], ['paper', 'Paper'], ['sepia', 'Sepia'], ['night', 'Night']];
function applyReadMode() { document.documentElement.dataset.read = localStorage.getItem('jom:readmode') || ''; }
applyReadMode();
function readModeBar() { const m = localStorage.getItem('jom:readmode') || '', lh = localStorage.getItem('jom:lh') || '1.7'; return `<span class="rmodes" role="group" aria-label="Reading mode">${RMODES.map(([k, l]) => `<button class="rm rm-${k || 'neon'}" data-rm="${k}" aria-pressed="${k === m}" title="${l} mode">${l}</button>`).join('')}</span>
  <span class="rmodes" role="group" aria-label="Line spacing">${[['1.45', 'Compact'], ['1.7', 'Normal'], ['2.05', 'Roomy']].map(([v, l]) => `<button class="rm" data-lh="${v}" aria-pressed="${v === lh}">${l} lines</button>`).join('')}</span>
  <span class="rmodes" role="group" aria-label="Text size"><button class="rm" data-rsz="-0.1" aria-label="Smaller text">A−</button><button class="rm" data-rsz="0.1" aria-label="Bigger text">A+</button></span>`; }
const applyLH = () => document.documentElement.style.setProperty('--rlh', localStorage.getItem('jom:lh') || '1.7'); applyLH();
document.addEventListener('click', e => { const l = e.target.closest('[data-lh]'); if (l) { localStorage.setItem('jom:lh', l.dataset.lh); applyLH(); $$('[data-lh]').forEach(x => x.setAttribute('aria-pressed', x === l)); }
  const z = e.target.closest('[data-rsz]'); if (z) { PREF.size = Math.min(1.8, Math.max(.8, Math.round(((PREF.size || 1) + +z.dataset.rsz) * 10) / 10)); savePrefs(); toast(`Text size ${Math.round(PREF.size * 100)}%`); } });
document.addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (!b) return; localStorage.setItem('jom:readmode', b.dataset.rm); applyReadMode(); $$('[data-rm]').forEach(x => x.setAttribute('aria-pressed', x.dataset.rm === b.dataset.rm)); });

/* ---------- quiz battles (same questions for everyone with the link) ---------- */
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
function battleQs(seed) { const r = rng(seed); const pool = PLACES.filter(p => p.v?.length); const picks = [];
  while (picks.length < 10) { const p = pool[Math.floor(r() * pool.length)]; const qs = questionsFor(p); if (!qs.length) continue; const q = qs[Math.floor(r() * qs.length)]; if (picks.some(x => x.q === q.q)) continue;
    const o = [q.a, ...q.o.slice(0, 3)]; for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } picks.push({ ...q, opts: o }); } return picks; }
function viewBattle(arg) {
  setNav('quiz'); const [seedS, scoreS, ...nm] = String(arg || '').split('-'); const seed = +seedS || Math.floor(Math.random() * 1e9); const rival = nm.length ? decodeURIComponent(nm.join('-')) : '', rivalScore = scoreS !== undefined && scoreS !== '' ? +scoreS : null;
  document.title = 'Quiz battle — Just One More Lord'; const qs = battleQs(seed); let i = 0, sc = 0;
  const intro = () => { main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">Quiz battle</p><h1>${rival ? `<span class="neon-txt">${esc(rival)}</span> challenges you!` : 'Start a quiz battle'}</h1>
    <p class="lead">${rival ? `${esc(rival)} scored <b>${rivalScore} / 10</b> on these ten questions. Can you beat that?` : 'Ten questions. When you finish, send the link — your friends get exactly the same questions and see your score to beat.'}</p><div class="linkrow"><button class="btn" id="bgo">Start</button></div></div></section>`; $('#bgo').onclick = step; };
  const step = () => { if (i >= qs.length) { const me = myName() || 'A friend'; const won = rivalScore == null ? null : sc > rivalScore ? 'win' : sc === rivalScore ? 'draw' : 'lose'; MY.battles = (MY.battles || 0) + 1; if (sc === 10) MY.quizPerfect = 1; saveMy(); track(); groupReport();
      main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">Quiz battle</p><h1>You scored <span class="neon-txt">${sc} / 10</span></h1>${won ? `<p class="lead">${won === 'win' ? `🏆 You beat ${esc(rival)}!` : won === 'draw' ? `🤝 A draw with ${esc(rival)}!` : `${esc(rival)} wins this time (${rivalScore}).`}</p>` : ''}
        ${myName() ? '' : `<label class="notebox"><span class="kicker">Your name for the challenge</span><input id="bname" maxlength="30" class="authinput"></label>`}<div class="linkrow"><button class="btn" id="bsend">${ICON.share} ${rival ? 'Send it back' : 'Challenge friends'}</button><button class="btn ghost" data-go="battle">New battle</button></div></div></section>`;
      $('#bsend').onclick = () => { const n = ($('#bname')?.value.trim() || myName() || 'A friend'); if ($('#bname')?.value.trim()) { MY.name = n; saveMy(); } shareIt({ title: 'Bible quiz battle', text: `⚔️ I scored ${sc}/10 in a Bible quiz battle. Same 10 questions — can you beat me?`, hash: `battle-${seed}-${sc}-${encodeURIComponent(n)}` }); }; return; }
    const q = qs[i]; main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">Question ${i + 1} of 10${rival ? ` · ${esc(rival)}: ${rivalScore}` : ''} · you: ${sc}</p><div class="prog"><i style="width:${i * 10}%"></i></div><h2 class="qq">${esc(q.q)}</h2><div class="qopts">${q.opts.map((o, k) => `<button class="qopt" data-k="${k}">${esc(o)}</button>`).join('')}</div><div id="qfb"></div></div></section>`;
    $('.qopts').onclick = e => { const b = e.target.closest('.qopt'); if (!b || $('.qopts').dataset.done) return; $('.qopts').dataset.done = 1; const ok = q.opts[+b.dataset.k] === q.a; if (ok) sc++; $$('.qopt').forEach(x => { if (q.opts[+x.dataset.k] === q.a) x.classList.add('right'); else if (x === b) x.classList.add('wrong'); x.disabled = true; });
      setTimeout(() => { i++; step(); }, ok ? 700 : 1500); }; };
  intro();
}

/* ---------- shareable badges and streaks ---------- */
async function shareCard(big, line1, line2) {
  const c = document.createElement('canvas'); c.width = 1080; c.height = 1080; const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 1080, 1080); g.addColorStop(0, '#032433'); g.addColorStop(1, '#3a2a06'); x.fillStyle = g; x.fillRect(0, 0, 1080, 1080);
  const lg = new Image(); lg.src = 'img/logo.png'; await new Promise(r => { lg.onload = r; lg.onerror = r; }); if (lg.width) x.drawImage(lg, 1080 - 230, 40, 190, 190 * lg.height / lg.width);
  x.textAlign = 'center'; x.font = '280px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; x.fillText(big, 540, 560);
  x.fillStyle = '#fff'; x.font = '800 76px Sora, sans-serif'; x.fillText(line1, 540, 720); x.fillStyle = '#ffc72c'; x.font = '600 44px Sora, sans-serif'; x.fillText(line2, 540, 800);
  x.fillStyle = 'rgba(255,255,255,.8)'; x.font = '600 34px Sora, sans-serif'; x.fillText('Just One More Lord', 540, 1000);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .92)); const f = new File([blob], 'just-one-more-lord.jpg', { type: 'image/jpeg' });
  if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], text: `${line1} — ${SITE}` }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'just-one-more-lord.jpg'; a.click();
}
document.addEventListener('click', e => { const b = e.target.closest('[data-sharebadge]'); if (!b) return; e.preventDefault(); const id = b.dataset.sharebadge;
  if (id === 'streak') { shareCard('🔥', `${streak()}-day streak`, 'reading the Bible every day'); return; }
  const bd = BADGES.find(x => x[0] === id); if (bd) shareCard(bd[1], bd[2], bd[3]); });

/* ======================================================================================
   NOTIFICATIONS: in-app notification centre (bell) + phone push notifications (Web Push via Supabase).
   ====================================================================================== */
if (!Array.isArray(MY.inbox)) MY.inbox = [];
if (!MY.nprefs || typeof MY.nprefs !== 'object') MY.nprefs = { badges: 1, reminders: 1, groups: 1, verse: 1 };
function notify(title, body = '', go = '', kind = 'info') {
  if (MY.nprefs[kind] === 0) return; MY.inbox.unshift({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), t: title, b: body, go, k: kind, d: Date.now(), r: 0 }); MY.inbox = MY.inbox.slice(0, 80); saveMy(); bellUpdate();
  if (document.hidden && 'Notification' in window && Notification.permission === 'granted') navigator.serviceWorker?.getRegistration().then(r => r?.showNotification(title, { body, icon: 'icons/app-192.png', badge: 'icons/app-192.png', data: { url: SITE + (go ? '#' + go : '') } })).catch(() => {});
}
function bellUpdate() { const b = $('#bellBtn'); if (!b) return; const n = MY.inbox.filter(x => !x.r).length; b.querySelector('.bcount').textContent = n > 9 ? '9+' : n || ''; b.classList.toggle('has', n > 0); b.setAttribute('aria-label', `Notifications${n ? ', ' + n + ' new' : ''}`); }
function bellBtn() { const t = $('.tools'); if (!t || $('#bellBtn')) return; t.insertAdjacentHTML('afterbegin', `<button class="tbtn bell" id="bellBtn" data-go="notifications" title="Notifications"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg><span class="bcount"></span></button>`); bellUpdate(); }
// wrap badge earning so it also lands in the notification centre
const _checkBadges = checkBadges;
checkBadges = function () { const before = new Set(Object.keys(MY.badges)); _checkBadges(); for (const [id, ic, n, d] of BADGES) if (MY.badges[id] && !before.has(id)) notify(`${ic} Badge earned: ${n}`, d, 'library', 'badges'); };
/* daily reminders, worked out on the device when the app opens */
async function dailyChecks() {
  const k = today(); if (MY.nchk === k && new Date().getHours() < 17) return; const hr = new Date().getHours(); const done = MY.nchkDone || (MY.nchkDone = {});
  const once = (id, fn) => { const key = k + ':' + id; if (done[key]) return; if (fn()) done[key] = 1; };
  once('verse', () => { const x = votd(); if (!x) return false; notify('📖 Verse of the day', x.ref, 'read-' + x.at, 'verse'); return true; });
  once('mem', () => { const n = Object.values(MY.mem || {}).filter(m => m.due <= Date.now()).length; if (!n) return false; notify('🧠 Memory verses to practise', `${n} verse${n === 1 ? '' : 's'} ready for today.`, 'memory', 'reminders'); return true; });
  if (hr >= 17) { once('streak', () => { if (MY.days[k] || !streak()) return false; notify('🔥 Keep your streak going', `You have a ${streak()}-day streak — read a chapter today to keep it.`, 'read', 'reminders'); return true; });
    once('daily', () => { if (MY.daily?.[k]) return false; notify('❓ Today\'s daily challenge', 'One Bible question — can you get it right?', 'daily', 'reminders'); return true; }); }
  once('plan', () => { const act = Object.entries(MY.plans || {}).map(([id, d]) => [ALLPLANS.find(j => j.id === id), d]).filter(([j, d]) => j && (d.done || []).length < j.stops.length); if (!act.length) return false; const [j, d] = act[0]; notify('📅 Your reading plan', `${j.n}: day ${(d.done || []).length + 1} of ${j.stops.length}.`, 'plan-' + j.id, 'reminders'); return true; });
  const f = (MY.fasts || []).find(x => !x.end); if (f && Date.now() - f.start >= f.goal * 36e5) once('fastgoal', () => { notify('🙏 Fasting goal reached', `You reached your ${f.goal}-hour goal. End your fast when you are ready.`, 'fasting', 'reminders'); return true; });
  MY.nchk = k; for (const key of Object.keys(done)) if (!key.startsWith(k)) delete done[key]; saveMy();
  if (typeof GROUP_ON === 'function' && GROUP_ON() && MY.nprefs.groups !== 0) { try { const gs = await myGroups(); const since = MY.ngrp || new Date(Date.now() - 864e5).toISOString();
      for (const g of gs) { const ps = await sbFetch(`/rest/v1/group_prayers?group_id=eq.${g.group_id}&created_at=gt.${encodeURIComponent(since)}&user_id=neq.${AUTH.user.id}&select=name,text&order=created_at.desc&limit=5`);
        ps.forEach(p => notify(`🙏 Prayer request · ${g.groups?.name || 'your group'}`, `${p.name || 'Someone'}: ${p.text.slice(0, 120)}`, 'group-' + g.group_id, 'groups')); }
      MY.ngrp = new Date().toISOString(); saveMy(); } catch {} }
}
/* phone push notifications */
const PUSHKEY = CFG.pushPublicKey || '';
const b64u = s => { const p = '='.repeat((4 - s.length % 4) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, c => c.charCodeAt(0)); };
async function pushState() { if (!('serviceWorker' in navigator) || !('PushManager' in window) || !PUSHKEY || !sbOn()) return 'unsupported'; const reg = await navigator.serviceWorker.getRegistration(); if (!reg) return 'unsupported'; const s = await reg.pushManager.getSubscription(); return s ? 'on' : 'off'; }
async function pushOn() {
  const p = await Notification.requestPermission(); if (p !== 'granted') { toast('Notifications were not allowed — check your phone settings'); return false; }
  const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(PUSHKEY) }); const j = sub.toJSON();
  await pushSave(sub);
  localStorage.setItem('jom:alert', '1'); toast('Phone notifications are on'); return true;
}
async function pushSave(sub) { const j = sub.toJSON();
  try { await sbFetch('/rest/v1/push_subscriptions', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ endpoint: j.endpoint, keys: j.keys, user_id: signedIn() ? AUTH.user.id : null }) }, signedIn()); }
  catch (e) { if (e.status !== 409 && !/duplicate/i.test(e.message)) { localStorage.removeItem('jom:pushsaved'); await sub.unsubscribe().catch(() => {}); throw new Error('Could not register this phone: ' + e.message); } }
  localStorage.setItem('jom:pushsaved', j.endpoint); pushHour(j.endpoint).catch(() => {}); }
const pushLocalHour = () => +(localStorage.getItem('jom:pushhour') ?? 7);
async function pushHour(endpoint) { if (!endpoint) { const s = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription(); endpoint = s?.endpoint; } if (!endpoint) return; const utc = 3; /* everyone: 05:30 South African time = 03:30 UTC (the job runs at :30) */ await sbFetch('/rest/v1/rpc/set_push_hour', { method: 'POST', body: JSON.stringify({ p_endpoint: endpoint, p_hour: utc }) }, false); }
async function pushResync() { try { if ((await pushState()) !== 'on') return; const s = await (await navigator.serviceWorker.getRegistration()).pushManager.getSubscription(); if (s && localStorage.getItem('jom:pushsaved') !== s.endpoint) await pushSave(s); } catch {} }
async function pushOff() { const reg = await navigator.serviceWorker.getRegistration(); const s = await reg?.pushManager.getSubscription(); if (s) await s.unsubscribe(); localStorage.setItem('jom:alert', '0'); toast('Phone notifications are off'); }
async function viewNotifications() {
  setNav(''); document.title = 'Notifications — Just One More Lord'; const ios = /iphone|ipad|ipod/i.test(navigator.userAgent), standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const ps = await pushState(); const L = MY.inbox; const ago = d => { const m = Math.round((Date.now() - d) / 6e4); return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(d).toLocaleDateString(); };
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">Stay connected</p><h1>Notifications</h1></div><div class="linkrow">${L.some(x => !x.r) ? '<button class="btn ghost sm" id="nall">Mark all as read</button>' : ''}${L.length ? '<button class="btn ghost sm" id="nclr">Clear</button>' : ''}</div></div>
    <div class="panel"><h2>Phone notifications</h2>${ps === 'unsupported' ? `<p class="small muted">${ios && !standalone ? 'On iPhone, first add the app to your home screen (Safari → Share → Add to Home Screen), then open it from there and come back to this page.' : !PUSHKEY || !sbOn() ? 'Phone notifications are being set up by the site owner.' : 'This browser cannot receive push notifications.'}</p>`
      : `<p class="small muted">Get the verse of the day on your phone at 05:30 every morning (South African time), even when the app is closed.</p><button class="btn sm" id="npush">${ps === 'on' ? 'Turn off phone notifications' : 'Turn on phone notifications'}</button>${ps === 'on' ? '<p class="small" style="margin-top:12px">🌅 Your verse arrives at <b>05:30</b> every morning (South African time).</p>' : ''}`}
      <h3 style="margin-top:16px">In the app, tell me about</h3>${[['verse', 'Verse of the day'], ['reminders', 'Reading plan, streak, memory verses and daily challenge reminders'], ['badges', 'Badges I earn'], ['groups', 'Prayer requests in my church groups']].map(([k, l]) => `<label class="tog"><input type="checkbox" data-np="${k}" ${MY.nprefs[k] !== 0 ? 'checked' : ''}> ${l}</label>`).join('')}</div>
    <div class="rlist" style="margin-top:18px">${L.map(x => `<button class="ritem nitem${x.r ? '' : ' unread'}" data-nid="${x.id}"><div><b>${esc(x.t)}</b><span>${esc(x.b)}</span></div><span class="tag">${ago(x.d)}</span></button>`).join('') || '<p class="empty">No notifications yet.</p>'}</div></div></section>`;
  $('#nall')?.addEventListener('click', () => { L.forEach(x => x.r = 1); saveMy(); bellUpdate(); viewNotifications(); });
  $('#nclr')?.addEventListener('click', () => { MY.inbox = []; saveMy(); bellUpdate(); viewNotifications(); });
  $('#npush')?.addEventListener('click', async e => { e.target.disabled = true; try { ps === 'on' ? await pushOff() : await pushOn(); } catch (er) { toast(er.message || 'Could not change notifications'); } viewNotifications(); });
  $('#nhour')?.addEventListener('change', async e => { localStorage.setItem('jom:pushhour', e.target.value); try { await pushHour(); toast(`Your verse will arrive at ${String(e.target.value).padStart(2, '0')}:00`); } catch { toast('Saved on this phone — it will update when you are online'); } });
  $$('[data-np]').forEach(c => c.onchange = () => { MY.nprefs[c.dataset.np] = c.checked ? 1 : 0; saveMy(); });
  main.querySelector('.rlist').onclick = e => { const b = e.target.closest('[data-nid]'); if (!b) return; const x = L.find(y => y.id === b.dataset.nid); if (!x) return; x.r = 1; saveMy(); bellUpdate(); if (x.go) go(x.go); else viewNotifications(); };
}
navigator.serviceWorker?.addEventListener('message', e => { const g = e.data && e.data.go; if (g && location.hash !== g) location.hash = g; else if (g) render(); });
bellBtn(); setTimeout(msgStart, 0); setTimeout(dailyChecks, 2500); setTimeout(pushResync, 4000); document.addEventListener('visibilitychange', () => { if (!document.hidden) dailyChecks(); });

/* ---------- site-owner tool: make phone-notification keys in the browser (the private key never leaves this device) ---------- */
async function viewPushKeys() {
  setNav(''); document.title = 'Notification keys';
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">For the site owner</p><h1>Make notification keys</h1><p class="lead">This makes a pair of keys on this phone. Paste the private key into Supabase only; send the public key to your developer.</p><button class="btn" id="pkgo">Make keys</button><div id="pkout"></div></div></section>`;
  $('#pkgo').onclick = async () => {
    const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const pub = b64(await crypto.subtle.exportKey('raw', kp.publicKey)); const priv = (await crypto.subtle.exportKey('jwk', kp.privateKey)).d;
    const cron = b64(crypto.getRandomValues(new Uint8Array(18)));
    $('#pkout').innerHTML = [['VAPID_PUBLIC (Supabase secret, and send this one to your developer)', pub], ['VAPID_PRIVATE (Supabase secret only — never share)', priv], ['CRON_SECRET (Supabase secret, and in the schedule script)', cron]].map(([l, v]) => `<label class="notebox"><span class="kicker">${l}</span><textarea rows="2" readonly>${v}</textarea></label><button class="btn ghost sm" data-copy="${v}">Copy</button>`).join('');
    $$('[data-copy]').forEach(b => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); toast('Copied'); } catch { toast('Press and hold the box to copy'); } });
  };
}


/* ---------- Grace lens: every passage in the light of the finished work and the love of God ---------- */
const GRACE = window.JOM_GRACE || { books: [], passages: {} };
const GCH = {};
async function graceChapter(code, ch) { if (!GCH[code]) GCH[code] = fetch(`data/gracech/${code}.json`).then(r => { if (!r.ok) throw 0; return r.json(); }).catch(e => { delete GCH[code]; throw e; }); return (await GCH[code])[ch - 1] || ''; }
async function fillGraceChapter() { const el = document.getElementById('gch'); if (!el) return; try { const t = await graceChapter(el.dataset.code, +el.dataset.ch); if (el.isConnected) el.querySelector('p:last-child').outerHTML = `<p>${esc(t)}</p>`; } catch { el.remove(); } }
const GOSPEL_PHASE = { Mat: [26, 28], Mrk: [14, 16], Luk: [22, 24], Jhn: [18, 20] };
function covenantNote(b, ch) {
  const c = b.code, i = b.i;
  if (i < 39) return ['Old covenant · before the cross', 'Written under the old covenant (the law given through Moses). Read it in the light of Jesus, who fulfilled the law, took its curse and brought a better covenant (Matthew 5:17; Galatians 3:13; Hebrews 8:6).'];
  if (GOSPEL_PHASE[c]) { const [x, r] = GOSPEL_PHASE[c];
    if (ch >= r) return ['After the resurrection · new covenant', 'Jesus has finished the work and risen. From here on, everything is "new covenant": forgiveness preached in his name and his followers sent out (Luke 24:46-47).'];
    if (ch >= x) return ['The cross · the new covenant is made', 'This is the turning point of the Bible. Jesus gives his body and blood for the new covenant, and cries "It is finished" (Luke 22:20; John 19:30).'];
    return ['Before the cross · Jesus speaking to people under the law', 'Jesus was born under the law (Galatians 4:4) and often spoke to people trying to be right with God by keeping it. Sometimes he raised the law\'s standard to show that no one can reach it on their own, so that all would need grace. Ask: is he revealing the Father\'s heart, or showing the impossibility of the law?']; }
  if (c === 'Act') return ['Transition · the church learning grace', 'Acts shows the first believers moving from the old covenant into the new: the Spirit poured out, the gospel going to the nations, and the decision that people are saved by grace, not by keeping the law of Moses (Acts 15:11).'];
  if (c === 'Heb') return ['New covenant · comparing the covenants', 'Written to Jewish believers tempted to go back to the temple and its sacrifices. Its warnings make the point that Jesus\' one sacrifice is enough; there is no other (Hebrews 10:12-14).'];
  if (c === 'Rev') return ['New covenant · the Lamb who was slain', 'Revelation unveils Jesus, the Lamb who freed us from our sins by his blood (1:5), and his final victory over evil.'];
  return ['New covenant · written to believers', 'This letter was written after the cross, directly to believers. It tells you who you already are and what you already have in Christ.'];
}
function verseHits(spec, v) { return String(spec).split(/,\s*/).some(p => { const [a, z] = p.split('-').map(Number); return v >= a && v <= (z || a); }); }
function graceNotesFor(code, ch, v) { return (GRACE.passages[`${code}.${ch}`] || []).filter(n => !v || verseHits(n[0], v)); }
function graceNoteHTML(b, ch, n) { return `<div class="gnote"><p class="kicker">${esc(b.name)} ${ch}:${esc(n[0])}</p><h3>${esc(n[1])}</h3><p>${esc(n[2])}</p>${n[3]?.length ? `<div class="chips">${n[3].map(r => `<button class="chip" data-verse="${esc(r)}">${esc(r)}</button>`).join('')}</div>` : ''}</div>`; }
function graceHTML(b, ch) {
  const [tag, cov] = covenantNote(b, ch); const notes = graceNotesFor(b.code, ch);
  return `<p class="gtag">${esc(tag)}</p><p class="small">${esc(cov)}</p>
    <div class="gnote gch" id="gch" data-code="${b.code}" data-ch="${ch}"><p class="kicker">${esc(b.name === 'Psalms' ? 'Psalm' : b.name)} ${ch} through grace</p><p class="muted small"><span class="spin"></span></p></div>
    ${notes.map(n => graceNoteHTML(b, ch, n)).join('')}
    <h3>How ${esc(b.name)} points to Jesus</h3><p class="small">${esc(GRACE.books[b.i] || '')}</p>
    <h3>Four questions for any passage</h3><ol class="small gq"><li>Who is speaking, and to whom?</li><li>Is this before or after the cross, under the law or under grace?</li><li>What did Jesus fulfil, finish or provide here?</li><li>What does this show about the Father\'s love? Jesus is the exact picture of him (Hebrews 1:3; John 14:9).</li></ol>
    <p class="small muted">A devotional lens from the finished-work, new covenant grace teaching. Test everything with Scripture (Acts 17:11). <button class="inl" data-go="grace">All grace notes</button></p>`;
}
function viewGrace() {
  setNav('study'); document.title = 'Grace lens — Just One More Lord'; const books = conc.starts || [];
  const names = Object.fromEntries((window.__concBooks || []).map(x => [x[0], x[1]]));
  const nm = c => (conc.byCode?.[c]?.name) || names[c] || c;
  const groups = Object.entries(GRACE.passages);
  main.innerHTML = `<section class="band"><div class="wrap"><p class="kicker">The finished work and the love of God</p><h1>Grace lens</h1>
    <p class="lead">Read every passage in the light of the cross. Open any chapter in the Bible reader and the Grace lens panel shows a note on that chapter through the finished work of Jesus (all 1,189 chapters), its covenant context, how the book points to Jesus, and notes on passages that are often misread.</p>
    <div class="panel"><h2>Four questions for any passage</h2><ol class="gq"><li>Who is speaking, and to whom?</li><li>Is this before or after the cross, under the law or under grace?</li><li>What did Jesus fulfil, finish or provide here?</li><li>What does this show about the Father\'s love? Jesus is the exact picture of him (Hebrews 1:3).</li></ol></div>
    <div class="linkrow"><button class="btn" data-go="hard-verses">⚠ Verses that scare people</button></div>
    <input class="gfind" id="gfind" type="search" placeholder="Search the grace notes (e.g. tithe, healing, forgiveness)" aria-label="Search the grace notes">
    <div class="rlist" id="glist">${groups.map(([k, ns]) => { const [c, ch] = k.split('.'); return ns.map(n => `<button class="ritem" data-go="read-${c}.${ch}.${parseInt(n[0])}" data-s="${esc((nm(c) + ' ' + ch + ' ' + n[1] + ' ' + n[2]).toLowerCase())}"><div><b>${esc(nm(c))} ${ch}:${esc(n[0])} · ${esc(n[1])}</b><span>${esc(n[2].slice(0, 170))}${n[2].length > 170 ? '…' : ''}</span></div><span class="tag">Read</span></button>`).join(''); }).join('')}</div>
    <p class="small muted" style="margin-top:16px">A devotional lens from the finished-work, new covenant grace teaching of teachers such as Andrew Wommack and Richard Olivier. Test everything with Scripture (Acts 17:11).</p></div></section>`;
  $('#gfind').oninput = e => { const q = e.target.value.trim().toLowerCase(); $$('#glist [data-s]').forEach(x => x.hidden = q && !x.dataset.s.includes(q)); };
}

/* ---------- display & accessibility settings (shares PREF with the Aa panel) ---------- */
function applyA11y() { const r = document.documentElement; r.dataset.font = PREF.font || ''; r.dataset.spacing = PREF.sp ? '1' : '';
  if (PREF.font && !document.getElementById('a11yfont')) { const l = document.createElement('link'); l.id = 'a11yfont'; l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400&family=Lexend:wght@400;600&display=swap'; document.head.appendChild(l); } }
applyA11y();
function viewSettings() {
  setNav(''); document.title = 'Display & accessibility — Just One More Lord'; const pct = () => Math.round((PREF.size || 1) * 100);
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">Make it yours</p><h1>Display &amp; accessibility</h1>
    <div class="panel"><h2>Text size</h2><div class="linkrow"><button class="btn ghost sm" data-sz="-0.1" aria-label="Smaller text">A−</button><b id="szv" aria-live="polite">${pct()}%</b><button class="btn ghost sm" data-sz="0.1" aria-label="Bigger text">A+</button><button class="btn ghost sm" data-sz="0">Reset</button></div>
      <h2 style="margin-top:18px">Theme</h2><div class="linkrow" role="radiogroup" aria-label="Theme">${[['dark', '🌙 Dark neon'], ['light', '☀ Light'], ['auto', 'Match my phone']].map(([k, l]) => `<button class="btn ghost sm" role="radio" data-thm="${k}" aria-checked="${(PREF.theme || 'dark') === k}">${l}</button>`).join('')}</div>
      <p class="small muted">Light mode is easier to read outside in bright sunlight.</p>
      <h2 style="margin-top:18px">Font</h2><div class="linkrow" role="radiogroup" aria-label="Font">${[['', 'Standard'], ['easy', 'Easy-read (Atkinson Hyperlegible)'], ['lexend', 'Dyslexia-friendly (Lexend)']].map(([k, l]) => `<button class="btn ghost sm" role="radio" data-fnt="${k}" aria-checked="${(PREF.font || '') === k}">${l}</button>`).join('')}</div>
      <h2 style="margin-top:18px">Reading comfort</h2>
      ${[['hc', 'High contrast (no glow, stronger text)'], ['rm', 'Reduce motion and animations'], ['sp', 'Extra line and letter spacing']].map(([k, l]) => `<label class="tog"><input type="checkbox" data-a11y="${k}" ${PREF[k] ? 'checked' : ''}> ${l}</label>`).join('')}
      <h2 style="margin-top:18px">Bible reading colours</h2>${readModeBar()}</div>
    <p class="small muted" style="margin-top:14px">Saved on this device. Screen readers (VoiceOver and TalkBack) work throughout the app, and the Bible reader can read chapters aloud.</p></div></section>`;
  const save = () => { savePrefs(); applyA11y(); };
  $$('[data-sz]').forEach(b => b.onclick = () => { const d = +b.dataset.sz; PREF.size = d ? Math.min(1.6, Math.max(0.8, Math.round(((PREF.size || 1) + d) * 10) / 10)) : 1; save(); $('#szv').textContent = pct() + '%'; });
  $$('[data-thm]').forEach(b => b.onclick = () => { PREF.theme = b.dataset.thm; save(); $$('[data-thm]').forEach(x => x.setAttribute('aria-checked', x === b)); });
  $$('[data-fnt]').forEach(b => b.onclick = () => { PREF.font = b.dataset.fnt; save(); $$('[data-fnt]').forEach(x => x.setAttribute('aria-checked', x === b)); });
  $$('[data-a11y]').forEach(c => c.onchange = () => { PREF[c.dataset.a11y] = c.checked; save(); });
}
/* ---------- crash reports (anonymous: message, page and browser only) ---------- */
let errSent = 0;
function reportError(msg, src) { if (!sbOn() || errSent >= 5 || !navigator.onLine) return; const m = String(msg || '').slice(0, 500); if (!m || /ResizeObserver|Script error|extension:\/\//i.test(m + src)) return; errSent++;
  fetch(SB.url.replace(/\/$/, '') + '/rest/v1/app_errors', { method: 'POST', headers: { apikey: SB.anonKey, 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify({ message: m, source: String(src || '').slice(0, 300), page: location.hash.slice(0, 100), agent: navigator.userAgent.slice(0, 200), version: document.querySelector('script[src*="app.js"]')?.src.split('v=')[1] || '' }) }).catch(() => {}); }
addEventListener('error', e => reportError(e.message, `${e.filename || ''}:${e.lineno || ''}:${e.colno || ''} ${e.error?.stack?.slice(0, 200) || ''}`));
addEventListener('unhandledrejection', e => { const r = e.reason; if (r?.name === 'AbortError' || /offline|Failed to fetch|NetworkError|Load failed|rate limit|429/i.test(String(r?.message || r))) return; reportError(r?.message || String(r), r?.stack?.slice(0, 300)); });
/* ---------- offline banner + sync when the app opens ---------- */
function netBanner() { let b = document.getElementById('netb'); if (navigator.onLine) { b?.remove(); return; } if (b) return; b = document.createElement('div'); b.id = 'netb'; b.setAttribute('role', 'status'); b.textContent = 'You are offline — saved chapters, places and your library still work.'; document.body.appendChild(b); }
addEventListener('online', netBanner); addEventListener('offline', netBanner); netBanner();
let lastPull = 0; function syncOnOpen() { if (!sbOn() || !signedIn() || !navigator.onLine || Date.now() - lastPull < 6e5) return; lastPull = Date.now(); pullProfile(); }
setTimeout(syncOnOpen, 3000); document.addEventListener('visibilitychange', () => { if (!document.hidden) syncOnOpen(); });

/* ---------- deeper study: parallel Bible, advanced search, cross-reference rainbow, when written, progress map ---------- */
const PTRANS = () => { try { const a = JSON.parse(localStorage.getItem('jom:par') || 'null'); if (Array.isArray(a) && a.length) return a; } catch {} return ['web', 'kjv', 'bbe']; };
async function viewParallel(arg) {
  setNav('read'); await loadConc(); let [code, ch] = String(arg || MY.last || 'Jhn.1').split('.'); const b = conc.byCode[code] || conc.byCode.Jhn; ch = Math.min(Math.max(+ch || 1, 1), b.counts.length);
  const tr = PTRANS(); document.title = `${b.name} ${ch} side by side — Just One More Lord`; const books = conc.starts;
  const prev = ch > 1 ? `${b.code}.${ch - 1}` : (b.i > 0 ? `${books[b.i - 1].code}.${books[b.i - 1].counts.length}` : null), next = ch < b.counts.length ? `${b.code}.${ch + 1}` : (b.i < 65 ? `${books[b.i + 1].code}.1` : null);
  const sel = (i) => `<select data-pt="${i}" aria-label="Translation ${i + 1}">${i ? '<option value="">—</option>' : ''}${TRANS.map(([k, n]) => `<option value="${k}"${tr[i] === k ? ' selected' : ''}>${k.toUpperCase()} · ${esc(n)}</option>`).join('')}</select>`;
  main.innerHTML = `<section class="band"><div class="wrap"><p class="kicker">Parallel Bible</p><h1>${esc(b.name)} <span class="neon-txt">${ch}</span> side by side</h1>
    <div class="readbar"><select id="pbk" aria-label="Book">${books.map(x => `<option value="${x.code}"${x.code === b.code ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select><select id="pch" aria-label="Chapter">${b.counts.map((_, i) => `<option${i + 1 === ch ? ' selected' : ''}>${i + 1}</option>`).join('')}</select>${[0, 1, 2].map(sel).join('')}
      <span class="grow"></span><button class="btn ghost sm" ${prev ? `data-go="parallel-${prev}"` : 'disabled'} aria-label="Previous chapter">←</button><button class="btn ghost sm" ${next ? `data-go="parallel-${next}"` : 'disabled'} aria-label="Next chapter">→</button><button class="btn ghost sm" data-go="read-${b.code}.${ch}">Single</button></div>
    <div id="ptext"><p class="muted"><span class="spin sk-on"></span>Loading translations…</p></div></div></section>`;
  $('#pbk').onchange = e => go(`parallel-${e.target.value}.1`); $('#pch').onchange = e => go(`parallel-${b.code}.${e.target.value}`);
  $$('[data-pt]').forEach(x => x.onchange = () => { const a = $$('[data-pt]').map(y => y.value).filter(Boolean); localStorage.setItem('jom:par', JSON.stringify([...new Set(a)])); viewParallel(`${b.code}.${ch}`); });
  const cols = []; for (const t of tr) { try { const v = await bibleText(`${b.name} ${ch}`, t); cols.push([t, Object.fromEntries(v.verses.map(x => [x.v, x.t]))]); } catch { cols.push([t, null]); } }
  const n = b.counts[ch - 1]; if (!$('#ptext')) return;
  $('#ptext').innerHTML = `<div class="ptable" style="--pc:${cols.length}"><div class="prow phead">${cols.map(([t, m]) => `<div>${t.toUpperCase()}${m ? '' : ' <span class="small muted">(needs a connection)</span>'}</div>`).join('')}</div>
    ${Array.from({ length: n }, (_, i) => i + 1).map(v => `<div class="prow" id="pv${v}">${cols.map(([t, m]) => `<div><span class="ptl">${t.toUpperCase()}</span><sup>${v}</sup>${m?.[v] ? esc(m[v]) : '<span class="small muted">not available right now</span>'}</div>`).join('')}</div>`).join('')}</div>`;
}
let WEBALL = null;
async function webAll() { if (!WEBALL) WEBALL = fetch('data/web/all.json').then(r => { if (!r.ok) throw new Error('The search data is not available yet.'); return r.json(); }).catch(e => { WEBALL = null; throw e; }); return WEBALL; }
async function viewAdvSearch(q0) {
  setNav('study'); await loadConc(); document.title = 'Advanced Bible search — Just One More Lord'; q0 = decodeURIComponent(q0 || '');
  main.innerHTML = `<section class="band"><div class="wrap"><p class="kicker">Search every verse</p><h1>Advanced Bible search</h1>
    <form id="asf" class="panel asearch"><input id="asq" type="search" placeholder="Words, a phrase, or a Strong's number like G26 or H2617" value="${esc(q0)}" aria-label="Search the Bible">
      <div class="linkrow"><select id="asm" aria-label="Match"><option value="all">All the words</option><option value="phrase">Exact phrase</option><option value="any">Any of the words</option></select>
      <select id="ass" aria-label="Where"><option value="">Whole Bible</option><option value="ot">Old Testament</option><option value="nt">New Testament</option><option value="gos">The Gospels</option><option value="ep">Letters (Romans–Jude)</option>${conc.starts.map(x => `<option value="b${x.i}">${esc(x.name)}</option>`).join('')}</select><button class="btn sm">Search</button></div>
      <p class="small muted">World English Bible, all 31,102 verses, works offline once downloaded. For Hebrew and Greek words, type a Strong's number (H… or G…).</p></form>
    <div id="asr"></div></div></section>`;
  const run = async () => { const q = $('#asq').value.trim(); if (!q) return; if (/^[HG]\d{1,5}$/i.test(q)) { go('strong-' + q.toUpperCase()); return; }
    $('#asr').innerHTML = '<p class="muted"><span class="spin"></span>Searching 31,102 verses…</p>'; let all; try { all = await webAll(); } catch (e) { $('#asr').innerHTML = `<p class="empty">${esc(e.message)}</p>`; return; }
    const m = $('#asm').value, sc = $('#ass').value, ql = norm(q), words = ql.split(' ').filter(Boolean);
    const inScope = c => { const i = conc.byCode[c].i; return !sc || (sc === 'ot' ? i < 39 : sc === 'nt' ? i >= 39 : sc === 'gos' ? i >= 39 && i <= 42 : sc === 'ep' ? i >= 44 && i <= 64 : i === +sc.slice(1)); };
    const test = t => { const n = ' ' + norm(t) + ' '; return m === 'phrase' ? n.includes(' ' + ql + ' ') : m === 'any' ? words.some(w => n.includes(' ' + w + ' ')) : words.every(w => n.includes(' ' + w + ' ')); };
    const hits = all.filter(([c, , , t]) => inScope(c) && test(t)); const per = {}; hits.forEach(([c]) => per[c] = (per[c] || 0) + 1);
    const re = new RegExp('(' + (m === 'phrase' ? [q] : q.split(/\s+/)).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi');
    $('#asr').innerHTML = `<h2>${hits.length.toLocaleString()} verse${hits.length === 1 ? '' : 's'}</h2>${hits.length ? `<div class="chips">${Object.entries(per).map(([c, k]) => `<button class="chip" data-asb="${c}">${esc(conc.byCode[c].name)} · ${k}</button>`).join('')}</div>` : '<p class="empty">No verses found. Try "Any of the words" or fewer words.</p>'}
      <div class="rlist" id="ashits">${hits.slice(0, 400).map(([c, ch, v, t]) => `<button class="ritem" data-go="read-${c}.${ch}.${v}" data-c="${c}"><div><b>${esc(conc.byCode[c].name)} ${ch}:${v}</b><span>${esc(t).replace(re, '<mark>$1</mark>')}</span></div></button>`).join('')}</div>${hits.length > 400 ? '<p class="small muted">Showing the first 400 — tap a book above or narrow the search.</p>' : ''}`;
    $$('[data-asb]').forEach(x => x.onclick = () => { $('#ass').value = 'b' + conc.byCode[x.dataset.asb].i; run(); });
    history.replaceState(null, '', '#search-' + encodeURIComponent(q)); };
  $('#asf').onsubmit = e => { e.preventDefault(); run(); }; if (q0) run();
}
function chStarts() { const out = []; let k = 0; for (const b of conc.starts) { out.push(k); k += b.counts.length; } return [out, k]; }
async function viewRainbow() {
  setNav('study'); await loadConc(); document.title = 'Cross-reference rainbow — Just One More Lord'; const [st, total] = chStarts();
  main.innerHTML = `<section class="band"><div class="wrap"><p class="kicker">One story, connected</p><h1>The cross-reference rainbow</h1>
    <p class="lead">Every bar along the bottom is one of the 1,189 chapters of the Bible. Every arc joins two chapters that quote or echo each other: the 7,000 strongest of 340,000 links. Tap anywhere along the bar to see a chapter's connections.</p>
    <div class="rbwrap"><canvas id="rbc" role="img" aria-label="Arcs connecting chapters of the Bible that refer to each other"></canvas></div>
    <div class="linkrow small muted"><span>Genesis</span><span class="grow"></span><span>Malachi | Matthew</span><span class="grow"></span><span>Revelation</span></div><div id="rbinfo"><p class="muted">Loading the connections…</p></div>
    <p class="small muted">Cross-references: OpenBible.info (CC BY). Inspired by Chris Harrison and Christoph Römhild's visualisation.</p></div></section>`;
  let arcs; try { const r = await fetch(xrefBase() + 'arcs.json'); if (!r.ok) throw 0; arcs = await r.json(); } catch { $('#rbinfo').innerHTML = '<p class="empty">The connection data is not available yet.</p>'; return; }
  const cv = $('#rbc'), ctx = cv.getContext('2d'); const bookOf = g => { let i = st.length - 1; while (st[i] > g) i--; return i; }; let sel = -1;
  const draw = () => { const W = cv.clientWidth, H = Math.round(W * 0.5), dpr = devicePixelRatio || 1; cv.width = W * dpr; cv.height = H * dpr; cv.style.height = H + 'px'; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const base = H - 14, x = g => (g + 0.5) / total * W, mx = Math.max(...arcs.map(a => a[2]));
    ctx.lineWidth = 0.6;
    for (const [a, z, w] of arcs) { const on = sel >= 0 && (a === sel || z === sel); if (sel >= 0 && !on) continue; const d = Math.abs(z - a) / total; ctx.strokeStyle = `hsla(${Math.round(280 - d * 280)},95%,${on ? 70 : 58}%,${on ? 0.9 : Math.min(0.55, 0.08 + w / mx)})`; const xa = x(a), xz = x(z), r = Math.abs(xz - xa) / 2; ctx.beginPath(); ctx.arc((xa + xz) / 2, base, r, Math.PI, 0); ctx.stroke(); }
    if (sel >= 0) { ctx.globalAlpha = .12; for (const [a, z, w] of arcs) { if (a === sel || z === sel) continue; } ctx.globalAlpha = 1; }
    conc.starts.forEach((b, i) => { ctx.fillStyle = i < 39 ? (i % 2 ? '#0e7f9a' : '#16b6d8') : (i % 2 ? '#c99a1e' : '#ffc72c'); for (let c = 0; c < b.counts.length; c++) { const g = st[i] + c; const h = 4 + Math.min(10, b.counts[c] / 8); ctx.fillRect(x(g) - W / total / 2, base + 2, Math.max(1, W / total - 0.2), h); } });
    if (sel >= 0) { ctx.fillStyle = '#fff'; ctx.fillRect(x(sel) - 1.5, base - 6, 3, 22); } };
  const name = g => { const i = bookOf(g); return `${conc.starts[i].name} ${g - st[i] + 1}`; }, code = g => { const i = bookOf(g); return `${conc.starts[i].code}.${g - st[i] + 1}`; };
  const pick = g => { sel = g; draw(); const links = arcs.filter(a => a[0] === g || a[1] === g).map(a => [a[0] === g ? a[1] : a[0], a[2]]).sort((p, q) => q[1] - p[1]);
    $('#rbinfo').innerHTML = `<h2>${esc(name(g))}</h2><p class="small muted">${links.length ? `Strongest connections (${links.length}):` : 'No strong connections in the top 7,000 — try a nearby chapter.'}</p><div class="chips">${links.slice(0, 24).map(([o]) => `<button class="chip" data-go="read-${code(o)}">${esc(name(o))}</button>`).join('')}</div><div class="linkrow"><button class="btn sm" data-go="read-${code(g)}">Read ${esc(name(g))}</button></div>`; };
  cv.onclick = e => { const r = cv.getBoundingClientRect(); pick(Math.max(0, Math.min(total - 1, Math.floor((e.clientX - r.left) / r.width * total)))); };
  draw(); addEventListener('resize', draw, { once: true }); $('#rbinfo').innerHTML = '<p class="muted">Tap the coloured bar or an arc\'s end to explore. Blue = Old Testament, gold = New Testament.</p>';
}
function xrefBase() { return 'data/xrefs/'; }
function writtenYear(dt) { const seg = String(dt).split('(')[0]; const m = seg.match(/(\d{1,4})/); if (!m) return null; const n = +m[1]; return /BC/.test(seg) ? -n : n; }
function writtenLine(i) { const x = BINTRO[i]; if (!x) return ''; return `<p class="small muted wline">✍ Written ${esc(x[2].split('(')[0].trim())} · ${esc(x[1])} · to ${esc(x[3])} <button class="inl" data-go="written">When was each book written?</button></p>`; }
function viewWritten() {
  setNav('study'); document.title = 'When was each book written? — Just One More Lord';
  const rows = BINTRO.map((x, i) => ({ i, n: x[0], au: x[1], dt: x[2], to: x[3], y: writtenYear(x[2]) })).filter(r => r.y != null).sort((a, b) => a.y - b.y);
  const lo = Math.min(...rows.map(r => r.y)), hi = Math.max(...rows.map(r => r.y)); const pct = y => ((y - lo) / (hi - lo) * 100).toFixed(2);
  main.innerHTML = `<section class="band"><div class="wrap"><p class="kicker">The story behind the books</p><h1>When was each book written?</h1>
    <p class="lead">All 66 books in the order they were probably written, from Moses to John on Patmos, about 1,500 years by some 40 authors, one message: Jesus. Dates are approximate and follow common evangelical reference works; scholars debate many of them.</p>
    <div class="wtl">${rows.map(r => `<button class="wrow" data-go="books-${r.i}"><span class="wn">${esc(r.n)}</span><span class="wbar"><i style="left:${pct(r.y)}%" class="${r.i < 39 ? 'ot' : 'nt'}"></i></span><span class="wd">${esc(r.dt.split('(')[0].trim())}</span></button>`).join('')}</div>
    <div class="linkrow small muted"><span>${Math.abs(lo)} BC</span><span class="grow"></span><span>AD ${hi}</span></div></div></section>`;
}
function viewProgress() {
  setNav('library'); document.title = 'My Bible progress — Just One More Lord'; const read = MY.readCh || {};
  const isRead = (b, c) => !!(read[`${b.name} ${c}`] || (b.name === 'Psalms' && read[`Psalm ${c}`])); let done = 0, total = 0;
  const html = conc.starts.map(b => { let k = 0; const cells = b.counts.map((_, c) => { const r = isRead(b, c + 1); total++; if (r) { done++; k++; } return `<button class="pc${r ? ' on' : ''}" data-go="read-${b.code}.${c + 1}" aria-label="${esc(b.name)} ${c + 1}${r ? ', read' : ''}"></button>`; }).join('');
    return `<div class="pbook${k === b.counts.length ? ' full' : ''}"><div class="pbh"><b>${esc(b.name)}</b><span>${k}/${b.counts.length}</span></div><div class="pcells">${cells}</div></div>`; }).join('');
  main.innerHTML = `<section class="band"><div class="wrap"><p class="kicker">Every chapter you have read</p><h1>My Bible progress</h1>
    <div class="statrow"><div><b>${done}</b><span>of ${total} chapters</span></div><div><b>${(done / total * 100).toFixed(1)}%</b><span>of the Bible</span></div><div><b>${conc.starts.filter(b => b.counts.every((_, c) => isRead(b, c + 1))).length}</b><span>books finished</span></div></div>
    <p class="small muted">Each square is a chapter; it lights up when you open it in the Bible reader. Tap any square to read it.</p><div class="pgrid">${html}</div></div></section>`;
}

/* ---------- community: profile pictures, friends & online status, testimonies, church finder, prayer partners, live group reading ---------- */
const needSQL = e => /does not exist|Could not find|schema cache|404/i.test(e?.message || '') ? 'This part is not switched on yet: the site owner needs to run supabase/community.sql in Supabase.' : (e?.message || 'Something went wrong');
const isOnline = t => t && Date.now() - new Date(t).getTime() < 150000;
const agoTxt = t => { if (!t) return ''; const m = Math.round((Date.now() - new Date(t)) / 6e4); return m < 2 ? 'online now' : m < 60 ? `active ${m} min ago` : m < 1440 ? `active ${Math.round(m / 60)} h ago` : `active ${new Date(t).toLocaleDateString()}`; };
function avatarHTML(url, name, size = 44, online = null) { const ini = esc(String(name || '?').trim()[0]?.toUpperCase() || '?');
  return `<span class="av" style="--av:${size}px">${url ? `<img src="${esc(url)}" alt="" loading="lazy">` : `<b>${ini}</b>`}${online == null ? '' : `<i class="dot${online ? ' on' : ''}" title="${online ? 'Online' : 'Offline'}"></i>`}</span>`; }
const rpc = (fn, body = {}) => sbFetch('/rest/v1/rpc/' + fn, { method: 'POST', body: JSON.stringify(body) });
let beatOff = false;
async function heartbeat() { if (beatOff || document.hidden || !sbOn() || !signedIn() || !navigator.onLine) return; try { await rpc('touch_online'); } catch (e) { if (e.status === 404) beatOff = true; } }
setTimeout(heartbeat, 5000); setInterval(heartbeat, 60000); document.addEventListener('visibilitychange', () => { if (!document.hidden) heartbeat(); });
async function resizeImage(file, max = 320) { const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = URL.createObjectURL(file); });
  const sz = Math.min(img.width, img.height), cv = document.createElement('canvas'); cv.width = cv.height = max; cv.getContext('2d').drawImage(img, (img.width - sz) / 2, (img.height - sz) / 2, sz, sz, 0, 0, max, max);
  return new Promise(ok => cv.toBlob(ok, 'image/jpeg', 0.86)); }
async function uploadAvatar(file) { const blob = await resizeImage(file); const uid = AUTH.user.id; if (AUTH.exp && Date.now() > AUTH.exp - 60000) await sbRefresh();
  const r = await fetch(`${SB.url.replace(/\/$/, '')}/storage/v1/object/avatars/${uid}.jpg`, { method: 'POST', headers: { apikey: SB.anonKey, Authorization: 'Bearer ' + AUTH.access, 'Content-Type': 'image/jpeg', 'x-upsert': 'true', 'cache-control': '3600' }, body: blob });
  if (!r.ok) { const t = await r.text(); throw new Error(/bucket not found/i.test(t) ? 'does not exist' : (t.slice(0, 160) || 'Upload failed')); }
  const url = `${SB.url.replace(/\/$/, '')}/storage/v1/object/public/avatars/${uid}.jpg?v=${Date.now()}`;
  await sbFetch(`/rest/v1/profiles?id=eq.${uid}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ avatar_url: url }) });
  AUTH.profile = { ...AUTH.profile, avatar: url }; saveAuth(); $('#meBtn')?.remove(); profileBtn(); return url; }
const _viewProfile = viewProfile;
viewProfile = function (gate) { _viewProfile(gate); if (!sbOn() || !signedIn() || !$('#pf')) return; const pr = AUTH.profile || {};
  $('.sh', main)?.insertAdjacentHTML('afterbegin', `<label class="avedit" title="Change profile picture">${avatarHTML(pr.avatar, pr.name || MY.name, 96, true)}<span class="btn ghost sm">📷 ${pr.avatar ? 'Change' : 'Add'} photo</span><input type="file" id="avf" accept="image/*" hidden></label>`);
  $('#pf').insertAdjacentHTML('afterend', `<div class="panel"><h2>Friends</h2><p class="small muted">Your friend code: <b class="fcode" id="myfc">${esc(pr.code || '…')}</b> — share it so friends can add you.</p>
    <label class="tog"><input type="checkbox" id="pon" ${pr.online !== false ? 'checked' : ''}> Show friends when I am online</label>
    <label>Prayer focus this week (friends and your prayer partner see it)<textarea id="pfoc" rows="2" maxlength="300" placeholder="e.g. My mom's health, a new job">${esc(pr.focus || '')}</textarea></label>
    <div class="linkrow"><button class="btn sm" id="pexs">Save</button><button class="btn ghost sm" data-go="friends">My friends</button></div></div>`);
  $('#avf').onchange = async e => { const f = e.target.files[0]; if (!f) return; toast('Uploading your photo…'); try { await uploadAvatar(f); toast('Profile picture updated'); viewProfile(); } catch (er) { toast(needSQL(er)); } };
  const saveEx = async (quiet) => { try { const code = await rpc('set_my_extras', { p_show_online: $('#pon').checked, p_prayer_focus: $('#pfoc').value.trim() }); AUTH.profile = { ...AUTH.profile, online: $('#pon').checked, focus: $('#pfoc').value.trim(), code: code || AUTH.profile.code }; saveAuth(); if (code) $('#myfc').textContent = code; if (!quiet) toast('Saved'); } catch (er) { if (!quiet) toast(needSQL(er)); } };
  $('#pexs').onclick = () => saveEx(); $('#pon').onchange = () => saveEx(true); if (!pr.code) saveEx(true);
};
function signInFirst(what) { main.innerHTML = `<section class="band"><div class="wrap quizwrap"><h1>${esc(what)}</h1><p class="lead">Create a free profile or sign in to use this.</p><button class="btn" data-go="profile">Sign in or sign up</button></div></section>`; }
let friendsTimer = null;
async function viewFriends() {
  setNav('community'); document.title = 'Friends — Just One More Lord'; clearInterval(friendsTimer); if (!sbOn() || !signedIn()) return signInFirst('Friends');
  const pr = AUTH.profile || {};
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">Grow together</p><h1>Friends</h1><p>See who is online, what they are praying about, and encourage each other.</p></div></div>
    <div class="commgrid"><div class="panel"><h2>Add a friend</h2><form class="filters" id="faf"><input id="fcode" maxlength="6" placeholder="Their 6-letter code" style="flex:1;text-transform:uppercase" aria-label="Friend code"><button class="btn sm">Add</button></form>
      <p class="small muted">Your code: <b class="fcode">${esc(pr.code || '— open your profile once')}</b> <button class="inl" id="fshare">Share my invite link</button></p></div>
      <div class="panel"><h2>Your status</h2><div class="linkrow">${avatarHTML(pr.avatar, pr.name || MY.name, 44, pr.online !== false)}<span>${pr.online !== false ? 'Friends can see when you are online.' : 'You are hidden (offline to friends).'}</span></div><div class="linkrow"><button class="btn ghost sm" data-go="profile">Change photo or status</button></div></div></div>
    <div id="flist"><p class="muted"><span class="spin sk-on"></span>Loading friends…</p></div></div></section>`;
  $('#fshare').onclick = () => go('invite');
  $('#faf').onsubmit = async e => { e.preventDefault(); const c = $('#fcode').value.trim(); if (c.length < 6) return; try { const n = await rpc('add_friend', { p_code: c }); toast(`You and ${n} are now friends 🎉`); $('#fcode').value = ''; load(); } catch (er) { toast(needSQL(er)); } };
  const load = async () => { if (!$('#flist')) { clearInterval(friendsTimer); return; } let rows; try { rows = await rpc('my_friends'); } catch (er) { $('#flist').innerHTML = `<p class="empty">${esc(needSQL(er))}</p>`; clearInterval(friendsTimer); return; }
    const inc = rows.filter(r => r.status === 'pending' && r.incoming), out = rows.filter(r => r.status === 'pending' && !r.incoming), acc = rows.filter(r => r.status === 'accepted').sort((a, b) => (isOnline(b.last_seen) - isOnline(a.last_seen)) || String(b.last_seen || '').localeCompare(String(a.last_seen || '')));
    const on = acc.filter(r => isOnline(r.last_seen)).length;
    $('#flist').innerHTML = `${inc.length ? `<h2 class="libh">Friend requests</h2><div class="rlist">${inc.map(r => `<div class="ritem fr">${avatarHTML(r.avatar_url, r.name, 44)}<div><b>${esc(r.name)}</b><span>${esc(r.church || 'wants to be your friend')}</span></div><span class="linkrow"><button class="btn sm" data-acc="${r.id}">Accept</button><button class="btn ghost sm" data-dec="${r.id}">Decline</button></span></div>`).join('')}</div>` : ''}
      <h2 class="libh">My friends (${acc.length}) · <span class="onl">${on} online</span></h2>${acc.length ? `<div class="rlist">${acc.map(r => `<div class="ritem fr"><button class="uopen" data-go="user-${r.id}" aria-label="Open ${esc(r.name)}'s profile">${avatarHTML(r.avatar_url, r.name, 48, isOnline(r.last_seen))}</button><div class="uopen" data-go="user-${r.id}" role="link" tabindex="0"><b>${esc(r.name)}${adminTag(r.id)}</b><span>${esc(r.last_seen ? agoTxt(r.last_seen) : 'status hidden')}${r.church ? ' · ' + esc(r.church) : ''}</span>${r.prayer_focus ? `<span class="pfoc">🙏 ${esc(r.prayer_focus)}</span>` : ''}</div><span class="linkrow frbtns"><button class="btn sm" data-go="chat-${r.id}">💬 Message</button><button class="btn ghost sm" data-go="friend-notes-${r.id}">📖 Notes</button><button class="inl small" data-rm="${r.id}" aria-label="Remove ${esc(r.name)}">remove</button></span></div>`).join('')}</div>` : '<p class="empty">No friends yet — share your code or add theirs above.</p>'}
      ${out.length ? `<h2 class="libh">Waiting for them to accept</h2><div class="chips">${out.map(r => `<span class="chip">${esc(r.name)}</span>`).join('')}</div>` : ''}`; };
  $('#flist').onclick = async e => { const a = e.target.closest('[data-acc],[data-dec],[data-rm]'); if (!a) return; try {
      if (a.dataset.acc) { await rpc('respond_friend', { p_other: a.dataset.acc, p_accept: true }); toast('Friend added'); }
      else if (a.dataset.dec) await rpc('respond_friend', { p_other: a.dataset.dec, p_accept: false });
      else if (confirm('Remove this friend?')) { const o = a.dataset.rm, me = AUTH.user.id; await sbFetch(`/rest/v1/friendships?or=(and(requester.eq.${me},addressee.eq.${o}),and(requester.eq.${o},addressee.eq.${me}))`, { method: 'DELETE' }); }
      load(); } catch (er) { toast(needSQL(er)); } };
  await load(); friendsTimer = setInterval(load, 30000);
}
async function viewTestimonies() {
  setNav('community'); document.title = 'Testimonies — Just One More Lord'; if (!sbOn()) return signInFirst('Testimonies');
  main.innerHTML = `<section class="band"><div class="wrap"><p class="kicker">What God has done</p><h1>Testimonies</h1><p class="lead">"They overcame him by the blood of the Lamb and by the word of their testimony" (Revelation 12:11). Share answered prayers, healings and God's goodness.</p>
    <div class="linkrow"><button class="btn ghost sm" data-go="stories">🙌 Healing testimonies from Andrew Wommack Ministries</button></div>
    ${signedIn() ? `<form class="panel authform" id="tf"><label>What kind?<select id="tk">${['answered prayer', 'healing', 'salvation', 'provision', 'other'].map(k => `<option>${k}</option>`).join('')}</select></label><label>Your testimony<textarea id="tt" rows="4" minlength="10" maxlength="1200" required placeholder="Share what God did…"></textarea></label><button class="btn">Share testimony</button><p class="small muted">Shown with your name and photo. Please keep other people's private details out.</p></form>` : '<div class="linkrow"><button class="btn" data-go="profile">Sign in to share yours</button></div>'}
    <div class="chips" id="tfilt"><button class="chip on" data-k="">All</button>${['answered prayer', 'healing', 'salvation', 'provision'].map(k => `<button class="chip" data-k="${k}">${k}</button>`).join('')}</div><div id="tlist"><p class="muted"><span class="spin sk-on"></span>Loading…</p></div></div></section>`;
  let kind = '';
  const load = async () => { try { const rows = await sbFetch(`/rest/v1/testimonies?select=id,user_id,name,avatar_url,kind,text,created_at&order=created_at.desc&limit=100${kind ? '&kind=eq.' + encodeURIComponent(kind) : ''}`, {}, signedIn());
      $('#tlist').innerHTML = rows.length ? rows.map(t => `<article class="tcard">${avatarHTML(t.avatar_url, t.name, 42)}<div><p class="kicker">${esc(t.kind)} · ${new Date(t.created_at).toLocaleDateString()}</p><p>${esc(t.text)}</p><span class="small muted">— ${esc(t.name || 'A believer')}</span>
        <div class="linkrow"><button class="inl small" data-praise="${t.id}">🙌 Praise God</button>${signedIn() && t.user_id === AUTH.user.id ? `<button class="inl small" data-tdel="${t.id}">delete</button>` : signedIn() ? `<button class="inl small" data-trep="${t.id}">report</button>` : ''}</div></div></article>`).join('') : '<p class="empty">No testimonies yet — be the first to share.</p>'; }
    catch (er) { $('#tlist').innerHTML = `<p class="empty">${esc(needSQL(er))}</p>`; } };
  $('#tfilt').onclick = e => { const b = e.target.closest('[data-k]'); if (!b) return; kind = b.dataset.k; $$('#tfilt .chip').forEach(x => x.classList.toggle('on', x === b)); load(); };
  $('#tf')?.addEventListener('submit', async e => { e.preventDefault(); try { await sbFetch('/rest/v1/testimonies', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ user_id: AUTH.user.id, name: AUTH.profile?.name || MY.name || 'A believer', avatar_url: AUTH.profile?.avatar || null, kind: $('#tk').value, text: $('#tt').value.trim() }) }); $('#tt').value = ''; toast('Thank you for sharing!'); load(); } catch (er) { toast(needSQL(er)); } });
  $('#tlist').onclick = async e => { const b = e.target.closest('[data-praise],[data-tdel],[data-trep]'); if (!b) return;
    if (b.dataset.praise) { b.textContent = '🙌 Amen!'; b.disabled = true; return; }
    try { if (b.dataset.tdel && confirm('Delete your testimony?')) { await sbFetch(`/rest/v1/testimonies?id=eq.${b.dataset.tdel}`, { method: 'DELETE' }); load(); }
      else if (b.dataset.trep && confirm('Report this testimony as inappropriate?')) { await rpc('report_testimony', { p_id: b.dataset.trep }); toast('Thank you — it will be reviewed'); b.remove(); } } catch (er) { toast(needSQL(er)); } };
  load();
}
async function viewChurches() {
  setNav('community'); document.title = 'Church finder — Just One More Lord'; if (!sbOn()) return signInFirst('Church finder');
  main.innerHTML = `<section class="band"><div class="wrap"><p class="kicker">Find a home church</p><h1>Grace church finder</h1><p class="lead">Churches that preach the finished work of Jesus and the love of God, added by members of the app.</p>
    <div class="mapbox" id="chmap" style="height:380px"></div><div class="linkrow"><button class="btn sm" id="chnear">📍 Sort by nearest to me</button><input id="chq" type="search" placeholder="Filter by name or city" style="flex:1;min-width:160px" aria-label="Filter churches"></div><div class="rlist" id="chlist"><p class="muted"><span class="spin sk-on"></span>Loading…</p></div>
    ${signedIn() ? `<details class="panel" style="margin-top:18px"><summary><h2 style="display:inline">Add a church</h2></summary><form class="authform" id="chf"><label>Church name<input id="cn" required maxlength="100"></label><label>Street address or area (to find it on the map)<input id="ca" required maxlength="160" placeholder="e.g. 1 Wincanton Way, Umhlanga"></label><label>Website (optional)<input id="cw" type="url" maxlength="200"></label><label>About (optional)<textarea id="cab" rows="2" maxlength="400" placeholder="Pastors, service times…"></textarea></label><button class="btn">Find on map and add</button><p class="small" id="chmsg"></p></form></details>` : '<div class="linkrow"><button class="btn ghost" data-go="profile">Sign in to add your church</button></div>'}
    <p class="small muted">Locations found with OpenStreetMap Nominatim. Report anything that is not a church and it will be hidden.</p></div></section>`;
  let rows = [], me = null;
  const dist = r => me ? Math.hypot(r.lat - me.lat, (r.lng - me.lon) * Math.cos(me.lat * Math.PI / 180)) * 111 : null;
  const list = () => { const q = norm($('#chq').value); const rs = rows.filter(r => !q || norm(`${r.name} ${r.city} ${r.country}`).includes(q)).sort((a, b) => me ? dist(a) - dist(b) : a.name.localeCompare(b.name));
    $('#chlist').innerHTML = rs.map(r => `<div class="ritem"><div><b>${esc(r.name)}</b><span>${esc([r.city, r.country].filter(Boolean).join(', '))}${me ? ` · ${Math.round(dist(r))} km` : ''}</span>${r.about ? `<span>${esc(r.about)}</span>` : ''}</div><span class="linkrow">${r.website ? `<a class="btn ghost sm" href="${esc(r.website)}" target="_blank" rel="noopener">Website</a>` : ''}<a class="btn ghost sm" target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lng}#map=16/${r.lat}/${r.lng}">Map</a>${signedIn() ? `<button class="inl small" data-crep="${r.id}">report</button>` : ''}</span></div>`).join('') || '<p class="empty">No churches yet — add yours.</p>'; };
  const load = async () => { try { rows = await sbFetch('/rest/v1/churches?select=*&order=name&limit=1000', {}, signedIn()); } catch (er) { $('#chlist').innerHTML = `<p class="empty">${esc(needSQL(er))}</p>`; return; }
    $('#chmap').innerHTML = ''; if (rows.length) makeMap($('#chmap'), { markers: rows.map(r => ({ lat: r.lat, lon: r.lng, label: r.name, sub: r.city || '', kind: 'main' })), maxZoom: 12 }); else $('#chmap').remove(); list(); };
  $('#chq').oninput = list;
  $('#chnear').onclick = () => navigator.geolocation?.getCurrentPosition(p => { me = { lat: p.coords.latitude, lon: p.coords.longitude }; list(); }, () => toast('Location was not allowed'));
  $('#chlist').onclick = async e => { const b = e.target.closest('[data-crep]'); if (b && confirm('Report this listing?')) { try { await rpc('report_church', { p_id: b.dataset.crep }); toast('Thank you'); b.remove(); } catch (er) { toast(needSQL(er)); } } };
  $('#chf')?.addEventListener('submit', async e => { e.preventDefault(); const m = $('#chmsg'); m.textContent = 'Finding the address…';
    try { const g = await (await fetch('https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=1&q=' + encodeURIComponent($('#ca').value.trim()))).json(); if (!g[0]) { m.textContent = 'That address could not be found — try adding the city and country.'; return; }
      const ad = g[0].address || {}; await sbFetch('/rest/v1/churches', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ name: $('#cn').value.trim(), city: ad.city || ad.town || ad.suburb || ad.village || '', country: ad.country || '', lat: +g[0].lat, lng: +g[0].lon, website: $('#cw').value.trim() || null, about: $('#cab').value.trim() || null, added_by: AUTH.user.id }) });
      m.textContent = 'Added — thank you!'; e.target.reset(); load(); } catch (er) { m.textContent = needSQL(er); } });
  load();
}
async function viewPartner() {
  setNav('community'); document.title = 'Prayer partner — Just One More Lord'; if (!sbOn() || !signedIn()) return signInFirst('Prayer partner');
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">Pray for one another (James 5:16)</p><h1>Prayer partner</h1><p class="lead">Each week you are paired with another believer using the app. You each see the other's prayer focus and pray for them during the week.</p><div id="ppbox"><p class="muted"><span class="spin sk-on"></span>Loading…</p></div></div></section>`;
  const show = async join => { try { const r = (await rpc('prayer_partner', { p_join: !!join }))?.[0] || {};
      $('#ppbox').innerHTML = r.id ? `<div class="panel ppcard">${avatarHTML(r.avatar_url, r.name, 80)}<div><p class="kicker">This week's partner</p><h2>${esc(r.name)}</h2><p>${r.prayer_focus ? '🙏 ' + esc(r.prayer_focus) : '<span class="muted">They have not shared a prayer focus yet — pray for God\'s love and peace over them.</span>'}</p></div></div>
          <div class="panel"><h2>Your prayer focus</h2><p class="small muted">${AUTH.profile?.focus ? esc(AUTH.profile.focus) : 'You have not shared one yet.'}</p><button class="btn ghost sm" data-go="profile">Change it</button></div><p class="small muted">A new partner is matched each Monday.</p>`
        : r.waiting ? `<div class="panel"><h2>Finding you a partner…</h2><p>You are in the queue. As soon as someone else joins this week, you will be paired. Check back soon.</p><button class="btn ghost sm" data-go="profile">Set your prayer focus</button></div>`
        : `<div class="panel"><h2>Get a prayer partner this week</h2><p class="small muted">Your name, photo and prayer focus will be shared with your partner.</p><button class="btn" id="ppjoin">Find me a prayer partner</button></div>`;
      $('#ppjoin')?.addEventListener('click', () => show(true)); } catch (er) { $('#ppbox').innerHTML = `<p class="empty">${esc(needSQL(er))}</p>`; } };
  show(false);
}
let liveTimer = null;
async function viewLive(gid) {
  setNav('community'); clearInterval(liveTimer); if (!sbOn() || !signedIn()) return signInFirst('Live reading'); await loadConc();
  const [code, ch] = (sessionStorage.getItem('jom:live:' + gid) || MY.last || 'Jhn.1').split('.'); const b = conc.byCode[code] || conc.byCode.Jhn; const c = Math.min(+ch || 1, b.counts.length); const ref = `${b.name} ${c}`;
  document.title = `Live reading · ${ref} — Just One More Lord`;
  main.innerHTML = `<section class="band"><div class="wrap"><div class="crumbs"><button data-go="group-${gid}">Back to the group</button> › Live reading</div><h1>📖 Live reading <span class="neon-txt">${esc(ref)}</span></h1>
    <div class="readbar"><select id="lbk" aria-label="Book">${conc.starts.map(x => `<option value="${x.code}"${x.code === b.code ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select><select id="lch" aria-label="Chapter">${b.counts.map((_, i) => `<option${i + 1 === c ? ' selected' : ''}>${i + 1}</option>`).join('')}</select><button class="btn ghost sm" id="lshare">${ICON.share} Invite the group</button></div>
    <div class="livegrid"><article class="reader" id="ltext"><p class="muted"><span class="spin sk-on"></span>Loading…</p></article>
      <aside class="panel livechat"><h2>Group chat</h2><div id="lmsgs" aria-live="polite"></div><form class="filters" id="lf"><input id="lin" maxlength="400" placeholder="Share a thought on ${esc(ref)}…" style="flex:1" aria-label="Message"><button class="btn sm">Send</button></form><p class="small muted">Tap a verse to quote it. Messages refresh every few seconds.</p></aside></div></div></section>`;
  const setCh = (k, n) => { sessionStorage.setItem('jom:live:' + gid, `${k}.${n}`); viewLive(gid); };
  $('#lbk').onchange = e => setCh(e.target.value, 1); $('#lch').onchange = e => setCh(b.code, e.target.value);
  $('#lshare').onclick = () => shareIt({ title: 'Read with us live', text: `We are reading ${ref} together now — open Just One More Lord → Community → Church groups → Live reading.`, hash: 'live-' + gid });
  try { const v = await bibleText(ref); $('#ltext').innerHTML = v.verses.map(x => `<span class="rverse" data-q="${x.v}"><sup>${x.v}</sup>${esc(x.t)} </span>`).join(''); } catch { $('#ltext').innerHTML = '<p class="empty">The chapter text could not be loaded.</p>'; }
  $('#ltext').onclick = e => { const v = e.target.closest('[data-q]'); if (v) { $('#lin').value = `(${b.name} ${c}:${v.dataset.q}) ` + $('#lin').value; $('#lin').focus(); } };
  let last = 0; const me = AUTH.user.id;
  const pull = async () => { if (!$('#lmsgs')) { clearInterval(liveTimer); return; } try { const rows = await sbFetch(`/rest/v1/group_live?group_id=eq.${gid}&id=gt.${last}&select=id,user_id,name,ref,text,created_at&order=id.asc&limit=100`);
      if (rows.length) { last = rows[rows.length - 1].id; const box = $('#lmsgs'); box.insertAdjacentHTML('beforeend', rows.map(m => `<div class="lmsg${m.user_id === me ? ' mine' : ''}"><b>${esc(m.name || 'Member')}</b><span class="small muted"> · ${esc(m.ref || '')} · ${new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span><p>${esc(m.text)}</p></div>`).join('')); box.scrollTop = box.scrollHeight; } }
    catch (er) { $('#lmsgs').innerHTML = `<p class="empty">${esc(needSQL(er))}</p>`; clearInterval(liveTimer); } };
  $('#lf').onsubmit = async e => { e.preventDefault(); const t = $('#lin').value.trim(); if (!t) return; $('#lin').value = ''; try { await sbFetch('/rest/v1/group_live', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ group_id: gid, user_id: me, name: AUTH.profile?.name || MY.name || 'Member', ref, text: t }) }); pull(); } catch (er) { toast(needSQL(er)); } };
  await pull(); liveTimer = setInterval(() => { if (!document.hidden) pull(); }, 4000);
}

/* ---------- engagement: my year in the Word, Bible journaling, the Grace minute ---------- */
async function shareBlob(blob, name, text) { const f = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); }
function yearStats(y) {
  const inY = t => t && new Date(t).getFullYear() === y; const ys = String(y);
  const ch = Object.entries(MY.readCh || {}).filter(([, t]) => inY(t)); const books = {}; ch.forEach(([k]) => { const b = k.replace(/\s+\d+$/, ''); books[b] = (books[b] || 0) + 1; });
  const top = Object.entries(books).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const days = Object.keys(MY.days || {}).filter(d => d.startsWith(ys)).sort(); let best = 0, run = 0, prev = null;
  for (const d of days) { const t = new Date(d + 'T12:00:00'); run = prev && (t - prev) / 864e5 < 1.5 ? run + 1 : 1; best = Math.max(best, run); prev = t; }
  const vs = Object.entries(MY.verses || {}).filter(([, x]) => inY(x.d)).sort((a, b) => b[1].d - a[1].d);
  return { y, chapters: ch.length, days: days.length, best, top, verses: vs.length, fav: vs[0]?.[0] || Object.keys(MY.hl || {})[0] || '', notes: Object.values(MY.notes || {}).filter(x => inY(x.d)).length,
    prayers: (MY.prayers || []).filter(p => inY(p.d)).length, answered: (MY.prayers || []).filter(p => p.a && inY(p.a === true ? p.d : p.a)).length, badges: Object.values(MY.badges || {}).filter(inY).length, places: Object.values(MY.visited || {}).filter(inY).length };
}
function viewWrapped(y) {
  setNav('library'); y = +y || new Date().getFullYear(); const st = yearStats(y); document.title = `My ${y} in the Word — Just One More Lord`;
  const card = (big, l, sub = '') => `<div class="wcard"><b>${big}</b><span>${l}</span>${sub ? `<em>${sub}</em>` : ''}</div>`;
  main.innerHTML = `<section class="band wrappedband"><div class="wrap"><p class="kicker">Your year with God's Word</p><h1>My <span class="neon-txt">${y}</span> in the Word</h1>
    <p class="lead">"Your word is a lamp to my feet and a light for my path" (Psalm 119:105).</p>
    <div class="wgrid">${card(st.chapters, 'chapters read', st.chapters ? `${(st.chapters / 1189 * 100).toFixed(1)}% of the Bible` : 'Open any chapter to start')}${card(st.days, 'days in the Word')}${card('🔥 ' + st.best, 'longest streak (days)')}
      ${card(st.top[0] ? esc(st.top[0][0]) : '—', 'most-read book', st.top.slice(1).map(x => esc(x[0])).join(' · '))}${card(st.verses, 'verses saved', st.fav ? esc(st.fav) : '')}${card(st.notes, 'notes written')}${card(st.prayers, 'prayers written', st.answered ? `${st.answered} answered 🙌` : '')}${card(st.badges, 'badges earned')}${card(st.places, 'Bible places explored')}</div>
    <div class="linkrow"><button class="btn" id="wshare">${ICON.share} Share my year</button><button class="btn ghost" data-go="progress">My Bible progress map</button>${[y - 1, y + 1].filter(v => v <= new Date().getFullYear() && v >= 2025).map(v => `<button class="btn ghost sm" data-go="wrapped-${v}">${v}</button>`).join('')}</div></div></section>`;
  $('#wshare').onclick = async () => { const c = document.createElement('canvas'); c.width = 1080; c.height = 1350; const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 1080, 1350); g.addColorStop(0, '#032433'); g.addColorStop(.6, '#05141c'); g.addColorStop(1, '#3a2a06'); x.fillStyle = g; x.fillRect(0, 0, 1080, 1350);
    const lg = new Image(); lg.src = 'img/logo.png'; await new Promise(r => { lg.onload = r; lg.onerror = r; }); if (lg.width) x.drawImage(lg, 440, 50, 200, 200 * lg.height / lg.width);
    x.textAlign = 'center'; x.fillStyle = '#8ae8ff'; x.font = '700 40px Sora, sans-serif'; x.fillText('MY YEAR IN THE WORD', 540, 330); x.fillStyle = '#ffc72c'; x.font = '800 150px Sora, sans-serif'; x.fillText(String(y), 540, 480);
    const rows = [[st.chapters, 'chapters read'], [st.days, 'days in the Word'], [st.best, 'day longest streak'], [st.verses, 'verses saved'], [st.prayers, 'prayers prayed']];
    rows.forEach(([n, l], i) => { const yy = 610 + i * 120; x.textAlign = 'right'; x.fillStyle = '#fff'; x.font = '800 86px Sora, sans-serif'; x.fillText(String(n), 470, yy); x.textAlign = 'left'; x.fillStyle = '#cfe7ee'; x.font = '500 46px Sora, sans-serif'; x.fillText(l, 500, yy - 8); });
    x.textAlign = 'center'; if (st.top[0]) { x.fillStyle = '#ffc72c'; x.font = '600 42px Sora, sans-serif'; x.fillText(`Most read: ${st.top[0][0]}`, 540, 1230); }
    x.fillStyle = 'rgba(255,255,255,.8)'; x.font = '600 32px Sora, sans-serif'; x.fillText('Just One More Lord', 540, 1300);
    shareBlob(await new Promise(r => c.toBlob(r, 'image/jpeg', .92)), `my-${y}-in-the-word.jpg`, `My ${y} in the Word — ${SITE}`); };
}
/* journaling: pictures stored on this device (IndexedDB) */
const jdb = () => new Promise((ok, bad) => { const r = indexedDB.open('jom-journal', 1); r.onupgradeneeded = () => r.result.createObjectStore('pages', { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); });
const jtx = async (mode, fn) => { const db = await jdb(); return new Promise((ok, bad) => { const t = db.transaction('pages', mode); const st = t.objectStore('pages'); const res = fn(st); t.oncomplete = () => ok(res?.result); t.onerror = () => bad(t.error); }); };
const JTHEMES = [['Night', ['#032433', '#05141c']], ['Dawn', ['#3a2a06', '#7a4b12']], ['Paper', ['#f6efdf', '#e9dcc0']], ['Ocean', ['#043b4a', '#0a6b80']], ['Rose', ['#3b0d24', '#6d1f43']]];
async function viewJournal(arg) {
  setNav('library'); const ref = decodeURIComponent(arg || '');
  if (!ref) { document.title = 'My Bible journal — Just One More Lord'; let pages = []; try { pages = (await jtx('readonly', st => st.getAll())) || []; } catch {}
    pages.sort((a, b) => b.d - a.d);
    main.innerHTML = `<section class="band"><div class="wrap"><p class="kicker">Draw, write and pray</p><h1>My Bible journal</h1><p class="lead">Tap any verse in the Bible and choose <b>✏️ Journal</b> to draw, add stickers and write on it. Pages are kept on this device.</p>
      <div class="linkrow"><button class="btn" data-go="journal-${encodeURIComponent(votd()?.ref || 'John 3:16')}">Journal today's verse</button></div>
      <div class="jgrid">${pages.map(p => `<figure class="jthumb"><img src="${p.img}" alt="Journal page: ${esc(p.ref)}"><figcaption>${esc(p.ref)} · ${new Date(p.d).toLocaleDateString()} <button class="inl small" data-jshare="${p.id}">share</button> <button class="inl small" data-jdel="${p.id}">delete</button></figcaption></figure>`).join('') || '<p class="empty">No journal pages yet.</p>'}</div></div></section>`;
    main.onclick = async e => { const s = e.target.closest('[data-jshare]'), d = e.target.closest('[data-jdel]');
      if (s) { const p = pages.find(x => x.id === s.dataset.jshare); shareBlob(await (await fetch(p.img)).blob(), 'journal.jpg', p.ref); }
      if (d && confirm('Delete this page?')) { await jtx('readwrite', st => st.delete(d.dataset.jdel)); main.onclick = null; viewJournal(''); } };
    return; }
  main.onclick = null; document.title = `Journal · ${ref} — Just One More Lord`;
  main.innerHTML = `<section class="band"><div class="wrap"><div class="crumbs"><button data-go="journal">My journal</button> › ${esc(ref)}</div><h1>✏️ Journal ${esc(ref)}</h1>
    <div class="jtools"><span class="linkrow" role="group" aria-label="Colour">${['#ffffff', '#ffc72c', '#00d1ff', '#39ff9c', '#ff4d8d', '#111111'].map((c, i) => `<button class="jcol${i ? '' : ' on'}" data-col="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join('')}</span>
      <select id="jsz" aria-label="Pen size"><option value="4">Fine</option><option value="9" selected>Medium</option><option value="18">Thick</option></select>
      <select id="jth" aria-label="Background">${JTHEMES.map(([n], i) => `<option value="${i}">${n}</option>`).join('')}</select>
      <span class="linkrow" role="group" aria-label="Stickers">${['✝️', '🕊️', '❤️', '🙏', '⭐', '🔥', '🌿', '👑'].map(e => `<button class="jst" data-st="${e}" aria-label="Sticker ${e}">${e}</button>`).join('')}</span>
      <button class="btn ghost sm" id="jtxt">Aa Text</button><button class="btn ghost sm" id="jundo">Undo</button><button class="btn ghost sm" id="jclr">Clear</button></div>
    <div class="jwrap"><canvas id="jc" width="1080" height="1350" aria-label="Journal page for ${esc(ref)}"></canvas></div>
    <div class="linkrow"><button class="btn" id="jsave">Save to my journal</button><button class="btn ghost" id="jshare">${ICON.share} Share</button></div><p class="small muted" id="jhint">Draw with your finger. Tap a sticker, then tap the page to place it.</p></div></section>`;
  const cv = $('#jc'), x = cv.getContext('2d'); let col = '#ffffff', sticker = null, text = '', theme = 0; const strokes = [];
  try { const v = await bibleText(ref); text = v.verses.map(y => y.t).join(' ') || v.text; } catch { text = ''; }
  const wrap = (t, maxW) => { const out = []; let line = ''; for (const w of t.split(/\s+/)) { const tl = line ? line + ' ' + w : w; if (x.measureText(tl).width > maxW && line) { out.push(line); line = w; } else line = tl; } if (line) out.push(line); return out; };
  const paint = () => { const [n, [a, b]] = JTHEMES[theme]; const g = x.createLinearGradient(0, 0, 0, 1350); g.addColorStop(0, a); g.addColorStop(1, b); x.fillStyle = g; x.fillRect(0, 0, 1080, 1350);
    const dark = n !== 'Paper'; x.fillStyle = dark ? '#ffffff' : '#2a1d08'; x.textAlign = 'center'; x.font = '600 50px "Cormorant Garamond", Georgia, serif';
    const lines = wrap(text ? `“${text}”` : '', 900).slice(0, 12); lines.forEach((l, i) => x.fillText(l, 540, 150 + i * 62)); x.fillStyle = dark ? '#ffc72c' : '#8a5a00'; x.font = '700 40px Sora, sans-serif'; x.fillText(ref, 540, 190 + lines.length * 62);
    x.fillStyle = dark ? 'rgba(255,255,255,.5)' : 'rgba(0,0,0,.4)'; x.font = '500 26px Sora, sans-serif'; x.fillText('Just One More Lord', 540, 1320);
    for (const s of strokes) { if (s.t === 'st') { x.font = `${s.z}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`; x.fillText(s.e, s.x, s.y); continue; }
      if (s.t === 'tx') { x.fillStyle = s.c; x.font = '600 52px Sora, sans-serif'; x.fillText(s.s, s.x, s.y); continue; }
      x.strokeStyle = s.c; x.lineWidth = s.w; x.lineCap = x.lineJoin = 'round'; x.beginPath(); s.p.forEach(([px, py], i) => i ? x.lineTo(px, py) : x.moveTo(px, py)); x.stroke(); } };
  const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * 1080, (e.clientY - r.top) / r.height * 1350]; };
  let cur = null, pendingText = null;
  cv.onpointerdown = e => { e.preventDefault(); const [px, py] = pos(e);
    if (pendingText) { strokes.push({ t: 'tx', s: pendingText, x: px, y: py, c: col }); pendingText = null; $('#jhint').textContent = 'Draw with your finger. Tap a sticker, then tap the page to place it.'; paint(); return; }
    if (sticker) { strokes.push({ t: 'st', e: sticker, x: px, y: py, z: 110 }); sticker = null; $$('.jst').forEach(b => b.classList.remove('on')); paint(); return; }
    cur = { t: 'ln', c: col, w: +$('#jsz').value * 1.6, p: [[px, py]] }; strokes.push(cur); cv.setPointerCapture(e.pointerId); };
  cv.onpointermove = e => { if (!cur) return; cur.p.push(pos(e)); paint(); }; cv.onpointerup = cv.onpointercancel = () => { cur = null; };
  $$('.jcol').forEach(b => b.onclick = () => { col = b.dataset.col; $$('.jcol').forEach(y => y.classList.toggle('on', y === b)); });
  $$('.jst').forEach(b => b.onclick = () => { sticker = b.dataset.st; $$('.jst').forEach(y => y.classList.toggle('on', y === b)); $('#jhint').textContent = 'Now tap the page where the sticker should go.'; });
  $('#jth').onchange = e => { theme = +e.target.value; paint(); }; $('#jundo').onclick = () => { strokes.pop(); paint(); }; $('#jclr').onclick = () => { strokes.length = 0; paint(); };
  $('#jtxt').onclick = () => { const t = prompt('Text to add (for example a prayer or a word God showed you):'); if (t) { pendingText = t.slice(0, 60); $('#jhint').textContent = 'Now tap the page where the text should go.'; } };
  const blob = () => new Promise(r => cv.toBlob(r, 'image/jpeg', .85));
  $('#jsave').onclick = async () => { const b = await blob(); const img = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
    try { await jtx('readwrite', st => st.put({ id: Date.now().toString(36), ref, d: Date.now(), img })); toast('Saved to your journal'); track('journal', ref + ' ' + Date.now()); } catch { toast('Could not save on this device'); } };
  $('#jshare').onclick = async () => shareBlob(await blob(), 'journal.jpg', `${ref} — ${SITE}`);
  if (document.fonts?.ready) await document.fonts.ready; paint();
}
const GRACE_PRAYERS = ['Father, thank you that Jesus finished the work. I rest in what he has already done for me today. Amen.', 'Father, thank you that I am loved and accepted in Jesus, not because of my performance but because of his. Amen.', 'Lord Jesus, thank you that there is no condemnation for me. Fill my heart with your love so that it overflows to others today. Amen.', 'Father, thank you that by his stripes I was healed and in him I have everything I need for life and godliness. Amen.', 'Holy Spirit, show me more of the Father\'s heart through Jesus today. Let grace teach me and strengthen me. Amen.', 'Father, thank you that nothing can separate me from your love. I receive your peace today. Amen.', 'Jesus, thank you that you will never leave me nor forsake me. I trust you with this day. Amen.'];
const GRACE_REFLECT = ['Who is speaking here, and to whom?', 'Is this before or after the cross, and how does that change how you read it?', 'What did Jesus finish or provide in this passage?', 'What does this show you about how the Father sees you?', 'How would you live today if you fully believed this?', 'Is there a lie about God this truth replaces for you?', 'Who could you share this good news with today?'];
function graceMinuteItem(d = dayIndex()) { const all = []; for (const [k, ns] of Object.entries(GRACE.passages)) ns.forEach(n => all.push([k, n])); if (!all.length) return null; const [k, n] = all[((d * 37) % all.length + all.length) % all.length]; const [c, ch] = k.split('.'); return { c, ch: +ch, n, i: ((d % 7) + 7) % 7 }; }
async function viewGraceMinute() {
  setNav('study'); await loadConc(); const it = graceMinuteItem(); if (!it) { go('grace'); return; } const b = conc.byCode[it.c]; const first = String(it.n[0]).split(',')[0].trim(); const ref = `${b.name} ${it.ch}:${first}`;
  document.title = 'Grace minute — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">Grace minute · ${new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p><h1>${esc(it.n[1])}</h1>
    <div class="votdcard"><div class="vtext" id="gmv"><span class="spin"></span></div><p class="kicker" style="margin-top:8px">${esc(ref)}</p></div>
    <div class="gnote"><h3>The finished work</h3><p>${esc(it.n[2])}</p></div>
    <div class="panel"><h3>Reflect</h3><p>${esc(GRACE_REFLECT[it.i])}</p><h3>Pray</h3><p><i>${esc(GRACE_PRAYERS[it.i])}</i></p></div>
    <div class="linkrow"><button class="btn" id="gmplay">▶ Listen (1 minute)</button><button class="btn ghost" data-go="read-${b.code}.${it.ch}.${parseInt(first)}">Read the chapter</button><button class="btn ghost" id="gmshare">${ICON.share} Share</button><button class="btn ghost sm" data-go="journal-${encodeURIComponent(ref)}">✏️ Journal it</button></div>
    <p class="small muted">A new Grace minute every day, from the <button class="inl" data-go="grace">Grace lens</button> notes.</p></div></section>`;
  let vt = ''; try { const v = await bibleText(ref); vt = v.verses.map(x => x.t).join(' '); $('#gmv').textContent = vt; } catch { $('#gmv').textContent = ''; }
  track('grace', today());
  $('#gmshare').onclick = () => shareIt({ title: `Grace minute: ${it.n[1]}`, text: `${vt ? `“${vt.slice(0, 180)}” — ${ref}\n\n` : ''}${it.n[2].slice(0, 220)}`, hash: 'grace-minute' });
  $('#gmplay').onclick = () => { if (!('speechSynthesis' in window)) { toast('Listening is not supported on this device'); return; } if (speechSynthesis.speaking) { speechSynthesis.cancel(); $('#gmplay').textContent = '▶ Listen (1 minute)'; return; }
    const u = new SpeechSynthesisUtterance(`${vt} ${ref}. ${it.n[1]}. ${it.n[2]} Reflect: ${GRACE_REFLECT[it.i]} Let's pray. ${GRACE_PRAYERS[it.i]}`); const vv = ttsVoice(); if (vv) u.voice = vv; u.rate = +(localStorage.getItem('jom:rate') || 1);
    u.onend = () => { const b2 = $('#gmplay'); if (b2) b2.textContent = '▶ Listen again'; }; speechSynthesis.speak(u); $('#gmplay').textContent = '❚❚ Stop'; };
}

/* ---------- the gospel of grace, who I am in Christ, healing scriptures ---------- */
const GOSPEL = window.JOM_GOSPEL || { truths: [], identity: [], healing: [] };
const vchips = refs => `<div class="chips">${refs.map(r => `<button class="chip" data-verse="${esc(r)}">${esc(r)}</button>`).join('')}</div>`;
function graceHomeBand() { const it = typeof graceMinuteItem === 'function' ? graceMinuteItem() : null; const idn = GOSPEL.identity.length ? GOSPEL.identity[dayIndex() % GOSPEL.identity.length] : null;
  return `<section class="band graceband"><div class="wrap"><div class="sh"><div><p class="kicker">It is finished</p><h2>You are loved, forgiven and made new</h2><p>This is a grace-based Bible app. Everything here is read in the light of the finished work of Jesus and the love of the Father.</p></div><div class="linkrow"><button class="btn" data-go="gospel">Start here: the gospel of grace</button></div></div>
    <div class="gcards">${it ? `<button class="gcard" data-go="grace-minute"><span class="kicker">Today's Grace minute</span><b>${esc(it.n[1])}</b><span>A verse, the finished work, a reflection and a prayer.</span></button>` : ''}
      ${idn ? `<button class="gcard" data-go="identity"><span class="kicker">Who you are in Christ</span><b>${esc(idn[0])}</b><span>${esc(idn[1])}</span></button>` : ''}</div></div></section>`; }
function viewGospel() {
  setNav('gospel'); document.title = 'The gospel of grace — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">Start here</p><h1>The gospel of <span class="neon-txt">grace</span></h1>
    <p class="lead">The good news is not what you must do for God. It is what God has already done for you through Jesus. Here are the foundations this app is built on.</p>
    <nav class="toc">${GOSPEL.truths.map((t, i) => `<a href="#gospel" data-jump="gt${i}">${i + 1}. ${esc(t[0])}</a>`).join('')}</nav>
    ${GOSPEL.truths.map((t, i) => `<article class="truth" id="gt${i}"><h2><span>${i + 1}</span>${esc(t[0])}</h2><p>${esc(t[1])}</p>${vchips(t[2])}</article>`).join('')}
    <div class="panel prayerbox"><h2>A prayer to receive Jesus and the Holy Spirit</h2><p><i>${esc(GOSPEL.salvationPrayer)}</i></p><p class="small muted">If you prayed this, you are born again and a new creation. Tell someone, find a grace-teaching church, and start reading the Gospel of John.</p>
      <div class="linkrow"><button class="btn" id="gsaved">I prayed this prayer</button><button class="btn ghost" data-go="receive">What happens next</button><button class="btn ghost" data-go="receive-spirit">Receive the Holy Spirit</button><button class="btn ghost" data-go="churches">Find a church</button><button class="btn ghost" data-go="read-Jhn.1">Read John</button></div></div>
    <div class="panel"><h2>Go deeper</h2><div class="linkrow"><button class="btn" data-go="identity">👑 Who you are in Christ</button><button class="btn" data-go="notes">📝 Teaching notes: grace, faith, healing and more</button><button class="btn ghost" data-go="parables">Parables of Jesus</button><button class="btn ghost" data-go="miracles">Miracles of Jesus</button><button class="btn ghost" data-go="names">Names of God</button><button class="btn ghost" data-go="love">Share the love</button></div><p class="small muted">Free teaching from the teachers this app follows:</p>
      <div class="rlist">${[['Richard Olivier · Harvest Church', 'https://www.youtube.com/@harvestchurchza/videos']].map(([t, u]) => `<a class="ritem" href="${u}" target="_blank" rel="noopener"><div><b>${esc(t)}</b><span>YouTube</span></div><span class="tag">Watch</span></a>`).join('')}</div></div>
    <p class="small muted">Written for this app in the spirit of the finished-work grace teaching of Andrew Wommack, Dan Mohler and Richard Olivier; it is not their own wording. Test everything with Scripture (Acts 17:11).</p></div></section>`;
  $$('[data-jump]').forEach(a => a.onclick = e => { e.preventDefault(); $('#' + a.dataset.jump).scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  $('#gsaved').onclick = () => { markMilestone('jesus'); toast('Welcome to the family of God! Heaven is rejoicing (Luke 15:7).'); $('#gsaved').textContent = '🎉 Welcome to the family'; $('#gsaved').disabled = true; };
}
function speakList(items, btn) { if (!('speechSynthesis' in window)) { toast('Listening is not supported on this device'); return; }
  const label = btn.dataset.label || (btn.dataset.label = btn.textContent); const reset = () => { btn.textContent = label; btn.dataset.on = ''; };
  if (btn.dataset.on) { speechSynthesis.cancel(); reset(); return; }
  speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(items.join('. ')); const vv = ttsVoice(); if (vv) { u.voice = vv; u.lang = vv.lang; } u.rate = +(localStorage.getItem('jom:rate') || 1);
  u.onend = reset; u.onerror = e => { if (e.error !== 'interrupted' && e.error !== 'canceled') { reset(); toast('Could not play the audio. Check the volume and try again.'); } };
  btn.dataset.on = '1'; btn.textContent = '❚❚ Stop'; speechSynthesis.speak(u); }
function viewHealing() {
  setNav('gospel'); document.title = 'Healing scriptures — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">By his stripes you were healed</p><h1>Healing <span class="neon-txt">scriptures</span></h1>
    <p class="lead">Healing is part of what Jesus purchased at the cross. Faith comes by hearing the Word (Romans 10:17), so read these, speak them and listen to them often. Tap a reference to read the verse.</p>
    <div class="linkrow"><button class="btn" id="hlsp">▶ Speak them over me</button><button class="btn ghost" data-go="teachings">Teaching on healing</button></div>
    <div class="rlist">${GOSPEL.healing.map(([r, n]) => `<div class="ritem"><div><b><button class="inl" data-verse="${esc(r)}">${esc(r)}</button></b><span>${esc(n)}</span></div></div>`).join('')}</div>
    <p class="small muted" style="margin-top:14px">Believing God for healing goes hand in hand with wisdom. We will never tell you to stop seeing your doctor or to stop your medication. We love it when doctors confirm the healing that comes through Jesus, not through medicine.</p></div></section>`;
  $('#hlsp').onclick = async e => { const b = e.target; let lines = GOSPEL.healing.map(([r, n]) => `${r}. ${n}`); try { const vs = []; for (const [r] of GOSPEL.healing) { const v = await bibleText(r); vs.push(`${v.verses.map(x => x.t).join(' ')} ${r}.`); } lines = vs; } catch {} speakList(lines, b); };
}

/* ---------- teaching notes (summaries in our own words, with links to the full free teaching) ---------- */
const TNOTES = window.JOM_TEACHNOTES || [];
const TNAME = { strydom: 'Marc Strydom', wommack: 'Andrew Wommack', mohler: 'Dan Mohler', olivier: 'Richard Olivier', dollar: 'Creflo Dollar', lubega: 'Grace Lubega', baker: 'Jim Baker' };
function viewNotes(id) {
  setNav('teachings'); const n = TNOTES.find(x => x.id === id);
  if (!n) { document.title = 'Teaching notes — Just One More Lord'; const topics = [...new Set(TNOTES.map(x => x.topic))];
    main.innerHTML = `<section class="band"><div class="wrap"><div class="crumbs"><button data-go="teachings">Grace teachings</button> › Teaching notes</div><h1>📝 Teaching notes</h1>
      <p class="lead">Study notes on the main teachings of Andrew Wommack, Dan Mohler and Richard Olivier: grace, faith, healing, identity, authority, prayer and the love of God. Read the key points and scriptures, then watch the full teaching free.</p>
      <div class="chips" id="tnf"><button class="chip on" data-tp="">All</button>${topics.map(t => `<button class="chip" data-tp="${esc(t)}">${esc(t)}</button>`).join('')}</div>
      <div class="tngrid">${TNOTES.map(x => `<button class="tncard" data-go="notes-${x.id}" data-tp="${esc(x.topic)}"><span class="kicker">${esc(x.topic)} · ${esc(TNAME[x.t])}</span><b>${x.video ? '▶ ' : ''}${esc(x.title)}</b><span>${esc(x.sum.slice(0, 140))}…</span></button>`).join('')}</div>
      <p class="small muted" style="margin-top:16px">These are study summaries written for this app in our own words. They are not the teachers' own notes. For the complete teaching and official study guides, see <a href="https://www.awmi.net/" target="_blank" rel="noopener">awmi.net</a> (Andrew Wommack Ministries, free teaching) and the teachers' YouTube channels.</p></div></section>`;
    $('#tnf').onclick = e => { const b = e.target.closest('[data-tp]'); if (!b) return; $$('#tnf .chip').forEach(x => x.classList.toggle('on', x === b)); $$('.tncard').forEach(c => c.hidden = b.dataset.tp && c.dataset.tp !== b.dataset.tp); };
    return; }
  document.title = `${n.title} — teaching notes — Just One More Lord`; const i = TNOTES.indexOf(n), nx = TNOTES[(i + 1) % TNOTES.length];
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><div class="crumbs"><button data-go="teachings">Grace teachings</button> › <button data-go="notes">Teaching notes</button> › ${esc(n.title)}</div>
    <p class="kicker">${esc(n.topic)} · ${esc(TNAME[n.t])}</p><h1>${esc(n.title)}</h1><p class="lead">${esc(n.sum)}</p>
    <div class="panel"><h2>Key points</h2><ol class="tnpts">${n.pts.map(p => `<li>${esc(p)}</li>`).join('')}</ol></div>
    <div class="panel"><h2>Scriptures to study</h2><p class="small muted">Tap to read each one.</p>${vchips(n.vs)}</div>
    <div class="panel"><h2>Reflect</h2><ol class="small gq"><li>Which point stood out to you most, and why?</li><li>What have you believed about God that this changes?</li><li>Which scripture will you meditate on this week?</li></ol>
      <label class="notebox"><span class="kicker">My notes</span><textarea rows="3" id="tnmy" placeholder="Write what God is showing you…">${esc(MY.notes['tn:' + n.id]?.t || '')}</textarea></label></div>
    <div class="linkrow">${n.t === 'wommack' ? '<a class="btn ghost" href="https://www.awmi.net/" target="_blank" rel="noopener">awmi.net</a>' : ''}${n.topic === 'Healing' ? '<button class="btn ghost" data-go="stories">🙌 Healing testimonies</button>' : ''}<button class="btn ghost" id="tnsh">${ICON.share} Share</button><button class="btn ghost sm" data-go="notes-${nx.id}">Next: ${esc(nx.title)} →</button></div>
    <p class="small muted" style="margin-top:14px">Study notes written for this app in our own words, summarising the main points of this teaching. They are not ${esc(TNAME[n.t])}'s own notes or wording. Test everything with Scripture (Acts 17:11).</p></div></section>`;
  $('#tnmy').oninput = e => { const v = e.target.value.trim(); if (v) MY.notes['tn:' + n.id] = { t: v, d: Date.now() }; else delete MY.notes['tn:' + n.id]; saveMy(); };
  $('#tnsh').onclick = () => shareIt({ title: n.title, text: `${n.title} (${TNAME[n.t]})\n\n${n.pts.slice(0, 4).map(p => '• ' + p).join('\n')}`, hash: 'notes-' + n.id });
}
/* ---------- Marc Strydom's own teachings (data/strydom.js): series → lessons, in his own words ---------- */
const MARC = window.JOM_MARC || [];
function marcSeries() { return MARC.map(s => `<div class="seriesbox">${s.cover ? `<img class="seriescover" src="${esc(s.cover)}" alt="${esc(s.title)}: a teaching series by Marc Strydom" loading="lazy" width="900" height="900">` : ''}<h3 class="libh" style="font-size:20px">Series: ${esc(s.title)}</h3><div class="tngrid">${s.lessons.map((l, i) => `<button class="tncard" data-go="lesson-${l.id}"><span class="kicker">Lesson ${i + 1} · ${esc(l.main)}</span><b>${esc(l.title)}: ${esc(l.sub)}</b><span>${esc(l.sum.slice(0, 140))}…</span></button>`).join('')}</div></div>`).join(''); }
function viewLesson(id) {
  setNav('teachings'); let s, l; for (const x of MARC) { const f = x.lessons.find(y => y.id === id); if (f) { s = x; l = f; break; } }
  if (!l) { viewTeachings('strydom'); return; }
  document.title = `${l.title} — Marc Strydom — Just One More Lord`; const i = s.lessons.indexOf(l), nx = s.lessons[i + 1];
  const dl = `<a class="btn sm" href="downloads/lessons/${esc(l.id)}.pdf" download="${esc(`Marc Strydom - ${l.title} (overview).pdf`)}" target="_blank" rel="noopener">⬇ Download overview (PDF)</a>`;
  const ov = l.overview || { intro: l.sum, points: [], takeaway: '' };
  const fdl = l.fullPdf ? `<a class="btn sm" href="${esc(l.fullPdf)}" download="${esc(`Marc Strydom - ${l.title} (full teaching).pdf`)}" target="_blank" rel="noopener">⬇ Download full teaching (PDF)</a>` : '';
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><div class="crumbs"><button data-go="teachings">Grace teachings</button> › <button data-go="teachings">Marc Strydom</button> › ${esc(l.title)}</div>
    <p class="kicker">${esc(s.title)} · Lesson ${i + 1} · Marc Strydom</p><h1>${esc(l.title)}</h1><p class="kicker" style="font-size:18px">${esc(l.sub)}</p><p class="lead">Lesson overview. Main scripture: <button class="vref" data-verse="${esc(l.main)}">${esc(l.main)}</button></p>
    <div class="linkrow" style="margin:4px 0 14px">${dl}${fdl}${l.full ? '<button class="btn ghost sm" data-jump="lfull">📖 Read the full teaching</button>' : ''}</div>
    <p class="lead">${esc(ov.intro)}</p>
    ${ov.points.length ? `<h2>Key points</h2>${ov.points.map(([h, ref, t], k) => `<article class="lsec"><h3>${k + 1}. ${esc(h)}</h3>${ref ? `<p><button class="vref sm" data-verse="${esc(ref)}">${esc(ref)}</button></p>` : ''}<p>${esc(t)}</p></article>`).join('')}` : ''}
    ${l.quiz?.length ? `<div class="panel" id="lquiz"><h2>Test your understanding</h2><p class="small muted">${l.quiz.length} multiple-choice questions on this lesson. See how well the teaching has landed.</p><div class="linkrow"><button class="btn" id="lqgo">Start the quiz</button></div></div>` : ''}
    <div class="panel"><h2>Declaration</h2><p class="small muted">Speak it out loud.</p><p class="lead">${esc(l.decl)}</p><div class="linkrow"><button class="btn ghost sm" id="ldsp">▶ Speak it with me</button></div></div>
    <div class="panel"><h2>To think about</h2><ol class="small gq">${l.qs.map(q => `<li>${esc(q)}</li>`).join('')}</ol>
      <label class="notebox"><span class="kicker">My notes</span><textarea rows="3" id="lsmy" placeholder="Write what God is showing you…">${esc(MY.notes['ls:' + l.id]?.t || '')}</textarea></label></div>
    ${l.full ? `<details class="panel lfull" id="lfull"><summary><h2 style="display:inline">Full teaching</h2> <span class="small muted">Marc's complete teaching, in his own words. Tap to open.</span></summary><div id="lfullbody"><p class="muted small">Loading…</p></div><div class="linkrow">${fdl}</div></details>` : ''}
    ${ov.takeaway ? `<div class="panel"><h2>Takeaway</h2><p class="lead">${esc(ov.takeaway)}</p></div>` : ''}
    <div class="linkrow">${dl}${fdl}<button class="btn ghost" id="lssh">${ICON.share} Share</button>${nx ? `<button class="btn ghost sm" data-go="lesson-${nx.id}">Next: ${esc(nx.title)} →</button>` : ''}<button class="btn ghost sm" data-go="teachings">All teachings</button></div>
    ${backTop}</div></section>`;
  wireJumps();
  $('#lsmy').oninput = e => { const v = e.target.value.trim(); if (v) MY.notes['ls:' + l.id] = { t: v, d: Date.now() }; else delete MY.notes['ls:' + l.id]; saveMy(); };
  $('#ldsp').onclick = e => speakList([l.decl], e.target);
  if ($('#lqgo')) $('#lqgo').onclick = () => lessonQuiz(l, $('#lquiz'));
  if (l.full) { const d = $('#lfull'), load = () => { if (d.dataset.ok) return; d.dataset.ok = 1; lessonFull(l, $('#lfullbody')); }; d.addEventListener('toggle', () => { if (d.open) load(); }); if (location.hash.includes('full')) { d.open = true; } }
  $('#lssh').onclick = () => shareIt({ title: `${l.title}: ${l.sub}`, text: `${l.title}: ${l.sub} (Marc Strydom)\n\n${(l.overview || {}).takeaway || l.sum}`, hash: 'lesson-' + l.id });
}
/* a lesson's full teaching (data/lessons/<id>.json): blocks h, h3, p, s [ref, text], c callout, n leader's note, ul list */
async function lessonFull(l, box) {
  try { const r = await fetch(l.full); if (!r.ok) throw 0; const j = await r.json(); const isRef = t => /^[1-3]?\s?[A-Z][a-z]+\.?\s\d+(:\d+([-–]\d+)?)?$/.test(t);
    box.innerHTML = j.blocks.map(b => { const [k, x, y] = b;
      if (k === 'h') return `<h2 class="lfh">${esc(x)}</h2>`; if (k === 'h3') return `<h3>${esc(x)}</h3>`;
      if (k === 's') return `<blockquote class="lfs"><button class="vref sm" data-verse="${esc(x)}">${esc(x)}</button><p>${esc(y)}</p></blockquote>`;
      if (k === 'c') return `<p class="lfc">${esc(x)}</p>`; if (k === 'n') return `<p class="lfn"><span class="kicker">Leader</span> ${esc(x)}</p>`;
      if (k === 'ul') return `<ul class="lful">${x.map(t => `<li>${isRef(t) ? `<button class="vref sm" data-verse="${esc(t)}">${esc(t)}</button>` : esc(t)}</li>`).join('')}</ul>`;
      return `<p>${esc(x)}</p>`; }).join('');
  } catch { delete box.closest('details').dataset.ok; box.innerHTML = `<p class="notice warn">Couldn't load the full teaching. Check your connection and try again, or download the PDF below.</p>`; }
}
/* the lesson's own multiple-choice quiz, played inside the lesson page; best score kept in MY.quiz['lesson:<id>'] */
function lessonQuiz(l, box) {
  const qs = l.quiz.map(q => ({ ...q, opts: shuffle([q.a, ...q.o.slice(0, 3)]) })); let i = 0, score = 0;
  const draw = () => {
    if (i >= qs.length) { const k = 'lesson:' + l.id, best = MY.quiz[k] = Math.max(MY.quiz[k] || 0, score); if (score === qs.length) MY.quizPerfect = 1; saveMy(); track();
      box.innerHTML = `<h2>You scored <span class="neon-txt">${score} / ${qs.length}</span></h2><p class="lead">${score === qs.length ? 'Every answer right. This truth has landed in your heart!' : score >= qs.length * .7 ? 'Well done. You have understood the heart of this teaching.' : 'Good start. Read the lesson again and try once more. God is not keeping score; He is renewing your mind.'}</p><p class="muted small">Your best: ${best} / ${qs.length}</p>
        <div class="linkrow"><button class="btn" id="lqagain">Try again</button><button class="btn ghost" id="lqsh">${ICON.share} Share</button></div>`;
      $('#lqagain').onclick = () => lessonQuiz(l, box);
      $('#lqsh').onclick = () => shareIt({ title: `${l.title}: quiz`, text: `I scored ${score}/${qs.length} on the quiz for “${l.title}” by Marc Strydom. Take the lesson and try it:`, hash: 'lesson-' + l.id });
      box.scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
    const q = qs[i];
    box.innerHTML = `<p class="kicker">Test your understanding · question ${i + 1} of ${qs.length}</p><div class="prog"><i style="width:${100 * i / qs.length}%"></i></div>
      <h3 class="lqq">${esc(q.q)}</h3><div class="qopts">${q.opts.map((o, k) => `<button class="qopt" data-k="${k}">${esc(o)}</button>`).join('')}</div><div id="lqfb" aria-live="polite"></div>`;
    const opts = box.querySelector('.qopts');
    opts.onclick = e => { const b = e.target.closest('.qopt'); if (!b || opts.dataset.done) return; opts.dataset.done = 1; const ok = q.opts[+b.dataset.k] === q.a; if (ok) score++;
      opts.querySelectorAll('.qopt').forEach(x => { if (q.opts[+x.dataset.k] === q.a) x.classList.add('right'); else if (x === b) x.classList.add('wrong'); x.disabled = true; });
      $('#lqfb').innerHTML = `<p class="${ok ? 'notice' : 'notice warn'}">${ok ? 'Correct!' : `The answer is <b>${esc(q.a)}</b>.`} ${esc(q.why || '')}</p><div class="linkrow"><button class="btn" id="lqn">${i + 1 < qs.length ? 'Next question →' : 'See my score'}</button></div>`;
      $('#lqn').onclick = () => { i++; draw(); box.scrollIntoView({ block: 'start', behavior: 'smooth' }); }; $('#lqn').focus(); };
  };
  draw();
}
/* ---------- healing testimonies (Andrew Wommack Ministries) ---------- */
const TESTI = window.JOM_TESTIMONIES || [];
function viewStories(id) {
  setNav('teachings'); const t = TESTI.find(x => x.id === id);
  if (!t) { document.title = 'Healing testimonies — Just One More Lord';
    main.innerHTML = `<section class="band"><div class="wrap"><div class="crumbs"><button data-go="teachings">Grace teachings</button> › Healing testimonies</div><p class="kicker">“They overcame by the blood of the Lamb and the word of their testimony” · Revelation 12:11</p><h1>🙌 Healing testimonies</h1>
      <p class="lead">Our own Just One More healing testimonies, and stories of healing shared through Andrew Wommack Ministries. God wants you well, and what He has done for others He has already provided for you through Jesus.</p>
      <div class="tngrid">${TESTI.map(x => `<button class="tncard" data-go="stories-${x.id}"><span class="kicker">${esc(x.kind)} · ${esc(x.when)}</span><b>${x.video ? '▶ ' : ''}${esc(x.title)}</b><span>${esc(x.sum.slice(0, 140))}…</span></button>`).join('')}</div>
      <div class="linkrow" style="margin-top:16px"><button class="btn" data-go="notes-healing">📝 Teaching notes: God wants you well</button><a class="btn ghost" href="https://www.awmi.net/" target="_blank" rel="noopener">awmi.net ↗</a><button class="btn ghost" data-go="testimonies">Share your own testimony</button></div>
      <p class="small muted" style="margin-top:16px">${esc(window.JOM_TESTIMONY_NOTE || '')}</p></div></section>`;
    return; }
  document.title = `${t.title} — healing testimonies — Just One More Lord`; const i = TESTI.indexOf(t), nx = TESTI[(i + 1) % TESTI.length];
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><div class="crumbs"><button data-go="teachings">Grace teachings</button> › <button data-go="stories">Healing testimonies</button> › ${esc(t.title)}</div>
    <p class="kicker">${esc(t.kind)} · ${esc(t.when)}</p><h1>${esc(t.title)}</h1><p class="small muted">${esc(t.who)}</p><p class="lead">${esc(t.sum)}</p>
    ${t.video ? `<div class="panel" style="padding:0;overflow:hidden"><video src="${esc(t.video)}" poster="${esc(t.poster || '')}" controls playsinline preload="metadata" style="display:block;width:100%;height:auto;background:#000"></video></div>` : ''}
    <div class="panel"><h2>Scriptures behind it</h2><p class="small muted">Tap to read each one.</p>${vchips(t.vs)}</div>
    ${t.src.length ? `<div class="panel"><h2>Hear it first-hand</h2><div class="linkrow">${t.src.map(([l, u]) => `<a class="btn ghost sm" href="${esc(u)}" target="_blank" rel="noopener">${esc(l)} ↗</a>`).join('')}</div></div>` : ''}
    <div class="linkrow"><button class="btn ghost" id="tssh">${ICON.share} Share</button><button class="btn ghost sm" data-go="stories-${nx.id}">Next: ${esc(nx.title)} →</button></div>
    <p class="small muted" style="margin-top:14px">${esc(window.JOM_TESTIMONY_NOTE || '')}</p></div></section>`;
  $('#tssh').onclick = () => shareIt(testiShare(t));
}
/* featured video pop-up: shows on opening the app until FEATURED.until; once someone closes it, it stays closed for them.
   The video stays saved under Healing testimonies afterwards. To feature a new one, change the id and the date. */
const testiShare = t => ({ title: t.title, text: t.video ? `🙌 Watch "${t.title}" on Just One More Lord, a free grace-based Bible app. Jesus still heals!` : `${t.title}\n\n${t.sum}`, hash: 'stories-' + t.id });
const FEATURED = { id: 'jom-healing-1', until: '2026-12-05T23:59:59+02:00' };
/* featured gallery photo pop-up: same rules as the video (shows on opening until the date, or until closed). To feature another, change f and until. */
const FEATURED_PHOTO = { f: 'baptism-mike', until: '2026-12-07T16:46:00+02:00' };
function featuredPhotoPopup() {
  const p = LOVE.photos.find(x => x.f === FEATURED_PHOTO.f), key = 'jom:featp:' + FEATURED_PHOTO.f;
  if (!p || Date.now() > Date.parse(FEATURED_PHOTO.until) || dlg.open || document.documentElement.classList.contains('gated') || document.documentElement.classList.contains('embed') || document.body.classList.contains('chatmode')) return false;
  try { if (localStorage.getItem(key)) return false; } catch {}
  const b = openDlg(`<p class="kicker">🙌 New · Raised to life</p><h2>${esc(p.c)}</h2>
    <figure class="phbig" style="margin:10px 0"><img src="${cimg(p.f)}" alt="${esc(p.c)}" width="1100" height="825" style="display:block;width:100%;height:auto;border-radius:12px"></figure>
    <p class="small muted">Buried with Christ, raised to walk in newness of life (Romans 6:4). Welcome home, brother!</p><div class="linkrow"><button class="btn ghost sm" data-go="gallery">Open the gallery</button><button class="btn ghost sm" id="featsh">${ICON.share} Share</button><button class="btn sm" id="featx">Close</button></div>`, p.c);
  dlg.addEventListener('close', () => { try { localStorage.setItem(key, '1'); } catch {} }, { once: true });
  $('#featx', b).onclick = () => dlg.close();
  $('#featsh', b).onclick = () => shareIt({ title: p.c, text: `🙌 ${p.c}. Another life raised to life in Jesus! See the photos on Just One More Lord, a free grace-based Bible app.`, hash: 'gallery' });
  $$('[data-go]', b).forEach(x => x.addEventListener('click', () => { if (dlg.open) dlg.close(); }));
  return true;
}
function featuredPopup() {
  if (featuredPhotoPopup()) return;
  const t = TESTI.find(x => x.id === FEATURED.id), key = 'jom:featx:' + FEATURED.id;
  if (!t || !t.video || Date.now() > Date.parse(FEATURED.until) || dlg.open || document.documentElement.classList.contains('gated') || document.documentElement.classList.contains('embed') || document.body.classList.contains('chatmode')) return;
  try { if (localStorage.getItem(key)) return; } catch {}
  const b = openDlg(`<p class="kicker">🙌 New · Healing testimony</p><h2>${esc(t.title)}</h2>
    <video src="${esc(t.video)}" poster="${esc(t.poster || '')}" controls playsinline preload="metadata" style="display:block;width:100%;height:auto;border-radius:12px;background:#000;margin:10px 0"></video>
    <p class="small muted">${esc(t.sum)}</p><div class="linkrow"><button class="btn ghost sm" data-go="stories-${t.id}">Open in Healing testimonies</button><button class="btn ghost sm" id="featsh">${ICON.share} Share</button><button class="btn sm" id="featx">Close</button></div>`, t.title);
  dlg.addEventListener('close', () => { try { localStorage.setItem(key, '1'); } catch {} dlgBody.querySelector('video')?.pause(); }, { once: true });
  $('#featx', b).onclick = () => dlg.close();
  $('#featsh', b).onclick = () => shareIt(testiShare(t));
  $$('[data-go]', b).forEach(x => x.addEventListener('click', () => { if (dlg.open) dlg.close(); }));
}
/* ---------- milestones (prayed to receive Jesus / the Holy Spirit) ---------- */
function markMilestone(k) { if (!MY.milestones || typeof MY.milestones !== 'object') MY.milestones = {}; if (!MY.milestones[k]) MY.milestones[k] = Date.now(); MY.days[today()] = (MY.days[today()] || 0) + 1; saveMy(); }
const refChips = refs => vchips(refs.flatMap(r => String(r).split(/;\s*/)));
const backTop = '<p class="small muted"><button class="inl" data-totop>Back to top ↑</button></p>';
function wireJumps() { $$('[data-jump]').forEach(a => a.onclick = e => { e.preventDefault(); const t = $('#' + a.dataset.jump); if (t) { if (t.tagName === 'DETAILS') t.open = true; t.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }); $$('[data-totop]').forEach(b => b.onclick = () => window.scrollTo({ top: 0, behavior: 'smooth' })); }

/* ---------- who you are in Christ: the new-creation breakdown ---------- */
const NEWC = window.JOM_NEWCREATION || { parts: [], swap: [], identity: [], renew: [], faq: [], declare: [] };
function viewIdentity() {
  setNav('gospel'); document.title = 'Who you are in Christ — your new creation identity — Just One More Lord';
  const t = GOSPEL.identity.length ? GOSPEL.identity[dayIndex() % GOSPEL.identity.length] : null;
  const toc = [['nc-parts', 'Spirit, soul and body'], ['nc-swap', 'The old you and the new you'], ['nc-id', 'Who you are now: 12 truths'], ['nc-renew', 'How to live from it'], ['nc-faq', 'Honest questions'], ['nc-declare', 'Speak it over yourself']];
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">2 Corinthians 5:17 · your new creation identity</p><h1>Who you are in <span class="neon-txt">Christ</span></h1>
    <p class="lead">${esc(NEWC.intro || 'This is what God says is already true of you in your spirit.')}</p>
    ${t ? `<div class="votdcard"><div><p class="kicker">Today's truth</p><div class="vtext">${esc(t[0])}</div><button class="chip" data-verse="${esc(t[1])}">${esc(t[1])}</button></div>
      <div class="linkrow" style="align-content:center"><button class="btn" id="idsp">▶ Speak today's truths</button><button class="btn ghost" id="idsh">${ICON.share} Share</button></div></div>` : ''}
    <nav class="toc" aria-label="On this page">${toc.map(([id, l], i) => `<a href="#identity" data-jump="${id}">${i + 1}. ${esc(l)}</a>`).join('')}</nav>

    <h2 id="nc-parts" class="nch">1. You are a spirit, you have a soul, you live in a body</h2>
    <p>1 Thessalonians 5:23 names all three parts of you. Knowing which part was made new is the key to understanding your identity.</p>
    <div class="ncparts">
      <svg class="ncdiag" viewBox="0 0 220 220" role="img" aria-label="Three circles: body on the outside, soul in the middle, spirit at the centre">
        <circle cx="110" cy="110" r="104" class="nc-b"/><circle cx="110" cy="110" r="70" class="nc-s"/><circle cx="110" cy="110" r="36" class="nc-sp"/>
        <text x="110" y="28" text-anchor="middle">BODY</text><text x="110" y="62" text-anchor="middle">SOUL</text><text x="110" y="106" text-anchor="middle" class="nc-spt">SPIRIT</text><text x="110" y="122" text-anchor="middle" class="nc-spt small">made new</text></svg>
      <div class="ncpcards">${NEWC.parts.map(([h, p, r], i) => `<article class="panel ncp ncp${i}"><h3>${esc(h)}</h3><p>${esc(p)}</p>${refChips(r)}</article>`).join('')}</div></div>

    <h2 id="nc-swap" class="nch">2. The old you and the new you</h2>
    <p>Everything you were in Adam, Jesus exchanged for everything he is. This is the great exchange of the cross.</p>
    <div class="ncswap" role="table" aria-label="In Adam compared with in Christ"><div class="ncrow nchead" role="row"><span role="columnheader">In Adam, I was</span><span role="columnheader">In Christ, I am</span></div>
      ${NEWC.swap.map(([a, b, r]) => `<div class="ncrow" role="row"><span role="cell" class="ncold">${esc(a)}</span><span role="cell" class="ncnew"><b>${esc(b)}</b>${refChips([r])}</span></div>`).join('')}</div>

    <h2 id="nc-id" class="nch">3. Who you are now: 12 truths</h2>
    <p>Tap each one to open it. Each has an explanation, five "I am" statements with the verse behind them, and a button to hear them spoken over you.</p>
    <div class="ncids">${NEWC.identity.map(x => `<details class="ncid" id="nc-${x.id}"><summary><span class="ncic" aria-hidden="true">${x.icon}</span><span><b>${esc(x.t)}</b><span class="small muted">${esc(x.sum)}</span></span></summary>
      <div class="ncbody"><p>${esc(x.text)}</p><ul class="ncam">${x.i.map(([s, r]) => `<li><span>${esc(s)}</span><button class="chip" data-verse="${esc(r)}">${esc(r)}</button></li>`).join('')}</ul>
      <div class="linkrow"><button class="btn sm" data-ncsp="${x.id}">▶ Speak these over me</button><button class="btn ghost sm" data-ncsh="${x.id}">${ICON.share} Share</button></div></div></details>`).join('')}</div>

    <h2 id="nc-renew" class="nch">4. How to live from who you already are</h2>
    <p>You do not become new by trying harder. You already are new in your spirit. The Christian life is renewing your mind to that truth so it shows up in how you think, feel and live (Romans 12:2).</p>
    <ol class="ncsteps">${NEWC.renew.map(([h, p, r]) => `<li><h3>${esc(h)}</h3><p>${esc(p)}</p>${refChips(r)}</li>`).join('')}</ol>

    <h2 id="nc-faq" class="nch">5. Honest questions</h2>
    ${NEWC.faq.map(([q, a, r]) => `<details class="ncfaq"><summary>${esc(q)}</summary><p>${esc(a)}</p>${refChips(r)}</details>`).join('')}

    <h2 id="nc-declare" class="nch">6. Speak it over yourself</h2>
    <p>Faith comes by hearing (Romans 10:17). Read these out loud every morning, or press play and listen.</p>
    <div class="panel prayerbox"><ol class="ncdecl">${NEWC.declare.map(d => `<li>${esc(d)}</li>`).join('')}</ol>
      <div class="linkrow"><button class="btn" id="ncdsp">▶ Speak them over me</button><button class="btn ghost" id="ncdsh">${ICON.share} Share</button><button class="btn ghost" data-go="memory">Learn them by heart</button></div></div>

    ${GOSPEL.identity.length ? `<details class="ncfaq"><summary>More "in Christ" statements (${GOSPEL.identity.length})</summary><ol class="idlist">${GOSPEL.identity.map(([s, r]) => `<li><span>${esc(s)}</span> <button class="chip" data-verse="${esc(r)}">${esc(r)}</button></li>`).join('')}</ol></details>` : ''}
    <div class="panel" style="margin-top:22px"><h2>Not sure you are in Christ yet?</h2><p>All of this becomes true of you the moment you receive Jesus. It is simple, and it is a gift.</p><div class="linkrow"><button class="btn" data-go="receive">Receive Jesus</button><button class="btn ghost" data-go="receive-spirit">Receive the Holy Spirit</button><button class="btn ghost" data-go="notes">Teaching notes on identity</button></div></div>
    ${backTop}
    <p class="small muted">Written for this app in the spirit of the finished-work grace teaching of Andrew Wommack, Dan Mohler and Richard Olivier; it is not their own wording. Test everything with Scripture (Acts 17:11).</p></div></section>`;
  wireJumps();
  if (t) { $('#idsp').onclick = e => speakList(GOSPEL.identity.map(([s, r]) => `${s}. ${r}`), e.target); $('#idsh').onclick = () => shareIt({ title: 'Who I am in Christ', text: GOSPEL.identity.map(([s, r]) => `• ${s} (${r})`).join('\n'), hash: 'identity' }); }
  $$('[data-ncsp]').forEach(b => b.onclick = () => { const x = NEWC.identity.find(y => y.id === b.dataset.ncsp); speakList(x.i.map(([s]) => s), b); });
  $$('[data-ncsh]').forEach(b => b.onclick = () => { const x = NEWC.identity.find(y => y.id === b.dataset.ncsh); shareIt({ title: `In Christ I am ${x.t.toLowerCase()}`, text: `${x.t}\n` + x.i.map(([s, r]) => `• ${s} (${r})`).join('\n'), hash: 'identity' }); });
  $('#ncdsp').onclick = e => speakList(NEWC.declare, e.target);
  $('#ncdsh').onclick = () => shareIt({ title: 'Who I am in Christ', text: NEWC.declare.map(d => '• ' + d).join('\n'), hash: 'identity' });
}

/* ---------- receive Jesus / receive the Holy Spirit ---------- */
const RCV = window.JOM_RECEIVE || null;
function viewReceive(which) {
  setNav('gospel'); if (!RCV) { viewNotFound(); return; }
  const sp = which === 'spirit', R = sp ? RCV.spirit : RCV.jesus, key = sp ? 'spirit' : 'jesus', done = MY.milestones?.[key];
  document.title = (sp ? 'Receive the Holy Spirit' : 'Receive Jesus') + ' — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><div class="seg rcvtabs" role="tablist"><button role="tab" data-go="receive" aria-selected="${!sp}" aria-pressed="${!sp}">Receive Jesus</button><button role="tab" data-go="receive-spirit" aria-selected="${sp}" aria-pressed="${sp}">Receive the Holy Spirit</button></div>
    <p class="kicker">${sp ? 'Luke 11:13 · Acts 2:38-39' : 'Romans 10:9-10 · John 1:12'}</p><h1>${sp ? 'Receive the <span class="neon-txt">Holy Spirit</span>' : 'Receive <span class="neon-txt">Jesus</span>'}</h1>
    <p class="lead">${esc(R.lead)}</p>
    <ol class="ncsteps">${R.steps.map(([h, p, r]) => `<li><h3>${esc(h)}</h3><p>${esc(p)}</p>${refChips(r)}</li>`).join('')}</ol>
    <div class="panel prayerbox rcvprayer"><p class="kicker">Pray this out loud, from your heart</p><h2>${sp ? 'A prayer to receive the Holy Spirit' : 'A prayer to receive Jesus'}</h2><p class="rcvp"><i>${esc(R.prayer)}</i></p>
      <div class="linkrow"><button class="btn" id="rcvdone" ${done ? 'disabled' : ''}>${done ? '🎉 ' + (sp ? 'You asked and received' : 'Welcome to the family') : 'I prayed this prayer'}</button><button class="btn ghost" id="rcvsp">▶ Pray it with me</button></div>
      <div id="rcvafter" ${done ? '' : 'hidden'}><h2 style="margin-top:18px">${sp ? 'What now?' : 'What just happened'}</h2>${R.after.map(([h, p, r]) => `<div class="truth"><h3>${esc(h)}</h3><p>${esc(p)}</p>${refChips(r)}</div>`).join('')}</div></div>
    ${!sp ? `<div class="panel"><h2>Next: receive the Holy Spirit</h2><p>Jesus has more for you: the Holy Spirit's power to live this new life.</p><button class="btn" data-go="receive-spirit">Receive the Holy Spirit →</button></div>` : ''}
    <h2 class="nch">Your next steps</h2><div class="tiles">${RCV.next.map(([ic, h, d, go]) => `<button class="tile" data-go="${go}"><b>${ic} ${esc(h)}</b><span>${esc(d)}</span></button>`).join('')}</div>
    <h2 class="nch">Questions people ask</h2>${RCV.faq.map(([q, a, r]) => `<details class="ncfaq"><summary>${esc(q)}</summary><p>${esc(a)}</p>${refChips(r)}</details>`).join('')}
    <div class="panel" style="margin-top:20px"><h2>Free resources</h2><div class="rlist">${[['Andrew Wommack · free salvation and Holy Spirit booklets', 'https://www.awmi.net/reading/teaching-articles/'], ['Richard Olivier · Harvest Church', 'https://www.youtube.com/@harvestchurchza/videos']].map(([l, u]) => `<a class="ritem" href="${u}" target="_blank" rel="noopener"><div><b>${esc(l)}</b><span>Free</span></div><span class="tag">Open ↗</span></a>`).join('')}</div></div>
    <p class="small muted">If you prayed today, tell someone, and if you'd like, share it on the <button class="inl" data-go="testimonies">testimonies</button> page. Written for this app in our own words; test everything with Scripture (Acts 17:11).</p></div></section>`;
  $('#rcvdone').onclick = e => { markMilestone(key); e.target.disabled = true; e.target.textContent = sp ? '🎉 You asked and received' : '🎉 Welcome to the family'; $('#rcvafter').hidden = false; $('#rcvafter').scrollIntoView({ behavior: 'smooth', block: 'start' });
    toast(sp ? 'Your Father has given you the Holy Spirit (Luke 11:13). Now thank him and speak!' : 'Welcome to the family of God! Heaven is rejoicing (Luke 15:7).'); };
  $('#rcvsp').onclick = e => speakList([R.prayer], e.target);
}

/* ---------- the miracles of Jesus on the map ---------- */
const MIR = window.JOM_MIRACLES || [], MKIND = window.JOM_MIRACLE_KINDS || {};
const mirPos = m => m.at ? { lat: m.at[0], lon: m.at[1] } : byId[m.p] ? { lat: byId[m.p].lat, lon: byId[m.p].lon } : null;
async function viewMiracles(id) {
  setNav('journeys'); const m = MIR.find(x => x.id === id);
  if (m) {
    document.title = `${m.t} — the miracles of Jesus — Just One More Lord`; const i = MIR.indexOf(m), nx = MIR[(i + 1) % MIR.length], pv = MIR[(i - 1 + MIR.length) % MIR.length], pos = mirPos(m), [kl, kc] = MKIND[m.k] || ['', ''];
    main.innerHTML = `<section class="band"><div class="wrap quizwrap"><div class="crumbs"><button data-go="miracles">Miracles of Jesus</button> › ${esc(m.t)}</div>
      <p class="kicker"><span class="mirdot" style="background:${kc}"></span>${esc(kl)} · miracle ${i + 1} of ${MIR.length}</p><h1>${esc(m.t)}</h1><p class="small muted">📍 ${esc(m.w)}</p>
      <p class="lead">${esc(m.s)}</p><div class="panel prayerbox"><p class="kicker">The Father's heart</p><p>${esc(m.g)}</p></div>
      <div class="panel"><h2>Read it</h2><p class="small muted">Tap to read each account.</p>${vchips(m.r)}</div>
      ${pos ? `<div class="mapbox" id="mirmap1" style="height:300px;margin-top:16px"></div>` : ''}
      <div class="linkrow" style="margin-top:14px">${m.p && byId[m.p] ? `<button class="btn ghost sm" data-go="place-${m.p}">Explore ${esc(byId[m.p].n)} today →</button>` : ''}<button class="btn ghost sm" id="mirsh">${ICON.share} Share</button><button class="btn ghost sm" data-go="healing">Healing scriptures</button></div>
      <div class="linkrow"><button class="btn ghost sm" data-go="miracles-${pv.id}">← ${esc(pv.t)}</button><button class="btn ghost sm" data-go="miracles-${nx.id}">${esc(nx.t)} →</button></div></div></section>`;
    $('#mirsh').onclick = () => shareIt({ title: m.t, text: `${m.t} (${m.r[0]})\n\n${m.s}\n\n${m.g}`, hash: 'miracles-' + m.id });
    if (pos) await makeMap($('#mirmap1'), { markers: [{ ...pos, label: m.w, sub: m.t, kind: 'main', size: 18, go: m.p && byId[m.p] ? 'place-' + m.p : '' }], maxZoom: 10 });
    return;
  }
  document.title = 'The miracles of Jesus on the map — Just One More Lord';
  const counts = Object.fromEntries(Object.keys(MKIND).map(k => [k, MIR.filter(x => x.k === k).length]));
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">Acts 10:38 · he went about doing good and healing all</p><h1>The miracles of <span class="neon-txt">Jesus</span></h1>
    <p class="lead">${MIR.length} miracles from the Gospels, pinned to where they happened. Every one shows the Father's heart: Jesus never refused anyone who came to him for healing, and he never made anyone sick.</p></div></div>
    <div class="chips" id="mirf" role="group" aria-label="Filter miracles"><button class="chip" data-k="" aria-pressed="true">All ${MIR.length}</button>${Object.entries(MKIND).map(([k, [l, c]]) => `<button class="chip" data-k="${k}" aria-pressed="false"><span class="mirdot" style="background:${c}"></span>${esc(l)} ${counts[k]}</button>`).join('')}</div>
    <div class="mapbox tall" id="mirmap" style="margin-top:14px"></div><p class="small muted">Numbers show how many miracles happened at each place. Where the Gospels name only a region, the pin is approximate. Tap a pin to see its miracles.</p>
    <div class="mirlist" id="mirlist"></div></div></section>`;
  let kind = '', place = '';
  const draw = () => {
    const L = MIR.filter(x => (!kind || x.k === kind) && (!place || (x.p || x.id) === place));
    $('#mirlist').innerHTML = (place ? `<p class="notice">Showing miracles at ${esc(byId[place]?.n || 'this place')} · <button class="inl" id="mirclr">show all</button></p>` : '') + L.map(x => { const [kl, kc] = MKIND[x.k] || ['', '']; return `<button class="ritem mirit" data-go="miracles-${x.id}" style="--kc:${kc}"><div><b>${esc(x.t)}</b><span>${esc(x.w)} · ${esc(x.r[0])}</span></div><span class="tag">${esc(kl)}</span></button>`; }).join('');
    $('#mirclr') && ($('#mirclr').onclick = () => { place = ''; draw(); });
  };
  $$('#mirf [data-k]').forEach(b => b.onclick = () => { kind = b.dataset.k; $$('#mirf [data-k]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); draw(); });
  draw();
  const groups = {}; for (const x of MIR) { const pos = mirPos(x); if (!pos) continue; const g = x.p || x.id; (groups[g] ||= { ...pos, list: [], g }).list.push(x); }
  await makeMap($('#mirmap'), { markers: Object.values(groups).map(g => ({ lat: g.lat, lon: g.lon, label: byId[g.g]?.n || g.list[0].w, sub: g.list.map(x => x.t).join(' · '), kind: 'stop', num: g.list.length, size: g.list.length > 1 ? 24 : 18,
    onClick: () => { place = g.g; kind = ''; $$('#mirf [data-k]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.k === ''))); draw(); } })), maxZoom: 9 });
}

/* ---------- the parables of Jesus ---------- */
const PARA = window.JOM_PARABLES || [];
function viewParables(id) {
  setNav('gospel'); const p = PARA.find(x => x.id === id);
  if (p) {
    document.title = `${p.t} — the parables of Jesus — Just One More Lord`; const i = PARA.indexOf(p), nx = PARA[(i + 1) % PARA.length], pv = PARA[(i - 1 + PARA.length) % PARA.length];
    main.innerHTML = `<section class="band"><div class="wrap quizwrap"><div class="crumbs"><button data-go="parables">Parables of Jesus</button> › ${esc(p.t)}</div>
      <p class="kicker">${esc(p.tp)} · parable ${i + 1} of ${PARA.length}</p><h1>${esc(p.t)}</h1>
      <h2 class="nch">The story</h2><p class="lead">${esc(p.s)}</p>
      <div class="panel prayerbox"><p class="kicker">Through the lens of grace</p><p>${esc(p.m)}</p></div>
      <div class="panel"><h2>Think about it</h2><p><i>${esc(p.q)}</i></p><div class="linkrow"><button class="btn ghost sm" data-go="journal-${encodeURIComponent(p.r[0])}">Write in my journal</button></div></div>
      <div class="panel"><h2>Read it</h2>${vchips(p.r)}</div>
      <div class="linkrow" style="margin-top:14px"><button class="btn ghost sm" id="parsp">▶ Listen</button><button class="btn ghost sm" id="parsh">${ICON.share} Share</button></div>
      <div class="linkrow"><button class="btn ghost sm" data-go="parables-${pv.id}">← ${esc(pv.t)}</button><button class="btn ghost sm" data-go="parables-${nx.id}">${esc(nx.t)} →</button></div></div></section>`;
    $('#parsp').onclick = e => speakList([p.t, p.s, p.m], e.target);
    $('#parsh').onclick = () => shareIt({ title: p.t, text: `${p.t} (${p.r[0]})\n\n${p.m}`, hash: 'parables-' + p.id });
    return;
  }
  document.title = 'The parables of Jesus — Just One More Lord'; const tps = [...new Set(PARA.map(x => x.tp))];
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">Mark 4:34 · he explained everything to his disciples</p><h1>The parables of <span class="neon-txt">Jesus</span></h1>
    <p class="lead">${PARA.length} stories Jesus told, each explained through the finished work and the love of the Father, with a question to think about.</p></div></div>
    <div class="chips" id="parf" role="group" aria-label="Filter by theme"><button class="chip" data-tp="" aria-pressed="true">All</button>${tps.map(t => `<button class="chip" data-tp="${esc(t)}" aria-pressed="false">${esc(t)}</button>`).join('')}</div>
    <div class="gcards" id="parlist"></div></div></section>`;
  const draw = tp => { $('#parlist').innerHTML = PARA.filter(x => !tp || x.tp === tp).map(x => `<button class="gcard" data-go="parables-${x.id}"><span class="kicker">${esc(x.tp)} · ${esc(x.r[0])}</span><b>${esc(x.t)}</b><span>${esc(x.m.split(/(?<=[.!?])\s/)[0])}</span></button>`).join(''); };
  $$('#parf [data-tp]').forEach(b => b.onclick = () => { $$('#parf [data-tp]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); draw(b.dataset.tp); });
  draw('');
}

/* ---------- the names of God ---------- */
const GNAMES = window.JOM_NAMES || [];
const NGROUP = { god: 'The names of God', jesus: 'The names of Jesus', spirit: 'The Holy Spirit' };
function viewNames(id) {
  setNav('concordance'); const n = GNAMES.find(x => x.id === id);
  if (n) {
    document.title = `${n.n} — the names of God — Just One More Lord`; const i = GNAMES.indexOf(n), nx = GNAMES[(i + 1) % GNAMES.length];
    main.innerHTML = `<section class="band"><div class="wrap quizwrap"><div class="crumbs"><button data-go="names">Names of God</button> › ${esc(n.n)}</div>
      <p class="kicker">${esc(NGROUP[n.g])}</p><h1>${esc(n.n)}</h1><p class="gname" lang="${n.s[0][0] === 'H' ? 'he' : 'el'}">${esc(n.o)}</p><p class="small muted">${esc(n.tr)}</p>
      <p class="lead"><b>${esc(n.m)}</b></p><div class="panel prayerbox"><p>${esc(n.x)}</p></div>
      <div class="panel"><h2>The original words</h2><p class="small muted">Open each Strong's number to see its definition and every verse where it appears.</p><div class="chips">${n.s.map(s => `<button class="chip" data-go="strong-${s}">${s}</button>`).join('')}</div></div>
      <div class="panel"><h2>Read it</h2>${vchips(n.r)}</div>
      <div class="linkrow" style="margin-top:14px"><button class="btn ghost sm" id="gnsh">${ICON.share} Share</button><button class="btn ghost sm" data-go="names-${nx.id}">Next: ${esc(nx.n)} →</button></div></div></section>`;
    $('#gnsh').onclick = () => shareIt({ title: n.n, text: `${n.n} (${n.o}): ${n.m}\n\n${n.x}`, hash: 'names-' + n.id });
    return;
  }
  document.title = 'The names of God — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap"><div class="sh"><div><p class="kicker">Proverbs 18:10 · the name of the LORD is a strong tower</p><h1>The names of <span class="neon-txt">God</span></h1>
    <p class="lead">In the Bible a name reveals character. Each name below shows something of who God is for you, with the original Hebrew or Greek and a link into the Strong's concordance.</p></div></div>
    ${Object.entries(NGROUP).map(([g, l]) => `<h2 class="nch">${esc(l)}</h2><div class="gcards">${GNAMES.filter(x => x.g === g).map(x => `<button class="gcard" data-go="names-${x.id}"><span class="gname sm" lang="${x.s[0][0] === 'H' ? 'he' : 'el'}">${esc(x.o)}</span><b>${esc(x.n)}</b><span>${esc(x.m)}</span></button>`).join('')}</div>`).join('')}
  </div></section>`;
}

/* ---------- Bible money, weights and measures today ---------- */
const MEAS = window.JOM_MEASURES || null;
function viewMeasures() {
  setNav('study'); if (!MEAS) { viewNotFound(); return; } document.title = 'Bible money, weights and measures today — Just One More Lord';
  let wage = +(localStorage.getItem('jom:wage') || MEAS.wage) || MEAS.wage;
  const R = v => v >= 1e9 ? 'R' + (v / 1e9).toLocaleString('en-ZA', { maximumFractionDigits: 1 }) + ' billion' : v >= 1e6 ? 'R' + (v / 1e6).toLocaleString('en-ZA', { maximumFractionDigits: 1 }) + ' million' : 'R' + v.toLocaleString('en-ZA', { minimumFractionDigits: v < 100 ? 2 : 0, maximumFractionDigits: v < 100 ? 2 : 0 });
  const days = d => d < 1 / 8 ? `${Math.round(d * 480)} minutes' work` : d < 1 ? `${+(d * 8).toFixed(1)} hours' work` : d === 1 ? `1 day's wages` : d < 30 ? `${+d.toFixed(1)} days' wages` : d < 365 ? `about ${Math.round(d / 26)} months' wages` : `about ${(d / 312 > 1000 ? Math.round(d / 312 / 1000) * 1000 : Math.round(d / 312)).toLocaleString('en-ZA')} years' wages`;
  const metric = (v, u) => u === 'm' ? (v < 1 ? `${+(v * 100).toFixed(1)} cm` : v < 1000 ? `${+v.toFixed(2)} m` : `${+(v / 1000).toFixed(2)} km`) : u === 'kg' ? (v < 1 ? `${+(v * 1000).toFixed(2)} g` : `${+v.toFixed(1)} kg`) : `${+v.toFixed(2)} litres`;
  const imp = (v, u) => u === 'm' ? (v < 1 ? `${+(v * 39.37).toFixed(1)} in` : v < 1000 ? `${+(v * 3.281).toFixed(1)} ft` : `${+(v / 1609.34).toFixed(2)} miles`) : u === 'kg' ? (v < 0.5 ? `${+(v * 35.274).toFixed(2)} oz` : `${+(v * 2.2046).toFixed(1)} lb`) : `${+(v * 0.2642).toFixed(2)} US gal`;
  const unitRows = list => list.map(x => `<div class="msrow"><div><b>${esc(x.n)}</b> ${x.s ? `<button class="chip sm" data-go="strong-${x.s}">${x.s}</button>` : ''}<p class="small">${esc(x.w)}</p>${vchips(x.r)}</div><div class="msval"><b>${metric(x.v, x.u)}</b><span class="small muted">${imp(x.v, x.u)}</span></div></div>`).join('');
  const all = [...MEAS.length, ...MEAS.weight, ...MEAS.volume];
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">Luke 10:35 · two denarii for the inn</p><h1>Bible money, weights &amp; <span class="neon-txt">measures</span> today</h1>
    <p class="lead">What was a denarius worth? How big was a cubit? Here is every unit in the Bible in today's terms, with money shown in rand.</p>
    <nav class="toc" aria-label="On this page"><a href="#measures" data-jump="ms-money">1. Money in rand</a><a href="#measures" data-jump="ms-stories">2. Famous amounts</a><a href="#measures" data-jump="ms-conv">3. Quick converter</a><a href="#measures" data-jump="ms-len">4. Length and distance</a><a href="#measures" data-jump="ms-wt">5. Weight</a><a href="#measures" data-jump="ms-vol">6. Volume</a><a href="#measures" data-jump="ms-fam">7. Famous sizes</a></nav>
    <h2 class="nch" id="ms-money">1. Money in rand</h2>
    <p>A denarius was a day's pay for a labourer (Matthew 20:2), so the fairest way to understand Bible money is in days' wages. Change the daily wage to match your own if you like.</p>
    <div class="panel"><label for="mswage"><b>One day's wage (R)</b></label><div class="linkrow"><input id="mswage" type="number" min="1" step="0.01" inputmode="decimal" value="${wage}" style="max-width:160px"><button class="btn ghost sm" id="msreset">Reset</button></div><p class="small muted">Default: ${esc(MEAS.wageNote)}</p></div>
    <div id="msmoney"></div>
    <h2 class="nch" id="ms-stories">2. Famous amounts in the Bible</h2><div id="msstories" class="gcards"></div>
    <h2 class="nch" id="ms-conv">3. Quick converter</h2>
    <div class="panel msconv"><div class="linkrow"><input id="msn" type="number" min="0" step="any" value="1" aria-label="How many" style="max-width:110px"><select id="msu" aria-label="Unit">${all.map(x => `<option value="${x.id}">${esc(x.n)}</option>`).join('')}</select></div><p class="msout" id="msout" aria-live="polite"></p></div>
    <h2 class="nch" id="ms-len">4. Length and distance</h2>${unitRows(MEAS.length)}
    <h2 class="nch" id="ms-wt">5. Weight</h2>${unitRows(MEAS.weight)}
    <h2 class="nch" id="ms-vol">6. Volume</h2>${unitRows(MEAS.volume)}
    <h2 class="nch" id="ms-fam">7. Famous sizes</h2><div class="gcards">${MEAS.famous.map(([h, a, d, r]) => `<div class="gcard"><span class="kicker">${esc(a)}</span><b>${esc(h)}</b><span>${esc(d)}</span><button class="chip" data-verse="${esc(r)}">${esc(r)}</button></div>`).join('')}</div>
    ${backTop}<p class="small muted">Ancient units varied by time and place; these are the usual scholarly estimates, rounded. Money values compare buying power through wages, not exchange rates.</p></div></section>`;
  const drawMoney = () => {
    $('#msmoney').innerHTML = MEAS.money.map(x => `<div class="msrow"><div><b>${esc(x.n)}</b> <button class="chip sm" data-go="strong-${x.s}">${x.s}</button><p class="small">${esc(x.w)}</p>${vchips(x.r)}</div><div class="msval"><b>${R(x.d * wage)}</b><span class="small muted">${days(x.d)}</span></div></div>`).join('');
    $('#msstories').innerHTML = MEAS.stories.map(([h, d, t, r]) => `<div class="gcard"><span class="kicker">${d.toLocaleString('en-ZA')} denarii · ${days(d)}</span><b>${esc(h)}: about ${R(d * wage)}</b><span>${esc(t)}</span><button class="chip" data-verse="${esc(r)}">${esc(r)}</button></div>`).join('');
  };
  const conv = () => { const x = all.find(y => y.id === $('#msu').value), n = +$('#msn').value || 0; $('#msout').innerHTML = `${n} × ${esc(x.n)} ≈ <b>${metric(x.v * n, x.u)}</b> <span class="muted">(${imp(x.v * n, x.u)})</span>`; };
  $('#mswage').oninput = e => { const v = +e.target.value; if (v > 0) { wage = v; try { localStorage.setItem('jom:wage', v); } catch {} drawMoney(); } };
  $('#msreset').onclick = () => { wage = MEAS.wage; $('#mswage').value = wage; try { localStorage.removeItem('jom:wage'); } catch {} drawMoney(); };
  $('#msu').value = 'cubit'; $('#msu').onchange = conv; $('#msn').oninput = conv;
  drawMoney(); conv(); wireJumps();
}

/* ---------- "How to use the app": a hands-on tour that lights up the real buttons one at a time.
   Runs once after the welcome, once for existing members, and any time from "How to use the app". ---------- */
const TTAB = (k, g) => [`#tabbar [data-tab="${k}"]`, `header .nav [data-go="${g}"]`];
const TOUR = [
  { sel: ['#homeSearch', '.votdcard'], t: 'Search everything', p: 'Type a verse like John 3:16, a subject like grace, or a teacher. One search finds verses, teachings, topics and Hebrew and Greek words.' },
  { sel: TTAB('read', 'bible'), t: 'Bible', p: 'Read any book and chapter, compare translations and study the original words. Tap Next and we\'ll open John 3 together.', go: 'read-Jhn.3' },
  { sel: ['#rtext .rverse[data-ref$=":16"]', '#rtext .rverse'], t: 'Tap any verse', p: 'Save, highlight or share it. Open “Study this verse” to compare translations, see the Greek or Hebrew, cross references and commentary.' },
  { sel: TTAB('discover', 'discover'), t: 'Discover', p: 'Teachings, series, devotionals and reading plans, by subject, teacher or Scripture.' },
  { sel: TTAB('community', 'community'), t: 'Community', p: 'Share a prayer request, read testimonies, join a group and encourage one another.' },
  { sel: TTAB('profile', 'profile'), t: 'Profile', p: 'Your saved verses, notes, reading progress and settings, all in one place.' },
  { sel: ['.homeallbtn', '.navall'], t: 'Everything else', p: 'Every tool in the app is listed here, with a search. You can also find it at the bottom of Discover.' },
  { sel: [], t: 'You\'re ready!', p: 'Replay this tour any time from Help → How to use the app. You are loved ❤', end: true }
];
function tourTarget(sel) { for (const q of sel) { const el = $(q); if (!el || el.hidden) continue; const r = el.getBoundingClientRect(); if (r.width && r.height && getComputedStyle(el).visibility !== 'hidden') return el; } return null; }
function startTour(i = 0) {
  if (dlg.open) dlg.close(); $('#menuSheet')?.setAttribute('hidden', '');
  let ov = $('#tour'); if (!ov) { ov = document.createElement('div'); ov.id = 'tour'; ov.innerHTML = '<div class="tblock"></div><button class="thole" aria-label="Next"></button><div class="tourcard" role="dialog" aria-modal="true" aria-live="polite"></div>'; document.body.append(ov); }
  const hole = $('.thole', ov), card = $('.tourcard', ov), s = TOUR[i], last = i === TOUR.length - 1;
  const close = () => { ov.remove(); removeEventListener('resize', place); try { localStorage.setItem('jom:tour', '1'); localStorage.setItem('jom:guide', '1'); } catch {} };
  const next = async () => { if (s.end) return close(); if (s.go) { go(s.go); await new Promise(r => setTimeout(r, 900)); } startTour(i + 1); };
  card.innerHTML = `<p class="kicker">${s.end ? 'All done' : `Step ${i + 1} of ${TOUR.length - 1}`}</p><h3>${esc(s.t)}</h3><p>${esc(s.p)}</p>
    <div class="tourfoot">${s.end ? '' : '<button class="btn ghost sm" data-t="skip">Skip tour</button>'}${i && !s.end ? '<button class="btn ghost sm" data-t="back">Back</button>' : ''}<button class="btn sm" data-t="next">${s.end ? 'Start exploring' : 'Next →'}</button></div>`;
  $('[data-t="next"]', card).onclick = next; hole.onclick = next; const sk = $('[data-t="skip"]', card); if (sk) sk.onclick = close;
  const bk = $('[data-t="back"]', card); if (bk) bk.onclick = () => { const p = TOUR[i - 1]; if (p?.go) history.back(); setTimeout(() => startTour(i - 1), p?.go ? 700 : 0); };
  const fab = $('#helpfab'); fab?.classList.remove('away', 'mini');
  let el = tourTarget(s.sel);
  if (el && !/fixed|sticky/.test(getComputedStyle(el).position) && !el.closest('#tabbar, header')) el.scrollIntoView({ block: 'center', behavior: 'auto' });
  function place() { el = el && el.isConnected ? el : tourTarget(s.sel); const vw = innerWidth, vh = innerHeight, cw = Math.min(360, vw - 24);
    card.style.width = cw + 'px';
    if (!el) { hole.style.display = 'none'; ov.classList.add('dim'); card.style.left = (vw - cw) / 2 + 'px'; card.style.top = Math.max(16, (vh - card.offsetHeight) / 2) + 'px'; return; }
    ov.classList.remove('dim'); const r = el.getBoundingClientRect(), pad = 6; hole.style.display = '';
    Object.assign(hole.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: Math.min(r.height, vh * .45) + pad * 2 + 'px' });
    const below = r.bottom + pad + 14, ch = card.offsetHeight, top = below + ch < vh - 8 ? below : Math.max(8, r.top - pad - 14 - ch);
    card.style.top = top + 'px'; card.style.left = Math.min(Math.max(12, r.left + r.width / 2 - cw / 2), vw - cw - 12) + 'px'; }
  requestAnimationFrame(() => requestAnimationFrame(place)); addEventListener('resize', place); $('[data-t="next"]', card).focus({ preventScroll: true });
}
/* ---------- welcome flow: what brings you here, add to Home Screen, the daily verse ---------- */
const INTERESTS = [['healing', '✚', 'Healing'], ['freedom', '⛓', 'Freedom from addiction'], ['forgiven', '🕊', 'Knowing I\'m forgiven'], ['grace', '✝', 'Growing in grace'],
  ['study', '📖', 'Studying the Bible'], ['places', '🗺', 'Bible places & history'], ['pray', '🙏', 'Praying with others'], ['share', '💌', 'Sharing Jesus']];
const FORYOU = { healing: ['healing', 'pray-sick', 'notes-healing'], freedom: ['freedom', 'identity', 'feel'], forgiven: ['hard-verses', 'series', 'love-letter'], grace: ['series', 'grace-minute', 'identity'],
  study: ['plans', 'concordance', 'study'], places: ['explore', 'journeys', 'discoveries'], pray: ['prayer', 'friends', 'groups'], share: ['love', 'gospel-1min', 'share-faith'] };
function featItem(id) { const T = {}; for (const [h, t, d] of appTiles()) T[h] = [h, t, d]; if (T[id]) return T[id]; if (MENU_EXTRA[id]) return [id, ...MENU_EXTRA[id]];
  if (id === 'notes-healing') return [id, 'Healing teaching notes', 'What the teachers say about healing, with the verses.']; return null; }
function forYouHTML() {
  const ints = (MY.interests || []).filter(k => FORYOU[k]); if (!ints.length) return '';
  const ids = [...new Set(ints.flatMap(k => FORYOU[k]))].slice(0, 6); const items = ids.map(featItem).filter(Boolean);
  return `<section class="band foryou"><div class="wrap"><div class="sh"><div><p class="kicker">Picked for you</p><h2>For you</h2></div><button class="btn ghost sm" data-welcome="1">Change</button></div>
    <div class="tiles">${items.map(([h, t, d]) => `<button class="tile" data-go="${h}"><b>${esc(t)}</b><span>${esc(d)}</span></button>`).join('')}</div></div></section>`;
}
async function showWelcome(step = 0) {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone; const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const steps = ['interests', ...(standalone ? [] : ['install']), 'verse']; const k = steps[step], last = step === steps.length - 1; let nm = '';
  try { nm = String((typeof AUTH === 'object' && AUTH.profile?.name) || MY.name || '').trim().split(/\s+/)[0]; } catch {}
  const dots = `<div class="gddots" aria-hidden="true">${steps.map((_, i) => `<span class="${i === step ? 'on' : ''}"></span>`).join('')}</div>`;
  let body = '';
  if (k === 'interests') body = `<p class="kicker">Welcome${nm ? ', ' + esc(nm) : ''} · ${step + 1} of ${steps.length}</p><h2>What brings you here?</h2><p>Tap everything that fits. We'll put the right things on your home screen.</p>
    <div class="wgrid">${INTERESTS.map(([id, ic, l]) => `<button class="wchip" data-int="${id}" aria-pressed="${(MY.interests || []).includes(id)}"><span aria-hidden="true">${ic}</span>${esc(l)}</button>`).join('')}</div>`;
  if (k === 'install') body = `<p class="kicker">${step + 1} of ${steps.length}</p><h2>Put the app on your Home Screen</h2><p>It opens like a normal app, works without data, and lets us send you the verse of the day.</p>
    ${ios ? `<ol class="wsteps"><li>Tap the <b>Share</b> button <span aria-hidden="true">⬆︎</span> at the bottom of Safari.</li><li>Scroll down and tap <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>. Then open the app from your Home Screen.</li></ol>`
      : `<ol class="wsteps"><li>Tap the <b>⋮</b> menu at the top right of Chrome.</li><li>Tap <b>Add to Home screen</b> or <b>Install app</b>.</li><li>Tap <b>Install</b>.</li></ol>`}
    <button class="btn ghost sm" data-go="install">Show me with pictures</button>`;
  if (k === 'verse') { let st = 'unsupported'; try { st = await pushState(); } catch {}
    body = `<p class="kicker">${step + 1} of ${steps.length}</p><h2>A verse every morning</h2><p>Start each day with a word from God's heart. We send the verse of the day at <b>05:30</b> every morning.</p>
    ${st === 'on' ? '<p class="notice">✓ You will get the verse of the day.</p>' : st === 'unsupported' ? `<p class="small muted">${ios && !standalone ? 'On iPhone, notifications work once the app is on your Home Screen. Open it from there and turn them on in Settings.' : 'Notifications are not available on this device, but the verse of the day is always on your home screen.'}</p>` : '<button class="btn" id="wpush">🔔 Yes, send me the verse of the day</button>'}`; }
  openDlg(`<div class="guide welcome">${body}<div class="gdfoot">${dots}<div class="linkrow">${step ? '<button class="btn ghost sm" data-wstep="-1">← Back</button>' : '<button class="btn ghost sm" data-wstep="skip">Skip</button>'}<button class="btn sm" data-wstep="${last ? 'done' : 1}">${last ? 'Start' : 'Next →'}</button></div></div></div>`, 'Welcome');
  $$('[data-int]', dlgBody).forEach(b => b.onclick = () => { const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', String(on)); const set = new Set(MY.interests || []); on ? set.add(b.dataset.int) : set.delete(b.dataset.int); MY.interests = [...set]; saveMy(); });
  const wp = $('#wpush', dlgBody); if (wp) wp.onclick = async () => { wp.disabled = true; try { if (await pushOn()) { await pushHour(); wp.outerHTML = '<p class="notice">✓ You will get the verse of the day.</p>'; } else wp.disabled = false; } catch { wp.disabled = false; toast('Could not turn notifications on here'); } };
  $$('[data-wstep]', dlgBody).forEach(b => b.onclick = () => { const v = b.dataset.wstep;
    if (v === 'skip' || v === 'done') { try { localStorage.setItem('jom:welcome', '1'); localStorage.setItem('jom:guide', '1'); } catch {} dlg.close(); if ((location.hash.slice(1) || 'home') === 'home') render(); setTimeout(() => startTour(0), 600); return; }
    showWelcome(step + +v); });
}
function maybeGuide() { let seen = true, wel = true; try { seen = !!localStorage.getItem('jom:tour'); wel = !!localStorage.getItem('jom:welcome'); } catch {} const off = document.documentElement.classList.contains('embed') || document.documentElement.classList.contains('gated') || window.top !== window || navigator.webdriver; if (off) return;
  if (!wel) { setTimeout(() => { if ((location.hash.slice(1) || 'home') === 'home' && !dlg.open) showWelcome(0); }, 900); return; }
  if (!seen) setTimeout(() => { if ((location.hash.slice(1) || 'home') === 'home' && !dlg.open && !$('#tour')) startTour(0); }, 1500); }

/* ---------- QR codes (byte mode, error correction M, versions 1-10), no library needed ---------- */
const QR = (() => {
  const T = [null, [10, [[1, 16]]], [16, [[1, 28]]], [26, [[1, 44]]], [18, [[2, 32]]], [24, [[2, 43]]], [16, [[4, 27]]], [18, [[4, 31]]], [22, [[2, 38], [2, 39]]], [22, [[3, 36], [2, 37]]], [26, [[4, 43], [1, 44]]]];
  const AL = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  const mul = (x, y) => { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; } return z & 255; };
  const divisor = d => { const r = new Array(d).fill(0); r[d - 1] = 1; let root = 1; for (let i = 0; i < d; i++) { for (let j = 0; j < d; j++) { r[j] = mul(r[j], root); if (j + 1 < d) r[j] ^= r[j + 1]; } root = mul(root, 2); } return r; };
  const rem = (data, dv) => { const r = new Array(dv.length).fill(0); for (const b of data) { const f = b ^ r.shift(); r.push(0); dv.forEach((c, i) => { r[i] ^= mul(c, f); }); } return r; };
  function make(text) {
    const bytes = [...new TextEncoder().encode(text)]; let ver = 0, cap = 0;
    for (let v = 1; v <= 10; v++) { cap = T[v][1].reduce((a, [n, k]) => a + n * k, 0); if (4 + (v < 10 ? 8 : 16) + bytes.length * 8 <= cap * 8) { ver = v; break; } }
    if (!ver) throw new Error('Text too long for a QR code');
    const bits = []; const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    put(4, 4); put(bytes.length, ver < 10 ? 8 : 16); bytes.forEach(b => put(b, 8));
    put(0, Math.min(4, cap * 8 - bits.length)); while (bits.length % 8) bits.push(0);
    const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
    for (let p = 0xEC; data.length < cap; p ^= 0xEC ^ 0x11) data.push(p);
    const [ecn, groups] = T[ver], dv = divisor(ecn), blocks = []; let k = 0;
    for (const [n, len] of groups) for (let i = 0; i < n; i++) { const d = data.slice(k, k + len); k += len; blocks.push([d, rem(d, dv)]); }
    const all = []; const maxD = Math.max(...blocks.map(b => b[0].length));
    for (let i = 0; i < maxD; i++) for (const [d] of blocks) if (i < d.length) all.push(d[i]);
    for (let i = 0; i < ecn; i++) for (const [, e] of blocks) all.push(e[i]);
    const N = ver * 4 + 17, M = [...Array(N)].map(() => new Array(N).fill(false)), F = [...Array(N)].map(() => new Array(N).fill(false));
    const set = (x, y, d) => { M[y][x] = d; F[y][x] = true; };
    for (let i = 0; i < N; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    for (const [cx, cy] of [[3, 3], [N - 4, 3], [3, N - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const x = cx + dx, y = cy + dy; if (x >= 0 && x < N && y >= 0 && y < N) { const dd = Math.max(Math.abs(dx), Math.abs(dy)); set(x, y, dd !== 2 && dd !== 4); } }
    const al = AL[ver]; for (let i = 0; i < al.length; i++) for (let j = 0; j < al.length; j++) { if ((i === 0 && j === 0) || (i === 0 && j === al.length - 1) || (i === al.length - 1 && j === 0)) continue; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(al[i] + dx, al[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1); }
    const fmt = mask => { const d = mask; let r = d; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537); const b = ((d << 10) | r) ^ 0x5412, g = i => ((b >>> i) & 1) === 1;
      for (let i = 0; i <= 5; i++) set(8, i, g(i)); set(8, 7, g(6)); set(8, 8, g(7)); set(7, 8, g(8)); for (let i = 9; i < 15; i++) set(14 - i, 8, g(i));
      for (let i = 0; i < 8; i++) set(N - 1 - i, 8, g(i)); for (let i = 8; i < 15; i++) set(8, N - 15 + i, g(i)); set(8, N - 8, true); };
    fmt(0);
    if (ver >= 7) { let r = ver; for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1F25); const b = (ver << 12) | r; for (let i = 0; i < 18; i++) { const bit = ((b >>> i) & 1) === 1, a = N - 11 + i % 3, c = Math.floor(i / 3); set(a, c, bit); set(c, a, bit); } }
    let i = 0; for (let right = N - 1; right >= 1; right -= 2) { if (right === 6) right = 5; for (let v = 0; v < N; v++) for (let j = 0; j < 2; j++) { const x = right - j, up = ((right + 1) & 2) === 0, y = up ? N - 1 - v : v; if (!F[y][x] && i < all.length * 8) { M[y][x] = ((all[i >>> 3] >>> (7 - (i & 7))) & 1) === 1; i++; } } }
    const MF = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, x => x % 3 === 0, (x, y) => (x + y) % 3 === 0, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => x * y % 2 + x * y % 3 === 0, (x, y) => (x * y % 2 + x * y % 3) % 2 === 0, (x, y) => ((x + y) % 2 + x * y % 3) % 2 === 0];
    const apply = m => { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (!F[y][x] && MF[m](x, y)) M[y][x] = !M[y][x]; };
    const score = () => { let p = 0, dark = 0; for (let y = 0; y < N; y++) { let rx = 1, ry = 1; for (let x = 0; x < N; x++) { if (M[y][x]) dark++;
        if (x) { if (M[y][x] === M[y][x - 1]) { rx++; if (rx === 5) p += 3; else if (rx > 5) p++; } else rx = 1; if (M[x][y] === M[x - 1][y]) { ry++; if (ry === 5) p += 3; else if (ry > 5) p++; } else ry = 1; }
        if (x && y && M[y][x] === M[y][x - 1] && M[y][x] === M[y - 1][x] && M[y][x] === M[y - 1][x - 1]) p += 3; } }
      return p + Math.floor(Math.abs(dark * 20 - N * N * 10) / (N * N)) * 10; };
    let best = 0, bs = Infinity; for (let m = 0; m < 8; m++) { apply(m); fmt(m); const s = score(); if (s < bs) { bs = s; best = m; } apply(m); }
    apply(best); fmt(best); return M;
  }
  function svg(text, { fg = '#000', bg = '#fff', px = 8 } = {}) { const M = make(text), N = M.length, q = 4, S = (N + q * 2);
    let d = ''; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (M[y][x]) d += `M${x + q},${y + q}h1v1h-1z`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}" width="${S * px}" height="${S * px}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${S}" height="${S}" fill="${bg}"/><path d="${d}" fill="${fg}"/></svg>`; }
  return { make, svg };
})();

/* ---------- share the love of God ---------- */
const LOVE = window.JOM_LOVE || { gospel: [], shareFaith: [], starters: [], letter: [], blessings: [], feel: [], challenge: [], heal: [], photos: [], photoSections: {} };
const cimg = f => `img/community/${f}.webp`;
const LOVE_TOOLS = [['invite', '🔗', 'Share the app link', 'Copy your link for Facebook, TikTok and WhatsApp. People who join become your friends.'], ['freedom', '⛓', 'Jesus is the ONE step', 'Freedom from drugs, alcohol, violence and every addiction, and a private way to ask us for help.'], ['gospel-1min', '⏱', 'The gospel in 1 minute', 'Seven swipes from "You are loved" to "Raised to life". Send it to a friend.'], ['blessing', '💌', 'Send a blessing', 'Pick a friend and what they are going through, and send a verse card on WhatsApp.'], ['love-letter', '✉', 'A love letter from the Father', 'God\'s heart for a person, line by line from Scripture.'], ['feel', '🫶', 'When you feel…', 'Truth, verses and a prayer for fear, loneliness, guilt, sickness, grief and more.'], ['share-faith', '🗣', 'How to share your faith', 'Love first, tell your story, offer to pray. No pressure, no fear.'], ['pray-sick', '✚', 'Praying for the sick', 'How Jesus healed, and how you can pray for people too.'], ['love-challenge', '🔥', '30-day love challenge', 'One small act of love a day. Keep your streak going.'], ['flyer', '▦', 'QR code & flyer', 'Print a flyer or show a QR code so people can open the app instantly.'], ['gallery', '📷', 'Gallery', 'Baptisms, Sundays, men\'s group, fellowship and new life.']];
function loveHomeBand() { const sign = LOVE.photos.find(p => p.f === 'sign');
  return `<section class="band loveband"><div class="wrap"><div class="lovehero">${sign ? `<button class="lovephoto" data-go="church-family" aria-label="Our church family"><img src="${cimg('sign')}" alt="People pointing up at the words Just one more Lord written above a church doorway" loading="lazy" width="1100" height="825"></button>` : ''}
    <div><p class="kicker">Freely you have received, freely give · Matthew 10:8</p><h2>Share the love of God</h2><p>${sign ? esc(sign.c) + ' ' : ''}Everything you need to pass God's love on: to a friend, a neighbour or a stranger.</p>
      <div class="linkrow"><button class="btn" data-go="love">Share the love</button><button class="btn ghost" data-go="gospel-1min">Gospel in 1 minute</button><button class="btn ghost" data-go="blessing">Send a blessing</button></div>
      <button class="freecta" data-go="freedom"><span aria-hidden="true">⛓</span><span><b>Struggling with addiction, drugs, alcohol or violence?</b><span>Jesus is the ONE step. Find freedom, and send us a private message for help.</span></span></button></div></div></div></section>`; }
function viewLove() {
  setNav('love'); document.title = 'Share the love of God — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap"><div class="lovehero"><img class="lovephoto" src="${cimg('outreach')}" alt="Sharing the good news with a crowd outdoors under the words Jesus equals Love" width="1100" height="1065">
    <div><p class="kicker">2 Corinthians 5:14 · the love of Christ compels us</p><h1>Share the <span class="neon-txt">love of God</span></h1><p class="lead">You don't need a pulpit. You need to know how loved you are, and then love the person in front of you. These tools help you do exactly that.</p></div></div>
    <button class="sharecta" data-go="invite"><span>🔗</span><b>Share the app</b><small>Copy your link for Facebook, TikTok &amp; WhatsApp</small></button>
    <div class="tiles" style="margin-top:22px">${LOVE_TOOLS.map(([go, ic, h, d]) => `<button class="tile" data-go="${go}"><b>${ic} ${esc(h)}</b><span>${esc(d)}</span></button>`).join('')}</div></div></section>`;
}

/* the gospel in 1 minute: swipeable story */
function viewGospel1(start) {
  setNav('love'); document.title = 'The gospel in 1 minute — Just One More Lord'; const S = LOVE.gospel; let i = Math.min(S.length - 1, Math.max(0, +start || 0));
  main.innerHTML = `<section class="band g1band"><div class="wrap quizwrap"><p class="kicker">The good news in one minute</p><div class="g1" id="g1" tabindex="0" aria-roledescription="carousel" aria-live="polite"></div>
    <div class="linkrow g1ctl"><button class="btn ghost" id="g1p">← Back</button><div class="gddots" id="g1d"></div><button class="btn" id="g1n">Next →</button></div>
    <div class="panel" style="margin-top:18px"><h2>Send this to someone</h2><p>Share the link on WhatsApp or anywhere else. Your friend can swipe through it in one minute.</p><div class="linkrow"><button class="btn" id="g1sh">${ICON.share} Share the gospel in 1 minute</button><button class="btn ghost" data-go="flyer">Show a QR code</button><button class="btn ghost" data-go="share-faith">Tips for sharing</button></div></div></div></section>`;
  const draw = () => { const s = S[i]; $('#g1').innerHTML = `<div class="g1card" style="background-image:linear-gradient(180deg,rgba(2,10,16,.15),rgba(2,10,16,.88) 62%),url('${cimg(s.img)}')"><span class="g1n">${i + 1} / ${S.length}</span><div class="g1txt"><h2>${esc(s.h)}</h2><p>${esc(s.t)}</p><button class="chip" data-verse="${esc(s.r)}">${esc(s.r)}</button>
      ${s.last ? '<div class="linkrow" style="margin-top:14px"><button class="btn" data-go="receive">Yes, I want to receive Jesus</button><button class="btn ghost" data-go="identity">Who you become in Christ</button></div>' : ''}</div></div>`;
    $('#g1d').innerHTML = S.map((_, k) => `<span class="${k === i ? 'on' : ''}"></span>`).join(''); $('#g1p').disabled = i === 0; $('#g1n').hidden = i === S.length - 1; };
  const step = d => { const n = i + d; if (n < 0 || n >= S.length) return; i = n; draw(); };
  $('#g1p').onclick = () => step(-1); $('#g1n').onclick = () => step(1);
  $('#g1').onkeydown = e => { if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1); };
  let x0 = null; $('#g1').addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  $('#g1').addEventListener('touchend', e => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) step(dx < 0 ? 1 : -1); x0 = null; });
  $('#g1sh').onclick = () => shareIt({ title: 'The gospel in 1 minute', text: 'God loves you more than you know. Take one minute to see why:', hash: 'gospel-1min' });
  draw();
}

/* how to share your faith */
function viewShareFaith() {
  setNav('love'); document.title = 'How to share your faith — Just One More Lord'; let st = {}; try { st = JSON.parse(localStorage.getItem('jom:story') || '{}') || {}; } catch {}
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><div class="crumbs"><button data-go="love">Share the love</button> › Sharing your faith</div><p class="kicker">Mark 5:19 · go and tell them what the Lord has done for you</p><h1>How to share your <span class="neon-txt">faith</span></h1>
    <p class="lead">Sharing Jesus isn't a sales pitch. It's love that overflows. Here is a simple, grace-based way to do it, with no pressure and no fear.</p>
    <img class="lovewide" src="${cimg('coffee')}" alt="Three friends smiling around a café table" loading="lazy" width="1100" height="825">
    <ol class="ncsteps">${LOVE.shareFaith.map(([h, p, r]) => `<li><h3>${esc(h)}</h3><p>${esc(p)}</p>${refChips(r)}</li>`).join('')}</ol>
    <h2 class="nch">Easy conversation starters</h2><p class="small muted">Tap one to copy it.</p><div class="chips">${LOVE.starters.map(s => `<button class="chip" data-copy="${esc(s)}">${esc(s)}</button>`).join('')}</div>
    <h2 class="nch">Write your story in 3 parts</h2><div class="panel"><p>Keep each part to two or three sentences. It is saved on this phone so you can practise it and share it.</p>
      ${[['b', 'Before I met Jesus…', 'What was life like? What were you looking for?'], ['m', 'How I met Jesus…', 'What happened? Who or what did God use?'], ['a', 'Since then…', 'What has changed? What does his love mean to you now?']].map(([k, l, ph]) => `<label class="stl" for="st${k}"><b>${l}</b></label><textarea id="st${k}" rows="3" placeholder="${esc(ph)}">${esc(st[k] || '')}</textarea>`).join('')}
      <div class="linkrow"><button class="btn" id="stsh">${ICON.share} Share my story</button><button class="btn ghost" data-go="testimonies">Post it as a testimony</button></div></div>
    <div class="linkrow" style="margin-top:18px"><button class="btn" data-go="gospel-1min">The gospel in 1 minute</button><button class="btn ghost" data-go="pray-sick">Praying for the sick</button><button class="btn ghost" data-go="love-challenge">30-day love challenge</button></div></div></section>`;
  $$('[data-copy]').forEach(b => b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); toast('Copied'); } catch { toast(b.dataset.copy); } });
  const save = () => { try { localStorage.setItem('jom:story', JSON.stringify({ b: $('#stb').value, m: $('#stm').value, a: $('#sta').value })); } catch {} };
  $$('textarea[id^=st]').forEach(t => t.oninput = save);
  $('#stsh').onclick = () => { const t = [$('#stb').value, $('#stm').value, $('#sta').value].map(s => s.trim()).filter(Boolean).join('\n\n'); if (!t) { toast('Write your story first'); return; } shareIt({ title: 'My story', text: t + '\n\n', hash: 'gospel-1min' }); };
}

/* a love letter from the Father */
function viewLetter() {
  setNav('love'); document.title = 'A love letter from your Father — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><div class="crumbs"><button data-go="love">Share the love</button> › A love letter from the Father</div><p class="kicker">1 John 3:1 · see what great love the Father has given us</p><h1>A love letter from your <span class="neon-txt">Father</span></h1>
    <p class="lead">Every line comes from Scripture. Read it slowly, as if God were speaking to you, because he is. Then send it to someone who needs it.</p>
    <p class="small muted">Tap any lines to select them and share just those, or share the whole letter below.</p>
    <article class="letter">${LOVE.letter.map(([t, r], i) => `<p class="lline" data-i="${i}">${esc(t)}${r ? ` <button class="lref" data-verse="${esc(r.split(';')[0])}">${esc(r)}</button>` : ''}</p>`).join('')}</article>
    ${shareRow('ltrow')}
    <div class="linkrow"><button class="btn" id="ltsp">▶ Read it to me</button><button class="btn ghost" data-go="blessing">Send a blessing card</button></div>
    <p class="small muted" style="margin-top:14px">Written for this app from the verses shown; tap any reference to read the verse in full.</p></div></section>`;
  $('#ltsp').onclick = e => speakList(LOVE.letter.map(([t]) => t), e.target);
  wireShareRow('ltrow', () => letterSelection($$('.letter .lline')));
}

/* send a blessing: verse card picture + message */
function wrapText(x, text, maxW) { const words = String(text).split(/\s+/), lines = []; let line = ''; for (const w of words) { const t = line ? line + ' ' + w : w; if (x.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t; } if (line) lines.push(line); return lines; }
async function blessingCard(cv, { name, ref, verse, msg, photo }) {
  const x = cv.getContext('2d'), W = 1080, H = 1350; cv.width = W; cv.height = H;
  const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#03141d'); g.addColorStop(1, '#0a2b36'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  if (photo) { try { const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = cimg(photo); }); const s = Math.max(W / im.width, H / im.height); x.globalAlpha = .38; x.drawImage(im, (W - im.width * s) / 2, (H - im.height * s) / 2, im.width * s, im.height * s); x.globalAlpha = 1;
      const v = x.createLinearGradient(0, 0, 0, H); v.addColorStop(0, 'rgba(2,10,16,.55)'); v.addColorStop(1, 'rgba(2,10,16,.92)'); x.fillStyle = v; x.fillRect(0, 0, W, H); } catch {} }
  x.strokeStyle = '#00d1ff'; x.lineWidth = 4; x.shadowColor = '#00d1ff'; x.shadowBlur = 24; x.strokeRect(40, 40, W - 80, H - 80); x.shadowBlur = 0;
  x.textAlign = 'center'; x.fillStyle = '#ffc72c'; x.font = '600 40px "Sora", sans-serif'; x.fillText(name ? `For ${name}` : 'For you', W / 2, 150);
  x.fillStyle = '#ffffff'; let fs = 62; const vt = verse ? `“${verse}”` : ''; let lines;
  do { fs -= 4; x.font = `600 ${fs}px "Cormorant Garamond", Georgia, serif`; lines = wrapText(x, vt, W - 200); } while (lines.length * fs * 1.32 > 560 && fs > 30);
  x.font = '400 36px "Source Sans 3", sans-serif'; const mlines = wrapText(x, msg, W - 220).slice(0, 7);
  let y = Math.max(250, (H - (lines.length * fs * 1.32 + 130 + mlines.length * 50)) / 2 + fs * .6);
  x.font = `600 ${fs}px "Cormorant Garamond", Georgia, serif`; for (const l of lines) { x.fillText(l, W / 2, y); y += fs * 1.32; }
  x.fillStyle = '#8ae8ff'; x.font = '700 38px "Sora", sans-serif'; x.fillText(ref, W / 2, y + 20); y += 110;
  x.fillStyle = '#eefbff'; x.font = '400 36px "Source Sans 3", sans-serif'; for (const l of mlines) { x.fillText(l, W / 2, y); y += 50; }
  x.fillStyle = '#ffc72c'; x.font = '700 30px "Sora", sans-serif'; x.fillText('Just One More Lord', W / 2, H - 92); x.fillStyle = '#9fb9c4'; x.font = '400 24px "Source Sans 3", sans-serif'; x.fillText('Free grace-based Bible app', W / 2, H - 60);
}
function viewBlessing() {
  setNav('love'); document.title = 'Send a blessing — Just One More Lord'; const B = LOVE.blessings; let cur = B[B.length - 1], vi = 0, mi = 0, vtext = '';
  const photos = ['outreach', 'baptism-1', 'worship', 'coffee', 'together', 'friends', 'sign'];
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><div class="crumbs"><button data-go="love">Share the love</button> › Send a blessing</div><p class="kicker">Proverbs 25:11 · a word fitly spoken</p><h1>Send a <span class="neon-txt">blessing</span></h1>
    <p class="lead">Choose who it's for and what they are going through. The app makes a verse card you can send on WhatsApp in seconds.</p>
    <div class="panel"><h2>1. What are they going through?</h2><div class="chips" id="bls">${B.map(b => `<button class="chip" data-b="${b.id}" aria-pressed="${b === cur}">${b.ic} ${esc(b.l)}</button>`).join('')}</div>
      <h2 style="margin-top:16px">2. Their name <span class="small muted">(optional)</span></h2><input id="bln" type="text" maxlength="30" placeholder="e.g. Sipho" autocomplete="off">
      <h2 style="margin-top:16px">3. Choose a verse</h2><div class="chips" id="blv"></div>
      <h2 style="margin-top:16px">4. Your message</h2><div class="chips" id="blm"></div><textarea id="blt" rows="3" maxlength="300"></textarea>
      <h2 style="margin-top:16px">5. Background</h2><div class="chips" id="blp"><button class="chip" data-p="" aria-pressed="true">Plain</button>${photos.map(p => `<button class="chip blthumb" data-p="${p}" aria-pressed="false" style="background-image:url('${cimg(p)}')" aria-label="Photo background"></button>`).join('')}</div></div>
    <div class="blwrap"><canvas id="blc" class="blcard" width="1080" height="1350" aria-label="Preview of your blessing card"></canvas></div>
    <div class="linkrow"><button class="btn" id="blsh">${ICON.share} Send the picture</button><a class="btn ghost" id="blwa" target="_blank" rel="noopener">WhatsApp as text</a><button class="btn ghost" id="bldl">Save the picture</button></div></div></section>`;
  let photo = '';
  const text = () => `${$('#bln').value.trim() ? $('#bln').value.trim() + ', ' : ''}${$('#blt').value.trim()}`;
  const redraw = async () => { await blessingCard($('#blc'), { name: $('#bln').value.trim(), ref: cur.v[vi], verse: vtext, msg: $('#blt').value.trim(), photo });
    $('#blwa').href = 'https://wa.me/?text=' + encodeURIComponent(`${text()}\n\n${vtext ? '“' + vtext + '” ' : ''}(${cur.v[vi]})\n\n${SITE}#feel`); };
  const loadVerse = async () => { vtext = ''; redraw(); try { const v = await bibleText(cur.v[vi]); vtext = v.verses.map(x => x.t).join(' ').replace(/\s+/g, ' ').trim(); if (vtext.length > 260) vtext = vtext.slice(0, 257).replace(/\s\S*$/, '') + '…'; } catch {} redraw(); };
  const pick = () => { $('#blv').innerHTML = cur.v.map((r, k) => `<button class="chip" data-vi="${k}" aria-pressed="${k === vi}">${esc(r)}</button>`).join(''); $('#blm').innerHTML = cur.m.map((m, k) => `<button class="chip" data-mi="${k}" aria-pressed="${k === mi}">Message ${k + 1}</button>`).join(''); $('#blt').value = cur.m[mi];
    $$('#blv [data-vi]').forEach(b => b.onclick = () => { vi = +b.dataset.vi; pick(); loadVerse(); }); $$('#blm [data-mi]').forEach(b => b.onclick = () => { mi = +b.dataset.mi; pick(); redraw(); }); };
  $$('#bls [data-b]').forEach(b => b.onclick = () => { cur = B.find(x => x.id === b.dataset.b); vi = 0; mi = 0; $$('#bls [data-b]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); pick(); loadVerse(); });
  $$('#blp [data-p]').forEach(b => b.onclick = () => { photo = b.dataset.p; $$('#blp [data-p]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); redraw(); });
  $('#bln').oninput = redraw; $('#blt').oninput = redraw;
  const blob = () => new Promise(ok => $('#blc').toBlob(ok, 'image/jpeg', .9));
  $('#blsh').onclick = async () => { const b = await blob(), f = new File([b], 'blessing.jpg', { type: 'image/jpeg' });
    if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], text: text() }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'blessing.jpg'; a.click(); toast('Picture saved: send it from your gallery'); };
  $('#bldl').onclick = async () => { const a = document.createElement('a'); a.href = URL.createObjectURL(await blob()); a.download = 'blessing.jpg'; a.click(); };
  pick(); loadVerse();
}

/* when you feel… */
async function viewFeel(id) {
  setNav('love'); const f = LOVE.feel.find(x => x.id === id);
  if (!f) { document.title = 'When you feel… — Just One More Lord';
    main.innerHTML = `<section class="band"><div class="wrap"><div class="crumbs"><button data-go="love">Share the love</button> › When you feel…</div><p class="kicker">Psalm 34:18 · the Lord is close to the broken-hearted</p><h1>When you <span class="neon-txt">feel…</span></h1>
      <p class="lead">Whatever you are feeling right now, God has something to say about it. Tap how you feel, or find something to send to a friend.</p>
      <div class="feelgrid">${LOVE.feel.map(x => `<button class="feelbtn" data-go="feel-${x.id}"><span aria-hidden="true">${x.ic}</span>${esc(x.l)}</button>`).join('')}</div></div></section>`; return; }
  document.title = `When you feel ${f.l.toLowerCase()} — Just One More Lord`;
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><div class="crumbs"><button data-go="feel">When you feel…</button> › ${esc(f.l)}</div><p class="kicker">When you feel</p><h1><span aria-hidden="true">${f.ic}</span> ${esc(f.l)}</h1>
    <div class="panel prayerbox"><p class="lead" style="margin:0">${esc(f.t)}</p></div>
    ${FEELT[f.id] ? `<div class="panel" style="margin-top:16px"><h2 style="margin-top:0">${esc(FEELT[f.id].q)}</h2>${feelTeachHTML(FEELT[f.id])}<div class="linkrow"><button class="btn ghost sm" id="ftsh">${ICON.share} Share this teaching</button></div></div>` : ''}
    <h2 class="nch">What God says</h2><div class="feelvs" id="fvs">${f.v.map(r => `<div class="feelv"><b><button class="inl" data-verse="${esc(r)}">${esc(r)}</button></b><p class="small muted" data-vt="${esc(r)}">Loading…</p></div>`).join('')}</div>
    <h2 class="nch">Pray this</h2><div class="panel"><p class="rcvp"><i>${esc(f.p)}</i></p><div class="linkrow"><button class="btn" id="fsp">▶ Pray it with me</button><button class="btn ghost" data-go="prayer">My prayer journal</button></div></div>
    <div class="linkrow" style="margin-top:16px"><button class="btn ghost" id="fsh">${ICON.share} Send this to a friend</button><button class="btn ghost" data-go="blessing">Send a blessing card</button><button class="btn ghost" data-go="love-letter">A love letter from the Father</button></div>
    <div class="panel helpcta" style="margin-top:16px"><b>🙏 You don't have to go through this alone.</b><span>Send us a private message and our team will pray for you and get back to you.</span><button class="btn sm" data-go="help-prayer">Message us</button></div></div></section>`;
  $('#fsp').onclick = e => speakList([f.p], e.target);
  if (FEELT[f.id]) $('#ftsh').onclick = () => shareIt(feelShare(f, FEELT[f.id]));
  $('#fsh').onclick = () => shareIt({ title: `When you feel ${f.l.toLowerCase()}`, text: `${f.t}\n\n${f.v.join(' · ')}\n\n`, hash: 'feel-' + f.id });
  for (const r of f.v) { const el = $(`[data-vt="${CSS.escape(r)}"]`); try { const v = await bibleText(r); if (el?.isConnected) el.textContent = v.verses.map(x => x.t).join(' '); } catch { if (el) el.textContent = 'Tap the reference to read it.'; } }
}

/* 30-day love challenge */
function viewChallenge() {
  setNav('love'); document.title = '30-day love challenge — Just One More Lord'; const C = LOVE.challenge;
  if (!MY.love || typeof MY.love !== 'object') MY.love = { done: {} };
  const L = MY.love, done = () => Object.keys(L.done).length, next = () => C.findIndex((_, k) => !L.done[k]);
  const draw = () => { const n = done(), nx = next();
    main.innerHTML = `<section class="band"><div class="wrap quizwrap"><div class="crumbs"><button data-go="love">Share the love</button> › 30-day love challenge</div><p class="kicker">John 13:35 · by this everyone will know you are my disciples</p><h1>30-day <span class="neon-txt">love challenge</span></h1>
      <p class="lead">One small act of love a day, for 30 days. Not to earn anything: you are already loved. Just to let it overflow.</p>
      <div class="panel"><div class="lcbar" role="progressbar" aria-valuemin="0" aria-valuemax="30" aria-valuenow="${n}"><span style="width:${n / 30 * 100}%"></span></div><p><b>${n} of 30</b> done${n === 30 ? ' 🎉 You did it!' : ''}</p>
        ${nx >= 0 ? `<p class="kicker">Today's challenge · day ${nx + 1}</p><p class="lcnow">${esc(C[nx])}</p><div class="linkrow"><button class="btn" data-lc="${nx}">✓ I did it</button><button class="btn ghost" id="lcsh">${ICON.share} Invite a friend to join</button></div>` : `<div class="linkrow"><button class="btn" id="lcsh">${ICON.share} Share it</button><button class="btn ghost" id="lcreset">Start again</button></div>`}</div>
      <ol class="lclist">${C.map((c, k) => `<li class="${L.done[k] ? 'done' : ''}${k === nx ? ' now' : ''}"><button class="lcchk" data-lc="${k}" aria-pressed="${!!L.done[k]}" aria-label="Day ${k + 1} done">${L.done[k] ? '✓' : k + 1}</button><span>${esc(c)}</span></li>`).join('')}</ol></div></section>`;
    $$('[data-lc]').forEach(b => b.onclick = () => { const k = +b.dataset.lc; if (L.done[k]) delete L.done[k]; else { L.done[k] = Date.now(); MY.days[today()] = (MY.days[today()] || 0) + 1; toast(done() === 30 ? 'You finished all 30 days! 🎉' : 'Beautiful. Love never fails (1 Corinthians 13:8).'); } saveMy(); draw(); });
    $('#lcsh') && ($('#lcsh').onclick = () => shareIt({ title: '30-day love challenge', text: `I'm doing a 30-day love challenge: one small act of love a day. ${done()} of 30 done! Join me:`, hash: 'love-challenge' }));
    $('#lcreset') && ($('#lcreset').onclick = () => { L.done = {}; saveMy(); draw(); });
  };
  draw();
}

/* praying for the sick */
function viewHealGuide() {
  setNav('love'); document.title = 'How to pray for the sick — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><div class="crumbs"><button data-go="love">Share the love</button> › Praying for the sick</div><p class="kicker">Mark 16:17-18 · they will lay hands on the sick, and they will recover</p><h1>Praying for the <span class="neon-txt">sick</span></h1>
    <p class="lead">Jesus healed people everywhere he went, and he sent his followers to do the same. Here is a simple, grace-based way to pray for someone, at church, at work or in the shops.</p>
    <img class="lovewide" src="${cimg('baptism-prayer')}" alt="Friends laying hands on a man and praying for him" loading="lazy" width="1027" height="1400">
    <ol class="ncsteps">${LOVE.heal.map(([h, p, r]) => `<li><h3>${esc(h)}</h3><p>${esc(p)}</p>${refChips(r)}</li>`).join('')}</ol>
    <div class="panel prayerbox"><p class="kicker">A short example</p><p class="rcvp"><i>${esc(LOVE.healPrayer)}</i></p><button class="btn ghost" id="hpsp">▶ Hear it</button></div>
    <div class="linkrow" style="margin-top:16px"><button class="btn" data-go="miracles">See how Jesus healed</button><button class="btn ghost" data-go="healing">Healing scriptures</button><button class="btn ghost" data-go="notes-healing">Teaching: God wants you well</button><button class="btn ghost" data-go="testimonies">Share a healing testimony</button></div></div></section>`;
  $('#hpsp').onclick = e => speakList([LOVE.healPrayer.replace('[name]', 'this person')], e.target);
}

/* QR code & printable flyer */
function viewFlyer() {
  setNav('love'); document.title = 'QR code & flyer — Just One More Lord';
  const opts = [['', 'The app (home page)', 'Free grace-based Bible app'], ['gospel-1min', 'The gospel in 1 minute', 'God loves you. See why in 1 minute'], ['receive', 'Receive Jesus', 'Receive Jesus today'], ['love-letter', 'A love letter from the Father', 'A love letter from your Father'], ['feel', 'When you feel…', 'Whatever you feel, God has a word for you']];
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><div class="crumbs noprint"><button data-go="love">Share the love</button> › QR code &amp; flyer</div>
    <div class="noprint"><p class="kicker">Romans 10:14 · how will they hear?</p><h1>QR code &amp; <span class="neon-txt">flyer</span></h1><p class="lead">Show the QR code on your phone, or print the flyer for church, an outreach or a notice board. People scan it with their camera and the app opens instantly.</p>
      <div class="panel"><label for="fly"><b>Where should the QR code take people?</b></label><select id="fly">${opts.map(([h, l], k) => `<option value="${k}">${esc(l)}</option>`).join('')}</select>
      <div class="linkrow" style="margin-top:12px"><button class="btn" id="flyp">🖨 Print the flyer</button><button class="btn ghost" id="flyq">Save the QR code</button><button class="btn ghost" id="flyf">Show full screen</button></div></div></div>
    <div class="flyer" id="flyer"></div></div></section>`;
  let cur = 0; const url = () => SITE + (opts[cur][0] ? '#' + opts[cur][0] : '');
  const draw = () => { $('#flyer').innerHTML = `<img class="flylogo" src="img/logo.png" alt="Just One More Lord" width="475" height="597"><h2>${esc(opts[cur][2])}</h2>
    <p class="flysub">Just One More Lord: a free, grace-based Bible app. The finished work of Jesus and the love of God, a Bible with Hebrew and Greek, maps of every Bible place and teaching.</p>
    <div class="flyqr" id="flyqr">${QR.svg(url(), { px: 7 })}</div><p class="flyscan">📷 Scan with your phone camera</p><p class="flyurl">${esc(url().replace('https://', ''))}</p>
    <ul class="flylist"><li>✝ The gospel of grace</li><li>👑 Who you are in Christ</li><li>📖 The Bible, with listening</li><li>🗺 Maps of Bible places</li><li>🙏 Prayer and healing scriptures</li><li>Free · No ads · Works offline</li></ul>`; };
  $('#fly').onchange = e => { cur = +e.target.value; draw(); };
  $('#flyp').onclick = () => window.print();
  $('#flyq').onclick = () => { const s = QR.svg(url(), { px: 16 }), img = new Image(); img.onload = () => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0); c.toBlob(b => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'just-one-more-lord-qr.png'; a.click(); }); }; img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s); };
  $('#flyf').onclick = () => openDlg(`<div class="flyfull">${QR.svg(url(), { px: 10 })}<p><b>${esc(opts[cur][1])}</b></p><p class="small muted">Scan with your phone camera</p></div>`, 'QR code');
  draw();
}

/* our church family: photo gallery */
function viewChurchFamily() {
  setNav('gallery'); document.title = 'Gallery — Just One More Lord'; const P = LOVE.photos.filter(p => p.s !== 'home'), sign = LOVE.photos.find(p => p.s === 'home');
  main.innerHTML = `<section class="band"><div class="wrap"><p class="kicker">Romans 6:4 · raised to walk in newness of life</p><h1>Our <span class="neon-txt">gallery</span></h1><p class="lead">${P.length} photos of God's family at Harvest Church: baptisms, Sundays, men's group, fellowship and new life. Tap any photo to see it big.</p>
    <div class="chips" id="galf" role="group" aria-label="Show"><button class="chip" data-gs="" aria-pressed="true">All</button>${Object.entries(LOVE.photoSections).filter(([k]) => P.some(p => p.s === k)).map(([k, [h]]) => `<button class="chip" data-gs="${k}" aria-pressed="false">${esc(h)}</button>`).join('')}</div>
    ${sign ? `<figure class="signfig"><img src="${cimg(sign.f)}" alt="People pointing up at the words Just one more Lord above a church doorway" width="1100" height="825"><figcaption>${esc(sign.c)}</figcaption></figure>` : ''}
    ${Object.entries(LOVE.photoSections).map(([k, [h, d]]) => { const L = P.filter(p => p.s === k); return L.length ? `<div class="galsec" data-sec="${k}"><h2 class="nch">${esc(h)}</h2><p>${esc(d)}</p><div class="gallery">${L.map(p => `<button class="gph" data-ph="${P.indexOf(p)}"><img src="${cimg(p.f)}" alt="${esc(p.c)}" loading="lazy">${p.nocap ? '' : `<span>${esc(p.c)}</span>`}</button>`).join('')}</div></div>` : ''; }).join('')}
    <div class="panel" style="margin-top:24px"><h2>Want this for your life?</h2><p>Every person in these photos was loved by God before they ever knew it. So are you.</p><div class="linkrow"><button class="btn" data-go="receive">Receive Jesus</button><button class="btn ghost" data-go="churches">Find a church</button><button class="btn ghost" data-go="teachings">Watch Richard Olivier at Harvest Church</button></div></div></div></section>`;
  const show = k => { const p = P[k]; openDlg(`<figure class="phbig"><img src="${cimg(p.f)}" alt="${esc(p.c)}"><figcaption>${esc(p.c)}</figcaption></figure><div class="linkrow"><button class="btn ghost sm" data-p>← Previous</button><button class="btn ghost sm" data-n>Next →</button></div>`, 'Photo');
    $('[data-p]', dlgBody).onclick = () => show((k - 1 + P.length) % P.length); $('[data-n]', dlgBody).onclick = () => show((k + 1) % P.length); };
  $$('[data-ph]').forEach(b => b.onclick = () => show(+b.dataset.ph));
  $$('#galf [data-gs]').forEach(b => b.onclick = () => { const k = b.dataset.gs; $$('#galf [data-gs]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); $$('.galsec').forEach(sec => sec.hidden = !!k && sec.dataset.sec !== k); const sg = $('.signfig'); if (sg) sg.hidden = !!k; });
}

/* ---------- how many people have joined (needs supabase/stats.sql; hidden until it is installed) ---------- */
async function memberCount() {
  try { const c = JSON.parse(sessionStorage.getItem('jom:members') || 'null'); if (c && Date.now() - c.t < 55e3) return c.v; } catch {}
  if (!window.JOM_CONFIG?.supabase?.url) return null;
  try { const v = await sbFetch('/rest/v1/rpc/member_count', { method: 'POST', body: '{}' }, false); if (!v || (typeof v.online !== 'number' && typeof v.members !== 'number')) return null; try { sessionStorage.setItem('jom:members', JSON.stringify({ t: Date.now(), v })); } catch {} return v; } catch { return null; }
}
/* "🟢 12 online now · 340 joined" on the home screen, refreshed every minute (the number only; who has joined is never shown) */
async function liveNow() {
  const el = $('#liveNow'); if (!el) return; const v = await memberCount(); if (!el.isConnected) return;
  if (!v) { el.hidden = true; return; }
  let on = typeof v.online === 'number' ? v.online : null; if (on != null && signedIn()) on = Math.max(on, 1);
  const mem = typeof v.members === 'number' && v.members > 0 ? Math.max(v.members, on || 0) : null;
  if (on == null && mem == null) { el.hidden = true; return; } // numbers only; who has joined is never shown
  el.innerHTML = (on != null ? `<span class="livedot" aria-hidden="true"></span><b>${on.toLocaleString('en-ZA')}</b> online now` : '') + (on != null && mem != null ? '<span class="livesep">·</span>' : '') + (mem != null ? `<b>${mem.toLocaleString('en-ZA')}</b> joined` : '');
  el.hidden = false; clearTimeout(liveNow.t); liveNow.t = setTimeout(() => { if ((location.hash.slice(1) || 'home') === 'home') liveNow(); }, 60000);
}
async function membersBadge() { /* members and member counts are private: nothing is shown */ }
/* ---------- Freedom: Jesus is the ONE step (addiction, drugs, alcohol, violence…) + private help messages ---------- */
const FREE = window.JOM_FREEDOM || null;
function viewFreedom(id) {
  setNav('love'); if (!FREE) { viewNotFound(); return; } document.title = 'Jesus is the ONE step — freedom — Just One More Lord';
  const s = FREE.struggles.find(x => x.id === id);
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">John 8:36 · if the Son sets you free, you will be free indeed</p>
    <h1>Jesus is the <span class="neon-txt">ONE</span> step</h1>
    <figure class="freehero"><img src="${cimg('baptism-5')}" alt="A man coming up out of the water at his baptism, wearing a Raised to life shirt" width="729" height="1280"><figcaption>Raised to life (Romans 6:4)</figcaption></figure>
    <p class="lead">${esc(FREE.lead)}</p>
    <div class="linkrow"><a class="btn" href="#freedom" data-jump="freehelp">💬 Send us a message for help</a><button class="btn ghost" data-go="receive">Receive Jesus now</button></div>
    <h2 class="nch">Why one step?</h2>${FREE.why.map(([h, p, r]) => `<article class="truth"><h3>${esc(h)}</h3><p>${esc(p)}</p>${refChips(r)}</article>`).join('')}
    <h2 class="nch" id="freewhat">What are you facing?</h2><div class="feelgrid">${FREE.struggles.map(x => `<button class="feelbtn" data-fr="${x.id}" aria-pressed="${x === s}"><span aria-hidden="true">${x.ic}</span>${esc(x.l)}</button>`).join('')}</div>
    <div id="frbox"></div>
    <h2 class="nch">Your first steps, starting today</h2><ol class="ncsteps">${FREE.today.map(([h, p, go]) => `<li><h3>${esc(h)}</h3><p>${esc(p)}</p>${go ? (go[0] === '#' ? `<a class="btn ghost sm" href="#freedom" data-jump="${go.slice(1)}">Send a message</a>` : `<button class="btn ghost sm" data-go="${go}">Open →</button>`) : ''}</li>`).join('')}</ol>
    <div class="panel"><h2>When the craving comes, say this</h2><div class="rlist">${FREE.craving.map(([r, t]) => `<div class="ritem"><div><b>${esc(t)}</b><span><button class="inl" data-verse="${esc(r)}">${esc(r)}</button></span></div></div>`).join('')}</div></div>
    <div class="panel prayerbox" style="margin-top:16px"><p class="kicker">Pray this out loud</p><h2>A prayer for freedom</h2><p class="rcvp"><i>${esc(FREE.prayer)}</i></p><button class="btn ghost" id="frsp">▶ Pray it with me</button></div>
    <p class="small muted" style="margin-top:12px">${esc(FREE.safety)}</p>

    ${helpFormHTML()}
    ${backTop}</div></section>`;
  wireJumps();
  const showS = x => { $('#frbox').innerHTML = x ? `<div class="panel prayerbox" style="margin-top:14px"><h2>${x.ic} ${esc(x.l)}</h2><p>${esc(x.t)}</p>${vchips(x.v)}<div class="linkrow" style="margin-top:10px"><a class="btn sm" href="#freedom" data-jump="freehelp">Ask us for help</a></div></div>` : ''; wireJumps(); };
  $$('[data-fr]').forEach(b => b.onclick = () => { const x = FREE.struggles.find(y => y.id === b.dataset.fr); $$('[data-fr]').forEach(y => y.setAttribute('aria-pressed', String(y === b))); showS(x); $('#frbox').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); });
  showS(s);
  $('#frsp').onclick = e => speakList([FREE.prayer.replace('[name it]', 'everything that has held me')], e.target);
  wireHelpForm();
}

/* "Our story" card: shown near the top of home, on the sign-up screen and in the welcome */
function storyCard() { return `<button class="storycard" data-go="about-us"><img src="${cimg('marc-sm')}" alt="" width="72" height="72"><span><span class="kicker">Our story</span><b>Just one more, Lord.</b><span>From drugs, violence and brokenness to one encounter with Jesus. Meet Marc and the heart behind this app.</span></span><span aria-hidden="true" class="storygo">→</span></button>`; }
/* ---------- About us: the story behind Just One More Lord (in Marc's own words) ---------- */
function viewAboutUs() {
  setNav(''); document.title = 'About us — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">Our story</p><h1>Just One More <span class="neon-txt">Lord…</span></h1>
    <figure class="aboutfig"><img src="${cimg('sign')}" alt="The words Just one more Lord written above a church doorway" width="1100" height="825"><figcaption>The words above the door that inspired the name of this app.</figcaption></figure>
    <p class="lead">Just One More Lord was started by Marc Strydom under the ministry of Richard Olivier, Head Pastor of Harvest Church in Umhlanga, South Africa.</p>
    <div class="aboutduo"><figure><img src="${cimg('pastors')}" alt="Pastors Richard and Tanya Olivier" loading="lazy" width="800" height="800"><figcaption>Pastors Richard and Tanya Olivier, Harvest Church</figcaption></figure>
      <p>Richard has spent many years preaching and teaching the radical love of God and His grace. His heart has always been for the one, the person Jesus would go after, no matter where they are or what they have been through.</p></div>
    <h2 class="nch">Marc's story</h2>
    <div class="aboutduo"><figure><img src="${cimg('marc')}" alt="Marc Strydom preaching at Harvest Church" loading="lazy" width="720" height="992"><figcaption>Marc Strydom preaching at Harvest Church · Photo: Harvest Church</figcaption></figure>
      <p>Marc's own story is one of redemption. Coming from a life of drugs, violence and brokenness, his life was transformed through one encounter with Jesus. He experienced firsthand the relentless love of God, and that encounter changed everything.</p></div>
    <p>Today, Marc's heart is to share that same love with others. Through Just One More Lord, his passion is to share the truth of the finished work of Christ, help people discover their true identity in Him, and reveal that their past does not define their future.</p>
    <h2 class="nch">Why this app</h2>
    <p>This app was created to reach people wherever they are, bring them closer to the Word, and help them discover the freedom, grace and fullness of life Jesus has already made available.</p>
    <div class="panel prayerbox aboutheart"><p class="kicker">The heart behind it is simple</p>
      <p class="rcvp"><i>Just one more, Lord.<br>Just one more life reached.<br>Just one more person encountering Your love.<br>Just one more life transformed by Jesus.</i></p></div>
    <div class="linkrow" style="margin-top:18px"><button class="btn" data-go="help">🙏 Message our team</button><button class="btn ghost" data-go="freedom">Jesus is the ONE step</button><button class="btn ghost" data-go="church-family">Our church family</button><button class="btn ghost" data-go="invite">Share the app</button></div>
    <p class="small muted" style="margin-top:16px">Where the maps, photographs, Bible text and archaeology come from: <button class="inl" data-go="about">About &amp; sources</button>.</p>
    ${backTop}</div></section>`;
}

/* ---------- grace series: short daily lessons (data/series.js), progress kept on the phone and synced with the profile ---------- */
const SERIES = window.JOM_SERIES || [];
function seriesDone(id) { MY.series ||= {}; return MY.series[id] ||= []; }
function viewSeries(arg) {
  setNav('gospel'); if (!SERIES.length) { viewNotFound(); return; }
  const S = SERIES.find(x => arg === x.id || String(arg).startsWith(x.id + '-'));
  if (!S) {
    document.title = 'Grace series — Just One More Lord';
    main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">A few minutes a day</p><h1>Grace <span class="neon-txt">series</span></h1>
      <p class="lead">Short daily lessons on the finished work of Jesus. Read the verses, read the lesson, think about the question and speak the declaration out loud.</p>
      <div class="serlist">${SERIES.map(x => { const d = seriesDone(x.id).length, n = x.days.length; return `<button class="sercard" data-go="series-${x.id}"><span class="seric" aria-hidden="true">${x.ic}</span><span class="sertx"><b>${esc(x.title)}</b><span>${esc(x.sub)}</span>
        <span class="serbar" aria-label="${d} of ${n} days done"><i style="width:${Math.round(d / n * 100)}%"></i></span><span class="small muted">${d ? (d >= n ? '✓ Finished' : `${d} of ${n} days done`) : `${n} days`}</span></span></button>`; }).join('')}</div>
      <p class="small muted" style="margin-top:16px">Written for this app from the new covenant grace teaching of teachers such as Andrew Wommack, Dan Mohler and Richard Olivier. For their full teaching, see <button class="inl" data-go="teachings">Teachings</button> and <button class="inl" data-go="notes">Teaching notes</button>. Test everything with Scripture (Acts 17:11).</p>
      ${backTop}</div></section>`; return;
  }
  const done = seriesDone(S.id); const rest = String(arg).slice(S.id.length + 1);
  let i = /^\d+$/.test(rest) ? Math.min(Math.max(+rest - 1, 0), S.days.length - 1) : Math.min(S.days.findIndex((_, k) => !done.includes(k)) < 0 ? 0 : S.days.findIndex((_, k) => !done.includes(k)), S.days.length - 1);
  const D = S.days[i], last = i === S.days.length - 1; document.title = `${S.title}, day ${i + 1} — Just One More Lord`;
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker"><button class="inl" data-go="series">Grace series</button> · ${esc(S.title)}</p>
    <div class="serdays" role="group" aria-label="Days">${S.days.map((_, k) => `<button class="serday${k === i ? ' on' : ''}${done.includes(k) ? ' done' : ''}" data-go="series-${S.id}-${k + 1}" aria-label="Day ${k + 1}${done.includes(k) ? ', done' : ''}">${done.includes(k) ? '✓' : k + 1}</button>`).join('')}</div>
    <p class="kicker" style="margin-top:18px">Day ${i + 1} of ${S.days.length}</p><h1>${esc(D.t)}</h1>
    <h2 class="nch" style="margin-top:14px">Read</h2>${refChips(D.v)}
    <article class="truth serlesson"><p>${esc(D.p)}</p><button class="btn ghost sm" id="serListen">▶ Listen</button></article>
    <div class="panel"><p class="kicker">Think about it</p><p style="margin:6px 0 0"><b>${esc(D.q)}</b></p><div class="linkrow" style="margin-top:10px"><button class="btn ghost sm" data-go="journal-${encodeURIComponent(D.v[0])}">Write in my journal</button></div></div>
    <div class="panel prayerbox" style="margin-top:14px"><p class="kicker">Say it out loud</p><p class="rcvp"><i>${esc(D.d)}</i></p><button class="btn ghost sm" id="serSay">▶ Say it with me</button></div>
    <div class="linkrow" style="margin-top:18px">${done.includes(i) ? `<span class="notice">✓ Done</span>` : `<button class="btn" id="serDone">${last ? '✓ Finish the series' : '✓ Done — next day'}</button>`}${!done.includes(i) || last ? '' : `<button class="btn" data-go="series-${S.id}-${i + 2}">Next day →</button>`}<button class="btn ghost sm" id="serShare">Share</button></div>
    ${backTop}</div></section>`;
  $('#serListen').onclick = e => speakList([D.t, D.p], e.target);
  $('#serSay').onclick = e => speakList([D.d], e.target);
  $('#serShare').onclick = () => shareIt({ title: S.title, text: `${S.title} · Day ${i + 1}: ${D.t}\n\n“${D.d}”`, hash: `series-${S.id}-${i + 1}` });
  const b = $('#serDone'); if (b) b.onclick = () => { if (!done.includes(i)) done.push(i); saveMy();
    if (done.length >= S.days.length) { toast('Series finished! 🎉'); go('series'); } else go(`series-${S.id}-${(S.days.findIndex((_, k) => !done.includes(k)) + 1) || i + 2}`); };
}

/* ---------- verses that scare people: hard passages through the finished work (data/hardverses.js) ---------- */
const HARD = window.JOM_HARD || null;
const hardAll = () => HARD ? HARD.groups.flatMap(g => g.items.map(x => Object.assign({ g: g.id }, x))) : [];
function hardFor(code, ch, v) { return hardAll().filter(x => { const [c, h] = x.at.split('.'); if (c !== code || +h !== +ch) return false; if (v == null) return true; const sp = String(x.ref).split(':')[1]; return sp ? verseHits(sp, +v) : true; }); }
function viewHard(arg) {
  setNav('study'); if (!HARD) { viewNotFound(); return; } document.title = 'Verses that scare people — through grace — Just One More Lord';
  const all = hardAll(), open = all.find(x => x.id === arg), grp = open ? open.g : (HARD.groups.find(g => g.id === arg)?.id || '');
  const item = x => `<details class="panel hardv" id="hv-${x.id}" data-g="${x.g}"${open && x.id === open.id ? ' open' : ''}><summary><span class="kicker">${esc(x.ref)}</span><b>“${esc(x.fear)}”</b></summary>
      <p class="hardtruth">✝ ${esc(x.truth)}</p><p>${esc(x.t)}</p>
      <div class="linkrow"><button class="btn sm" data-go="read-${x.at}">Read ${esc(x.ref.split(/[:,]/)[0])} in context</button><button class="btn ghost sm" data-verse="${esc(x.ref.replace(/,.*$/, ''))}">Open the verse</button><button class="btn ghost sm" data-hshare="${x.id}">Share</button></div>
      <p class="small muted" style="margin:10px 0 4px">Read next:</p>${refChips(x.v)}</details>`;
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">1 John 4:18 · perfect love casts out fear</p>
    <h1>Verses that <span class="neon-txt">scare</span> people</h1>
    <p class="lead">${esc(HARD.lead)}</p>
    <div class="feelgrid">${HARD.groups.map(g => `<button class="feelbtn" data-hg="${g.id}" aria-pressed="${g.id === grp}"><span aria-hidden="true">${g.ic}</span>${esc(g.l)}</button>`).join('')}</div>
    <input class="gfind" id="hfind" type="search" placeholder="Search a verse or a fear (e.g. Hebrews 6, unpardonable, tithe)" aria-label="Search the hard verses" style="margin-top:16px">
    <div id="hlist">${HARD.groups.map(g => `<h2 class="nch" data-gh="${g.id}">${g.ic} ${esc(g.l)}</h2>${g.items.map(x => item(Object.assign({ g: g.id }, x))).join('')}`).join('')}</div>
    <p class="empty" id="hnone" hidden>No verse matches that yet. Try the Grace lens notes, or send us a message.</p>
    <div class="panel" style="margin-top:20px"><h2>Four keys for any hard verse</h2><ol class="gq">${HARD.keys.map(([h, p]) => `<li><b>${esc(h)}</b> ${esc(p)}</li>`).join('')}</ol>
      <p class="small">Every chapter in the Bible reader shows whether it is before or after the cross, and who it was written to. Tap the gold label at the top of any chapter.</p></div>
    <p style="margin-top:16px">${esc(HARD.close)}</p>
    <div class="linkrow"><button class="btn" data-go="help">🙏 Talk to our team</button><button class="btn ghost" data-go="grace">All Grace lens notes</button><button class="btn ghost" data-go="identity">Who you are in Christ</button></div>
    <p class="small muted" style="margin-top:12px">Written for this app from the new covenant grace teaching of teachers such as Andrew Wommack, Dan Mohler and Richard Olivier. Test everything with Scripture (Acts 17:11).</p>
    ${backTop}</div></section>`;
  const filt = () => { const q = $('#hfind').value.trim().toLowerCase(), g = $('[data-hg][aria-pressed="true"]')?.dataset.hg || ''; let n = 0;
    $$('#hlist .hardv').forEach(d => { const x = all.find(y => 'hv-' + y.id === d.id); const ok = (!g || x.g === g) && (!q || (x.ref + ' ' + x.fear + ' ' + x.truth + ' ' + x.t).toLowerCase().includes(q)); d.hidden = !ok; if (ok) n++; });
    $$('#hlist [data-gh]').forEach(h => h.hidden = !$$(`#hlist .hardv[data-g="${h.dataset.gh}"]`).some(d => !d.hidden)); $('#hnone').hidden = n > 0; };
  $$('[data-hg]').forEach(b => b.onclick = () => { const on = b.getAttribute('aria-pressed') !== 'true'; $$('[data-hg]').forEach(y => y.setAttribute('aria-pressed', String(on && y === b))); filt(); });
  $('#hfind').oninput = filt; filt();
  main.onclick = e => { const s = e.target.closest('[data-hshare]'); if (!s) return; const x = all.find(y => y.id === s.dataset.hshare); if (!x) return;
    const msg = shareMsg(`Scared by ${x.ref}?\n\n“${x.fear}”\n\n✝ ${x.truth}`, '', 'hard-verses-' + x.id);
    if (navigator.share) navigator.share({ text: msg }).catch(() => {}); else navigator.clipboard?.writeText(msg).then(() => toast('Copied — paste it anywhere'), () => {}); };
  if (open) setTimeout(() => $('#hv-' + open.id)?.scrollIntoView({ block: 'start' }), 60);
}
/* "Who is this written to?" — the covenant label at the top of every chapter */
function covDlg(b, ch) {
  const [tag, cov] = covenantNote(b, ch), hs = hardFor(b.code, ch);
  openDlg(`<p class="kicker">${esc(b.name)} ${ch}</p><h2>Who is this written to?</h2><p class="gtag">${esc(tag)}</p><p>${esc(cov)}</p>
    <h3>Four questions for any passage</h3><ol class="small gq"><li>Who is speaking, and to whom?</li><li>Is this before or after the cross, under the law or under grace?</li><li>What did Jesus fulfil, finish or provide here?</li><li>What does this show about the Father's love? Jesus is the exact picture of him (Hebrews 1:3; John 14:9).</li></ol>
    ${hs.length ? `<div class="panel prayerbox" style="margin-top:14px"><b>A verse in this chapter scares some people</b>${hs.map(x => `<p style="margin:8px 0 0"><button class="inl" data-go="hard-verses-${x.id}">${esc(x.ref)}: “${esc(x.fear)}” →</button></p>`).join('')}</div>` : ''}
    <div class="linkrow" style="margin-top:14px"><button class="btn ghost sm" data-go="hard-verses">Verses that scare people</button><button class="btn ghost sm" data-go="grace">Grace lens</button></div>`, 'Covenant context');
}

/* the "Need help or prayer?" form, used on #help and the Freedom page */
const HELP_TOPICS = ['Please pray for me', 'I want to receive Jesus', 'Healing', 'Family or marriage', 'Money or work', 'Grief or loss', 'Depression or anxiety', 'Drugs', 'Alcohol', 'Violence or anger', 'Someone is hurting me', 'Pornography', 'Gambling', 'Something else'];
function helpFormHTML(pre = []) {
  return `<section class="panel helpform" id="freehelp" aria-labelledby="fhh"><p class="kicker">Private · only our team reads this</p><h2 id="fhh">🙏 Need help or prayer? Message us</h2>
      <p>You don't have to carry anything alone. Tell us what is going on and how we can reach you. We will pray for you and get back to you.</p>
      <form id="fhf" autocomplete="on">
        <label for="fhn"><b>Your first name</b> <span class="small muted">(optional)</span></label><input id="fhn" name="name" maxlength="80" autocomplete="given-name" value="${esc(AUTH.profile?.name || MY.name || '')}">
        <label for="fhc"><b>How can we reach you?</b> <span class="small muted">(WhatsApp number, phone or email)</span></label><input id="fhc" name="contact" required minlength="3" maxlength="120" autocomplete="tel" value="${esc(AUTH.user?.email || '')}">
        <p style="margin:12px 0 4px"><b>What would you like help or prayer for?</b> <span class="small muted">(tap any)</span></p><div class="chips" id="fht">${HELP_TOPICS.map(t => `<button type="button" class="chip" data-t="${esc(t)}" aria-pressed="${pre.includes(t)}">${esc(t)}</button>`).join('')}</div>
        <label for="fhm" style="margin-top:12px"><b>Your message</b></label><textarea id="fhm" rows="5" required maxlength="2000" placeholder="Tell us as much or as little as you like."></textarea>
        <input type="text" id="fhw" tabindex="-1" autocomplete="off" class="hp" aria-hidden="true">
        <label class="tog" style="margin-top:10px"><input type="checkbox" id="fhok" required> I'm happy for the One More Lord Ministry Team to contact me.</label>
        <div class="linkrow"><button class="btn" type="submit" id="fhs">Send my message</button></div><p id="fhr" role="status" class="small"></p></form></section>`;
}
function wireHelpForm() {
  $$('#fht [data-t]').forEach(b => b.onclick = () => b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')));
  $('#fhf').onsubmit = async e => { e.preventDefault(); const r = $('#fhr');
    if ($('#fhw').value) return; // spam trap
    const body = { name: $('#fhn').value.trim() || null, contact: $('#fhc').value.trim(), topics: $$('#fht [aria-pressed=true]').map(b => b.dataset.t), message: $('#fhm').value.trim() };
    if (body.contact.length < 3 || body.message.length < 2) { r.textContent = 'Please add how we can reach you and a short message.'; return; }
    $('#fhs').disabled = true; r.textContent = 'Sending…';
    try { await sbFetch('/rest/v1/help_requests', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(body) }, signedIn());
      $('#fhf').innerHTML = `<div class="sentok"><h3>🙏 Thank you. Your message has been sent.</h3><p>The One More Lord Ministry Team has received it, we are praying for you, and we will get back to you${signedIn() ? ' — look for our reply in <button class="inl" data-go="team">Messages → One More Lord Ministry Team</button>' : ''}. You are not alone, and you are deeply loved by God.</p><p>While you wait, read <button class="inl" data-go="identity">who you are in Christ</button> or the <button class="inl" data-go="love-letter">love letter from the Father</button>.</p></div>`;
    } catch (err) { $('#fhs').disabled = false; r.textContent = /does not exist|Could not find|schema cache|404|401|403/i.test(err.message + ' ' + err.status) ? 'Messages are not switched on yet. Please try again soon.' : 'Sorry, your message could not be sent. Please check your internet connection and try again.'; }
  };
}
function viewHelp(pre) {
  setNav(''); document.title = 'Need help or prayer? — Just One More Lord'; const p = pre === 'prayer' ? ['Please pray for me'] : pre === 'jesus' ? ['I want to receive Jesus'] : [];
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">1 Peter 5:7 · cast all your cares on him, because he cares for you</p><h1>Need help or <span class="neon-txt">prayer?</span></h1>
    <p class="lead">Whatever you are going through, you can message us privately. Our team reads every message, prays for you and gets back to you.</p>
    ${helpFormHTML(p)}
    <div class="linkrow" style="margin-top:16px"><button class="btn ghost" data-go="freedom">Struggling with addiction? Jesus is the ONE step</button><button class="btn ghost" data-go="feel">When you feel…</button><button class="btn ghost" data-go="prayer">Prayer wall</button></div></div></section>`;
  wireHelpForm();
}
/* floating "Need prayer?" button on every page */
function helpFab() { let f = document.getElementById('helpfab'); const h = location.hash.slice(1) || 'home', hide = /^(help|freedom|help-inbox|embed-|present-|gospel-1min|chat-|messages|team)/.test(h) || document.documentElement.classList.contains('embed') || document.documentElement.classList.contains('gated');
  if (!f) { f = document.createElement('button'); f.id = 'helpfab'; f.className = 'helpfab'; f.innerHTML = '<span aria-hidden="true">🙏</span><span class="fabl">Need prayer?</span>'; let lastY = 0, idle; addEventListener('scroll', () => { const y = scrollY, down = y > lastY + 2; f.classList.toggle('mini', y > 140); if (Math.abs(y - lastY) > 2) f.classList.toggle('away', down && y > 140); lastY = y; clearTimeout(idle); idle = setTimeout(() => f.classList.remove('away'), 1400); }, { passive: true }); f.setAttribute('aria-label', 'Need help or prayer? Message us'); f.onclick = () => go('help'); document.body.append(f); }
  f.hidden = hide; }
/* the admin inbox for help messages (only readable by app admins; see supabase/help.sql) */
let ADMIN_P = null; const amAdmin = () => (ADMIN_P = ADMIN_P || isAppAdmin().then(x => { if (!x) ADMIN_P = null; return x; }));
async function isAppAdmin() { if (!(typeof signedIn === 'function' && signedIn())) return false; try { return (await sbFetch('/rest/v1/rpc/is_app_admin', { method: 'POST', body: '{}' })) === true; } catch { return false; } }
async function viewHelpInbox() {
  setNav(''); document.title = 'Help messages — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">Private</p><h1>Help messages</h1><div id="hib"><p class="muted">Loading…</p></div></div></section>`;
  if (!(typeof signedIn === 'function' && signedIn())) { $('#hib').innerHTML = `<p>Please sign in with your admin account first.</p><button class="btn" data-go="profile">Sign in</button>`; return; }
  if (!(await isAppAdmin())) { $('#hib').innerHTML = `<p>This page is only for the app's admins.</p>`; return; }
  $('#hib').insertAdjacentHTML('afterend', '<div id="hrep"></div>'); loadMsgReports($('#hrep')); $('#hrep').insertAdjacentHTML('afterend', '<div id="hurep"></div>'); loadUserReports($('#hurep'));
  let filter = 'new';
  const load = async () => { let rows = [];
    try { rows = await sbFetch(`/rest/v1/help_requests?select=*&order=created_at.desc&limit=200${filter ? '&status=eq.' + filter : ''}`); } catch (e) { $('#hib').innerHTML = `<p class="notice warn">Could not load messages (${esc(e.message)}).</p>`; return; }
    const link = c => { const d = c.replace(/[^\d+]/g, ''); return /@/.test(c) ? `<a href="mailto:${esc(c)}">${esc(c)}</a>` : d.length >= 9 ? `<a href="tel:${esc(d)}">${esc(c)}</a> · <a href="https://wa.me/${esc(d.replace(/^0/, '27').replace(/^\+/, ''))}" target="_blank" rel="noopener">WhatsApp</a>` : esc(c); };
    $('#hib').innerHTML = `<div class="chips" id="hif">${[['new', 'New'], ['contacted', 'Contacted'], ['closed', 'Closed'], ['', 'All']].map(([k, l]) => `<button class="chip" data-f="${k}" aria-pressed="${k === filter}">${l}</button>`).join('')}</div>
      ${rows.length ? rows.map(m => `<article class="panel hmsg" data-id="${m.id}"><p class="small muted">${new Date(m.created_at).toLocaleString('en-ZA')} · <b>${esc(m.status)}</b></p><h3>${esc(m.name || 'No name given')}</h3><p>📞 ${link(m.contact)}</p>
        ${m.topics?.length ? `<div class="chips">${m.topics.map(t => `<span class="chip static">${esc(t)}</span>`).join('')}</div>` : ''}<p class="hmtext">${esc(m.message)}</p>
        <label class="small" for="hn-${m.id}">Private note</label><textarea id="hn-${m.id}" rows="2" maxlength="1000">${esc(m.note || '')}</textarea>
        <div class="linkrow"><button class="btn sm" data-st="contacted">Mark contacted</button><button class="btn ghost sm" data-st="closed">Close</button><button class="btn ghost sm" data-st="new">Back to new</button><button class="btn ghost sm" data-del>Delete</button></div></article>`).join('') : '<p class="empty">No messages here.</p>'}`;
    $$('#hif [data-f]').forEach(b => b.onclick = () => { filter = b.dataset.f; load(); });
    $$('#hib .hmsg').forEach(a => { const row = rows.find(x => x.id === a.dataset.id); if (row) adminHelpThread(a, row); });
    $$('#hib .hmsg').forEach(a => { const id = a.dataset.id;
      $$('[data-st]', a).forEach(b => b.onclick = async () => { try { await sbFetch(`/rest/v1/help_requests?id=eq.${id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: b.dataset.st, note: $('#hn-' + id).value.trim() || null }) }); toast('Saved'); load(); } catch (e) { toast('Could not save: ' + e.message); } });
      $('[data-del]', a).onclick = async () => { if (!confirm('Delete this message for good?')) return; try { await sbFetch(`/rest/v1/help_requests?id=eq.${id}`, { method: 'DELETE' }); load(); } catch (e) { toast('Could not delete: ' + e.message); } }; });
  };
  load();
}
async function adminHelpLink() { if (!(await isAppAdmin())) return; let n = 0; try { const r = await sbFetch('/rest/v1/help_requests?select=id&status=eq.new&limit=100'); n = r.length; } catch {}
  const h = $('main h1'); if (h?.isConnected && !$('#hilink')) h.insertAdjacentHTML('afterend', `<div class="linkrow" id="hilink"><button class="btn" data-go="help-inbox">💬 Help messages${n ? ` <span class="hbadge">${n} new</span>` : ''}</button></div>`); }

/* ---------- "Add the app to your Home Screen": step-by-step with drawn pictures (iPhone and Android) ---------- */
const PH = (() => {
  const W = 220, H = 420, hl = (x, y, w, h, r = 10) => `<rect x="${x - 4}" y="${y - 4}" width="${w + 8}" height="${h + 8}" rx="${r + 4}" class="phhl"/>`;
  const frame = inner => `<svg viewBox="0 0 ${W} ${H}" class="phsvg" role="img"><rect x="2" y="2" width="${W - 4}" height="${H - 4}" rx="30" class="phbody"/><rect x="12" y="14" width="${W - 24}" height="${H - 28}" rx="22" class="phscreen"/><rect x="${W / 2 - 30}" y="20" width="60" height="14" rx="7" class="phnotch"/>${inner}</svg>`;
  const page = () => `<rect x="26" y="52" width="168" height="70" rx="10" class="phcard"/><image href="img/logo-sm.png" x="88" y="58" width="44" height="55"/><rect x="34" y="134" width="150" height="9" rx="4" class="phline"/><rect x="34" y="150" width="120" height="9" rx="4" class="phline"/><rect x="34" y="172" width="150" height="40" rx="8" class="phcard"/><rect x="34" y="220" width="150" height="40" rx="8" class="phcard"/>`;
  const dots = (cx, cy) => `<circle cx="${cx - 7}" cy="${cy}" r="2.4" class="phicon"/><circle cx="${cx}" cy="${cy}" r="2.4" class="phicon"/><circle cx="${cx + 7}" cy="${cy}" r="2.4" class="phicon"/>`;
  const vdots = (cx, cy) => `<circle cx="${cx}" cy="${cy - 7}" r="2.4" class="phicon"/><circle cx="${cx}" cy="${cy}" r="2.4" class="phicon"/><circle cx="${cx}" cy="${cy + 7}" r="2.4" class="phicon"/>`;
  const shareIcon = (x, y) => `<path d="M${x - 7} ${y - 2}v11h14v-11M${x} ${y + 3}v-13M${x - 5} ${y - 5}l5-5 5 5" class="phstroke"/>`;
  const safariBar = (hot = '') => `<rect x="20" y="360" width="180" height="38" rx="19" class="phbar"/><text x="48" y="384" class="phtxt sm">‹</text><rect x="62" y="368" width="96" height="22" rx="11" class="phurl"/><text x="110" y="383" class="phtxt xs" text-anchor="middle">justonemorelord</text>${dots(178, 379)}${hot === 'dots' ? hl(164, 366, 28, 26) : ''}`;
  const sheet = (rows, hot, y0 = 190) => `<rect x="14" y="${y0}" width="192" height="${H - y0 - 16}" rx="18" class="phsheet"/>${rows.map((r, i) => `<rect x="24" y="${y0 + 16 + i * 34}" width="172" height="28" rx="8" class="phrow"/><text x="36" y="${y0 + 35 + i * 34}" class="phtxt sm">${r}</text>${i === hot ? hl(24, y0 + 16 + i * 34, 172, 28, 8) : ''}`).join('')}`;
  const home = () => `${[0, 1, 2, 3].map(r => [0, 1, 2, 3].map(c => `<rect x="${30 + c * 42}" y="${60 + r * 58}" width="32" height="32" rx="9" class="phapp"/>`).join('')).join('')}<image href="icons/app-192.png" x="114" y="292" width="32" height="32"/>${hl(114, 292, 32, 32, 9)}<text x="130" y="338" class="phtxt xs" text-anchor="middle">One More Lord</text>`;
  const ios = [
    ['Open the app in Safari', 'Open this website in <b>Safari</b> (the blue compass app). The Home Screen option works best from Safari.', frame(page() + safariBar())],
    ['Tap the three dots ⋯', 'Tap the <b>three dots (⋯)</b> next to the address bar at the bottom. On older iPhones, skip this step: tap the <b>Share</b> button (a square with an arrow pointing up) instead.', frame(page() + safariBar('dots'))],
    ['Tap Share', 'In the menu that pops up, tap <b>Share</b>.', frame(page() + safariBar() + sheet(['Share', 'Add Bookmark', 'New Tab', 'Find on Page'], 0, 210).replace('<text x="36" y="245"', '<text x="56" y="245"') + shareIcon(42, 242))],
    ['Tap "Add to Home Screen"', 'Scroll down the list and tap <b>Add to Home Screen</b>. If you can\'t see it, scroll to the bottom, tap <b>Edit Actions</b> and add it.', frame(sheet(['Copy', 'Add to Reading List', 'Add Bookmark', 'Add to Favourites', 'Add to Home Screen', 'Find on Page'], 4, 140))],
    ['Tap "Add"', 'Leave <b>Open as Web App</b> switched on, then tap <b>Add</b> in the top-right corner.', frame(`<text x="30" y="70" class="phtxt sm">Cancel</text><text x="110" y="70" class="phtxt sm b" text-anchor="middle">Add to Home</text><text x="190" y="70" class="phtxt sm hot" text-anchor="end">Add</text>${hl(164, 56, 32, 20, 6)}<rect x="24" y="92" width="172" height="62" rx="12" class="phrow"/><image href="icons/app-192.png" x="34" y="101" width="44" height="44"/><text x="88" y="120" class="phtxt sm">One More Lord</text><text x="88" y="138" class="phtxt xs">justonemorelord</text><rect x="24" y="166" width="172" height="36" rx="10" class="phrow"/><text x="36" y="189" class="phtxt sm">Open as Web App</text><rect x="152" y="174" width="34" height="20" rx="10" class="phtog"/><circle cx="176" cy="184" r="8" class="phknob"/>`)],
    ['Open it from your Home Screen', 'The <b>Just One More Lord</b> icon is now on your Home Screen. Tap it to open the app full screen, just like any other app.', frame(home())]
  ];
  const android = [
    ['Open the app in Chrome', 'Open this website in <b>Chrome</b> (the round red, yellow and green app).', frame(`<rect x="20" y="46" width="180" height="30" rx="15" class="phurl"/><text x="40" y="66" class="phtxt xs">justonemorelord</text>${vdots(190, 61)}` + page().replace(/y="(\d+)"/g, (m, y) => `y="${+y + 36}"`))],
    ['Tap the three dots ⋮', 'Tap the <b>three dots (⋮)</b> in the top-right corner.', frame(`<rect x="20" y="46" width="180" height="30" rx="15" class="phurl"/><text x="40" y="66" class="phtxt xs">justonemorelord</text>${vdots(190, 61)}${hl(180, 46, 20, 30, 8)}` + page().replace(/y="(\d+)"/g, (m, y) => `y="${+y + 36}"`))],
    ['Tap "Add to Home screen"', 'Tap <b>Add to Home screen</b>. On some phones it says <b>Install app</b> instead.', frame(`<rect x="70" y="40" width="136" height="230" rx="12" class="phsheet"/>${['New tab', 'History', 'Bookmarks', 'Downloads', 'Add to Home screen', 'Settings'].map((t, i) => `<text x="82" y="${66 + i * 34}" class="phtxt sm">${t}</text>`).join('')}${hl(74, 192, 128, 28, 8)}`)],
    ['Tap "Install" (or "Add")', 'Tap <b>Install</b> (or <b>Add</b>) to confirm. Some phones ask you to tap <b>Add</b> once more or drag the icon to where you want it.', frame(page() + `<rect x="0" y="0" width="${W}" height="${H}" rx="30" class="phdim"/><rect x="24" y="140" width="172" height="130" rx="16" class="phsheet"/><text x="40" y="168" class="phtxt sm b">Install app?</text><image href="icons/app-192.png" x="40" y="182" width="36" height="36"/><text x="84" y="205" class="phtxt sm">One More Lord</text><text x="96" y="254" class="phtxt sm">Cancel</text><text x="176" y="254" class="phtxt sm hot" text-anchor="middle">Install</text>${hl(154, 240, 44, 20, 6)}`)],
    ['Open it from your Home Screen', 'The <b>Just One More Lord</b> icon is now on your Home Screen (or in your app list). Tap it to open the app.', frame(home())]
  ];
  return { ios, android };
})();
function viewInstall(which) {
  setNav(''); document.title = 'Add the app to your Home Screen — Just One More Lord';
  const ua = navigator.userAgent, isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), isAnd = /Android/.test(ua);
  let tab = which === 'android' ? 'android' : which === 'iphone' ? 'ios' : isAnd ? 'android' : 'ios';
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">Free · no app store needed</p><h1>Add the app to your <span class="neon-txt">Home Screen</span></h1>
    <p class="lead">Put Just One More Lord on your phone's Home Screen in under a minute. It opens full screen like a normal app, works offline and takes almost no space.</p>
    ${standalone ? '<div class="panel prayerbox"><h2>🎉 You already have the app</h2><p>You opened this from your Home Screen, so you are all set. Share this page with a friend so they can add it too.</p></div>' : ''}
    <div id="inow"></div>
    <div class="seg rcvtabs" role="tablist" aria-label="Choose your phone"><button role="tab" data-it="ios" aria-selected="${tab === 'ios'}" aria-pressed="${tab === 'ios'}">📱 iPhone / iPad</button><button role="tab" data-it="android" aria-selected="${tab === 'android'}" aria-pressed="${tab === 'android'}">🤖 Android</button></div>
    <ol class="isteps" id="isteps"></ol>
    <div class="panel" id="inote"></div>
    <div class="linkrow" style="margin-top:16px"><button class="btn" id="ish">${ICON.share} Send these steps to a friend</button><button class="btn ghost" data-go="flyer">Show a QR code</button></div></div></section>`;
  const draw = () => { const S = tab === 'ios' ? PH.ios : PH.android;
    $('#isteps').innerHTML = S.map(([h, p, svg], i) => `<li class="istep"><div class="isvg" aria-hidden="true">${svg}</div><div><p class="kicker">Step ${i + 1} of ${S.length}</p><h2>${esc(h)}</h2><p>${p}</p></div></li>`).join('');
    $('#inote').innerHTML = tab === 'ios' ? '<h2>Not working?</h2><p>Make sure you are in <b>Safari</b>. If you opened the link from WhatsApp or Facebook, tap the ⋯ or the compass icon and choose <b>Open in Safari</b> first. On iPhones with iOS 16.4 or newer you can also do this from Chrome: tap the Share button next to the address bar, then <b>Add to Home Screen</b>.</p>'
      : '<h2>Not working?</h2><p>Make sure you are in <b>Chrome</b>. If you opened the link from WhatsApp or Facebook, tap the ⋮ and choose <b>Open in Chrome</b> first. On <b>Samsung Internet</b>, tap the menu (☰) at the bottom right, then <b>Add page to</b> → <b>Home screen</b>.</p>';
    $$('[data-it]').forEach(b => { const on = b.dataset.it === tab; b.setAttribute('aria-selected', on); b.setAttribute('aria-pressed', on); }); };
  $$('[data-it]').forEach(b => b.onclick = () => { tab = b.dataset.it; draw(); });
  const ib = $('#installBtn'); if (ib && !ib.hidden && !standalone) { $('#inow').innerHTML = '<div class="panel prayerbox"><h2>Quickest way</h2><p>Your phone can add the app with one tap:</p><button class="btn" id="inowb">📲 Add to my Home Screen now</button></div>'; $('#inowb').onclick = () => ib.click(); }
  $('#ish').onclick = () => shareIt({ title: 'Add Just One More Lord to your Home Screen', text: 'Free grace-based Bible app. Here is how to put it on your phone:', hash: 'install' });
  draw();
}

/* ---------- members list (people who have joined) + sharing notes & highlights with friends (needs supabase/sharing.sql) ---------- */
async function setMyFlags(f) { const body = {}; if ('public' in f) body.is_public = !!f.public; if ('shareNotes' in f) body.share_notes = !!f.shareNotes;
  await sbFetch(`/rest/v1/profiles?id=eq.${AUTH.user.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(body) });
  AUTH.profile = { ...(AUTH.profile || {}), ...f }; saveAuth(); }
function shareFlagsHTML() { const pr = AUTH.profile || {};
  return `<div class="panel shareflags"><h2>Share with my friends</h2>
    
    <label class="tog"><input type="checkbox" data-flag="shareNotes" ${pr.shareNotes ? 'checked' : ''}> Share my highlights, notes and saved verses with my friends</label>
    <p class="small muted">Only your accepted friends can see your notes. You can switch this off at any time.</p></div>`; }
function wireShareFlags(root = document) { $$('[data-flag]', root).forEach(c => c.onchange = async () => { try { await setMyFlags({ [c.dataset.flag]: c.checked }); toast(c.checked ? 'Switched on' : 'Switched off'); } catch (er) { c.checked = !c.checked; toast(needSQL(er)); } }); }
async function viewMembers() {
  setNav('community'); document.title = 'People who have joined — Just One More Lord'; if (!sbOn() || !signedIn()) return signInFirst('the members list');
  if (!(await amAdmin())) { const v = await memberCount(); main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">Hebrews 10:24-25 · encourage one another</p><h1>${v?.members ? `<span class="neon-txt">${v.members.toLocaleString('en-ZA')}</span> people have joined` : 'People who have joined'}</h1>
    <p class="lead">To keep everyone safe, the list of members is private. You connect with people you know: send them your invite link, or swap friend codes.</p>
    <div class="linkrow"><button class="btn" data-go="invite">🔗 Share my invite link</button><button class="btn ghost" data-go="friends">🤝 My friends</button></div></div></section>`; return; }
  const pr = AUTH.profile || {};
  main.innerHTML = `<section class="band"><div class="wrap"><p class="kicker">Hebrews 10:24-25 · encourage one another</p><h1>People who have <span class="neon-txt">joined</span></h1>
    <p class="lead">Find people who have joined the app and add them as friends. Friends can pray for each other and see each other's shared highlights and notes.</p>
    ${pr.public !== false ? '' : `<div class="panel helpcta"><b>You are hidden from this list.</b><span>Show yourself so other members can find you and add you as a friend.</span><button class="btn sm" id="mshow">Show me in the list</button></div>`}
    <form class="bigsearch" id="msf" role="search"><label class="sr" for="msq">Search members</label><input id="msq" type="search" placeholder="Search by name or church…"><button class="btn" type="submit">Search</button></form>
    <div id="mlist"><p class="muted"><span class="spin sk-on"></span>Loading…</p></div>
    <div class="linkrow" style="margin-top:16px"><button class="btn ghost" data-go="friends">My friends</button><button class="btn ghost" id="minv">${ICON.share} Invite someone new</button></div></div></section>`;
  $('#mshow') && ($('#mshow').onclick = async () => { try { await setMyFlags({ public: true }); toast('You are now in the members list'); viewMembers(); } catch (er) { toast(needSQL(er)); } });
  $('#minv').onclick = () => go('invite');
  const load = async q => { let rows; try { rows = await rpc('members_list', { p_search: q || '' }); } catch (er) { $('#mlist').innerHTML = `<p class="empty">${esc(needSQL(er))}</p>`; return; }
    const btn = r => r.friend_status === 'friends' ? `<span class="linkrow frbtns"><button class="btn sm" data-go="chat-${r.id}">💬 Message</button><button class="btn ghost sm" data-go="friend-notes-${r.id}">📖 Notes</button></span>` : r.friend_status === 'sent' || r.friend_status === 'received' ? `<button class="btn sm" data-addid="${r.id}">➕ Add friend</button>` : `<button class="btn sm" data-addid="${r.id}">➕ Add friend</button>`;
    $('#mlist').innerHTML = rows.length ? `<p class="small muted">${rows.length} ${rows.length === 1 ? 'member' : 'members'}${q ? ' found' : ' listed'}</p><div class="rlist">${rows.map(r => `<div class="ritem fr"><button class="uopen" data-go="user-${r.id}" aria-label="Open ${esc(r.name)}'s profile">${avatarHTML(r.avatar_url, r.name, 48)}</button><div class="uopen" data-go="user-${r.id}" role="link" tabindex="0"><b>${esc(r.name)}${adminTag(r.id)}</b><span>${[r.church, r.country].filter(Boolean).map(esc).join(' · ') || 'Member'} · joined ${new Date(r.joined).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' })}</span></div>${btn(r)}</div>`).join('')}</div>`
      : `<p class="empty">${q ? 'No one found with that name.' : 'No members are listed yet. Invite people and ask them to tick "Show me in the members list".'}</p>`;
    $$('[data-addid]').forEach(b => b.onclick = async () => { b.disabled = true; try { const n = await rpc('add_friend_id', { p_other: b.dataset.addid }); toast(`You and ${n} are now friends 🎉`); load($('#msq').value.trim()); } catch (er) { b.disabled = false; toast(needSQL(er)); } }); };
  $('#msf').onsubmit = e => { e.preventDefault(); load($('#msq').value.trim()); };
  load('');
}
/* ---------- private messages between friends (needs supabase/messages.sql; phone alerts need the friend-message function) ---------- */
const needMsgSQL = e => /does not exist|Could not find|schema cache|404/i.test(e?.message || '') ? 'Messages are not switched on yet: the site owner needs to run supabase/messages.sql in Supabase.' : (e?.message || 'Something went wrong');
const MSG = { unread: 0, timer: null, chatTimer: null, claimed: false };
const msgTime = t => { const d = new Date(t), now = new Date(); const same = d.toDateString() === now.toDateString();
  return same ? d.toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' }) + (now - d < 6048e5 ? ' ' + d.toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' }) : ''); };
const msgText = t => esc(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>').replace(/\n/g, '<br>');
function msgBtn() { const t = $('.tools'); if (!t || $('#msgBtn') || !sbOn() || !signedIn()) return;
  t.insertAdjacentHTML('afterbegin', `<button class="tbtn bell" id="msgBtn" data-go="messages" title="Messages" aria-label="Messages"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg><span class="bcount"></span></button>`); msgBadge(); }
function msgBadge() { const b = $('#msgBtn'); if (!b) return; const n = MSG.unread; b.querySelector('.bcount').textContent = n > 9 ? '9+' : n || ''; b.classList.toggle('has', n > 0); b.setAttribute('aria-label', `Messages${n ? ', ' + n + ' unread' : ''}`); }
async function msgPoll() {
  if (!sbOn() || !signedIn() || document.hidden) return; msgBtn();
  try { let n = await rpc('unread_messages'); try { n += (await rpc('my_help_unread')) || 0; } catch {} if (n > MSG.unread && !location.hash.startsWith('#chat-') && location.hash !== '#messages') toast('💬 You have a new message'); MSG.unread = n || 0; msgBadge(); } catch {}
  if (!MSG.claimed) { MSG.claimed = true; try { const s = await (await navigator.serviceWorker?.getRegistration())?.pushManager.getSubscription(); if (s) await rpc('claim_push', { p_endpoint: s.endpoint }); } catch {} }
}
function msgStart() { clearInterval(MSG.timer); setTimeout(msgPoll, 3000); MSG.timer = setInterval(msgPoll, 45000); }
document.addEventListener('visibilitychange', () => { if (!document.hidden) msgPoll(); });
window.addEventListener('hashchange', () => { clearInterval(MSG.chatTimer); });
async function sendMsg(to, body, ref = null) {
  const id = await rpc('send_message', { p_to: to, p_body: body, p_ref: ref });
  try { (MY.sent ||= {})[id || Date.now()] = Date.now(); saveMy(); } catch {}
  // phone notification for the friend (optional server function; ignore if it is not set up)
  fetch(SB.url.replace(/\/$/, '') + '/functions/v1/friend-message', { method: 'POST', headers: { apikey: SB.anonKey, Authorization: 'Bearer ' + AUTH.access, 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }).catch(() => {});
  return id;
}

/* the list of conversations */
async function viewMessages() {
  setNav('community'); document.title = 'Messages — Just One More Lord'; if (!sbOn() || !signedIn()) return signInFirst('Messages');
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">Hebrews 3:13 · encourage one another every day</p><h1>Messages</h1>
    <p class="small muted">Private messages with your friends. Send a word of encouragement, a prayer or a verse.</p>
    <div class="linkrow"><button class="btn" id="mnew">✏️ New message</button><button class="btn ghost" data-go="invite">🔗 Invite friends</button></div>
    <div id="mchats" style="margin-top:14px"><p class="muted"><span class="spin sk-on"></span>Loading…</p></div></div></section>`;
  $('#mnew').onclick = () => pickFriend('Who do you want to message?', f => go('chat-' + f.id));
  let rows; try { rows = await rpc('my_chats'); } catch (e) { $('#mchats').innerHTML = `<p class="empty">${esc(needMsgSQL(e))}</p>`; return; }
  let tu = 0; try { tu = (await rpc('my_help_unread')) || 0; } catch {}
  MSG.unread = rows.reduce((n, r) => n + (r.unread || 0), 0) + tu; msgBadge();
  const teamRow = `<button class="ritem fr chatrow teamrow${tu ? ' unread' : ''}" data-go="team">${teamAv(50)}<div><b>${TEAM} <span class="admintag">✔ Official</span></b><span>${tu ? 'New reply from the team' : 'Help & prayer — we pray for you and reply here'}</span></div><span class="chatmeta">${tu ? `<b class="ubadge">${tu}</b>` : ''}</span></button>`;
  $('#mchats').innerHTML = `<div class="rlist">${teamRow}</div>` + (rows.length ? `<div class="rlist" style="margin-top:8px">${rows.map(r => `<button class="ritem fr chatrow${r.unread ? ' unread' : ''}" data-go="chat-${r.other}">${avatarHTML(r.avatar_url, r.name, 50, r.last_seen ? isOnline(r.last_seen) : null)}<div><b>${esc(r.name)}${adminTag(r.other)}</b><span>${r.last_mine ? 'You: ' : ''}${r.last_ref ? '📖 ' + esc(r.last_ref) + ' · ' : ''}${esc(String(r.last_body).replace(/\s+/g, ' ').slice(0, 70))}</span></div><span class="chatmeta"><small>${msgTime(r.last_at)}</small>${r.unread ? `<b class="ubadge">${r.unread}</b>` : ''}</span></button>`).join('')}</div>`
    : '<p class="empty">No messages with friends yet. Tap “New message” to write to a friend.</p>');
}

/* one conversation */
async function viewChat(other) {
  setNav('community'); if (!sbOn() || !signedIn()) return signInFirst('Messages');
  if (!/^[0-9a-f-]{36}$/i.test(other)) return go('messages');
  document.body.classList.add('chatmode'); window.addEventListener('hashchange', () => document.body.classList.remove('chatmode'), { once: true });
  let fr = []; try { fr = await rpc('my_friends'); } catch {}
  let info = fr.find(f => f.id === other); let chats = [];
  if (!info) { try { chats = await rpc('my_chats'); } catch {} const c = chats.find(c => c.other === other); info = c ? { id: other, name: c.name, avatar_url: c.avatar_url, last_seen: c.last_seen, status: c.is_friend ? 'accepted' : 'gone' } : { id: other, name: 'Member', status: 'gone' }; }
  const isFriend = info.status === 'accepted'; let blocked = false;
  try { chats = chats.length ? chats : await rpc('my_chats'); blocked = !!chats.find(c => c.other === other)?.blocked_by_me; } catch {}
  document.title = `${info.name} — Messages — Just One More Lord`;
  main.innerHTML = `<section class="band chatband"><div class="wrap quizwrap chatwrap">
    <div class="chathead"><button class="btn ghost sm" data-go="messages" aria-label="Back to messages">←</button><button class="uopen" data-go="user-${other}" aria-label="Open ${esc(info.name)}'s profile">${avatarHTML(info.avatar_url, info.name, 44, info.last_seen ? isOnline(info.last_seen) : null)}</button><div class="grow uopen" data-go="user-${other}" role="link" tabindex="0"><b>${esc(info.name)}${adminTag(other)}</b><small>${esc(info.last_seen ? lastOnlineTxt(info.last_seen) : 'Tap to see their profile')}</small></div>
      <details class="chatmenu"><summary class="btn ghost sm" aria-label="More options">⋯</summary><div class="panel"><button class="inl" id="cblk">${blocked ? 'Unblock' : 'Block'} ${esc(info.name)}</button><button class="inl" id="chide">Clear this chat on my phone</button>${isFriend ? `<button class="inl" data-go="friend-notes-${other}">📖 Their shared notes</button>` : ''}</div></details></div>
    <div id="cmsgs" class="cmsgs" aria-live="polite"><p class="muted"><span class="spin sk-on"></span>Loading…</p></div>
    ${blocked ? `<p class="notice">You blocked ${esc(info.name)}. Unblock them in the ⋯ menu to message again.</p>` : !isFriend ? `<p class="notice">You are not friends any more, so you cannot send messages. Ask them for their invite link or friend code to connect again.</p>` : `
    <form class="composer" id="cform"><div class="cverse" id="cverse" hidden><span>📖 <b id="cvref"></b></span><button type="button" class="inl" id="cvx" aria-label="Remove verse">×</button></div>
      <div class="crow"><button type="button" class="btn ghost sm" id="cvbtn" title="Add a verse" aria-label="Add a verse">📖</button><label class="sr" for="ctext">Message</label><textarea id="ctext" rows="1" maxlength="2000" placeholder="Write a message…"></textarea><button class="btn sm" id="csend" aria-label="Send">➤</button></div></form>`}
  </div></section>`;
  let msgs = [], vref = '', vtext = '';
  const draw = () => { const box = $('#cmsgs'); if (!box) return; const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    box.innerHTML = msgs.length ? msgs.map((m, i) => { const day = new Date(m.created_at).toDateString(), prev = i && new Date(msgs[i - 1].created_at).toDateString();
      return `${day !== prev ? `<p class="cday">${new Date(m.created_at).toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long' })}</p>` : ''}<div class="bub ${m.mine ? 'me' : 'them'}" data-id="${m.id}">${m.verse_ref ? `<button class="vcard" data-verse="${esc(m.verse_ref)}">📖 ${esc(m.verse_ref)}</button>` : ''}<p>${msgText(m.body)}</p><small>${msgTime(m.created_at)}${m.mine ? (m.read_at ? ' · ✓✓ Read' : ' · ✓ Sent') : ` · <button class="inl rep" data-rep="${m.id}">Report</button>`}</small></div>`; }).join('')
      : `<p class="empty">Say hello to ${esc(info.name)} 👋 — or tap 📖 to send a verse.</p>`;
    if (atEnd || !draw.done) box.scrollTop = box.scrollHeight; draw.done = true; };
  const load = async () => { if (!$('#cmsgs')) { clearInterval(MSG.chatTimer); return; } try { msgs = await rpc('chat_with', { p_other: other }); draw(); } catch (e) { $('#cmsgs').innerHTML = `<p class="empty">${esc(needMsgSQL(e))}</p>`; clearInterval(MSG.chatTimer); }
    try { MSG.unread = await rpc('unread_messages'); msgBadge(); } catch {} };
  await load(); clearInterval(MSG.chatTimer); MSG.chatTimer = setInterval(() => { if (!document.hidden) load(); }, 8000);
  $('#cmsgs').onclick = async e => { const r = e.target.closest('[data-rep]'); if (!r) return; const why = prompt('Report this message to the app team? Tell us what is wrong (optional):'); if (why === null) return;
    try { await rpc('report_message', { p_msg: r.dataset.rep, p_reason: why }); toast('Thank you. The app team will look at it.'); } catch (er) { toast(needMsgSQL(er)); } };
  $('#cblk').onclick = async () => { if (!blocked && !confirm(`Block ${info.name}? They will not be able to message you, and you will not be able to message them.`)) return;
    try { await rpc('block_user', { p_other: other, p_block: !blocked }); toast(blocked ? 'Unblocked' : 'Blocked'); viewChat(other); } catch (er) { toast(needMsgSQL(er)); } };
  $('#chide').onclick = async () => { if (!confirm('Clear this chat from your messages? It stays on their phone.')) return; try { await rpc('hide_chat', { p_other: other }); go('messages'); } catch (er) { toast(needMsgSQL(er)); } };
  const f = $('#cform'); if (!f) return; const ta = $('#ctext');
  const pending = (() => { try { const p = JSON.parse(sessionStorage.getItem('jom:msgdraft') || 'null'); sessionStorage.removeItem('jom:msgdraft'); return p; } catch { return null; } })();
  const setVerse = (r, t) => { vref = r; vtext = t || ''; $('#cverse').hidden = !r; $('#cvref').textContent = r; };
  if (pending?.to === other) { if (pending.ref) setVerse(pending.ref, pending.body); else ta.value = pending.body || ''; }
  ta.oninput = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 140) + 'px'; }; ta.oninput();
  const keepVisible = () => setTimeout(() => { if (document.activeElement === ta) { f.scrollIntoView({ block: 'end' }); const box = $('#cmsgs'); if (box) box.scrollTop = box.scrollHeight; } }, 250);
  ta.addEventListener('focus', keepVisible); window.visualViewport?.addEventListener('resize', keepVisible);
  ta.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && matchMedia('(pointer:fine)').matches) { e.preventDefault(); f.requestSubmit(); } };
  $('#cvx').onclick = () => setVerse('', '');
  $('#cvbtn').onclick = async () => { const r = (prompt('Which verse? For example: John 3:16 or Psalm 23:1-3') || '').trim(); if (!r) return;
    let t = ''; try { const v = await bibleText(r); t = v.verses.map(x => x.t).join(' ') || v.text || ''; } catch {} setVerse(r, t); if (!t) toast('Verse added — the text will show when they open it'); };
  $('#csend').addEventListener('pointerdown', e => e.preventDefault()); $('#cvbtn').addEventListener('pointerdown', e => { if (document.activeElement === ta) e.preventDefault(); });
  f.onsubmit = async e => { e.preventDefault(); const note = ta.value.trim(); if (!note && !vref) return;
    const body = vref ? [vtext ? `“${vtext.trim()}”` : '', note].filter(Boolean).join('\n\n') || vref : note;
    $('#csend').disabled = true; try { await sendMsg(other, body, vref || null); ta.value = ''; ta.oninput(); setVerse('', ''); await load(); $('#cmsgs').scrollTop = 1e9; }
    catch (er) { toast(needMsgSQL(er)); } finally { $('#csend').disabled = false; ta.focus(); } };
  if (!pending) setTimeout(() => ta.focus(), 50);
}

/* choose a friend (used by "New message" and the share bar's "Friend" button) */
async function pickFriend(title, cb) {
  if (!sbOn() || !signedIn()) { toast('Sign in first to message friends'); go('profile'); return; }
  const b = openDlg(`<h2>${esc(title)}</h2><div id="pfl"><p class="muted"><span class="spin sk-on"></span>Loading friends…</p></div>`, 'Choose a friend');
  let rows; try { rows = (await rpc('my_friends')).filter(r => r.status === 'accepted').sort((a, c) => String(a.name).localeCompare(String(c.name))); } catch (e) { $('#pfl', b).innerHTML = `<p class="empty">${esc(needSQL(e))}</p>`; return; }
  $('#pfl', b).innerHTML = rows.length ? `<input id="pfq" type="search" placeholder="Search friends…" aria-label="Search friends" style="width:100%;margin-bottom:10px"><div class="rlist" id="pfr">${rows.map(r => `<button class="ritem fr" data-pf="${r.id}" data-n="${esc(String(r.name).toLowerCase())}">${avatarHTML(r.avatar_url, r.name, 42, r.last_seen ? isOnline(r.last_seen) : null)}<div><b>${esc(r.name)}${adminTag(r.id)}</b><span>${esc(r.church || (r.last_seen ? agoTxt(r.last_seen) : 'Friend'))}</span></div></button>`).join('')}</div>`
    : `<p class="empty">You have no friends in the app yet.</p><button class="btn" data-go="invite">🔗 Invite friends</button>`;
  $('#pfq', b)?.addEventListener('input', e => { const q = e.target.value.toLowerCase(); $$('[data-pf]', b).forEach(x => x.hidden = !x.dataset.n.includes(q)); });
  $('#pfr', b)?.addEventListener('click', e => { const x = e.target.closest('[data-pf]'); if (!x) return; const fr = rows.find(r => r.id === x.dataset.pf); if (dlg.open) dlg.close(); cb(fr); });
}
/* share bar → send to a friend inside the app */
function shareToFriend(s) {
  const body = String(s.msg || '').replace(/\n\nRead (more on Just One More Lord|it on)[^\n]*$/, '').replace(/\n\n📝 My note:\n[\s\S]*$/, '').trim();
  const ref = s.mode === 'verse' || s.mode === 'one' ? String(s.label || '').replace(/\s*\([A-Z0-9]+\)$/, '').slice(0, 80) : null;
  const text = (ref ? body.replace(/\n— [^\n]*$/, '').trim().replace(/^“|”$/g, '') : body) + (s.note ? '\n\n📝 My note:\n' + s.note : '');
  pickFriend('Send to a friend', fr => { try { sessionStorage.setItem('jom:msgdraft', JSON.stringify({ to: fr.id, body: text, ref })); } catch {} go('chat-' + fr.id); });
}

/* admins: reported messages (shown under Help messages) */
async function loadMsgReports(box) {
  let rows; try { rows = await rpc('admin_message_reports'); } catch { box.innerHTML = ''; return; }
  box.innerHTML = `<h2 style="margin-top:28px">Reported messages</h2>${rows.length ? rows.map(r => `<article class="panel hmsg"><p class="small muted">${new Date(r.created_at).toLocaleString('en-ZA')} · <b>${esc(r.status)}</b></p><p><b>${esc(r.reporter_name)}</b> reported a message from <b>${esc(r.reported_name)}</b>${r.reason ? `: “${esc(r.reason)}”` : ''}</p><p class="hmtext">${esc(r.body || '(message deleted)')}</p>${r.status === 'new' ? `<button class="btn ghost sm" data-rdone="${r.id}">Mark as dealt with</button>` : ''}</article>`).join('') : '<p class="empty">No reported messages.</p>'}`;
  box.onclick = async e => { const d = e.target.closest('[data-rdone]'); if (!d) return; try { await rpc('admin_report_done', { p_id: d.dataset.rdone }); loadMsgReports(box); } catch (er) { toast(er.message); } };
}

/* ---------- a member's profile page (#user-<id>): photo, bio, friends count, mutual friends, last online ---------- */
function lastOnlineTxt(t, hides) {
  if (hides || !t) return hides ? 'Keeps their online status private' : 'Not online yet';
  if (isOnline(t)) return '🟢 Online now';
  const d = new Date(t), now = new Date(), tm = d.toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' }), mins = Math.round((now - d) / 6e4);
  if (mins < 60) return `Last online ${mins} min ago`;
  if (d.toDateString() === now.toDateString()) return `Last online today at ${tm}`;
  const y = new Date(now); y.setDate(now.getDate() - 1); if (d.toDateString() === y.toDateString()) return `Last online yesterday at ${tm}`;
  return `Last online ${d.toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' })}`;
}
async function viewUser(id) {
  setNav('community'); if (!sbOn() || !signedIn()) return signInFirst('Profiles');
  if (!/^[0-9a-f-]{36}$/i.test(id)) return go('friends');
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="muted"><span class="spin sk-on"></span>Opening profile…</p></div></section>`;
  let u; try { u = await rpc('member_profile', { p_id: id }); } catch (e) { main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="empty">${esc(needMsgSQL(e))}</p></div></section>`; return; }
  if (!u) { main.innerHTML = `<section class="band"><div class="wrap quizwrap"><h1>Profile not available</h1><p class="lead">Profiles are private: you can only see the profiles of your friends.</p><button class="btn" data-go="invite">🔗 Invite friends</button></div></section>`; return; }
  document.title = `${u.name} — Just One More Lord`;
  const on = !u.hides_online && isOnline(u.last_seen), when = new Date(u.joined).toLocaleDateString('en-ZA', { month: 'long', year: 'numeric' });
  const actions = u.is_me ? `<button class="btn" data-go="profile">✏️ Edit my profile</button>`
    : u.is_friend ? `<button class="btn" data-go="chat-${u.id}">💬 Message</button>${u.shares_notes ? `<button class="btn ghost" data-go="friend-notes-${u.id}">📖 Notes</button>` : ''}`
    : `<button class="btn" id="uadd">➕ Add friend</button>`;
  main.innerHTML = `<section class="band"><div class="wrap quizwrap uprof">
    <div class="crumbs"><button data-go="friends">My friends</button> › ${esc(u.name)}</div>
    <div class="uhead"><button class="ubig${on ? ' on' : ''}" id="uphoto" aria-label="${u.avatar_url ? 'View profile picture' : 'Profile picture'}">${u.avatar_url ? `<img src="${esc(u.avatar_url)}" alt="${esc(u.name)}">` : `<b>${esc(String(u.name).trim()[0]?.toUpperCase() || '?')}</b>`}</button>
      <h1>${esc(u.name)}${u.is_me ? ' <small class="muted">(you)</small>' : ''}</h1>${ADMIN_IDS.includes(u.id) ? '<p><span class="admintag big">✔ App admin</span></p>' : ''}
      <p class="useen${on ? ' on' : ''}">${esc(lastOnlineTxt(u.last_seen, u.hides_online))}</p>
      ${u.church || u.country ? `<p class="muted">${[u.church && '⛪ ' + u.church, u.country && '📍 ' + u.country].filter(Boolean).map(esc).join(' · ')}</p>` : ''}</div>
    <div class="statrow ustats"><div><b>${u.friends}</b><span>${u.friends === 1 ? 'friend' : 'friends'}</span></div>${u.is_me ? '' : `<div><b>${u.mutual.length}</b><span>mutual</span></div>`}<div><b class="small">${esc(when)}</b><span>joined</span></div></div>
    <div class="linkrow ubtns">${actions}</div>
    ${u.blocked_by_me ? `<p class="notice">You blocked ${esc(u.name)}. <button class="inl" id="uunblock">Unblock</button></p>` : ''}
    <div class="panel"><h2>About</h2>${u.bio ? `<p class="ubio">${msgText(u.bio)}</p>` : `<p class="muted">${u.is_me ? 'You have not written anything about yourself yet. <button class="inl" data-go="profile">Add a bio</button>' : `${esc(u.name)} has not written a bio yet.`}</p>`}
      ${u.prayer_focus ? `<p class="pfoc">🙏 Praying about: ${esc(u.prayer_focus)}</p>` : ''}</div>
    ${u.suspended ? `<p class="notice warn">${u.is_me ? 'Your account has been paused by the app team after a report. Other members cannot see your profile.' : 'This member is hidden (paused by an admin).'}</p>` : ''}
    ${u.mutual.length ? `<div class="panel"><h2>Mutual friends (${u.mutual.length})</h2><div class="umut">${u.mutual.map(m => `<button data-go="user-${m.id}">${avatarHTML(m.avatar_url, m.name, 52)}<span>${esc(m.name)}</span>${adminTag(m.id)}</button>`).join('')}</div></div>` : ''}
    ${u.is_me ? '' : `<p class="small uflag"><button class="inl" id="urep">⚑ Report profile</button> · <button class="inl" id="ublk">${u.blocked_by_me ? 'Unblock' : 'Block'}</button></p>`}
    ${u.admin && !u.is_me ? `<div class="panel"><h2>Admin</h2><div class="linkrow"><button class="btn ghost sm" id="asusp">${u.suspended ? 'Unhide member' : 'Hide member'}</button><button class="btn ghost sm" id="aclr">Remove photo & bio</button></div></div>` : ''}
  </div></section>`;
  $('#urep') && ($('#urep').onclick = () => reportUser(u));
  $('#ublk') && ($('#ublk').onclick = async () => { if (!u.blocked_by_me && !confirm(`Block ${u.name}? You will not be able to message each other.`)) return; try { await rpc('block_user', { p_other: u.id, p_block: !u.blocked_by_me }); toast(u.blocked_by_me ? 'Unblocked' : 'Blocked'); viewUser(id); } catch (er) { toast(needMsgSQL(er)); } });
  $('#asusp') && ($('#asusp').onclick = async () => { if (!u.suspended && !confirm('Hide this member? They disappear from the members list, their profile cannot be opened and they cannot send messages.')) return; try { await rpc('admin_suspend_user', { p_user: u.id, p_on: !u.suspended }); toast(u.suspended ? 'Member visible again' : 'Member hidden'); viewUser(id); } catch (er) { toast(er.message); } });
  $('#aclr') && ($('#aclr').onclick = async () => { if (!confirm('Remove their profile photo and bio?')) return; try { await rpc('admin_clear_profile', { p_user: u.id }); toast('Photo and bio removed'); viewUser(id); } catch (er) { toast(er.message); } });
  $('#uphoto').onclick = () => { if (u.avatar_url) openDlg(`<img class="uzoom" src="${esc(u.avatar_url)}" alt="${esc(u.name)}"><h2 style="text-align:center">${esc(u.name)}</h2>`, 'Profile picture'); };
  $('#uadd') && ($('#uadd').onclick = async e => { e.target.disabled = true; try { const n = await rpc('add_friend_id', { p_other: u.id }); toast(`You and ${n} are now friends 🎉`); viewUser(id); } catch (er) { e.target.disabled = false; toast(needSQL(er)); } });
  $('#uunblock') && ($('#uunblock').onclick = async () => { try { await rpc('block_user', { p_other: u.id, p_block: false }); toast('Unblocked'); viewUser(id); } catch (er) { toast(needMsgSQL(er)); } });
}

/* ---------- terms of use: everyone accepts once before using friends, members and messages ---------- */
const TERMS_V = '2026-11-28';
const termsOk = () => !!(AUTH.profile && AUTH.profile.terms);
async function acceptTerms() {
  AUTH.profile = { ...AUTH.profile, terms: new Date().toISOString() }; saveAuth();
  try { await rpc('accept_terms'); } catch {}
  try { await sbFetch('/auth/v1/user', { method: 'PUT', body: JSON.stringify({ data: { terms: TERMS_V } }) }); } catch {}
}
const termsBox = id => `<div class="termsbox"><p><b>Our community rules</b> — in short:</p><ul><li>Be kind. No bullying, threats, hate or harassment.</li><li>No sexual, violent or abusive content, and no scams or spam.</li><li>Respect privacy. Do not share other people's details.</li><li>We have <b>zero tolerance</b> for abuse: reported content is checked and people who break the rules are removed.</li></ul>
  <p class="small">Read the full <a href="terms.html" target="_blank">terms of use</a> and <a href="privacy.html" target="_blank">privacy policy</a>.</p></div>`;
function viewTermsGate(next) {
  setNav('community'); document.title = 'Community rules — Just One More Lord';
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">Before you continue</p><h1>Our community <span class="neon-txt">rules</span></h1>
    <p class="lead">Friends, profiles and messages are for encouraging one another in love (1 Thessalonians 5:11). Please agree to the rules to use them.</p>${termsBox()}
    <div class="linkrow"><button class="btn" id="tacc">I agree</button><button class="btn ghost" data-go="home">Not now</button></div></div></section>`;
  $('#tacc').onclick = async e => { e.target.disabled = true; await acceptTerms(); toast('Thank you 🙏'); location.hash === '#' + next ? render() : go(next); };
}

/* ---------- delete my account completely ---------- */
function deleteAccountDlg() {
  const b = openDlg(`<p class="kicker">Delete account</p><h2>Delete your account?</h2>
    <p>This permanently deletes your <b>login, profile, photo, synced library, friends, messages and prayer requests</b> from our servers. It cannot be undone.</p>
    <label class="tog"><input type="checkbox" id="dlocal" checked> Also clear everything saved on this phone</label>
    <label>Type <b>DELETE</b> to confirm<input id="dconf" autocomplete="off" autocapitalize="characters" style="width:100%;margin-top:6px;padding:11px 13px;border-radius:12px;font-size:16px"></label>
    <div class="linkrow" style="margin-top:14px"><button class="btn danger" id="dgo" disabled>Delete my account</button><button class="btn ghost" id="dno">Cancel</button></div><p class="small" id="dmsg" aria-live="polite"></p>`, 'Delete account');
  const conf = $('#dconf', b), go_ = $('#dgo', b);
  conf.oninput = () => { go_.disabled = conf.value.trim().toUpperCase() !== 'DELETE'; };
  $('#dno', b).onclick = () => dlg.close();
  go_.onclick = async () => { go_.disabled = true; $('#dmsg', b).textContent = 'Deleting…'; const uid = AUTH.user.id;
    try { await fetch(`${SB.url.replace(/\/$/, '')}/storage/v1/object/avatars/${uid}.jpg`, { method: 'DELETE', headers: { apikey: SB.anonKey, Authorization: 'Bearer ' + AUTH.access } }); } catch {}
    try { await rpc('delete_my_account'); }
    catch (e) { $('#dmsg', b).textContent = /does not exist|Could not find|404/i.test(e.message) ? 'Account deletion is not switched on yet: the site owner needs to run supabase/messages.sql.' : e.message; go_.disabled = false; return; }
    try { const s = await (await navigator.serviceWorker?.getRegistration())?.pushManager.getSubscription(); await s?.unsubscribe(); } catch {}
    const wipe = $('#dlocal', b).checked; signOutLocal(); clearInterval(MSG.timer);
    if (wipe) { try { localStorage.clear(); sessionStorage.clear(); } catch {} }
    dlg.close(); alert('Your account has been deleted. God bless you — you are always welcome back.'); location.hash = '#home'; location.reload(); };
}

/* ---------- report a profile; admin tools ---------- */
async function reportUser(u) {
  const why = prompt(`Report ${u.name}'s profile (photo, name or bio) to the app team? Tell us what is wrong:`); if (why === null) return;
  try { await rpc('report_user', { p_user: u.id, p_reason: why }); toast('Thank you. The app team will look at it.'); } catch (e) { toast(needMsgSQL(e)); }
}
async function loadUserReports(box) {
  let rows; try { rows = await rpc('admin_user_reports'); } catch { box.innerHTML = ''; return; }
  box.innerHTML = `<h2 style="margin-top:28px">Reported profiles</h2>${rows.length ? rows.map(r => { const s = r.snapshot || {};
    return `<article class="panel hmsg"><p class="small muted">${new Date(r.created_at).toLocaleString('en-ZA')} · <b>${esc(r.status)}</b>${r.suspended ? ' · <b class="warnt">hidden</b>' : ''}</p>
      <p><b>${esc(r.reporter_name)}</b> reported <button class="inl" data-go="user-${r.reported}">${esc(r.reported_name)}</button>${r.reason ? `: “${esc(r.reason)}”` : ''}</p>
      <div class="linkrow">${avatarHTML(s.avatar_url, s.name, 52)}<span class="small">When reported — name: ${esc(s.name || '–')}${s.bio ? ` · bio: “${esc(s.bio)}”` : ''}</span></div>
      <div class="linkrow"><button class="btn ghost sm" data-go="user-${r.reported}">Open profile</button><button class="btn ghost sm" data-susp="${r.reported}" data-on="${!r.suspended}">${r.suspended ? 'Unhide member' : 'Hide member'}</button><button class="btn ghost sm" data-clear="${r.reported}">Remove photo & bio</button>${r.status === 'new' ? `<button class="btn sm" data-udone="${r.id}">Mark as dealt with</button>` : ''}</div></article>`; }).join('') : '<p class="empty">No reported profiles.</p>'}`;
  box.onclick = async e => { const t = e.target.closest('[data-susp],[data-clear],[data-udone]'); if (!t) return;
    try { if (t.dataset.susp) { if (t.dataset.on === 'true' && !confirm('Hide this member? They disappear from the members list, their profile cannot be opened and they cannot send messages.')) return; await rpc('admin_suspend_user', { p_user: t.dataset.susp, p_on: t.dataset.on === 'true' }); toast(t.dataset.on === 'true' ? 'Member hidden' : 'Member visible again'); }
      if (t.dataset.clear) { if (!confirm('Remove their profile photo and bio?')) return; await rpc('admin_clear_profile', { p_user: t.dataset.clear }); toast('Photo and bio removed'); }
      if (t.dataset.udone) await rpc('admin_user_report_done', { p_id: t.dataset.udone });
      loadUserReports(box); } catch (er) { toast(er.message); } };
}

/* ---------- "Share the app": one tap to copy a link people can click on Facebook, TikTok, WhatsApp… ---------- */
const inviteUrl = () => { const c = AUTH.profile?.code; return SITE + 'join/' + (signedIn() && c ? '?i=' + c : ''); };
function inviteTexts() { const url = inviteUrl(), nm = (AUTH.profile?.name || MY.name || '').trim().split(' ')[0];
  return {
    fb: `I've been using Just One More Lord 🙏 — a free Bible app full of God's grace and love.\n\n📖 The Bible with listening, Hebrew & Greek\n✝ The finished work of Jesus & who you are in Christ\n🗺 Maps and photos of every Bible place\n🙏 Prayer, testimonies and friends\n\nNo ads, completely free. Tap the link to join me${nm ? ' (we will be friends straight away)' : ''} 👇\n${url}`,
    tt: `Free Bible app full of grace 🙏✝️ The Bible with listening, Hebrew & Greek, maps of every Bible place, prayer & friends. No ads. 🔗 Link in my bio — join me! #JustOneMoreLord #Jesus #Grace #Bible #ChristianTikTok #Faith #SouthAfrica`,
    wa: `Join me on Just One More Lord 🙏 — a free, grace-based Bible app (no ads). Tap to join${nm ? ' and we will be friends straight away' : ''}: ${url}` };
}
function viewInvite() {
  setNav('love'); document.title = 'Share the app — Just One More Lord';
  const url = inviteUrl(), T = inviteTexts(), personal = url.includes('?i=');
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><div class="crumbs"><button data-go="love">Share the love</button> › Share the app</div>
    <p class="kicker">Mark 16:15 · go into all the world</p><h1>Share the <span class="neon-txt">app</span></h1>
    <p class="lead">Copy your link and paste it on Facebook, TikTok, WhatsApp or Instagram. People tap it, sign up free${personal ? ' — and you become friends automatically' : ''}.</p>
    <div class="panel invbox"><p class="kicker">Your link</p><div class="invurl" id="invurl">${esc(url.replace('https://', ''))}</div>
      <div class="linkrow"><button class="btn" data-c="url">🔗 Copy link</button><button class="btn ghost" id="invqr">▦ QR code</button></div>
      ${personal ? '' : '<p class="small muted">Sign in to get your own link — then people who join become your friends automatically.</p>'}</div>
    <div class="panel"><h2>${SHICON.fb} Facebook</h2><p class="small muted">Copy the post, open Facebook, then long-press and paste. The link shows a picture preview and people can tap it to join.</p>
      <pre class="invtxt">${esc(T.fb)}</pre><div class="linkrow"><button class="btn" data-c="fb">📋 Copy Facebook post</button><button class="btn ghost" id="invfb">Open Facebook</button></div></div>
    <div class="panel"><h2>${SHICON.tt} TikTok</h2>
      <p class="small"><b>Good to know:</b> TikTok does not make links clickable in captions or comments. Put your link in your <b>bio</b>, then say “link in bio” in your video.</p>
      <ol class="small invsteps"><li>Tap <b>Copy link</b> above.</li><li>In TikTok go to <b>Profile → Edit profile → Links</b> and paste it. TikTok only shows this once you have <b>1,000 followers</b> or a <b>verified business account</b> (a ministry or church account can register as a business).</li><li>Not there yet? Put the link in your bio as plain text, and show your <b>QR code</b> in your video — people can scan it from another phone or a screenshot.</li><li>Post a video or a verse picture and paste the caption below.</li></ol>
      <pre class="invtxt">${esc(T.tt)}</pre><div class="linkrow"><button class="btn" data-c="tt">📋 Copy TikTok caption</button><button class="btn ghost" data-go="versepic">Make a verse picture</button></div></div>
    <div class="panel"><h2>${SHICON.wa} WhatsApp</h2><pre class="invtxt">${esc(T.wa)}</pre><div class="linkrow"><button class="btn" id="invwa">Send on WhatsApp</button><button class="btn ghost" data-c="wa">📋 Copy</button><button class="btn ghost" id="invmore">${ICON.share} Other apps</button></div></div>
  </div></section>`;
  main.onclick = e => { const c = e.target.closest('[data-c]')?.dataset.c; if (!c) return; const t = c === 'url' ? url : T[c];
    copyText(t).then(ok => toast(ok ? (c === 'url' ? 'Link copied — paste it anywhere' : 'Copied — now paste it in your post') : 'Could not copy on this phone')); };
  $('#invfb').onclick = () => { copyText(T.fb); toast('Post copied — paste it into Facebook'); window.open('https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(url), '_blank', 'noopener'); };
  $('#invwa').onclick = () => window.open('https://wa.me/?text=' + encodeURIComponent(T.wa), '_blank', 'noopener');
  $('#invmore').onclick = async () => { if (navigator.share) { try { await navigator.share({ title: 'Just One More Lord', text: T.wa }); } catch {} } else copyText(T.wa).then(() => toast('Copied')); };
  $('#invqr').onclick = () => openDlg(`<h2 style="text-align:center">Scan to join</h2><div class="invqr">${QR.svg(url, { px: 8 })}</div><p class="small muted" style="text-align:center">${esc(url.replace('https://', ''))}</p>`, 'QR code');
}

/* ---------- "Admin" badge next to the app admins' names ---------- */
let ADMIN_IDS = []; try { ADMIN_IDS = JSON.parse(localStorage.getItem('jom:admins') || '[]'); } catch {}
const adminTag = id => ADMIN_IDS.includes(id) ? ' <span class="admintag" title="App admin">✔ Admin</span>' : '';
async function loadAdminIds() { if (!sbOn()) return; try { const ids = await sbFetch('/rest/v1/rpc/app_admin_ids', { method: 'POST', body: '{}' }, signedIn()); if (Array.isArray(ids)) { const changed = JSON.stringify(ids) !== JSON.stringify(ADMIN_IDS); ADMIN_IDS = ids; try { localStorage.setItem('jom:admins', JSON.stringify(ids)); } catch {} if (changed && /^#(friends|messages|chat-|user-|members|profile)/.test(location.hash)) render(); } } catch {} }
setTimeout(loadAdminIds, 1500);

/* ---------- help & prayer conversations with the One More Lord Ministry Team ---------- */
const TEAM = 'One More Lord Ministry Team';
const teamAv = (size = 44) => `<span class="av teamav" style="--av:${size}px"><img src="img/logo-sm.webp" alt=""></span>`;
async function viewTeam() {
  setNav('community'); document.title = `${TEAM} — Just One More Lord`; if (!sbOn() || !signedIn()) return signInFirst('Messages');
  document.body.classList.add('chatmode'); window.addEventListener('hashchange', () => document.body.classList.remove('chatmode'), { once: true });
  main.innerHTML = `<section class="band chatband"><div class="wrap quizwrap chatwrap">
    <div class="chathead"><button class="btn ghost sm" data-go="messages" aria-label="Back to messages">←</button>${teamAv(44)}<div class="grow"><b>${TEAM} <span class="admintag">✔ Official</span></b><small>We pray for you and reply personally</small></div></div>
    <div id="tmsgs" class="cmsgs"><p class="muted"><span class="spin sk-on"></span>Loading…</p></div>
    <form class="composer" id="tform" hidden><div class="crow"><label class="sr" for="ttext">Message</label><textarea id="ttext" rows="1" maxlength="2000" placeholder="Write to the ministry team…"></textarea><button class="btn sm" id="tsend" aria-label="Send">➤</button></div></form></div></section>`;
  let threads = [];
  const draw = () => { const box = $('#tmsgs'); if (!box) return;
    if (!threads.length) { box.innerHTML = `<p class="empty">When you ask for help or prayer, your conversation with our ministry team appears here.</p><div class="linkrow" style="justify-content:center"><button class="btn" data-go="help">🙏 Ask for help or prayer</button></div>`; return; }
    box.innerHTML = threads.map(t => `<p class="cday">${new Date(t.created_at).toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      <div class="bub me"><p>${t.topics?.length ? `<b>${t.topics.map(esc).join(' · ')}</b><br>` : ''}${msgText(t.message)}</p><small>${msgTime(t.created_at)} · Sent to the team</small></div>
      ${t.replies.map(r => r.from_team ? `<div class="bub them team"><b class="teamname">${TEAM}</b><p>${msgText(r.body)}</p><small>${msgTime(r.created_at)}</small></div>` : `<div class="bub me"><p>${msgText(r.body)}</p><small>${msgTime(r.created_at)}</small></div>`).join('')}
      ${t.replies.some(r => r.from_team) ? '' : '<p class="small muted tcwait">🙏 We have your message and we are praying for you. The team will reply here.</p>'}`).join('');
    box.scrollTop = box.scrollHeight; };
  const load = async () => { try { threads = await rpc('my_help_threads'); } catch (e) { $('#tmsgs').innerHTML = `<p class="empty">${esc(needMsgSQL(e))}</p>`; return; } draw(); $('#tform').hidden = !threads.length; msgPoll(); };
  await load(); clearInterval(MSG.chatTimer); MSG.chatTimer = setInterval(() => { if (!document.hidden && document.activeElement?.id !== 'ttext') load(); }, 20000);
  const ta = $('#ttext'), f = $('#tform');
  ta.oninput = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 140) + 'px'; };
  $('#tsend').addEventListener('pointerdown', e => e.preventDefault());
  f.onsubmit = async e => { e.preventDefault(); const b = ta.value.trim(); if (!b || !threads.length) return; $('#tsend').disabled = true;
    try { await rpc('help_user_reply', { p_request: threads[threads.length - 1].id, p_body: b }); ta.value = ''; ta.oninput(); await load(); } catch (er) { toast(needMsgSQL(er)); } finally { $('#tsend').disabled = false; ta.focus(); } };
}
/* admins: the conversation under each help message, with a reply box that sends as the ministry team */
async function adminHelpThread(art, m) {
  const box = document.createElement('div'); box.className = 'hthread'; art.querySelector('.linkrow')?.before(box);
  const first = (m.name || '').trim().split(' ')[0];
  const sig = `\n\nWith love,\n${TEAM} 🙏`, hello = `Hi${first ? ' ' + first : ''}, this is the ${TEAM}. We received your message and we are praying for you.`;
  const d = String(m.contact || '').replace(/[^\d+]/g, ''), wa = d.length >= 9 ? 'https://wa.me/' + d.replace(/^0/, '27').replace(/^\+/, '') + '?text=' + encodeURIComponent(hello + sig) : '';
  const mail = /@/.test(m.contact || '') ? `mailto:${m.contact}?subject=${encodeURIComponent('From the ' + TEAM)}&body=${encodeURIComponent(hello + sig)}` : '';
  const outside = `${wa ? `<a class="btn ghost sm" href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp as the team</a>` : ''}${mail ? `<a class="btn ghost sm" href="${esc(mail)}">Email as the team</a>` : ''}`;
  if (!m.user_id) { box.innerHTML = `<p class="small muted">They were not signed in, so reply outside the app. The message is already written and signed by the ${TEAM}:</p><div class="linkrow">${outside || '<span class="small">No WhatsApp number or email given.</span>'}</div>`; return; }
  const draw = rows => { box.innerHTML = `<p class="kicker">Conversation</p>${rows.map(r => `<div class="hm ${r.from_team ? 'team' : 'them'}"><b>${r.from_team ? '🙏 ' + TEAM : esc(m.name || 'They')}</b> <small class="muted">${msgTime(r.created_at)}${r.from_team ? (r.read_at ? ' · ✓✓ Read' : ' · ✓ Sent') : ''}</small><p>${msgText(r.body)}</p></div>`).join('') || '<p class="small muted">No replies yet.</p>'}
    <label class="small" for="hr-${m.id}"><b>Reply in the app as “${TEAM}”</b> — your own name is never shown</label><textarea id="hr-${m.id}" rows="3" maxlength="2000" placeholder="Write a reply…">${rows.some(r => r.from_team) ? '' : esc(hello + ' ')}</textarea>
    <div class="linkrow"><button class="btn sm" data-hr>Send as the team</button>${outside}</div>`;
    $('[data-hr]', box).onclick = async e => { const t = $('#hr-' + m.id).value.trim(); if (!t) return; e.target.disabled = true;
      try { const nid = await rpc('help_team_reply', { p_request: m.id, p_body: t });
        fetch(SB.url.replace(/\/$/, '') + '/functions/v1/friend-message', { method: 'POST', headers: { apikey: SB.anonKey, Authorization: 'Bearer ' + AUTH.access, 'Content-Type': 'application/json' }, body: JSON.stringify({ help_reply: nid }) }).catch(() => {});
        toast(`Sent as the ${TEAM}`); load(); } catch (er) { e.target.disabled = false; toast(needMsgSQL(er)); } }; };
  const load = async () => { try { draw(await rpc('admin_help_thread', { p_request: m.id })); } catch (e) { box.innerHTML = `<p class="small muted">${esc(needMsgSQL(e))}</p><div class="linkrow">${outside}</div>`; } };
  load();
}

async function viewFriendNotes(id) {
  setNav('community'); document.title = 'Friend\'s notes — Just One More Lord'; if (!sbOn() || !signedIn()) return signInFirst('friends\' notes');
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><div class="crumbs"><button data-go="friends">Friends</button> › Notes</div><div id="fnb"><p class="muted"><span class="spin sk-on"></span>Loading…</p></div></div></section>`;
  let L; try { L = await rpc('friend_library', { p_friend: id }); } catch (er) { $('#fnb').innerHTML = `<p class="empty">${esc(needSQL(er))}</p>`; return; }
  if (!L) { $('#fnb').innerHTML = '<h1>Notes</h1><p class="empty">You can only see the notes of your accepted friends.</p><button class="btn" data-go="friends">My friends</button>'; return; }
  document.title = `${L.name}'s notes — Just One More Lord`;
  if (!L.shared) { $('#fnb').innerHTML = `<h1>${esc(L.name)}'s notes</h1><div class="panel"><p><b>${esc(L.name)}</b> hasn't shared their highlights and notes yet.</p><p class="small muted">Ask them to open Community → Friends and tick "Share my highlights, notes and saved verses with my friends".</p></div>`; return; }
  const hl = Object.entries(L.hl || {}), notes = Object.entries(L.notes || {}).filter(([, n]) => n && n.t).sort((a, b) => (b[1].d || 0) - (a[1].d || 0)), vs = Object.entries(L.verses || {}).sort((a, b) => (b[1]?.d || 0) - (a[1]?.d || 0));
  const nref = k => k.startsWith('tn:') ? `<button class="inl" data-go="notes-${esc(k.slice(3))}">Teaching note</button>` : `<button class="inl" data-verse="${esc(k)}">${esc(k)}</button>`;
  $('#fnb').innerHTML = `<p class="kicker">Shared with you</p><h1>${esc(L.name)}'s <span class="neon-txt">notes</span></h1>
    <h2 class="nch">Notes (${notes.length})</h2>${notes.length ? `<div class="rlist">${notes.map(([k, n]) => `<div class="ritem fnote"><div><b>${nref(k)}</b><span class="fntext">${esc(n.t)}</span>${n.d ? `<span class="small muted">${new Date(n.d).toLocaleDateString('en-ZA')}</span>` : ''}</div></div>`).join('')}</div>` : '<p class="empty">No notes yet.</p>'}
    <h2 class="nch">Highlights (${hl.length})</h2>${hl.length ? `<div class="chips">${hl.map(([r, c]) => `<button class="chip hlchip hl-${esc(c)}" data-verse="${esc(r)}">${esc(r)}</button>`).join('')}</div>` : '<p class="empty">No highlights yet.</p>'}
    <h2 class="nch">Saved verses (${vs.length})</h2>${vs.length ? `<div class="rlist">${vs.map(([r, v]) => `<button class="ritem" data-verse="${esc(r)}"><div><b>${esc(r)}</b>${v?.t ? `<span>${esc(String(v.t).slice(0, 160))}</span>` : ''}</div><span class="tag">Open</span></button>`).join('')}</div>` : '<p class="empty">No saved verses yet.</p>'}`;
}
/* ---------- friend invite links that connect you automatically (#addfriend-CODE-Name) ---------- */
function friendInviteHash() { const code = AUTH.profile?.code, nm = (AUTH.profile?.name || MY.name || '').trim(); return signedIn() && code ? `addfriend-${code}${nm ? '-' + encodeURIComponent(nm) : ''}` : `friend-${encodeURIComponent(nm || 'A friend')}`; }
async function addPendingFriend() { let code = null; try { code = localStorage.getItem('jom:pendfriend'); } catch {} if (!code || !sbOn() || !signedIn()) return;
  try { localStorage.removeItem('jom:pendfriend'); } catch {} try { const n = await rpc('add_friend', { p_code: code }); toast(`You and ${n} are now connected. Find them under Friends.`); } catch (er) { if (!/own code/i.test(er.message)) toast(needSQL(er)); } }
function viewAddFriend(arg) {
  setNav('community'); const [code, ...rest] = String(arg).split('-'), nm = decodeURIComponent(rest.join('-')).slice(0, 40) || 'A friend', c = code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  document.title = `${nm} invited you — Just One More Lord`;
  if (!rest.length && c.length === 6 && sbOn()) sbFetch('/rest/v1/rpc/invite_name', { method: 'POST', body: JSON.stringify({ p_code: c }) }, signedIn()).then(n => { if (n && $('#afname')) { $('#afname').textContent = n; document.title = `${n} invited you — Just One More Lord`; const b = $('#afgo'); if (b && signedIn()) b.textContent = `🤝 Add ${n} as a friend`; } }).catch(() => {});
  main.innerHTML = `<section class="band"><div class="wrap quizwrap"><p class="kicker">Friend invitation</p><h1><span class="neon-txt" id="afname">${esc(nm)}</span> wants to be your friend</h1>
    <p class="lead">Just One More Lord is a free, grace-based Bible app. Be friends to see when each other is online, pray for each other and read plans together.</p>
    <div class="panel"><p>${signedIn() ? 'Tap below to connect.' : 'Create a free account or sign in, and you will be connected automatically.'}</p><div class="linkrow"><button class="btn" id="afgo">${signedIn() ? `🤝 Add ${esc(nm)} as a friend` : 'Sign up or sign in'}</button><button class="btn ghost" data-go="home">Look around first</button></div></div></div></section>`;
  $('#afgo').onclick = async () => { if (c.length < 6) { toast('This invitation link is not complete'); return; }
    try { localStorage.setItem('jom:pendfriend', c); } catch {}
    if (signedIn()) { await addPendingFriend(); go('friends'); } else go('profile'); };
}
/* ---------- everyone needs a free account to use the app (help and install pages stay open) ---------- */
const OPEN_ROUTES = /^(about-us|profile|help|help-[\w-]+|install|install-[\w-]+|embed-.*|addfriend-.*)$/;
function needsAccount(h) { return sbOn() && !signedIn() && !OPEN_ROUTES.test(h) && !/access_token=|error_description=/.test(h); }
function afterAuth(gate) { document.documentElement.classList.remove('gated'); let back = ''; try { back = sessionStorage.getItem('jom:after') || ''; sessionStorage.removeItem('jom:after'); } catch {}
  if (gate || back) { if (!back || back === 'profile') back = 'home'; go(back); } else viewProfile(); }
/* ---------------- router ---------------- */
async function render() {
  const h = decodeURIComponent(location.hash.slice(1) || 'home');
  if (/^(names|learn|strong|concordance|read|parallel|dict|tabernacle)/.test(h)) hebFont();
  if (dlg.open) dlg.close(); window.scrollTo(0, 0); main.onclick = null; if (!h.startsWith('embed-')) document.documentElement.classList.remove('embed');
  try {
    const gated = needsAccount(h); document.documentElement.classList.toggle('gated', gated);
    if (gated) { try { sessionStorage.setItem('jom:after', h); } catch {} viewProfile(true); }
    else if (sbOn() && signedIn() && !termsOk() && /^(messages|chat-|members|friends|user-|friend-notes-)/.test(h)) viewTermsGate(h);
    else if (h === 'home' || h === '') { await viewHome(); homeVotd(); maybeGuide(); liveNow(); }
    else if (h === 'guide') { await viewHome(); homeVotd(); setTimeout(() => startTour(0), 400); }
    else if (h.startsWith('place-')) { await viewPlace(h.slice(6)); enhancePlace(h.slice(6)); if (byId[h.slice(6)]) { addDevotional(h.slice(6)); thenAndNow(byId[h.slice(6)]); pano360(byId[h.slice(6)]); placeComments(h.slice(6)); } }
    else if (h.startsWith('disc-')) { const d = discById[h.slice(5)]; d ? await viewPlace(d.place, d.id) : viewNotFound(); }
    else if (h === 'explore') await viewExplore();
    else if (h === 'atlas') await viewAtlas();
    else if (h === 'journeys') viewJourneys();
    else if (h.startsWith('journey-')) { await viewJourney(h.slice(8)); const jj = h.slice(8); $('main h1')?.insertAdjacentHTML('afterend', `<div class="linkrow"><button class="btn sm" data-go="fly-${jj}">3D fly-over</button><button class="btn ghost sm" data-go="plan-${jj}">Reading plan</button><button class="btn ghost sm" data-go="present-journey-${jj}">Present</button><button class="btn ghost sm" id="tpack">Save for offline travel</button><span class="tag">≈ ${fmtKm(journeyKm(JOURNEYS.find(x => x.id === jj) || { stops: [] }))} in a straight line</span></div>`); $('#tpack')?.addEventListener('click', e => travelPack(JOURNEYS.find(x => x.id === jj), e.currentTarget)); }
    else if (h === 'discoveries') { await viewDiscoveries(); $('main h1')?.insertAdjacentHTML('afterend', '<div class="linkrow"><button class="btn ghost sm" data-go="museums">Where to see Bible finds today</button></div>'); }
    else if (h === 'search') { await viewSearch2(); let q = state.lastQuery; if (!q) { try { q = sessionStorage.getItem('bpt:q') || ''; } catch {} } try { addPeopleAnswers(q).then(() => window.__schips?.()).catch(() => {}); } catch {} }
    else if (h === 'discover') viewDiscover();
    else if (h === 'about') { viewAbout(); $('main .wrap')?.insertAdjacentHTML('afterbegin', `<div class="panel aboutpeople"><p class="kicker">People of the Bible</p><h2>Look up anyone in the Bible</h2><p>Family, dates and age, where they lived and died on a map, journeys, life events and every verse — for over 3,000 people.</p><form class="bigsearch" id="apf" role="search"><label class="sr" for="apq">Name</label><input id="apq" type="search" placeholder="Type a name, e.g. Moses"><button class="btn" type="submit">Look up</button></form><p class="small"><button class="inl" data-go="chronology">From Adam to today: the age of mankind in the Bible</button></p></div>`); $('#apf')?.addEventListener('submit', e => { e.preventDefault(); go('people-' + encodeURIComponent($('#apq').value.trim())); }); }
    else if (h === 'concordance') await viewConcordance();
    else if (h === 'bible') await viewBibleHome();
    else if (h.startsWith('deep-')) await viewDeep(h.slice(5));
    else if (h === 'ask' || h.startsWith('ask-')) await viewAsk(h.slice(4));
    else if (h === 'read' || h.startsWith('read-')) await viewRead(h.slice(5));
    else if (h === 'library') viewLibrary();
    else if (h === 'plans') viewPlans();
    else if (h.startsWith('plan-')) viewPlan(h.slice(5));
    else if (h === 'quiz' || h.startsWith('quiz-')) viewQuiz(h.slice(5));
    else if (h === 'near') viewNear();
    else if (h === 'timeline') viewTimeline();
    else if (h === 'community') { viewCommunity(); membersBadge($('main h1'), 'afterend'); }
    else if (h === 'me') { location.replace('#profile'); return; }
    else if (h === 'prayer') { viewPrayer(); $('main h1')?.insertAdjacentHTML('afterend', '<div class="panel helpcta"><b>🙏 Would you like our team to pray for you personally?</b><span>Send us a private message and we will pray and get back to you.</span><button class="btn sm" data-go="help-prayer">Message us</button></div>'); }
    else if (h === 'memory') viewMemory();
    else if (h === 'books' || h.startsWith('books-')) viewBooks(h.slice(6));
    else if (h === 'grace') { await loadConc().catch(() => {}); viewGrace(); }
    else if (h === 'tabernacle' || h.startsWith('tabernacle-')) viewTabernacle(h.slice(11));
    else if (h === 'jerusalem' || h.startsWith('jerusalem-')) viewJerusalem(h.slice(10));
    else if (h === 'learn' || h.startsWith('learn-')) await viewLearn(h.slice(6));
    else if (h === 'fasting') viewFasting();
    else if (h === 'family-devotion') viewFamily2();
    else if (h === 'battle' || h.startsWith('battle-')) viewBattle(h.slice(7));
    else if (h === 'notifications') await viewNotifications();
    else if (h === 'pushkeys') await viewPushKeys();
    else if (h === 'topics' || h.startsWith('topics-')) await viewTopics(decodeURIComponent(h.slice(7)));
    else if (h.startsWith('topic-')) await viewTopic(h.slice(6));
    else if (h === 'dictionary') await viewDictionary('');
    else if (h.startsWith('dict-')) await viewDictEntry(h.slice(5));
    else if (h === 'prophecy') viewProphecy();
    else if (h === 'harmony' || h.startsWith('harmony-')) viewHarmony(h.slice(8));
    else if (h === 'places') await viewAllPlaces('');
    else if (h.startsWith('site-')) await viewSite(h.slice(5));
    else if (h === 'events' || h.startsWith('events-')) await viewEvents(h.slice(7));
    else if (h === 'museums') viewMuseums();
    else if (h === 'versepic' || h.startsWith('versepic-')) await viewVersePic(h.slice(9));
    else if (h === 'lesson') viewLesson();
    else if (h === 'daily') viewDaily();
    else if (h === 'groups') await viewGroups('');
    else if (h.startsWith('group-')) await viewGroups(h.slice(6));
    else if (h === 'study') viewStudyHub();
    else if (h.startsWith('hub-')) viewPillar(h.slice(4));
    else if (h === 'people' || h.startsWith('people-')) await viewPeople(decodeURIComponent(h.slice(7)));
    else if (h.startsWith('person-')) await viewPerson(h.slice(7));
    else if (h === 'chronology') await viewChronology();
    else if (h === 'profile') { viewProfile(); adminHelpLink(); if (signedIn()) $('.pftabs')?.insertAdjacentHTML('beforebegin', profileQuickHTML()); }
    else if (h === 'settings') viewSettings();
    else if (h === 'gospel') viewGospel();
    else if (h === 'notes' || h.startsWith('notes-')) viewNotes(h.slice(6));
    else if (h.startsWith('lesson-')) viewLesson(h.slice(7));
    else if (h === 'stories' || h.startsWith('stories-')) viewStories(h.slice(8));
    else if (h === 'identity') viewIdentity();
    else if (h === 'receive' || h === 'receive-spirit') viewReceive(h === 'receive-spirit' ? 'spirit' : '');
    else if (h === 'miracles' || h.startsWith('miracles-')) await viewMiracles(h.slice(9));
    else if (h === 'parables' || h.startsWith('parables-')) viewParables(h.slice(9));
    else if (h === 'names' || h.startsWith('names-')) viewNames(h.slice(6));
    else if (h === 'measures') viewMeasures();
    else if (h === 'love') viewLove();
    else if (h === 'gospel-1min' || h.startsWith('gospel-1min-')) viewGospel1(h.slice(12));
    else if (h === 'share-faith') viewShareFaith();
    else if (h === 'love-letter') viewLetter();
    else if (h === 'blessing') viewBlessing();
    else if (h === 'feel' || h.startsWith('feel-')) await viewFeel(h.slice(5));
    else if (h === 'love-challenge') viewChallenge();
    else if (h === 'pray-sick') viewHealGuide();
    else if (h === 'flyer') viewFlyer();
    else if (h === 'church-family' || h === 'gallery') viewChurchFamily();
    else if (h === 'freedom' || h.startsWith('freedom-')) viewFreedom(h.slice(8));
    else if (h === 'hard-verses' || h.startsWith('hard-verses-')) viewHard(h.slice(12));
    else if (h === 'series' || h.startsWith('series-')) viewSeries(h.slice(7));
    else if (h === 'about-us') viewAboutUs();
    else if (h === 'help-inbox') await viewHelpInbox();
    else if (h === 'help' || h.startsWith('help-')) viewHelp(h.slice(5));
    else if (h === 'install' || h.startsWith('install-')) viewInstall(h.slice(8));
    else if (h === 'healing') viewHealing();
    else if (h === 'wrapped' || h.startsWith('wrapped-')) viewWrapped(h.slice(8));
    else if (h === 'journal' || h.startsWith('journal-')) await viewJournal(h.slice(8));
    else if (h === 'grace-minute') await viewGraceMinute();
    else if (h === 'friends') { await viewFriends(); if (signedIn() && $('#flist')) { $('#flist').insertAdjacentHTML('beforebegin', `<div class="linkrow" style="margin:14px 0"><button class="btn" data-go="invite">🔗 Share my invite link</button></div>${shareFlagsHTML()}`); wireShareFlags(main); } }
    else if (h === 'members') { location.replace('#invite'); return; }
    else if (h === 'messages') await viewMessages();
    else if (h === 'team') await viewTeam();
    else if (h === 'invite') viewInvite();
    else if (h.startsWith('user-')) await viewUser(h.slice(5));
    else if (h.startsWith('chat-')) await viewChat(h.slice(5));
    else if (h.startsWith('friend-notes-')) await viewFriendNotes(h.slice(13));
    else if (h === 'testimonies') await viewTestimonies();
    else if (h === 'churches') await viewChurches();
    else if (h === 'partner') await viewPartner();
    else if (h.startsWith('live-')) await viewLive(h.slice(5));
    else if (h.startsWith('parallel')) await viewParallel(h.slice(9));
    else if (h === 'search-adv' || h.startsWith('search-')) await viewAdvSearch(h === 'search-adv' ? '' : h.slice(7));
    else if (h === 'rainbow') await viewRainbow();
    else if (h === 'written') viewWritten();
    else if (h === 'progress') { await loadConc(); viewProgress(); }
    else if (h === 'devotionals') viewDevotionals();
    else if (h === 'feasts') viewFeasts();
    else if (h === 'teachings' || h.startsWith('teachings-')) viewTeachings(h.slice(10));
    else if (h === 'kingdoms' || h.startsWith('kingdoms-')) viewKingdoms(h.slice(9));
    else if (h === 'distance' || h.startsWith('distance-')) viewDistance(h.slice(9));
    else if (h === 'kids' || h.startsWith('kids-')) viewKids(h.slice(5));
    else if (h.startsWith('friend-')) acceptInvite(h.slice(7));
    else if (h.startsWith('addfriend-')) viewAddFriend(h.slice(10));
    else if (h === 'devnotes') viewDevNotes();
    else if (h.startsWith('present-')) await viewPresent(h.slice(8));
    else if (h.startsWith('embed-')) viewEmbed(h.slice(6));
    else if (h === 'embed') viewEmbedMaker();
    else if (h === 'family') viewFamily();
    else if (h.startsWith('study-')) viewStudy(h.slice(6));
    else if (h.startsWith('fly-')) await viewFly(h.slice(4));
    else if (h.startsWith('strong-')) { await viewStrong(h.slice(7)); track('strongs', h.slice(7).toUpperCase()); }
    else if (h.startsWith('w-')) await viewWiki(h.slice(2));
    else if (h.startsWith('og-')) await viewGaz(h.slice(3));
    else if (byId[h]) await viewPlace(h);
    else viewNotFound();
  } catch (err) { console.error(err); main.insertAdjacentHTML('beforeend', `<div class="wrap"><p class="notice warn">Part of this page failed to load (${esc(err.message)}). Try reloading.</p></div>`); }
  try { applyLang(); } catch {}
  try { addPendingFriend(); } catch {}
  try { helpFab(); } catch {}
  try { tidyUI(main); } catch {}
  try { addAskButtons(); } catch {}
  try { noteRecent(h); } catch {}
  setTimeout(() => { try { featuredPopup(); } catch {} }, 2500);
  main.focus({ preventScroll: true });
}
window.addEventListener('hashchange', render);

/* ---------------- neon finish: cursor spotlight on cards + scroll reveal ---------------- */
document.addEventListener('pointermove', e => { const c = e.target.closest?.('.pcard,.jcard,.ritem,.dcard'); if (!c) return; const r = c.getBoundingClientRect(); c.style.setProperty('--mx', (e.clientX - r.left) + 'px'); c.style.setProperty('--my', (e.clientY - r.top) + 'px'); }, { passive: true });
if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const rvIO = new IntersectionObserver(es => { for (const en of es) if (en.isIntersecting) { en.target.classList.add('in'); rvIO.unobserve(en.target); } }, { rootMargin: '0px 0px -8% 0px' });
  const tagRv = () => $$('.band .sh, .pcard, .jcard, .dcard, .legend5>div, .scard, .sec>.wrap', main).forEach(el => { if (el.dataset.rv) return; el.dataset.rv = 1; const r = el.getBoundingClientRect(); if (r.top < innerHeight) return; el.classList.add('rv'); rvIO.observe(el); });
  new MutationObserver(tagRv).observe(main, { childList: true, subtree: true });
}

/* ======================================================================================
   SIMPLE NAVIGATION (Dec 2026): five places for everything — Home, Bible, Discover, Community, Profile —
   one search for the whole app, and the pages you opened recently. Every older address (#route) still works.
   ====================================================================================== */
const SKIP_RECENT = /^(home|search$|profile|settings|guide|notifications|members|invite|friend-|addfriend-|embed|present-|chat-|user-|help-inbox|pushkeys|discover$|community$|bible$|hub-|fly-)/;
function noteRecent(h) {
  try { if (!h || SKIP_RECENT.test(h) || document.documentElement.classList.contains('gated')) return;
    const t = (document.title || '').replace(/\s+—\s+.*$/, '').trim(); if (!t || /^Just One More Lord/i.test(t) || /not found/i.test(t)) return;
    let R = JSON.parse(localStorage.getItem('jom:recentp') || '[]'); R = [{ h, t, d: Date.now() }, ...R.filter(x => x.h !== h && x.t !== t)].slice(0, 12);
    localStorage.setItem('jom:recentp', JSON.stringify(R)); } catch {}
}
function recentPages(n = 5) { try { return JSON.parse(localStorage.getItem('jom:recentp') || '[]').slice(0, n); } catch { return []; } }
const navCard = ([g, k, t, d]) => `<button class="nextcard" data-go="${esc(g)}"><span class="kicker">${esc(k)}</span><b>${esc(t)}</b>${d ? `<span>${esc(d)}</span>` : ''}</button>`;
const linkTile = ([g, t, d]) => `<button class="tooltile" data-go="${esc(g)}"><b>${esc(t)}</b>${d ? `<span>${esc(d)}</span>` : ''}</button>`;

/* ---------- HOME ---------- */
function homeSearchHTML() {
  return `<form class="homesearch" id="homeSearch" role="search" autocomplete="off"><label class="sr" for="hq">Search the whole app</label>
    <input id="hq" type="search" placeholder="Search a verse, topic or teaching…" spellcheck="false" enterkeyhint="search"><button class="btn" type="submit">Search</button></form>`;
}
function readingNext() {
  const lastK = MY.lastV && MY.last && MY.lastV.startsWith(MY.last + '.') ? MY.lastV : MY.last;
  return lastK ? ['read-' + lastK, 'Continue reading', posLabel(lastK), 'Pick up where you stopped'] : ['read-Jhn.1', 'Start reading', 'The Gospel of John', 'The best place to begin: Jesus, full of grace and truth'];
}
function learningNext() {
  const out = [];
  const sr = SERIES.map(S => [S, (MY.series || {})[S.id] || []]).find(([S, d]) => d.length && d.length < S.days.length);
  if (sr) out.push([`series-${sr[0].id}`, 'Continue learning', sr[0].title, `Day ${sr[1].length + 1} of ${sr[0].days.length}`]);
  const ap = Object.entries(MY.plans || {}).map(([id, s]) => [ALLPLANS.find(j => j.id === id), s]).filter(([j, s]) => j && (s.done || []).length < j.stops.length).sort((a, b) => (b[1].start || 0) - (a[1].start || 0))[0];
  if (ap) { const [j, s] = ap; out.push([`plan-${j.id}`, 'Continue your plan', j.n, `Day ${(s.done || []).length + 1} of ${j.stops.length}`]); }
  return out;
}
function recommendedNext() {
  const out = []; const L1 = MARC[0]?.lessons?.[0];
  if (L1) out.push([`lesson-${L1.id}`, 'Recommended teaching', L1.title, `${L1.sub ? L1.sub + ' · ' : ''}Marc Strydom`]);
  const S0 = SERIES.find(S => !((MY.series || {})[S.id] || []).length) || SERIES[0];
  if (S0) out.push([`series-${S0.id}`, 'Recommended series', S0.title, S0.sub || `${S0.days.length} short daily lessons`]);
  return out;
}
function homeNextHTML() {
  const cards = [readingNext(), ...learningNext(), ...recommendedNext().filter(c => !c[0].startsWith('lesson-'))].slice(0, 3);
  return `<section class="band nextband"><div class="wrap"><h2 class="quickh">Your next step</h2><div class="nextgrid">${cards.map(navCard).join('')}</div></div></section>`;
}
/* the top of Home: Just One More Lord itself, then Marc's series */
function homeJomHTML() {
  const S = MARC[0];
  const series = S ? `<div class="homeseries">${S.cover ? `<button class="hscover" data-go="teachings-strydom" aria-label="${esc(S.title)}"><img src="${esc(S.cover)}" alt="${esc(S.title)}: a teaching series by Marc Strydom" width="900" height="900" loading="lazy"></button>` : ''}
    <div class="hsbody"><p class="kicker">Teaching series · Marc Strydom</p><h2>${esc(S.title)}</h2>
      <div class="hslessons">${S.lessons.map((l, i) => `<button class="hslesson" data-go="lesson-${esc(l.id)}"><span class="kicker">Lesson ${i + 1}</span><b>${esc(l.title)}</b><span>${esc(l.sub || '')}</span></button>`).join('')}</div>
      <div class="linkrow"><button class="btn" data-go="lesson-${esc(S.lessons[0]?.id || '')}">Start Lesson 1</button><button class="btn ghost" data-go="teachings-strydom">All of Marc's teaching</button></div></div></div>` : '';
  return `<section class="band jomband"><div class="wrap">${storyCard()}${series}</div></section>`;
}
/* ---------- "How are you feeling today?": home row of feelings, each opening a finished-work teaching pop-up (data/feelteach.js) ---------- */
const FEELT = window.JOM_FEEL_TEACH || {};
const feelOf = id => ((typeof LOVE === 'object' && LOVE.feel) || []).find(x => x.id === id);
function homeFeelHTML() {
  const L = (window.JOM_FEEL_ORDER || []).map(feelOf).filter(f => f && FEELT[f.id]); if (!L.length) return '';
  return `<section class="band"><div class="wrap"><div class="feelhome"><p class="kicker">It is finished</p><h2>How are you feeling today?</h2>
    <p class="small muted">Tap one. Jesus has already done something about it.</p>
    <div class="feelgrid feelgrid-sm">${L.map(f => `<button class="feelbtn" data-feelpop="${f.id}"><span aria-hidden="true">${f.ic}</span>${esc(FEELT[f.id].q.replace(/\?$/, ''))}</button>`).join('')}</div>
    <div class="linkrow"><button class="btn ghost sm" data-go="feel">More feelings →</button></div></div></div></section>`;
}
/* the teaching itself: story, the finished work, the scripture and a declaration. pop = shown in the pop-up (plain references, so tapping doesn't close it) */
function feelTeachHTML(t, pop) {
  const ref = r => pop ? `<span class="tag">${esc(r)}</span>` : `<button class="chip" data-verse="${esc(r)}">${esc(r)}</button>`;
  return `<div class="feelteach"><h3>The story ${ref(t.sref)}</h3><p>${esc(t.story)}</p>
    <h3>✝ The finished work</h3><p>${esc(t.fw)}</p>
    <blockquote class="feelverse"><p>“${esc(t.vt)}”</p><cite>${pop ? esc(t.vref) : `<button class="inl" data-verse="${esc(t.vref)}">${esc(t.vref)}</button>`} (NKJV)</cite></blockquote>
    ${t.more ? `<h3>📖 ${esc(t.moreH || 'More scriptures')}</h3><div class="feelmore">${t.more.map(([r, v]) => `<p><b>${pop ? esc(r) : `<button class="inl" data-verse="${esc(r)}">${esc(r)}</button>`}</b> “${esc(v)}”</p>`).join('')}</div>` : ''}
    <h3>${esc(t.restH || '🙌 Rest in this')}</h3><p class="feelrest"><i>“${esc(t.rest)}”</i></p></div>`;
}
const feelShare = (f, t) => ({ title: t.q, text: `${t.q}\n\n${t.story}\n\n✝ The finished work: ${t.fw}\n\n“${t.vt}” (${t.vref})\n\n${(t.more || []).map(([r, v]) => `“${v}” (${r})`).join('\n')}${t.more ? '\n\n' : ''}${t.restH || '🙌'} ${t.rest}\n\n`, hash: 'feel-' + f.id });
function feelPopup(id) {
  const f = feelOf(id), t = FEELT[id]; if (!f || !t) return location.hash = 'feel-' + id;
  const b = openDlg(`<p class="kicker">How are you feeling today?</p><h2><span aria-hidden="true">${f.ic}</span> ${esc(t.q)}</h2>${feelTeachHTML(t, true)}
    <div class="linkrow"><button class="btn ghost sm" id="fpsh">${ICON.share} Share</button><button class="btn ghost sm" data-go="feel-${f.id}">More verses & a prayer</button><button class="btn sm" id="fpx">Close</button></div>`, t.q);
  dlgBody.scrollTop = 0;
  $('#fpx', b).onclick = () => dlg.close();
  $('#fpsh', b).onclick = () => shareIt(feelShare(f, t));
  $$('[data-go]', b).forEach(x => x.addEventListener('click', () => { if (dlg.open) dlg.close(); }));
}
function wireFeelPop(root) { $$('[data-feelpop]', root).forEach(b => b.onclick = () => feelPopup(b.dataset.feelpop)); }
function homePrayerHTML() {
  return `<section class="band"><div class="wrap"><div class="praycard"><div><p class="kicker">Prayer</p><h2>Can we pray with you?</h2>
    <p>Share a prayer request on the prayer wall, or send our ministry team a private message.</p></div>
    <div class="linkrow"><button class="btn" data-go="prayer">Share a prayer request</button><button class="btn ghost" data-go="help-prayer">Ask our team to pray</button></div></div></div></section>`;
}
function homeRecentHTML() {
  const R = recentPages(5); if (!R.length) return '';
  return `<section class="band"><div class="wrap"><h2 class="quickh">Recently opened</h2><div class="rlist recentlist">${R.map(x => `<button class="ritem" data-go="${esc(x.h)}"><div><b>${esc(x.t)}</b></div><span class="tag">Open</span></button>`).join('')}</div></div></section>`;
}
function wireHomeSearch() { const f = $('#homeSearch'); if (!f) return; f.onsubmit = e => { e.preventDefault(); doSearch($('#hq').value); }; try { attachSuggest($('#hq')); } catch {} }

/* ---------- DISCOVER (#discover): teachings, series, devotionals, plans, topics and the Bible lands ---------- */
const SUBJECTS = ['Grace', 'Healing', 'Faith', 'Identity in Christ', 'Love of God', 'Prayer', 'Freedom', 'Holy Spirit', 'Forgiveness', 'Peace'];
function viewDiscover() {
  setNav('discover'); document.title = 'Discover — Just One More Lord';
  const learn = learningNext(); let picked = ''; try { const box = document.createElement('div'); box.innerHTML = forYouHTML(); picked = $('.tiles', box)?.outerHTML || ''; } catch {}
  const newest = [MARC[0]?.lessons?.slice(-1)[0] && ['lesson-' + MARC[0].lessons.slice(-1)[0].id, 'New teaching', MARC[0].lessons.slice(-1)[0].title, 'Marc Strydom · Encountering The Radical Love of God'],
    TESTI[0] && ['testimonies', 'New testimony', TESTI[0].title, TESTI[0].who || ''], ...TNOTES.slice(-2).map(n => ['notes-' + n.id, 'Teaching notes', n.title, `${n.topic} · ${TNAME[n.t] || ''}`])].filter(Boolean);
  main.innerHTML = `<section class="band hubband"><div class="wrap">
    <p class="kicker">Learn and grow</p><h1>Discover</h1>
    <p class="lead">Teachings, series, devotionals and reading plans, all through the finished work of Jesus and the love of the Father.</p>
    <form class="homesearch" id="dsearch" role="search" autocomplete="off"><label class="sr" for="dq">Search teachings and topics</label><input id="dq" type="search" placeholder="Search teachings, series, topics…" enterkeyhint="search"><button class="btn" type="submit">Search</button></form>
    <button class="pillstart" data-go="gospel"><span><small>Start here</small>The gospel of grace</span><b aria-hidden="true">→</b></button>
    ${learn.length ? `<h2 class="libh">Continue learning</h2><div class="nextgrid">${learn.map(navCard).join('')}</div>` : ''}
    <h2 class="libh">Browse by subject</h2><div class="chips">${SUBJECTS.map(s => `<button class="chip" data-sq="${esc(s)}">${esc(s)}</button>`).join('')}</div>
    <h2 class="libh">Browse by teacher</h2><div class="teachrow">${TEACHERS.map(t => `<button class="tchip" data-go="teachings-${esc(t.id)}">${t.face ? `<img src="${esc(t.face)}" alt="" loading="lazy">` : `<span class="tini">${esc(t.n.split(' ').map(w => w[0]).join(''))}</span>`}<b>${esc(t.n)}</b></button>`).join('')}</div>
    <h2 class="libh">Teaching series</h2><div class="nextgrid hscroll">${[...MARC.map(S => ['teachings-strydom', 'Marc Strydom', S.title, `${S.lessons.length} lesson${S.lessons.length === 1 ? '' : 's'}`]), ...SERIES.map(S => [`series-${S.id}`, `${S.days.length} days`, S.title, S.sub || ''])].map(navCard).join('')}</div>
    <h2 class="libh">Recommended for you</h2><div class="nextgrid hscroll">${[['grace-minute', 'Today', 'Grace minute', 'A verse, the finished work, a reflection and a prayer'], ['identity', 'Who you are', 'Who you are in Christ', '12 truths and daily declarations'], ...recommendedNext().slice(0, 1)].map(navCard).join('')}</div>
    ${picked ? `<h2 class="libh">Picked for you</h2>${picked}` : ''}
    ${newest.length ? `<h2 class="libh">Recently added</h2><div class="nextgrid hscroll">${newest.map(navCard).join('')}</div>` : ''}
    <h2 class="libh">More to explore</h2>
    ${[['Devotionals and reading plans', [['plans', 'Reading plans', 'John in 21 days, Psalms of hope, the Bible in a year'], ['devotionals', 'Devotionals', 'Short reflections and prayers'], ['daily', 'Daily challenge', 'One question a day'], ['family-devotion', 'Family devotion', '10 minutes for the whole family'], ['memory', 'Scripture memory', 'Learn verses by heart'], ['kids', "Kids' corner", 'Stories, a quiz and colouring']]],
      ['By Scripture', [['grace', 'Grace lens', 'Every chapter through the finished work'], ['hard-verses', 'Verses that scare people', 'Hard verses explained through grace'], ['parables', 'Parables of Jesus', ''], ['miracles', 'Miracles of Jesus', ''], ['names', 'Names of God', ''], ['books', 'Books of the Bible', 'An introduction to all 66']]],
      ['Video teachings and notes', [['teachings', 'All teachings', 'Every teacher, from their official channels'], ['notes', 'Teaching notes', 'Grace, faith, healing, identity, prayer'], ['healing', 'Healing scriptures', 'By his stripes you were healed'], ['testimonies', 'Healing testimonies', 'Watch what Jesus has done']]],
      ['Explore the Bible lands', [['explore', 'Places', 'What each place looks like today'], ['journeys', 'Journeys', 'Abraham, the Exodus, Jesus, Paul'], ['discoveries', 'Discoveries', 'Archaeology, graded honestly'], ['people', 'People of the Bible', '3,000+ people'], ['timeline', 'Timeline', 'Empires, kings and prophets'], ['atlas', 'Atlas', 'Every place on one map']]]]
      .map(([h, xs]) => `<details class="toolgroup"><summary>${esc(h)}<i>${xs.length}</i></summary><div class="tooltiles">${xs.map(linkTile).join('')}</div></details>`).join('')}
    <div class="linkrow" style="margin-top:22px"><button class="btn ghost" data-menu="1">☰ Everything in the app</button></div>
  </div></section>`;
  $('#dsearch').onsubmit = e => { e.preventDefault(); doSearch($('#dq').value); };
  main.onclick = e => { const s = e.target.closest('[data-sq]'); if (s) doSearch(s.dataset.sq); };
}

/* ---------- COMMUNITY (#community): prayer, groups, testimonies, friends, sharing, discussions ---------- */
function communityHubHTML() {
  return `<button class="pillstart" data-go="prayer"><span><small>Prayer wall</small>Share a prayer request</span><b aria-hidden="true">→</b></button>
    <div class="nextgrid">${[['help-prayer', 'Private', 'Ask our team to pray', 'A private message to the ministry team'], ['groups', 'Prayer and church groups', 'Groups', 'Read the same plan and pray together'], ['testimonies', 'Encouragement', 'Testimonies', 'What Jesus has done'], ['friends', 'Friends', 'Friends and messages', 'Add friends, chat and pray for each other']].map(navCard).join('')}</div>
    <details class="toolgroup" style="margin-top:16px"><summary>Share and encourage<i>9</i></summary><div class="tooltiles">${[['love', 'Share the love', 'Ways to share Jesus'], ['blessing', 'Send a blessing', 'A verse card for someone'], ['versepic', 'Verse picture', 'Make and share a verse'], ['gospel-1min', 'The gospel in 1 minute', 'Seven swipes for a friend'], ['invite', 'Invite a friend', 'Your personal link'], ['love-challenge', '30-day love challenge', 'One act of love a day'], ['partner', 'Prayer partner', 'Pray with one person'], ['churches', 'Find a church', 'Grace-teaching churches'], ['church-family', 'Church family', 'Photos and fellowship']].map(linkTile).join('')}</div></details>
    <h2 class="libh">Discussions</h2><p class="muted">Introduce yourself, encourage others and ask questions. Sign in with a free GitHub account to post.</p>`;
}

/* ---------- PROFILE: everything personal in one place ---------- */
function profileQuickHTML() {
  return `<div class="profquick"><p class="kicker">Your things</p><div class="tooltiles">${[['library', 'Saved', 'Verses, highlights, bookmarks and notes'], ['progress', 'Reading progress', 'Chapters read, streaks and badges'], ['series', 'Courses and series', 'The ones you started and finished'], ['journal', 'Journal', 'Your thoughts on Scripture'], ['prayer', 'Prayer journal', 'Your prayers and answers'], ['wrapped', 'My year in the Word', 'Your year at a glance'], ['settings', 'Preferences', 'Theme, text size, language, notifications'], ['help', 'Help', 'Questions or prayer']].map(linkTile).join('')}</div>
    ${recentPages(5).length ? `<p class="kicker" style="margin-top:16px">Recently opened</p><div class="chips">${recentPages(6).map(x => `<button class="chip" data-go="${esc(x.h)}">${esc(x.t)}</button>`).join('')}</div>` : ''}</div>`;
}

/* ---------- BIBLE: the study tools, grouped, shown only when you open a group ---------- */
function bibleToolsHTML() {
  const last = MY.last || 'Jhn.1'; const G = [
    ['Search and compare', [['search-adv', 'Search every verse', 'Words, phrases, Strong\'s numbers'], ['parallel-' + last, 'Compare translations', 'Side by side'], ['topics', 'Topical Bible', '5,000 topics'], ['harmony', 'The four Gospels side by side', '']]],
    ['Greek and Hebrew', [['concordance', "Strong's Concordance", 'The original words and every verse'], ['learn', 'Learn Hebrew and Greek', 'Letters and first words'], ['study', 'Word studies', ''], ['names', 'Names of God', 'With the Hebrew and Greek']]],
    ['Background and commentary', [['books', 'Book introductions', 'All 66 books'], ['dictionary', 'Bible dictionary', 'People, places and words'], ['rainbow', 'Cross-reference rainbow', '340,000 links'], ['prophecy', 'Prophecies fulfilled', ''], ['written', 'When each book was written', ''], ['timeline', 'Timeline', '']]],
    ['Your Bible', [['library', 'Saved, highlights and notes', ''], ['journal', 'Journal', ''], ['memory', 'Scripture memory', ''], ['progress', 'Reading progress and history', ''], ['plans', 'Reading plans', '']]]];
  return `<h2 class="libh">Study tools</h2><p class="muted small">Tap any verse while you read to compare translations, see the Greek or Hebrew, cross references, commentary, add a note, highlight or share.</p>
    ${G.map(([h, xs], i) => `<details class="toolgroup"${i ? '' : ''}><summary>${esc(h)}<i>${xs.length}</i></summary><div class="tooltiles">${xs.map(linkTile).join('')}</div></details>`).join('')}`;
}

/* ---------- ONE SEARCH FOR THE WHOLE APP (#search) ---------- */
async function viewSearch2() {
  setNav(''); let q = state.lastQuery; if (!q) { try { q = sessionStorage.getItem('bpt:q') || ''; } catch {} }
  document.title = `Search: ${q} — Just One More Lord`; await loadConc().catch(() => {});
  const w = sWords(q), rj = (() => { try { return refJump(q); } catch { return null; } })(), ql = q.toLowerCase();
  const row = x => `<button class="ritem" ${x.v ? `data-verse="${esc(x.v)}"` : `data-go="${esc(x.go)}"`}><div><b>${esc(x.t)}</b>${x.sn ? `<span>${esc(String(x.sn).slice(0, 180))}</span>` : ''}</div>${x.tag ? `<span class="tag">${esc(x.tag)}</span>` : ''}</button>`;
  const app = (() => { try { return appIndex().map(x => ({ ...x, s: sScore(w, x.t, x.body) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s); } catch { return []; } })();
  const isTeach = x => /^Teaching|^Marc Strydom/.test(x.k), isSeries = x => / · day \d+$/.test(x.k), isPrayer = x => /^Verses and a prayer|^Scary verse/.test(x.k), isTool = x => x.k === 'Tool in the app';
  const C = [];
  C.push(['bible', 'Bible verses', rj ? [{ go: rj.go, t: 'Open ' + rj.ref, sn: 'Go straight to the passage', tag: 'Passage' }] : [], !!(rj || w.length)]);
  let topics = []; try { const idx = await topicIndex(); topics = topicMatches(q, idx, 8).map(r => ({ go: 'topic-' + encodeURIComponent(r[0]), t: tcase(r[0]), sn: `${r[1]} verses in Nave's Topical Bible`, tag: 'Topic' })); } catch {}
  C.push(['topics', 'Biblical topics', topics]);
  let words = []; try { words = concSearch(q).slice(0, 6).map(({ k }) => { const L = lexOf(k); return L ? { go: 'strong-' + k, t: `${L[0]} · ${L[1]}`, sn: `${k[0] === 'H' ? 'Hebrew' : 'Greek'} · ${L[3] || ''}`, tag: k } : null; }).filter(Boolean); } catch {}
  C.push(['words', 'Greek and Hebrew words', words]);
  const teachers = TEACHERS.filter(t => w.length && w.every(x => norm(t.n + ' ' + (t.org || '')).includes(x))).map(t => ({ go: 'teachings-' + t.id, t: t.n, sn: t.org, tag: 'Teacher' }));
  C.push(['teach', 'Teachings and teachers', [...teachers, ...app.filter(isTeach).slice(0, 8).map(x => ({ go: x.go, t: x.t, sn: x.k, tag: 'Teaching' }))]]);
  const seriesTitles = SERIES.filter(S => w.length && sScore(w, S.title, S.sub)).map(S => ({ go: 'series-' + S.id, t: S.title, sn: S.sub, tag: 'Series' }));
  C.push(['series', 'Series and courses', [...seriesTitles, ...app.filter(isSeries).slice(0, 8).map(x => ({ go: x.go, t: x.t, sn: x.k, tag: 'Lesson' }))]]);
  const devos = Object.entries(DEVOS).filter(([id, d]) => w.length && sScore(w, d[0], d.slice(1).join(' ') + ' ' + (byId[id]?.n || ''))).slice(0, 5).map(([id, d]) => ({ go: 'devotionals', t: d[0], sn: byId[id]?.n || '', tag: 'Devotional' }));
  C.push(['devo', 'Devotionals and prayer', [...app.filter(isPrayer).slice(0, 6).map(x => ({ go: x.go, t: x.t, sn: x.k, tag: 'Prayer' })), ...devos]]);
  const testi = TESTI.filter(t => w.length && sScore(w, t.title, [t.who, t.kind, t.sum].join(' '))).slice(0, 5).map(t => ({ go: 'testimonies', t: t.title, sn: t.who, tag: 'Testimony' }));
  C.push(['community', 'Community', testi]);
  C.push(['more', 'More in the app', app.filter(x => !isTeach(x) && !isSeries(x) && !isPrayer(x)).slice(0, 8).map(x => ({ go: x.go, t: x.t, sn: isTool(x) ? x.body : x.k, tag: isTool(x) ? 'Tool' : x.k.split(' · ')[0] }))]);
  let r = { places: [], discs: [] }; try { r = searchAll(q); } catch {}
  C.push(['places', 'Places and archaeology', [...r.places.slice(0, 6).map(x => ({ go: 'place-' + x.p.id, t: x.p.n, sn: x.p.sum || x.p.mn || '', tag: 'Place' })), ...r.discs.slice(0, 4).map(x => ({ go: 'disc-' + x.d.id, t: x.d.n, sn: byId[x.d.place]?.n || '', tag: 'Discovery' }))]]);
  let mine = []; try { mine = searchMine(q).map(x => ({ ...x, tag: x.k.split(' #')[0] })); } catch {}
  C.push(['mine', 'Yours', mine]);
  let best = []; try { best = answerSearch(q).slice(0, 3); } catch {}
  main.innerHTML = `<section class="band"><div class="wrap searchwrap"><p class="kicker">Search everything</p>
    <h1 class="searchh">${q ? `Results for “${esc(q)}”` : 'Search'}</h1>
    <div class="chips sfilters" role="group" aria-label="Show results for"></div>
    ${best.length ? `<div class="scat" data-cat="best"><h2 class="libh">Best answers</h2><div class="rlist">${best.map(x => row({ go: x.go, t: x.title, sn: x.snippet, tag: x.kind })).join('')}</div></div>` : ''}
    ${C.map(([id, h, xs, keep]) => `<div class="scat" data-cat="${id}"${xs.length || keep ? '' : ' hidden'}><h2 class="libh">${esc(h)}</h2><div class="rlist" id="sc-${id}">${xs.map(row).join('')}</div></div>`).join('')}
    <p class="muted small" id="snone" hidden>${q ? `Nothing found for “${esc(q)}”.` : 'What are you looking for?'} Try a shorter word, a Bible reference like John 3:16, or a subject like grace.</p>
    <details class="toolgroup" style="margin-top:22px"><summary>More places named in the Bible and Wikipedia</summary><div id="gazres"></div><div id="wres" class="rlist"></div></details>
  </div></section>`;
  try { $('#q').value = q; } catch {}
  const chips = () => { const cats = $$('.scat', main).filter(c => !c.hidden && $('.rlist', c)?.children.length); $('#snone').hidden = cats.length > 0;
    $('.sfilters').innerHTML = cats.length > 1 ? `<button class="chip" data-sf="" aria-pressed="true">All</button>${cats.map(c => `<button class="chip" data-sf="${c.dataset.cat}" aria-pressed="false">${esc($('h2', c).textContent)} · ${$('.rlist', c).children.length}</button>`).join('')}` : ''; };
  main.onclick = e => { const b = e.target.closest('[data-sf]'); if (!b) return; const f = b.dataset.sf; $$('[data-sf]', main).forEach(x => x.setAttribute('aria-pressed', x === b)); $$('.scat', main).forEach(c => c.classList.toggle('sfoff', !!f && c.dataset.cat !== f)); };
  chips(); window.__schips = chips;
  // Bible verses (whole Bible text, loaded once)
  if (w.length) { const host = $('#sc-bible'); host.insertAdjacentHTML('beforeend', '<p class="muted small" id="sbload"><span class="spin sk-on"></span> Searching every verse…</p>');
    webAll().then(all => { const ws = norm(q).split(' ').filter(Boolean); const hits = all.filter(([, , , t]) => { const n = ' ' + norm(t) + ' '; return ws.every(x => n.includes(' ' + x + ' ')); });
      $('#sbload')?.remove(); host.insertAdjacentHTML('beforeend', hits.slice(0, 6).map(([c, ch, v, t]) => row({ go: `read-${c}.${ch}.${v}`, t: `${conc.byCode[c]?.name || c} ${ch}:${v}`, sn: t, tag: 'Verse' })).join('')
        + (hits.length ? `<button class="ritem more" data-go="search-${encodeURIComponent(q)}"><div><b>See all ${hits.length.toLocaleString()} verses</b><span>Filter by book, phrase or testament</span></div></button>` : ''));
      $('.scat[data-cat=bible]').hidden = !host.children.length; chips(); })
    .catch(() => { $('#sbload')?.remove(); host.insertAdjacentHTML('beforeend', row({ go: 'search-' + encodeURIComponent(q), t: `Search every Bible verse for “${q}”`, sn: 'Opens the full Bible search', tag: 'Verses' })); $('.scat[data-cat=bible]').hidden = false; chips(); }); }
  // the older live lookups (all places named in the Bible, Wikipedia), kept inside "More"
  try { const gr = $('#gazres'); const res = (r.gaz || []).slice(0, 10); gr.innerHTML = res.length ? `<div class="rlist">${res.map(x => `<button class="ritem" data-go="og-${x.g.i}"><div><b>${esc(x.g.f)}</b><span>${esc(x.g.t)} · ${x.g.vc} verse${x.g.vc === 1 ? '' : 's'}</span></div></button>`).join('')}</div>` : ''; } catch {}
  try { if (q && navigator.onLine !== false) wikiSearch?.(q).then(list => { const wr = $('#wres'); if (wr && list?.length) wr.innerHTML = list.slice(0, 6).map(x => `<button class="ritem" data-go="w-${encodeURIComponent(x.title)}"><div><b>${esc(x.title)}</b><span>Wikipedia</span></div></button>`).join(''); }).catch(() => {}); } catch {}
}

/* ---------- verse actions: the four everyday ones up front, study and more tucked away ---------- */
function simplifyVerseTools(root = document) {
  $$('.vtools:not([data-simple])', root).forEach(t => { t.dataset.simple = 1;
    const P = k => $(`[data-act="${k}"]`, t), keepUp = [P('save'), $('.hlrow', t), P('share')].filter(Boolean);
    const study = [P('cmp'), P('il'), P('xr'), P('cmt'), P('awmi'), $('[data-go^="deep-"]', t), $('a.pill[href*="nkjv"], a.pill[target]', t)].filter(Boolean);
    const more = $$('.pill', t).filter(b => !keepUp.includes(b) && !study.includes(b));
    if (!P('il')) { const b = document.createElement('button'); b.className = 'pill'; b.dataset.act = 'il'; b.textContent = 'Greek / Hebrew words'; study.splice(1, 0, b); }
    const lab = $('[data-go^="deep-"]', t); if (lab) lab.textContent = "Cross references and connections";
    t.innerHTML = ''; keepUp.forEach(x => t.append(x));
    const mk = (title, xs) => { const d = document.createElement('details'); d.className = 'vmore'; d.innerHTML = `<summary>${title}</summary><div class="vmorein"></div>`; xs.forEach(x => $('.vmorein', d).append(x)); return d; };
    t.append(mk('Study this verse', study)); if (more.length) t.append(mk('More', more));
    t.addEventListener('click', async e => { const b = e.target.closest('[data-act="il"]'); if (!b) return; e.stopPropagation(); const box = t.parentElement; const old = $('.ilbox', box); if (old) { old.remove(); return; }
      const c = document.createElement('div'); c.className = 'ilbox'; c.innerHTML = '<p class="muted small"><span class="spin sk-on"></span>Loading the original words…</p>'; t.after(c);
      try { c.innerHTML = (await interlinearHTML(t.dataset.ref)) || '<p class="muted small">The word-by-word view is not available for this verse.</p>'; } catch { c.innerHTML = '<p class="muted small">The word-by-word view could not be loaded.</p>'; } }, true);
  });
}
new MutationObserver(() => { try { simplifyVerseTools(); } catch {} }).observe(document.body, { childList: true, subtree: true });

/* ---------- phone layout: bottom tab bar + full menu ---------- */
/* ---------- the Menu: a few big tiles, then every feature grouped, with a search ---------- */
const MENU_EXTRA = {
  'about-us': ['About us', 'Our story: Marc, Harvest Church and the heart behind Just One More Lord.'],
  series: ['Grace series', 'Daily lessons: law and grace, rest, giving from grace, God is good, and Jesus-consciousness.'],
  explore: ['Explore the Bible lands', 'Featured places, how the evidence is graded, journeys and all the places.'], atlas: ['Atlas', 'Every Bible place on one map.'], journeys: ['Journeys', 'Abraham, the Exodus, Jesus, Paul and the apostles, route by route.'],
  discoveries: ['Archaeological discoveries', 'Finds from the Bible lands, each graded honestly.'], museums: ['Where to see Bible finds', 'Museums that hold the discoveries today.'], gospel: ['The gospel of grace', 'Start here: the foundations this app is built on.'],
  healing: ['Healing scriptures', 'By his stripes you were healed: promises to read, speak and listen to.'], notes: ['Teaching notes', 'Notes on grace, healing and faith from the teachers.'], stories: ['Bible stories through grace', 'Stories of real people meeting the love of God.'],
  feel: ['When you feel…', 'Truth, verses and a prayer for fear, loneliness, guilt, grief and more.'], 'love-letter': ['A love letter from the Father', 'God\'s heart for you, line by line from Scripture.'], 'gospel-1min': ['The gospel in 1 minute', 'Seven swipes to send to a friend.'],
  blessing: ['Send a blessing', 'A verse card for someone who is sick, grieving or celebrating.'], 'share-faith': ['How to share your faith', 'Love first, tell your story, offer to pray.'], 'pray-sick': ['Praying for the sick', 'How Jesus healed, and how you can pray too.'],
  'love-challenge': ['30-day love challenge', 'One small act of love a day.'], flyer: ['QR code & flyer', 'Let people open the app with their camera.'], gallery: ['Gallery', 'Baptisms, Sundays, men\'s group and fellowship.'],
  profile: ['My profile', 'Your name, photo, bio and account.'], settings: ['Settings', 'Theme, text size, language and notifications.'], about: ['About & sources', 'Where everything in the app comes from.'], progress: ['My progress', 'Chapters read, streaks and badges.'],
  harmony: ['The four Gospels side by side', 'Every event in the life of Jesus across the Gospels.'], prophecy: ['Prophecies fulfilled', 'Old Testament promises and how Jesus fulfilled them.'], dictionary: ['Bible dictionary', 'Look up people, places and words.'], topics: ['Topical Bible', 'Every verse on a subject.']
};
const MENU_GROUPS = [
  ['bible', 'Read & study', ['read', 'books', 'study', 'concordance', 'learn', 'dictionary', 'topics', 'harmony', 'prophecy', 'library', 'journal']],
  ['cross', 'Grace', ['gospel', 'grace-minute', 'series', 'grace', 'identity', 'receive', 'hard-verses', 'healing', 'freedom', 'feel', 'love-letter', 'names', 'miracles', 'parables', 'stories', 'teachings', 'notes']],
  ['plans', 'Grow daily', ['plans', 'daily', 'memory', 'prayer', 'devotionals', 'fasting', 'progress', 'wrapped', 'family-devotion', 'kids', 'quiz', 'battle']],
  ['heart', 'Connect', ['friends', 'messages', 'groups', 'partner', 'testimonies', 'churches', 'church-family', 'community', 'gallery']],
  ['map', 'Explore the Bible lands', ['explore', 'atlas', 'places', 'journeys', 'fly', 'discoveries', 'museums', 'people', 'family', 'timeline', 'chronology', 'kingdoms', 'jerusalem', 'tabernacle', 'distance', 'near', 'feasts', 'measures']],
  ['share', 'Share the love', ['love', 'invite', 'gospel-1min', 'versepic', 'blessing', 'share-faith', 'pray-sick', 'love-challenge', 'flyer', 'embed']],
  ['user', 'Me & help', ['profile', 'settings', 'help', 'about-us', 'install', 'guide', 'about', 'devnotes']]
];
function menuAllHTML() {
  const T = toolInfo();
  const row = id => { const x = T[id] || (MENU_EXTRA[id] && [id, ...MENU_EXTRA[id]]); if (!x) return ''; return `<button class="mrow" data-go="${x[0]}" data-s="${esc((x[1] + ' ' + x[2]).toLowerCase())}"><b>${esc(x[1])}</b><span>${esc(x[2])}</span></button>`; };
  return `<input class="gfind menufind" id="menuFind" type="search" placeholder="🔎 Find anything in the app" aria-label="Find a feature">
    ${MENU_GROUPS.map(([ic, h, ids]) => `<details class="mgroup"><summary>${ico(ic)}${esc(h)}<i>${ids.filter(i => T[i] || MENU_EXTRA[i]).length}</i></summary><div class="mrows">${ids.map(row).join('')}</div></details>`).join('')}
    <p class="small muted" id="menuNone" hidden>Nothing found. Try another word, or tap Need help? to ask us.</p>`;
}
(() => { const sheet = $('#menuSheet'), btn = $('#menuBtn'); if (!sheet || !btn) return;
  const open = on => { sheet.hidden = !on; btn.setAttribute('aria-expanded', on); document.body.classList.toggle('menuopen', on); };
  fillIcons(); { const g = $('.menugrid', sheet); if (g) { g.outerHTML = `<div id="menuFindSlot"></div>${pillarCards('pillgrid menupills')}<div class="menume"><button data-go="profile">My profile</button><button data-go="settings">Settings</button><button data-go="help">Need help?</button></div><p class="kicker" style="margin:14px 0 6px">Every tool, by section</p>`; } }
  const all = $('#menuAll'); if (all) { all.innerHTML = menuAllHTML(); const f = $('#menuFind'); const slot = $('#menuFindSlot'); if (slot) slot.replaceWith(f);
    f.oninput = () => { const q = f.value.trim().toLowerCase(); let n = 0; $$('#menuSheet .menupills, #menuSheet .menume').forEach(x => x.hidden = !!q); $$('#menuAll .mgroup').forEach(g => { let k = 0; $$('.mrow', g).forEach(r => { const ok = !q || r.dataset.s.includes(q); r.hidden = !ok; if (ok) k++; }); g.hidden = !k; g.open = !!q && k > 0; n += k; }); $('#menuNone').hidden = n > 0; }; }
  document.addEventListener('click', e => { if (e.target.closest('[data-menu]')) open(true); if (e.target.closest('[data-welcome]')) showWelcome(0); });
  btn.onclick = () => open(sheet.hidden); $('#menuX').onclick = () => open(false);
  sheet.addEventListener('click', e => { if (e.target === sheet || e.target.closest('[data-go]')) open(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !sheet.hidden) open(false); });
  const mark = () => { const h = (location.hash.slice(1) || 'home').split('-')[0]; const map = { read: 'read', bible: 'read', parallel: 'read', deep: 'read', concordance: 'read', strong: 'read', search: '', discover: 'discover', gospel: 'discover', grace: 'discover', teachings: 'discover', notes: 'discover', lesson: 'discover', series: 'discover', plans: 'discover', plan: 'discover', devotionals: 'discover', community: 'community', prayer: 'community', testimonies: 'community', groups: 'community', group: 'community', friends: 'community', messages: 'community', chat: 'community', love: 'community', profile: 'profile', library: 'profile', settings: 'profile', progress: 'profile', journal: 'profile', home: 'home', '': 'home' };
    $$('#tabbar [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === map[h])); open(false); };
  window.addEventListener('hashchange', mark); mark();
  setInterval(() => { const t = $('#tabMsg'); if (t) { const n = typeof MSG === 'object' ? MSG.unread : 0; t.textContent = n ? (n > 9 ? '9+' : n) : ''; } }, 2000);
})();
isLive(); render();
}
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches?.('[role=link][data-go]')) { e.preventDefault(); e.target.click(); } });


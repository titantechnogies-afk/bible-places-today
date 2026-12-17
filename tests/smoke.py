"""Smoke test: opens the main screens on a phone-sized and a desktop-sized window and fails if the app throws a JavaScript error.
Run: python3 -m http.server 8765 &  then  python3 tests/smoke.py"""
import sys, os
from playwright.sync_api import sync_playwright
BASE = os.environ.get('BASE', 'http://localhost:8765/')
ROUTES = ['home', 'discover', 'search', 'explore', 'atlas', 'journeys', 'discoveries', 'read-Jhn.3', 'read-Mal.3', 'concordance', 'people', 'timeline', 'study', 'grace',
          'plans', 'quiz', 'library', 'teachings', 'lesson-not-your-past', 'lesson-called-by-name', 'community', 'books', 'tabernacle', 'learn', 'daily', 'notifications', 'settings', 'profile', 'prayer', 'kids', 'parallel-Jhn.3', 'search-adv', 'rainbow', 'written', 'progress', 'friends', 'testimonies', 'churches', 'partner', 'wrapped', 'journal', 'journal-John%203%3A16', 'grace-minute', 'gospel', 'identity', 'healing', 'notes', 'notes-healing', 'notes-olivier-finished', 'stories', 'stories-jonathan-peter', 'guide', 'members', 'invite', 'messages', 'team', 'user-bbbbbbbb-0000-0000-0000-00000000000b', 'chat-bbbbbbbb-0000-0000-0000-00000000000b', 'friend-notes-u2', 'help', 'help-prayer', 'gallery', 'addfriend-ABC123-Jacques', 'install', 'install-android', 'freedom', 'help-inbox', 'love', 'gospel-1min', 'share-faith', 'love-letter', 'blessing', 'feel', 'feel-hopeless', 'feel-money', 'feel-lonely', 'love-challenge', 'pray-sick', 'flyer', 'church-family', 'receive', 'receive-spirit', 'miracles', 'miracles-lazarus', 'parables', 'parables-prodigal', 'names', 'names-rapha', 'measures', 'hard-verses', 'about-us', 'series', 'series-law-grace', 'series-jesus-conscious-7', 'hard-verses-heb6', 'hard-verses-earn', 'read-Heb.6', 'place-smyrna', 'place-emmaus', 'read-Gen.1', 'read-Rev.22', 'hub-read', 'hub-grace', 'hub-grow', 'hub-connect', 'hub-explore', 'hub-share', 'plan-john21', 'bible', 'versepic-Romans%208%3A28-39', 'deep-Mat.3.4', 'ask-Mat.3.4']
bad = []
with sync_playwright() as pw:
    exe = next((p for p in ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'] if os.path.exists(p)), None)
    b = pw.chromium.launch(executable_path=exe) if exe else pw.chromium.launch()
    for vp in [{'width': 390, 'height': 844}, {'width': 1366, 'height': 900}]:
        p = b.new_page(viewport=vp); errs = []
        p.on('pageerror', lambda e: errs.append(str(e)))
        for r in ROUTES:
            n = len(errs)
            try: p.goto(BASE + '#' + r, wait_until='domcontentloaded', timeout=30000); p.wait_for_timeout(1800)
            except Exception as e:
                if 'REFUSED' in str(e): bad.append((vp['width'], r, ['server not reachable'])); break
                print('slow:', r, str(e)[:80]); continue
            if len(errs) > n: bad.append((vp['width'], r, errs[n:]))
            if 'Not found' in (p.text_content('main') or '')[:200]: bad.append((vp['width'], r, ['route shows Not found']))
            w = p.evaluate('document.documentElement.scrollWidth')
            if w > vp['width'] + 2: bad.append((vp['width'], r, [f'page is wider than the screen ({w}px)']))
        p.close()
    b.close()
for x in bad: print('FAIL', x)
print('smoke test:', 'FAILED' if bad else 'passed', f'({len(ROUTES)} screens x 2 sizes)')
sys.exit(1 if bad else 0)

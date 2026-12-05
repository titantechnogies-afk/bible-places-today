"""Build the downloadable PDFs for every lesson in data/strydom.js (Marc Strydom's teachings).

Output: downloads/lessons/<lesson-id>.pdf       — the short overview (every lesson)
        downloads/lessons/<lesson-id>-full.pdf  — the full teaching, with the quiz and answers (lessons that have "full")
The lesson page links to both with Download buttons.
Run: python3 tools/build-lesson-pdf.py   (needs reportlab: pip install reportlab)
The PDFs are committed to the repo too, so the site still has them if this step is skipped on deploy.
"""
import json, os, re, sys
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.colors import HexColor
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_CENTER
from reportlab.platypus import (BaseDocTemplate, PageTemplate, Frame, Paragraph, Spacer, Image,
                                KeepTogether, ListFlowable, ListItem, Table, TableStyle)
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'downloads', 'lessons')
SITE = 'titantechnogies-afk.github.io/bible-places-today'

FD = '/usr/share/fonts/truetype/dejavu/'
for name, f in [('Serif', 'DejaVuSerif.ttf'), ('Serif-B', 'DejaVuSerif-Bold.ttf'), ('Serif-I', 'DejaVuSerif-Italic.ttf'),
                ('Sans', 'DejaVuSans.ttf'), ('Sans-B', 'DejaVuSans-Bold.ttf')]:
    pdfmetrics.registerFont(TTFont(name, FD + f))
pdfmetrics.registerFontFamily('Serif', normal='Serif', bold='Serif-B', italic='Serif-I', boldItalic='Serif-B')

INK, TEAL, GOLD, MUTE = HexColor('#10232c'), HexColor('#00799a'), HexColor('#a8740b'), HexColor('#5b6f78')
S = {
    'kicker': ParagraphStyle('k', fontName='Sans-B', fontSize=9, leading=12, textColor=TEAL, spaceAfter=4),
    'title': ParagraphStyle('t', fontName='Serif-B', fontSize=26, leading=31, textColor=INK, spaceAfter=4),
    'sub': ParagraphStyle('s', fontName='Serif-I', fontSize=15, leading=20, textColor=GOLD, spaceAfter=10),
    'lead': ParagraphStyle('l', fontName='Serif', fontSize=12, leading=18, textColor=INK, spaceAfter=8),
    'h2': ParagraphStyle('h2', fontName='Sans-B', fontSize=14, leading=19, textColor=TEAL, spaceBefore=14, spaceAfter=6, keepWithNext=1),
    'h3': ParagraphStyle('h3', fontName='Sans-B', fontSize=11, leading=15, textColor=INK, spaceBefore=6, spaceAfter=3, keepWithNext=1),
    'p': ParagraphStyle('p', fontName='Serif', fontSize=11.5, leading=17, textColor=INK, spaceAfter=7),
    'quote': ParagraphStyle('q', fontName='Serif-I', fontSize=11.5, leading=17, textColor=INK),
    'ref': ParagraphStyle('r', fontName='Sans-B', fontSize=9, leading=12, textColor=GOLD, spaceBefore=3),
    'decl': ParagraphStyle('d', fontName='Serif-I', fontSize=12.5, leading=19, textColor=INK),
    'small': ParagraphStyle('sm', fontName='Sans', fontSize=8.5, leading=11, textColor=MUTE, alignment=TA_CENTER),
}

def esc(t):
    return (t or '').replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')

def boxed(flows, bg, line):
    t = Table([[flows]], colWidths=[None])
    t.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, -1), bg), ('LINEBEFORE', (0, 0), (0, -1), 3, line),
                           ('LEFTPADDING', (0, 0), (-1, -1), 12), ('RIGHTPADDING', (0, 0), (-1, -1), 10),
                           ('TOPPADDING', (0, 0), (-1, -1), 8), ('BOTTOMPADDING', (0, 0), (-1, -1), 8)]))
    return t

def footer(c, doc):
    c.saveState(); c.setFont('Sans', 8); c.setFillColor(MUTE)
    c.drawString(20 * mm, 12 * mm, f'{doc.lesson_title} · Marc Strydom · Just One More Lord')
    c.drawRightString(A4[0] - 20 * mm, 12 * mm, f'Page {doc.page}')
    c.restoreState()

def build(series, idx, l):
    path = os.path.join(OUT, l['id'] + '.pdf')
    doc = BaseDocTemplate(path, pagesize=A4, leftMargin=20 * mm, rightMargin=20 * mm, topMargin=18 * mm, bottomMargin=20 * mm,
                          title=f"{l['title']}: {l['sub']} (overview)", author='Marc Strydom', subject=series['title'], creator='Just One More Lord')
    doc.lesson_title = l['title']
    doc.addPageTemplates([PageTemplate(frames=[Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height, id='f')], onPage=footer)])
    st = []
    logo = os.path.join(ROOT, 'img', 'logo-sm.png')
    if os.path.exists(logo):
        im = Image(logo, width=22 * mm, height=22 * mm * 597 / 475); im.hAlign = 'LEFT'; st += [im, Spacer(1, 6)]
    ov = l.get('overview') or {'intro': l['sum'], 'points': [], 'takeaway': ''}
    st += [Paragraph(esc(f"{series['title']} · Lesson {idx + 1} · Marc Strydom").upper(), S['kicker']),
           Paragraph(esc(l['title']), S['title']), Paragraph(esc(l['sub']), S['sub']),
           Paragraph(f"<b>Lesson overview.</b> Main scripture: <b>{esc(l['main'])}</b>", S['lead']),
           Paragraph(esc(ov['intro']), S['lead'])]
    if ov['points']: st.append(Paragraph('Key points', S['h2']))
    for n, (h, ref, txt) in enumerate(ov['points'], 1):
        st.append(KeepTogether([Paragraph(f"{n}. {esc(h)}" + (f"  <font name='Sans' color='#a8740b' size='9'>{esc(ref)}</font>" if ref else ''), S['h3'])]
                               + ([Paragraph(esc(txt), S['p'])] if txt else [])))
    st += [Paragraph('Declaration', S['h2']), boxed([Paragraph(esc(l['decl']), S['decl'])], HexColor('#fbf5e6'), GOLD)]
    st.append(KeepTogether([Paragraph('To think about', S['h2']),
                            ListFlowable([ListItem(Paragraph(esc(q), S['p'])) for q in l['qs']], bulletType='1', leftIndent=16)]))
    st.append(KeepTogether(([Paragraph('Takeaway', S['h2']), boxed([Paragraph(esc(ov['takeaway']), S['quote'])], HexColor('#eef8fb'), TEAL)] if ov['takeaway'] else [])
                           + [Spacer(1, 14), Paragraph(f'Free on the Just One More Lord app: {SITE}', S['small'])]))
    doc.build(st)
    return path

def build_full(series, idx, l):
    path = os.path.join(OUT, l['id'] + '-full.pdf')
    doc = BaseDocTemplate(path, pagesize=A4, leftMargin=20 * mm, rightMargin=20 * mm, topMargin=18 * mm, bottomMargin=20 * mm,
                          title=f"{l['title']}: {l['sub']} (full teaching)", author='Marc Strydom', subject=series['title'], creator='Just One More Lord')
    doc.lesson_title = l['title']
    doc.addPageTemplates([PageTemplate(frames=[Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height, id='f')], onPage=footer)])
    st = []
    logo = os.path.join(ROOT, 'img', 'logo-sm.png')
    if os.path.exists(logo):
        im = Image(logo, width=22 * mm, height=22 * mm * 597 / 475); im.hAlign = 'LEFT'; st += [im, Spacer(1, 6)]
    st += [Paragraph(esc(f"{series['title']} · Lesson {idx + 1} · Marc Strydom").upper(), S['kicker']),
           Paragraph(esc(l['title']), S['title']), Paragraph(esc(l['sub']), S['sub']),
           Paragraph(f"<b>Full teaching.</b> Main scripture: <b>{esc(l['main'])}</b>", S['lead']),
           Paragraph(esc(l['sum']), S['lead'])]
    for h, items in l['full']:
        st.append(Paragraph(esc(h), S['h2']))
        for it in items:
            if isinstance(it, str): st.append(Paragraph(esc(it), S['p']))
            elif it.get('q'): st += [boxed([Paragraph('“' + esc(it['q']) + '”', S['quote']), Paragraph(esc(it['r']) + ' (NKJV)', S['ref'])], HexColor('#eef8fb'), TEAL), Spacer(1, 8)]
            elif it.get('read'): st.append(Paragraph(f"<b>Read:</b> <font color='#a8740b'>{esc(it['read'])}</font>", S['p']))
            elif it.get('list'): st.append(ListFlowable([ListItem(Paragraph(esc(x), S['p']), leftIndent=12) for x in it['list']], bulletType='bullet', leftIndent=14, bulletColor=TEAL))
    st += [Paragraph('Closing declaration', S['h2']), boxed([Paragraph(esc(l['decl']), S['decl'])], HexColor('#fbf5e6'), GOLD)]
    if l.get('scriptures'):
        st.append(Paragraph('Scriptures for the evening', S['h2']))
        for h, refs in l['scriptures']: st.append(Paragraph(f"<b>{esc(h)}:</b> " + esc(' · '.join(refs)), S['p']))
    st.append(KeepTogether([Paragraph(esc(l.get('qsTitle') or 'To think about'), S['h2']),
                            ListFlowable([ListItem(Paragraph(esc(q), S['p'])) for q in l['qs']], bulletType='1', leftIndent=16)]))
    if l.get('quiz'):
        st.append(Paragraph('Test your understanding', S['h2']))
        st.append(Paragraph('Circle the best answer for each question. The answers are at the end.', S['p']))
        key = []
        for n, q in enumerate(l['quiz'], 1):
            opts = [q['a']] + q['o'][:3]
            order = sorted(range(4), key=lambda k: (n * 7 + k * 5) % 4)  # fixed mix so the right answer is not always A
            letters = 'ABCD'; right = letters[order.index(0)]; key.append(f"{n}. {right}")
            st.append(KeepTogether([Paragraph(f"{n}. {esc(q['q'])}", S['h3'])] + [Paragraph(f"{letters[j]}. {esc(opts[k])}", S['p']) for j, k in enumerate(order)]))
        st.append(KeepTogether([Paragraph('Answers', S['h2']), Paragraph('   '.join(key), S['p'])]))
    st += [Spacer(1, 14), Paragraph(f'Free on the Just One More Lord app: {SITE}', S['small'])]
    doc.build(st)
    return path

def main():
    src = open(os.path.join(ROOT, 'data', 'strydom.js'), encoding='utf-8').read()
    data = json.loads(re.search(r'window\.JOM_MARC\s*=\s*(\[.*\])\s*;?\s*$', src, re.S).group(1))
    os.makedirs(OUT, exist_ok=True)
    for s in data:
        for i, l in enumerate(s['lessons']):
            print('built', os.path.relpath(build(s, i, l), ROOT))
            if l.get('full'): print('built', os.path.relpath(build_full(s, i, l), ROOT))

if __name__ == '__main__':
    main()

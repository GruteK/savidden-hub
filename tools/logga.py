#!/usr/bin/env python3
"""Genererar hubbens logga "Kretskort" (Niklas valde förslag 6, 2026-12-19).

Skriver web/icons/logo.svg (statisk, fasta färger), web/icons/logo-anim.svg (läggs in i sidan av web/logga.js
och animeras med CSS i styles.css) och web/icons/icon.svg (appikon). Texten "savidden.hub" görs om till path
från JetBrains Mono Medium (OFL, se web/icons/logo-jetbrainsmono-OFL.txt) så att inga webbfonter behövs.
Kör: pip install fonttools && python3 tools/logga.py [sökväg till JetBrainsMono-Medium.ttf]
"""
import os, sys
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

ROT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'web', 'icons')
TTF = sys.argv[1] if len(sys.argv) > 1 else '/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Medium.ttf'
TEXT, STORLEK, X0, BAS = 'savidden.hub', 27, 72, 40
GRON, VIT = '#39FF88', '#F2F2F2'

# Kretsmärket: S och H som ledningsbanor; noderna är ringar och banorna slutar vid ringkanten
SPAR = [
  'M36.8 14H18Q12 14 12 20V24Q12 30 18 30H30Q36 30 36 36V40Q36 46 30 46H8.2',  # S
  'M44 11.2V52',   # H vänster
  'M44 30H58',     # H mitt
  'M58 14V42.8',   # H höger
]
NODER = [(40, 14), (5, 46), (44, 8), (58, 46)]

font = TTFont(TTF)
gs, cmap, upm = font.getGlyphSet(), font.getBestCmap(), font['head'].unitsPerEm
skala = STORLEK / upm

def bokstav(ch, x):
    pen = SVGPathPen(gs, lambda v: ('%.1f' % v).rstrip('0').rstrip('.'))
    namn = cmap[ord(ch)]
    gs[namn].draw(TransformPen(pen, (skala, 0, 0, -skala, x, BAS)))
    return pen.getCommands(), gs[namn].width * skala

bokst, x = [], X0
for ch in TEXT:
    d, w = bokstav(ch, x)
    bokst.append((ch, d)); x += w
MARK_X = x + 4          # markören efter texten
BREDD = MARK_X + 14
punkt = TEXT.index('.')
VB = '0 3 %.1f 54' % BREDD

def krets(farg, nodfyll='none'):
    s = ''.join('<path class="lspar" pathLength="1" fill="none" stroke="%s" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d="%s"/>' % (farg, d) for d in SPAR)
    s += ''.join('<circle class="lnod" cx="%g" cy="%g" r="3.2" fill="%s" stroke="%s" stroke-width="2.2"/>' % (cx, cy, nodfyll, farg) for cx, cy in NODER)
    return s

# Statisk logga (img-reserv och ekonomisidan om skriptet inte hinner)
stat = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="%s" role="img" aria-label="Savidden Hub">' % VB, krets(GRON)]
for i, (ch, d) in enumerate(bokst):
    stat.append('<path fill="%s" d="%s"/>' % (GRON if i >= punkt else VIT, d))
stat.append('<rect x="%.1f" y="35" width="11" height="3.4" rx="1" fill="%s"/></svg>' % (MARK_X, GRON))
open(os.path.join(ROT, 'logo.svg'), 'w').write(''.join(stat) + '\n')

# Animerad logga: klasser styrs av styles.css (färger följer temat), signalpulser via SMIL
anim = ['<svg xmlns="http://www.w3.org/2000/svg" class="logga-svg" viewBox="%s" role="img" aria-label="Savidden Hub">' % VB,
        '<g class="lkrets">']
for i, d in enumerate(SPAR):
    anim.append('<path id="lspar%d" class="lspar" pathLength="1" d="%s"/>' % (i, d))
anim += ['<circle class="lnod" cx="%g" cy="%g" r="3.2"/>' % n for n in NODER]
# Signaler som löper längs S och längs H:s högra ben
anim.append('<circle class="lpuls" r="2.2"><animateMotion dur="5s" begin="2.2s" repeatCount="indefinite" keyPoints="0;1;1" keyTimes="0;.3;1" calcMode="linear"><mpath href="#lspar0"/></animateMotion><animate attributeName="opacity" dur="5s" begin="2.2s" repeatCount="indefinite" values="0;1;1;0;0" keyTimes="0;.03;.27;.3;1"/></circle>')
anim.append('<circle class="lpuls" r="2.2"><animateMotion dur="7s" begin="4s" repeatCount="indefinite" keyPoints="0;1;1" keyTimes="0;.2;1" calcMode="linear"><mpath href="#lspar3"/></animateMotion><animate attributeName="opacity" dur="7s" begin="4s" repeatCount="indefinite" values="0;1;1;0;0" keyTimes="0;.03;.17;.2;1"/></circle>')
anim.append('</g><g class="lbokst">')
for i, (ch, d) in enumerate(bokst):
    anim.append('<path class="lb%s" d="%s"/>' % (' hub' if i >= punkt else '', d))
anim.append('</g><rect class="lmark" x="%.1f" y="35" width="11" height="3.4" rx="1"/></svg>' % MARK_X)
open(os.path.join(ROT, 'logo-anim.svg'), 'w').write(''.join(anim) + '\n')

# Appikon 512x512: märket centrerat på mörkgrön platta
ikon = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><radialGradient id="r" cx=".5" cy=".4" r=".7">'
        '<stop offset="0" stop-color="#12301f"/><stop offset="1" stop-color="#08130d"/></radialGradient></defs>'
        '<rect width="512" height="512" rx="112" fill="url(#r)"/>'
        '<g transform="translate(256 256) scale(6.2) translate(-31.5 -30)">%s</g></svg>\n') % krets(GRON)
open(os.path.join(ROT, 'icon.svg'), 'w').write(ikon)
print('bredd', round(BREDD, 1), 'bokstäver', len(bokst))

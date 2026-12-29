#!/usr/bin/env python3
"""Genererar hubbens logga: "Savidden" i skrivstil, som på familjens träskylt (Niklas 2026-12-28).

Skyltens släng under namnet togs bort 2026-12-29 (Niklas) och finns bara kvar i widgeten i GK Launcher. Formen ligger kvar i skylttext.json.

Bokstäverna är avritade från ett foto av skylten, inte satta med ett typsnitt, och ligger som paths i tools/skylttext.json.
Skriver web/icons/logo.svg (statisk, fasta färger), web/icons/logo-anim.svg (läggs in i sidan av web/logga.js
) och web/icons/icon.svg (appikon, kretsmärket),
samt Androidappens startbild (start.xml) och ikon (ikon_fram.xml). Appen måste byggas om för att de ska synas.
Kör: python3 tools/logga.py
"""
import json, os

HAR = os.path.dirname(os.path.abspath(__file__))
ROT = os.path.join(HAR, '..', 'web', 'icons')
GRON, VIT = '#39FF88', '#F2F2F2'
VB = '5 1.8 222 69'

with open(os.path.join(HAR, 'skylttext.json')) as f:
    SKYLT = json.load(f)

# Kretsmärket (bara appikonen): S och H som ledningsbanor; noderna är ringar och banorna slutar vid ringkanten
SPAR = [
  'M36.8 14H18Q12 14 12 20V24Q12 30 18 30H30Q36 30 36 36V40Q36 46 30 46H8.2',  # S
  'M44 11.2V52',   # H vänster
  'M44 30H58',     # H mitt
  'M58 14V42.8',   # H höger
]
NODER = [(40, 14), (5, 46), (44, 8), (58, 46)]

def krets(farg, nodfyll='none'):
    s = ''.join('<path class="lspar" pathLength="1" fill="none" stroke="%s" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d="%s"/>' % (farg, d) for d in SPAR)
    s += ''.join('<circle class="lnod" cx="%g" cy="%g" r="3.2" fill="%s" stroke="%s" stroke-width="2.2"/>' % (cx, cy, nodfyll, farg) for cx, cy in NODER)
    return s

def logga(attr, namn):
    return ('<svg xmlns="http://www.w3.org/2000/svg"%s viewBox="%s" role="img" aria-label="Savidden Hub"><g %s>%s</g></svg>\n'
            % (attr, VB, namn, ''.join('<path d="%s"/>' % d for d in SKYLT['namn'])))

# Statisk logga (img-reserv om skriptet inte hinner)
open(os.path.join(ROT, 'logo.svg'), 'w').write(logga('', 'fill="%s"' % VIT))

# Animerad logga: klasser styrs av styles.css (färger följer temat)
open(os.path.join(ROT, 'logo-anim.svg'), 'w').write(logga(' class="logga-svg"', 'class="lnamn"'))

# Appikon 512x512: märket centrerat på mörkgrön platta
ikon = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><radialGradient id="r" cx=".5" cy=".4" r=".7">'
        '<stop offset="0" stop-color="#12301f"/><stop offset="1" stop-color="#08130d"/></radialGradient></defs>'
        '<rect width="512" height="512" rx="112" fill="url(#r)"/>'
        '<g transform="translate(256 256) scale(6.2) translate(-31.5 -30)">%s</g></svg>\n') % krets(GRON)
open(os.path.join(ROT, 'icon.svg'), 'w').write(ikon)

# Androidappen: startbilden (288 dp, bara cirkeln på 192 dp i mitten syns) och ikonen med skyltens S (säker yta 66 dp)
def vektor(kom, yta, skala, mitt, former):
    return ('<!-- %s Genereras av tools/logga.py. -->\n<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="%ddp" android:height="%ddp" '
            'android:viewportWidth="%d" android:viewportHeight="%d">\n    <group android:scaleX="%g" android:scaleY="%g" android:translateX="%.2f" android:translateY="%.2f">\n%s    </group>\n</vector>\n'
            % (kom, yta, yta, yta, yta, skala, skala, yta / 2 - mitt[0] * skala, yta / 2 - mitt[1] * skala,
               ''.join('        <path android:fillColor="%s" android:pathData="%s" />\n' % x for x in former)))

RITAT = os.path.join(HAR, '..', 'app', 'app', 'src', 'main', 'res', 'drawable')
open(os.path.join(RITAT, 'start.xml'), 'w').write(vektor('Skyltens logga på startbilden.', 288, .8, (116, 36.3), [(VIT, ''.join(SKYLT['namn']))]))
open(os.path.join(RITAT, 'ikon_fram.xml'), 'w').write(vektor('Skyltens S.', 108, .74, (38.6, 36.3), [(GRON, SKYLT['namn'][0])]))

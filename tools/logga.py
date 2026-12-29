#!/usr/bin/env python3
"""Genererar hubbens logga: "Savidden" i skrivstil, som på familjens träskylt (Niklas 2026-12-28).

Skyltens släng under namnet togs bort 2026-12-29 (Niklas) och finns bara kvar i widgeten i GK Launcher. Formen ligger kvar i skylttext.json.

Bokstäverna är avritade från ett foto av skylten, inte satta med ett typsnitt, och ligger som paths i tools/skylttext.json.
Skriver web/icons/logo.svg (statisk, fasta färger), web/icons/logo-anim.svg (läggs in i sidan av web/logga.js)
samt Androidappens startbild (start.xml). Appen måste byggas om för att den ska synas.
Ikonerna görs av tools/ikoner.py.
Kör: python3 tools/logga.py
"""
import json, os

HAR = os.path.dirname(os.path.abspath(__file__))
ROT = os.path.join(HAR, '..', 'web', 'icons')
VIT = '#F2F2F2'
VB = '5 1.8 222 69'

with open(os.path.join(HAR, 'skylttext.json')) as f:
    SKYLT = json.load(f)

def logga(attr, namn):
    return ('<svg xmlns="http://www.w3.org/2000/svg"%s viewBox="%s" role="img" aria-label="Savidden Hub"><g %s>%s</g></svg>\n'
            % (attr, VB, namn, ''.join('<path d="%s"/>' % d for d in SKYLT['namn'])))

# Statisk logga (img-reserv om skriptet inte hinner)
open(os.path.join(ROT, 'logo.svg'), 'w').write(logga('', 'fill="%s"' % VIT))

# Animerad logga: klasser styrs av styles.css (färger följer temat)
open(os.path.join(ROT, 'logo-anim.svg'), 'w').write(logga(' class="logga-svg"', 'class="lnamn"'))

# Androidappen: startbilden (288 dp, bara cirkeln på 192 dp i mitten syns)
def vektor(kom, yta, skala, mitt, former):
    return ('<!-- %s Genereras av tools/logga.py. -->\n<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="%ddp" android:height="%ddp" '
            'android:viewportWidth="%d" android:viewportHeight="%d">\n    <group android:scaleX="%g" android:scaleY="%g" android:translateX="%.2f" android:translateY="%.2f">\n%s    </group>\n</vector>\n'
            % (kom, yta, yta, yta, yta, skala, skala, yta / 2 - mitt[0] * skala, yta / 2 - mitt[1] * skala,
               ''.join('        <path android:fillColor="%s" android:pathData="%s" />\n' % x for x in former)))

RITAT = os.path.join(HAR, '..', 'app', 'app', 'src', 'main', 'res', 'drawable')
open(os.path.join(RITAT, 'start.xml'), 'w').write(vektor('Skyltens logga på startbilden.', 288, .8, (116, 36.3), [(VIT, ''.join(SKYLT['namn']))]))

#!/usr/bin/env python3
"""Genererar hubbens logga: "Savidden" i skrivstil, som på familjens träskylt (Niklas 2026-12-28).

Skyltens släng under namnet togs bort 2026-12-29 (Niklas) och finns bara kvar i widgeten i GK Launcher. Formen ligger kvar i skylttext.json.

Bokstäverna är avritade från ett foto av skylten, inte satta med ett typsnitt, och ligger som paths i tools/skylttext.json.
Skriver web/icons/logo.svg (statisk, fasta färger), web/icons/logo-anim.svg (läggs in i sidan av web/logga.js
) och web/icons/icon.svg (webbens ikon, skyltens S),
samt Androidappens startbild (start.xml) och ikon (ikon_fram.xml). Appen måste byggas om för att de ska synas.
Kör: python3 tools/logga.py && node tools/ikoner.js (det senare gör PNG-ikonerna)
"""
import json, os

HAR = os.path.dirname(os.path.abspath(__file__))
ROT = os.path.join(HAR, '..', 'web', 'icons')
GRON, VIT, MORK = '#39FF88', '#F2F2F2', '#08130D'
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

# Webbens ikon: skyltens S på klargrön platta, så att den syns i Windows aktivitetsfält (Niklas 2026-12-29).
# Den maskerbara varianten går ut i kanten och har mindre S, eftersom Android skär bort hörnen.
def ikon(horn, k):
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="%d" fill="%s"/>'
            '<path transform="translate(%.1f %.1f) scale(%g)" fill="%s" stroke="%s" stroke-width="1.5" stroke-linejoin="round" d="%s"/></svg>\n'
            % (horn, GRON, 256 - 38.6 * k, 256 - 36.3 * k, k, MORK, MORK, SKYLT['namn'][0]))
open(os.path.join(ROT, 'icon.svg'), 'w').write(ikon(112, 6.2))
open(os.path.join(HAR, 'icon-mask.svg'), 'w').write(ikon(0, 4.6))

# Androidappen: startbilden (288 dp, bara cirkeln på 192 dp i mitten syns) och ikonen med skyltens S (säker yta 66 dp)
def vektor(kom, yta, skala, mitt, former):
    return ('<!-- %s Genereras av tools/logga.py. -->\n<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="%ddp" android:height="%ddp" '
            'android:viewportWidth="%d" android:viewportHeight="%d">\n    <group android:scaleX="%g" android:scaleY="%g" android:translateX="%.2f" android:translateY="%.2f">\n%s    </group>\n</vector>\n'
            % (kom, yta, yta, yta, yta, skala, skala, yta / 2 - mitt[0] * skala, yta / 2 - mitt[1] * skala,
               ''.join('        <path android:fillColor="%s" android:pathData="%s" />\n' % x for x in former)))

RITAT = os.path.join(HAR, '..', 'app', 'app', 'src', 'main', 'res', 'drawable')
open(os.path.join(RITAT, 'start.xml'), 'w').write(vektor('Skyltens logga på startbilden.', 288, .8, (116, 36.3), [(VIT, ''.join(SKYLT['namn']))]))
open(os.path.join(RITAT, 'ikon_fram.xml'), 'w').write(vektor('Skyltens S.', 108, .74, (38.6, 36.3), [(GRON, SKYLT['namn'][0])]))

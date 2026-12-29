#!/usr/bin/env python3
"""Genererar hubbens logga: "Savidden" i skrivstil, som på familjens träskylt (Niklas 2026-12-28).

Skyltens släng under namnet togs bort 2026-12-29 (Niklas) och finns bara kvar i widgeten i GK Launcher. Formen ligger kvar i skylttext.json.

Bokstäverna är avritade från ett foto av skylten, inte satta med ett typsnitt, och ligger som paths i tools/skylttext.json.
Skriver web/icons/logo.svg (statisk, fasta färger), web/icons/logo-anim.svg (läggs in i sidan av web/logga.js
) och web/icons/icon.svg (webbens ikon),
samt Androidappens startbild (start.xml) och ikon (ikon_fram.xml, ikon_bak.xml). Appen måste byggas om för att de ska synas.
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

# Ikonen i Windows och i telefonens applåda: S:et och cirkeln som en enda linje (Niklas 2026-12-29, förslag 2 med nedtonat grönt).
# Bara ikonen. Loggan på sidan, i appen och på startbilden är skyltens. Ritad i en ruta på 100 x 100. Webbens ikon har ingen platta,
# men den maskerbara varianten har en mörk som går ut i kanten, eftersom Android själv skär till formen.
LINJE, LINJEBREDD, DOV = 'M85.95 67.53A40 40 0 0 0 50 10A20 20 0 0 0 50 50A20 20 0 0 1 50 90A40 40 0 0 1 14.05 32.47', 11.5, '#5CC48D'
def ikon(platta, k):
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">%s<path transform="translate(%g %g) scale(%g)" fill="none" stroke="%s" stroke-width="%g" stroke-linecap="round" stroke-linejoin="round" d="%s"/></svg>\n'
            % (platta, 50 - 50 * k, 50 - 50 * k, k, DOV, LINJEBREDD, LINJE))
open(os.path.join(ROT, 'icon.svg'), 'w').write(ikon('', 1.08))
open(os.path.join(HAR, 'icon-mask.svg'), 'w').write(ikon('<rect width="100" height="100" fill="%s"/>' % MORK, .72))

# Androidappen: startbilden (288 dp, bara cirkeln på 192 dp i mitten syns) och ikonen (säker yta 66 dp)
def vektor(kom, yta, skala, mitt, former):
    return ('<!-- %s Genereras av tools/logga.py. -->\n<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="%ddp" android:height="%ddp" '
            'android:viewportWidth="%d" android:viewportHeight="%d">\n    <group android:scaleX="%g" android:scaleY="%g" android:translateX="%.2f" android:translateY="%.2f">\n%s    </group>\n</vector>\n'
            % (kom, yta, yta, yta, yta, skala, skala, yta / 2 - mitt[0] * skala, yta / 2 - mitt[1] * skala,
               ''.join('        <path android:fillColor="%s" android:pathData="%s" />\n' % x for x in former)))

RITAT = os.path.join(HAR, '..', 'app', 'app', 'src', 'main', 'res', 'drawable')
open(os.path.join(RITAT, 'start.xml'), 'w').write(vektor('Skyltens logga på startbilden.', 288, .8, (116, 36.3), [(VIT, ''.join(SKYLT['namn']))]))
open(os.path.join(RITAT, 'ikon_fram.xml'), 'w').write(
    '<!-- Linjen i ikonen. Genereras av tools/logga.py. -->\n<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">\n'
    '    <group android:scaleX="0.6" android:scaleY="0.6" android:translateX="24" android:translateY="24">\n'
    '        <path android:strokeColor="%s" android:strokeWidth="%g" android:strokeLineCap="round" android:pathData="%s" />\n    </group>\n</vector>\n' % (DOV, LINJEBREDD, LINJE))
open(os.path.join(RITAT, 'ikon_bak.xml'), 'w').write('<!-- Genereras av tools/logga.py. -->\n<shape xmlns:android="http://schemas.android.com/apk/res/android"><solid android:color="%s" /></shape>\n' % MORK)

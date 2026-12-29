"""Gör alla ikoner av tools/ikon-s.png (Niklas S-symbol, frilagd): webbens PNG i web/icons och Androidappens förgrund.
Kör: python3 tools/ikoner.py (kräver Pillow). Titta alltid på resultatet.
Chrome hämtar aldrig om en ikon med samma adress. Ändras utseendet: höj NR här och i manifestet, html-sidorna och sw.js.
Bara ikonen: loggan på sidan, i appen och på startbilden är skyltens (tools/logga.py).
"""
import os
from PIL import Image

NR, MORK = 3, '#0C1118'
HAR = os.path.dirname(os.path.abspath(__file__))
UT = os.path.join(HAR, '..', 'web', 'icons')
RES = os.path.join(HAR, '..', 'app', 'app', 'src', 'main', 'res')
S = Image.open(os.path.join(HAR, 'ikon-s.png')).convert('RGBA')


def bild(px, andel, platta=None):
    """S-symbolen mitt i en ruta på px, med angiven andel av bredden."""
    ut = Image.new('RGBA', (px, px), platta or (0, 0, 0, 0))
    z = round(px * andel)
    ut.alpha_composite(S.resize((z, z), Image.LANCZOS), ((px - z) // 2,) * 2)
    return ut


# Webben: utan platta i Windows och på fliken, mörk platta där telefonen formar ikonen själv
bild(192, .98).save(os.path.join(UT, 'hubb-%d-192.png' % NR), optimize=True)
bild(512, .98).save(os.path.join(UT, 'hubb-%d-512.png' % NR), optimize=True)
bild(512, .72, MORK).convert('RGB').save(os.path.join(UT, 'hubb-%d-mask-512.png' % NR), optimize=True)

# Appen: 108 dp i xxxhdpi, varav 72 dp syns och 66 dp är säkra. Symbolen är 54 dp.
mapp = os.path.join(RES, 'drawable-xxxhdpi')
os.makedirs(mapp, exist_ok=True)
bild(432, .5).save(os.path.join(mapp, 'ikon_fram.png'), optimize=True)

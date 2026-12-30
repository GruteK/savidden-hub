"""Gör alla ikoner av tools/ikon-s.png (Niklas S-symbol, frilagd): webbens PNG i web/icons och Androidappens ikon.
Ingen platta någonstans, genomskinligt runt om (Niklas 2026-12-30).
Kör: python3 tools/ikoner.py (kräver Pillow). Titta alltid på resultatet.
Chrome hämtar aldrig om en ikon med samma adress. Ändras utseendet: höj NR här och i manifestet, html-sidorna och sw.js.
Bara ikonen: loggan på sidan, i appen och på startbilden är skyltens (tools/logga.py).
"""
import os
from PIL import Image

NR = 4
HAR = os.path.dirname(os.path.abspath(__file__))
UT = os.path.join(HAR, '..', 'web', 'icons')
RES = os.path.join(HAR, '..', 'app', 'app', 'src', 'main', 'res')
S = Image.open(os.path.join(HAR, 'ikon-s.png')).convert('RGBA')


def bild(px, andel):
    """S-symbolen mitt i en ruta på px, med angiven andel av bredden."""
    ut = Image.new('RGBA', (px, px), (0, 0, 0, 0))
    z = round(px * andel)
    ut.alpha_composite(S.resize((z, z), Image.LANCZOS), ((px - z) // 2,) * 2)
    return ut


# Webben. Ingen "maskable" i manifestet: den kräver en platta som fyller hela rutan.
bild(192, .98).save(os.path.join(UT, 'hubb-%d-192.png' % NR), optimize=True)
bild(512, .98).save(os.path.join(UT, 'hubb-%d-512.png' % NR), optimize=True)

# Appen: en vanlig bild på 48 dp (xxxhdpi), med flit ingen adaptiv ikon. Android målar svart bakom en adaptiv ikon med genomskinlig botten.
mapp = os.path.join(RES, 'mipmap-xxxhdpi')
os.makedirs(mapp, exist_ok=True)
bild(192, .96).save(os.path.join(mapp, 'ikon.png'), optimize=True)

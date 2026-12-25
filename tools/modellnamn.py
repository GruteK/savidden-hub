#!/usr/bin/env python3
"""Skriver web/enheter/modeller.json: modellkod -> namn, ur Googles lista över Android-enheter.

    python3 tools/modellnamn.py

Kör igen när en ny modell visas med sin kod i Mobilkontroll. Tar bara med märkena nedan, för att hålla filen liten.
"""
import csv
import io
import json
import pathlib
import re
import urllib.request

LISTA = 'https://storage.googleapis.com/play_public/supported_devices.csv'
MARKEN = {'OnePlus', 'Xiaomi', 'Redmi', 'POCO', 'Nothing', 'Sony'}
UT = pathlib.Path(__file__).resolve().parent.parent / 'web/enheter/modeller.json'

text = urllib.request.urlopen(LISTA, timeout=60).read().decode('utf-16')
namn = {}
for rad in list(csv.reader(io.StringIO(text)))[1:]:
    if len(rad) < 4:
        continue
    marke, visat, _, kod = (x.strip() for x in rad)
    if not visat or visat == kod or re.search(r'\bTV\b|Box', visat):
        continue
    if marke in MARKEN or marke == 'Samsung' and re.match(r'SM-[AFGMNSTX]\d', kod):
        namn[kod] = visat.replace('Oneplus', 'OnePlus')
UT.write_text(json.dumps(dict(sorted(namn.items())), ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
print(len(namn), 'modeller')

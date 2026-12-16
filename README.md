# Savidden Hub

Privat hubb för det smarta hemmet: elpris och förbrukning från **Tibber**, sol, batteri och nät från **Victron VRM**.
Byggd för dator i första hand, med surfplatteläge och mobil (installerbar webbapp).

- `web/` – webbappen (statisk, GitHub Pages). Inga hemligheter.
- `backend/` – Google Apps Script som läser Tibber/VRM, importerar till Google Sheets och små JSON-filer i Drive.
- `docs/SETUP.md` – installationen steg för steg.
- `SECURITY.md` – hur hubben är skyddad.

## Så fungerar datat

1. Triggers i Apps Script importerar varje timme till **Savidden Hub – Import** (Google Sheet) och till små JSON-partitioner i Drive (`data/hourly/ÅÅÅÅ-MM-DD.json`, `data/daily/ÅÅÅÅ-MM.json`, `data/prices.json`, `data/now.json`).
2. En partition skrivs bara om innehållet ändrats, och får då en ny version i `data/index.json`.
3. Webbappen sparar varje partition lokalt och skickar med vilka versioner den har. Servern svarar bara med det som är nytt.
4. Den 1:a varje månad flyttas data äldre än `ARCHIVE_DAYS` (365) till **Savidden Hub – Arkiv** och `data/arkiv/`.

## Visningslägen

Läget väljs efter skärmen, kan bytas med knappen **Läge**, eller låsas med `?mode=desktop|tablet|mobile`.

## Publicering

Push till `main` publicerar automatiskt, precis som Fordonshantering: `web/` går till GitHub Pages, och Apps Script
hämtar själv nya filer i `backend/` inom ungefär 5–10 minuter och uppdaterar samma webbapp (`Uppdatera.js`).
Adressen ändras aldrig och inget behöver publiceras för hand.

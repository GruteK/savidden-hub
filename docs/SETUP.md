# Installation

Tar ungefär 20 minuter. Klistra aldrig in token i chatt eller i repot.

## 1. Google-inloggning (OAuth client ID)

1. Öppna [Google Cloud Console](https://console.cloud.google.com/) och skapa ett projekt, t.ex. *Savidden Hub*.
2. Gå till **Google Auth Platform** (APIs & Services > OAuth consent screen). Välj **External**, fyll i appnamn och din e-post.
   Under **Audience** lägger du till ditt eget Google-konto som testanvändare. Läget *Testing* räcker.
3. Gå till **Clients > Create client**, välj **Web application**.
   Under **Authorized JavaScript origins** lägger du till `https://grutek.github.io`.
4. Kopiera **Client ID** (slutar på `.apps.googleusercontent.com`). Det är ett publikt värde.

## 2. Apps Script-projektet

1. Slå på **Google Apps Script API** på <https://script.google.com/home/usersettings>.
2. På din dator (kräver Node.js):
   ```
   npm install -g @google/clasp@2.4.2
   clasp login
   git clone https://github.com/GruteK/savidden-hub
   cd savidden-hub
   clasp create --type standalone --title "Savidden Hub backend" --rootDir backend
   git checkout backend/appsscript.json
   clasp push --force
   clasp open
   ```
3. I editorn: **Projektinställningar > Script properties**, lägg till:

   | Nyckel | Värde |
   | --- | --- |
   | `OWNER_EMAIL` | ditt Google-konto |
   | `GOOGLE_CLIENT_ID` | Client ID från steg 1 |
   | `TIBBER_TOKEN` | från <https://developer.tibber.com/settings/access-token> |
   | `VRM_TOKEN` | VRM > Preferences > Integrations > Access tokens (helst från en läsbehörig användare) |
   | `VRM_INSTALLATION_ID` | siffrorna i VRM-adressen `vrm.victronenergy.com/installation/<ID>/...` |
   | `DRIVE_FOLDER_ID` | id för Drive-mappen *Savidden Smarthome* |
   | `IMPORT_SHEET_ID` | id för *Savidden Hub – Import* |
   | `ARCHIVE_SHEET_ID` | id för *Savidden Hub – Arkiv* |
   | `ARCHIVE_DAYS` | (valfri) standard 365 |
   | `FEED_KEY` | (valfri) minst 32 slumpade tecken, aktiverar launcher-feeden |

4. Välj funktionen **checkSetup** och klicka **Kör**. Godkänn behörigheterna. Loggen ska visa OK för allt.
5. Kör **setupTriggers** och sedan **backfill** (hämtar historik, tar en stund).
6. **Implementera > Ny implementering > Webbapp**: *Kör som: jag*, *Vem har åtkomst: Alla*.
   Kopiera **Webbappens URL** och **Implementerings-ID**.
   *Alla* behövs för att sidan på GitHub ska kunna nå backend. Ingen data lämnas ut utan din Google-inloggning.

## 3. GitHub

1. **Settings > Pages > Source:** välj **GitHub Actions**.
2. **Settings > Secrets and variables > Actions**, lägg till:
   - `CLASPRC_JSON`: hela innehållet i filen `~/.clasprc.json` på din dator
   - `SCRIPT_ID`: `scriptId` från filen `.clasp.json` i projektmappen
   - `DEPLOYMENT_ID`: Implementerings-ID från steg 2.6
3. Sätt `googleClientId` och `apiUrl` i `web/config.js` (publika värden).

Klart. Sidan finns på <https://grutek.github.io/savidden-hub/>. Varje push till `main` publicerar automatiskt.

## Felsökning

- **"Kontot har inte behörighet"**: `OWNER_EMAIL` stämmer inte med kontot du loggar in med.
- **Inga VRM-värden i Nu-vyn**: kör åtgärden `vrmCodes` eller titta i loggen för `checkSetup`. Anläggningar rapporterar olika värden.
- **Loggen** för importjobben finns på fliken `logg` i Import-bladet.

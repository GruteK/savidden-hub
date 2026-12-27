# Installation

Fem steg, ungefär 10 minuter. Klistra aldrig in token eller lösenord i chatt eller i repot.

1. **GitHub Pages:** i repot, **Settings > Pages > Source: GitHub Actions**.
2. **Apps Script API:** slå på reglaget på <https://script.google.com/home/usersettings>.
   (Samma inställning som Fordonshantering använder för att hämta kod från GitHub.)
3. **Skapa skriptet** (en gång): i Drive-mappen *Savidden Smarthome*, **Ny > Mer > Google Apps Script**. Döp det till *Savidden Hub backend*.
   - Kugghjulet **Projektinställningar**: kryssa i **Visa manifestfilen "appsscript.json" i redigeraren**.
   - Öppna `appsscript.json` i editorn och ersätt allt med [appsscript.json](https://raw.githubusercontent.com/GruteK/savidden-hub/main/backend/appsscript.json).
   - Öppna `Kod.gs` och ersätt allt med [Savidden-Hub.gs](https://raw.githubusercontent.com/GruteK/savidden-hub/main/install/Savidden-Hub.gs) (Ctrl+A, Ctrl+C på sidan, Ctrl+A, Ctrl+V i editorn). Spara.

   Därefter, i **Projektinställningar > Script properties**, lägg till:

   | Nyckel | Värde |
   | --- | --- |
   | `HUB_ANVANDARE_niklas` | ditt lösenord till hubben, minst 10 tecken (namnet efter `HUB_ANVANDARE_` blir användarnamnet) |
   | `TIBBER_TOKEN` | <https://developer.tibber.com/settings/access-token> |
   | `VRM_TOKEN` | VRM > Preferences > Integrations > Access tokens (helst från en läsbehörig användare) |
   | `VRM_INSTALLATION_ID` | siffrorna i VRM-adressen `vrm.victronenergy.com/installation/<ID>/...` |

4. **Kör `installera`:** välj funktionen `installera` i listan överst i editorn och klicka **Kör**. Godkänn behörigheterna.
   Den hittar mappen och kalkylarken, testar Tibber och VRM, startar importen och skapar webbappen.
5. **Skicka adressen** som står i loggen till Claude. Den läggs in i `web/config.js`.

Sedan finns hubben på <https://grutek.github.io/savidden-hub/>.

## Valfritt

| Script Property | Vad |
| --- | --- |
| `ARCHIVE_DAYS` | dagar innan data arkiveras (standard 365) |
| `FEED_KEY` | minst 32 slumpade tecken, slår på launcher-feeden |
| `LAUNCHER_ADMIN_URL` | GK Launchers admin-backend (`…/exec`), för Bygg APK och Mobilkontroll |
| `LAUNCHER_BUILD_KEY` | samma värde som `BUILD_KEY` i launcherns skript (minst 32 tecken) |
| `HUB_AGARE` | användaren som får bygga APK (standard: första användaren) |
| `GITHUB_TOKEN` | läsnyckel om GitHub skulle börja begränsa skriptets anrop |

**Inställningar på webbsidan.** Ägaren (du) ser fliken *Inställningar*. Där lägger du till och tar bort användare,
byter lösenord, loggar ut enheter och klistrar in nycklar (Tibber, VRM, FEED_KEY, GITHUB_TOKEN, launcher-nycklarna)
utan att öppna Apps Script. Där finns också synkintervall, larmgränser, inställningar för telefonerna, EKO_KONFIG
och designval för den egna enheten. Nycklar visas aldrig
(bara sista 4 tecknen) och varje ändring loggas.

**Användare.** En Script Property per användare: `HUB_ANVANDARE_<namn>` = lösenordet (minst 10 tecken),
t.ex. `HUB_ANVANDARE_sambo`. Användarnamnet är det som står efter `HUB_ANVANDARE_` (små bokstäver, siffror, `. _ -`).
Lösenordet byts mot en hash (`HUB_HASH_<namn>`) vid nästa inloggning.

- Byta lösenord: lägg in `HUB_ANVANDARE_<namn>` igen. Den användarens enheter loggas ut.
- Ta bort en användare: radera `HUB_HASH_<namn>`. Användarens enheter slutar fungera inom 10 minuter.
- Det gamla lösenordet (`HUB_LOSENORD`) flyttas automatiskt till användaren `niklas` (eller det namn som står i
  `HUB_FORSTA_ANVANDARE`), och inloggade enheter fortsätter fungera.
- Chrome och andra lösenordshanterare erbjuder sig att spara inloggningen efter första lyckade inloggningen.

## Avdelningen Experiment

Bara ägaren ser den.
VMA, krisnyheter, solprognos, pollen och Polisens händelser fungerar utan nyckel. Trafiken behöver det här, under *Inställningar > Nycklar*:

| Nyckel | Vad |
| --- | --- |
| `TRAFIKVERKET_NYCKEL` | gratis nyckel från <https://data.trafikverket.se> |
| `TRAFIK_RESOR` | resan till jobbet: `Namn 07:00-16:00 lat,lon väg 1 2`, eller `Namn kalender lat,lon` för pass ur `KALENDER_ICS`. Semikolon mellan personerna |
| `HEM_PLATS`, `HEM_LAN` | valfria, hemmets läge och län tas annars ur adressen hos Tibber |

Lägen och tider hör bara hemma där, aldrig i repot.

## Felsökning

- **Loggen** för import och GitHub-uppdateringar finns på fliken `logg` i *Savidden Hub – Import*.
- **"Apps Script API är avstängt för ditt konto"**: steg 2.
- **"Google Cloud-projekt (standardprojektet) kan inte använda Apps Script API"**: Apps Script tillåter inte API-anrop
  från ett skripts dolda standardprojekt. Byt under **Projektinställningar > Google Cloud Platform-projekt > Byt projekt**
  till ett vanligt projekt där Apps Script API är på (t.ex. samma som Fordonshantering) och kör `installera` igen.
- **Inga VRM-värden**: anläggningar rapporterar olika. Åtgärden `vrmCodes` visar vad din anläggning skickar.

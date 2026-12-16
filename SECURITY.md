# Säkerhet

**Hubben kan bara läsa. Den kan inte slå av, slå på eller ändra växelriktare, batteri eller något annat.**

1. **Inloggning.** Användarnamn och lösenord (minst 10 tecken, en Script Property per användare) ger en slumpad
   enhetsnyckel som gäller i 90 dagar.
   Servern sparar bara saltade hashar av lösenord och nycklar. 5 fel på 15 minuter för ett användarnamn stänger det namnet
   i 15 minuter, och 20 fel totalt stänger all inloggning i 15 minuter. Okänt namn och fel lösenord ger samma svar.
   Varje försök räknas under lås innan lösenordet kontrolleras, så parallella anrop ger inte fler gissningar.
   En spärr skrivs i fliken `logg` i Import-bladet.
   Varje anrop utom inloggningen kräver en giltig nyckel. Nytt lösenord loggar ut den användarens enheter.
1b. **Inställningar på webbsidan** (`Admin.js`). Bara ägaren (`HUB_AGARE`, kan inte ändras från webben) kommer åt dem,
   och servern kontrollerar det. Ändringar kräver att lösenordet bekräftats de senaste 10 minuterna, så en stulen
   enhetsnyckel räcker inte. Bara nycklarna i en fast lista kan ändras, värden skickas aldrig tillbaka (bara sista
   4 tecknen) och varje ändring loggas i fliken `logg`.
2. **Inga hemligheter i repot.** Tibber- och VRM-token, lösenordshashen och fil-id:n ligger i Script Properties.
   `web/config.js` innehåller bara backend-adressen.
3. **Endast läsning i koden.**
   - API:t har en fast lista med läs-åtgärder (`Main.js`, `OWNER_ACTIONS_`). Det finns ingen styråtgärd.
   - Tibber-klienten avvisar `mutation` och `subscription` innan något skickas.
   - VRM-klienten gör bara GET, och bara mot sökvägar i `VRM_ALLOWED_PATHS_`.
   - Interna funktioner slutar på `_`.
4. **VRM-token utan skrivrätt.** Rekommendation: skapa en separat VRM-användare med lägsta (läsande) behörighet
   och ta token därifrån. Då kan inte ens en läckt token styra anläggningen.
5. **Launcher-feeden** (`summary`) kräver `FEED_KEY` (minst 32 tecken) och ger bara en liten sammanfattning.
   Den är avstängd tills nyckeln sätts.
6. **Webbsidan** har en strikt Content-Security-Policy och sparar data lokalt bara efter inloggning.
   "Logga ut" rensar den lokala cachen och nyckeln.
7. **Kodvägen.** Apps Script hämtar ny kod bara från `backend/` på `main` i GruteK/savidden-hub, kontrollerar
   syntaxen och publicerar den som en ny version (`Uppdatera.js`). Koden installeras bara om varje commit sedan
   förra installationen är signerad och verifierad av GitHub ("Verified"). Commits från Claude och
   sammanslagningar i GitHubs webbgränssnitt är det; en vanlig `git push` från en dator utan signering är det inte.
   Den som kan pusha signerade commits till `main` styr ändå koden, så skrivrätten till repot ska bara ha ägaren
   och GitHub-kontot ska ha tvåstegsverifiering.

Framtida styrning (t.ex. lampor via Nedis/SmartThings) blir en separat modul med en uttrycklig lista över
tillåtna enheter och kommandon. Victron-utrustning kan aldrig hamna på den listan.

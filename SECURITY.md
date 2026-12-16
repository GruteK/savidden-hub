# Säkerhet

**Hubben kan bara läsa. Den kan inte slå av, slå på eller ändra växelriktare, batteri eller något annat.**

1. **Inloggning.** Varje anrop till backend kräver ett Google ID-token. Backend verifierar det hos Google
   (rätt client ID, verifierad e-post, inte utgånget) och att e-posten är `OWNER_EMAIL`. Allt annat nekas.
2. **Inga hemligheter i repot.** Tibber- och VRM-token, ägarens e-post och fil-id:n ligger i Script Properties.
   `web/config.js` innehåller bara publika värden (OAuth client ID och backend-adressen).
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
   "Logga ut" rensar den lokala cachen.

Framtida styrning (t.ex. lampor via Nedis/SmartThings) blir en separat modul med en uttrycklig lista över
tillåtna enheter och kommandon. Victron-utrustning kan aldrig hamna på den listan.

# Säkerhetsmodell för styrning av växelriktaren

Status: förslag 2026-12-16, inför MQTT-styrningen. Gäller tills styrningen är byggd och granskad.

**Mål:** hubben får använda batteriet under dygnets 3 dyraste timmar och ta el från nätet resten av dygnet.
Ingenting annat i anläggningen får gå att ändra. Om något krånglar går anläggningen tillbaka till sitt
vanliga läge.

## 1. Arkitektur: hubben föreslår, en lokal agent bestämmer

```
Tibber-priser ─▶ Apps Script (molnet) ─▶ signerat schema (bara läsning) ◀─ lokal agent (hemma) ─▶ MQTT på Cerbo/Venus
```

- **Apps Script skickar aldrig kommandon.** Den räknar fram ett *schema* (vilka timmar batteriet får användas)
  och publicerar det som en signerad JSON. En lokal agent i hemmanätet (Node-RED på Venus OS Large, eller en
  Raspberry Pi) hämtar schemat och sätter läget via **lokal** MQTT.
- **Ingen VRM-token med skrivrätt i molnet.** VRM-token i Script Properties förblir läsbehörig.
  Det betyder att en kapad Google- eller GitHub-inloggning i värsta fall kan ändra *schemat*, aldrig skicka
  egna MQTT-kommandon.
- **Inga öppna portar hemma.** Agenten hämtar, ingen ansluter in till den. MQTT-brokern på Cerbo nås bara
  från det lokala nätet (inte port 1883/8883 ut mot internet, inte VRM:s MQTT-brygga).

## 2. Vitlista: exakt en inställning, två värden

Agenten får bara skriva till **en** sökväg:

| Sökväg (Venus D-Bus / MQTT `W/<portal-id>/settings/0/...`) | Tillåtna värden |
| --- | --- |
| `/Settings/CGwacs/MaxDischargePower` | `-1` = vanligt läge (ingen gräns), `0` = batteriet används inte, ta från nätet |

Allt annat avvisas i agentens kod innan något skickas, på samma sätt som `Vrm.js` bara tillåter GET. Exempel på
sådant som aldrig får finnas: `/Mode` på Multi/Quattro (av/på/bara laddare), laddström, ESS-läge,
`MinimumSocLimit`, nätets börvärde, reläer, firmware.
Batteriets lägsta laddning (`MinimumSocLimit` i ESS) ändras aldrig: den skyddar batteriet även när det används
under topparna.

**Varför inte "Inverter only"?** Att växla Multi/Quattro mellan `On` och `Inverter only` (`/Mode`) kopplar bort
nätet helt. Tar batteriet slut, eller hänger agenten i det läget, blir huset strömlöst. Med ESS och
`MaxDischargePower` är nätet alltid inkopplat och tar över av sig självt. Om anläggningen inte kör ESS och `/Mode`
är enda vägen gäller allt nedan, och dessutom: bara värdena `On` och `Inverter only`, aldrig `Off` eller
`Charger only`, och agenten går tillbaka till `On` direkt när laddningen når avbrottsgränsen.

## 3. Gränser i agenten (gäller oavsett vad schemat säger)

- Högst **3 timmar** per dygn med batteri-läge, och bara inom de tider schemat gäller (idag och imorgon).
- Batteri-läge **startar** bara om laddningen är minst 50 % och **avbryts** vid 40 % (över larmgränsen 30 %).
  Gränserna sätts i agenten, inte i molnet. Under gränsen står den kvar på nätet.
- Högst 1 timme per toppfönster.
- Högst **en ändring per 15 minuter**. Fler försök loggas och ignoreras.
- Schemat måste vara **färskt**: utfärdat för högst 36 timmar sedan och gälla innevarande dygn.

## 4. Säkert standardläge

Agenten återställer `MaxDischargePower = -1` (anläggningens vanliga läge) när:

- schemat inte kan hämtas, är för gammalt eller har fel signatur,
- agenten startar om, eller nödstoppet är på (se 6),
- något oväntat händer (fel värde tillbaka från MQTT, okänt fält i schemat).

Det läget är exakt hur anläggningen fungerar idag, utan hubben.

## 5. Vem kan styra

- **Ingen person styr läget direkt** i första versionen. Schemat räknas ut automatiskt av ett tidsstyrt jobb
  från Tibber-priserna. Webbsidan och API:t har ingen åtgärd som sätter ett läge.
- **Roller:** användaren `niklas` är administratör och kan slå automatiken av och på. Andra användare
  (t.ex. sambon) kan bara se schemat och loggen. Rollen läses från Script Properties (`HUB_ADMIN=niklas`),
  inte från något som klienten skickar.
- **Launcher-feeden** (`FEED_KEY`) kan aldrig ändra något.

## 6. Nödstopp (tre nivåer, oberoende av varandra)

1. **I hubben:** knappen "Pausa automatik" (bara admin) eller Script Property `STYRNING_AV=1`. Hubben publicerar
   då ett tomt schema, och agenten går till standardläget.
2. **Lokalt:** en strömbrytare i agenten (t.ex. ett Node-RED-reglage eller en fil `STOPP`) som gör att agenten
   inte skickar något alls och återställer standardläget. Fungerar utan internet.
3. **Victron själv:** ändra läget i Cerbo/VRM för hand, eller stäng av agenten. Agenten skriver inte över en
   manuell ändring förrän nästa schemalagda byte, och loggar att den såg en.

## 7. Signatur på schemat

- Hubben signerar schemat med HMAC-SHA256 och nyckeln `STYRNING_NYCKEL` (minst 32 slumpade tecken) som bara
  finns i Script Properties och i agenten.
- Schemat innehåller `issued`, `validFrom`, `validTo`, en löpande `seq` och fönstren. Agenten avvisar ett schema
  med lägre `seq` än det senaste den godkänt (skydd mot uppspelning av gamla scheman).
- Agenten hämtar schemat via en egen API-åtgärd som kräver en agentnyckel, inte via en användarinloggning.

## 8. Loggning och insyn

- Agenten rapporterar varje ändring tillbaka (tid, gammalt och nytt värde, laddning, skäl) och hubben skriver den
  i fliken `logg` och visar den på sidan.
- Hubben larmar (samma vägar som `Alerts.js`) om agenten inte hört av sig på 2 timmar, eller om läget inte
  stämmer med schemat.

## 9. Kod och leverans

- Styrningen blir en egen modul (`Styrning.js`) med egen vitlista. `Vrm.js` och `Tibber.js` förblir bara läsande,
  och CI kontrollerar att de inte innehåller POST/PUT/PATCH/DELETE.
- Signerade commits krävs redan för att backend-kod ska installeras (`Uppdatera.js`). Agentens kod uppdateras
  **inte** automatiskt från GitHub; nya versioner installeras för hand.
- Innan styrningen slås på: tvåstegsverifiering på GitHub, Drive-mappen och skriptet inte delade, `GITHUB_TOKEN`
  med bara läsrätt.

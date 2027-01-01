# Fjärrhjälp

En liten app som gör att Niklas kan se, styra och laga Ronnys platta hemifrån, utan VPN och extra konton. Den kan senare användas
på familjens egna enheter. Webbdelen är fliken **Mobilkontroll → Fjärrhjälp** (`web/hjalp.js`), brevlådan är `backend/Fjarrhjalp.js`.

## Så fungerar det

1. Uppdraget signeras i Niklas webbläsare. Nyckeln öppnas med en lösenfras som aldrig skickas till hubben. Den är
   sedan öppen i tolv timmar i den webbläsaren, eller tills man trycker Lås.
2. Appen frågar hubben var tredje minut, och var fjärde sekund medan någon hjälper till. Den kontrollerar signaturen, att uppdraget
   gäller just den här enheten, att det inte är för gammalt och att det inte redan har körts.
3. Appen slår på trådlös felsökning, ansluter till plattans egen adbd på 127.0.0.1, kör uppdraget och svarar. Efter tio minuter utan
   uppdrag slås felsökningen av igen, om det var appen som slog på den.
4. Medan någon ser eller styr skärmen är Androids animationer av, så att den hinner med. Ronnys sida står då också still
   (`prefers-reduced-motion`). De gamla värdena kommer tillbaka fem minuter efter det sista uppdraget, eller direkt med
   knappen Avsluta hjälpen, även efter en omstart (`Lugn.java`).

5. Har Ronny tryckt på Rapportera fel på sin sida ber hubben om felloggen nästa gång appen frågar. Vad som samlas är inbyggt i appen
   (`Rapport.java`) och kräver ingen signatur. Rapporten och loggen syns i hubben under Ronny.

6. OxygenOS stänger appar i bakgrunden, även förgrundstjänster. Android startar tjänsten igen, och skulle det utebli gör larmet det inom sju minuter
   (`Hjalp.larm`) eller jobbet inom ungefär en kvart (`Livlina.java`). Undantaget från batterisparandet läggs in igen varje dygn via ADB. Tvångsstopp
   under Appinfo stänger däremot av allt tills någon öppnar appen.
7. Listan över tillagda appar skickas när den ändrats. Finns appen även i ett annat konto på enheten läses den listan därifrån
   via ADB var sjätte timme, aldrig från en jobbprofil. Borttagning gäller bara det valda kontot (`Appar.java`). Att listan delas står i appen.
8. Är trådlös felsökning på utan att appen själv använder den visas en orange ring runt skärmen, som påminnelse om att stänga av. Styr någon
   enheten är ringen röd i stället (`Remsa.java`, `Ram.java`). Den orange syns bara i ägarens konto.
9. OxygenOS "Optimering i vänteläge under sömn" stänger av wifi och mobildata när skärmen är släckt. Appen håller reglaget av
   (`deepsleep_switch_state`), och hubben varnar om det inte går. Över mobilnät frågar den var tionde minut och hämtar inga appar. Den frågar hubben så fort wifi är tillbaka. När någon
   trycker på ADB-knappen i Mobilkontroll väcker appen launchern, som annars inte får fråga hubben när enheten sover (`Hjalp.vackLaunchern`).
10. Ronnys Hub kan stoppa nya appar när den är enhetsägare. `Appstopp.java` öppnar spärren under en installation och för Play Butik.

11. Från 1.19 finns fyra signerade uppdrag som inte är fjärrstyrning, så remsan och ringen visas inte (`Uppdrag.FRISTAENDE`):
   - `ring`: hög signal och tänd skärm i högst två minuter (`Ring.java`). Den spelas som ett larm. Larmljudets nivå sparas först och läggs tillbaka, även om
     appen stängs mitt i. Android 17 tystar appar i bakgrunden, men inte dem med en förgrundstjänst, och en sådan är appen.
   - `medd`: ett meddelande över hela skärmen tills någon trycker OK (`Medd.java`, `Ruta.java`, `Over.java` ovanpå låset). Hubben får veta när det är läst.
   - `halsa`: sparar plattans ljud, ljusstyrka och textstorlek som rätt läge. Varje natt mellan två och fem, med släckt skärm, rättas det som ändrats
     (`Halsa.java`). Hubben släpper bara fram det för Ronnys platta. Ljud och ljusstyrka höjs men sänks aldrig.
   - `drar`: vad som drar batteri och tar plats, ur Androids egna sammanställningar (`Drar.java`). Visas i hubben, sparas inte och tar inte bort något.
   `ring` och `medd` går även över mobilnät. De gäller bara ägarens konto.

Android kräver wifi för trådlös felsökning. På ett nytt wifi måste någon trycka Tillåt på skärmen en gång.
10. Appen uppdaterar sig själv från 1.15, bara över wifi och aldrig under pågående hjälp (`Hjalp.nyVersion`). Hubben säger vilken version. Våra enheter
   får den direkt, Ronnys platta när den har fungerat ett dygn på någon av våra (`hjalpNy_`). GK Launchers senaste stabila bygge läggs in
   på fredag kväll, eller under helgen om det inte går då (`hjalpLauncher_`). Enheter på Beta får varje nytt bygge så fort skärmen är släckt (`hjalpBeta_`). Det sker utan signerat uppdrag. Skyddet är att adressen till appens egna versioner är fast, att versionen måste
   vara högre och att filen måste vara signerad med vår nyckel. Den som har både signeringsnyckeln och skrivrätt till repot
   behöver alltså inte lösenfrasen. Ronnys platta står på Stabil eller Beta, vilket bara väljs i hubben: på Beta läggs varje ny version av Ronnys Hub och Fjärrhjälp
   in direkt (`hjalpRonny_`), annars på samma tider som launchern. Launchern kan också själv lämna över ett bygge när någon trycker på att installera det (`Installera.java`). Efter ett byte av en hemskärmsapp öppnas hemskärmen igen,
   om den eller appen själv var framme (`Uppdrag.hem`). Vägen tillbaka från en trasig version är en ny, högre version.

11. Från 1.20 lägger appen också in och uppdaterar **Savidden**, hubbens egen app, på enheter där den är ikryssad i Mobilkontroll (`backend/Savidden.js`).
   Från 1.27 gäller samma sak telefonappen **Samtal**. Det är de enda apparna som får läggas in på en enhet som saknar dem, och filen måste vara signerad med samma nyckel som Fjärrhjälp.
   Från 1.28 kan ägaren också **avinstallera** de två apparna eller **installera om** dem från Mobilkontroll (`Om.java`). Den nya filen hämtas och kollas innan den gamla tas bort. Samtals inställningar sparas först, bara här på telefonen och utan nummer, och läggs tillbaka först när ägaren trycker på Återställ. Inga andra appar går att ta bort den vägen, inte heller launchern eller Fjärrhjälp.

12. Reglagen Ljud, ljus och text och knappen Gör allt normalt igen är vanliga `adb`-uppdrag (`stall` i `web/hjalp.js`). Svaret slutar med enhetens verkliga
   värden efter `@@`. Från 1.21 ställer `Ljud.java` medieljudet och lämnar ljudlöst läge, eftersom Android nekar ADB det. Rätten till Stör ej ges
   bara medan det görs. Läget som är normalt sparas per enhet i hubben (`HJALP_ENHETER`, `normal`).

12. Från 1.22 kommer uppdragen via Firebases databas (`Snabb.java`, `backend/Firebase.js`), så att klicken går fram direkt. Enheten lyssnar bara medan någon
   hjälper till och bara över wifi. Den kvitterar varje uppdrag. Uteblir kvittot i 2,5 sekunder skickar webben samma uppdrag via Apps Script, och går svaret inte att
   lägga i databasen skickas det via hubben. Samma uppdrag körs aldrig två gånger, eftersom numret sparas först. Uppdatera och ta bort appar går alltid via hubben.
   Valet mellan Firebase (standard) och Apps Script finns under Status i Fjärrhjälp och kräver ingen ny app.
13. När någon öppnar enheten i Fjärrhjälp skickar hubben en signal via Firebase Cloud Messaging (`Push.java`), så att en vilande enhet frågar hubben direkt.
   Appen visar ingen notis, och då kan Google fördröja signalen. Frågan var tredje minut är därför kvar.
14. Från 1.23 skickas en första bild direkt efter ett tryck via Firebase, och en till bara om skärmen har ändrats (`Uppdrag.ror`). Svaret säger också hur lång
   tid enheten själv tog (`ms`), och den står under Status i hubben.

15. Från 1.24 kan GK Launchers bygge komma från Google Drive när GitHub strular, även ett som är gjort på byggdatorn (`launcherApk_` i `backend/Fjarrhjalp.js`,
   `tools/bygg-reserv.ps1` i gk-launcher). GitHub prövas alltid först. Filen hämtas med en engångskod via launcherns backend, base64-kodad, och
   kontrolleras som vanligt: summa, högre version och vår signatur.

## Installera på en enhet (en gång, med dator)

```
adb install Fjarrhjalp.apk
adb shell pm grant se.grutek.hjalp android.permission.WRITE_SECURE_SETTINGS
adb shell appops set se.grutek.hjalp SYSTEM_ALERT_WINDOW allow
adb shell dumpsys deviceidle whitelist +se.grutek.hjalp
adb tcpip 5555
adb shell am start -n se.grutek.hjalp/.Skarm --ez godkann true
```

Kryssa i **Tillåt alltid** och tryck **Tillåt** på enheten. Stäng sedan porten med `adb usb` och godkänn koden i hubben. Jämför
nyckeln i appen med den i hubben. Appen läser wifi-nätets godkännande när den provar ADB första gången.

## Bygga

Appen signeras med samma nyckel som GK Launcher, som bara finns i det privata repot. Höj `versionCode`, sätt `HJALP_KEYSTORE`,
`HJALP_KEYSTORE_LOSEN`, `HJALP_NYCKEL_ALIAS` och `HJALP_NYCKEL_LOSEN`, kör `gradle assembleRelease testDebugUnitTest` och lägg
APK:n som `web/hjalp/Fjarrhjalp-<versionCode>.apk` med `kod` och `sha256` i `web/hjalp/version.json`. Då syns den i hubben.
Låt den förra versionens fil ligga kvar: en öppen hubbsida eller ett uppdrag i kön kan fortfarande peka på den, och samma namn
för två versioner ger fel kontrollsumma (hände 2026-12-27).

13. Från 1.25 kan enheten väcka byggdatorn ur strömsparläge (`Vack.java`) när Niklas trycker Väck datorn i hubben (`datorWol_` i `backend/Dator.js`).
14. Från 1.26 släcks inte skärmen av sig själv medan någon medvetet har ADB på, från Mobilkontroll, Android eller byggdatorn (`Remsa.rita`). Då slipper man
   låsa upp mellan proven. Appens egen ADB (uppdateringar, kontroller, hjälp från hubben) räknas inte, och en uppdatering tänder inte längre skärmen.
   Strömknappen släcker som vanligt, och på låsskärmen, där ringen inte syns, gäller enhetens egen tid.

## Det appen inte kan

- Backa en app till en äldre version. Android nekar det utan avinstallation. Gör i stället en ny version med den gamla koden.
- Läsa eller kopiera Ronnys Hubs egna inställningar på plattan. De hämtas från servern igen när Ronnys länk läggs in.

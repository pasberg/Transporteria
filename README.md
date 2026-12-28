# Transporteria

Ett webbaserat transportspel för en spelare, inspirerat av klassiska transportspel. Bygg vägar och järnvägar, frakta råvaror till industrier som förädlar dem och få svenska byar att växa.

**Spela:** https://pasberg.github.io/Transporteria/

## Spelet

- Slumpgenererad värld. Samma världsnamn ger samma karta.
- Fem råvaror, fem förädlande industrier och byar som köper livsmedel, bränsle och varor.
- Byar med slumpade svenska ortsnamn som växer med gator och hus. Fler invånare ger fler passagerare och mer post.
- Bussar, postbilar, lastbilar och tåg med valfria vagnar. Nya modeller kommer med åren.
- Tågtrafik med signaler, köer, mötesspår och dubbelspår. Två tåg kan aldrig vara på samma spårsträcka.
- Ekonomi med drift, underhåll och lån.
- Sparas automatiskt i webbläsaren varje månad.

| Industri | Behöver | Tillverkar |
|---|---|---|
| Stålverk | Järnmalm + kol | Stål |
| Sågverk | Timmer | Virke |
| Livsmedelsfabrik | Spannmål | Livsmedel |
| Raffinaderi | Råolja | Bränsle |
| Fabrik | Stål + virke | Varor |

## Köra lokalt

Inget byggsteg och inga beroenden. Starta en webbserver i mappen och öppna http://localhost:8010:

    npm start

Testerna kräver Node 22 eller senare:

    npm test

## Koden

| Fil | Innehåll |
|---|---|
| `src/data.js` | Gods, industrier, fordon och priser. Ändra spelbalansen här. |
| `src/world.js` | Världsgenerering, spara och ladda |
| `src/sim.js` | Spelregler, utan koppling till webbläsaren |
| `src/names.js` | Ortnamn |
| `src/sprites.js`, `src/render.js` | Grafik, helt ritad i kod |
| `src/main.js` | Gränssnitt och spelloop |

## Kända begränsningar

- Bilar väntar inte på varandra och stannar inte för tåg i plankorsningar.
- Stationer har plats för hur många tåg som helst.
- Gods kan inte lastas om mellan fordon.
- Spelet kan inte förloras. Går kassan på minus kommer bara en varning.
- Sparat spel finns bara i den webbläsare där du spelat.

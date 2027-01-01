# Transporteria

Ett webbaserat transportspel för en spelare, inspirerat av klassiska transportspel. Bygg vägar och järnvägar, frakta råvaror till industrier som förädlar dem och få svenska byar att växa.

**Spela:** https://pasberg.github.io/Transporteria/

## Spelet

- Kartan kan vridas i steg om 90 grader, hela varvet runt. Byggnaderna är ritade från fyra håll. Rutnät och etiketter på orter, industrier, lager och fordon slås av och på i toppraden.
- Vägar och järnvägar kan gå rakt och diagonalt, med mjuka kurvor som fordonen följer.
- Hållplatser når 3 rutor åt varje håll och stationer 5. Båda kan uppgraderas i två steg, till högst 5 respektive 9 rutor. Byggnaderna blir större för varje nivå.
- Järnvägsstationer byggs med vald perronglängd, från 2 till 12 vagnar. Den kortaste perrongen på rutten avgör hur långt tåget får vara. Perronger kan förlängas i efterhand.
- Hus kan göras genomskinliga, så att vägarna bakom syns, och rivas mot en kostnad.
- Åar som rinner från inlandet till sjöar och hav. Orterna bygger egna broar när de växer.
- En lista över orter och industrier som kan sorteras på storlek eller tillgängligt gods, bokstavsordning och tillväxt.
- Stopp kan läggas till och tas bort mitt i en rutt utan att fordonet börjar om.
- Fåglar och fågelsträck som flyger förbi ibland, utom på vintern.
- Årstider som syns på kartan och påverkar skörd, skogsbruk, resande, post och vägfordonens fart.
- Egna fabriker. De är dyra att bygga, men varorna därifrån är gratis att hämta.
- Egna affärer och bensinstationer i orterna. De ger vinst på varje ton som orten köper, utöver betalningen för leveransen. Större orter köper mer, och bolagen delar på kunderna.
- Slumpgenererad, kuperad värld i fem storlekar. Samma världsnamn ger samma karta, och storleken styr antalet orter och industrier.
- Fem råvaror, fem förädlande industrier och byar som köper livsmedel och varor i affärer och bränsle på bensinstationer.
- Byar med slumpade svenska ortsnamn som växer med gator och hus. Fler invånare ger fler passagerare och mer post. Orterna börjar olika stora och står nästan still utan transporter. De växer främst på ytan, och helst mot hållplatser, industrier och vägar. Med tiden kommer höghus i centrum, som mest en tredjedel av husen. Ju tätare orten är, desto mer trafik.
- Bussar, postbilar, lastbilar och tåg med valfria vagnar. Nya modeller kommer med åren.
- Hållplatser och stationer får namn efter läget och det som finns intill, till exempel torg, kyrka, strand eller sågverket.
- En järnvägsstation och en hållplats som ligger intill varandra blir ett resenav. De delar på resande, post och gods och tar emot samma varor.
- Depåer för väg och järnväg, där fordonen köps och får service en gång om året. De tar emot passagerare och varor och lämnar några resande.
- Vagnar kan läggas till och tas bort på tåg som redan går. Bytet görs i depån.
- Omlastning av gods mellan fordon, till exempel från lastbil till tåg.
- Åtta marktyper, från gräsmark till berg, som kostar olika mycket att bygga på.
- Gods köps av industrin när det lastas och betalas vid leverans. Dyrare gods ger mer betalt per ruta, och förädlade varor kostar i proportion till sina råvaror. Passagerare och post är gratis att hämta.
- Industrier blir mätta. Den som får mer råvara än den hinner använda betalar mindre för frakten, tills lagret minskat.
- Kontrakt på att leverera en viss mängd gods eller post mellan två platser inom en viss tid. De ger en bonus utöver den vanliga betalningen.
- Upp till tre datorstyrda motspelare med egen ekonomi, som kör lastbilar, bussar och tåg och konkurrerar om gods och resande. De byter upp sina fordon, öppnar affärer, flyttar resurser från mättade industrier och söker sig till spelarens bästa linjer. Vägarna är gemensamma, och spår från olika bolag kan korsas.
- Tre svårighetsnivåer, Lätt, Normal och Svår, som väljs när världen skapas. De styr startkapital, fraktbetalning, drift, byggpriser och service.
- Vägfordon får närtillägg för de första 12 rutorna, mest för passagerare och post. Tåg lönar sig bäst på långa sträckor med mycket last.
- Lagerrutor vid industrierna som visar färdigt gods av maximala 500 ton. Fullt lager stoppar produktionen.
- Biltrafik med köer, trafikljus, bommar vid plankorsningar och ortsbor som kör egna bilar.
- Tunnlar för väg och järnväg, och ett verktyg som planar ut mark.
- Tågtrafik med signaler, köer, mötesspår och dubbelspår. Två tåg kan aldrig vara på samma spårsträcka.
- Ekonomi med drift, underhåll och lån. Siffrorna sparas år för år, och bolagen kan jämföras i diagram över värde, intäkter, resultat, marginal, fordon och levererat gods.
- Eget namn, företagsnamn och en valfri företagsfärg på fordon, stationer, egna fabriker, toppraden och menyerna. De väljs när spelet startar och kan ändras under Meny.
- Fordon kan döpas om. Fordon med samma stopp bildar en linje med namn efter ändstationerna, och alla linjer finns i en lista.
- Ljud från trafik, tåg och industrier som följer det som syns i bild. Längre ut hörs bara vind. En lugn musikslinga spelas i bakgrunden. Allt räknas fram i webbläsaren, utan ljudfiler, och styrkan ställs in under Meny.
- Sparas automatiskt i webbläsaren varje månad. Flera omgångar kan sparas under egna namn, laddas igen och flyttas mellan datorer som filer.

| Industri | Behöver | Tillverkar |
|---|---|---|
| Stålverk | Järnmalm + kol | Stål |
| Sågverk | Timmer | Virke |
| Livsmedelsfabrik | Spannmål | Livsmedel |
| Raffinaderi | Råolja | Bränsle |
| Fabrik | Stål + virke | Varor |
| Bensinstation | Bränsle | |
| Affär | Livsmedel och varor | |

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
| `src/rivals.js` | Datorstyrda motspelare |
| `src/deals.js` | Kontrakt |
| `src/names.js` | Ortnamn |
| `src/compare.js` | Diagram som jämför bolagen |
| `src/sprites.js`, `src/vehicles.js`, `src/render.js` | Grafik, helt ritad i kod |
| `src/firm.js` | Spelarens och företagets namn och färg |
| `src/saves.js` | Sparade omgångar i webbläsarens databas |
| `src/main.js` | Gränssnitt och spelloop |

## Kända begränsningar

- Stationshusen ritas alltid bakom spåret, så att tågen syns hur kartan än är vriden.
- Stationer har plats för hur många tåg som helst.
- Spelet kan inte förloras. Går kassan på minus kommer bara en varning.
- Sparade spel finns bara i den webbläsare där du spelat, om du inte sparar dem till fil.

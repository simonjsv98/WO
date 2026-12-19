# Weekly

Planera och bocka av veckans träning, för mobilen och i samma stil som RECIPES:

- **Styrka** 2 pass i veckan, fokus på ryggen – för att klara mycket arbete vid ladan utan att överanstränga mig.
- **Kondition** 2 pass i veckan, 20 minuter – för mer ork och hälsa på lång sikt.
- **Rehab** 5 pass i veckan – för mindre smärta i vardagen och möjligheten att göra det jag vill i framtiden.

Live: https://simonjsv98.github.io/WO/

- Varje vecka får sina pass från målen. Lägg dem på dagar med **+** eller genom att trycka på ett pass, och bocka av med ringen.
- Startsidan visar veckans rutor, dagens pass, målen och statistiken. Kortet Planera veckan öppnar veckoschemat, där hela veckan syns på en skärm. Dra ett pass till en dag eller tillbaka till Att planera. Fördela åt mig lägger ut passen på dagarna som är kvar, med Ångra.
- Nästa vecka börjar med passen på samma dagar som du planerade dem förra veckan.
- Bockar du av ett pass som var planerat senare i veckan flyttas det till idag.
- Målen per vecka ändras under inställningarna och gäller från den här veckan.
- Varje vecka sparas, även veckor då appen inte öppnades, och varje avbockat pass får sitt datum. Statistik över veckorna som är slut visas längst ner, med ett stapeldiagram per sort över de senaste 12 veckorna.
- Allt sparas i webbläsaren på telefonen. Under inställningarna kan du spara en säkerhetskopia som fil och läsa in den igen.
- Molnet: under inställningarna kan appen kopplas till ett privat GitHub-repo (till exempel `simonjsv98/weekly-data`) med en fine-grained token som bara får läsa och skriva i det repot. Då sparas allt också i filen `weekly.json` där, och hämtas tillbaka på en ny telefon eller om appen tagits bort från hemskärmen.

Tidigare appar som ligger kvar bredvid:

- `tom/` – den förra träningsappen (faser, supersets, övningsbyten). Koden finns på grenen `backup/tom-app-2026-12-19`.
- `odla/` – trädgårdsappen ODLA som låg på `main` innan. Koden finns på grenen `backup/odla-2026-12-19`.

## Utveckling

Inget byggsteg: `index.html` (stil) och `app.js` (allt annat) publiceras som de är.

```bash
python3 -m http.server   # öppna http://localhost:8000/
```

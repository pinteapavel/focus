# Temele creatorilor

Temele din **Settings › Creators**. Fiecare are un cod; tema apare la cineva doar după ce introduce codul
sau apasă „Keep it” după ce a deschis linkul creatorului.

## Cum adaugi o temă

1. Fă un folder `themes/<nume>/` (litere mici, cifre, `-`) și pune în el fundalul: o imagine `.webp` sau `.jpg`,
   de preferat 1920×1080 și sub 400 KB. Site-ul pune peste ea un strat întunecat, ca textul să se citească.
2. Adaugă tema în `themes/creators.json`, care e o listă (pornește goală: `[]`):

```json
[
  {
    "code": "EXEMPLU",
    "name": "Nume Creator",
    "handle": "@numecreator",
    "link": "https://www.youtube.com/@numecreator",
    "accent": "#8458c8",
    "background": "themes/nume-creator/background.webp"
  }
]
```

| Câmp | Ce e |
|---|---|
| `code` | codul, 2–24 caractere: litere fără diacritice, cifre, `-`, `_`. Majusculele nu contează. Unic. |
| `name` | numele afișat pe card și în bară |
| `handle` | numele de pe rețea, cu `@` (poate lipsi) |
| `link` | pagina creatorului, cu `https://` (poate lipsi; altfel handle-ul nu e link) |
| `accent` | culoarea de accent, exact în forma `#rrggbb` |
| `background` | calea imaginii, `themes/<nume>/<fișier>`, fără spații sau diacritice |

3. Publică. Linkul pentru creator: `https://clockus.live/app.html?theme=exemplu`.

O temă scrisă greșit e sărită, cu un avertisment în consola browserului. Un JSON invalid (de exemplu o virgulă
în plus după ultima temă) oprește toată lista, deci verifică-l înainte.

## De știut

- **Nu schimba codul** unei teme publicate: cine a deblocat-o ar pierde-o. Dacă ștergi o temă, cei care o
  foloseau revin la tema lor.
- **Fundal nou = nume de fișier nou** (`background-2.webp`), altfel browserele îl păstrează pe cel vechi.
- Codurile nu sunt secrete: `creators.json` e public, ca tot site-ul.
- Fundalul se descarcă doar cât tema e folosită. Cardul unei teme nefolosite arată o lumină în culoarea de accent.
- Salvare: în `ui` (`creators` = coduri deblocate, `creator` = tema folosită, `ownAccent` = codul temei peste care
  omul și-a ales alt accent), local și în setările sincronizate. Tema și accentul proprii rămân neschimbate dedesubt.
- Linkul doar arată tema; se salvează la „Keep it”. „Use default” revine la tema de dinainte.
- GoatCounter: un eveniment `creator-theme-<COD>` la fiecare deblocare (cod nou introdus sau „Keep it”).

# Daybook: a sales sheet as a dashboard

Live demo: https://rdharshan2346-stack.github.io/daybook/

Open a CSV or Excel (.xlsx) sales file and see revenue, best sellers, payment
types and busy hours. It is plain HTML, CSS and JavaScript with no server, and
the file you open is read inside your browser and never uploaded.

**The sample shop and all its sales are made up.**

## Columns it reads
`date`, `item`, `price` (or `amount`) are needed. `time`, `category`,
`quantity` and `payment` are optional. "Download a template" on the page gives
an example. Dates like 5/3/2026 are read as day/month unless the file shows
month/day.

## Run it
Open `index.html`, or serve the folder with `python -m http.server`.

Excel files are read with [read-excel-file](https://gitlab.com/catamphetamine/read-excel-file)
(MIT licence, in `vendor/`).

Built with AI help.

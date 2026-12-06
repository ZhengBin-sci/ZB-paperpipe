# ZB-paperpipe

**From a screening spreadsheet to a Zotero-ready library — reproducibly.**

You reviewed 200 abstracts in a spreadsheet and kept 75. Now you need those 75 as Zotero
items with metadata and, hopefully, the PDFs. Doing that by hand is an afternoon per
batch; doing it with a series of one-off scripts is a trap, because the fourth run is
when you discover that half your RIS entries have no attachment and the other half have
the journal abbreviation `acoj`.

ZB-paperpipe is the pipeline I use for my own literature reviews. It takes a sheet whose
columns you already have (`id`, `doi`, `title`, …) and produces:

| step | command | what you get |
|---|---|---|
| ⓪ find | `search` | OpenAlex boolean query → candidate list (+ `--strict` local re-check) |
| ① metadata | `meta` | Crossref / OpenAlex / Unpaywall merged, per-record audit trail |
| ② full text | `pdf` | OA PDFs through an 8-step cascade, per-failure classification |
| ③ package | `build` | `zotero_import.ris` + `metadata_master.csv` + reports |
| ④ tidy | `aggregate` | one merged to-manual list (xlsx) grouped by publisher |

Everything is idempotent: re-running `meta` only fills gaps, re-running `pdf` only
fetches what is missing, and `build` is offline and takes a second.

## Why RIS and not the Zotero API

Writing into the library needs the local API (often disabled) and still leaves you
mounting attachments one by one. RIS import is the official path, and two RIS fields do
all the work:

* `SP` → **Pages**
* `L1 - pdf/<id>.pdf` → **attachment**, resolved *relative to the .ris file*

So: put `pdf/` next to `zotero_import.ris`, import, done.

Two deliberate choices you should know about before you are surprised by them:

1. **The batch id goes to Call Number, not Pages.** `--id-extra` writes the real page
   range into `SP` and the id (`W4404173560`) into `CN` → Zotero `callNumber`, with an
   `ID: …` line in Extra. That is what makes "rename attachment from parent metadata"
   usable (`{{ callNumber }}`), instead of turning 75 PDFs into `253-270.pdf`.
2. **No keyword tags by default.** `--no-meta-tags` with `--max-keywords 0` keeps
   `openalex` / `oa:gold` / `pdf:ok` and the six author keywords out of your tag pane.
   Keep them if you want them; they are genuinely useful for triage, just noisy.

## Install

```bash
uv tool install zb-paperpipe      # or: pipx install zb-paperpipe
zb-paperpipe doctor
```

From a clone:

```bash
git clone https://github.com/<you>/ZB-paperpipe
cd ZB-paperpipe
uv sync
uv run zb-paperpipe doctor
```

Python ≥ 3.11 (uses `tomllib`); the only runtime dependency is `openpyxl`.

## Quickstart with the demo sheet

```bash
export PAPER_ROOT=$PWD/demo          # data root: sheets + work/ live here
export PAPER_EMAIL=you@example.org   # polite pool for Crossref/OpenAlex/Unpaywall
cp examples/sample_sheet.csv demo/
cat > demo/paperpipe.toml <<'TOML'
[[batch]]
name  = "demo"
label = "Demo sheet"
sheet = "sample_sheet.csv"
TOML

zb-paperpipe inspect demo/sample_sheet.csv --work demo/work/demo
zb-paperpipe meta --batches demo
zb-paperpipe pdf --batches demo
zb-paperpipe build --batches demo
zb-paperpipe aggregate
```

The demo DOIs are fake (`10.5555/demo.*`), so `meta` will report five 404s and one
resolved record — that is the point: you can watch the failure classes and the reports
without touching your data.

## Commands

| command | network | what it does |
|---|---|---|
| `doctor` | – | environment + per-batch progress table |
| `inspect SHEET --work DIR` | – | parse one sheet, guess columns, warn on missing DOI/title |
| `meta` | ✓ | three-source metadata, resumable (`--retry-missing`) |
| `pdf` | ✓ | OA PDF cascade, `--jobs`, per-host circuit breaker |
| `adopt` | – | identify hand-downloaded PDFs by **content**, not filename |
| `build` | – | `ris` → `verify` → `report` |
| `aggregate` | – | merged to-manual xlsx + stats markdown |
| `check-pdfs` | – | header/footer/size + ledger consistency |
| `audit` | – | fields missing, failure classes, PDF coverage |
| `search` | ✓ | OpenAlex boolean query; `--strict` re-checks terms locally |
| `selftest` | – | 52 offline assertions of the vendored intake engine |

All batch commands accept `--batches name1,name2` (default `all` = batches with
`in_all = true`), `--work-root DIR`, and `--dry-run`.

### Keeping notes on the to-manual sheet

`build` regenerates `待人工获取.xlsx` every run, so any column you add by hand would
normally vanish. It is carried across instead:

* add a `Note` column to the first sheet and type into it — the next `build` reads it
  into `notes.csv` before the sheet is rewritten and writes it back afterwards;
* or edit `notes.csv` directly (`id,note`). That file is the source of truth; the sheet
  is only a projection of it. Deleting a row there clears that cell on the next `build`.

Whichever file you touched last wins: if `notes.csv` is newer than the sheet, `build`
skips reading the sheet and rewrites the `Note` column from the CSV. The column itself is
styled like the rest of the table (same header fill, top-aligned and wrapped body, width
32) and is included in the sheet's autofilter.

## Configuration

Everything that varies lives in environment variables — no code edits, no paths in the
package.

| variable | default | meaning |
|---|---|---|
| `PAPER_ROOT` | current dir (parent if you run inside the repo) | data root: sheets, `work/`, `paperpipe.toml` |
| `PAPER_WORK` | `<PAPER_ROOT>/work` | output root |
| `PAPER_EMAIL` | `email` in `paperpipe.toml` | **required**; polite pool for Crossref/OpenAlex/Unpaywall |
| `PAPER_CONFIG` | `<PAPER_ROOT>/paperpipe.toml` | batch definitions |
| `OPENALEX_API_KEY` | – | optional; free key at <https://openalex.org/settings/api> |
| `OPENALEX_KEY_FILE` | – | file holding the key (see below) |
| `INTAKE_SCRIPT` | bundled `_vendor/intake.py` | override only if you want a local copy |

### Batches are data, not code

```toml
# paperpipe.toml, next to your sheets
email = "you@example.org"             # contact for the polite pool; keeps it out of git

[[batch]]
name       = "accept_part1"
label      = "Accept part1（86 条）"
title      = "Batch 1 intake report"
sheet      = "Accept part1.xlsx"     # relative to PAPER_ROOT
tag_cols   = "eligibility code"      # optional → RIS KW tags
tag_prefix = "screening"             # optional, default "screening"
in_all     = true                    # optional, whether --batches all includes it
```

### API key (optional but recommended)

Same idea for the contact address: `PAPER_EMAIL` wins, otherwise `email = "..."` in
`paperpipe.toml` — both live outside the repository, so nothing personal is committed.

Anonymous OpenAlex quota is shared per IP; a free key gets you a separate budget. The
key is read from, in order: `OPENALEX_API_KEY`, the file named by `OPENALEX_KEY_FILE`,
`$PAPER_ROOT/openalex.key`, `~/.openalex_api_key`. Plain text, one line; `KEY=value`,
`#` comments, quotes and BOM are tolerated. It is never printed or logged (`doctor`
shows only the source), and error URLs are masked. One more guard: `config.openalex_auth()`
returns the masked form (`&api_key=***`) unless the caller passes `reveal=True`, and only
the request builder in `code/search.py` does — so a stray probe or debug print cannot
leak the key.

```powershell
Set-Content -Path "$env:PAPER_ROOT\openalex.key" -Value $key -Encoding UTF8 -NoNewline
icacls "$env:PAPER_ROOT\openalex.key" /inheritance:r /grant:r "$env:USERNAME:(R)"
```

## Import into Zotero

1. Keep `pdf/` **next to** `zotero_import.ris` — the relative `L1` paths resolve against
   the `.ris` location. A missing file is silently dropped.
2. Zotero → File → Import → pick the `.ris` → *Place imported items in a new collection*.
3. Spot-check three items: `Pages` has the real range, `Call Number` has the id, the
   paperclip shows the PDF, the DOI resolves.
4. Select the attachments → *Rename File from Parent Metadata* with
   `{{ callNumber suffix=" - " }}{{ year }}` — **not** `{{ pages }}`.

## Design notes worth stealing

These are the lessons that cost me the most time; they are baked in, and each has a
comment or a test in the source.

* **Publisher WAF beats OA licence.** 26 gold-OA items, 15 of them 403 for scripts.
  Classify the failure (`403`, `402/401`, timeout, `404`, "landing page without PDF",
  certificate error, no OA copy) and hand a per-publisher xlsx to a human — do not retry
  a host that failed twice.
* **Account failures by redirected host.** `doi.org` is a springboard; a ScienceDirect
  403 recorded on `doi.org` turns 30 items into "no OA copy".
* **A filename is not evidence.** One real incident: `W4403561329.pdf` actually contained
  `10.1016/j.caeai.2023.100199` (`W4390414972`). `adopt` therefore reads XMP/watermark
  DOIs, then filename hints, and prefers a publisher watermark over file size.
* **Article numbers are not page ranges.** `10.1038/s41598-…` gives `89315-89315`;
  collapse it and relabel it `Article number:`, do not pretend it is a page range.
* **`--strict` exists because OpenAlex search covers the full text index.** A hit does
  not mean the terms are in the title or abstract; `--strict` re-checks locally and says
  *why* it dropped a row ("no abstract, cannot verify" vs "term only in full text").
* **No cursor on anonymous quota → offset paging.** `cursor=*` returns 401 without a
  key; `page=N&per-page=200` works. (`--limit` bounded to 10 000.)
* **Reports read the master CSV, not the PDF ledger.** Run `build` again after `pdf`,
  otherwise your report still claims 2/75 full texts while 25 sit in `pdf/`.

## Scope and honesty

This is a working tool, not a finished product. The cascade will not get you everything:
in my 207-item run, 109 full texts arrived and 98 did not, and the 98 are listed with a
failure class so a human can triage them in ten minutes rather than an hour. Coverage
gaps are reported, never papered over.

`ZB-` is my initials, not a standard. The `intake` engine is vendored under
`src/zb_paperpipe/_vendor/` so the package works without a separate install.
CLI messages are currently Chinese-only (`doctor`, error hints, report titles); the code
and this README are English. Localising the CLI is a mechanical change and is welcome —
open an issue if you need it.

## Not affiliated with Zotero

This project imports RIS files produced for Zotero; it is not affiliated with, endorsed
by, or supported by the Zotero project or the Corporation for Digital Scholarship.

## License

MIT. See [LICENSE](LICENSE).

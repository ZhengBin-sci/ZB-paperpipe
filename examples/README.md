# Examples

`sample_sheet.csv` — six rows with deliberately fake DOIs (`10.5555/demo.*`), used to
show the column guessing and the failure classes without touching real data.

```bash
mkdir -p /tmp/demo && cp sample_sheet.csv /tmp/demo/
export PAPER_ROOT=/tmp/demo
printf '[[batch]]\nname = "demo"\nlabel = "Demo"\nsheet = "sample_sheet.csv"\n' > /tmp/demo/paperpipe.toml
zb-paperpipe inspect /tmp/demo/sample_sheet.csv --work /tmp/demo/work/demo
zb-paperpipe meta --batches demo      # five 404s + one resolved record: expected
zb-paperpipe build --batches demo
```

Expected column mapping: `id → id`, `title → title`, `doi → doi`,
`eligibility code → tags (with --tag-cols)`, everything else → Extra.

A real sheet usually has at least `id` / `doi`; a `title` column is optional (it can be
filled from Crossref), but without `doi` you are relying on title search, which is
noticeably worse.

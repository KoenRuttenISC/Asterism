# Asterism proof of concept

One timed issue on *Cyberfunk #1*, built from static LIN records. Spec: `../research/asterism_poc_ui_spec.md`.

## Layout

- `source/catalog.json`: the works the fragments link to (keyed by URL), their relations and verbatim excerpts.
- `build_records.py`: reads `../research/asterism_poc_texts/fragments.md` and `parents.md` and the catalog; writes `records/` and `site/records.js`; checks the spec's data rules.
- `records/`: `works.json`, `links.json`, `issue.json` (generated).
- `site/`: the static page (`index.html`, `style.css`, `app.js`, `records.js`, `audio/`). No build step, no dependencies, no third-party requests.

## Use

```sh
python3 -I build_records.py      # after any edit to the fragments, parents or catalog
open site/index.html             # works from disk; or serve site/ from any static host
```

Deep links: `site/index.html#/w/<work-id>` opens a work; `?seek=<seconds>` loads the track at that point.

## Placeholders

- DID `did:web:dfunkt.art` and Lexicon namespace `art.dfunkt.lin.*` are drafts.
- Excerpts still missing are printed as `TODO` by the build.

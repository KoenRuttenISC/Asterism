# Asterism: proof of concept

Asterism keeps what a scene cares about attached to its work. Its records are specified in **LIN** (Linked Interpretation Notation, read as "line"): signed records that publish, connect and govern human interpretations of works. Every authored link between two works carries a public reason and the name of the person who made it.

This repository holds the draft spec and a working proof of concept built on it:

- **An issue:** a timed zine issue on one track, *Cyberfunk #1*. You listen while reading its annotations, and every reference opens the work it points to.
- **A web:** the map of the shared vocabulary around that issue: terms and links that were proposed from the issue and adopted by the web's curators, with the acts that decided them.
- **A Firefox extension:** shows the web around whatever page you are on (desktop sidebar, Android popup).

**Live:** [asterism.dfunkt.art/about](https://asterism.dfunkt.art/about/) · [the issue](https://asterism.dfunkt.art/cyberfunk-1/) · [the web](https://asterism.dfunkt.art/web/) · [the extension (signed, 0.2.1)](https://asterism.dfunkt.art/asterism.xpi)

**Status:** a proof of concept, December 2026. The records are static JSON shaped like the spec, under a placeholder identity (`did:web:dfunkt.art`, namespace `art.dfunkt.lin.*`). They are not yet signed or published to the AT Protocol network. The curator and member who sign the demo's governance acts are labelled placeholders, not real people.

## The spec

[`spec/lin-records.md`](spec/lin-records.md) is the core record set: Work, Concept, Link, Collection, Web, Admission, StateChange and Definition. It also covers how a term moves from an issue into a web's shared vocabulary (coined, taken up, proposed, decided), the governance acts, and a draft pact a scene can amend. Open questions are listed at the end.

## Layout

| Path | What it is |
|---|---|
| `spec/` | The LIN records spec (draft). |
| `texts/` | The issue's annotations (`fragments.md`) and section texts (`parents.md`). |
| `source/` | The works the annotations reference, work-to-work links, concepts and map labels. |
| `build_records.py` | Reads `texts/` and `source/`; writes `records/` and the client bundles; checks every record against the spec's fields. |
| `records/` | The generated records, one JSON file per record type. |
| `site/` | The issue page, the web's page and the landing page. Static, with no dependencies and no third-party requests. |
| `extension/` | The Firefox extension. See [`extension/README.md`](extension/README.md). |
| `serve.py` | A local server that supports byte ranges, so seeking in the audio works. |
| `deploy.sh`, `host/` | The deploy to the live site (Vercel). |

## Run it

The generated records and bundles are committed, so the site runs as it is:

```sh
python3 -I serve.py            # then open http://127.0.0.1:8765/
```

After editing anything in `texts/` or `source/`:

```sh
python3 -I build_records.py    # ERROR lines fail the build; TODO lines are content still owed
```

Python 3 only; no packages to install.

## Licences

- **Code:** MIT. See [`LICENSE`](LICENSE).
- **The spec** (`spec/`): [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- **The issue's texts and the records** (`texts/`, `records/`, `source/`): the LIN default terms, the same terms every record carries (`lin-default-draft-1`). Reading, linking, quoting, indexing, archiving and research are allowed, with attribution. **AI training is reserved.** See [`texts/TERMS.md`](texts/TERMS.md). Quoted excerpts of other works in `source/catalog.json` remain their authors', quoted for commentary with their sources.
- **The audio** (`site/audio/`): © dfunkt, all rights reserved. Included only so the demo runs. Not covered by the licences above.
- **Fonts:** Anonymous Pro, SIL Open Font License (`site/fonts/OFL.txt`).

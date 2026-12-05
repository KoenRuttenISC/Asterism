"""Build the proof-of-concept records (spec: research/asterism_poc_ui_spec.md, round 4/5, 6 Dec 2026).

Reads
  research/asterism_poc_texts/fragments.md   the annotations (the user's copy)
  research/asterism_poc_texts/parents.md     section titles and which annotations they hold
  source/catalog.json                        works the annotations reference, keyed by URL
  source/extra_works.json                    works no annotation references directly
  source/work_links.json                     work-to-work links (candidates until the user approves them)
  source/map_labels.json                     short labels for the map
Writes
  records/works.json, links.json, issue.json, web.json
  site/records.js and extension/records.js   the same records as a script, so pages open from disk
Prints every problem: ERROR lines fail the build; TODO lines are content still owed.

Run:  python3 -I asterism_poc/build_records.py
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
TEXTS = ROOT.parent / "research" / "asterism_poc_texts"
SRC = ROOT / "source"
OUT = ROOT / "records"

DID = "did:web:dfunkt.art"          # placeholder DID on the user's own domain (decided 2 Dec)
HANDLE = "dfunkt"
NSID = "art.dfunkt.lin"             # draft Lexicon namespace, placeholder
CREATED = "2026-12-06T00:00:00Z"
TERMS = {
    "version": "lin-default-draft-1",
    "aiTraining": "reserved",
    "allows": ["read", "link", "quote", "index", "archive", "research"],
    "attribution": "required",
}
TRACK_ID = "cyberfunk-1"
ISSUE_ID = "cyberfunk-1-issue"
ISSUE_URL = "https://asterism.dfunkt.art/cyberfunk-1"
MEDIA = "https://asterism.dfunkt.art/media/"
TRACK_SOURCES = [   # the issue's medium; the video's own duration sets the scrubber (161.3 s)
    {"url": MEDIA + "cyberfunk1-visualizer-720p.mp4", "type": "video/mp4", "playable": True, "duration": 161.28},
    {"url": MEDIA + "Cyberfunk1_192kbps.m4a", "type": "audio/mp4", "playable": True, "duration": 163.4},
]

RELATION_FAMILY = {
    "samples": "material", "quotes": "material", "versionOf": "material", "partOf": "material", "sameAs": "material",
    "descendsFrom": "lineage", "answers": "lineage", "revives": "lineage",
    "sameOccasion": "circumstance", "sameConditions": "circumstance",
    "kin": "judgment", "contrasts": "judgment", "pairs": "judgment",
    "extends": "stance", "departsFrom": "stance", "détourns": "stance",
    "reviews": "commentary", "interviews": "commentary", "describes": "commentary",
    "mentions": "issue", "annotates": "issue",
    # local terms (outside the taxonomy; flagged in the records and on the map)
    "cites": "commentary", "madeWith": "material", "droppedFrom": "circumstance",
    "interpolates": "material", "parallels": "judgment",
}
LOCAL_TERMS = {"cites", "madeWith", "droppedFrom", "interpolates", "parallels"}
HIERARCHICAL = {"partOf", "versionOf", "descendsFrom"}
STRUCTURAL = {"mentions", "annotates"}   # the issue's own links; need no reason

LINK_RE = re.compile(r"\[([^\]]+)\]\((https?://(?:[^()\s]|\([^()\s]*\))+)\)")
EM_RE = re.compile(r"\*([^*]+)\*")

problems = []


def uri(kind, rkey):
    return f"at://{DID}/{NSID}.{kind}/{rkey}"


def base(kind, rkey):
    return {"$type": f"{NSID}.{kind}", "uri": uri(kind, rkey), "did": DID, "createdAt": CREATED, "terms": TERMS}


def ts(s):
    m, sec = s.split(":")
    return int(m) * 60 + int(sec)


def runs(text, work_for):
    """Split one paragraph into runs: {'t': text, 'em': bool, 'work': id}."""
    out, pos = [], 0

    def plain(chunk):
        p = 0
        for m in EM_RE.finditer(chunk):
            if m.start() > p:
                out.append({"t": chunk[p:m.start()]})
            out.append({"t": m.group(1), "em": True})
            p = m.end()
        if p < len(chunk):
            out.append({"t": chunk[p:]})

    for m in LINK_RE.finditer(text):
        plain(text[pos:m.start()])
        label, url = m.group(1), m.group(2)
        em = bool(re.fullmatch(r"\*[^*]+\*", label.strip()))
        run = {"t": label.strip("*"), "work": work_for(url)}
        if em:
            run["em"] = True
        out.append(run)
        pos = m.end()
    plain(text[pos:])
    return [r for r in out if r["t"]]


def parse_annotations(text, work_for):
    anns = []
    for block in re.split(r"(?m)^## ", text)[1:]:
        head, _, body = block.partition("\n")
        m = re.match(r"(\d+:\d\d)\s+(.+)", head.strip())
        if not m:
            problems.append(f"annotation heading without a time: {head!r}")
            continue
        hear, lines = None, []
        for line in body.splitlines():
            if line.strip().lower().startswith("hear:"):
                hear = line.split(":", 1)[1].strip() or None
            else:
                lines.append(line)
        paras = [p.strip() for p in re.split(r"\n\s*\n", "\n".join(lines)) if p.strip() and p.strip() != "---"]
        t = m.group(1)
        anns.append({"id": "a" + t.replace(":", ""), "time": t, "start": ts(t), "heading": m.group(2).strip(),
                     "hear": hear, "paragraphs": [runs(p, work_for) for p in paras]})
    anns.sort(key=lambda a: a["start"])
    return anns


def parse_sections(text):
    secs = []
    for block in re.split(r"(?m)^## ", text)[1:]:
        head, _, body = block.partition("\n")
        cm = re.search(r"\*Children:\s*([^*]+)\*", body)
        secs.append({"title": head.strip(), "times": [c.strip() for c in cm.group(1).split(",")] if cm else []})
    return secs


def main():
    cat = json.loads((SRC / "catalog.json").read_text())
    extra = json.loads((SRC / "extra_works.json").read_text())["works"]
    wl = json.loads((SRC / "work_links.json").read_text())["links"]
    labels = json.loads((SRC / "map_labels.json").read_text())["labels"]

    works = {}

    def add_work(rkey, rec):
        if rkey not in works:
            works[rkey] = {**base("work", rkey), **rec}

    for rkey, w in cat["own"].items():
        rec = {**w, "author": HANDLE, "interest": "own"}
        if rkey == TRACK_ID:
            rec["sources"] = TRACK_SOURCES
        add_work(rkey, rec)

    url_to_id = {}
    for url, c in cat["byUrl"].items():
        rec = {k: v for k, v in c.items() if k not in ("id", "relation", "excerpt", "excerptFrom", "excerptNote", "interest")}
        rec["sources"] = [{"url": url, "addedBy": HANDLE, "status": "available"}]
        if c.get("interest") == "own":
            rec.update({"author": HANDLE, "interest": "own"})
        else:
            rec["excerpt"] = None if c.get("excerpt") is None else {"text": c["excerpt"], "from": c.get("excerptFrom", url)}
        add_work(c["id"], rec)
        url_to_id[url] = c["id"]
    for rkey, w in extra.items():
        add_work(rkey, {**w, "sources": [] if w.get("status") == "unavailable" else w.get("sources", [])})

    def work_for(url):
        if url not in url_to_id:
            problems.append(f"reference not in catalog: {url}")
            return None
        return url_to_id[url]

    anns = parse_annotations((TEXTS / "fragments.md").read_text(), work_for)
    secs = parse_sections((TEXTS / "parents.md").read_text())
    by_time = {a["time"]: a for a in anns}
    track_end = TRACK_SOURCES[0]["duration"]
    for i, a in enumerate(anns):
        a["end"] = anns[i + 1]["start"] if i + 1 < len(anns) else track_end
    sections = []
    for s in secs:
        ids = []
        for t in s["times"]:
            if t in by_time:
                by_time[t]["section"] = s["title"]
                ids.append(by_time[t]["id"])
            else:
                problems.append(f"section {s['title']} names a missing annotation {t}")
        sections.append({"title": s["title"], "annotations": ids})
    for a in anns:
        if "section" not in a:
            problems.append(f"annotation {a['time']} is in no section")

    # ---- links ----
    links = []
    issue_uri = uri("collection", ISSUE_ID)

    def add_link(subject_uri, object_id, relation, reason, layer, extra_fields=None):
        n = len(links) + 1
        rec = {**base("link", f"l{n:03d}"), "subject": subject_uri, "object": uri("work", object_id),
               "relation": relation, "family": RELATION_FAMILY.get(relation),
               "hierarchical": relation in HIERARCHICAL, "reason": reason, "author": HANDLE, "layer": layer}
        if relation in LOCAL_TERMS:
            rec["localTerm"] = True
        if relation not in RELATION_FAMILY:
            problems.append(f"unknown relation {relation!r}")
        if object_id not in works:
            problems.append(f"link to unknown work {object_id!r}")
        if extra_fields:
            rec.update(extra_fields)
        links.append(rec)
        return rec

    # the issue annotates its medium and mentions every work it references, in order of first reference
    add_link(issue_uri, TRACK_ID, "annotates", None, "issue")
    seen = []
    for a in anns:
        for para in a["paragraphs"]:
            for r in para:
                if r.get("work") and r["work"] not in seen:
                    seen.append(r["work"])
    for wid in seen:
        add_link(issue_uri, wid, "mentions", None, "issue")

    for x in wl:
        if x["subject"] not in works:
            problems.append(f"{x['id']}: unknown subject {x['subject']!r}")
            continue
        if x["layer"] not in ("web", "issue"):
            problems.append(f"{x['id']}: layer must be web or issue")
        add_link(uri("work", x["subject"]), x["object"], x["relation"], x.get("reason"), x["layer"],
                 {"source": x["id"], "status": x["status"]})
        if x["status"] != "approved":
            problems.append(f"TODO approve or drop {x['id']}: {x['subject']} {x['relation']} {x['object']} ({x.get('check', '')})")
        if not x.get("reason"):
            problems.append(f"TODO reason {x['id']}: {x['subject']} {x['relation']} {x['object']}")

    # ---- the issue and the demo web ----
    issue = {**base("collection", ISSUE_ID), "title": "Cyberfunk #1", "editor": HANDLE, "kind": "issue",
             "url": ISSUE_URL, "medium": uri("work", TRACK_ID), "timing": "timed",
             "sections": sections,
             "annotations": [{k: a[k] for k in ("id", "section", "time", "start", "end", "heading", "hear", "paragraphs")}
                             for a in anns],
             "items": [{"link": l["uri"], "annotation": None} for l in links if l["layer"] == "issue"]}
    web = {**base("web", "demo"), "title": "Demo web", "status": "demo web · one steward",
           "note": "A demonstration web for the proof of concept, with one steward. Not the pilot.",
           "stewards": [HANDLE], "selected": [l["uri"] for l in links if l["layer"] == "web"]}

    # ---- checks ----
    for w in works.values():
        rkey = w["uri"].rsplit("/", 1)[1]
        for k in ("did", "createdAt", "terms"):
            if not w.get(k):
                problems.append(f"{w['uri']} missing {k}")
        ex = w.get("excerpt")
        if ex and len(ex["text"]) > 300:
            problems.append(f"excerpt over 300 characters: {w['title']} ({len(ex['text'])})")
        if w.get("interest") != "own" and "excerpt" in w and ex is None and w.get("medium") == "text":
            problems.append(f"TODO excerpt: {w['title']}")
        lab = labels.get(rkey)
        if lab is None:
            problems.append(f"TODO map label: {rkey}")
        elif len(lab) > 16:
            problems.append(f"map label over 16 characters: {rkey} ({lab!r})")
        else:
            w["mapLabel"] = lab
    linked = {l["object"] for l in links} | {l["subject"] for l in links}
    for w in works.values():
        if w["uri"] not in linked:
            problems.append(f"TODO unconnected work: {w['title']}")

    OUT.mkdir(exist_ok=True)
    dump = lambda o: json.dumps(o, ensure_ascii=False, indent=2)
    (OUT / "works.json").write_text(dump(list(works.values())))
    (OUT / "links.json").write_text(dump(links))
    (OUT / "issue.json").write_text(dump(issue))
    (OUT / "web.json").write_text(dump(web))
    bundle = {"works": list(works.values()), "links": links, "issue": issue, "web": web, "editor": HANDLE}
    js = ("// generated by build_records.py from records/*.json; do not edit\nwindow.LIN_RECORDS = "
          + json.dumps(bundle, ensure_ascii=False) + ";\n")
    (ROOT / "site" / "records.js").write_text(js)
    ext = ROOT / "extension"
    if ext.is_dir():
        (ext / "records.js").write_text(js)

    n_web = sum(1 for l in links if l["layer"] == "web")
    print(f"{len(works)} works, {len(links)} links ({n_web} web, {len(links) - n_web} issue), "
          f"{len(anns)} annotations in {len(sections)} sections")
    todo = [p for p in problems if p.startswith("TODO")]
    errors = [p for p in problems if not p.startswith("TODO")]
    for p in errors:
        print("ERROR", p)
    for p in todo:
        print(p)
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()

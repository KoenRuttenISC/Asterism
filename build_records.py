"""Build the proof-of-concept records from the user's texts.

Reads  research/asterism_poc_texts/fragments.md, parents.md and source/catalog.json.
Writes records/works.json, links.json, issue.json.
Checks the spec's data rules and prints every problem; exits non-zero if any.

Run:  python3 -I asterism_poc/build_records.py
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
TEXTS = ROOT.parent / "research" / "asterism_poc_texts"
OUT = ROOT / "records"

DID = "did:web:dfunkt.art"          # placeholder DID on the user's own domain (decided 2 Dec)
HANDLE = "dfunkt"
NSID = "art.dfunkt.lin"             # draft Lexicon namespace, placeholder
CREATED = "2026-12-03T00:00:00Z"
TERMS = {
    "version": "lin-default-draft-1",
    "aiTraining": "reserved",
    "allows": ["read", "link", "quote", "index", "archive", "research"],
    "attribution": "required",
}
TRACK_ID = "cyberfunk-1"
TRACK_END = 163.4                   # seconds, from the WAV master

RELATION_FAMILY = {
    "samples": "material", "quotes": "material", "versionOf": "material", "partOf": "material", "sameAs": "material",
    "descendsFrom": "lineage", "answers": "lineage", "revives": "lineage",
    "sameOccasion": "circumstance", "sameConditions": "circumstance",
    "kin": "judgment", "contrasts": "judgment", "pairs": "judgment",
    "extends": "stance", "departsFrom": "stance", "détourns": "stance",
    "reviews": "commentary", "interviews": "commentary", "describes": "commentary",
    # local terms (webs extend the families); flagged in the output
    "cites": "commentary", "madeWith": "material",
}
LOCAL_TERMS = {"cites", "madeWith"}
HIERARCHICAL = {"partOf", "versionOf", "descendsFrom"}

LINK_RE = re.compile(r"\[([^\]]+)\]\((https?://(?:[^()\s]|\([^()\s]*\))+)\)")
ABBREV = re.compile(r"(?:\b(?:Dr|Mr|Mrs|Ms|St|Ltd|Inc|Bros|Co|vs|v|et al|e\.g|i\.e)|\b[A-Z])\.$")

problems = []


def uri(kind, rkey):
    return f"at://{DID}/{NSID}.{kind}/{rkey}"


def base(kind, rkey):
    return {"$type": f"{NSID}.{kind}", "uri": uri(kind, rkey), "did": DID, "createdAt": CREATED, "terms": TERMS}


def plain(md):
    md = LINK_RE.sub(lambda m: m.group(1), md)
    return re.sub(r"[*_]", "", md).strip()


def sentences(paragraph):
    """Split a paragraph into sentences, keeping abbreviations like 'Dr.' and initials intact."""
    out, cur = [], ""
    parts = re.split(r"(?<=[.!?])\s+", paragraph)
    for p in parts:
        cur = f"{cur} {p}".strip() if cur else p
        if ABBREV.search(cur):
            continue
        out.append(cur)
        cur = ""
    if cur:
        out.append(cur)
    return out


def ts(s):
    m, sec = s.split(":")
    return int(m) * 60 + int(sec)


def parse_fragments(text):
    frags = []
    for block in re.split(r"(?m)^## ", text)[1:]:
        head, _, body = block.partition("\n")
        m = re.match(r"(\d+:\d\d)\s+(.+)", head.strip())
        if not m:
            problems.append(f"fragment heading without a time: {head!r}")
            continue
        hear = None
        lines = []
        for line in body.splitlines():
            if line.strip().lower().startswith("hear:"):
                hear = line.split(":", 1)[1].strip() or None
            else:
                lines.append(line)
        body = re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()
        t = m.group(1)
        frags.append({"time": t, "start": ts(t), "title": m.group(2).strip(), "hear": hear, "body": body,
                      "id": "frag-" + t.replace(":", "-").zfill(4)})
    return frags


def parse_parents(text):
    parents = []
    for block in re.split(r"(?m)^## ", text)[1:]:
        head, _, body = block.partition("\n")
        cm = re.search(r"\*Children:\s*([^*]+)\*", body)
        children = [c.strip() for c in cm.group(1).split(",")] if cm else []
        body = re.sub(r"\*Children:[^*]+\*", "", body).strip()
        title = head.strip()
        parents.append({"id": "parent-" + re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-"),
                        "title": title, "children": children, "body": body})
    return parents


def link_mentions(body):
    """(url, link text, reason sentence) for every inline link."""
    found = []
    for para in body.split("\n\n"):
        for sent in sentences(para):
            for m in LINK_RE.finditer(sent):
                found.append((m.group(2), m.group(1), plain(sent)))
    return found


def main():
    cat = json.loads((ROOT / "source" / "catalog.json").read_text())
    frags = parse_fragments((TEXTS / "fragments.md").read_text())
    parents = parse_parents((TEXTS / "parents.md").read_text())
    frags.sort(key=lambda f: f["start"])

    works, links = {}, []

    def add_work(rkey, rec):
        if rkey in works:
            return
        works[rkey] = {**base("work", rkey), **rec}

    # own works
    for rkey, w in cat["own"].items():
        add_work(rkey, {**w, "author": HANDLE, "interest": "own"})
    for f in frags:
        add_work(f["id"], {"title": f["title"], "kind": "essay", "medium": "text", "credits": "dfunkt", "date": "2026-12-03",
                           "body": f["body"], "author": HANDLE, "interest": "own"})
    for p in parents:
        add_work(p["id"], {"title": p["title"], "kind": "essay", "medium": "text", "credits": "dfunkt", "date": "2026-12-03",
                           "body": p["body"], "author": HANDLE, "interest": "own", "role": "parent"})

    # catalogued works reached from the texts
    def work_for(url):
        c = cat["byUrl"].get(url)
        if not c:
            problems.append(f"link not in catalog: {url}")
            return None
        own = c.get("interest") == "own"
        rec = {k: v for k, v in c.items() if k not in ("id", "relation", "excerpt", "excerptFrom", "excerptNote", "interest")}
        rec["sources"] = [{"url": url, "addedBy": HANDLE, "status": "available"}]
        if own:
            rec.update({"author": HANDLE, "interest": "own"})
        else:
            rec["excerpt"] = None if c.get("excerpt") is None else {
                "text": c["excerpt"], "from": c.get("excerptFrom", url)}
            if c.get("excerptNote"):
                rec["excerptNote"] = c["excerptNote"]
        add_work(c["id"], rec)
        return c

    def add_link(subject, obj, relation, reason, interest=None, selector=None, extra=None):
        n = len(links) + 1
        rec = {**base("link", f"l{n:03d}"), "subject": uri("work", subject), "object": uri("work", obj),
               "relation": relation, "family": RELATION_FAMILY.get(relation),
               "hierarchical": relation in HIERARCHICAL, "reason": reason, "author": HANDLE}
        if relation in LOCAL_TERMS:
            rec["localTerm"] = True
        if relation not in RELATION_FAMILY:
            problems.append(f"unknown relation {relation!r}")
        if interest:
            rec["interest"] = interest
        if selector:
            rec["selector"] = selector
        if extra:
            rec.update(extra)
        links.append(rec)
        return rec

    # inline links in fragments and parents
    for doc in frags + parents:
        for url, text, sent in link_mentions(doc["body"]):
            c = work_for(url)
            if c:
                add_link(doc["id"], c["id"], c["relation"], sent, interest="own" if c.get("interest") == "own" else None,
                         extra={"linkText": plain(text)})

    # fragments belong to parents
    by_time = {f["time"]: f for f in frags}
    for p in parents:
        for t in p["children"]:
            if t not in by_time:
                problems.append(f"parent {p['title']} names a missing fragment {t}")
                continue
            add_link(by_time[t]["id"], p["id"], "partOf", None)   # structural: no reason needed
    for f in frags:
        if not any(f["time"] in p["children"] for p in parents):
            problems.append(f"fragment {f['time']} has no parent")

    # anchors: fragment describes the track at a time span
    anchor_uris = []
    track_src = cat["own"][TRACK_ID]["sources"][0]["url"]
    for i, f in enumerate(frags):
        end = frags[i + 1]["start"] if i + 1 < len(frags) else TRACK_END
        rec = add_link(f["id"], TRACK_ID, "describes", None,   # anchor: the heading says it
                       selector={"type": "FragmentSelector", "conformsTo": "http://www.w3.org/TR/media-frags/",
                                 "value": f"t={f['start']},{end:g}", "source": track_src},
                       extra={"hear": f["hear"]} if f["hear"] else None)
        anchor_uris.append(rec["uri"])

    # extra links from the catalog
    for x in cat["extraLinks"]:
        reason = x.get("reason")
        if not reason and x.get("reasonFromSentenceContaining"):
            src = next((d for d in frags if d["id"] == x["subject"]), None)
            hits = [s for p in (src["body"].split("\n\n") if src else []) for s in sentences(p)
                    if x["reasonFromSentenceContaining"] in plain(s)]
            reason = plain(hits[0]) if hits else None
            if not hits:
                problems.append(f"extra link {x['subject']}→{x['object']}: reason sentence not found")
        add_link(x["subject"], x["object"], x["relation"], reason, interest=x.get("interest"))

    issue = {**base("collection", "cyberfunk-1-issue"), "title": "Cyberfunk #1", "editor": HANDLE,
             "kind": "issue", "timing": "timed", "media": uri("work", TRACK_ID), "items": anchor_uris}

    # ---- checks (spec rules 7, 15, 16; FR-P0-05) ----
    own_ids = {k for k, w in works.items() if w.get("interest") == "own"}
    for w in works.values():
        for k in ("did", "createdAt", "terms"):
            if not w.get(k):
                problems.append(f"{w['uri']} missing {k}")
        ex = w.get("excerpt")
        if ex and len(ex["text"]) > 300:
            problems.append(f"excerpt over 300 characters: {w['title']} ({len(ex['text'])})")
        if w.get("interest") != "own" and "excerpt" in w and ex is None and w.get("medium") == "text":
            problems.append(f"TODO excerpt: {w['title']}")
    for l in links:
        s = l["subject"].rsplit("/", 1)[1]
        o = l["object"].rsplit("/", 1)[1]
        if s not in own_ids and o not in own_ids:
            problems.append(f"one-hop rule broken: {s} → {o}")
        if not l.get("reason") and l["relation"] != "partOf" and "selector" not in l:
            problems.append(f"link without reason: {s} → {o}")

    OUT.mkdir(exist_ok=True)
    (OUT / "works.json").write_text(json.dumps(list(works.values()), ensure_ascii=False, indent=2))
    (OUT / "links.json").write_text(json.dumps(links, ensure_ascii=False, indent=2))
    (OUT / "issue.json").write_text(json.dumps(issue, ensure_ascii=False, indent=2))
    # the page reads the same records from a script, so it also opens from disk
    bundle = {"works": list(works.values()), "links": links, "issues": [issue], "editor": HANDLE}
    (ROOT / "site" / "records.js").write_text(
        "// generated by build_records.py from records/*.json; do not edit\nwindow.LIN_RECORDS = "
        + json.dumps(bundle, ensure_ascii=False) + ";\n")

    print(f"{len(works)} works, {len(links)} links, {len(anchor_uris)} anchors")
    todo = [p for p in problems if p.startswith("TODO")]
    errors = [p for p in problems if not p.startswith("TODO")]
    for p in errors:
        print("ERROR", p)
    for p in todo:
        print(p)
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()

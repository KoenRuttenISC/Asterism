"""Build the proof-of-concept records (spec: research/asterism_poc_ui_spec.md, round 4/5, 6 Dec 2026).

Reads
  research/asterism_poc_texts/fragments.md   the annotations (the user's copy)
  research/asterism_poc_texts/parents.md     section titles and which annotations they hold
  source/catalog.json                        works the annotations reference, keyed by URL
  source/extra_works.json                    works no annotation references directly
  source/work_links.json                     work-to-work links (candidates until the user approves them);
                                             kind 'fact' = information on a work's card, 'meaning' = drawn, reason owed
  source/concepts.json                       standards, ideas and practices, and the links that tie works to them
  source/map_labels.json                     short labels for the map
Writes
  records/works.json, concepts.json, links.json, changes.json, issue.json, web.json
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
# The second signer the graduation demo needs (decided 7 Dec): a labelled placeholder, never a real person.
CURATOR_DID = "did:web:dfunkt.art:demo-curator"
CURATOR = "demo curator"
# The proposer (8 Dec): any member, the coiner too, once others use the term; independence lies in the uses,
# not in the proposer. The demo member is a labelled placeholder, never a real person; with the steward and the
# curator, the demo has three signers.
MEMBER_DID = "did:web:dfunkt.art:demo-member"
MEMBER = "demo member"
SIGNERS = {HANDLE: DID, CURATOR: CURATOR_DID, MEMBER: MEMBER_DID}


def proposal(g, author, what, problems):
    """The signer of a proposal: a member of the web (8 Dec). The coiner or author may propose too, once others
    use the term; the demo web sets no threshold, so uses are not checked here."""
    by = g.get("proposedBy", MEMBER)
    if by not in SIGNERS:
        problems.append(f"{what}: unknown proposer {by!r}")
    return {"did": SIGNERS.get(by, MEMBER_DID), "by": by, "placeholder": by != HANDLE}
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
    # links that tie works and concepts together (7 Dec: standard, practice, idea, work)
    "madeUnder": "concept", "revises": "concept", "engages": "concept", "uses": "concept",
    "discusses": "concept", "broader": "concept", "resultsFrom": "concept",
}
LOCAL_TERMS = {"cites", "madeWith", "droppedFrom", "interpolates", "parallels", "resultsFrom"}
HIERARCHICAL = {"partOf", "versionOf", "descendsFrom", "madeUnder", "revises", "engages", "uses", "discusses", "broader",
                "resultsFrom"}
CONCEPT_KINDS = {"standard", "idea", "practice"}
VOICES = {"intent", "interpretation", "sourced"}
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
    cj = json.loads((SRC / "concepts.json").read_text())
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

    # ---- concepts: standards, ideas, practices ----
    concepts = {}
    for c in cj["concepts"]:
        if c["kind"] not in CONCEPT_KINDS:
            problems.append(f"concept {c['id']}: unknown kind {c['kind']!r}")
        if c["id"] in works:
            problems.append(f"concept {c['id']} has the same id as a work")
        rec = {**base("concept", c["id"]), "kind": c["kind"], "label": c["label"], "altLabels": c.get("altLabels", []),
               "origin": c.get("origin"), "source": uri("work", c["source"]) if c.get("source") else None,
               "state": c.get("web", "adopted"), "mapLabel": c["label"]}
        if c.get("definition"):     # a signed version of the definition (7 Dec), by whoever wrote it
            d = c["definition"]
            rec["definition"] = {"text": d["text"], "by": d["by"], "did": SIGNERS.get(d["by"], DID)}
        if c.get("source") and c["source"] not in works:
            problems.append(f"concept {c['id']}: unknown source {c['source']!r}")
        if len(c["label"]) > 18:       # a concept's name is the concept: a little more room than a work's label
            problems.append(f"concept label over 18 characters: {c['label']!r}")
        concepts[c["id"]] = rec

    def ref(rkey):
        if rkey in works:
            return uri("work", rkey)
        if rkey in concepts:
            return uri("concept", rkey)
        return None

    # ---- the graduation history: signed acts, append-only; a concept's state follows from them ----
    changes = []
    for c in cj["concepts"]:
        g = c.get("graduation")
        if not g:
            continue
        cu = concepts[c["id"]]["uri"]
        act = {**base("stateChange", f"{c['id']}-propose"), "subject": cu, "act": "propose",
               **proposal(g, c.get("coinedBy"), c["id"], problems),
               "from": uri("collection", ISSUE_ID), "fromNote": g.get("proposedFrom"), "reason": g.get("proposalReason")}
        if g.get("passageOf"):      # the reason is the passage that names it: the anchor of that link (7 Dec)
            src = next((x for x in cj["links"] if x["id"] == g["passageOf"]), None)
            if not (src and src.get("anchor")):
                problems.append(f"{c['id']}: proposal passage {g['passageOf']!r} has no anchor")
            else:
                act["passage"] = {"annotation": src["anchor"]["annotation"], "exact": src["anchor"]["exact"], "link": src["id"]}
        if not (act["reason"] or act.get("passage")):
            problems.append(f"{c['id']}: proposal has neither a passage nor a reason")
        changes.append(act)
        if g.get("adoptedBy"):
            changes.append({**base("stateChange", f"{c['id']}-adopt"), "did": CURATOR_DID, "subject": cu,
                            "act": "adopt", "by": CURATOR, "placeholder": True, "reason": g.get("adoptionReason")})
            concepts[c["id"]]["state"] = "adopted"
            if not g.get("adoptionReason"):
                problems.append(f"TODO adoption reason (the demo curator's, the user's copy): {c['id']}")

    # ---- links ----
    links = []
    issue_uri = uri("collection", ISSUE_ID)

    # A link's reason is the passage of the zine that argues it (7 Dec): a W3C Web Annotation TextQuoteSelector
    # into one annotation (its id plus the exact words). The quote must still be in the text.
    ann_text = {a["id"]: "\n".join("".join(r["t"] for r in p) for p in a["paragraphs"]) for a in anns}

    def anchor_of(x):
        an = x.get("anchor")
        if not an:
            return None
        if an.get("annotation") not in ann_text:
            problems.append(f"{x['id']}: anchor names an unknown annotation {an.get('annotation')!r}")
            return None
        if an.get("exact") not in ann_text[an["annotation"]]:
            problems.append(f"{x['id']}: anchored passage no longer in {an['annotation']}: {an.get('exact')!r}")
            return None
        return {"type": "TextQuoteSelector", "annotation": an["annotation"], "exact": an["exact"]}

    def add_link(subject_uri, object_id, relation, reason, layer, extra_fields=None):
        n = len(links) + 1
        rec = {**base("link", f"l{n:03d}"), "subject": subject_uri, "object": ref(object_id),
               "relation": relation, "family": RELATION_FAMILY.get(relation),
               "hierarchical": relation in HIERARCHICAL, "reason": reason, "author": HANDLE, "layer": layer}
        if relation in LOCAL_TERMS:
            rec["localTerm"] = True
        if relation not in RELATION_FAMILY:
            problems.append(f"unknown relation {relation!r}")
        if rec["object"] is None:
            problems.append(f"link to unknown work or concept {object_id!r}")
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
        kind = x.get("kind", "meaning")
        if kind not in ("fact", "meaning"):
            problems.append(f"{x['id']}: kind must be fact or meaning")
        extra_fields = {"source": x["id"], "status": x["status"], "kind": kind}
        if kind == "fact":
            extra_fields["card"] = x.get("card")
        else:
            extra_fields["voice"] = x.get("voice", "interpretation")
            extra_fields["anchor"] = anchor_of(x)
        add_link(uri("work", x["subject"]), x["object"], x["relation"], x.get("reason"), x["layer"], extra_fields)
        if x["status"] != "approved":
            problems.append(f"TODO approve or drop {x['id']}: {x['subject']} {x['relation']} {x['object']} ({x.get('check', '')})")
        # the reason is the zine's own passage (7 Dec); facts need a source, not a reason
        if kind == "meaning" and not x.get("anchor") and not x.get("reason"):
            problems.append(f"TODO passage {x['id']}: {x['subject']} {x['relation']} {x['object']} (no passage in the issue argues it)")

    # links that tie works and concepts: sourced attributions are web links; readings and the artist's own
    # statements come from the issue. A reason is owed only by interpretations (7 Dec).
    for x in cj["links"]:
        su = ref(x["subject"])
        if su is None:
            problems.append(f"{x['id']}: unknown subject {x['subject']!r}")
            continue
        voice = x.get("voice", "interpretation")
        if voice not in VOICES:
            problems.append(f"{x['id']}: unknown voice {voice!r}")
        # In the web only by selection (7 Dec): a sourced attribution is seeded by the steward with its source;
        # a reading made in the issue enters the web only by graduation (proposed, then adopted, signed acts).
        g = x.get("graduation")
        rec = add_link(su, x["object"], x["relation"], x.get("reason"), "web" if (voice == "sourced" or g) else "issue",
                       {"source": x["id"], "status": x["status"], "kind": "meaning", "voice": voice, "check": x.get("check"),
                        "anchor": anchor_of(x), "seeded": voice == "sourced", "graduated": bool(g)})
        if g:
            changes.append({**base("stateChange", f"{x['id']}-propose"), "subject": rec["uri"], "act": "propose",
                            **proposal(g, HANDLE, x["id"], problems), "from": uri("collection", ISSUE_ID), "fromNote": g.get("proposedFrom"),
                            "reason": g.get("proposalReason")})
            changes.append({**base("stateChange", f"{x['id']}-adopt"), "did": CURATOR_DID, "subject": rec["uri"],
                            "act": "adopt", "by": CURATOR, "placeholder": True, "reason": g.get("adoptionReason")})
        if x["status"] != "approved":
            problems.append(f"TODO approve or drop {x['id']}: {x['subject']} {x['relation']} {x['object']}")
        own_label = voice == "intent" and x["relation"] == "madeUnder"
        if voice != "sourced" and not own_label and not x.get("anchor") and not x.get("reason"):
            problems.append(f"TODO passage {x['id']}: {x['subject']} {x['relation']} {x['object']} (no passage in the issue argues it)")

    # ---- which concepts each annotation names: the editor's own words (label or altLabel, whole words,
    # case ignored), never inferred. The web panel reveals them as the zine reaches that annotation (7 Dec).
    for a in anns:
        text = " ".join(r["t"] for para in a["paragraphs"] for r in para)
        a["concepts"] = [cid for cid, c in concepts.items()
                         if any(re.search(r"(?<![\w-])" + re.escape(lab) + r"(?![\w-])", text, re.I)
                                for lab in [c["label"], *c["altLabels"]])]

    # ---- the issue and the demo web ----
    issue = {**base("collection", ISSUE_ID), "title": "Cyberfunk #1", "editor": HANDLE, "kind": "issue",
             "url": ISSUE_URL, "medium": uri("work", TRACK_ID), "timing": "timed",
             "sections": sections,
             "annotations": [{k: a[k] for k in ("id", "section", "time", "start", "end", "heading", "hear", "paragraphs", "concepts")}
                             for a in anns],
             "items": [{"link": l["uri"], "annotation": None} for l in links if l["layer"] == "issue"]}
    web = {**base("web", "demo"), "title": "Demo web", "status": "demo web · not the pilot",
           "url": "https://asterism.dfunkt.art/web/",          # its read-only page: vocabulary, links, log
           "note": "A demonstration web for the proof of concept. Its member and its curator are labelled placeholders, not real people. Not the pilot.",
           "stewards": [HANDLE], "curators": [{"did": CURATOR_DID, "name": CURATOR, "placeholder": True}],
           "members": [{"did": MEMBER_DID, "name": MEMBER, "placeholder": True}],
           "selected": [l["uri"] for l in links if l["layer"] == "web"],
           "vocabulary": [c["uri"] for c in concepts.values() if c["state"] == "adopted"]}

    # ---- checks ----
    for w in works.values():
        rkey = w["uri"].rsplit("/", 1)[1]
        for k in ("did", "createdAt", "terms"):
            if not w.get(k):
                problems.append(f"{w['uri']} missing {k}")
        ex = w.get("excerpt")
        if ex and len(ex["text"]) > 300:
            problems.append(f"excerpt over 300 characters: {w['title']} ({len(ex['text'])})")
        # excerpts are optional (content freeze, 7 Dec): a work without one shows no quote, and the build owes nothing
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
    (OUT / "concepts.json").write_text(dump(list(concepts.values())))
    (OUT / "links.json").write_text(dump(links))
    (OUT / "changes.json").write_text(dump(changes))
    (OUT / "issue.json").write_text(dump(issue))
    (OUT / "web.json").write_text(dump(web))
    bundle = {"works": list(works.values()), "concepts": list(concepts.values()), "links": links,
              "changes": changes, "issue": issue, "web": web, "editor": HANDLE}
    js = ("// generated by build_records.py from records/*.json; do not edit\nwindow.LIN_RECORDS = "
          + json.dumps(bundle, ensure_ascii=False) + ";\n")
    (ROOT / "site" / "records.js").write_text(js)
    ext = ROOT / "extension"
    if ext.is_dir():
        (ext / "records.js").write_text(js)

    n_web = sum(1 for l in links if l["layer"] == "web")
    n_fact = sum(1 for l in links if l.get("kind") == "fact")
    print(f"{len(works)} works, {len(concepts)} concepts, {len(links)} links ({n_web} web, {len(links) - n_web} issue; "
          f"{n_fact} facts shown on cards), {len(changes)} graduation acts, {len(anns)} annotations in {len(sections)} sections")
    todo = [p for p in problems if p.startswith("TODO")]
    errors = [p for p in problems if not p.startswith("TODO")]
    for p in errors:
        print("ERROR", p)
    for p in todo:
        print(p)
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    main()

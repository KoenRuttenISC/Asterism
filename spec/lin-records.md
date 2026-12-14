# LIN records: core specification (draft)

*Draft, December 2026. Linked Interpretation Notation: the records of the Asterism project. Licensed CC BY 4.0. The proof of concept in this repository implements the core records; the open questions are listed at the end.*

LIN (Linked Interpretation Notation) is Asterism's protocol: signed records that publish, connect and govern human interpretations of works. This document fixes the **core record set**: what the pilot loop needs to run (an issue is read, terms and links are taken up, proposed, and adopted or declined by a web).

## Status

- **Format:** AT Protocol Lexicons. Records live in their authors' repositories and are addressed `at://<did>/<collection>/<rkey>`. Namespace `art.dfunkt.lin.*` is a placeholder.
- **What exists:** the proof of concept emits records in this shape (`asterism_poc/records/*.json`), and its build checks them against the 8 December version of this document. The 10 December changes are not yet in the build (`build_records.py`, `SPEC` and `ANNOTATION_FIELDS`). They add optional fields, so existing records still pass, except that an issue's Collection now requires `work`.
- **What does not exist yet:** Lexicon schema files, signatures, repositories, or a firehose. The proof-of-concept records are unsigned JSON. Every signer other than `did:web:dfunkt.art` is a labelled placeholder.

## Principles the format holds

1. **Every record is self-describing.** It carries its author's DID, its creation time and its author's terms of use in its own content, so a copy still names its author and terms.
2. **Records are acts by someone.** A record says who asserts what. Nothing is merged across authors.
3. **State is computed, never stored.** A term's or link's standing in a web, dormancy, whether something is contested, and the concept web around a term are all computed from records. They are never written into them.
4. **The passage is the reason, and the reason is public.** A link's reason is a selector into the passage that argues it, not a separate text. Every passage a link anchors to is in a public record. An issue's paid narrative, media and layout belong to its edition, which the application holds outside LIN. No link anchors there.
5. **Authority over spaces, never over other people's assertions.** A web governs what it selects and shows. It cannot alter or remove anyone's records.

## Common fields (every record)

| Field | Required | Meaning |
|---|---|---|
| `$type` | yes | `art.dfunkt.lin.<type>` |
| `did` | yes | the signer |
| `createdAt` | yes | ISO 8601 |
| `terms` | yes | the author's terms of use: `version`, `aiTraining` (default `reserved`), `allows` (default `read, link, quote, index, archive, research`; `embed` is never a default, see "Linking out and embedding"), `attribution`, `licensing` (optional: a uri or contact the author controls, where use beyond the defaults is agreed) |
| `supersedes` | no | the author's own earlier version of this record; only authors supersede their own records |

The record's address (`uri`) is not part of its content. The proof-of-concept files list it beside the content for convenience.

## Selectors

A selector points into a passage or into a work.

- **Text:** `{ "type": "TextQuoteSelector", "source": <collection uri>, "annotation": <id>, "exact": <the words> }`. This is the W3C Web Annotation selector, scoped to one annotation of a collection.
- **Media:** `{ "type": "FragmentSelector", "source": <work or collection uri>, "value": "t=92,105" }`. This uses W3C Media Fragments; for a mixtape, the place where two tracks meet is its passage. The selector names the version its times refer to.

## The eight core records

### Work
A reference to a work. The protocol never holds the work itself. **All media enters as a Work.** An image, clip or track in an issue is a Work, credited and carrying its maker's terms. An editor reuses an existing Work and writes a new one only when none exists. **An issue is a Work too** (`kind: issue`). Its Collection points to it, so the issue can be credited, linked to and answered.

| Field | Required | Meaning |
|---|---|---|
| `title` | yes | |
| `kind` | yes | form: track, release, set, mixtape, issue, article, review, book, image, video… |
| `medium` | yes | sound, image, text, moving image, performance, object, software, mixed (an issue in several media) |
| `credits` | no | credits as printed, plain text |
| `contributors` | no | `[{did, role}]`: who made it, as asserted by the record's author. When the author is the maker, the credit is signed by the person it belongs to. On an issue's Work, this list is who made the issue, and it is what applications read to pay the issue's makers. Authors of works the issue embeds are paid under their licence, not from this list. The protocol records who and on what terms, never how much. |
| `date` | no | |
| `sources` | no | where it can be had: `{url, type?, status?}` |
| `ids` | no | stable identifiers against link rot: `isrc`, `musicbrainz`, `hash` |
| `status` | no | `unavailable` when it was never released or is gone; the record and its context remain |

**Linking out and embedding.** A zine uses a work in one of two ways, and each annotation states which (`use` in a Collection's `works`):

1. **`link`: pointing out.** The zine points to where the work can be had (`sources`), under its author's terms. This is covered by the default `allows: link`. The zine owes nothing beyond the attribution the record already carries.
2. **`embed`: using it as content,** for example playing it in the zine's own player. This is a licence. It needs `embed` in the work's `allows`, which is never a default. Payment between the zine and the author is agreed at `licensing`, at the application layer. LIN records that the work is embedded, not the agreement.

**Rule:** a work may be embedded only if its maker signed the Work record (the record's `did` is among its `contributors`), or the record names a `licensing` contact the maker controls. Otherwise the zine links out. This keeps licensing with the maker when a curator wrote the record for someone else's work, such as a reused photo or interview.

### Concept
A term: a **standard** (what work is for), a **practice** (how it is made) or an **idea** (what a standard engages). The concept is signed by its coiner, or by whoever introduces an established term.

| Field | Required | Meaning |
|---|---|---|
| `label` | yes | |
| `kind` | yes | `standard`, `practice`, `idea` |
| `altLabels` | no | |
| `coinedIn` | no | selector: the passage where it was coined |
| `source` | no | work uri: where an established term comes from |

### Definition
A signed version of what a concept means. Anyone may define a term; versions sit side by side.

| Field | Required | Meaning |
|---|---|---|
| `concept` | yes | concept uri |
| `text` | yes | |
| `anchor` | no | selector: the passage it comes from |

### Link
One author's assertion that two things are related. A **meaning link** carries an interpretation; a **material link** states a checkable fact and is shown on a work's card, not drawn.

**A Link exists from publication.** Every explicit link in an issue is a Link record from the moment the issue is published. Most stay in their issue. A web selects one by reference, with a `propose` and then an `adopt` (StateChange): the web never copies a Link or writes a new one. A work that a passage only refers to is a **mention** inside the Collection, not a Link.

**Attribution is not a claim to payment.** Lineage and response relations record reasons. They make no one owed anything. Only two things do: `contributors` on an issue's Work, and a licence to embed.

| Field | Required | Meaning |
|---|---|---|
| `subject` | yes | work, concept, definition, link or stateChange uri, or a passage (a text selector). A link to a link is how a sourced fact is contested or corrected; a link to a stateChange is feedback on a proposal or a decision. For a work, optionally `{uri, selector}`, where a media selector names the moment the link applies to (`t=92,105`: "the break at 1:32 samples…"). This is the W3C target-with-selector pattern. Material links such as `samples`, `quotes` and `interpolates` use it most. |
| `object` | yes | as `subject` |
| `relation` | yes | see the vocabulary below |
| `voice` | meaning links | `intent` (an artist on their own work), `interpretation` (on someone else's), `sourced` (attributed to a source) |
| `anchor` | interpretations | selector: the passage that argues it, which is the reason |
| `reason` | no | text, only where no passage exists |
| `citation` | sourced links | uri of the source |
| `interest` | no | the author's declared interest in what they link: `own` (own work), `label`, `paid`, `gifted`. Undeclared interest is a breach a web's pact can sanction; each pact decides whether paid links show in its web. Commerce is not the problem; undisclosed interest is. |

**Relation vocabulary.** Webs may add local terms.

- **Between works and concepts:** `madeUnder`, `revises`, `engages`, `uses`, `discusses`, `détourns`.
- **Responses** (a contribution to a term's development): `develops`, `reinterprets`, `contests`. A work made under a term develops it, unless its artist says otherwise.
- **Equivalence across webs:** `exactMatch`, `closeMatch`.
- **Material, checkable facts** (shown on cards): `samples`, `quotes`, `interpolates`, `versionOf`, `partOf`, `sameAs`, `madeWith`, `droppedFrom`, `describes`, `cites`, `reviews`, `interviews`.
- **Lineage and judgment** (meaning, between works): `descendsFrom`, `answers`, `revives`, `pairs`, `contrasts`, `parallels`.

### Collection
An issue, a mixtape or a board: works read in an order, with annotations. **Any medium can lead.** An issue can be an essay with tracks attached, a mix with notes, or a gallery with commentary. A Collection holds the order and the **public** annotations. The edition holds the rest.

| Field | Required | Meaning |
|---|---|---|
| `title` | yes | |
| `kind` | yes | `issue`, `mixtape`, `board` |
| `work` | issue, mixtape | the Work record that is this collection, with its credits, contributors and terms |
| `medium` | no | the work the collection follows, if one leads (a track, a film). Absent when none does |
| `timing` | no | `timed` when annotations follow the leading work's clock. Absent: annotations are read in order |
| `url` | no | where it is published |
| `support` | no | where readers can pay for or support it: a paid edition, a print run, a patronage page. The records stay public; what is sold is the edition. The protocol handles no payments. |
| `sections` | no | `{title, annotations: [id]}` |
| `annotations` | yes | `{id, start?, heading?, hear?, section?, paragraphs?, works?}`. Each annotation has `paragraphs`, `works` or both. `start` (seconds) is required when the collection is `timed`. `paragraphs` are runs of text, and a run may reference a work by uri (a mention). `works` lists the Works this annotation presents in any medium (an image, a clip, a track) as `{work, use}`, where `use` is `link` or `embed` (see "Linking out and embedding" under Work). A wordless annotation's passage is a media selector on one of its works. Ids are stable, because selectors point to them. |

### Web
A scene's governed space: what it selects, and who may act in it.

| Field | Required | Meaning |
|---|---|---|
| `title` | yes | |
| `description` | no | |
| `url` | no | its read-only page |
| `stewards` | yes | DIDs; at least two for inclusion in the reference index |
| `curators` | no | DIDs; a role members can recall. Not needed when the pact has decisions made by drawn panels |
| `pact` | no | the web's own rules: `lapseAfter` (an unanswered proposal falls dormant), `dormantAfter` (inactivity before the web turns read-only), `floor` (any minimum the web sets for a case), `quorum` (k-of-n for governance acts), `reviewPeriod` (the time a proposal stays open for feedback before `adopt`, `fold` or `return` can take effect; it restarts when a proposal is revised), `deciders` (`curators`, or `panel`: a panel of `panelSize` members drawn by lot for each proposal or dispute). Absent means the protocol default: none. The appendix gives a draft pact a web can start from. |
| `edge` | no | which bridges show at the web's edge: `open`, or `members` |
| `forkOf` | no | the web it re-founds, with its history *(later)* |

### Admission
A person joins a web. The invitation card's vouch is folded in.

| Field | Required | Meaning |
|---|---|---|
| `web` | yes | |
| `member` | yes | DID |
| `vouchedBy` | yes | the member whose card admitted them |

Signed by a steward. Revocation is a StateChange.

**Admissions are public, under the member's pseudonym.** Membership lists are published, so gatekeeping can be audited and refusals appealed. The protection is pseudonymity, not secrecy; a member can use a separate pseudonym for more distance. Members-only webs, a later extension, would change this.

### StateChange
A signed act in a web's governance log. **Only these acts select; nothing is counted.**

| Field | Required | Meaning |
|---|---|---|
| `web` | yes | the web whose state changes |
| `subject` | yes | concept, link, work, admission or bridge uri |
| `act` | yes | `propose` (a member), `adopt`, `fold`, `return` (the web's deciders), `warn` (a sanction, see below), `seed` (a steward: an established term or a sourced link, with its source), `supersede`, `hideFromEdge`, `delist`, `revokeAdmission` |
| `passage` | propose | selector: the passage that coins or argues it |
| `from` | no | collection uri the proposal comes from |
| `definition` | adopt | the definition version the web holds (its own, or the one proposed) |
| `reason` | adopt, fold, return, seed | text; a governance act carries its reason. For `return`, what the revision must address |

**The decision cycle.** A web takes up a term or link in three steps, after Wikipedia's discussion practice:

1. **Propose.** A member's `propose`, with the passage that argues it.
2. **Feedback.** Anyone answers with Links to the proposal or its passage: `answers`, `contests`, `develops`, `cites`. Feedback is argument, not a vote; nothing in it is counted.
3. **Decide,** after the web's `reviewPeriod`: `adopt` (approve), `fold` (decline; the proposal stays on record) or `return` (send back for revision, with a reason). The proposer revises with a new `propose` that supersedes the earlier one (common field `supersedes`), and the review period restarts. The deciders weigh the arguments on the record. A decision is a StateChange by a role-holder, never a Link relation.

**Who decides.** Selection stays a person's act, on the evidence of use (decided 8 December; reaffirmed 11 December). A web's pact names its deciders: standing curators, or a **panel drawn by lot** for each proposal or dispute. A drawn panel makes the work incidental and spreads the power to select. Its members are pseudonymous to the parties, but anyone can check that they were eligible: members not in the vouch chain of the proposer, the coiner or the link's author. The panel signs its ruling in the role, with public reasons. The draw must be verifiable (for example from a public random beacon); see Open.

**Sanctions.** A web's ladder for gaming, collusion and undeclared interest: `warn` (recorded with its reason), then `delist` (the member's issues and links leave the web's map), then `revokeAdmission`. A web never deletes anyone's records (principle 5); only authors delete their own. Because state is computed, a revoked member's uses stop counting toward any `floor` at once.

`reviewPeriod` governs `adopt`, `fold` and `return` only. Safety acts (`hideFromEdge`, `delist`, `revokeAdmission`) take effect at once; a web's pact may require them to be confirmed afterwards (see the appendix).

## Computed, never stored

| State | Computed from |
|---|---|
| A concept or link is **in a web** | an `adopt` or `seed` by that web, not superseded |
| **Proposed** in a web | a `propose` with no decision yet |
| **Returned** | a `return` not yet answered by a revised `propose` |
| A decision **counts** | it is signed by role-holders up to the web's `quorum`, after the `reviewPeriod` of the proposal it decides; an earlier decision has no effect |
| **Dormant** proposal | a `propose` older than the web's `lapseAfter`, unanswered |
| **Dormant** term | the date of the last link that develops, reinterprets or contests it, or of the last work made under it. A date, not a score, and reversed by any new contribution |
| **Contested** | a `contests` link exists, signed and anchored. Applies to any target: a term, a definition, a link (a disputed fact) or a decision |
| **The concept web** of a term | every link pointing at the concept's uri, every definition of it, and every work made under it. It starts with the coiner. Readers see it through their own webs' labelers and blocks |
| A web's **vocabulary** and **selected links** | its acts |
| An issue's **mentions** | the work references inside its passages |

## Reused from AT Protocol

- identity, handles and key rotation;
- deletion, with a withdrawal notice that well-behaved clients honour; a withdrawn original leaves a marker that says who withdrew it and when;
- reporting (flags), blocking and labelers.

Subscriptions are not records: the reader's client keeps them, so there is no public follow graph.

## Not in the core

- **Dropped:** Tag, Scheme, ConceptRelation, Mapping (now Link relations), the four facets, Response (now the response relations).
- **Later:** Agent, Claim and Attestation (creator claims; not needed for payouts, by the embedding rule under Work); Vouch as its own record; RoleChange, Petition, Appeal, Ruling; Fork (`forkOf` on Web).

## Open

- **Citations for sourced links.** The proof of concept records its sources as editorial notes, not yet as `citation` uris.
- **Work `ids`.** None are filled in yet.
- **Lexicon files and signing** wait for the pilot.
- **Contributors on an issue.** An issue's `contributors` are listed by its publisher. Whether each contributor confirms (for example, a co-signed issue Work) is left to the pilot. The core stays at eight records. Settled 10 Dec: embedding is governed by the rule under Work, so payouts don't need a Claim record.
- **Terms that differ by party.** `terms` is one set per record, chosen by its author. Whether a label, a fan and a curator can receive different terms is open (the user is asking the pilot partner). Such terms would be agreements between parties: a record that both sign, or contracts kept outside LIN.
- **A verifiable draw.** Who runs the lottery for panels, and how anyone checks it. Part of the pact-executor question below.
- **The roster lives in one repository.** `stewards` and `curators` are fields of the Web record, which its author alone can rewrite. Candidate fix: roster changes as quorum-signed acts (`appoint`, `recall`), with the current roster computed by the index; and a pact executor that holds a web's authority key and acts only on quorum-signed acts.
- **Deferred edge cases:** what happens to other people's links that quote a withdrawn issue, and external pages as the `source` of a text selector.

## Appendix: draft pact (default, amendable)

A starting point a scene amends, never a rule the protocol imposes (the federal contract: the designer drafts, the participants decide). The pilot should first write down how the scene already decides, and use this table as a checklist of what must be settled. Rows marked *field* map to `pact`; the rest are practice the web records in its own words until the core can express them.

| Question | Default |
|---|---|
| Founding | The scene's existing collective signs the Web record, with at least 3 stewards. Their reasons are public. |
| Deciders | *field* `deciders: panel`, `panelSize`: 3 members drawn by lot for each proposal, excluding the parties' vouch chains. Pseudonymous to the parties; the ruling is signed as the panel, with public reasons. A scene may choose standing curators instead (nominated by members, confirmed by steward quorum, 12-month terms). |
| Recall | By steward quorum, or by petition of a set share of members. |
| Steward terms | Fixed, staggered terms (default: 6 months; at most 2 in a row, then a break of one term), so the roster never changes all at once. Recall still applies within a term. Spreads the administrative load and keeps the role from becoming anyone's own. |
| Vocabulary decisions | Proposals come from members, once others have taken the term or link up (*field* `floor`, optional; the panel may still adopt an emerging link on a strong argument). *field* `quorum`: a majority of the panel to adopt, fold or return, always with a reason. *field* `reviewPeriod`: 7 days. No one decides on their own proposal. |
| Sanctions | Warning, then delisting from the web's map, then exclusion. Decided by a drawn panel, with reasons. Never deletion of anyone's records. |
| Admission | Any member vouches; a steward signs. Each member has a limited number of cards per period. |
| Safety | **Two speeds:** one steward may delist or hide at once. A quorum of stewards confirms within a set number of days, or the act lapses. Fast protection, slow legitimacy. |
| Disputes | An arbiter from a third web. Advisory, unless both pacts bind themselves to it. |
| Exit | Leaving is always open; a fork carries the history. |

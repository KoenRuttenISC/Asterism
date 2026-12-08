// The demo web's page, read-only (notes, 7 Dec: the graduation track as a living page derived from a signed log).
// Built from the same records as the issue page; nothing is sent anywhere.
(function () {
  "use strict";
  const R = window.LIN_RECORDS;
  const $ = (id) => document.getElementById(id);
  const tail = (u) => u.split("/").pop();
  const works = new Map(R.works.map((w) => [w.uri, w]));
  const concepts = new Map((R.concepts || []).map((c) => [c.uri, c]));
  const SHAPE = { standard: "□", idea: "◇", practice: "△" };
  const KIND = { standard: "Standards", idea: "Ideas", practice: "Practices" };
  const ISSUE = "../";                                   // the issue page, relative to this one
  const annById = new Map(R.issue.annotations.map((a) => [a.id, a]));

  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    for (const k in attrs || {}) if (attrs[k] != null) n.setAttribute(k, attrs[k]);
    for (const c of kids) if (c != null) n.append(c);
    return n;
  }
  // a node's name, linked: a concept to its entry on this page, a work to where it lives
  function nameOf(u) {
    const c = concepts.get(u);
    if (c) return el("a", { href: "#c-" + tail(u) }, c.label);
    const w = works.get(u);
    if (!w) return document.createTextNode(tail(u));
    const s = (w.sources || []).find((x) => /^https?:/.test(x.url));
    return s ? el("a", { href: s.url, target: "_blank", rel: "noopener" }, w.title) : document.createTextNode(w.title);
  }
  const from = (note) => (note || "").replace(/^the issue/, R.issue.title);
  function actLine(a) {
    const who = a.placeholder ? a.by + " (a placeholder, not a real person)" : a.by;
    // the record's fixed terms in their own colours (as in the panel), apart from the free text that follows
    const key = a.act === "propose" ? "proposed" : a.act === "adopt" ? "adopted" : "act";
    const label = a.act === "propose" ? "Proposed by" : a.act === "adopt" ? "Adopted by" : a.act + " by";
    const head = [el("span", { class: "kw kw-" + key }, label),
      " " + who + (a.act === "propose" && a.fromNote ? ", from " + from(a.fromNote) : "") + ". ",
      el("span", { class: "kw kw-motivation" }, "Motivation"), " "];
    if (a.reason) return [...head, el("span", null, a.reason)];
    // a proposal's motivation is the passage that argues it: its own (a concept), or its link's
    if (a.passage) {
      const an = annById.get(a.passage.annotation);
      if (an) return [...head, el("a", { href: ISSUE + "#" + an.id + "&l=" + encodeURIComponent(a.passage.link),
        title: "The passage at " + an.time }, "link")];
    }
    const l = R.links.find((x) => x.uri === a.subject), pl = l && a.act === "propose" && passageLink(l, "link");
    return pl ? [...head, pl] : [...head, el("span", { class: "placeholder" }, "none given")];
  }
  function passageLink(l, text) {
    const an = l.anchor && annById.get(l.anchor.annotation);
    if (!an) return null;
    return el("a", { href: ISSUE + "#" + an.id + "&l=" + encodeURIComponent(l.source), title: "The passage at " + an.time },
      text || "argued at " + an.time);
  }

  $("title").textContent = R.web.title;
  $("status").textContent = R.web.status;
  $("note").textContent = R.web.note;

  // ---- vocabulary, by kind; each term with its history and what it ties together
  const drawn = R.links.filter((l) => l.kind !== "fact" && !["mentions", "annotates"].includes(l.relation));
  for (const kind of ["standard", "idea", "practice"]) {
    const list = (R.concepts || []).filter((c) => c.kind === kind);
    if (!list.length) continue;
    $("concepts").append(el("h3", null, KIND[kind]));
    for (const c of list) {
      const box = el("article", { class: "concept", id: "c-" + tail(c.uri) });
      const head = el("div", { class: "concept-head" },
        el("span", { class: "shape", "aria-hidden": "true" }, SHAPE[kind]),
        el("span", { class: "name" }, c.label),
        c.altLabels && c.altLabels.length ? el("span", { class: "alt" }, "also: " + c.altLabels.join(", ")) : null,
        el("span", { class: "badge " + c.state }, c.state === "adopted" ? "in the vocabulary" : "proposed"));
      box.append(head);
      const meta = el("p", { class: "meta" }, el("span", { class: "kw kw-origin" }, "Origin"), " " + (c.origin || "not given"));
      if (c.source) meta.append(" · source: ", nameOf(c.source));
      box.append(meta);
      if (c.definition) box.append(el("p", { class: "meta" }, el("span", { class: "kw kw-definition" }, "Definition"),
        " signed by " + c.definition.by + ": ", el("span", null, c.definition.text)));
      const acts = (R.changes || []).filter((a) => a.subject === c.uri);
      if (acts.length) box.append(el("ul", { class: "history" }, ...acts.map((a) => el("li", null, ...actLine(a)))));
      const ties = drawn.filter((l) => l.subject === c.uri || l.object === c.uri);
      if (ties.length) {
        const p = el("p", { class: "ties" }, "Ties: ");
        ties.forEach((l, i) => {
          if (i) p.append(" · ");
          if (l.object === c.uri) p.append(nameOf(l.subject), " ", el("span", { class: "rel" }, l.relation), " ", c.label);
          else p.append(c.label, " ", el("span", { class: "rel" }, l.relation), " ", nameOf(l.object));
          p.append(l.layer === "web" ? " (web)" : " (issue)");
        });
        box.append(p);
      }
      $("concepts").append(box);
    }
  }

  // ---- links the web holds, and why: graduated from an issue, or seeded by the steward with a source
  const inWeb = drawn.filter((l) => l.layer === "web").sort((a, b) => (b.graduated ? 1 : 0) - (a.graduated ? 1 : 0));
  for (const l of inWeb) {
    const row = el("div", { class: "link-row" },
      el("div", null, nameOf(l.subject), " ", el("span", { class: "rel" }, l.relation), " ", nameOf(l.object)),
      el("div", { class: "why" }, l.graduated ? "graduated from " + R.issue.title : l.seeded ? "seeded by the steward from a source" : "selected"));
    if (l.graduated) {
      const acts = (R.changes || []).filter((a) => a.subject === l.uri);
      row.append(el("ul", { class: "history" }, ...acts.map((a) => el("li", null, ...actLine(a)))));
    } else if (l.seeded && l.check) {
      row.append(el("div", { class: "hint" }, "Source: " + l.check));
    }
    $("weblinks").append(row);
  }

  // ---- the log: every signed act, in order
  for (const a of R.changes || []) {
    const subj = concepts.get(a.subject) ? nameOf(a.subject)
      : (() => { const l = R.links.find((x) => x.uri === a.subject);
          return l ? el("span", null, "the link ", nameOf(l.subject), " ", el("span", { class: "rel" }, l.relation), " ", nameOf(l.object)) : a.subject; })();
    $("acts").append(el("li", null, el("span", { class: "act" }, a.act), " ", subj, ". ", ...actLine(a)));
  }
  // seeds: one signed act each, by the steward, with its source; summarized so the graduation acts stay legible
  const seeds = R.seeds || [];
  if (seeds.length) {
    const nTerms = seeds.filter((a) => concepts.get(a.subject)).length;
    $("acts").append(el("li", null, el("span", { class: "act" }, "seed"), " ",
      `The steward seeded ${nTerms} established terms and ${seeds.length - nTerms} sourced links, one signed act each, with its source.`));
  }

  // ---- the web's issues
  $("issuelist").append(el("li", null, el("a", { href: ISSUE }, R.issue.title), " · edited by " + R.issue.editor +
    " · " + R.issue.annotations.length + " annotations"));
})();

// The panel: the web around the page in the active tab (spec: "The extension panel").
// Runs as the desktop sidebar, the Android popup, or (dev) a plain page: panel.html?url=...&path=a,b&at=1
(function () {
  "use strict";
  const { R, ISSUE, works, concepts, isConcept, nodeId, match, tail } = window.AsterismLib;
  // The issue's own address, or the one the reader actually opened it at (a dev server, before DNS is live).
  let issueSeenAt = null;
  const urlOf = (id) => (id === ISSUE && issueSeenAt) || window.AsterismLib.urlOf(id);
  const EXT = typeof browser !== "undefined" && !!browser.tabs;
  const params = new URLSearchParams(location.search);
  if (params.get("host") === "popup") document.body.classList.add("popup");
  const NS = "http://www.w3.org/2000/svg";
  const $ = (id) => document.getElementById(id);
  const map = $("map"), tagsEl = $("tags"), pop = $("popover"), stage = $("stage"), hereEl = $("here");

  // ---------- the graph ----------
  // The map draws meaning only (7 Dec): links that carry a judgement, and the links that tie works to standards,
  // ideas and practices. Facts (partOf, describes, samples…) are information on a work's card, never lines.
  const STRUCT = new Set(["mentions", "annotates"]);
  const edges = R.links.filter((l) => !STRUCT.has(l.relation) && l.kind !== "fact")
    .map((l) => ({ l, a: nodeId(l.subject), b: nodeId(l.object), layer: l.layer }));
  const facts = new Map();                       // work -> [{ text, other }]
  for (const l of R.links) if (l.kind === "fact" && l.card) {
    for (const [w, o] of [[tail(l.subject), tail(l.object)], [tail(l.object), tail(l.subject)]]) {
      if (!works.has(w)) continue;
      if (!facts.has(w)) facts.set(w, []);
      if (!facts.get(w).some((f) => f.text === l.card)) facts.get(w).push({ text: l.card, other: o });
    }
  }
  // "Discussed in": the annotations whose text references a work (the bridge from the index to the argument)
  const discussed = new Map();
  for (const a of R.issue.annotations) for (const para of a.paragraphs) for (const r of para) if (r.work) {
    if (!discussed.has(r.work)) discussed.set(r.work, []);
    if (!discussed.get(r.work).includes(a)) discussed.get(r.work).push(a);
  }
  const mentioned = new Set(R.links.filter((l) => l.relation === "mentions").map((l) => tail(l.object)));
  const boundary = new Set(mentioned);
  for (const e of edges) if (e.layer === "issue") { boundary.add(e.a); boundary.add(e.b); }
  // and the concepts the issue's works are tied to, so the issue page shows its standards, ideas and practices
  for (const e of edges) {
    if (mentioned.has(e.a) && isConcept(e.b)) boundary.add(e.b);
    if (mentioned.has(e.b) && isConcept(e.a)) boundary.add(e.a);
  }
  const notes = new Map(R.issue.items.filter((i) => i.annotation).map((i) => [i.link, i.annotation]));
  const nodeOf = (id) => works.get(id) || concepts.get(id) || {};
  const label = (id) => (id === ISSUE ? R.issue.title + " · issue" : nodeOf(id).mapLabel || id);
  const title = (id) => (id === ISSUE ? R.issue.title : nodeOf(id).title || nodeOf(id).label || id);
  const KIND_NAME = { standard: "standard", idea: "idea", practice: "practice" };

  // A stable layout: computed once, deterministically, over every node that can be shown (the issue page's view).
  const ids = [...new Set([...boundary, ...edges.flatMap((e) => [e.a, e.b])])].filter((id) => works.has(id) || concepts.has(id)).sort();
  const globalPos = window.AsterismLib.layout(ids, edges);
  {
    // turn the layout so its long axis runs vertically: the sidebar and the popup are taller than wide
    let sxx = 0, syy = 0, sxy = 0;
    for (const p of globalPos.values()) { sxx += p.x * p.x; syy += p.y * p.y; sxy += p.x * p.y; }
    const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);        // angle of the principal axis
    const rot = Math.PI / 2 - theta, cs = Math.cos(rot), sn = Math.sin(rot);
    for (const p of globalPos.values()) { const x = p.x * cs - p.y * sn, y = p.x * sn + p.y * cs; p.x = x; p.y = y * 1.35; }
  }
  {
    let minX = Infinity, minY = Infinity;
    for (const p of globalPos.values()) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); }
    globalPos.set(ISSUE, { x: minX - 70, y: minY - 70 });   // the issue node, outside the clusters
  }
  // Around one page: the current node in the centre, its neighbours on a ring, each in the direction
  // the global layout gives it, spread so that no two sit closer than the ring allows.
  function localLayout(center, neighbours) {
    const c = globalPos.get(center);
    const P = new Map([[center, { x: 0, y: 0 }]]);
    const items = neighbours.filter((id) => id !== center).map((id) => {
      const p = globalPos.get(id);
      return { id, a: Math.atan2(p.y - c.y, p.x - c.x) };
    }).sort((x, y) => x.a - y.a);
    const n = items.length;
    if (!n) return P;
    const gap = Math.min((2 * Math.PI) / n, Math.PI / 3) * 0.85;
    for (let pass = 0; pass < 40; pass++) {
      for (let i = 0; i < n; i++) {
        const a = items[i], b = items[(i + 1) % n];
        let d = b.a - a.a; if (i === n - 1) d += 2 * Math.PI;
        if (n > 1 && d < gap) { const push = (gap - d) / 2; a.a -= push; b.a += push; }
      }
    }
    const r = 150 + Math.max(0, n - 6) * 14;
    for (const it of items) P.set(it.id, { x: Math.cos(it.a) * r, y: Math.sin(it.a) * r * 1.6 });   // an ellipse: the panel is tall
    return P;
  }
  let pos = globalPos;
  // ---------- state ----------
  let current = null, selected = null, overlay = true, tabId = null;
  let path = { nodes: [], at: -1 };
  let view = null;              // { x, y, w } in layout units; height follows the stage's aspect
  let pinned = null;
  let fitW = null;              // view.w after the last fit: labels grow as the reader zooms in from it
  let justPanned = false;       // a pan that ends over a node is not a click on it

  // The web fills in with the zine (7 Dec): each annotation reveals the works it references and the concepts it
  // names; the view follows the annotation on screen. After every annotation has been seen, all of it is open.
  let reading = { seen: [], complete: false };   // annotation ids, from storage.session (the background records them)
  let annNow = null;                              // the annotation the issue tab shows (from its #id)
  const TRACK = tail(R.issue.medium);
  const annUnits = new Map(R.issue.annotations.map((a) => {
    const s = new Set((a.concepts || []).map((c) => "c:" + c));
    for (const para of a.paragraphs) for (const r of para) if (r.work) s.add(r.work);
    return [a.id, s];
  }));
  function revealed() {
    // null: everything. The reveal follows the zine on the issue page only; a reader on any other page isn't
    // reading the zine, so the web around that page is shown in full (the user, 7 Dec).
    if (reading.complete || current !== ISSUE) return null;
    const s = new Set([TRACK]);
    for (const aid of [...reading.seen, annNow]) for (const u of annUnits.get(aid) || []) s.add(u);
    return s;
  }
  // The reader chooses which units the map shows. Here and the selection always stay.
  const kinds = { work: true, standard: true, idea: true, practice: true };
  const kindOf = (id) => (concepts.get(id) || {}).kind || "work";
  function passes(id, rev) {
    if (id === current || id === selected) return true;
    return kinds[kindOf(id)] && (!rev || rev.has(id));
  }

  function shownEdges() { return edges.filter((e) => e.layer === "web" || overlay); }
  // Selecting a node isolates it (7 Dec): only it and its neighbours stay, on a ring around it.
  // A click on empty map returns to the whole view.
  const isolating = () => !!selected && selected !== current && selected !== ISSUE;
  function neighboursOf(id, rev) {
    const v = new Set([id]);
    for (const e of shownEdges()) {
      if (e.a === id && passes(e.b, rev)) v.add(e.b);
      if (e.b === id && passes(e.a, rev)) v.add(e.a);
    }
    return v;
  }
  function visibleNodes() {
    if (!current) return new Set();
    const rev = revealed();
    if (isolating()) return neighboursOf(selected, rev);
    if (current === ISSUE) return new Set([...boundary].filter((id) => pos.has(id) && passes(id, rev)));
    const v = new Set([current]);
    for (const e of shownEdges()) {
      if (e.a === current && passes(e.b, rev)) v.add(e.b);
      if (e.b === current && passes(e.a, rev)) v.add(e.a);
    }
    return v;
  }

  // ---------- view: fit, zoom, pan ----------
  function stageSize() { const r = stage.getBoundingClientRect(); return { W: r.width || 360, H: r.height || 400 }; }
  // the view that frames a set of nodes, with room for labels (either side) and the edge markers
  function viewFor(v, minSpan) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const id of v) { const p = pos.get(id); if (!p) continue; minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
    if (minX === Infinity) return { x: -250, y: -250, w: 500 };
    const { W, H } = stageSize();
    const L = current === ISSUE ? 36 : 56, Rt = current === ISSUE ? 110 : 56, T = 34, B = 26;
    const bw = Math.max(maxX - minX, minSpan || 80), bh = Math.max(maxY - minY, minSpan || 80);
    const w = Math.max(bw / (1 - (L + Rt) / W), (bh / (1 - (T + B) / H)) * (W / H));
    const u = w / W, h = (w * H) / W;
    return { x: (minX + maxX) / 2 - bw / 2 - L * u - (w - (bw + (L + Rt) * u)) / 2,
             y: (minY + maxY) / 2 - bh / 2 - T * u - (h - (bh + (T + B) * u)) / 2, w };
  }
  function fit() {
    const v = [...visibleNodes()];
    if (current === ISSUE && pos.has(ISSUE) && !isolating()) v.push(ISSUE);   // the issue page itself is "here"
    view = viewFor(v);
    fitW = view.w;
  }
  // On the issue page the view follows the narrative: it frames the annotation on screen, easing there.
  let anim = null;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  function focusNow(animate) {
    if (current !== ISSUE || !annNow || isolating()) return false;   // a selection holds the view until released
    const vis = visibleNodes();
    const f = [...(annUnits.get(annNow) || [])].filter((id) => vis.has(id));
    if (!f.length) return false;
    const target = viewFor(f, 260);
    fitW = target.w;
    cancelAnimationFrame(anim);
    if (!animate || !view || reducedMotion.matches) { view = target; render(); return true; }
    const from = { ...view }, t0 = performance.now(), D = 600;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / D), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      view = { x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e, w: from.w + (target.w - from.w) * e };
      render();
      if (k < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
    return true;
  }
  function zoom(f, cx, cy) {
    const { W, H } = stageSize();
    const h = (view.w * H) / W;
    cx = cx === undefined ? view.x + view.w / 2 : cx;
    cy = cy === undefined ? view.y + h / 2 : cy;
    const w = Math.min(Math.max(view.w / f, 60), 3000);
    const s = w / view.w;
    view = { x: cx - (cx - view.x) * s, y: cy - (cy - view.y) * s, w };
    render();
  }
  const toScreen = (p) => { const { W } = stageSize(); const s = W / view.w; return { x: (p.x - view.x) * s, y: (p.y - view.y) * s }; };
  const toWorld = (px, py) => { const { W } = stageSize(); const s = view.w / W; return { x: view.x + px * s, y: view.y + py * s }; };

  // ---------- rendering ----------
  function el(name, attrs, parent) {
    const n = document.createElementNS(NS, name);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.append(n);
    return n;
  }
  function render() {
    if (!view) fit();
    const { W, H } = stageSize();
    const u = view.w / W;                               // layout units per screen pixel
    map.setAttribute("viewBox", `${view.x} ${view.y} ${view.w} ${(view.w * H) / W}`);
    map.querySelectorAll(":scope > :not(desc)").forEach((n) => n.remove());
    tagsEl.textContent = "";
    const defs = el("defs", {}, map);
    for (const [id, color] of [["arw", "rgba(224,58,58,.65)"], ["ari", "#2453c4"]]) {
      const m = el("marker", { id, viewBox: "0 0 8 8", refX: 7, refY: 4, markerWidth: 6, markerHeight: 6, orient: "auto", markerUnits: "userSpaceOnUse" }, defs);
      m.setAttribute("markerWidth", 7 * u); m.setAttribute("markerHeight", 7 * u);
      el("path", { d: "M0 0L8 4L0 8z", fill: color }, m);
    }
    const vis = visibleNodes();
    $("empty").hidden = !!current;
    $("empty").textContent = current ? "" : "This page isn't in the records. Your path is kept; Back returns to it.";
    const R0 = 7 * u;

    // edges. A selected node's links are highlighted and the rest dimmed; their tags stay hidden until the
    // reader hovers or focuses one link (or the node at its other end): one tag at a time (user, 6 Dec)
    const sel = selected && vis.has(selected) ? selected : null;
    const selEdges = !sel ? [] : shownEdges().filter((e) => (e.a === sel || e.b === sel) && vis.has(e.a) && vis.has(e.b));
    const near = new Set(selEdges.map((e) => (e.a === sel ? e.b : e.a)));
    const focusing = selEdges.length > 0;
    const nowSet = current === ISSUE && annNow ? annUnits.get(annNow) || null : null;
    map.classList.toggle("narrative", !!nowSet);
    const tagOf = new Map();
    const reveal = (e) => { cancelHide(); if (!pinned && tagOf.has(e)) showPopover(e, tagOf.get(e)); };
    const gE = el("g", {}, map);
    for (const e of shownEdges()) {
      if (!vis.has(e.a) || !vis.has(e.b)) continue;
      const p = pos.get(e.a), q = pos.get(e.b);
      const d = Math.hypot(q.x - p.x, q.y - p.y) || 1, ux = (q.x - p.x) / d, uy = (q.y - p.y) / d;
      const hot = selEdges.includes(e);
      // on the issue page, lines are graded by the narrative: within the annotation on screen, to it, or neither
      const ends = nowSet ? (nowSet.has(e.a) ? 1 : 0) + (nowSet.has(e.b) ? 1 : 0) : 0;
      const narr = nowSet ? (ends === 2 ? " now" : ends === 1 ? " near-now" : "") : "";
      const line = el("line", { x1: p.x + ux * R0, y1: p.y + uy * R0, x2: q.x - ux * (R0 + 2 * u), y2: q.y - uy * (R0 + 2 * u),
        class: `edge ${e.layer}${e.l.localTerm ? " local" : ""}${narr}${focusing ? (hot ? " hot" : " dim") : ""}`, "vector-effect": "non-scaling-stroke" }, gE);
      if (e.l.hierarchical || e.l.localTerm) line.setAttribute("marker-end", `url(#${e.layer === "web" ? "arw" : "ari"})`);
    }
    for (const e of selEdges) {        // wide invisible lines: the hover target for each highlighted link
      const p = pos.get(e.a), q = pos.get(e.b);
      const hit = el("line", { x1: p.x, y1: p.y, x2: q.x, y2: q.y, class: "hit", "vector-effect": "non-scaling-stroke" }, gE);
      hit.addEventListener("mouseenter", () => reveal(e));
      hit.addEventListener("mouseleave", () => { if (!pinned) hideSoon(); });
      hit.addEventListener("click", (ev) => { ev.stopPropagation(); if (justPanned) return; openPassage(e); });
    }

    // the reader's path (black), and an edge marker where it leaves the frame
    const pn = path.nodes.slice(0, path.at + 1);
    for (let i = 1; i < pn.length; i++) {
      const a = pn[i - 1], b = pn[i];
      if ((vis.has(a) || a === ISSUE && isOnScreen(a)) && vis.has(b)) {
        const p = pos.get(a), q = pos.get(b);
        el("line", { x1: p.x, y1: p.y, x2: q.x, y2: q.y, class: "path", "vector-effect": "non-scaling-stroke" }, gE);
      }
    }
    const prev = pn.length > 1 ? pn[pn.length - 2] : null;
    if (prev && current && pos.has(current) && pos.has(prev) && vis.has(current) && !vis.has(prev)
        && !(prev === ISSUE && isOnScreen(ISSUE))) edgeMarker(prev);

    // nodes
    const gN = el("g", {}, map);
    const showDots = current !== ISSUE && overlay;
    // labels keep a readable size on screen, growing a little as the reader zooms in
    const fpx = Math.min(14, Math.max(9.5, 10.5 * Math.sqrt(fitW ? fitW / view.w : 1)));
    const labels = [];
    // one click selects a node (its links get tags, the header gets Open); a click on the selected node opens it
    const activate = (id) => { if (selected === id && id !== current && urlOf(id)) open(id); else select(id); };
    const nodeGroup = (id, cls) => {
      const dim = focusing && id !== sel && id !== current && !near.has(id) && !path.nodes.includes(id);
      const g = el("g", { class: cls + (id === selected ? " selected" : "") + (dim ? " dim" : ""), tabindex: 0, role: "button",
        "aria-label": title(id) + (id === current ? ", you are here" : "") }, gN);
      if (near.has(id)) {
        const e = selEdges.find((x) => x.a === id || x.b === id);
        g.addEventListener("mouseenter", () => reveal(e));
        g.addEventListener("mouseleave", () => { if (!pinned) hideSoon(); });
      }
      el("title", {}, g).textContent = title(id) + (id === current ? " · you are here" : selected === id && urlOf(id) ? " · click to open" : "");
      g.addEventListener("click", (ev) => { ev.stopPropagation(); if (!justPanned) activate(id); });
      g.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); activate(id); } });
      return g;
    };
    for (const id of vis) {
      const p = pos.get(id), w = works.get(id), c = concepts.get(id);
      const cls = c ? ` concept ${c.kind}${c.state === "proposed" ? " proposed" : ""}` : (w && w.status === "unavailable" ? " unavailable" : "");
      const now = current === ISSUE && annNow && (annUnits.get(annNow) || new Set()).has(id);
      const g = nodeGroup(id, "node" + cls + (now ? " now" : ""));
      shape(c ? c.kind : "work", p, u, g);
      if (showDots && !c && boundary.has(id)) el("circle", { cx: p.x + 7 * u, cy: p.y - 7 * u, r: 3 * u, class: "member-dot" }, g);
      if (id === current) el("circle", { cx: p.x, cy: p.y, r: 15 * u, class: "ring", "vector-effect": "non-scaling-stroke" }, g);
      const t = el("text", { class: "label" + (id === current ? " is-current" : "") + (c ? " concept-label " + c.kind : ""), "font-size": fpx * u }, g);
      t.textContent = label(id) + (id === current ? " · here" : "");
      labels.push({ id, t, p });
    }
    // the issue node: never drawn with its mentions; shown as "here" on the issue page, and as the start of the path
    if ((current === ISSUE && !isolating()) || (current !== ISSUE && path.nodes[0] === ISSUE && isOnScreen(ISSUE))) {
      const p = pos.get(ISSUE);
      const g = nodeGroup(ISSUE, "node issue-node");
      el("rect", { x: p.x - 8 * u, y: p.y - 8 * u, width: 16 * u, height: 16 * u, class: "body" }, g);
      if (current === ISSUE) el("circle", { cx: p.x, cy: p.y, r: 17 * u, class: "ring", "vector-effect": "non-scaling-stroke" }, g);
      const t = el("text", { class: "label issue-label" + (current === ISSUE ? " is-current" : ""), "font-size": fpx * u }, g);
      t.textContent = label(ISSUE) + (current === ISSUE ? " · here" : "");
      labels.push({ id: ISSUE, t, p });
    }
    placeLabels(labels, u, fpx);
    const inId = path.nodes[0];
    if (inId && inId !== current && (vis.has(inId) || (inId === ISSUE && isOnScreen(ISSUE)))) {
      const p = pos.get(inId);
      const g = el("g", { class: "in-tag" }, gN);
      el("rect", { x: p.x - 30 * u, y: p.y - 7 * u, width: 20 * u, height: 13 * u, rx: 2 * u }, g);
      const t = el("text", { x: p.x - 26 * u, y: p.y + 3 * u, "font-size": 9 * u }, g);
      t.textContent = "IN";
    }

    // tags: one per highlighted link, at its midpoint, hidden until revealed; they stay in the tab order
    // (focus shows them) and in the screen-reader list
    const srList = $("sr-list");
    srList.textContent = "";
    const from = sel && pos.get(sel);
    selEdges
      .map((e) => { const to = pos.get(e.a === sel ? e.b : e.a); return { e, to, ang: Math.atan2(to.y - from.y, to.x - from.x) }; })
      .sort((x, y) => x.ang - y.ang)
      .forEach(({ e, to }) => {
        const m = toScreen({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 });
        const b = document.createElement("button");
        b.type = "button";
        b.className = "tag " + e.layer + (pinned === e ? " shown" : "");
        b.textContent = e.l.relation;
        b.style.left = m.x + "px"; b.style.top = m.y + "px";
        b.setAttribute("aria-label", describe(e));
        b.addEventListener("mouseenter", () => reveal(e));
        b.addEventListener("mouseleave", () => { if (!pinned) hideSoon(); });
        b.addEventListener("focus", () => reveal(e));
        b.addEventListener("blur", (ev) => { if (!pinned && !pop.contains(ev.relatedTarget)) hideSoon(); });
        b.title = statusText(e) + ".\n" + whereArgued(e);
        b.addEventListener("click", (ev) => { ev.stopPropagation(); openPassage(e); });
        tagsEl.append(b);
        tagOf.set(e, b);
        const li = document.createElement("li");
        li.textContent = describe(e);
        srList.append(li);
      });
    renderHere();
    renderNav();
  }
  // One shape per unit (7 Dec), so the kinds read apart without colour: colour already marks the layer.
  // work ○ circle · standard □ square (outline; a hexagon read as a circle at small size, 7 Dec) · idea ◇ diamond ·
  // practice △ triangle · issue ■ filled blue square
  function shape(kind, p, u, g) {
    const poly = (n, r, rot) => Array.from({ length: n }, (_, i) => {
      const a = rot + (2 * Math.PI * i) / n;
      return (p.x + Math.cos(a) * r).toFixed(2) + "," + (p.y + Math.sin(a) * r).toFixed(2);
    }).join(" ");
    const at = { class: "body", "vector-effect": "non-scaling-stroke" };
    if (kind === "standard") return el("polygon", { ...at, points: poly(4, 9.5 * u, Math.PI / 4) }, g);
    if (kind === "idea") return el("polygon", { ...at, points: poly(4, 9 * u, -Math.PI / 2) }, g);
    if (kind === "practice") return el("polygon", { ...at, points: poly(3, 9.5 * u, -Math.PI / 2) }, g);
    return el("circle", { ...at, cx: p.x, cy: p.y, r: 6 * u }, g);
  }

  // Each label takes the first spot around its node that overlaps no node and no label already placed.
  // "Here" and the selected node always get one; a label with no free spot is left out (its node keeps a
  // tooltip) and comes back as the reader zooms in and the nodes move apart.
  function placeLabels(labels, u, fpx) {
    const { W, H } = stageSize();
    const boxes = labels.map(({ id, p }) => {          // concept shapes are larger than a work's circle
      const s = toScreen(p), r = concepts.has(id) ? 12 : 9;
      return { x0: s.x - r, y0: s.y - r, x1: s.x + r, y1: s.y + r };
    });
    const near = new Set();
    if (selected) for (const e of shownEdges()) { if (e.a === selected) near.add(e.b); if (e.b === selected) near.add(e.a); }
    // here, the selection and its neighbours first; then concepts (the map's hubs), then the remaining works
    const rank = (id) => (id === current ? 0 : id === selected ? 1 : near.has(id) ? 2 : concepts.has(id) ? 2.5 : 3);
    labels.sort((a, b) => rank(a.id) - rank(b.id));
    const free = (r) => r.x0 >= 2 && r.y0 >= 2 && r.x1 <= W - 2 && r.y1 <= H - 2 &&
      !boxes.some((b) => r.x0 < b.x1 && r.x1 > b.x0 && r.y0 < b.y1 && r.y1 > b.y0);
    for (const L of labels) {
      const s = toScreen(L.p), w = L.t.getComputedTextLength() / u, h = fpx;
      const o = concepts.has(L.id) ? 14 : 11;            // clear of the node's own shape
      // top-left corners of the candidate boxes: right, left, above, below, then the diagonals
      const spots = [[o, -h / 2], [-o - w, -h / 2], [-w / 2, -h - o + 1], [-w / 2, o - 1],
        [o - 2, -h - o + 5], [o - 2, o - 5], [-o + 2 - w, -h - o + 5], [-o + 2 - w, o - 5]];
      let best = null;
      for (const [dx, dy] of spots) {
        const r = { x0: s.x + dx - 2, y0: s.y + dy - 1, x1: s.x + dx + w + 2, y1: s.y + dy + h + 1 };
        if (free(r)) { best = r; break; }
      }
      const c = concepts.get(L.id);
      if (!best && (rank(L.id) <= 1 || (c && c.kind === "standard"))) {   // standards always keep their name
        const dx = s.x + 11 + w <= W ? 11 : -11 - w;
        best = { x0: s.x + dx - 2, y0: s.y - h / 2 - 1, x1: s.x + dx + w + 2, y1: s.y + h / 2 + 1 };
      }
      if (!best) { L.t.remove(); continue; }
      boxes.push(best);
      const at = toWorld(best.x0 + 2, best.y0 + 1 + h * 0.8);   // the baseline
      L.t.setAttribute("x", at.x); L.t.setAttribute("y", at.y);
    }
  }
  function isOnScreen(id) {
    if (!pos.has(id)) return false;     // not in this layout (the issue, seen from another page): never on screen
    const s = toScreen(pos.get(id)), { W, H } = stageSize();
    return s.x > 0 && s.y > 0 && s.x < W && s.y < H;
  }
  function edgeMarker(prevId) {
    const { W, H } = stageSize();
    const c = toScreen(pos.get(current)), p = toScreen(pos.get(prevId));
    let dx = p.x - c.x, dy = p.y - c.y; const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
    const m = 40;
    const tx = dx > 0 ? (W - m - c.x) / dx : dx < 0 ? (m - c.x) / dx : Infinity;
    const ty = dy > 0 ? (H - 16 - c.y) / dy : dy < 0 ? (16 - c.y) / dy : Infinity;
    const t = Math.max(0, Math.min(tx, ty));
    const b = document.createElement("button");
    b.type = "button";
    b.className = "edge-marker";
    b.textContent = "◀ " + label(prevId);
    b.style.left = Math.min(Math.max(c.x + dx * t, 60), W - 60) + "px";
    b.style.top = c.y + dy * t + "px";
    b.addEventListener("click", () => go(path.at - 1));
    tagsEl.append(b);
    const pp = pos.get(prevId), cp = pos.get(current);
    el("line", { x1: cp.x, y1: cp.y, x2: pp.x, y2: pp.y, class: "path", "vector-effect": "non-scaling-stroke", opacity: 0.5 }, map.querySelector("g"));
  }
  // Who speaks (7 Dec): the artist on their own work (intent), the editor on others' work (interpretation),
  // or a sourced attribution. Interpretation and intent are labelled apart.
  const VOICE = { intent: "the artist's statement", interpretation: "the editor's reading", sourced: "sourced" };
  const proposerOf = (l) => ((R.changes || []).find((a) => a.subject === l.uri && a.act === "propose") || {}).by || "a member";
  function statusText(e) {
    const l = e.l;
    // why a line is red (in the web): seeded by the steward with a source, or graduated from an issue (7 Dec)
    let s = e.layer !== "web" ? `issue link · not in a web · ${l.author}`
      : l.graduated ? `${R.web.title} · ${l.author}'s reading in ${R.issue.title}, proposed by ${proposerOf(l)}, adopted by the demo curator (placeholders)`
      : l.seeded ? `${R.web.title} · seeded by the steward (${l.author}) from a source`
      : `${R.web.title} · selected · ${l.author}`;
    if (l.voice) s += " · " + VOICE[l.voice];
    if (l.status && l.status !== "approved") s += " · candidate";
    return s;
  }
  // what a tag does and says: the passage that argues the link (its reason, 7 Dec), a source, or the artist's label
  const annById = new Map(R.issue.annotations.map((a) => [a.id, a]));
  function whereArgued(e) {
    const an = e.l.anchor && annById.get(e.l.anchor.annotation);
    if (an) return `Argued in ${R.issue.title} at ${an.time}, "${an.heading.toLowerCase()}". Opens the passage.`;
    if (e.l.voice === "sourced") return "Sourced: " + (e.l.check || "source not given") + ". Opens the source.";
    if (e.l.voice === "intent" && e.l.relation === "madeUnder") return "The artist's own label.";
    return "No passage in the issue argues this link yet.";
  }
  function describe(e) {
    return `${title(e.a)} ${e.l.relation} ${title(e.b)}. ${statusText(e)}. ${whereArgued(e)}`;
  }
  // A tag click goes to the reason itself: the zine's passage, marked on the issue page; a sourced link opens its source.
  function openPassage(e) {
    if (e.l.anchor) return openAnnotation(e.l.anchor.annotation, e.l.source);
    if (e.l.voice === "sourced") open(works.has(e.a) ? e.a : e.b);
  }

  // ---------- tags: shown one at a time, no card (7 Dec: the card covered nodes and added nothing) ----------
  function showPopover(e, anchor) {
    if (!anchor) return;
    tagsEl.querySelectorAll(".tag.shown").forEach((t) => t.classList.remove("shown"));
    anchor.classList.add("shown");
  }
  function hidePopover() {
    cancelHide();
    pop.hidden = true;
    tagsEl.querySelectorAll(".tag.shown").forEach((t) => t.classList.remove("shown"));
  }
  // a tag stays a moment after the pointer leaves its link, so it can be reached and clicked
  let hideTimer = null;
  function cancelHide() { clearTimeout(hideTimer); hideTimer = null; }
  function hideSoon() { cancelHide(); hideTimer = setTimeout(hidePopover, 400); }

  // ---------- header line and navigation ----------
  function renderHere() {
    hereEl.textContent = "";
    if (current === ISSUE && (!selected || selected === ISSUE)) {
      hereEl.append("On the issue page: the works ");
      const s = document.createElement("strong"); s.textContent = R.issue.title; hereEl.append(s);
      hereEl.append(" mentions and the standards, ideas and practices they're tied to, with the web's links and the issue's own on top.");
      const n = R.issue.annotations.length, k = new Set([...reading.seen, annNow].filter(Boolean)).size;
      const p = document.createElement("div"); p.className = "progress";
      p.textContent = reading.complete ? "All " + n + " annotations read: the whole web is open to explore."
        : "The web fills in as the issue is read: " + k + " of " + n + " annotations so far.";
      hereEl.append(p);
      return;
    }
    const id = selected || current;
    if (!id) { hereEl.textContent = "Not in the records."; return; }
    const line = document.createElement("div");
    const s = document.createElement("strong"); s.textContent = title(id); line.append(s);
    const w = works.get(id), c = concepts.get(id);
    if (c) {
      const k = document.createElement("span"); k.className = "kind " + c.kind; k.textContent = " · " + KIND_NAME[c.kind]; line.append(k);
      const v = document.createElement("button");
      v.type = "button"; v.className = "link";
      v.textContent = c.state === "adopted" ? "in the " + R.web.title.toLowerCase() + "'s vocabulary" : "proposed";
      v.addEventListener("click", () => navigate(webUrl("c-" + tail(c.uri))));
      line.append(" · ", v);
    }
    if (w && w.credits) line.append(" · " + w.credits);
    if (w && w.status === "unavailable") line.append(" · unavailable");
    if (overlay && !c && boundary.has(id)) { const m = document.createElement("span"); m.className = "member"; m.textContent = " · ● in " + R.issue.title; line.append(m); }
    if (id !== current && urlOf(id)) {
      const b = document.createElement("button"); b.type = "button"; b.textContent = c ? "Open source" : "Open"; b.addEventListener("click", () => open(id));
      line.append(b);
    }
    hereEl.append(line);
    const list = (cls, items) => {
      if (!items.length) return;
      const ul = document.createElement("ul"); ul.className = "card-list " + cls;
      for (const it of items) { const li = document.createElement("li"); li.append(...it); ul.append(li); }
      hereEl.append(ul);
    };
    if (c) {
      // the concept's history: signed acts, oldest first (the graduation track)
      const acts = (R.changes || []).filter((x) => x.subject === c.uri);
      const hist = [];
      // the fixed terms of the record (origin, definition, proposed by, adopted by) in their own colours,
      // so they read apart from the free text that follows
      const kw = (key, text) => Object.assign(document.createElement("span"), { className: "kw kw-" + key, textContent: text });
      if (c.origin) hist.push([kw("origin", "Origin"), " " + c.origin]);
      if (c.definition) hist.push([kw("definition", "Definition"), " signed by " + c.definition.by + ": " + c.definition.text]);
      for (const a of acts) {
        const who = a.placeholder ? a.by + " (a placeholder, not a real person)" : a.by;
        const key = a.act === "propose" ? "proposed" : a.act === "adopt" ? "adopted" : "act";
        const label = a.act === "propose" ? "Proposed by" : a.act === "adopt" ? "Adopted by" : a.act + " by";
        const head = [kw(key, label), " " + who + (a.act === "propose" && a.fromNote ? ", from " + a.fromNote : "") + ". ",
          kw("motivation", "Motivation"), " "];
        if (!a.reason && a.passage) {   // the motivation is the passage that names it (7 Dec): a link to it
          const b = document.createElement("button");
          b.type = "button"; b.className = "link"; b.textContent = "link";
          b.title = "Open the passage in the issue";
          b.addEventListener("click", () => openAnnotation(a.passage.annotation, a.passage.link));
          hist.push([...head, b]);
          continue;
        }
        hist.push([...head, Object.assign(document.createElement("span"), { className: a.reason ? "" : "missing", textContent: a.reason || "none given" })]);
      }
      list("history", hist);
    }
    if (w) {
      // facts are not lines on the map, so each one leads to the work at its other end
      list("facts", (facts.get(id) || []).map((f) => {
        if (!urlOf(f.other)) return [f.text];
        const b = document.createElement("button"); b.type = "button"; b.className = "link"; b.textContent = f.text;
        b.title = "Open " + title(f.other);
        b.addEventListener("click", () => open(f.other));
        return [b];
      }));
      // "discussed in": from the index to the argument
      list("discussed", (discussed.get(id) || []).map((a) => {
        const b = document.createElement("button"); b.type = "button"; b.className = "link";
        b.textContent = R.issue.title + " · " + a.time + " " + a.heading.toLowerCase();
        b.addEventListener("click", () => openAnnotation(a.id));
        return ["Discussed in ", b];
      }));
    }
  }
  // Opening an annotation: the issue page shows that page (it reads the #id). On the issue page itself the
  // same tab turns the page; from anywhere else the issue opens in this tab, as any other node does.
  // lid (optional): a link whose passage the page then marks (#a115&l=K10)
  async function openAnnotation(aid, lid) {
    const frag = "#" + aid + (lid ? "&l=" + encodeURIComponent(lid) : "");
    const base = (urlOf(ISSUE) || R.issue.url).split("#")[0];
    if (!EXT) { navigate(base + frag); return; }
    try {   // the issue's own tab if it is open (only its fragment changes, so the page turns without reloading)
      const t = (await browser.tabs.query({ currentWindow: true })).find((x) => match(x.url) === ISSUE);
      await browser.tabs.update(t ? t.id : tabId, { url: (t ? t.url.split("#")[0] : base) + frag, active: true });
    } catch (e) { console.error("Asterism: could not open the annotation", e); }
  }
  function renderNav() {
    const n = path.nodes.length, at = path.at;
    const can = (i) => i >= 0 && i < n && i !== at && !!urlOf(path.nodes[i]);
    $("nav-start").disabled = !can(0);
    $("nav-back").disabled = !can(at - 1);
    $("nav-fwd").disabled = !can(at + 1);
    $("nav-end").disabled = !can(n - 1);
  }
  async function go(i) {
    if (i < 0 || i >= path.nodes.length) return;
    const url = urlOf(path.nodes[i]);
    if (!url) return;
    // a fresh object: the path may have arrived through a storage event, whose payload need not be writable
    path = { nodes: [...path.nodes], at: i };
    renderNav();
    try { if (EXT) await browser.storage.session.set({ path }); }
    catch (e) { console.error("Asterism: could not save the path", e); }
    navigate(url, true);
  }
  function open(id) { const u = urlOf(id); if (u) navigate(u); }
  // Moving along the path (reuse) switches to the page's tab if it is already open: references open in
  // new tabs, so Back to the issue should return to the issue's own tab, not open a second one.
  async function navigate(url, reuse) {
    if (!url) return;
    if (!EXT) { params.set("url", url); history.replaceState(null, "", "?" + params); load(); return; }   // dev
    try {
      if (reuse) {
        const want = match(url);
        const open = (await browser.tabs.query({ currentWindow: true })).find((t) => want && match(t.url) === want);
        if (open) { await browser.tabs.update(open.id, { active: true }); return; }
      }
      // from the issue page, a work opens in a new tab and the issue stays (as its references do)
      await (current === ISSUE ? browser.tabs.create({ url }) : browser.tabs.update(tabId, { url }));
    } catch (e) { console.error("Asterism: could not open " + url, e); }
  }
  function select(id) {
    const was = isolating();
    selected = id; pinned = null; hidePopover();
    if (!was && !isolating()) { render(); return; }
    relayout();
    if (!isolating() && focusNow(false)) return;             // back to the narrative's view on the issue page
    fit(); render();
  }

  // ---------- input ----------
  $("overlay").addEventListener("change", (ev) => { overlay = ev.target.checked; pinned = null; hidePopover(); relayout(); fit(); render(); });
  // the unit filters: the shapes double as the legend
  for (const b of document.querySelectorAll(".kinds button")) b.addEventListener("click", () => {
    const k = b.dataset.kind;
    kinds[k] = !kinds[k];
    b.setAttribute("aria-pressed", String(kinds[k]));
    pinned = null; hidePopover(); relayout();
    if (current === ISSUE ? !focusNow(true) : true) { fit(); render(); }
  });
  $("zoom-in").addEventListener("click", () => zoom(1.4));
  $("zoom-out").addEventListener("click", () => zoom(1 / 1.4));
  $("fit").addEventListener("click", () => { fit(); render(); });
  $("nav-start").addEventListener("click", () => go(0));
  $("nav-back").addEventListener("click", () => go(path.at - 1));
  $("nav-fwd").addEventListener("click", () => go(path.at + 1));
  $("nav-end").addEventListener("click", () => go(path.nodes.length - 1));
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") { pinned = null; hidePopover(); } });
  // a click on empty map (not the end of a pan) returns from a selection to the whole view
  map.addEventListener("click", () => {
    hidePopover();
    if (!justPanned && isolating()) select(current);
  });
  map.addEventListener("wheel", (ev) => {
    ev.preventDefault();
    const r = stage.getBoundingClientRect(), p = toWorld(ev.clientX - r.left, ev.clientY - r.top);
    zoom(ev.deltaY < 0 ? 1.15 : 1 / 1.15, p.x, p.y);
  }, { passive: false });
  // A press only becomes a pan once it moves a few pixels: capturing the pointer (or redrawing) on every
  // press would swallow clicks on nodes.
  const pointers = new Map();
  let lastPinch = null, down = null, panning = false;
  const startPan = (id) => { panning = true; for (const p of pointers.keys()) try { map.setPointerCapture(p); } catch (e) { /* gone */ } map.classList.add("dragging"); };
  map.addEventListener("pointerdown", (ev) => {
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pointers.size === 1) { down = { x: ev.clientX, y: ev.clientY }; panning = false; justPanned = false; }
    else startPan();
  });
  map.addEventListener("pointermove", (ev) => {
    if (!pointers.has(ev.pointerId)) return;
    if (!panning) {
      if (pointers.size !== 1 || Math.hypot(ev.clientX - down.x, ev.clientY - down.y) < 5) return;
      startPan();
    }
    const prev = pointers.get(ev.pointerId);
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (pointers.size === 1) {
      const { W } = stageSize(), s = view.w / W;
      view.x -= (ev.clientX - prev.x) * s; view.y -= (ev.clientY - prev.y) * s;
      render();
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (lastPinch) {
        const r = stage.getBoundingClientRect(), c = toWorld((a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
        zoom(d / lastPinch, c.x, c.y);
      }
      lastPinch = d;
    }
  });
  const up = (ev) => {
    pointers.delete(ev.pointerId);
    if (pointers.size < 2) lastPinch = null;
    if (!pointers.size) { justPanned = panning; panning = false; map.classList.remove("dragging"); }
  };
  map.addEventListener("pointerup", up);
  map.addEventListener("pointercancel", up);
  // the stage, not the window: its height also changes when the header above it rewraps
  let lastStage = "";
  new ResizeObserver(() => {
    const { W, H } = stageSize(), key = Math.round(W) + "x" + Math.round(H);
    if (key === lastStage) return;
    lastStage = key;
    if (current) { relayout(); fit(); if (!focusNow(false)) render(); }
  }).observe(stage);

  // ---------- data ----------
  // the web's own page (vocabulary, links, log): on the issue's host, so the local dev server serves its own copy
  function webUrl(frag) {
    let base = R.web.url;
    try { if (issueSeenAt) base = new URL(issueSeenAt).origin + "/web/"; } catch (e) { /* keep the live address */ }
    return base + (frag ? "#" + frag : "");
  }
  {
    const a = document.createElement("a");
    a.href = R.web.url; a.textContent = R.web.status; a.title = "The web's vocabulary, links and log";
    a.addEventListener("click", (ev) => { ev.preventDefault(); navigate(webUrl()); });
    $("webname").append(a);
  }
  // The issue page's view: the global layout, opened up to fill the panel. Each position is blended with its
  // rank among all positions, which spreads dense clusters evenly and keeps who sits next to whom.
  function issueLayout() {
    const list = [...boundary].filter((id) => globalPos.has(id));
    const n = list.length, b = 0.5;
    const { W, H } = stageSize();
    const w0 = 600, h0 = (600 * Math.max(H - 60, 100)) / Math.max(W - 146, 100);   // the drawable area, after fit()'s padding
    const xs = list.map((id) => globalPos.get(id).x), ys = list.map((id) => globalPos.get(id).y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const rank = (vals) => { const r = []; [...vals.keys()].sort((i, j) => vals[i] - vals[j]).forEach((i, k) => (r[i] = k / Math.max(n - 1, 1))); return r; };
    const qx = rank(xs), qy = rank(ys);
    const P = new Map();
    list.forEach((id, i) => P.set(id, {
      x: (b * qx[i] + (1 - b) * (xs[i] - x0) / (x1 - x0 || 1)) * w0,
      y: (b * qy[i] + (1 - b) * (ys[i] - y0) / (y1 - y0 || 1)) * h0,
    }));
    P.set(ISSUE, { x: -70, y: -70 });
    return P;
  }
  function relayout() {
    if (!current) { pos = globalPos; return; }
    if (isolating()) {                                       // the selection at the centre, its neighbours around it
      pos = localLayout(selected, [...visibleNodes()]);
      if (current === ISSUE && !pos.has(ISSUE)) pos.set(ISSUE, { x: -520, y: -520 });   // off frame
      return;
    }
    if (current === ISSUE) { pos = issueLayout(); return; }
    const neighbours = [...visibleNodes()];
    pos = localLayout(current, neighbours);
    // path nodes off the ring keep their global direction, out of frame, so edge markers point the right way
    const c = globalPos.get(current);
    for (const id of path.nodes) {
      if (pos.has(id) || !globalPos.has(id)) continue;
      const p = globalPos.get(id), a = Math.atan2(p.y - c.y, p.x - c.x);
      pos.set(id, { x: Math.cos(a) * 520, y: Math.sin(a) * 520 });
    }
  }
  function setCurrent(id, ann) {
    const changed = id !== current, annChanged = ann !== annNow;
    current = id;
    annNow = id === ISSUE ? ann : null;
    relayout();
    if (changed) { selected = id; pinned = null; hidePopover(); fit(); }
    if (current === ISSUE && (changed || annChanged) && focusNow(!changed)) return;
    render();
  }
  const annOf = (url) => { try { const h = new URL(url).hash.slice(1).split("&")[0]; return annUnits.has(h) ? h : null; } catch (e) { return null; } };
  async function load() {
    if (EXT) {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      tabId = tab ? tab.id : null;
      const v = await browser.storage.session.get(["path", "reading"]);
      path = v.path || { nodes: [], at: -1 };
      reading = v.reading || { seen: [], complete: false };
      const id = tab ? match(tab.url) : null;
      if (id === ISSUE) issueSeenAt = tab.url.split("#")[0];   // in memory only: tab URLs are never stored (NFR-P0-02)
      setCurrent(id, id === ISSUE ? annOf(tab.url) : null);
    } else {
      const url = params.get("url") || R.issue.url;
      const id = match(url);
      reading = { seen: (params.get("seen") || "").split(",").filter(Boolean), complete: params.get("complete") === "1" };   // dev
      const given = (params.get("path") || "").split(",").filter(Boolean);
      path = given.length ? { nodes: given, at: given.length - 1 } : { nodes: id ? [id] : [], at: id ? 0 : -1 };
      if (id && path.nodes[path.at] !== id) { path.nodes = path.nodes.slice(0, path.at + 1).concat(id); path.at++; }
      params.set("path", path.nodes.join(","));
      history.replaceState(null, "", "?" + params);
      setCurrent(id, id === ISSUE ? annOf(url) : null);
      if (params.get("sel")) select(params.get("sel"));   // dev only: preselect a node, for screenshots
      const tag = params.get("tag");                      // dev only: open a tag's popover, for screenshots
      if (tag) { const b = [...tagsEl.querySelectorAll(".tag")].find((x) => x.textContent === tag); if (b) b.click(); }
    }
  }
  if (EXT) {
    browser.tabs.onActivated.addListener(load);
    browser.tabs.onUpdated.addListener((id, info) => { if (info.url && id === tabId) load(); });
    browser.storage.onChanged.addListener((ch, area) => {
      if (area !== "session") return;
      if (ch.path) path = ch.path.newValue;
      if (ch.reading) {                                  // a new annotation seen: it may reveal more of the web
        reading = ch.reading.newValue || { seen: [], complete: false };
        if (current) relayout();
        if (focusNow(true)) return;
      }
      render();
    });
  }
  load();
})();

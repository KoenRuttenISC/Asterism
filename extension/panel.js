// The panel: the web around the page in the active tab (spec: "The extension panel").
// Runs as the desktop sidebar, the Android popup, or (dev) a plain page: panel.html?url=...&path=a,b&at=1
(function () {
  "use strict";
  const { R, ISSUE, works, match, tail } = window.AsterismLib;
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
  const STRUCT = new Set(["mentions", "annotates"]);
  const edges = R.links.filter((l) => !STRUCT.has(l.relation))
    .map((l) => ({ l, a: tail(l.subject), b: tail(l.object), layer: l.layer }));
  const mentioned = new Set(R.links.filter((l) => l.relation === "mentions").map((l) => tail(l.object)));
  const boundary = new Set(mentioned);
  for (const e of edges) if (e.layer === "issue") { boundary.add(e.a); boundary.add(e.b); }
  const notes = new Map(R.issue.items.filter((i) => i.annotation).map((i) => [i.link, i.annotation]));
  const label = (id) => (id === ISSUE ? R.issue.title + " · issue" : (works.get(id) || {}).mapLabel || id);
  const title = (id) => (id === ISSUE ? R.issue.title : (works.get(id) || {}).title || id);

  // A stable layout: computed once, deterministically, over every work that can be shown (the issue page's view).
  const ids = [...new Set([...boundary, ...edges.flatMap((e) => [e.a, e.b])])].filter((id) => works.has(id)).sort();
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

  function shownEdges() { return edges.filter((e) => e.layer === "web" || overlay); }
  function visibleNodes() {
    if (!current) return new Set();
    if (current === ISSUE) return new Set([...boundary].filter((id) => pos.has(id)));
    const v = new Set([current]);
    for (const e of shownEdges()) {
      if (e.a === current) v.add(e.b);
      if (e.b === current) v.add(e.a);
    }
    return v;
  }

  // ---------- view: fit, zoom, pan ----------
  function stageSize() { const r = stage.getBoundingClientRect(); return { W: r.width || 360, H: r.height || 400 }; }
  function fit() {
    const v = [...visibleNodes()];
    if (current === ISSUE && pos.has(ISSUE)) v.push(ISSUE);      // the issue page itself is "here"
    if (!v.length) { view = { x: -250, y: -250, w: 500 }; fitW = 500; return; }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const id of v) { const p = pos.get(id); minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
    const { W, H } = stageSize();
    // padding in screen pixels: room for labels (placed on either side) and the edge markers
    const L = current === ISSUE ? 36 : 56, Rt = current === ISSUE ? 110 : 56, T = 34, B = 26;
    const bw = Math.max(maxX - minX, 80), bh = Math.max(maxY - minY, 80);
    const w = Math.max(bw / (1 - (L + Rt) / W), (bh / (1 - (T + B) / H)) * (W / H));
    const u = w / W, h = (w * H) / W;
    const x = minX - L * u - (w - (bw + (L + Rt) * u)) / 2;
    const y = minY - T * u - (h - (bh + (T + B) * u)) / 2;
    view = { x, y, w };
    fitW = w;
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
    const tagOf = new Map();
    const reveal = (e) => { cancelHide(); if (!pinned && tagOf.has(e)) showPopover(e, tagOf.get(e)); };
    const gE = el("g", {}, map);
    for (const e of shownEdges()) {
      if (!vis.has(e.a) || !vis.has(e.b)) continue;
      const p = pos.get(e.a), q = pos.get(e.b);
      const d = Math.hypot(q.x - p.x, q.y - p.y) || 1, ux = (q.x - p.x) / d, uy = (q.y - p.y) / d;
      const hot = selEdges.includes(e);
      const line = el("line", { x1: p.x + ux * R0, y1: p.y + uy * R0, x2: q.x - ux * (R0 + 2 * u), y2: q.y - uy * (R0 + 2 * u),
        class: `edge ${e.layer}${e.l.localTerm ? " local" : ""}${focusing ? (hot ? " hot" : " dim") : ""}`, "vector-effect": "non-scaling-stroke" }, gE);
      if (e.l.hierarchical || e.l.localTerm) line.setAttribute("marker-end", `url(#${e.layer === "web" ? "arw" : "ari"})`);
    }
    for (const e of selEdges) {        // wide invisible lines: the hover target for each highlighted link
      const p = pos.get(e.a), q = pos.get(e.b);
      const hit = el("line", { x1: p.x, y1: p.y, x2: q.x, y2: q.y, class: "hit", "vector-effect": "non-scaling-stroke" }, gE);
      hit.addEventListener("mouseenter", () => reveal(e));
      hit.addEventListener("mouseleave", () => { if (!pinned) hideSoon(); });
      hit.addEventListener("click", (ev) => { ev.stopPropagation(); if (justPanned) return; pinned = e; showPopover(e, tagOf.get(e)); });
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
    if (prev && current && !vis.has(prev) && !(prev === ISSUE && isOnScreen(ISSUE))) edgeMarker(prev);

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
      const p = pos.get(id), w = works.get(id);
      const g = nodeGroup(id, `node${w && w.status === "unavailable" ? " unavailable" : ""}`);
      el("circle", { cx: p.x, cy: p.y, r: 6 * u, class: "body", "vector-effect": "non-scaling-stroke" }, g);
      if (showDots && boundary.has(id)) el("circle", { cx: p.x + 7 * u, cy: p.y - 7 * u, r: 3 * u, class: "member-dot" }, g);
      if (id === current) el("circle", { cx: p.x, cy: p.y, r: 15 * u, class: "ring", "vector-effect": "non-scaling-stroke" }, g);
      const t = el("text", { class: "label" + (id === current ? " is-current" : ""), "font-size": fpx * u }, g);
      t.textContent = label(id) + (id === current ? " · here" : "");
      labels.push({ id, t, p });
    }
    // the issue node: never drawn with its mentions; shown as "here" on the issue page, and as the start of the path
    if (current === ISSUE || (path.nodes[0] === ISSUE && isOnScreen(ISSUE))) {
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
        b.addEventListener("click", (ev) => { ev.stopPropagation(); pinned = pinned === e ? null : e; pinned ? showPopover(e, b) : hidePopover(); });
        tagsEl.append(b);
        tagOf.set(e, b);
        const li = document.createElement("li");
        li.textContent = describe(e);
        srList.append(li);
      });
    renderHere();
    renderNav();
  }
  // Each label takes the first spot around its node that overlaps no node and no label already placed.
  // "Here" and the selected node always get one; a label with no free spot is left out (its node keeps a
  // tooltip) and comes back as the reader zooms in and the nodes move apart.
  function placeLabels(labels, u, fpx) {
    const { W, H } = stageSize();
    const boxes = labels.map(({ p }) => { const s = toScreen(p); return { x0: s.x - 9, y0: s.y - 9, x1: s.x + 9, y1: s.y + 9 }; });
    const near = new Set();
    if (selected) for (const e of shownEdges()) { if (e.a === selected) near.add(e.b); if (e.b === selected) near.add(e.a); }
    const rank = (id) => (id === current ? 0 : id === selected ? 1 : near.has(id) ? 2 : 3);
    labels.sort((a, b) => rank(a.id) - rank(b.id));
    const free = (r) => r.x0 >= 2 && r.y0 >= 2 && r.x1 <= W - 2 && r.y1 <= H - 2 &&
      !boxes.some((b) => r.x0 < b.x1 && r.x1 > b.x0 && r.y0 < b.y1 && r.y1 > b.y0);
    for (const L of labels) {
      const s = toScreen(L.p), w = L.t.getComputedTextLength() / u, h = fpx;
      // top-left corners of the candidate boxes: right, left, above, below, then the diagonals
      const spots = [[11, -h / 2], [-11 - w, -h / 2], [-w / 2, -h - 10], [-w / 2, 10],
        [9, -h - 6], [9, 6], [-9 - w, -h - 6], [-9 - w, 6]];
      let best = null;
      for (const [dx, dy] of spots) {
        const r = { x0: s.x + dx - 2, y0: s.y + dy - 1, x1: s.x + dx + w + 2, y1: s.y + dy + h + 1 };
        if (free(r)) { best = r; break; }
      }
      if (!best && rank(L.id) <= 1) {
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
  function statusText(e) {
    const l = e.l;
    let s = e.layer === "web" ? `${R.web.title} · selected · ${l.author}` : `issue link · not in a web · ${l.author} (editor)`;
    if (l.status && l.status !== "approved") s += " · candidate";
    return s;
  }
  function describe(e) {
    return `${title(e.a)} ${e.l.relation} ${title(e.b)}. ${statusText(e)}.` + (e.l.reason ? " " + e.l.reason : " No reason written yet.");
  }

  // ---------- popover ----------
  function showPopover(e, anchor) {
    if (!anchor) return;
    tagsEl.querySelectorAll(".tag.shown").forEach((t) => t.classList.remove("shown"));
    anchor.classList.add("shown");
    const l = e.l;
    pop.className = "popover " + e.layer;
    pop.innerHTML = "";
    const chips = document.createElement("div");
    chips.className = "chips";
    const c = document.createElement("span");
    c.className = "chip" + (e.layer === "issue" ? " issue" : "");
    c.textContent = l.relation;
    chips.append(c);
    if (l.localTerm) { const lc = document.createElement("span"); lc.className = "chip local"; lc.textContent = "local term"; chips.append(lc); }
    const ends = document.createElement("div");
    ends.className = "ends";
    ends.append(endButton(e.a), document.createTextNode(" → "), endButton(e.b));
    const st = document.createElement("div");
    st.className = "status";
    st.textContent = statusText(e);
    const rs = document.createElement("div");
    rs.className = "reason" + (l.reason ? "" : " missing");
    rs.textContent = l.reason || "No reason written yet.";
    pop.append(chips, ends, st, rs);
    const note = notes.get(l.uri);
    if (note) {
      const n = document.createElement("div");
      n.className = "note";
      const b = document.createElement("b");
      b.textContent = `Annotation · ${R.issue.editor}, editor of ${R.issue.title}`;
      n.append(b, document.createTextNode(note));
      pop.append(n);
    }
    const terms = document.createElement("details");
    const sum = document.createElement("summary");
    sum.textContent = "Terms";
    const tt = l.terms || {};
    terms.append(sum, document.createTextNode(
      `Allowed with attribution: ${(tt.allows || []).join(", ")}. AI training: ${tt.aiTraining || "unspecified"}.`));
    pop.append(terms);
    if (pinned) {
      const x = document.createElement("button");
      x.className = "close"; x.type = "button"; x.setAttribute("aria-label", "Close"); x.textContent = "×";
      x.addEventListener("click", () => { pinned = null; hidePopover(); });
      pop.append(x);
    }
    pop.hidden = false;
    const { W, H } = stageSize();
    const ax = parseFloat(anchor.style.left), ay = parseFloat(anchor.style.top);
    const pw = pop.offsetWidth, ph = pop.offsetHeight;
    pop.style.left = Math.min(Math.max(ax - pw / 2, 6), W - pw - 6) + "px";
    pop.style.top = (ay + 16 + ph < H ? ay + 16 : Math.max(ay - 16 - ph, 6)) + "px";
  }
  function endButton(id) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = title(id);
    b.addEventListener("click", () => open(id));
    return b;
  }
  function hidePopover() {
    cancelHide();
    pop.hidden = true;
    tagsEl.querySelectorAll(".tag.shown").forEach((t) => t.classList.remove("shown"));
  }
  // the card stays while the pointer (or focus) travels from the tag onto it, so its links can be used
  let hideTimer = null;
  function cancelHide() { clearTimeout(hideTimer); hideTimer = null; }
  function hideSoon() { cancelHide(); hideTimer = setTimeout(hidePopover, 300); }
  pop.addEventListener("mouseenter", cancelHide);
  pop.addEventListener("mouseleave", () => { if (!pinned) hideSoon(); });
  pop.addEventListener("focusin", cancelHide);
  pop.addEventListener("focusout", (ev) => { if (!pinned && !pop.contains(ev.relatedTarget)) hideSoon(); });

  // ---------- header line and navigation ----------
  function renderHere() {
    hereEl.textContent = "";
    if (current === ISSUE && (!selected || selected === ISSUE)) {
      hereEl.append("On the issue page: the works ");
      const s = document.createElement("strong"); s.textContent = R.issue.title; hereEl.append(s);
      hereEl.append(" mentions, with the web's links between them and the issue's own links on top.");
      return;
    }
    const id = selected || current;
    if (!id) { hereEl.textContent = "Not in the records."; return; }
    const s = document.createElement("strong"); s.textContent = title(id); hereEl.append(s);
    const w = works.get(id);
    if (w && w.credits) hereEl.append(" · " + w.credits);
    if (w && w.status === "unavailable") hereEl.append(" · unavailable");
    if (overlay && boundary.has(id)) { const m = document.createElement("span"); m.className = "member"; m.textContent = " · ● in " + R.issue.title; hereEl.append(m); }
    if (id !== current && urlOf(id)) {
      const b = document.createElement("button"); b.type = "button"; b.textContent = "Open"; b.addEventListener("click", () => open(id));
      hereEl.append(b);
    }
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
    path.at = i;
    if (EXT) await browser.storage.session.set({ path });
    navigate(urlOf(path.nodes[i]));
  }
  function open(id) { const u = urlOf(id); if (u) navigate(u); }
  async function navigate(url) {
    if (!url) return;
    // from the issue page, a work opens in a new tab and the issue stays (as its references do)
    if (EXT) { await (current === ISSUE ? browser.tabs.create({ url }) : browser.tabs.update(tabId, { url })); return; }
    params.set("url", url); history.replaceState(null, "", "?" + params); load();   // dev
  }
  function select(id) { selected = id; pinned = null; hidePopover(); render(); }

  // ---------- input ----------
  $("overlay").addEventListener("change", (ev) => { overlay = ev.target.checked; pinned = null; hidePopover(); relayout(); fit(); render(); });
  $("zoom-in").addEventListener("click", () => zoom(1.4));
  $("zoom-out").addEventListener("click", () => zoom(1 / 1.4));
  $("fit").addEventListener("click", () => { fit(); render(); });
  $("nav-start").addEventListener("click", () => go(0));
  $("nav-back").addEventListener("click", () => go(path.at - 1));
  $("nav-fwd").addEventListener("click", () => go(path.at + 1));
  $("nav-end").addEventListener("click", () => go(path.nodes.length - 1));
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") { pinned = null; hidePopover(); } });
  map.addEventListener("click", () => { pinned = null; hidePopover(); });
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
    if (current) { relayout(); fit(); render(); }
  }).observe(stage);

  // ---------- data ----------
  $("webname").textContent = R.web.status;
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
  function setCurrent(id) {
    const changed = id !== current;
    current = id;
    relayout();
    if (changed) { selected = id; pinned = null; hidePopover(); fit(); }
    render();
  }
  async function load() {
    if (EXT) {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      tabId = tab ? tab.id : null;
      const v = await browser.storage.session.get("path");
      path = v.path || { nodes: [], at: -1 };
      const id = tab ? match(tab.url) : null;
      if (id === ISSUE) issueSeenAt = tab.url;     // in memory only: tab URLs are never stored (NFR-P0-02)
      setCurrent(id);
    } else {
      const url = params.get("url") || R.issue.url;
      const id = match(url);
      const given = (params.get("path") || "").split(",").filter(Boolean);
      path = given.length ? { nodes: given, at: given.length - 1 } : { nodes: id ? [id] : [], at: id ? 0 : -1 };
      if (id && path.nodes[path.at] !== id) { path.nodes = path.nodes.slice(0, path.at + 1).concat(id); path.at++; }
      params.set("path", path.nodes.join(","));
      history.replaceState(null, "", "?" + params);
      setCurrent(id);
      if (params.get("sel")) select(params.get("sel"));   // dev only: preselect a node, for screenshots
      const tag = params.get("tag");                      // dev only: open a tag's popover, for screenshots
      if (tag) { const b = [...tagsEl.querySelectorAll(".tag")].find((x) => x.textContent === tag); if (b) b.click(); }
    }
  }
  if (EXT) {
    browser.tabs.onActivated.addListener(load);
    browser.tabs.onUpdated.addListener((id, info) => { if (info.url && id === tabId) load(); });
    browser.storage.onChanged.addListener((ch, area) => { if (area === "session" && ch.path) { path = ch.path.newValue; render(); } });
  }
  load();
})();

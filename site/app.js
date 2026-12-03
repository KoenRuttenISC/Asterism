/* Asterism proof of concept: one timed issue, static LIN records.
   Spec: research/asterism_poc_ui_spec.md. No network requests of its own, no analytics;
   path and bookmarks stay in this browser. */
(() => {
  "use strict";
  const R = window.LIN_RECORDS;
  const $ = (id) => document.getElementById(id);
  const rkey = (uri) => uri.slice(uri.lastIndexOf("/") + 1);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

  // ---------- data ----------
  const works = new Map(R.works.map((w) => [rkey(w.uri), w]));
  const links = R.links.map((l) => ({ ...l, s: rkey(l.subject), o: rkey(l.object) }));
  const linkByUri = new Map(links.map((l) => [l.uri, l]));
  const byUrl = new Map();
  for (const [id, w] of works) for (const src of w.sources || []) byUrl.set(src.url, id);
  const issues = R.issues.map((i) => {
    const items = i.items.map((u) => linkByUri.get(u)).map((l) => {
      const [a, b] = l.selector.value.replace("t=", "").split(",").map(Number);
      return { link: l, node: l.s, start: a, end: b };
    }).sort((x, y) => x.start - y.start);
    return { ...i, mediaId: rkey(i.media), items };
  });
  const issueFor = (mediaId) => issues.find((i) => i.mediaId === mediaId) || null;
  const neighbours = (id) => links.filter((l) => l.s === id || l.o === id);
  const FAMILIES = ["material", "lineage", "circumstance", "judgment", "stance", "commentary"];
  const isOwn = (w) => w.interest === "own";
  const playable = (w) => (w.sources || []).find((s) => s.playable);

  // ---------- state (memory + localStorage for bookmarks only) ----------
  const MARKS_KEY = "asterism-poc-marks";
  let marks = new Set();
  try { marks = new Set(JSON.parse(localStorage.getItem(MARKS_KEY) || "[]")); } catch {}
  const saveMarks = () => { try { localStorage.setItem(MARKS_KEY, JSON.stringify([...marks])); } catch {} };

  const firstIssue = issues[0];
  const state = {
    media: firstIssue.mediaId,     // work playing in the persistent player
    positions: new Map(),          // media id -> remembered position
    current: firstIssue.mediaId,   // node on the main screen
    trail: [firstIssue.mediaId],   // reader's path; trail[0] is the entry node
    heard: [],                     // issue anchors reached (indexes), in order
    activeIdx: -1,
    leftFrom: null,                // {mediaId, start} of the anchor the reader left from
    onlyMarked: false,
  };

  // ---------- player ----------
  const audio = $("audio");
  const playBtn = $("play"), scrub = $("scrub"), timeEl = $("time");
  function loadMedia(id, at = 0, autoplay = false) {
    const w = works.get(id), src = playable(w);
    if (!src) return;
    if (state.media && state.media !== id) state.positions.set(state.media, audio.currentTime || 0);
    const changed = audio.dataset.src !== src.url;
    state.media = id;
    if (changed) { audio.src = src.url; audio.dataset.src = src.url; }
    $("now-title").textContent = w.title;
    const seek = () => { audio.currentTime = at; if (autoplay) audio.play().catch(() => {}); };
    if (changed && audio.readyState < 1) audio.addEventListener("loadedmetadata", seek, { once: true }), audio.load();
    else seek();
    renderList(); renderTicks(); renderMain(); renderMap();
  }
  playBtn.addEventListener("click", () => {
    if (!audio.src) { loadMedia(state.media, 0, true); return; }
    audio.paused ? audio.play().catch(() => {}) : audio.pause();
  });
  audio.addEventListener("play", () => { playBtn.textContent = "❚❚"; playBtn.setAttribute("aria-label", "Pause"); });
  audio.addEventListener("pause", () => { playBtn.textContent = "▶"; playBtn.setAttribute("aria-label", "Play"); });
  audio.addEventListener("loadedmetadata", () => { scrub.max = audio.duration.toFixed(1); renderTicks(); });
  audio.addEventListener("timeupdate", onTime);
  audio.addEventListener("seeked", onTime);
  scrub.addEventListener("input", () => {
    if (!audio.src) loadMedia(state.media, Number(scrub.value));
    else audio.currentTime = Number(scrub.value);
  });

  function onTime() {
    const t = audio.currentTime || 0, d = audio.duration || Number(scrub.max);
    if (document.activeElement !== scrub) scrub.value = t;
    timeEl.textContent = `${fmt(t)} / ${fmt(d)}`;
    const iss = issueFor(state.media);
    if (!iss) return;
    let changed = false;
    iss.items.forEach((it, i) => {            // the issue's path: drawn as playback reaches each anchor
      if (t >= it.start && !state.heard.includes(i)) { state.heard.push(i); changed = true; }
    });
    const idx = iss.items.findIndex((it) => t >= it.start && t < it.end);
    if (idx !== state.activeIdx) { state.activeIdx = idx; changed = true; markActive(); }
    if (changed) renderMap();
  }

  // ---------- annotation list ----------
  function renderTicks() {
    const box = $("ticks"); box.innerHTML = "";
    const iss = issueFor(state.media); if (!iss) return;
    const d = Number(scrub.max) || 1;
    for (const it of iss.items) { const s = document.createElement("span"); s.style.left = `${(it.start / d) * 100}%`; box.appendChild(s); }
  }
  function renderList() {
    const ol = $("annotations"), empty = $("list-empty");
    ol.innerHTML = "";
    const iss = issueFor(state.media);
    if (state.onlyMarked) {
      const ids = [...marks].filter((id) => works.has(id));
      empty.hidden = ids.length > 0; empty.textContent = "Nothing marked yet.";
      for (const id of ids) {
        const w = works.get(id), anchor = iss && iss.items.find((it) => it.node === id);
        ol.appendChild(entry(id, anchor ? fmt(anchor.start) : "", anchor ? anchor.link.relation : w.kind, w.title, anchor));
      }
      return;
    }
    if (!iss) {
      empty.hidden = false;
      empty.innerHTML = `No issue for this work yet.`;
      const back = issues[0];
      const pos = state.positions.get(back.mediaId) || 0;
      const b = document.createElement("button");
      b.textContent = `Back to ${works.get(back.mediaId).title} at ${fmt(pos)}`;
      b.onclick = () => loadMedia(back.mediaId, pos, true);
      empty.appendChild(document.createElement("br")); empty.appendChild(b);
      return;
    }
    empty.hidden = true;
    iss.items.forEach((it, i) => ol.appendChild(entry(it.node, fmt(it.start), it.link.relation, works.get(it.node).title, it, i)));
    markActive();
  }
  function entry(id, t, rel, title, anchor, idx) {
    const li = document.createElement("li");
    li.className = "ann"; li.tabIndex = 0; if (idx !== undefined) li.dataset.idx = idx;
    li.innerHTML = `<span class="t">${esc(t)}</span><span><span class="rel">${esc(rel)}</span><br><span class="h">${esc(title)}</span></span>`;
    li.appendChild(markButton(id));
    const open = () => { if (anchor) state.leftFrom = { mediaId: state.media, start: anchor.start }; go(id); };
    li.addEventListener("click", (e) => { if (!e.target.closest(".mark")) open(); });
    li.addEventListener("keydown", (e) => { if (e.key === "Enter") open(); });
    return li;
  }
  function markActive() {
    document.querySelectorAll(".ann").forEach((li) => li.classList.toggle("active", Number(li.dataset.idx) === state.activeIdx && li.dataset.idx !== undefined));
  }
  function markButton(id) {
    const b = document.createElement("button");
    b.className = "mark"; b.setAttribute("aria-pressed", marks.has(id)); b.title = "Mark for later";
    b.setAttribute("aria-label", `Mark ${works.get(id)?.title || ""}`); b.textContent = marks.has(id) ? "★" : "☆";
    b.addEventListener("click", (e) => {
      e.stopPropagation();                    // marking never opens anything or touches playback
      marks.has(id) ? marks.delete(id) : marks.add(id); saveMarks();
      renderList(); renderMain(); renderMap();
    });
    return b;
  }
  $("only-marked").addEventListener("change", (e) => { state.onlyMarked = e.target.checked; renderList(); });

  // ---------- main screen ----------
  function md(text) {
    const inline = (s) => esc(s)
      .replace(/\[([^\]]+)\]\((https?:\/\/(?:[^()\s]|\([^()\s]*\))+)\)/g, (m, label, url) => {
        const raw = url.replace(/&amp;/g, "&");
        const id = byUrl.get(raw);
        return id ? `<a href="#/w/${id}" data-node="${id}">${label}</a>` : `<a href="${url}" target="_blank" rel="noopener">${label}</a>`;
      })
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>");
    return text.split(/\n{2,}/).map((p) => `<p>${inline(p.trim())}</p>`).join("");
  }
  function relPhrase(l, here) {
    return l.s === here ? { rel: l.relation, other: l.o, dir: "→" } : { rel: l.relation, other: l.s, dir: "←" };
  }
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  function renderMain() {
    const id = state.current, w = works.get(id), main = $("main");
    if (!w) { main.innerHTML = ""; return; }
    const meta = [w.kind, w.medium, w.credits, w.date].filter(Boolean).map(esc).join(" · ");
    let h = `<h2>${esc(w.title)}</h2><p class="meta">${meta}${isOwn(w) ? " · own work" : ""}</p><div class="actions" id="actions"></div>`;
    if (w.body) h += `<div class="body">${md(w.body)}</div>`;
    else if (!isOwn(w) && w.medium === "text") {
      if (w.excerpt) {
        h += `<blockquote class="excerpt">${esc(w.excerpt.text)}</blockquote><p class="excerpt-src">Excerpt from <a href="${esc(w.excerpt.from)}" target="_blank" rel="noopener">${esc(new URL(w.excerpt.from).hostname)}</a></p>`;
      } else h += `<p class="note">No excerpt yet.</p>`;
    } else if (!isOwn(w) && w.excerpt) {
      h += `<blockquote class="excerpt">${esc(w.excerpt.text)}</blockquote><p class="excerpt-src">From <a href="${esc(w.excerpt.from)}" target="_blank" rel="noopener">${esc(new URL(w.excerpt.from).hostname)}</a></p>`;
    }
    if (w.editorNote) h += `<p class="note"><strong>Editor's reading</strong> (${esc(R.editor)}): ${esc(w.editorNote)}</p>`;
    if ((w.sources || []).length) {
      h += `<div class="sources"><h3 class="section-h">Sources</h3><ul>` + w.sources.map((s) =>
        `<li>${s.playable ? esc(s.url.split("/").pop()) : `<a href="${esc(s.url)}" target="_blank" rel="noopener"${w.pausesPlayer ? ' data-pause="1"' : ""}>${esc(s.url)}</a>`} <span class="status">${esc(s.status || "available")}</span> <span class="conn-who">added by ${esc(s.addedBy || w.author || R.editor)}</span></li>`).join("") + `</ul></div>`;
    }
    // connections: grouped by relation family, links with reasons first, shuffled among equals
    const groups = new Map();
    for (const l of neighbours(id)) { const f = l.family || "other"; if (!groups.has(f)) groups.set(f, []); groups.get(f).push(l); }
    h += `<div class="conns"><h3 class="section-h">Connections</h3>`;
    for (const f of [...FAMILIES, "other"]) {
      const g = groups.get(f); if (!g) continue;
      const withR = shuffle(g.filter((l) => l.reason)), without = shuffle(g.filter((l) => !l.reason));
      h += `<div class="fam">${esc(f)}</div><ul>`;
      for (const l of [...withR, ...without]) {
        const p = relPhrase(l, id), ow = works.get(p.other);
        const time = l.selector ? ` <span class="conn-who">at ${fmt(Number(l.selector.value.replace("t=", "").split(",")[0]))}</span>` : "";
        h += `<li class="conn"><div class="conn-head"><span class="conn-rel">${p.dir === "→" ? "" : "← "}${esc(p.rel)}${l.localTerm ? "*" : ""}${p.dir === "→" ? " →" : ""}</span>
          <button class="linkbtn" data-node="${esc(p.other)}">${esc(ow?.title || p.other)}</button>${time}
          <span class="conn-who">by ${esc(l.author)}</span></div>${l.reason ? `<p class="conn-reason">${esc(l.reason)}</p>` : ""}</li>`;
      }
      h += `</ul>`;
    }
    if ([...groups.values()].flat().some((l) => l.localTerm)) h += `<p class="note">* a local term, added to the shared relation families.</p>`;
    h += `</div>`;
    main.innerHTML = h;

    const actions = $("actions");
    actions.appendChild(markButtonWide(id));
    const src = playable(w);
    if (src && state.media !== id) {
      const b = document.createElement("button"); b.className = "primary"; b.textContent = "Play here";
      b.onclick = () => loadMedia(id, state.positions.get(id) || 0, true); actions.appendChild(b);
    }
    if (state.leftFrom && id !== state.leftFrom.mediaId) {
      const lf = state.leftFrom, b = document.createElement("button");
      b.textContent = `Back to the track at ${fmt(lf.start)}`;
      b.onclick = () => { go(lf.mediaId); loadMedia(lf.mediaId, lf.start, true); };
      actions.appendChild(b);
    }
    if (!isOwn(w) && w.medium === "text" && w.sources?.[0]) {
      const a = document.createElement("a"); a.href = w.sources[0].url; a.target = "_blank"; a.rel = "noopener";
      a.textContent = "Read at the source"; a.className = "linkbtn"; actions.appendChild(a);
    }
    if (w.pausesPlayer && w.sources?.[0]) {
      const a = document.createElement("a"); a.href = w.sources[0].url; a.target = "_blank"; a.rel = "noopener";
      a.textContent = `Open ${w.title}`; a.className = "linkbtn"; a.dataset.pause = "1"; actions.appendChild(a);
    }
  }
  function markButtonWide(id) {
    const b = document.createElement("button");
    b.setAttribute("aria-pressed", marks.has(id)); b.textContent = marks.has(id) ? "★ Marked" : "☆ Mark for later";
    b.onclick = () => { marks.has(id) ? marks.delete(id) : marks.add(id); saveMarks(); renderList(); renderMain(); renderMap(); };
    return b;
  }
  $("main").addEventListener("click", (e) => {
    const n = e.target.closest("[data-node]");
    if (n) { e.preventDefault(); go(n.dataset.node); return; }
    const p = e.target.closest("[data-pause]");
    if (p) audio.pause();                     // Wetware plays its own audio
  });
  $("close-main").addEventListener("click", () => document.body.classList.remove("reading"));

  function go(id) {
    if (!works.has(id)) return;
    state.current = id;
    if (state.trail[state.trail.length - 1] !== id) state.trail.push(id);
    document.body.classList.add("reading");
    renderMain(); renderMap(true);
    $("main-panel").scrollTop = 0;
  }

  // ---------- map ----------
  const svg = $("map"), NS = "http://www.w3.org/2000/svg";
  const pos = new Map();
  let view = null;                            // {x,y,w,h}
  function placeNear(id, anchorId) {
    if (pos.has(id)) return;
    const a = pos.get(anchorId) || { x: 0, y: 0 };
    if (!pos.size) { pos.set(id, { x: 0, y: 0 }); return; }
    let best = null;
    for (const r of [130, 190, 250, 320]) {
      for (let k = 0; k < 24; k++) {
        const ang = (k / 24) * Math.PI * 2 + r;           // offset per ring
        const c = { x: a.x + Math.cos(ang) * r, y: a.y + Math.sin(ang) * r * 0.75 };
        let min = Infinity; for (const p of pos.values()) min = Math.min(min, Math.hypot(p.x - c.x, p.y - c.y));
        if (!best || min > best.min) best = { ...c, min };
      }
      if (best.min >= 120) break;
    }
    pos.set(id, { x: best.x, y: best.y });
  }
  function visibleSet() {
    const iss = issueFor(firstIssue.mediaId);
    const issueNodes = state.heard.slice().sort((a, b) => a - b).map((i) => iss.items[i].node);
    const near = neighbours(state.current).map((l) => (l.s === state.current ? l.o : l.s));
    return { issueNodes, near, ids: new Set([state.current, state.trail[0], ...state.trail, ...issueNodes, ...near]) };
  }
  function layout() {
    const { issueNodes, near } = visibleSet();
    placeNear(state.trail[0], null);
    state.trail.forEach((id, i) => placeNear(id, state.trail[i - 1] || state.trail[0]));
    issueNodes.forEach((id, i) => placeNear(id, issueNodes[i - 1] || firstIssue.mediaId));
    placeNear(state.current, state.trail[state.trail.length - 2]);
    // new neighbours spread evenly around the current node, in the free directions
    const fresh = near.filter((id) => !pos.has(id));
    if (fresh.length) {
      const c = pos.get(state.current), r = 150 + fresh.length * 9;
      fresh.forEach((id, i) => {
        const ang = (i / fresh.length) * Math.PI * 2 + 0.3;
        const want = { x: c.x + Math.cos(ang) * r * 0.7, y: c.y + Math.sin(ang) * r * 1.2 };   // the panel is tall
        let min = Infinity; for (const p of pos.values()) min = Math.min(min, Math.hypot(p.x - want.x, p.y - want.y));
        if (min > 70) pos.set(id, want); else placeNear(id, state.current);
      });
    }
  }
  function fitTo(ids) {
    const pts = [...ids].map((id) => pos.get(id)).filter(Boolean);
    if (!pts.length) return;
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y), pad = 90;
    const x = Math.min(...xs) - pad, y = Math.min(...ys) - pad;
    view = { x, y, w: Math.max(...xs) - x + pad, h: Math.max(...ys) - y + pad };
  }
  function centerOn(id) {
    const p = pos.get(id); if (!p) return;
    if (!view) view = { x: -300, y: -220, w: 600, h: 440 };
    view = { ...view, x: p.x - view.w / 2, y: p.y - view.h / 2 };
  }
  function renderMap(navigated = false) {
    layout();
    const { issueNodes, near, ids } = visibleSet();
    // the reader's navigation frames the new node and its neighbours; playback drawing never moves the view
    if (!view || navigated) fitTo(new Set([state.current, ...near, state.trail[state.trail.length - 2]].filter(Boolean)));
    svg.setAttribute("viewBox", `${view.x} ${view.y} ${view.w} ${view.h}`);
    svg.innerHTML = `<defs><marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#9a9a94"/></marker></defs>`;
    const gEdges = document.createElementNS(NS, "g"), gNodes = document.createElementNS(NS, "g");
    svg.append(gEdges, gNodes);
    const line = (a, b, cls, marker) => {
      const p = pos.get(a), q = pos.get(b); if (!p || !q) return null;
      const d = Math.hypot(q.x - p.x, q.y - p.y) || 1, r = 12;
      const el = document.createElementNS(NS, "line");
      el.setAttribute("x1", p.x + ((q.x - p.x) / d) * r); el.setAttribute("y1", p.y + ((q.y - p.y) / d) * r);
      el.setAttribute("x2", q.x - ((q.x - p.x) / d) * r); el.setAttribute("y2", q.y - ((q.y - p.y) / d) * r);
      el.setAttribute("class", cls); if (marker) el.setAttribute("marker-end", "url(#arrow)");
      gEdges.appendChild(el); return { p, q };
    };
    // relation edges from the current node (labelled; arrows for hierarchical relations)
    for (const l of neighbours(state.current)) {
      const seg = line(l.s, l.o, "edge-rel", l.hierarchical);
      if (seg) {
        const t = document.createElementNS(NS, "text");
        t.setAttribute("x", (seg.p.x + seg.q.x) / 2); t.setAttribute("y", (seg.p.y + seg.q.y) / 2 - 3);
        t.setAttribute("text-anchor", "middle"); t.setAttribute("class", "edge-rel-label"); t.textContent = l.relation;
        gEdges.appendChild(t);
      }
    }
    // the issue's path: sequence edges (played next), unlabelled, never a relation
    const iss = issueFor(firstIssue.mediaId);
    const seq = [iss.mediaId, ...issueNodes];
    for (let i = 1; i < seq.length; i++) line(seq[i - 1], seq[i], "edge-issue");
    // the reader's path
    for (let i = 1; i < state.trail.length; i++) line(state.trail[i - 1], state.trail[i], "edge-reader");

    const activeNode = state.activeIdx >= 0 && state.media === iss.mediaId ? iss.items[state.activeIdx].node : null;
    for (const id of ids) {
      const p = pos.get(id), w = works.get(id); if (!p || !w) continue;
      const g = document.createElementNS(NS, "g");
      const cls = ["node"];
      if (id === state.current) cls.push("current");
      if (id === activeNode) cls.push("lit");
      if (issueNodes.includes(id)) cls.push("on-issue");
      if (state.trail.includes(id)) cls.push("on-reader");
      g.setAttribute("class", cls.join(" ")); g.setAttribute("transform", `translate(${p.x},${p.y})`);
      g.setAttribute("tabindex", "0"); g.setAttribute("role", "button"); g.setAttribute("aria-label", w.title);
      const c = document.createElementNS(NS, "circle"); c.setAttribute("r", 9); g.appendChild(c);   // every node the same size
      const t = document.createElementNS(NS, "text");
      t.setAttribute("x", 14); t.setAttribute("y", 4);
      const short = w.title.replace(/^(G-FUNK|DIGITIZATION):\s*/, "");
      t.textContent = (short.length > 24 ? short.slice(0, 23) + "…" : short) + (marks.has(id) ? " ★" : "");
      g.appendChild(t);
      const tags = [];
      if (id === state.trail[0]) tags.push("entry");
      if (id === state.media) tags.push("playing");
      if (tags.length) { const tg = document.createElementNS(NS, "text"); tg.setAttribute("x", 14); tg.setAttribute("y", 16); tg.setAttribute("class", "tag"); tg.textContent = tags.join(" · "); g.appendChild(tg); }
      g.addEventListener("click", () => go(id));
      g.addEventListener("keydown", (e) => { if (e.key === "Enter") go(id); });
      gNodes.appendChild(g);
    }
  }
  // zoom and pan (the reader's own gestures)
  svg.addEventListener("wheel", (e) => {
    if (!view) return; e.preventDefault();
    const k = e.deltaY > 0 ? 1.12 : 1 / 1.12, r = svg.getBoundingClientRect();
    const mx = view.x + ((e.clientX - r.left) / r.width) * view.w, my = view.y + ((e.clientY - r.top) / r.height) * view.h;
    view = { x: mx - (mx - view.x) * k, y: my - (my - view.y) * k, w: view.w * k, h: view.h * k };
    svg.setAttribute("viewBox", `${view.x} ${view.y} ${view.w} ${view.h}`);
  }, { passive: false });
  const pointers = new Map(); let pinch0 = null;
  svg.addEventListener("pointerdown", (e) => { if (e.target.closest(".node")) return; svg.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
  svg.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId) || !view) return;
    const r = svg.getBoundingClientRect(), prev = pointers.get(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch0) { const k = pinch0 / d; const cx = view.x + view.w / 2, cy = view.y + view.h / 2; view = { w: view.w * k, h: view.h * k, x: cx - (view.w * k) / 2, y: cy - (view.h * k) / 2 }; }
      pinch0 = d;
    } else {
      view.x -= ((e.clientX - prev.x) / r.width) * view.w; view.y -= ((e.clientY - prev.y) / r.height) * view.h;
    }
    svg.setAttribute("viewBox", `${view.x} ${view.y} ${view.w} ${view.h}`);
  });
  const up = (e) => { pointers.delete(e.pointerId); if (pointers.size < 2) pinch0 = null; };
  svg.addEventListener("pointerup", up); svg.addEventListener("pointercancel", up);
  $("map-fit").addEventListener("click", () => {
    const { issueNodes } = visibleSet();
    fitTo(new Set([...state.trail, ...issueNodes, firstIssue.mediaId, state.current])); renderMap();
  });
  $("map-entry").addEventListener("click", () => {
    const id = state.trail[0]; go(id); centerOn(id); renderMap();
    if (playable(works.get(id)) && state.media !== id) loadMedia(id, state.positions.get(id) || 0, true);
  });
  $("map-now").addEventListener("click", () => { go(state.media); centerOn(state.media); renderMap(); });
  $("map-toggle").addEventListener("click", () => {
    const open = document.body.classList.toggle("map-open"); $("map-toggle").setAttribute("aria-expanded", open);
    if (open) renderMap();
  });
  $("map-close").addEventListener("click", () => { document.body.classList.remove("map-open"); $("map-toggle").setAttribute("aria-expanded", false); });
  $("terms-link").addEventListener("click", (e) => { e.preventDefault(); $("terms").showModal(); });

  // ---------- start ----------
  $("issue-title").textContent = firstIssue.title;
  $("issue-editor").textContent = firstIssue.editor;
  $("now-title").textContent = works.get(state.media).title;
  renderList(); renderTicks(); renderMain(); renderMap();
  // deep links: #/w/<id> opens a work; ?seek=<s> loads the track at s without playing
  const fromHash = () => { const m = location.hash.match(/^#\/w\/(.+)$/); if (m && works.has(m[1]) && m[1] !== state.current) go(m[1]); };
  window.addEventListener("hashchange", fromHash);
  fromHash();
  const seek = Number(new URLSearchParams(location.search).get("seek"));
  if (seek > 0) loadMedia(state.media, seek);
})();

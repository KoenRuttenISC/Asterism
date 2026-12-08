// The issue page (spec: research/asterism_poc_ui_spec.md, "The issue page").
// Nothing here opens or pauses on its own (FR-P0-02); the narrative is paged, one annotation
// per page, and the medium turns the pages unless the reader has turned them. Nothing is sent anywhere;
// the last position is kept in this browser only (AX-03).
(function () {
  "use strict";
  const R = window.LIN_RECORDS;
  const issue = R.issue;
  const works = new Map(R.works.map((w) => [w.uri.split("/").pop(), w]));
  const $ = (id) => document.getElementById(id);
  const media = $("media"), play = $("play"), seek = $("seek"), played = $("played");
  const timeEl = $("time"), nowEl = $("now"), markersEl = $("markers"), sectionsEl = $("sections");
  const narrative = $("narrative");
  const KEY = "asterism:pos:" + issue.uri;

  // ---- the medium: the hosted file, or the local copy when the page is opened from disk or a dev server
  const track = works.get(issue.medium.split("/").pop());
  const hosted = location.hostname === "asterism.dfunkt.art";
  const src = track.sources.find((s) => s.type.startsWith("video/")) || track.sources[0];
  const local = src.type.startsWith("video/") ? "video/" : "audio/";
  media.src = hosted ? src.url : local + src.url.split("/").pop();
  let duration = src.duration || 0;

  const fmt = (s) => {
    s = Math.max(0, Math.floor(s));
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  };
  const pct = (t) => (duration ? (100 * t) / duration : 0);

  document.title = issue.title + ": an issue";
  $("title").textContent = issue.title;
  $("editor").textContent = issue.editor;

  // ---- sections and markers on the scrubber
  const anns = issue.annotations;
  const byId = new Map(anns.map((a) => [a.id, a]));
  function layoutScrubber() {
    sectionsEl.textContent = "";
    markersEl.textContent = "";
    for (const s of issue.sections) {
      const first = byId.get(s.annotations[0]);
      if (!first) continue;
      const span = document.createElement("span");
      span.textContent = s.title;
      span.style.left = pct(first.start) + "%";
      sectionsEl.append(span);
    }
    for (const a of anns) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "marker";
      b.dataset.id = a.id;
      b.style.left = pct(a.start) + "%";
      b.setAttribute("role", "listitem");
      b.setAttribute("aria-label", a.time + " " + a.heading);
      b.title = a.time + " · " + a.heading;
      const label = document.createElement("span");
      label.textContent = a.time;
      b.append(label);
      b.addEventListener("click", () => seekTo(a.start));
      markersEl.append(b);
    }
    // labels that would collide are hidden (the marker stays)
    let lastRight = -Infinity;
    for (const m of markersEl.children) {
      const r = m.querySelector("span").getBoundingClientRect();
      if (r.left < lastRight + 4) m.querySelector("span").style.visibility = "hidden";
      else lastRight = r.right;
    }
  }

  // ---- the narrative: one annotation per page, in the issue's order (sections, then annotations)
  const order = issue.sections.flatMap((s) => s.annotations.filter((id) => byId.has(id)).map((id) => ({ id, section: s.title })));
  function renderNarrative() {
    order.forEach(({ id, section }, k) => {
      {
        const a = byId.get(id);
        const art = document.createElement("article");
        art.className = "annotation";
        art.id = "p-" + a.id;     // not the bare id: the address names the annotation (#a045) and must not scroll to it
        art.hidden = true;
        art.setAttribute("aria-roledescription", "page");
        art.setAttribute("aria-label", (k + 1) + " of " + order.length);
        const eb = document.createElement("p");
        eb.className = "section-title";
        const sec = document.createElement("span");
        sec.textContent = section;
        const cnt = document.createElement("span");
        cnt.textContent = (k + 1) + " / " + order.length;
        eb.append(sec, cnt);
        art.append(eb);
        const h3 = document.createElement("h3");
        const at = document.createElement("button");
        at.type = "button";
        at.className = "at";
        at.textContent = a.time;
        at.setAttribute("aria-label", "Play from " + a.time);
        at.addEventListener("click", () => seekTo(a.start));
        const ht = document.createElement("span");
        ht.textContent = a.heading;
        h3.append(at, ht);
        art.append(h3);
        for (const para of a.paragraphs) {
          const p = document.createElement("p");
          for (const r of para) p.append(renderRun(r));
          art.append(p);
        }
        if (a.hear) {
          const tag = document.createElement("span");
          tag.className = "hear";
          tag.textContent = "listen: " + a.hear;
          art.append(tag);
        }
        narrative.append(art);
      }
    });
  }
  function renderRun(r) {
    let node = document.createTextNode(r.t);
    if (r.em) {
      const em = document.createElement("em");
      em.append(node);
      node = em;
    }
    const w = r.work && works.get(r.work);
    const url = w && w.sources && w.sources[0] && w.sources[0].url;
    if (!url) return node;
    const a = document.createElement("a");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener";
    a.append(node);
    a.addEventListener("click", () => media.pause());   // references pause the medium (spec, 6 Dec)
    return a;
  }

  // ---- playback state
  let currentId = null;
  function update() {
    const t = media.currentTime || 0;
    timeEl.textContent = fmt(t) + " / " + fmt(duration);
    played.style.width = pct(t) + "%";
    seek.value = duration ? (1000 * t) / duration / 10 : 0;
    const cur = anns.find((a) => t >= a.start && t < a.end) || null;
    const id = cur && t > 0 ? cur.id : null;
    for (const m of markersEl.children) {
      const a = byId.get(m.dataset.id);
      m.classList.toggle("played", t >= a.start && t > 0);
      m.classList.toggle("current", m.dataset.id === id);
    }
    if (id !== currentId) {
      if (currentId) $("p-" + currentId).removeAttribute("aria-current");
      if (id) $("p-" + id).setAttribute("aria-current", "true");
      nowEl.textContent = cur && id ? "Now " + cur.time + " · " + cur.heading : "";
      currentId = id;
    }
    if (following) syncPage();
    else if (id && order[page].id === id) following = true;    // the music has caught up with the reader's page
  }

  // ---- pages. Playback turns them; the arrows, the arrow keys and a swipe turn them for reading only (the music
  // goes on) and stop playback from turning them until play, the scrubber, a marker or a time stamp (user, 6 Dec)
  let page = 0, following = true;
  const prev = $("prev"), next = $("next");
  function showPage(i) {
    const was = page;
    page = Math.max(0, Math.min(order.length - 1, i));
    if (page !== was && typeof clearMarks === "function") clearMarks();   // a marked passage belongs to its page
    order.forEach(({ id }, k) => { $("p-" + id).hidden = k !== page; });
    prev.disabled = page === 0;
    next.disabled = page === order.length - 1;
    // the page's own address names the annotation on screen: the web panel reads it from the tab's URL and
    // follows the narrative (no content script, nothing sent). A fragment navigation, not replaceState: Firefox
    // reports it to extensions (tabs.onUpdated); location.replace adds no history entry. The hashchange it fires
    // finds the page already shown and does nothing.
    if (location.hash !== "#" + order[page].id) location.replace("#" + order[page].id);
    if (page !== was && narrative.getBoundingClientRect().top < $("player").offsetHeight) window.scrollTo({ top: 0 });
  }
  function syncPage() {
    const t = media.currentTime || 0;
    if (currentId) { const k = order.findIndex((o) => o.id === currentId); if (k >= 0 && k !== page) showPage(k); }
    else if (order.length && t < byId.get(order[0].id).start && page !== 0) showPage(0);
  }
  function turn(d) {
    if (page + d < 0 || page + d >= order.length) return;
    following = false;
    showPage(page + d);
  }
  prev.addEventListener("click", () => turn(-1));
  next.addEventListener("click", () => turn(1));
  document.addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || $("terms").open) return;
    if (e.target.closest && e.target.closest("input, textarea, select, [contenteditable]")) return;   // the scrubber uses the arrows
    if (e.key === "ArrowLeft") { e.preventDefault(); turn(-1); }
    if (e.key === "ArrowRight") { e.preventDefault(); turn(1); }
  });
  let swipe = null;
  $("pager").addEventListener("pointerdown", (e) => { if (e.pointerType !== "mouse") swipe = { x: e.clientX, y: e.clientY }; });
  $("pager").addEventListener("pointerup", (e) => {
    if (!swipe) return;
    const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) turn(dx < 0 ? 1 : -1);
  });
  $("pager").addEventListener("pointercancel", () => { swipe = null; });
  // the arrows stay level with the reading, just below the sticky player
  new ResizeObserver(() => document.documentElement.style.setProperty("--player-h", $("player").offsetHeight + "px")).observe($("player"));

  function seekTo(t) {
    media.currentTime = t;
    following = true;
    update();
  }

  play.addEventListener("click", () => {
    if (media.paused) { following = true; media.play(); syncPage(); } else media.pause();
  });
  // Playing from the start is a new reading: the address says so for a moment (#a000&replay), and the web panel
  // draws the map anew as the zine is read again (the user, 8 Dec). The media decides, not the button: after the
  // end, play rewinds to 0:00 by itself, and a seek back to the start while playing counts too. Paging back to
  // the first annotation does not reset it.
  let lastReplay = 0;
  function newReading(fromPlayback) {
    if (!order.length || Date.now() - lastReplay < 2000) return;
    lastReplay = Date.now();
    if (fromPlayback) syncPage();       // on opening, the page the address named stays (a passage link lands there)
    const id = order[Math.max(page, 0)].id;
    location.replace("#" + id + "&replay");
    setTimeout(() => location.replace("#" + order[Math.max(page, 0)].id), 400);
  }
  media.addEventListener("playing", () => { if ((media.currentTime || 0) < 1) newReading(true); });
  media.addEventListener("seeked", () => { if (!media.paused && (media.currentTime || 0) < 1) newReading(true); });
  media.addEventListener("play", () => { play.textContent = "❚❚"; play.setAttribute("aria-label", "Pause"); });
  media.addEventListener("pause", () => { play.textContent = "▶"; play.setAttribute("aria-label", "Play"); save(); });
  media.addEventListener("ended", () => { media.pause(); save(0); });       // stops at the end, never loops
  media.addEventListener("timeupdate", () => { update(); saveSoon(); });
  media.addEventListener("loadedmetadata", () => {
    if (media.duration && isFinite(media.duration)) duration = media.duration;
    layoutScrubber();
    restore();
    update();
  });
  media.addEventListener("click", () => play.click());
  seek.addEventListener("input", () => seekTo((seek.value / 100) * duration));

  // ---- remember where the reader stopped, in this browser only
  let saveTimer = null;
  function save(at) {
    try { localStorage.setItem(KEY, String(at === undefined ? media.currentTime : at)); } catch (e) { /* private mode */ }
  }
  function saveSoon() {
    if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = null; save(); }, 2000);
  }
  function restore() {
    let t = 0;
    try { t = parseFloat(localStorage.getItem(KEY)) || 0; } catch (e) { /* private mode */ }
    if (t > 0 && t < duration - 1) media.currentTime = t;
  }

  $("terms-open").addEventListener("click", () => $("terms").showModal());
  window.addEventListener("resize", () => { layoutScrubber(); update(); });

  // #<annotation id> opens that page for reading ("discussed in", from the web panel); the music stays where it is.
  // #<annotation id>&l=<link> also marks the passage that argues that link: the link's reason is the zine's own text.
  function fromHash() {
    const [aid, ...rest] = location.hash.slice(1).split("&");
    const k = order.findIndex((o) => o.id === aid);
    if (k < 0) return k;
    if (rest.includes("replay")) return k;   // our own signal to the web panel, not a request to turn the page
    if (k !== page) { following = false; showPage(k); }
    const lid = new URLSearchParams(rest.join("&")).get("l");
    if (lid) {
      const l = (R.links || []).find((x) => x.source === lid && x.anchor && x.anchor.annotation === aid);
      if (l) { following = false; markPassage($("p-" + aid), l.anchor.exact); }
      location.replace("#" + aid);        // keep the address to the annotation alone
    }
    return k;
  }
  // wrap the quoted words in <mark>, across the text nodes they span (a quote can cross a link or italics)
  function markPassage(article, exact) {
    clearMarks();
    const nodes = [];
    for (const p of article.querySelectorAll("p:not(.section-title)")) {
      const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) nodes.push(w.currentNode);
      nodes.push(null);                   // a paragraph break, as "\n" in the records' text
    }
    let text = "", at = [];
    for (const n of nodes) { at.push(text.length); text += n ? n.data : "\n"; }
    const i = text.indexOf(exact);
    if (i < 0) return;
    const j = i + exact.length;
    let first = null;
    nodes.forEach((n, idx) => {
      if (!n) return;
      const s = at[idx], e = s + n.data.length;
      if (e <= i || s >= j) return;
      let node = n;
      if (i > s) node = node.splitText(i - s);
      if (j < e) node.splitText(j - Math.max(i, s));
      const m = document.createElement("mark");
      m.className = "passage";
      node.parentNode.replaceChild(m, node);
      m.append(node);
      first = first || m;
    });
    if (first) first.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  function clearMarks() {
    for (const m of narrative.querySelectorAll("mark.passage")) {
      const p = m.parentNode;
      while (m.firstChild) p.insertBefore(m.firstChild, m);
      p.removeChild(m);
      p.normalize();
    }
  }
  renderNarrative();
  page = -1;                                   // nothing shown yet: the address may already name a page
  if (fromHash() < 0) showPage(0);
  layoutScrubber();
  update();
  window.addEventListener("hashchange", fromHash);
  // opening or reloading the issue is a new reading too (the user, 8 Dec): the map starts from the page shown.
  // After a moment, so a passage the address marked (#a115&l=K10) is handled first.
  setTimeout(() => newReading(false), 300);
})();

// The issue page (spec: research/asterism_poc_ui_spec.md, "The issue page").
// Nothing here opens or pauses on its own (FR-P0-02); the narrative follows the medium
// while it plays, until the reader scrolls themselves. Nothing is sent anywhere;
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

  // ---- the narrative: every annotation in full, by section
  function renderNarrative() {
    for (const s of issue.sections) {
      const h = document.createElement("h2");
      h.className = "section-title";
      h.textContent = s.title;
      narrative.append(h);
      for (const id of s.annotations) {
        const a = byId.get(id);
        const art = document.createElement("article");
        art.className = "annotation";
        art.id = a.id;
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
    }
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
      if (currentId) $(currentId).removeAttribute("aria-current");
      if (id) $(id).setAttribute("aria-current", "true");
      nowEl.textContent = cur && id ? "Now " + cur.time + " · " + cur.heading : "";
      currentId = id;
      if (following && !media.paused) reveal();
    }
  }

  // ---- the narrative follows the medium until the reader scrolls on their own;
  // play, the scrubber, a marker or a time stamp resume following (user, 6 Dec; supersedes FR-P0-02's "scrolls nothing")
  let following = true;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  function reveal() {
    const behavior = reduced.matches ? "auto" : "smooth";
    if (currentId) $(currentId).scrollIntoView({ behavior, block: "start" });
    else if ((media.currentTime || 0) < (anns[0] ? anns[0].start : 0)) window.scrollTo({ top: 0, behavior });
  }
  const stopFollowing = () => { following = false; };
  window.addEventListener("wheel", stopFollowing, { passive: true });
  window.addEventListener("touchmove", stopFollowing, { passive: true });
  window.addEventListener("keydown", (e) => {
    if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(e.key) ||
        (e.key === " " && e.target === document.body)) stopFollowing();
  });

  function seekTo(t) {
    media.currentTime = t;
    following = true;
    update();
    reveal();
  }

  play.addEventListener("click", () => {
    if (media.paused) { following = true; media.play(); reveal(); } else media.pause();
  });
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

  renderNarrative();
  layoutScrubber();
  update();
})();

// Shared by the background page and the panel: the records index and URL matching.
// Matching happens in memory; no URL is stored except the reader's own path, in storage.session.
(function (root) {
  "use strict";
  const R = root.LIN_RECORDS;
  const ISSUE = "issue";
  const DEV_ISSUE_HOSTS = ["127.0.0.1:8765", "localhost:8765"];   // the issue page served from asterism_poc/site
  const tail = (u) => u.split("/").pop();

  function norm(u) {
    try {
      const x = new URL(u);
      if (!/^https?:$/.test(x.protocol)) return "";
      const host = x.hostname.replace(/^www\./, "");
      let path = decodeURIComponent(x.pathname).replace(/\/+$/, "");
      path = path.replace(/^\/[a-z]{2}-[a-z]{2}(?=\/)/i, "");     // locale prefixes, e.g. qobuz /nl-nl/
      return (host + path).toLowerCase();
    } catch (e) {
      return "";
    }
  }

  const works = new Map(R.works.map((w) => [tail(w.uri), w]));
  // Concepts (standards, ideas, practices) are nodes beside works, keyed "c:<id>" so the two never collide.
  const concepts = new Map((R.concepts || []).map((c) => ["c:" + tail(c.uri), c]));
  const isConcept = (id) => typeof id === "string" && id.startsWith("c:");
  const nodeId = (u) => (u.includes(".concept/") ? "c:" + tail(u) : tail(u));
  const byUrl = new Map();
  for (const [id, w] of works) for (const s of w.sources || []) if (/^https?:/.test(s.url)) byUrl.set(norm(s.url), id);
  byUrl.set(norm(R.issue.url), ISSUE);

  function match(url) {
    if (!url) return null;
    try {
      const x = new URL(url);
      if (DEV_ISSUE_HOSTS.includes(x.host) && (x.pathname === "/" || x.pathname.endsWith("index.html"))) return ISSUE;
    } catch (e) { /* not a URL */ }
    return byUrl.get(norm(url)) || null;
  }

  function urlOf(id) {
    if (id === ISSUE) return R.issue.url;
    if (isConcept(id)) { const c = concepts.get(id); return c && c.source ? urlOf(tail(c.source)) : null; }   // a concept opens its source
    const w = works.get(id);
    const s = w && (w.sources || []).find((s) => /^https?:/.test(s.url));
    return s ? s.url : null;
  }

  // A deterministic force layout (Fruchterman-Reingold with gravity): same records, same positions.
  function hash(s) {
    let h = 2166136261;
    for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
    return (h >>> 0) / 4294967296;
  }
  function layout(ids, edges) {
    const n = ids.length;
    const P = new Map(ids.map((id, i) => {
      const a = (2 * Math.PI * i) / n + hash(id) * 0.4;
      return [id, { x: Math.cos(a) * 220, y: Math.sin(a) * 220 }];
    }));
    const E = edges.filter((e) => P.has(e.a) && P.has(e.b) && e.a !== e.b);
    const deg = new Map(ids.map((id) => [id, 0]));
    for (const e of E) { deg.set(e.a, deg.get(e.a) + 1); deg.set(e.b, deg.get(e.b) + 1); }
    // an edge at a hub is longer, so a work with many links gets room around it
    for (const e of E) e.len = 1 + 0.18 * Math.max(0, Math.max(deg.get(e.a), deg.get(e.b)) - 2);
    const k = 70, N = 700;
    for (let it = 0; it < N; it++) {
      const t = 30 * (1 - it / N) + 0.2;
      const D = new Map(ids.map((id) => [id, { x: 0, y: 0 }]));
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const p = P.get(ids[i]), q = P.get(ids[j]);
        let dx = p.x - q.x, dy = p.y - q.y;
        const d = Math.max(Math.hypot(dx, dy), 1);
        const f = (k * k) / d;
        dx /= d; dy /= d;
        const a = D.get(ids[i]), b = D.get(ids[j]);
        a.x += dx * f; a.y += dy * f; b.x -= dx * f; b.y -= dy * f;
      }
      for (const e of E) {
        const p = P.get(e.a), q = P.get(e.b);
        let dx = p.x - q.x, dy = p.y - q.y;
        const d = Math.max(Math.hypot(dx, dy), 1);
        const f = (d * d) / (k * e.len * e.len);
        dx /= d; dy /= d;
        const a = D.get(e.a), b = D.get(e.b);
        a.x -= dx * f; a.y -= dy * f; b.x += dx * f; b.y += dy * f;
      }
      for (const id of ids) {
        const p = P.get(id), d = D.get(id);
        const r = Math.hypot(p.x, p.y);
        d.x -= p.x * 0.5 * (r / 200); d.y -= p.y * 0.5 * (r / 200);   // gravity grows with distance
        const m = Math.hypot(d.x, d.y) || 1;
        p.x += (d.x / m) * Math.min(m, t); p.y += (d.y / m) * Math.min(m, t);
      }
    }
    return P;
  }

  root.AsterismLib = { R, ISSUE, works, concepts, isConcept, nodeId, norm, match, urlOf, tail, layout };
})(typeof window !== "undefined" ? window : self);

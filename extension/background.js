// Background (event page): records the reader's path through pages the records know, and opens the panel.
// The path lives in storage.session: in this browser, cleared when the browser closes (AX-03). Nothing is sent.
(function () {
  "use strict";
  const { match } = window.AsterismLib;
  const KEY = "path";   // { nodes: [id...], at: index }

  async function getPath() {
    const v = await browser.storage.session.get(KEY);
    return v[KEY] || { nodes: [], at: -1 };
  }

  // A page the reader reaches by any means extends the path, unless the panel moved them along it.
  async function visit(url) {
    const id = match(url);
    if (!id) return;
    const p = await getPath();
    // Start/Back/Forward/End in the panel move `at` before navigating, so arriving there changes nothing.
    if (p.nodes[p.at] === id) return;
    p.nodes = p.nodes.slice(0, p.at + 1).concat(id);       // a new step drops any forward history
    p.at = p.nodes.length - 1;
    await browser.storage.session.set({ [KEY]: p });
  }

  // The web fills in as the zine is read (7 Dec): the issue page names its current annotation in its own
  // address (#a0045). Kept: annotation ids only, in storage.session; never the URL. All seen = complete.
  const { R, ISSUE } = window.AsterismLib;
  const ANN = new Set(R.issue.annotations.map((a) => a.id));
  async function seen(url) {
    if (match(url) !== ISSUE) return;
    let aid = null, replay = false;
    try {
      const [first, ...rest] = new URL(url).hash.slice(1).split("&");
      aid = first; replay = rest.includes("replay");
    } catch (e) { return; }
    if (!ANN.has(aid)) return;
    if (replay) {   // the issue was played from the start: a new reading, so the map is drawn anew (8 Dec)
      await browser.storage.session.set({ reading: { seen: [aid], complete: false } });
      return;
    }
    const v = await browser.storage.session.get("reading");
    const r = v.reading || { seen: [], complete: false };
    if (r.seen.includes(aid)) return;
    r.seen.push(aid);
    r.complete = r.complete || r.seen.length === ANN.size;
    await browser.storage.session.set({ reading: r });
  }

  browser.tabs.onUpdated.addListener((tabId, info, tab) => {
    if (!info.url) return;
    seen(info.url);
    if (tab.active) visit(info.url);
  });
  browser.tabs.onActivated.addListener(async ({ tabId }) => {
    const tab = await browser.tabs.get(tabId);
    visit(tab.url);
  });

  // Desktop: the toolbar button toggles the sidebar. Android has no sidebar: the button opens the panel as a popup.
  browser.runtime.getPlatformInfo().then((info) => {
    if (info.os === "android") {
      browser.browserAction.setPopup({ popup: "panel.html?host=popup" });
    } else {
      browser.browserAction.onClicked.addListener(() => browser.sidebarAction.toggle());
    }
  });
})();

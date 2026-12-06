# Asterism extension (proof of concept)

The web around the page you're on: links a web has selected (red), the issue's own links on top (blue), and your path (black). Hover over or tap a link's tag for its relation, author, status and reason.

Spec: `research/asterism_poc_ui_spec.md`. The records come from `../build_records.py`, which also writes `records.js` here.

## Try it in Firefox (desktop)

1. `python3 -I asterism_poc/build_records.py`
2. Open `about:debugging#/runtime/this-firefox` and click **Load Temporary Add-on…**. Pick `asterism_poc/extension/manifest.json`.
3. Open the sidebar with the toolbar button (✳), or with View › Sidebar › Asterism.
4. Open the issue page. Until `asterism.dfunkt.art` resolves, serve it locally:
   `python3 -I asterism_poc/serve.py` (it serves byte ranges, so seeking works; `http.server` does not), then open `http://127.0.0.1:8765/`.
   The extension treats that address as the issue.
5. Click a reference in the narrative. It opens in a new tab, and the sidebar follows the tab.

## Firefox for Android

The panel opens from menu › Add-ons › Asterism, as a full-screen popup.

**The day-1 test:** can an unlisted, signed build be installed on release Firefox for Android? To try it unsigned on a phone over USB:

```
npx web-ext run -t firefox-android --adb-device <id> --firefox-apk org.mozilla.firefox
```

This needs USB debugging on the phone, and remote debugging on in Firefox's settings.

## Without Firefox (development)

`panel.html` also runs as a plain page, with no extension APIs, for checking the layout:

```
cd asterism_poc/extension && python3 -m http.server 8767
http://127.0.0.1:8767/panel.html?url=https://pitchfork.com/reviews/albums/dr-dre-the-chronic/&path=issue
```

The query parameters:
- `url` stands in for the active tab.
- `path` is the reader's path (comma-separated node IDs; `issue` is the issue).
- `host=popup` gives the Android layout.
- `tag=<relation>` opens that tag's popover.

## Lint and package

```
npx web-ext lint --source-dir asterism_poc/extension
npx web-ext build --source-dir asterism_poc/extension
```

Signing an unlisted build needs AMO API credentials: `web-ext sign --channel unlisted`.

## What it does not do

It records nothing about your reading. Your path is kept in `storage.session`, in this browser only, and is cleared when the browser closes. The manifest declares no data collection. It has no content scripts and no host permissions, and sends no requests.

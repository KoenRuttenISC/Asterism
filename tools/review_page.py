"""Make a self-contained copy of the landing page for review: CSS and fonts inlined, links to the live site.

Usage, from the repo root:
  python3 -I tools/review_page.py site OUT.html
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --no-pdf-header-footer \
      --print-to-pdf=OUT.pdf OUT.html
The print styles force the desktop layout on A3 landscape; the graduation figure starts page 2.
"""
import base64, re, sys
from pathlib import Path

site, out = Path(sys.argv[1]), Path(sys.argv[2])
LIVE = "https://asterism.dfunkt.art/"

issue_css = (site / "issue.css").read_text(encoding="utf-8")
def font(m):
    data = base64.b64encode((site / m.group(1)).read_bytes()).decode()
    return f'url(data:font/woff2;base64,{data})'
issue_css = re.sub(r'url\((fonts/[^)]+)\)', font, issue_css)
about_css = (site / "about" / "about.css").read_text(encoding="utf-8")

PRINT = """
@page { size: A3 landscape; margin: 12mm; }
@media print {
  body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .stage, .gn, .out, .gates .g, .loop, .steps li, .two > div { break-inside: avoid; }
  #h-grad { break-before: page; }
  /* always the desktop layout on paper, whatever width the printer reports */
  .wide { width: 100% !important; left: 0 !important; transform: none !important; }
  .about-head, .about-main, .foot { max-width: none !important; }
  .flow, .spine, .gates { display: grid !important; grid-template-columns: repeat(6, minmax(0, 1fr)) !important; }
  .grad { grid-template-columns: repeat(4, minmax(0, 1fr)) !important; }
  .outcomes { grid-template-columns: repeat(3, minmax(0, 1fr)) !important; }
  .outcomes.two-out { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; }
  .outcomes::before { width: calc(25% - 16px) !important; }
  .stage:not(:last-child)::after, .gn:not(:last-child)::after { display: block !important; }
  .stage .phase, .stage .gtag { display: none !important; }
  .two { grid-template-columns: 1fr 1fr !important; }
  .review-note { break-after: avoid; }
}
.review-note { max-width: 760px; margin: 16px auto 0; padding: 8px 12px; border: 1px solid var(--rule); border-radius: 6px;
  font-size: 13px; color: var(--muted); }
"""

html = (site / "about" / "index.html").read_text(encoding="utf-8")
html = html.replace('<link rel="stylesheet" href="../issue.css">', f"<style>\n{issue_css}\n</style>")
html = html.replace('<link rel="stylesheet" href="about.css">', f"<style>\n{about_css}\n{PRINT}</style>")
html = html.replace('href="../asterism.xpi"', 'href="#" title="Not yet published: the signed extension is pending"')
html = re.sub(r'href="\.\./([^"]*)"', lambda m: f'href="{LIVE}{m.group(1)}"', html)
note = ('<p class="review-note">Draft for review, 8 December 2026. Not yet published. The page links to the live site, '
        'which predates some changes shown here (the demo member and the signed definition).</p>')
html = html.replace("<body>", "<body>\n  " + note, 1)
left = re.findall(r".{30}\.\./.{20}", html); print("left:", left[:3])
out.write_text(html, encoding="utf-8")
print("wrote", out, len(html) // 1024, "KB")

#!/usr/bin/env python3
"""Render a tailored, concise, ATS-friendly one-page CV PDF from a JSON spec.

Usage: python3 -I build_cv.py spec.json out.pdf

ATS rules baked in: single column, standard section headings, real text (no
images, icons, tables, columns, text boxes, sub/superscripts), plain bullets,
contact details in the body (not a header/footer), one common font.

Spec keys:
  title     str     headline under the name, matching the posting's title
  summary   str     2-3 lines, mirrors the posting's wording
  skills    [str]   core skills, posting's terms first (8-12 items)
  kgc       [str]   KGC bullets in order (defaults to DEFAULT_KGC)
  nwc       [str]   NWC bullets (defaults to DEFAULT_NWC)
  gpa       bool    show GPA 3.75 / 5.00
  project   bool    include graduation project line (default true)
"""
import json, subprocess, sys

DEFAULT_KGC = [
    "Control the hot-dip galvanizing process: degreasing, HCl pickling, rinsing, fluxing and zinc bath (445-460 &deg;C).",
    "Run daily sampling and titration (HCl, Fe, pH, Baum&eacute;, temperature) that drive acid additions and bath replacement.",
    "Assess coating quality against EN ISO 1461 and EN ISO 12944.",
    "Ran iron-removal trials on flux baths (H2O2 oxidation, pH adjustment).",
    "Developed an in-house lab web tool (HTML/JavaScript): titration, flux and iron-margin calculators, zinc balance and weekly Excel reports.",
    "Wrote SOPs for acid, flux and inventory; built an Excel chemical inventory and daily control dashboard.",
]
DEFAULT_NWC = [
    "Lab testing at water and wastewater treatment plants: pH, TSS, TDS, BOD, COD and metals.",
    "Monitored treatment stages and supported sludge handling.",
]

CSS = """
@page { size: A4; margin: 12mm 15mm; }
body { font-family: Arial, Helvetica, sans-serif; color:#000; font-size: 9.8pt; line-height: 1.3; margin:0; }
h1 { font-size: 18pt; margin:0; text-align:center; }
.headline { text-align:center; font-size:10.5pt; margin:2px 0; }
.contact { text-align:center; font-size: 9.2pt; }
h2 { font-size:10.5pt; text-transform:uppercase; border-bottom:1px solid #000; padding-bottom:1px; margin:10px 0 4px; }
p { margin:0; }
.role { font-weight:bold; margin-top:5px; }
ul { margin:2px 0 0; padding-left:15px; } li { margin-bottom:2px; }
"""


def ul(items):
    return "<ul>" + "".join(f"<li>{i}</li>" for i in items) + "</ul>"


def build(spec):
    gpa = " | GPA 3.75 / 5.00" if spec.get("gpa") else ""
    project = ""
    if spec.get("project", True):
        project = ("<h2>Graduation Project</h2><p>Naphtha Hydrotreating for Ultra-Low Sulfur Gasoline (&lt;10 ppm): "
                   "PFD, mass and energy balances, techno-economic evaluation.</p>")
    return f"""<!DOCTYPE html><html><head><meta charset="utf-8"><title>Mohammed Alshehri CV</title><style>{CSS}</style></head><body>
<h1>Mohammed Alshehri</h1>
<div class="headline">{spec.get('title', 'Chemical Engineer')}</div>
<div class="contact">Riyadh, Saudi Arabia | +966 58 172 1479 | Alshehri.mohd.2025@gmail.com | linkedin.com/in/alshehri2025</div>
<h2>Summary</h2><p>{spec['summary']}</p>
<h2>Skills</h2><p>{' | '.join(spec['skills'])}</p>
<h2>Experience</h2>
<div class="role">Chemical Engineer, Hot-Dip Galvanizing Line</div>
<p>Khereiji Galvanised Company (KGC), Riyadh | 07/2026 - Present</p>
{ul(spec.get('kgc', DEFAULT_KGC))}
<div class="role">Engineering Intern, Water and Wastewater Treatment</div>
<p>National Water Company (NWC), Asir | 06/2024 - 08/2024</p>
{ul(spec.get('nwc', DEFAULT_NWC))}
<h2>Education</h2>
<p><b>BSc Chemical Engineering</b> | King Khalid University | 2020 - 2025{gpa}</p>
{project}
<h2>Memberships and Languages</h2>
<p>Saudi Council of Engineers (SCE), registered member | AIChE member, KKU Chapter Quality Team Leader</p>
<p>Arabic (native) | English (professional working proficiency)</p>
</body></html>"""


if __name__ == "__main__":
    spec = json.load(open(sys.argv[1], encoding="utf-8"))
    out = sys.argv[2]
    htm = out.rsplit(".", 1)[0] + ".html"
    open(htm, "w", encoding="utf-8").write(build(spec))
    subprocess.run(["/opt/pw-browsers/chromium", "--headless", "--disable-gpu", "--no-sandbox",
                    "--no-pdf-header-footer", f"--print-to-pdf={out}", htm],
                   check=True, capture_output=True)
    info = subprocess.run(["pdfinfo", out], capture_output=True, text=True).stdout
    print([l for l in info.splitlines() if l.startswith("Pages")][0])

"""Generate the sample document shipped with DocuLens.

The PDF deliberately contains all three modalities the pipeline handles:
flowing text, a real table, a vector bar/line chart and a labelled diagram
with arrows — so PyMuPDF's `get_drawings()` fires and the vision step has
something meaningful to describe.

Run:  python samples/make_sample_pdf.py
"""

from __future__ import annotations

from pathlib import Path

import pymupdf as fitz

OUT = Path(__file__).resolve().parent / "doculens-sample-northwind-report.pdf"
PAGE_W, PAGE_H = 595, 842  # A4
MARGIN = 56

INK = (0.09, 0.11, 0.14)
MUTED = (0.36, 0.40, 0.45)
ACCENT = (0.10, 0.36, 0.72)
TEAL = (0.05, 0.55, 0.52)
AMBER = (0.85, 0.55, 0.10)


def text(page, x, y, value, size=10.5, color=INK, font="helv", max_width=None):
    if max_width:
        page.insert_textbox(
            fitz.Rect(x, y - size, x + max_width, PAGE_H - MARGIN),
            value,
            fontsize=size,
            fontname=font,
            color=color,
            align=0,
        )
    else:
        page.insert_text((x, y), value, fontsize=size, fontname=font, color=color)


def rule(page, y, width=PAGE_W - 2 * MARGIN, color=(0.85, 0.87, 0.90)):
    page.draw_line((MARGIN, y), (MARGIN + width, y), color=color, width=0.8)


def header(page, title, num):
    page.draw_rect(fitz.Rect(0, 0, PAGE_W, 34), color=None, fill=(0.96, 0.97, 0.99))
    text(page, MARGIN, 22, "NORTHWIND RENEWABLES  ·  ANNUAL OPERATIONS REVIEW 2024", size=7.5, color=MUTED)
    text(page, PAGE_W - MARGIN - 60, 22, f"{num:02d}", size=8, color=MUTED)
    y = MARGIN + 22
    text(page, MARGIN, y, title, size=19, font="hebo", color=INK)
    rule(page, y + 14)
    return y + 44


def para(page, y, body, size=9.8, leading=14.5, width=PAGE_W - 2 * MARGIN):
    for line in wrap(body, size, width):
        text(page, MARGIN, y, line, size=size)
        y += leading
    return y


def wrap(body: str, size: float, width: float) -> list[str]:
    approx_char = size * 0.5
    per_line = max(20, int(width / approx_char))
    words, lines, current = body.split(), [], ""
    for w in words:
        if len(current) + len(w) + 1 <= per_line:
            current = f"{current} {w}".strip()
        else:
            lines.append(current)
            current = w
    if current:
        lines.append(current)
    return lines


def build() -> Path:
    doc = fitz.open()

    # ---------------- Page 1 — cover + abstract ----------------
    page = doc.new_page(width=PAGE_W, height=PAGE_H)
    page.draw_rect(fitz.Rect(0, 0, PAGE_W, 210), color=None, fill=(0.06, 0.10, 0.18))
    text(page, MARGIN, 92, "DocuLens", size=13, color=(0.55, 0.75, 1.0))
    text(page, MARGIN, 128, "Northwind Renewables", size=30, font="hebo", color=(1, 1, 1))
    text(page, MARGIN, 158, "Annual Operations Review 2024", size=16, color=(0.78, 0.84, 0.93))
    text(page, MARGIN, 186, "Prepared by the Operations Intelligence Office", size=9, color=(0.62, 0.70, 0.82))

    y = 250
    text(page, MARGIN, y, "Abstract", size=13, font="hebo")
    y += 20
    y = para(
        page,
        y,
        "This review summarises Northwind Renewables' operating performance for the 2024 fiscal year "
        "across its three business units: Offshore Wind, Solar Utilities and Grid Services. Total installed "
        "capacity reached 4.82 GW, a 19.4% increase over 2023, driven primarily by the commissioning of the "
        "Harbour Point array in Q2 and the Kernow solar cluster in Q3. Revenue grew 12.1% to 812 million euros "
        "while operating expenditure rose 7.6%, producing an EBITDA margin of 28.4%.",
    )
    y += 10
    y = para(
        page,
        y,
        "Section 3 presents the revenue composition chart. Section 4 introduces the Northwind Operating "
        "Model, a circular diagram in which Fleet Reliability sits at the centre, surrounded by four "
        "capability pillars: Asset Telemetry, Predictive Maintenance, Field Execution and Supply Chain. "
        "Section 5 lists the principal risks for 2025.",
    )
    y += 16
    text(page, MARGIN, y, "Headline figures", size=13, font="hebo")
    y += 18
    cards = [
        ("4.82 GW", "Installed capacity"),
        ("EUR 812M", "Total revenue"),
        ("28.4%", "EBITDA margin"),
        ("912 GWh", "Energy delivered"),
    ]
    card_w = (PAGE_W - 2 * MARGIN - 3 * 12) / 4
    for i, (value, label) in enumerate(cards):
        x = MARGIN + i * (card_w + 12)
        page.draw_rect(fitz.Rect(x, y, x + card_w, y + 62), color=(0.86, 0.88, 0.92), fill=(0.985, 0.99, 1.0), width=0.7)
        text(page, x + 10, y + 28, value, size=15, font="hebo", color=ACCENT)
        text(page, x + 10, y + 46, label, size=8, color=MUTED)
    y += 82
    text(page, MARGIN, y, "Contents", size=13, font="hebo")
    y += 20
    for item in [
        "1.  Operating summary ......................................... 2",
        "2.  Revenue by segment (table) ............................... 2",
        "3.  Revenue composition 2024 (Figure 1, chart) ............... 3",
        "4.  The Northwind Operating Model (Figure 2, diagram) ........ 4",
        "5.  Principal risks and 2025 outlook ......................... 5",
    ]:
        text(page, MARGIN, y, item, size=9.5, color=INK)
        y += 15

    # ---------------- Page 2 — summary + table ----------------
    page = doc.new_page(width=PAGE_W, height=PAGE_H)
    y = header(page, "1. Operating summary", 2)
    y = para(
        page,
        y,
        "Offshore Wind delivered 512 GWh, exceeding plan by 6.2% after turbine availability improved to "
        "96.8%. Solar Utilities contributed 287 GWh, constrained by grid curtailment in the Kernow region "
        "during August. Grid Services recognised 113 GWh of equivalent flexibility volume and expanded "
        "its balancing contract to 240 MW.",
    )
    y += 8
    y = para(
        page,
        y,
        "Unit operating costs fell to 31.4 euros per MWh from 34.9 euros, as the predictive maintenance "
        "programme reduced unplanned outages by 41%. Headcount was broadly flat at 1,184 full-time "
        "equivalents. Capital expenditure of 396 million euros was 8.3% below budget, mainly due to "
        "supply chain re-phasing at Harbour Point.",
    )
    y += 22
    text(page, MARGIN, y, "2. Revenue by segment", size=13, font="hebo")
    y += 12

    cols = ["Segment", "2023 (€M)", "2024 (€M)", "Change", "Margin"]
    rows = [
        ["Offshore Wind", "386.4", "438.2", "+13.4%", "34.1%"],
        ["Solar Utilities", "178.9", "196.5", "+9.8%", "23.7%"],
        ["Grid Services", "116.7", "131.9", "+13.0%", "21.2%"],
        ["Other & eliminations", "42.5", "45.4", "+6.8%", "—"],
        ["Total", "724.5", "812.0", "+12.1%", "28.4%"],
    ]
    col_x = [MARGIN, MARGIN + 150, MARGIN + 230, MARGIN + 310, MARGIN + 390]
    row_h = 21
    yy = y
    page.draw_rect(fitz.Rect(MARGIN, yy, PAGE_W - MARGIN, yy + row_h), color=None, fill=(0.93, 0.95, 0.98))
    for c, label in enumerate(cols):
        text(page, col_x[c] + 6, yy + 14, label, size=8.6, font="hebo", color=INK)
    yy += row_h
    for r, row in enumerate(rows):
        if r == len(rows) - 1:
            page.draw_rect(fitz.Rect(MARGIN, yy, PAGE_W - MARGIN, yy + row_h), color=None, fill=(0.975, 0.98, 1.0))
        for c, cell in enumerate(row):
            f = "hebo" if r == len(rows) - 1 else "helv"
            text(page, col_x[c] + 6, yy + 14, cell, size=8.6, font=f, color=INK)
        rule(page, yy + row_h)
        yy += row_h
    y = yy + 14
    text(page, MARGIN, y, "Table 1 — Revenue by segment, 2023 vs 2024. Total margin is group EBITDA margin.", size=8, color=MUTED)
    y += 22
    y = para(
        page,
        y,
        "Every segment grew, but Offshore Wind accounts for 61% of the absolute increase in revenue. "
        "Grid Services improved margin by 2.4 points on higher balancing prices in the fourth quarter.",
    )

    # ---------------- Page 3 — chart ----------------
    page = doc.new_page(width=PAGE_W, height=PAGE_H)
    y = header(page, "3. Revenue composition 2024", 3)
    y = para(
        page,
        y,
        "Figure 1 decomposes group revenue by segment for 2024 and plots the quarterly revenue run-rate. "
        "The bar series shows annual revenue per segment; the line series shows quarterly revenue against "
        "the right-hand axis.",
        size=9.6,
    )
    y += 16

    chart = fitz.Rect(MARGIN, y, PAGE_W - MARGIN, y + 250)
    page.draw_rect(chart, color=(0.88, 0.90, 0.94), fill=(0.995, 0.997, 1.0), width=0.8)
    plot = fitz.Rect(chart.x0 + 55, chart.y0 + 22, chart.x1 - 18, chart.y1 - 42)

    # grid + y axis labels
    for i in range(5):
        gy = plot.y1 - (plot.height * i / 4)
        page.draw_line((plot.x0, gy), (plot.x1, gy), color=(0.92, 0.93, 0.96), width=0.6)
        text(page, chart.x0 + 12, gy + 3, f"{int(i * 125)}", size=7, color=MUTED)
    page.draw_line((plot.x0, plot.y0), (plot.x0, plot.y1), color=(0.72, 0.75, 0.80), width=0.8)

    bars = [("Offshore", 438.2, ACCENT), ("Solar", 196.5, TEAL), ("Grid", 131.9, AMBER), ("Other", 45.4, (0.55, 0.58, 0.64))]
    max_val = 500.0
    bar_w = 52
    for i, (label, value, color) in enumerate(bars):
        cx = plot.x0 + 44 + i * 92
        h = plot.height * value / max_val
        page.draw_rect(fitz.Rect(cx, plot.y1 - h, cx + bar_w, plot.y1), color=None, fill=color)
        text(page, cx + 4, plot.y1 - h - 6, f"{value:.1f}", size=7.5, font="hebo", color=INK)
        text(page, cx + 6, plot.y1 + 14, label, size=8, color=MUTED)

    # right axis + line series
    quarters = [168, 196, 214, 234]
    pts = []
    for i, q in enumerate(quarters):
        qx = plot.x0 + 70 + i * (plot.width - 80) / 3
        qy = plot.y1 - plot.height * (q / 260.0)
        pts.append((qx, qy))
    for a, b in zip(pts, pts[1:]):
        page.draw_line(a, b, color=(0.72, 0.20, 0.35), width=1.6)
    for (qx, qy), q in zip(pts, quarters):
        page.draw_circle((qx, qy), 3.2, color=(1, 1, 1), fill=(0.72, 0.20, 0.35), width=1.2)
        text(page, qx - 8, qy - 9, str(q), size=7, font="hebo", color=(0.55, 0.14, 0.26))
        text(page, qx - 10, plot.y1 + 30, f"Q{quarters.index(q) + 1}", size=7.5, color=MUTED)

    text(page, chart.x0 + 55, chart.y0 + 12, "EUR M", size=7.5, color=MUTED)
    text(page, chart.x1 - 96, chart.y0 + 12, "Quarterly EUR M", size=7.5, color=(0.72, 0.20, 0.35))
    y = chart.y1 + 16
    text(page, MARGIN, y, "Figure 1 — Revenue composition by segment (bars) and quarterly run-rate (line), 2024.", size=8, color=MUTED)
    y += 24
    y = para(
        page,
        y,
        "Offshore Wind remains the dominant segment at 54% of group revenue. The quarterly line rises "
        "steadily from 168 million euros in Q1 to 234 million euros in Q4, an increase of 39% across the "
        "year, with the steepest quarter-on-quarter gain between Q2 and Q3.",
    )

    # ---------------- Page 4 — diagram ----------------
    page = doc.new_page(width=PAGE_W, height=PAGE_H)
    y = header(page, "4. The Northwind Operating Model", 4)
    y = para(
        page,
        y,
        "Figure 2 shows the operating model introduced in 2024. It replaces the previous linear process "
        "and places fleet reliability at the centre, with four capability pillars arranged around it and "
        "a governance ring on the outside.",
        size=9.6,
    )
    y += 14

    cx, cy, R = PAGE_W / 2, y + 168, 128
    # outer governance ring
    page.draw_circle((cx, cy), R, color=(0.80, 0.83, 0.89), width=1.0, dashes="[4 3] 0")
    page.draw_circle((cx, cy), R - 34, color=(0.78, 0.86, 0.98), width=1.2)
    page.draw_circle((cx, cy), 52, color=ACCENT, fill=(0.90, 0.94, 1.0), width=1.6)

    text(page, cx - 34, cy - 6, "Fleet", size=11, font="hebo", color=ACCENT)
    text(page, cx - 40, cy + 10, "Reliability", size=11, font="hebo", color=ACCENT)
    text(page, cx - 44, cy + 26, "(centre)", size=7.5, color=MUTED)

    pillars = [
        ("Asset Telemetry", cx, cy - (R - 20), "top"),
        ("Predictive Maintenance", cx + (R + 8), cy, "right"),
        ("Field Execution", cx, cy + (R - 20), "bottom"),
        ("Supply Chain", cx - (R + 8), cy, "left"),
    ]
    for label, px, py, side in pillars:
        w, h = 108, 30
        box = fitz.Rect(px - w / 2, py - h / 2, px + w / 2, py + h / 2)
        page.draw_rect(box, color=(0.55, 0.62, 0.72), fill=(1, 1, 1), width=1.0)
        text(page, box.x0 + 8, box.y0 + 19, label, size=7.6, font="hebo", color=INK)
        # arrow toward the centre (single-headed)
        if side == "top":
            page.draw_line((px, box.y1), (cx, cy - 56), color=TEAL, width=1.6)
            page.draw_line((cx, cy - 56), (cx - 4, cy - 62), color=TEAL, width=1.6)
            page.draw_line((cx, cy - 56), (cx + 4, cy - 62), color=TEAL, width=1.6)
        elif side == "bottom":
            page.draw_line((px, box.y0), (cx, cy + 56), color=TEAL, width=1.6)
            page.draw_line((cx, cy + 56), (cx - 4, cy + 62), color=TEAL, width=1.6)
            page.draw_line((cx, cy + 56), (cx + 4, cy + 62), color=TEAL, width=1.6)
        elif side == "left":
            page.draw_line((box.x1, py), (cx - 56, cy), color=TEAL, width=1.6)
            page.draw_line((cx - 56, cy), (cx - 62, cy - 4), color=TEAL, width=1.6)
            page.draw_line((cx - 56, cy), (cx - 62, cy + 4), color=TEAL, width=1.6)
        else:
            page.draw_line((box.x0, py), (cx + 56, cy), color=TEAL, width=1.6)
            page.draw_line((cx + 56, cy), (cx + 62, cy - 4), color=TEAL, width=1.6)
            page.draw_line((cx + 56, cy), (cx + 62, cy + 4), color=TEAL, width=1.6)

    text(page, MARGIN, cy + R + 20, "Outer ring: quarterly governance review. Inner ring: integrated planning cycle.", size=7.6, color=MUTED)
    text(page, MARGIN, cy + R + 34, "Figure 2 — The Northwind Operating Model. Arrows are single-headed and point inward, from each capability pillar to Fleet Reliability at the centre.", size=8, color=MUTED)
    y = cy + R + 52
    y = para(
        page,
        y,
        "Each pillar feeds a monthly reliability signal into the centre. Asset Telemetry supplies turbine "
        "and inverter state; Predictive Maintenance converts that state into failure probability; Field "
        "Execution closes the loop with work orders; Supply Chain secures the long-lead components those "
        "work orders require.",
    )

    # ---------------- Page 5 — risks ----------------
    page = doc.new_page(width=PAGE_W, height=PAGE_H)
    y = header(page, "5. Principal risks and 2025 outlook", 5)
    risks = [
        ("Grid curtailment", "Medium", "Solar curtailment in Kernow reduced 2024 output by an estimated 11 GWh. Mitigation: storage co-location study due Q2 2025."),
        ("Turbine supply lead times", "High", "Long-lead components extend to 34 weeks. Mitigation: dual-sourcing agreement signed with a second supplier."),
        ("Regulatory change", "Medium", "Balancing market reform could compress Grid Services margin. Mitigation: contract diversification."),
        ("Cyber exposure", "High", "OT network segmentation programme is 60% complete; completion targeted for Q3 2025."),
    ]
    for title, severity, body in risks:
        page.draw_rect(fitz.Rect(MARGIN, y - 12, PAGE_W - MARGIN, y + 52), color=(0.90, 0.91, 0.94), fill=(0.995, 0.996, 1.0), width=0.6)
        text(page, MARGIN + 12, y + 2, title, size=10.5, font="hebo")
        badge_color = (0.72, 0.20, 0.24) if severity == "High" else AMBER
        text(page, PAGE_W - MARGIN - 56, y + 2, severity, size=8, font="hebo", color=badge_color)
        para(page, y + 20, body, size=8.6, leading=12.5, width=PAGE_W - 2 * MARGIN - 24)
        y += 74

    y += 6
    text(page, MARGIN, y, "2025 outlook", size=13, font="hebo")
    y += 18
    y = para(
        page,
        y,
        "Management targets 5.6 GW of installed capacity and revenue of 940 million euros for 2025, "
        "assuming normal wind resource and no material curtailment. The operating model review will be "
        "extended to the Grid Services unit in the first half of the year.",
    )

    doc.set_metadata({
        "title": "Northwind Renewables — Annual Operations Review 2024",
        "author": "Northwind Renewables (fictional, for DocuLens demonstration)",
        "subject": "Sample multimodal document: text, table, chart, diagram",
        "creator": "DocuLens sample generator",
    })
    doc.save(str(OUT), deflate=True, garbage=3)
    doc.close()
    return OUT


if __name__ == "__main__":
    path = build()
    print(f"Wrote {path} ({path.stat().st_size / 1024:.0f} KB)")

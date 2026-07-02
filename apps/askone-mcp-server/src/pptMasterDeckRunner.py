from __future__ import annotations

import html
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path


input_path = os.environ.get("ASKDATA_INPUT_JSON")
output_dir = os.environ.get("ASKDATA_OUTPUT_DIR", ".")
with open(input_path, "r", encoding="utf-8") as f:
    data = json.load(f)

title = str(data.get("title") or "AskOne PPT").strip()[:80]
source = str(data.get("sourceText") or "").strip()
source_artifacts = data.get("sourceArtifacts") or []
if not source:
    raise ValueError("presentation.deck sourceText is required")


def clean(text):
    text = re.sub(r"<[^>]+>", " ", str(text or ""))
    text = text.replace(chr(12288), " ")
    return re.sub(r"\s+", " ", text).strip()


def shorten(text, limit=150):
    value = clean(text)
    return value if len(value) <= limit else value[: limit - 1].rstrip() + "..."


def unique(items, limit=None):
    seen = []
    for item in items:
        item = shorten(item, 170)
        if item and item not in seen:
            seen.append(item)
        if limit and len(seen) >= limit:
            break
    return seen


def parse_sections(text):
    sections = []
    current_title = "意图上下文"
    current_lines = []

    def flush():
        body = "\n".join(current_lines).strip()
        if body:
            sections.append({"title": current_title, "body": body})

    for raw in text.splitlines():
        match = re.match(r"^\s{0,3}#{1,4}\s+(.+?)\s*$", raw)
        if match:
            flush()
            current_title = clean(match.group(1))
            current_lines = []
        else:
            current_lines.append(raw)
    flush()
    return sections


def strip_marker(line):
    value = re.sub(r"^\s*[-*•]\s+", "", line)
    value = re.sub(r"^\s*\d+[.)、]\s+", "", value)
    value = re.sub(r"^\s*#{1,6}\s+", "", value)
    return clean(value)


def section_lines(section):
    lines = []
    for line in section["body"].splitlines():
        if "|" in line and line.count("|") >= 2:
            continue
        value = strip_marker(line)
        if value and not re.match(r"^-{3,}$", value):
            lines.append(value)
    return lines


sections = parse_sections(source)
all_lines = unique([line for section in sections for line in section_lines(section)], 40)


def find_sections(*keywords):
    result = []
    for section in sections:
        title_body = section["title"] + "\n" + section["body"]
        if any(re.search(keyword, title_body, re.I) for keyword in keywords):
            result.append(section)
    return result


def extract_table_refs(text):
    refs = re.findall(
        r"\b[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*){1,4}\b",
        text,
    )
    return unique(refs, 8)


def extract_sql_lines(text):
    candidates = []
    for raw in text.splitlines():
        line = clean(raw)
        if re.search(r"\b(select|with|from|join|where|group by|order by)\b", line, re.I) or "SQL" in line:
            candidates.append(line)
    return unique(candidates, 5)


def parse_markdown_table(block_lines):
    rows = []
    for raw in block_lines:
        line = raw.strip()
        if not line or "|" not in line:
            continue
        cells = [clean(cell) for cell in line.strip("|").split("|")]
        if cells and all(re.match(r"^:?-{3,}:?$", cell or "-") for cell in cells):
            continue
        if any(cells):
            rows.append(cells)
    if len(rows) < 2:
        return None
    width = max(len(row) for row in rows)
    return [row + [""] * (width - len(row)) for row in rows]


def extract_tables(text):
    tables = []
    block = []
    for raw in text.splitlines() + [""]:
        if raw.count("|") >= 2:
            block.append(raw)
            continue
        if block:
            table = parse_markdown_table(block)
            if table:
                tables.append(table)
            block = []
    return tables[:3]


def parse_number(value):
    text = clean(value).replace(",", "")
    if not text or re.search(r"\d{4}-\d{1,2}-\d{1,2}", text):
        return None
    match = re.search(r"-?\d+(?:\.\d+)?", text)
    if not match:
        return None
    try:
        return float(match.group(0))
    except Exception:
        return None


def build_chart_candidates(table_rows):
    if not table_rows or len(table_rows) < 3:
        return []
    headers = [clean(cell) for cell in table_rows[0]]
    data_rows = table_rows[1:8]
    candidates = []
    for value_index in range(1, len(headers)):
        values = []
        categories = []
        for row in data_rows:
            if len(row) <= value_index:
                continue
            number = parse_number(row[value_index])
            category = clean(row[0] if row else "")
            if number is None or not category:
                continue
            categories.append(shorten(category, 24))
            values.append(number)
        if len(values) >= 2:
            chart_type = "line" if re.search(r"日期|date|time|trade", headers[0], re.I) else "bar"
            candidates.append(
                {
                    "title": headers[value_index] or "关键指标",
                    "categories": categories,
                    "values": values,
                    "chart_type": chart_type,
                }
            )
    return candidates[:2]


def bullets_from_sections(matched_sections, fallback_lines, limit=6):
    values = []
    for section in matched_sections:
        values.extend(section_lines(section))
    if not values:
        values = fallback_lines
    return unique(values, limit)


table_refs = extract_table_refs(source)
sql_lines = extract_sql_lines(source)
tables = extract_tables(source)
chart_candidates = [candidate for table in tables for candidate in build_chart_candidates(table)]
request_lines = bullets_from_sections(
    find_sections("意图", "任务", "上下文", "用户要求", "背景", "目标", "需求"),
    all_lines,
    5,
)
data_lines = unique(
    table_refs
    + sql_lines
    + bullets_from_sections(find_sections("数据", "口径", "SQL", "查询", "结果", "来源"), all_lines, 8),
    8,
)
conclusion_lines = bullets_from_sections(
    find_sections("结论", "洞察", "发现", "建议", "行动"),
    [line for line in all_lines if re.search(r"结论|发现|建议|最新|增长|下降|高于|低于|异常|风险|机会|[0-9]", line)],
    8,
)
output_lines = bullets_from_sections(
    find_sections("输出结构", "交付", "下一步", "建议"),
    [line for line in all_lines if re.search(r"输出|结构|Word|PPT|报告|建议|下一步", line, re.I)],
    6,
)

if not request_lines:
    request_lines = ["围绕当前会话问题沉淀可复用的分析结论。"]
if not data_lines:
    data_lines = ["基于已核验的数据口径和会话上下文组织内容。"]
if not conclusion_lines:
    conclusion_lines = unique(all_lines, 6) or ["提炼关键洞察并形成面向业务的建议。"]
if not output_lines:
    output_lines = ["背景与目标", "数据口径与查询结果", "关键发现", "管理建议"]


W = 1280
H = 720
FONT = "Arial, Microsoft YaHei, sans-serif"
BG = "#f6f8fb"
INK = "#111827"
MUTED = "#64748b"
PRIMARY = "#2563eb"
PRIMARY_SOFT = "#dbeafe"
GREEN = "#16a34a"
GREEN_SOFT = "#dcfce7"
BORDER = "#d8e1ef"
CARD = "#ffffff"
AMBER = "#f59e0b"
AMBER_SOFT = "#fef3c7"
VIOLET = "#7c3aed"
VIOLET_SOFT = "#ede9fe"


def esc(value):
    return html.escape(clean(value), quote=True)


def attr(value):
    return html.escape(str(value or ""), quote=True)


def rect(x, y, w, h, fill=CARD, stroke=BORDER, rx=12, stroke_width=1, opacity=None):
    extra = f' opacity="{opacity}"' if opacity is not None else ""
    return (
        f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" '
        f'fill="{fill}" stroke="{stroke}" stroke-width="{stroke_width}"{extra}/>'
    )


def text(value, x, y, size=24, weight=400, fill=INK, anchor="start"):
    return (
        f'<text x="{x}" y="{y}" font-family="{FONT}" font-size="{size}" '
        f'font-weight="{weight}" fill="{fill}" text-anchor="{anchor}">{esc(value)}</text>'
    )


def line(x1, y1, x2, y2, stroke=PRIMARY, width=4):
    return f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{stroke}" stroke-width="{width}" stroke-linecap="round"/>'


def wrap_line(value, max_chars):
    value = clean(value)
    if len(value) <= max_chars:
        return [value]
    if " " in value:
        lines = []
        current = ""
        for word in value.split(" "):
            next_line = f"{current} {word}".strip()
            if len(next_line) <= max_chars:
                current = next_line
            else:
                if current:
                    lines.append(current)
                current = word
        if current:
            lines.append(current)
        return lines
    return [value[index : index + max_chars] for index in range(0, len(value), max_chars)]


def paragraph(value, x, y, max_chars=44, size=22, fill=INK, weight=400, line_gap=30, max_lines=4):
    parts = []
    lines = wrap_line(value, max_chars)
    truncated = len(lines) > max_lines
    lines = lines[:max_lines]
    if truncated and lines:
        lines[-1] = shorten(lines[-1], max(2, max_chars))
        if not lines[-1].endswith("…"):
            lines[-1] = shorten(lines[-1] + "…", max(2, max_chars))
    for index, part in enumerate(lines):
        parts.append(text(part, x, y + index * line_gap, size, weight, fill))
    return "".join(parts)


def bullets(items, x, y, max_chars=42, size=22, fill=INK, line_gap=34, limit=6, accent=PRIMARY):
    parts = []
    cursor = y
    for item in (items or [])[:limit]:
        wrapped = wrap_line(item, max_chars)[:2]
        parts.append(rect(x, cursor - 17, 7, 7, accent, accent, rx=3, stroke_width=0))
        for line_index, part in enumerate(wrapped):
            parts.append(text(part, x + 24, cursor + line_index * line_gap, size, 400, fill))
        cursor += line_gap * max(1, len(wrapped)) + 10
    return "".join(parts)


def badge(value, x, y, fill=PRIMARY_SOFT, color=PRIMARY):
    width = min(max(120, len(clean(value)) * 14 + 34), 330)
    return rect(x, y, width, 34, fill, fill, rx=17, stroke_width=0) + text(value, x + 18, y + 23, 16, 700, color)


def footer():
    return text("Generated by AskOne · PPT Master SVG runner", 56, 682, 13, 500, MUTED)


def slide_heading(title_text, subtitle, accent=PRIMARY):
    return (
        paragraph(title_text, 58, 78, 34, 30, INK, 800, 34, 2)
        + paragraph(subtitle, 60, 142, 68, 17, MUTED, 500, 24, 2)
        + line(60, 174, 175, 174, accent, 7)
    )


def slide(title_text, body):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">'
        + rect(0, 0, W, H, BG, BG, rx=0, stroke_width=0)
        + body
        + footer()
        + "</svg>"
    )


def cover_slide():
    body = []
    body.append(rect(54, 56, 720, 548, CARD, BORDER, rx=20))
    body.append(badge("AskOne 深度分析", 88, 94))
    body.append(paragraph(title, 88, 172, 22, 39, INK, 800, 45, 3))
    body.append(paragraph("基于用户意图、会话上下文和已核验数据生成，突出适合演示的结论和证据。", 90, 312, 35, 21, MUTED, line_gap=31, max_lines=3))
    body.append(line(90, 392, 310, 392, PRIMARY, 8))
    body.append(bullets(request_lines[:4], 90, 432, 36, 19, INK, 30, 4, PRIMARY))
    body.append(rect(835, 88, 360, 468, "#0f172a", "#0f172a", rx=28, stroke_width=0))
    body.append(rect(875, 132, 280, 72, "#1d4ed8", "#1d4ed8", rx=18, stroke_width=0))
    body.append(text("presentation.deck", 909, 177, 25, 800, "#ffffff"))
    body.append(text("PPT Master", 907, 250, 46, 800, "#ffffff"))
    body.append(text("SVG -> Native PPTX", 910, 296, 22, 500, "#bfdbfe"))
    body.append(bullets(["结构化底稿", "可核验数据", "业务结论", "可下载 PPTX"], 900, 362, 18, 21, "#ffffff", 34, 4, "#60a5fa"))
    return slide(title, "".join(body))


def bullet_slide(title_text, subtitle, items, accent=PRIMARY):
    body = []
    body.append(slide_heading(title_text, subtitle, accent))
    body.append(rect(58, 196, 1164, 394, CARD, BORDER, rx=18))
    body.append(bullets(items, 100, 246, 52, 22, INK, 34, 7, accent))
    return slide(title_text, "".join(body))


def cards_slide(title_text, items):
    body = []
    body.append(slide_heading(title_text, "从会话上下文、数据证据和用户目标中提炼的业务判断。", PRIMARY))
    colors = [(PRIMARY, PRIMARY_SOFT), (GREEN, GREEN_SOFT), (AMBER, AMBER_SOFT), (VIOLET, VIOLET_SOFT)]
    cards = (items + [""] * 4)[:4]
    for idx, item in enumerate(cards):
        x = 72 + (idx % 2) * 582
        y = 184 + (idx // 2) * 190
        accent, soft = colors[idx % len(colors)]
        body.append(rect(x, y, 530, 142, CARD, BORDER, rx=18))
        body.append(rect(x + 24, y + 24, 58, 40, soft, soft, rx=12, stroke_width=0))
        body.append(text(f"{idx + 1:02d}", x + 39, y + 51, 19, 800, accent))
        body.append(paragraph(item or "待补充", x + 104, y + 47, 31, 20, INK, line_gap=29, max_lines=3))
    return slide(title_text, "".join(body))


def table_slide(title_text, table_rows):
    rows = table_rows[:8]
    col_count = min(max(len(row) for row in rows), 6)
    rows = [row[:col_count] + [""] * max(0, col_count - len(row[:col_count])) for row in rows]
    body = []
    body.append(slide_heading(title_text, "以下样例数据来自已核验查询结果，用于支撑本轮演示结论。", GREEN))
    table_x = 58
    table_y = 196
    table_w = 1164
    row_h = 46
    col_w = table_w / max(col_count, 1)
    body.append(rect(table_x, table_y, table_w, row_h * len(rows), CARD, BORDER, rx=16))
    for r_idx, row in enumerate(rows):
        y = table_y + r_idx * row_h
        fill = PRIMARY_SOFT if r_idx == 0 else CARD
        for c_idx, cell in enumerate(row):
            x = table_x + c_idx * col_w
            body.append(rect(round(x, 2), y, round(col_w, 2), row_h, fill, BORDER, rx=0))
            max_chars = max(8, int(col_w / 12))
            body.append(text(shorten(cell, max_chars), x + 13, y + 29, 13 if col_count >= 5 else 15, 700 if r_idx == 0 else 500, INK))
    return slide(title_text, "".join(body))


def chart_slide(candidate):
    categories = candidate.get("categories") or []
    values = candidate.get("values") or []
    if not categories or not values:
        return bullet_slide("关键指标可视化", "暂无可视化字段，展示关键数据摘录。", data_lines, GREEN)
    pairs = list(zip(categories, values))[:7]
    max_value = max(value for _, value in pairs)
    min_value = min(value for _, value in pairs)
    if max_value == min_value:
        max_value = min_value + 1
    body = []
    body.append(slide_heading("关键指标可视化", f"指标：{shorten(candidate.get('title') or '关键指标', 60)}", GREEN))
    body.append(rect(58, 196, 820, 410, CARD, BORDER, rx=18))
    body.append(line(118, 538, 820, 538, "#cbd5e1", 2))
    body.append(line(118, 226, 118, 538, "#cbd5e1", 2))
    bar_area_w = 660
    bar_w = min(58, max(26, bar_area_w / max(len(pairs), 1) * 0.56))
    gap = bar_area_w / max(len(pairs), 1)
    for idx, (category, value) in enumerate(pairs):
        ratio = (value - min_value) / (max_value - min_value)
        height = 78 + ratio * 220
        x = 150 + idx * gap
        y = 538 - height
        body.append(rect(round(x, 2), round(y, 2), round(bar_w, 2), round(height, 2), PRIMARY, PRIMARY, rx=8, stroke_width=0))
        body.append(text(shorten(f"{value:,.2f}", 12), x - 4, y - 12, 13, 700, PRIMARY))
        body.append(text(shorten(category, 10), x - 4, 568, 12, 500, MUTED))
    body.append(rect(914, 196, 306, 410, CARD, BORDER, rx=18))
    body.append(text("读图要点", 948, 246, 24, 800, PRIMARY))
    max_pair = max(pairs, key=lambda item: item[1])
    min_pair = min(pairs, key=lambda item: item[1])
    summary = [
        f"最高：{max_pair[0]} · {max_pair[1]:,.2f}",
        f"最低：{min_pair[0]} · {min_pair[1]:,.2f}",
    ]
    if len(pairs) >= 2:
        summary.append(f"首尾变化：{pairs[-1][1] - pairs[0][1]:+,.2f}")
    body.append(bullets(summary + conclusion_lines[:2], 950, 306, 18, 19, INK, 30, 5, PRIMARY))
    return slide("关键指标可视化", "".join(body))


IMAGE_EXT_BY_MIME = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/gif": ".gif",
    "image/svg+xml": ".svg",
    "image/webp": ".webp",
}


def artifact_image_kind(artifact):
    filename = str(artifact.get("filename") or artifact.get("name") or "").lower()
    mime = str(artifact.get("mimeType") or artifact.get("mime") or "").lower()
    ext = Path(filename).suffix.lower()
    if mime.startswith("image/"):
        return IMAGE_EXT_BY_MIME.get(mime, ext or ".png")
    if ext in [".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp"]:
        return ".jpg" if ext == ".jpeg" else ext
    return ""


def prepare_source_images(project_dir):
    prepared = []
    if not isinstance(source_artifacts, list):
        return prepared
    assets_dir = project_dir / "assets"
    for index, artifact in enumerate(source_artifacts[:12]):
        if not isinstance(artifact, dict):
            continue
        ext = artifact_image_kind(artifact)
        local_path = artifact.get("localPath") or artifact.get("path")
        if not ext or not local_path:
            continue
        source_path = Path(str(local_path))
        if not source_path.exists() or not source_path.is_file():
            continue
        assets_dir.mkdir(parents=True, exist_ok=True)
        base = (
            str(
                artifact.get("filename")
                or artifact.get("artifactId")
                or artifact.get("id")
                or f"image_{index + 1}"
            )
            .strip()
            .lower()
        )
        safe_base = re.sub(r"[^a-z0-9_.-]+", "_", base).strip("._")[:44] or f"image_{index + 1}"
        if not safe_base.endswith(ext):
            safe_base = safe_base + ext
        target_path = assets_dir / f"{index + 1:02d}_{safe_base}"
        shutil.copyfile(source_path, target_path)
        prepared.append(
            {
                "href": f"../assets/{target_path.name}",
                "label": shorten(artifact.get("filename") or artifact.get("artifactId") or target_path.name, 80),
                "caption": shorten(artifact.get("caption") or artifact.get("role") or "会话中的图表/图片产物", 100),
            }
        )
    return prepared


def image_artifact_slide(title_text, artifact):
    body = []
    body.append(slide_heading(title_text, "复用本轮会话中已生成或已登记的图表/图片产物。", GREEN))
    body.append(rect(76, 198, 1128, 392, CARD, BORDER, rx=18))
    body.append(
        f'<image x="96" y="218" width="1088" height="332" href="{attr(artifact.get("href"))}" preserveAspectRatio="xMidYMid meet"/>'
    )
    body.append(text(artifact.get("label") or "图表产物", 102, 574, 16, 700, INK))
    if artifact.get("caption"):
        body.append(paragraph(artifact.get("caption"), 102, 605, 68, 15, MUTED, 500, 21, 2))
    return slide(title_text, "".join(body))


def resolve_ppt_master_runner():
    candidates = [
        os.environ.get("ASKDATA_PPT_MASTER_RUNNER"),
        str(Path.cwd() / "vendor" / "ppt-master" / "skills" / "ppt-master" / "scripts" / "svg_to_pptx.py"),
        "/app/vendor/ppt-master/skills/ppt-master/scripts/svg_to_pptx.py",
    ]
    for candidate in candidates:
        if candidate and Path(candidate).exists():
            return Path(candidate)
    raise FileNotFoundError("PPT Master svg_to_pptx.py runner not found in bundled vendor paths")


project_dir = Path(output_dir) / "ppt-master-project"
prepared_image_artifacts = prepare_source_images(project_dir)

slides = [
    ("01_cover.svg", cover_slide()),
    ("02_context.svg", bullet_slide("意图上下文", "用户问题、会话上下文和交付目标。", request_lines, PRIMARY)),
    ("03_data_scope.svg", bullet_slide("数据来源与 SQL 口径", "可追溯表名、字段、SQL 或查询口径。", data_lines, GREEN)),
]

for index, artifact in enumerate(prepared_image_artifacts[:3]):
    slides.append(
        (
            f"{len(slides) + 1:02d}_source_artifact_{index + 1}.svg",
            image_artifact_slide("会话图表与图片" if index == 0 else f"会话图表与图片 {index + 1}", artifact),
        )
    )

if tables:
    for index, table in enumerate(tables[:2]):
        slides.append((f"{4 + index:02d}_query_sample.svg", table_slide("查询结果样例" if index == 0 else f"查询结果样例 {index + 1}", table)))
else:
    slides.append(("04_data_extract.svg", bullet_slide("关键数据摘录", "已核验数据中的核心要点。", data_lines, GREEN)))

slides.append((f"{len(slides) + 1:02d}_chart.svg", chart_slide(chart_candidates[0] if chart_candidates else {})))
slides.append((f"{len(slides) + 1:02d}_insights.svg", cards_slide("关键结论", conclusion_lines)))
slides.append((f"{len(slides) + 1:02d}_next_steps.svg", bullet_slide("输出结构与后续建议", "报告和演示共用的表达结构。", output_lines, PRIMARY)))

while len(slides) < 6:
    slides.append((f"{len(slides) + 1:02d}_appendix.svg", bullet_slide("补充说明", "底稿补充内容。", unique(all_lines, 6) or output_lines, PRIMARY)))

svg_output = project_dir / "svg_output"
svg_output.mkdir(parents=True, exist_ok=True)
(project_dir / "metadata.json").write_text(
    json.dumps({"name": title, "format": "ppt169", "source": "askone"}, ensure_ascii=False, indent=2),
    encoding="utf-8",
)
for filename, svg in slides:
    (svg_output / filename).write_text(svg, encoding="utf-8")

safe_name = re.sub(r"[^A-Za-z0-9_.-]+", "_", title).strip("_")[:48] or "askone_ppt"
output_path = Path(output_dir) / f"{safe_name}.pptx"
runner = resolve_ppt_master_runner()
cmd = [
    sys.executable,
    str(runner),
    str(project_dir),
    "-s",
    "output",
    "-f",
    "ppt169",
    "-o",
    str(output_path),
    "--no-compat",
    "--no-notes",
    "-a",
    "none",
    "-t",
    "none",
    "-q",
]
completed = subprocess.run(cmd, text=True, capture_output=True)
if completed.returncode != 0:
    raise RuntimeError(
        "PPT Master runner failed\n"
        + (completed.stdout or "")
        + ("\n" if completed.stdout and completed.stderr else "")
        + (completed.stderr or "")
    )
if not output_path.exists():
    raise RuntimeError("PPT Master runner finished without creating a PPTX artifact")

print(
    json.dumps(
        {
            "pptx": str(output_path),
            "slides": len(slides),
            "runner": "ppt-master-svg-runner",
            "runnerScript": str(runner),
        },
        ensure_ascii=False,
    )
)

from __future__ import annotations

from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_ALIGN_VERTICAL
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor
from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "docs" / "generated"
TMP_DIR = Path("/private/tmp/askone-design-doc")
DOCX_PATH = OUT_DIR / "AskOne企业智能问数平台系统设计说明.docx"

PAGE_WIDTH = 9360
BLUE = "2E74B5"
DARK_BLUE = "1F4D78"
INK = "0B2545"
MUTED = "5F6B7A"
FILL = "F2F4F7"
LIGHT_BLUE = "EAF3FF"
GREEN = "EAF7EA"
GOLD = "FFF4D6"


def font(size: int, bold: bool = False):
    candidates = [
        "/System/Library/Fonts/PingFang.ttc",
        "/System/Library/Fonts/STHeiti Light.ttc",
        "/Library/Fonts/Arial Unicode.ttf",
    ]
    for candidate in candidates:
        if Path(candidate).exists():
            return ImageFont.truetype(candidate, size=size, index=0)
    return ImageFont.load_default()


FONT_18 = font(18)
FONT_20 = font(20)
FONT_22_B = font(22, True)
FONT_26_B = font(26, True)


def set_cell_shading(cell, fill: str):
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tc_pr.append(shd)
    shd.set(qn("w:fill"), fill)


def set_cell_margins(cell, top=80, start=120, bottom=80, end=120):
    tc_pr = cell._tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in("w:tcMar")
    if tc_mar is None:
        tc_mar = OxmlElement("w:tcMar")
        tc_pr.append(tc_mar)
    for name, value in {
        "top": top,
        "start": start,
        "bottom": bottom,
        "end": end,
    }.items():
        node = tc_mar.find(qn(f"w:{name}"))
        if node is None:
            node = OxmlElement(f"w:{name}")
            tc_mar.append(node)
        node.set(qn("w:w"), str(value))
        node.set(qn("w:type"), "dxa")


def set_table_width(table, widths):
    tbl_pr = table._tbl.tblPr
    tbl_w = tbl_pr.find(qn("w:tblW"))
    if tbl_w is None:
        tbl_w = OxmlElement("w:tblW")
        tbl_pr.append(tbl_w)
    tbl_w.set(qn("w:w"), str(sum(widths)))
    tbl_w.set(qn("w:type"), "dxa")
    tbl_ind = tbl_pr.find(qn("w:tblInd"))
    if tbl_ind is None:
        tbl_ind = OxmlElement("w:tblInd")
        tbl_pr.append(tbl_ind)
    tbl_ind.set(qn("w:w"), "120")
    tbl_ind.set(qn("w:type"), "dxa")

    grid = table._tbl.tblGrid
    if grid is None:
        grid = OxmlElement("w:tblGrid")
        table._tbl.insert(0, grid)
    for child in list(grid):
        grid.remove(child)
    for width in widths:
        col = OxmlElement("w:gridCol")
        col.set(qn("w:w"), str(width))
        grid.append(col)

    for row in table.rows:
        for idx, cell in enumerate(row.cells):
            cell.width = Pt(widths[idx] / 20)
            tc_pr = cell._tc.get_or_add_tcPr()
            tc_w = tc_pr.find(qn("w:tcW"))
            if tc_w is None:
                tc_w = OxmlElement("w:tcW")
                tc_pr.append(tc_w)
            tc_w.set(qn("w:w"), str(widths[idx]))
            tc_w.set(qn("w:type"), "dxa")
            set_cell_margins(cell)
            cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER


def set_run_font(run, size=None, color=None, bold=None):
    run.font.name = "Calibri"
    if size:
        run.font.size = Pt(size)
    if color:
        run.font.color.rgb = RGBColor.from_string(color)
    if bold is not None:
        run.bold = bold
    r_pr = run._element.get_or_add_rPr()
    r_fonts = r_pr.rFonts
    if r_fonts is None:
        r_fonts = OxmlElement("w:rFonts")
        r_pr.append(r_fonts)
    r_fonts.set(qn("w:eastAsia"), "PingFang SC")


def style_doc(doc: Document):
    section = doc.sections[0]
    section.top_margin = Inches(1)
    section.bottom_margin = Inches(1)
    section.left_margin = Inches(1)
    section.right_margin = Inches(1)
    section.header_distance = Inches(0.492)
    section.footer_distance = Inches(0.492)

    styles = doc.styles
    normal = styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(11)
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.1
    normal._element.rPr.rFonts.set(qn("w:eastAsia"), "PingFang SC")

    for name, size, color, before, after in [
        ("Heading 1", 16, BLUE, 16, 8),
        ("Heading 2", 13, BLUE, 12, 6),
        ("Heading 3", 12, DARK_BLUE, 8, 4),
    ]:
        style = styles[name]
        style.font.name = "Calibri"
        style.font.size = Pt(size)
        style.font.color.rgb = RGBColor.from_string(color)
        style.font.bold = True
        style.paragraph_format.space_before = Pt(before)
        style.paragraph_format.space_after = Pt(after)
        style._element.rPr.rFonts.set(qn("w:eastAsia"), "PingFang SC")

    footer = section.footer.paragraphs[0]
    footer.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    run = footer.add_run("AskOne 企业智能问数平台系统设计说明")
    set_run_font(run, 9, MUTED)


def add_title(doc: Document):
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(4)
    run = p.add_run("AskOne 企业智能问数平台")
    set_run_font(run, 26, INK, True)
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(14)
    run = p.add_run("系统设计说明与企业级落地方案")
    set_run_font(run, 15, BLUE, True)
    p = doc.add_paragraph()
    run = p.add_run(
        "版本：2026-05-31  |  范围：智能问数、深度分析、运营看板、数据模型、容器管理、配置中心"
    )
    set_run_font(run, 10, MUTED)

    add_callout(
        doc,
        "文档定位",
        "这份说明面向产品、研发、实施和企业客户，解释 AskOne 为什么这样设计、各模块如何协同，以及如何支撑企业级的问数、分析、产物生成和治理闭环。",
        LIGHT_BLUE,
    )


def add_callout(doc: Document, title: str, body: str, fill: str = FILL):
    table = doc.add_table(rows=1, cols=1)
    table.style = "Table Grid"
    set_table_width(table, [PAGE_WIDTH])
    cell = table.cell(0, 0)
    set_cell_shading(cell, fill)
    p = cell.paragraphs[0]
    p.paragraph_format.space_after = Pt(3)
    r = p.add_run(title)
    set_run_font(r, 11, DARK_BLUE, True)
    p = cell.add_paragraph()
    p.paragraph_format.space_after = Pt(0)
    r = p.add_run(body)
    set_run_font(r, 10.5, INK)
    doc.add_paragraph()


def add_bullets(doc: Document, items):
    for item in items:
        p = doc.add_paragraph(style="List Bullet")
        p.paragraph_format.space_after = Pt(4)
        set_run_font(p.add_run(item), 10.5, INK)


def add_numbered(doc: Document, items):
    for item in items:
        p = doc.add_paragraph(style="List Number")
        p.paragraph_format.space_after = Pt(4)
        set_run_font(p.add_run(item), 10.5, INK)


def add_table(doc: Document, headers, rows, widths):
    table = doc.add_table(rows=1, cols=len(headers))
    table.style = "Table Grid"
    set_table_width(table, widths)
    for idx, header in enumerate(headers):
        cell = table.cell(0, idx)
        set_cell_shading(cell, FILL)
        r = cell.paragraphs[0].add_run(header)
        set_run_font(r, 10, DARK_BLUE, True)
    for row in rows:
        cells = table.add_row().cells
        for idx, value in enumerate(row):
            p = cells[idx].paragraphs[0]
            p.paragraph_format.space_after = Pt(0)
            r = p.add_run(str(value))
            set_run_font(r, 9.5, INK)
    set_table_width(table, widths)
    doc.add_paragraph()
    return table


def wrap_text(draw, text, width, fnt):
    words = list(text)
    lines, current = [], ""
    for word in words:
        trial = current + word
        if draw.textbbox((0, 0), trial, font=fnt)[2] <= width:
            current = trial
        else:
            if current:
                lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines


def draw_box(draw, xy, title, body, fill, outline="#A7BEDA"):
    x1, y1, x2, y2 = xy
    draw.rounded_rectangle(xy, radius=14, fill=fill, outline=outline, width=2)
    draw.text((x1 + 16, y1 + 14), title, font=FONT_22_B, fill="#0B2545")
    y = y1 + 50
    for line in wrap_text(draw, body, x2 - x1 - 32, FONT_18)[:4]:
        draw.text((x1 + 16, y), line, font=FONT_18, fill="#3E4A59")
        y += 24


def arrow(draw, start, end):
    draw.line([start, end], fill="#5078A6", width=3)
    x1, y1 = start
    x2, y2 = end
    if x2 >= x1:
        pts = [(x2, y2), (x2 - 12, y2 - 7), (x2 - 12, y2 + 7)]
    else:
        pts = [(x2, y2), (x2 + 12, y2 - 7), (x2 + 12, y2 + 7)]
    draw.polygon(pts, fill="#5078A6")


def make_architecture_diagram(path: Path):
    image = Image.new("RGB", (1500, 900), "#F7FAFD")
    draw = ImageDraw.Draw(image)
    draw.text((52, 32), "AskOne 企业智能问数平台整体架构", font=FONT_26_B, fill="#0B2545")
    boxes = {
        "ui": ((60, 120, 360, 260), "统一前端工作台", "运营看板、智能问数、数据模型、容器管理、配置中心", "#EAF3FF"),
        "web": ((470, 120, 800, 260), "Web/API 层", "Next.js、GraphQL、权限、审计、artifact 下载", "#FFFFFF"),
        "fast": ((910, 80, 1220, 210), "快速问数链路", "AI Service 生成 SQL、结果、图表、推荐问题", "#EAF7EA"),
        "deep": ((910, 250, 1220, 390), "深度分析链路", "Goose Runtime、MCP、Skill、文件产物", "#FFF4D6"),
        "mcp": ((470, 360, 800, 520), "AskOne MCP/工具包", "metadata、query、python、PPT、Excel、Word", "#FFFFFF"),
        "data": ((60, 420, 360, 580), "数据与语义模型", "Postgres/Trino/业务模型/SQL 样例/业务指令", "#FFFFFF"),
        "ops": ((910, 520, 1220, 680), "治理与运行态", "项目容器、资源策略、审计、权限、就绪检查", "#EAF3FF"),
        "store": ((470, 650, 800, 800), "持久化与向量检索", "Postgres 元数据、Qdrant 索引、artifact 文件", "#FFFFFF"),
    }
    for xy, title, body, fill in boxes.values():
        draw_box(draw, xy, title, body, fill)
    arrow(draw, (360, 190), (470, 190))
    arrow(draw, (800, 160), (910, 145))
    arrow(draw, (800, 230), (910, 315))
    arrow(draw, (635, 260), (635, 360))
    arrow(draw, (360, 500), (470, 450))
    arrow(draw, (635, 520), (635, 650))
    arrow(draw, (1065, 390), (1065, 520))
    arrow(draw, (910, 600), (800, 720))
    image.save(path)


def make_flow_diagram(path: Path):
    image = Image.new("RGB", (1500, 760), "#F7FAFD")
    draw = ImageDraw.Draw(image)
    draw.text((52, 32), "Ask 与深度分析主链路", font=FONT_26_B, fill="#0B2545")
    steps = [
        ("用户问题", "自然语言、表名、字段、附件或产物诉求"),
        ("意图路由", "区分快速问数、深度分析、产物、能力问答"),
        ("元数据对齐", "模型/字段/业务术语/SQL 样例校验"),
        ("执行与生成", "SQL 查询、Python 计算、PPT/Word/Excel 产物"),
        ("结果渲染", "表格、SQL、图表、文件卡片、审计折叠区"),
        ("沉淀复用", "固定看板、保存 SQL 样例、artifact 下载"),
    ]
    x = 50
    y = 130
    box_w = 210
    for idx, (title, body) in enumerate(steps):
        draw_box(draw, (x, y, x + box_w, y + 150), title, body, "#FFFFFF")
        if idx < len(steps) - 1:
            arrow(draw, (x + box_w, y + 75), (x + box_w + 40, y + 75))
        x += box_w + 45
    draw_box(
        draw,
        (130, 420, 640, 610),
        "快速问数 Ask",
        "追求低延迟、可解释、可保存；失败时给出明确缺口，不做假兜底。",
        "#EAF7EA",
    )
    draw_box(
        draw,
        (860, 420, 1370, 610),
        "深度分析 Ask+",
        "支持多轮、项目容器、MCP/Skill、附件、Word/PPT/Excel、机器学习与图表产物。",
        "#FFF4D6",
    )
    image.save(path)


def add_image(doc, path: Path, caption: str, width=6.25):
    if not path.exists():
        return
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.add_run().add_picture(str(path), width=Inches(width))
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r = p.add_run(caption)
    set_run_font(r, 9, MUTED)


def add_content(doc: Document, arch: Path, flow: Path):
    doc.add_heading("1. 执行摘要", level=1)
    add_callout(
        doc,
        "一句话概括",
        "AskOne 是一个把语义建模、自然语言问数、深度分析、运行容器、MCP/Skill 工具和运营看板收敛在一起的企业智能数据应用平台。",
        GREEN,
    )
    add_bullets(
        doc,
        [
            "对普通业务用户：用快速问数直接拿到 SQL、数据、图表和可保存卡片。",
            "对分析师和高级用户：用深度分析进行多轮推理、文件处理、PPT/Word/Excel 产物生成和 Python/机器学习分析。",
            "对企业管理员：通过配置中心、容器管理、权限、审计和工具策略，控制模型、能力、资源与风险。",
            "对实施交付：系统提供 smoke 测试、生产就绪检查、MCP 工具闭环和可观测运行证据，便于上线验收。",
        ],
    )

    doc.add_heading("2. 整体架构", level=1)
    add_image(doc, arch, "图 1：AskOne 整体架构图")
    add_table(
        doc,
        ["层级", "核心组件", "职责", "企业级价值"],
        [
            ["体验层", "统一工作台、左侧会话树、顶部模块导航", "承载 Ask、深度分析、看板、模型、容器和配置中心", "降低学习成本，让系统像一个产品而不是多个工具拼接"],
            ["应用层", "Next.js Web、GraphQL/API、权限与审计", "会话、问数、看板、配置、artifact 下载、执行记录", "统一权限边界和审计证据"],
            ["智能层", "AI Service、Goose Runtime、AskOne MCP Server", "SQL 生成、深度分析、多轮上下文、工具调用、产物生成", "用不同链路匹配不同复杂度，避免一个模型承担所有职责"],
            ["数据层", "Postgres、Qdrant、Core API、Trino/数据源", "元数据、向量检索、SQL 执行、语义模型、业务术语", "保证可追溯、可治理、可扩展"],
            ["运维层", "Goose Manager、容器策略、readiness smoke", "项目级 runtime、资源限制、生命周期、健康检查", "支撑多会话并发与上线验收"],
        ],
        [1250, 2050, 3300, 2760],
    )

    doc.add_heading("3. 核心链路设计", level=1)
    add_image(doc, flow, "图 2：Ask 与深度分析主链路")
    doc.add_heading("3.1 快速问数 Ask", level=2)
    add_bullets(
        doc,
        [
            "定位：低延迟、强约束、可解释的数据查询链路，适合查看数据、排行、趋势、聚合和报表卡片沉淀。",
            "输入：用户自然语言、当前项目、历史上下文、业务指令、问题与 SQL 样例、项目级 Ask Core 配置。",
            "处理：AI Service 负责识别意图并生成候选 SQL，Web 层负责轮询任务、预览数据、生成文本回答和图表。",
            "输出：回答、SQL、结果表格、图表、推荐问题、执行准备步骤与可折叠审计信息。",
            "保护：答不出来时明确说明缺口并建议切换深度分析，不为了兜底硬拼无关表格。",
        ],
    )
    doc.add_heading("3.2 深度分析 Ask+", level=2)
    add_bullets(
        doc,
        [
            "定位：多轮分析与文件产物链路，适合复杂问题、跨表分析、附件理解、Python 计算、机器学习、图表、Word、Excel 和 PPT。",
            "运行态：按项目复用 Goose Runtime，避免每个会话重复拉起容器；默认资源策略提升到 8GB，兼顾并发和复杂查询稳定性。",
            "工具闭环：项目 MCP 暴露 metadata、business_terms、sql_examples、query、python 和 presentation.deck；Skill 约束意图路由、元数据对齐、SQL 安全和产物登记。",
            "产物闭环：文件必须登记为 artifact，通过 `/api/artifacts/[id]` 下载，避免把 `/tmp/...` 这种容器路径暴露给客户。",
            "渲染保护：产物型任务以文件卡片和结论为中心，不强行展示 SQL/结果/图表标签页；数据型任务则展示可核验表格和图表。",
        ],
    )

    doc.add_heading("4. 模块设计", level=1)
    add_table(
        doc,
        ["模块", "用户目标", "关键能力", "设计要点"],
        [
            ["运营看板", "沉淀常用指标和图表", "多看板、卡片复制/移动、缓存策略、标题编辑", "用户拥有自己的默认看板，也可新增看板；卡片可以跨看板复用"],
            ["智能问数", "用中文探索业务数据", "快速问数、深度分析、会话历史、推荐入口", "页面风格统一，Ask 和 Ask+ 表面体验接近但能力边界清晰"],
            ["数据模型", "管理语义层和字段口径", "模型、字段、关系、计算字段、数据源结构影响", "所有问数都应以模型和字段为可信边界"],
            ["容器管理", "查看深度分析 runtime 状态", "项目维度容器、资源、安全基线、运行策略", "让运行态对管理员透明，便于排障和成本治理"],
            ["配置中心", "统一管理平台能力", "成员、权限、MCP、工具策略、LLM、问数配置", "把企业治理项收敛到配置中心，而不是散落在代码和环境变量中"],
        ],
        [1350, 1900, 2700, 3410],
    )

    doc.add_heading("5. MCP、Skill 与工具包机制", level=1)
    add_bullets(
        doc,
        [
            "MCP 是工具入口：metadata 负责读模型，query 负责只读查询，python 负责计算和文件，presentation.deck 负责高质量 PPT。",
            "Skill 是行为约束：意图路由、元数据对齐、SQL 作者、数据分析、数据采样、产物生成分别约束不同场景。",
            "薄路由负责 UI 与产物渲染保护：先判断 data、analysis、artifact、capability，再决定是否显示 SQL/结果/图表，避免高级产物任务出现无意义组件。",
            "工具策略按项目生效：工具是否启用、风险级别、超时、artifact 大小、确认策略和 provider 都可治理。",
        ],
    )
    add_table(
        doc,
        ["工具/Skill", "用途", "风险控制"],
        [
            ["askdata.metadata", "读取项目模型、字段、业务口径", "只读，低风险"],
            ["askdata.query", "执行受控只读 SQL 查询", "只读、项目上下文、权限校验"],
            ["askdata.python", "统计计算、机器学习、图表、Excel/Word 文件产物", "沙箱、artifact 登记、大小限制"],
            ["presentation.deck", "生成高质量 PPTX", "provider 化、产物登记、超时配置"],
            ["askone-artifact-producer", "约束文件产物必须真实生成并可下载", "禁止口头假完成和容器路径泄漏"],
        ],
        [2100, 3800, 3460],
    )

    doc.add_heading("6. UI 与交互设计", level=1)
    add_bullets(
        doc,
        [
            "统一模块导航：运营看板、智能问数、数据模型、容器管理、配置中心保持同一视觉语言和页面密度。",
            "统一会话范式：快速问数和深度分析都采用左侧历史、顶部标题与状态、底部输入框的聊天式工作台。",
            "信息分层：客户常用内容放在主视图，系统 ID、trace、runtime 等技术信息进入可折叠执行过程和审计区域。",
            "克制但不单调：浅色背景、蓝色重点、卡片阴影和统一间距提升企业感，同时避免过度装饰。",
        ],
    )
    screenshots = [
        ("ask-home.png", "图 3：智能问数首页与推荐起点"),
        ("ask-plus.png", "图 4：深度分析会话入口与统一 + 能力入口"),
        ("dashboard.png", "图 5：运营看板与可复用图表卡片"),
        ("containers.png", "图 6：容器管理与运行资源视图"),
        ("settings.png", "图 7：配置中心与系统治理入口"),
    ]
    for filename, caption in screenshots:
        add_image(doc, TMP_DIR / filename, caption, 6.25)

    doc.add_heading("7. 典型案例", level=1)
    add_table(
        doc,
        ["案例", "用户问题", "系统路径", "预期产出"],
        [
            ["查看数据", "查看 askdata_pg.stock_demo.daily_prices 前 10 条数据", "Ask 生成 SQL 并预览数据", "结果表格、SQL、可下载 CSV/Excel、可固定看板"],
            ["趋势图", "daily_prices 做一个折线图", "Ask 查询数据后生成 Vega 图表", "折线图、图表调整、固定看板"],
            ["深度报告", "根据会话内容和数据生成 Word 与 PPT", "Ask+ 读取历史、调用 MCP 查询、生成 artifact", "一份 DOCX、一份 PPTX、执行证据与下载卡片"],
            ["运营沉淀", "把图表固定到看板并复制到另一个看板", "Dashboard Service 校验归属并复制/移动卡片", "个人看板卡片复用，支持后续缓存刷新"],
        ],
        [1300, 2600, 2700, 2760],
    )

    doc.add_heading("8. 企业级特性", level=1)
    add_bullets(
        doc,
        [
            "可治理：角色权限、功能模块权限、项目 MCP 工具白名单、外部 MCP 凭据状态和工具风险等级。",
            "可观测：执行审计、trace、runtime 资源、工具调用次数、artifact 记录和 readiness smoke。",
            "可扩展：MCP server、runtime tool provider、Skill、LLM profile 与数据源配置均可扩展。",
            "可复用：SQL 样例、业务指令、语义模型、看板卡片、artifact 文件和会话上下文都能沉淀为资产。",
            "可上线：容器健康检查、Ask 主链路 smoke、Ask+ enterprise smoke、权限 smoke 和 runtime lifecycle 验证构成生产就绪门禁。",
        ],
    )

    doc.add_heading("9. 生产部署与验收建议", level=1)
    add_table(
        doc,
        ["验收项", "检查方法", "通过标准"],
        [
            ["服务健康", "docker compose ps 与 /health", "web、core-api、metadata、goose、goose-manager、mcp 均健康"],
            ["Ask 主链路", "yarn smoke:ask", "可生成 SQL、预览数据并返回可解释结果"],
            ["Ask+ 企业链路", "yarn smoke:ask-plus-enterprise", "可创建会话、启动 runtime、调用 MCP/工具并登记产物"],
            ["权限边界", "yarn smoke:permissions", "非管理员只能访问授权项目和模块"],
            ["Runtime 生命周期", "production-readiness-check.sh", "项目 runtime 可创建、健康、停止并回收"],
        ],
        [1800, 3200, 4360],
    )

    doc.add_heading("10. 后续优化路线", level=1)
    add_numbered(
        doc,
        [
            "加强快速问数的显式表名识别：当用户给出物理表名或模型名时，优先做模型别名归一化，再进入 AI Service。",
            "完善多产物一致性：Word、PPT、Excel 同一轮任务应共享统一数据摘要、关键结论和 artifact manifest，避免不同文件引用的上下文不一致。",
            "继续压实 UI 细节：统一空状态、浮窗、执行过程、固定看板入口和技术信息收纳策略。",
            "扩展企业配置：按项目配置 tool policy、LLM profile、runtime 规格、缓存刷新策略和外部 MCP 凭据。",
            "建立回归矩阵：Ask 基础问数、Ask+ MCP/Skill/工具包、PPT/Word/Excel、并发 runtime、权限和下载链路每次发版自动验证。",
        ],
    )

    add_callout(
        doc,
        "核心优势",
        "AskOne 的优势不是单点问答能力，而是把语义模型、受控查询、多轮分析、工具产物、运营看板、权限审计和容器运行态组织成一条可交付、可验证、可治理的企业级闭环。",
        LIGHT_BLUE,
    )


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    arch = OUT_DIR / "askone_architecture.png"
    flow = OUT_DIR / "askone_flow.png"
    make_architecture_diagram(arch)
    make_flow_diagram(flow)

    doc = Document()
    style_doc(doc)
    add_title(doc)
    add_content(doc, arch, flow)
    doc.save(DOCX_PATH)
    print(DOCX_PATH)


if __name__ == "__main__":
    main()

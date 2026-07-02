from __future__ import annotations

from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.table import WD_ALIGN_VERTICAL, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor


OUT = Path("docs/AskOne_智能问数体系设计说明.docx")

BLUE = "2E74B5"
DARK_BLUE = "1F4D78"
INK = "0B2545"
MUTED = "5B6673"
LIGHT_GRAY = "F2F4F7"
CALLOUT = "F4F6F9"
WHITE = "FFFFFF"


def set_cell_shading(cell, fill: str) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    shd = tc_pr.find(qn("w:shd"))
    if shd is None:
        shd = OxmlElement("w:shd")
        tc_pr.append(shd)
    shd.set(qn("w:fill"), fill)


def set_cell_border(cell, color: str = "D9DEE7", size: str = "6") -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    tc_borders = tc_pr.first_child_found_in("w:tcBorders")
    if tc_borders is None:
        tc_borders = OxmlElement("w:tcBorders")
        tc_pr.append(tc_borders)
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        tag = f"w:{edge}"
        element = tc_borders.find(qn(tag))
        if element is None:
            element = OxmlElement(tag)
            tc_borders.append(element)
        element.set(qn("w:val"), "single")
        element.set(qn("w:sz"), size)
        element.set(qn("w:space"), "0")
        element.set(qn("w:color"), color)


def set_cell_margins(cell, top=80, start=120, bottom=80, end=120) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    tc_mar = tc_pr.first_child_found_in("w:tcMar")
    if tc_mar is None:
        tc_mar = OxmlElement("w:tcMar")
        tc_pr.append(tc_mar)
    for m, v in (("top", top), ("start", start), ("bottom", bottom), ("end", end)):
        node = tc_mar.find(qn(f"w:{m}"))
        if node is None:
            node = OxmlElement(f"w:{m}")
            tc_mar.append(node)
        node.set(qn("w:w"), str(v))
        node.set(qn("w:type"), "dxa")


def set_table_width(table, width_dxa=9360, indent_dxa=120) -> None:
    tbl = table._tbl
    tbl_pr = tbl.tblPr
    tbl_w = tbl_pr.find(qn("w:tblW"))
    if tbl_w is None:
        tbl_w = OxmlElement("w:tblW")
        tbl_pr.append(tbl_w)
    tbl_w.set(qn("w:w"), str(width_dxa))
    tbl_w.set(qn("w:type"), "dxa")
    tbl_ind = tbl_pr.find(qn("w:tblInd"))
    if tbl_ind is None:
        tbl_ind = OxmlElement("w:tblInd")
        tbl_pr.append(tbl_ind)
    tbl_ind.set(qn("w:w"), str(indent_dxa))
    tbl_ind.set(qn("w:type"), "dxa")
    table.alignment = WD_TABLE_ALIGNMENT.LEFT


def set_fixed_cell_width(cell, width_dxa: int) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    tc_w = tc_pr.find(qn("w:tcW"))
    if tc_w is None:
        tc_w = OxmlElement("w:tcW")
        tc_pr.append(tc_w)
    tc_w.set(qn("w:w"), str(width_dxa))
    tc_w.set(qn("w:type"), "dxa")


def set_east_asia_font(run, font_name: str = "Microsoft YaHei") -> None:
    run.font.name = "Calibri"
    run._element.rPr.rFonts.set(qn("w:eastAsia"), font_name)


def configure_styles(doc: Document) -> None:
    styles = doc.styles
    normal = styles["Normal"]
    normal.font.name = "Calibri"
    normal._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
    normal.font.size = Pt(11)
    normal.font.color.rgb = RGBColor.from_string("1F2937")
    normal.paragraph_format.space_before = Pt(0)
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.10

    for name, size, color, before, after in [
        ("Heading 1", 16, BLUE, 16, 8),
        ("Heading 2", 13, BLUE, 12, 6),
        ("Heading 3", 12, DARK_BLUE, 8, 4),
    ]:
        style = styles[name]
        style.font.name = "Calibri"
        style._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
        style.font.size = Pt(size)
        style.font.bold = True
        style.font.color.rgb = RGBColor.from_string(color)
        style.paragraph_format.space_before = Pt(before)
        style.paragraph_format.space_after = Pt(after)
        style.paragraph_format.line_spacing = 1.10

    for name in ("List Bullet", "List Number"):
        style = styles[name]
        style.font.name = "Calibri"
        style._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
        style.font.size = Pt(11)
        style.paragraph_format.left_indent = Inches(0.5)
        style.paragraph_format.first_line_indent = Inches(-0.25)
        style.paragraph_format.space_after = Pt(8)
        style.paragraph_format.line_spacing = 1.167


def add_run(paragraph, text: str, bold=False, color: str | None = None, size: int | None = None):
    run = paragraph.add_run(text)
    set_east_asia_font(run)
    run.bold = bold
    if color:
        run.font.color.rgb = RGBColor.from_string(color)
    if size:
        run.font.size = Pt(size)
    return run


def add_para(doc, text: str = "", style: str | None = None, bold_prefix: str | None = None):
    p = doc.add_paragraph(style=style)
    if bold_prefix and text.startswith(bold_prefix):
        add_run(p, bold_prefix, bold=True)
        add_run(p, text[len(bold_prefix):])
    else:
        add_run(p, text)
    return p


def add_bullets(doc, items: list[str]) -> None:
    for item in items:
        add_para(doc, item, style="List Bullet")


def add_numbered(doc, items: list[str]) -> None:
    for item in items:
        add_para(doc, item, style="List Number")


def add_callout(doc, title: str, body: str, tone: str = CALLOUT) -> None:
    table = doc.add_table(rows=1, cols=1)
    set_table_width(table)
    cell = table.cell(0, 0)
    set_cell_shading(cell, tone)
    set_cell_border(cell, "D9DEE7", "6")
    set_cell_margins(cell, top=120, bottom=120, start=160, end=160)
    p = cell.paragraphs[0]
    p.paragraph_format.space_after = Pt(4)
    add_run(p, title, bold=True, color=INK)
    p2 = cell.add_paragraph()
    p2.paragraph_format.space_after = Pt(0)
    add_run(p2, body, color="334155")
    doc.add_paragraph()


def add_table(doc, headers: list[str], rows: list[list[str]], widths: list[int] | None = None) -> None:
    table = doc.add_table(rows=1, cols=len(headers))
    table.style = "Table Grid"
    set_table_width(table)
    hdr = table.rows[0].cells
    for i, text in enumerate(headers):
        set_cell_shading(hdr[i], LIGHT_GRAY)
        set_cell_border(hdr[i])
        set_cell_margins(hdr[i])
        hdr[i].vertical_alignment = WD_ALIGN_VERTICAL.CENTER
        p = hdr[i].paragraphs[0]
        p.paragraph_format.space_after = Pt(0)
        add_run(p, text, bold=True, color=INK)
        if widths:
            set_fixed_cell_width(hdr[i], widths[i])
    for row in rows:
        cells = table.add_row().cells
        for i, text in enumerate(row):
            set_cell_border(cells[i])
            set_cell_margins(cells[i])
            cells[i].vertical_alignment = WD_ALIGN_VERTICAL.TOP
            p = cells[i].paragraphs[0]
            p.paragraph_format.space_after = Pt(0)
            add_run(p, text)
            if widths:
                set_fixed_cell_width(cells[i], widths[i])
    doc.add_paragraph()


def add_header_footer(doc: Document) -> None:
    section = doc.sections[0]
    header = section.header
    p = header.paragraphs[0]
    p.alignment = WD_ALIGN_PARAGRAPH.LEFT
    p.paragraph_format.space_after = Pt(0)
    add_run(p, "AskOne 智能问数体系设计说明", color=MUTED, size=9)
    footer = section.footer
    fp = footer.paragraphs[0]
    fp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    fp.paragraph_format.space_after = Pt(0)
    add_run(fp, "内部设计稿 · 2026-05-25", color=MUTED, size=9)


def build_doc() -> None:
    doc = Document()
    section = doc.sections[0]
    section.page_width = Inches(8.5)
    section.page_height = Inches(11)
    section.top_margin = Inches(1)
    section.right_margin = Inches(1)
    section.bottom_margin = Inches(1)
    section.left_margin = Inches(1)
    section.header_distance = Inches(0.492)
    section.footer_distance = Inches(0.492)
    configure_styles(doc)
    add_header_footer(doc)

    title = doc.add_paragraph()
    title.paragraph_format.space_before = Pt(0)
    title.paragraph_format.space_after = Pt(3)
    add_run(title, "AskOne 智能问数体系设计说明", bold=True, color=INK, size=24)
    subtitle = doc.add_paragraph()
    subtitle.paragraph_format.space_after = Pt(12)
    add_run(subtitle, "从快速问数到分析助手：面向企业用户的数据分析入口", color=MUTED, size=12)

    meta = doc.add_table(rows=3, cols=2)
    set_table_width(meta)
    for row in meta.rows:
        for cell in row.cells:
            set_cell_border(cell)
            set_cell_margins(cell)
    meta.cell(0, 0).text = "版本"
    meta.cell(0, 1).text = "V0.1"
    meta.cell(1, 0).text = "状态"
    meta.cell(1, 1).text = "实施前说明稿"
    meta.cell(2, 0).text = "适用范围"
    meta.cell(2, 1).text = "AskOne 问数工作台、快速问数、分析助手、配置中心、MCP/工具、Goose Runtime"
    for row in meta.rows:
        for i, cell in enumerate(row.cells):
            cell.paragraphs[0].runs[0].font.name = "Calibri"
            cell.paragraphs[0].runs[0]._element.rPr.rFonts.set(qn("w:eastAsia"), "Microsoft YaHei")
            if i == 0:
                set_cell_shading(cell, LIGHT_GRAY)
                cell.paragraphs[0].runs[0].bold = True
    doc.add_paragraph()

    add_callout(
        doc,
        "核心判断",
        "AskOne 的目标不是把大模型 token 拉到最大，而是把企业问数拆成可治理的链路：先判断问题类型，再检索语义，再选择必要工具，最后把答案、SQL、图表、产物和执行记录沉淀下来。",
    )

    doc.add_heading("1. 一句话定义", level=1)
    add_para(
        doc,
        "AskOne 智能问数是企业数据分析平台的统一交互层。它让业务用户用自然语言完成查数、解释、图表、报表卡片、看板草稿和分析报告，同时让数据团队能治理语义、权限、工具、模型、会话和运行资源。",
    )
    add_para(
        doc,
        "它不是一个单纯聊天窗口，也不是把 BI 页面套上大模型。它更像一个有工作流、有知识库、有工具、有审计记录的数据分析工作台。",
    )

    doc.add_heading("2. 用户视角：一个入口，两种模式", level=1)
    add_para(
        doc,
        "产品上建议统一为一个“问数工作台”，而不是让用户面对历史上的 Ask 和 Ask+ 两个割裂入口。用户只需要选择当前工作方式：快速问数或分析助手。",
    )
    add_table(
        doc,
        ["模式", "适合场景", "核心输出", "关键要求"],
        [
            [
                "快速问数",
                "查一个指标、看趋势、做排行、生成一张可保存的报表卡片。",
                "结论、图表、数据表、SQL、口径说明、推荐追问。",
                "低延迟、稳定、可解释、可保存。",
            ],
            [
                "分析助手",
                "多轮分析、复杂归因、生成看板草稿、生成 Word/Excel/PPT/图片等产物。",
                "分析计划、工具调用、中间结论、多个图表、文件产物、执行记录。",
                "会话连续、工具可控、产物可下载、过程可审计。",
            ],
        ],
        widths=[1800, 3000, 2500, 2060],
    )
    add_para(
        doc,
        "当快速问数达不到要求时，用户可以把当前会话升级为分析助手。升级不是重新开聊，而是带着当前问题、历史追问、已生成 SQL、图表、错误、语义命中和用户反馈继续执行。",
    )

    doc.add_heading("3. 为什么不能只把 token 调大", level=1)
    add_para(
        doc,
        "当前 Ask+ 的核心问题不是输出 token 设置太小，而是模型上下文窗口被系统提示词、工具 schema、MCP 说明和历史消息提前吃满。把 max_tokens 设置成 4000000 不会扩大模型真实窗口，反而可能让接口报错更早、更难定位。",
    )
    add_callout(
        doc,
        "专业做法",
        "把 Ask+ 改成小步路由：第一步只判断是否需要查数；第二步只挂 metadata/query 等必要工具；第三步根据结果再决定是否挂文件、报表、PPT、图片等产物工具。工具不是一次性全部塞给模型。",
        tone="EAF2FB",
    )

    doc.add_heading("4. 体系架构", level=1)
    add_para(doc, "AskOne 可以分成七层，每一层有清晰边界，避免把聊天、BI、Agent、配置中心和容器管理混成一个不可维护的大页面。")
    add_table(
        doc,
        ["层级", "职责", "关键对象", "企业级要求"],
        [
            ["前端工作台", "统一用户入口和结果展示。", "会话、消息、图表、表格、SQL、下载入口。", "页面一致、状态清楚、错误可理解。"],
            ["会话与执行层", "记录每次问数和分析执行。", "conversation、message、execution、artifact。", "可追踪、可恢复、可评测。"],
            ["语义知识层", "把业务口径变成可检索资产。", "数据模型、指标、字段解释、SQL Pair、业务指令。", "版本化、发布态、权限边界。"],
            ["模型路由层", "选择合适的大模型和提示词。", "项目模型绑定、Prompt 版本、路由策略。", "可灰度、可回滚、可评测。"],
            ["工具/MCP 层", "把 metadata、query、文件生成等能力提供给模型。", "系统 MCP、外部 MCP、工具策略、secretRef。", "注册、授权、限流、审计。"],
            ["运行时层", "承载分析助手的执行环境。", "Goose Runtime、容器、session、工作目录。", "隔离、回收、资源限额。"],
            ["产物与审计层", "沉淀文件、日志和执行过程。", "下载文件、工具日志、trace、错误码。", "可下载、可审计、可归档。"],
        ],
        widths=[1600, 2500, 2600, 2660],
    )

    doc.add_heading("5. 语义从哪里来", level=1)
    add_para(
        doc,
        "业务语义不应该只从原始数据库字段名猜出来。字段名可以提供事实线索，但企业问数需要以已发布的数据模型、指标口径、字段解释、SQL Pair 和业务指令为准。",
    )
    add_bullets(
        doc,
        [
            "原库 schema：用于发现表字段、同步元数据、校验 SQL 和提供兜底信息。",
            "数据模型：属于知识库，是面向业务的模型、字段、关系、口径和可用范围。",
            "SQL Pair：把成功问题和可信 SQL 沉淀为示例，提升同类问题的稳定性。",
            "业务指令：约束默认时间、指标口径、禁用字段、行业解释和回答风格。",
        ]
    )
    add_para(doc, "因此，“数据模型”不是大模型。大模型是推理与生成能力，数据模型是企业知识资产。")

    doc.add_heading("6. Ask+ 小步路由设计", level=1)
    add_para(doc, "下一步 Ask+ 应该从“一次性把全部工具给模型”改为“按任务阶段逐步开放工具”。")
    add_numbered(
        doc,
        [
            "意图判断：不挂或少挂工具，只判断是闲聊、概念解释、查数、报表、文件产物还是运维请求。",
            "语义检索：如果需要查数，只开放 metadata 工具，拿到当前项目可用模型、字段和业务语义。",
            "SQL 执行：只开放 query 工具，生成只读 SQL，并根据错误最多修正一次。",
            "产物生成：只有用户需要报告、Excel、PPT、图片或看板草稿时，才开放对应工具。",
            "总结沉淀：把结论、SQL、图表、产物、工具日志和错误记录写回 AskOne 执行记录。",
        ]
    )
    add_table(
        doc,
        ["阶段", "允许工具", "上下文内容", "为什么这样做"],
        [
            ["Router", "无工具或极少工具", "用户问题、项目、少量历史摘要。", "避免工具 schema 占满窗口。"],
            ["Metadata", "metadata", "项目语义、命中的模型字段。", "让模型先理解可用数据。"],
            ["Query", "query", "必要模型、字段、SQL 约束。", "只让模型专注生成和修正 SQL。"],
            ["Artifact", "文件/图表/看板工具", "已验证结果和用户目标。", "工具按需加载，降低失败面。"],
        ],
        widths=[1600, 1900, 2900, 2960],
    )

    doc.add_heading("7. Goose 原生多 session 怎么补齐", level=1)
    add_para(
        doc,
        "目前 AskOne 更接近一个 Goose-like 网关：AskOne 自己记录业务会话，网关承接工具调用和运行过程，但还没有把 AskOne 会话正式映射到 Goose 原生 session。",
    )
    add_para(
        doc,
        "正式补齐后，AskOne 应该保留自己的业务会话、权限、审计和前端展示，同时把每个分析助手会话映射为 Goose 原生 session。容器可以按用户/项目复用，但 session 必须按 AskOne conversation 隔离。",
    )
    add_table(
        doc,
        ["对象", "归属", "建议策略"],
        [
            ["AskOne conversation", "AskOne 业务层", "用户看到的会话、历史、消息和产物主记录。"],
            ["Goose session", "Goose 运行层", "与 AskOne conversation 一一映射，承载模型侧多轮状态。"],
            ["Runtime container", "运行资源层", "按用户+项目或项目池复用，空闲自动回收。"],
            ["Artifact store", "持久化层", "保存下载文件、图表、报告、工具日志和中间结果。"],
        ],
        widths=[2200, 2200, 4960],
    )

    doc.add_heading("8. 配置中心与项目边界", level=1)
    add_para(
        doc,
        "当前没有独立租户概念，项目就是租户边界。配置中心不应继续像杂货间一样堆功能，而应按系统级和项目级治理对象组织。",
    )
    add_bullets(
        doc,
        [
            "系统级：平台健康、全局模型供应商、系统 MCP、默认策略、工具版本、运行时镜像、审计策略。",
            "项目级：数据源、知识库、数据模型、SQL Pair、业务指令、项目大模型绑定、项目 MCP、项目 Runtime 策略。",
            "问数工作台只展示当前项目状态和跳转入口，不承载大面积配置表单。",
        ]
    )

    doc.add_heading("9. 企业级能力清单", level=1)
    add_table(
        doc,
        ["能力域", "必须具备", "第一阶段做到什么程度"],
        [
            ["稳定性", "超时、重试、错误分类、降级、队列、限流。", "Ask+ 网关错误可诊断，工具失败可重试，执行记录完整。"],
            ["安全", "项目隔离、RBAC、MCP token、密钥不暴露给模型。", "项目级工具授权，内部 MCP token 校验，secretRef 管理。"],
            ["治理", "模型、Prompt、工具、SQL Pair、业务指令版本化。", "配置中心能看到版本、启停、适用项目和执行记录。"],
            ["可观测", "trace、工具日志、latency、错误码、产物记录。", "快速问数到分析助手全链路可查看。"],
            ["资源管理", "容器池、空闲回收、工作目录、产物持久化。", "切换项目回收空闲容器，新容器按项目注入最小上下文。"],
            ["评测", "黄金问题集、SQL 成功率、口径一致性、人工反馈。", "先沉淀验收问题和失败样本，用于回归。"],
        ],
        widths=[1500, 4200, 3660],
    )

    doc.add_heading("10. 可测试验收流", level=1)
    add_para(doc, "最小可试用版本不追求一次做完所有企业能力，而要先跑通一条完整业务链路。")
    add_numbered(
        doc,
        [
            "业务用户进入问数工作台，默认使用快速问数。",
            "输入一个业务问题，系统检索数据模型和 SQL Pair，生成 SQL、图表和结论。",
            "用户发现问题需要更深入分析，点击升级为分析助手。",
            "分析助手继承当前会话历史，只加载 metadata/query 等必要工具继续分析。",
            "必要时调用文件、图表、报表或 PPT 工具生成产物。",
            "用户下载产物，或保存为看板卡片、SQL Pair、业务知识。",
            "配置中心能看到执行记录、工具日志、错误信息、模型版本和产物记录。",
        ]
    )

    doc.add_heading("11. 开发路线", level=1)
    add_table(
        doc,
        ["阶段", "目标", "关键交付"],
        [
            ["Node A", "修复 Ask+ 上下文窗口问题。", "小步路由、最小工具挂载、短提示词、错误可诊断。"],
            ["Node B", "补齐 Goose 原生 session。", "AskOne conversation 到 Goose session 映射、恢复、回收、审计。"],
            ["Node C", "统一问数工作台体验。", "快速问数/分析助手同页切换，结果组件一致。"],
            ["Node D", "跑通完整验收流。", "查数、升级、调工具、产物、下载、配置中心日志。"],
            ["Node E", "企业级治理加固。", "权限、版本、评测、资源策略、监控告警。"],
        ],
        widths=[1300, 3300, 4760],
    )

    doc.add_heading("12. 结论", level=1)
    add_para(
        doc,
        "AskOne 要成为企业级智能问数系统，关键不是把页面做得热闹，也不是把所有工具一次性塞给模型，而是把用户入口、语义资产、工具调用、运行时、产物和审计统一成一套可治理的系统。",
    )
    add_para(
        doc,
        "短期最应该推进两件事：第一，把 Ask+ 改成按阶段加载工具的小步路由，解决上下文窗口和稳定性问题；第二，把 AskOne 会话正式接入 Goose 原生多 session，让分析助手真正具备可恢复、可隔离、可回收的运行基础。",
    )

    OUT.parent.mkdir(parents=True, exist_ok=True)
    doc.save(OUT)


if __name__ == "__main__":
    build_doc()
    print(OUT)

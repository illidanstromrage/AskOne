# Python Runtime Profile Upgrade

更新时间：2026-06-27

## 1. 原则

Python 包不在生产容器里临时安装，也不作为项目管理员直接选择的“工具”。它们属于 Goose runtime 的 Runtime Profile 依赖。

升级路径固定为：

```text
改 requirements / profile
  -> 刷新 offline wheelhouse
  -> 构建新的 Goose runtime image
  -> 跑附件/产物 validation
  -> 灰度项目切换 runtime image
  -> 保留旧 image 回滚窗口
```

## 2. 当前核心附件能力

当前默认深度分析 Python profile：

```text
profile_id: askone-data-science-v1
scope:
  base-data: pandas, numpy, scipy, statsmodels, scikit-learn
  file-office: openpyxl, xlrd, xlsxwriter, python-docx, python-pptx
  pdf: pypdfium2, pdfplumber
  visualization: matplotlib, seaborn, plotly
  image-ocr: pillow, opencv-python-headless, tesserocr, pytesseract
rules:
  PPT 正式能力走 presentation.deck；python-pptx 只作为兼容/检查包。
  生产容器不临时 pip install。
  可选 OCR/PDF 包必须有 Linux wheel 才进入镜像。
```

| 格式 | Web 轻量解析 | Runtime 深度解析 | 依赖 |
|---|---|---|---|
| CSV / TSV | 文本预览 | `pandas.read_csv` | pandas |
| XLSX / XLSM | Zip XML 轻量表格预览 | `pandas.read_excel` | openpyxl |
| XLS | 原文件引用，延迟到 runtime | `pandas.read_excel` | xlrd |
| DOCX | Zip XML 轻量正文预览 | python-docx / 自定义解析 | python-docx |
| DOC | 原文件引用，延迟到 runtime | 后续 provider | 暂无强解析 |
| PPTX | Zip XML 轻量文本预览 | presentation provider / python 工具 | python-pptx / provider |
| PPT | 原文件引用，延迟到 runtime | 后续 provider | 暂无强解析 |
| PDF | 原文件引用，延迟到 runtime | `askone-pdf-extract` / pdfplumber | pypdfium2 / pdfplumber |
| 图片 | 元数据预览 | OCR / 图片处理 | pillow / tesserocr / pytesseract / opencv |
| JSON / XML / YAML / SQL / Log / Markdown / Text | 文本预览 | Python 标准库或文本工具 | 标准库 |

`xls` 的关键点：pandas 读取旧 Excel 97-2003 `.xls` 需要 `xlrd`。`openpyxl` 只负责 XLSX/XLSM。

## 3. 新增或升级包

1. 修改 `apps/askone-mcp-server/python-requirements.txt` 或 `python-optional-requirements.txt`。
2. 在联网构建机刷新 wheelhouse。
3. 确认 `apps/goose-runtime/vendor/python-wheels/` 中有目标平台 wheel。
4. 构建新的 `wren-askdata-goose:<version>`。
5. 跑 validation：
   - 上传 CSV、TSV、XLS、XLSX、XLSM。
   - 上传 PDF、DOCX、PPTX、PNG。
   - 生成 CSV/XLSX/DOCX/PPTX/PNG artifact。
   - 验证 artifact 注册和下载。
6. 灰度一个测试项目。
7. 观察成功率、超时、内存和错误类型。
8. 推广到更多项目。

## 4. Wheelhouse 命令

核心依赖：

```bash
python3 -m pip download -r apps/askone-mcp-server/python-requirements.txt pypdfium2 \
  -d apps/goose-runtime/vendor/python-wheels \
  --only-binary=:all: \
  --platform manylinux2014_x86_64 \
  --python-version 311 \
  --implementation cp \
  --abi cp311 \
  -i https://pypi.tuna.tsinghua.edu.cn/simple
```

Apple Silicon 本地容器：

```bash
python3 -m pip download -r apps/askone-mcp-server/python-requirements.txt pypdfium2 \
  -d apps/goose-runtime/vendor/python-wheels \
  --only-binary=:all: \
  --platform manylinux2014_aarch64 \
  --python-version 311 \
  --implementation cp \
  --abi cp311 \
  -i https://pypi.tuna.tsinghua.edu.cn/simple
```

可选 OCR / PDF 表格增强：

```bash
DOCKER_DEFAULT_PLATFORM=linux/amd64 scripts/build_goose_optional_wheels.sh
```

## 5. 版本治理

- 生产发布不要覆盖旧镜像 tag。
- 新包进入新 runtime image，例如 `wren-askdata-goose:2026.06.27-001`。
- 项目绑定 runtime policy 或 image version，灰度切换。
- 每次执行记录 runtime image、capability provider、profile version 和 package profile。
- 有问题时切回旧 runtime image，不在容器里现场卸载包。

## 6. 不改 Goose 的边界

这些升级都发生在 AskOne runtime image 和 MCP/tool 配置里，不修改 `goose-v1.39.0` 源码。

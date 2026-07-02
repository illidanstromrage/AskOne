# Goose Python Wheelhouse

This directory contains offline Python wheels for the AskOne Goose runtime.

Target runtime:

- Python: 3.11
- OS: Linux container
- Architectures: `x86_64` for production servers, `aarch64` for local Apple Silicon Docker builds

The Goose Dockerfile installs from this directory with `pip --no-index`, so production image builds do not need internet access for these Python packages.

Core data-analysis wheels include spreadsheet readers such as `openpyxl` for
XLSX/XLSM and `xlrd` for legacy Excel 97-2003 `.xls` files. Keep these wheels
in sync with `apps/askone-mcp-server/python-requirements.txt`.

Refresh from a domestic PyPI mirror:

```bash
python3 -m pip download -r apps/askone-mcp-server/python-requirements.txt pypdfium2 \
  -d apps/goose-runtime/vendor/python-wheels \
  --only-binary=:all: \
  --platform manylinux2014_x86_64 \
  --python-version 311 \
  --implementation cp \
  --abi cp311 \
  -i https://pypi.tuna.tsinghua.edu.cn/simple

python3 -m pip download -r apps/askone-mcp-server/python-requirements.txt pypdfium2 \
  -d apps/goose-runtime/vendor/python-wheels \
  --only-binary=:all: \
  --platform manylinux2014_aarch64 \
  --python-version 311 \
  --implementation cp \
  --abi cp311 \
  -i https://pypi.tuna.tsinghua.edu.cn/simple
```

Do not commit macOS wheels here. They cannot be installed in the Debian-based Goose container.

Optional vision/data-analysis packages
--------------------------------------

The Goose runtime Dockerfile also looks for optional wheels required by the
enhanced attachment workflow:

- `pdfplumber`
- `opencv-python-headless`
- `tesserocr`
- `pytesseract` (compatibility fallback; prefer `tesserocr` first)
- `cysignals` (runtime dependency of `tesserocr`)

If those wheels are present here, the image enables richer PDF table extraction,
image preprocessing, and OCR inside the Goose project container. `tesserocr` is
the preferred OCR binding; `pytesseract` is included as a compatibility wrapper
for model-generated or legacy scripts. If they are not present, the build
continues and the assistant falls back to the vision parser or
`askone-pdf-extract`.

To build or download Linux wheels from the local source trees under
`/Users/lap/Workspace/2_OpenSource/包`, run:

```bash
DOCKER_DEFAULT_PLATFORM=linux/amd64 \
  scripts/build_goose_optional_wheels.sh
```

For local Apple Silicon runtime images:

```bash
DOCKER_DEFAULT_PLATFORM=linux/arm64 \
  scripts/build_goose_optional_wheels.sh
```

The script intentionally runs inside a Linux Python 3.11 Docker image so it does
not create macOS wheels. It downloads binary dependencies for `pdfplumber` and
`opencv-python-headless`, builds `pdfplumber` and `tesserocr` from the local
source trees, downloads `pytesseract` as a pure-Python compatibility wheel, and
leaves the very slow `opencv-python` source build disabled by default. Set
`BUILD_OPENCV_FROM_SOURCE=1` only when that long build is intentional.

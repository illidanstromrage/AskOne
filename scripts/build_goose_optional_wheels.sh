#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SOURCE_ROOT="${ASKONE_OPTIONAL_SOURCE_ROOT:-/Users/lap/Workspace/2_OpenSource/包}"
WHEELHOUSE="${ASKONE_WHEELHOUSE:-$ROOT_DIR/apps/goose-runtime/vendor/python-wheels}"
PYTHON_IMAGE="${ASKONE_WHEEL_BUILD_IMAGE:-python:3.11-bookworm}"
DOCKER_PLATFORM="${DOCKER_DEFAULT_PLATFORM:-linux/amd64}"
PIP_INDEX_URL="${PIP_INDEX_URL:-https://pypi.tuna.tsinghua.edu.cn/simple}"

if [[ ! -d "$SOURCE_ROOT" ]]; then
  echo "Source root not found: $SOURCE_ROOT" >&2
  exit 1
fi

mkdir -p "$WHEELHOUSE"

cat <<INFO
Building AskOne Goose optional Python wheels
  source root : $SOURCE_ROOT
  wheelhouse  : $WHEELHOUSE
  image       : $PYTHON_IMAGE
  platform    : $DOCKER_PLATFORM
  pip index   : $PIP_INDEX_URL

Set BUILD_OPENCV_FROM_SOURCE=1 only when you intentionally want the long
opencv-python source build. The default downloads opencv-python-headless wheels.
INFO

docker run --rm \
  --platform "$DOCKER_PLATFORM" \
  -e PIP_INDEX_URL="$PIP_INDEX_URL" \
  -e BUILD_OPENCV_FROM_SOURCE="${BUILD_OPENCV_FROM_SOURCE:-0}" \
  -v "$SOURCE_ROOT:/src:ro" \
  -v "$WHEELHOUSE:/wheelhouse" \
  "$PYTHON_IMAGE" \
  bash -lc '
    set -euo pipefail
    export DEBIAN_FRONTEND=noninteractive

    apt-get update
    apt-get install -y --no-install-recommends \
      build-essential \
      pkg-config \
      libtesseract-dev \
      libleptonica-dev \
      tesseract-ocr \
      tesseract-ocr-chi-sim \
      tesseract-ocr-eng
    rm -rf /var/lib/apt/lists/*

    python -m pip install --upgrade pip wheel build setuptools

    mkdir -p /tmp/askone-optional-src
    cp -a /src/pdfplumber-stable /tmp/askone-optional-src/pdfplumber-stable
    cp -a /src/tesserocr-master /tmp/askone-optional-src/tesserocr-master

    grep -Evi "^(pillow|pypdfium2)([<>=!~ ]|$)" \
      /tmp/askone-optional-src/pdfplumber-stable/requirements.txt \
      > /tmp/askone-pdfplumber-runtime-requirements.txt

    python -m pip download \
      --dest /wheelhouse \
      --only-binary=:all: \
      --no-deps \
      cysignals \
      opencv-python-headless \
      pytesseract

    python -m pip download \
      --dest /wheelhouse \
      --only-binary=:all: \
      -r /tmp/askone-pdfplumber-runtime-requirements.txt

    python -m pip wheel \
      --no-deps \
      --wheel-dir /wheelhouse \
      /tmp/askone-optional-src/pdfplumber-stable \
      /tmp/askone-optional-src/tesserocr-master

    if [[ "${BUILD_OPENCV_FROM_SOURCE}" == "1" ]]; then
      python -m pip wheel \
        --wheel-dir /wheelhouse \
        /src/opencv-python-4.x
    fi

    if [[ -d /src/Pillow-main && -z "$(find /wheelhouse -maxdepth 1 -iname "pillow-*.whl" -print -quit)" ]]; then
      cp -a /src/Pillow-main /tmp/askone-optional-src/Pillow-main
      python -m pip wheel \
        --wheel-dir /wheelhouse \
        /tmp/askone-optional-src/Pillow-main || true
    elif [[ -d /src/Pillow-main ]]; then
      echo "Skipping Pillow source build because Pillow wheels are already present."
    fi

    ls -1 /wheelhouse | sort
  '

echo
echo "Done. Rebuild apps/goose-runtime after reviewing new Linux wheels."

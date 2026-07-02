# Docling Offline Model Cache

Put offline Docling model cache files here before building the image.

Expected layout:

```text
model-cache/
  huggingface/
  torch/
  docling/
    models/
```

The Dockerfile copies this directory into `/opt/docling-cache/`. Keep the model
files out of git; this directory's `.gitignore` ignores everything except this
README and the ignore file.

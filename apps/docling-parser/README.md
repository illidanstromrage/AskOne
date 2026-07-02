# AskOne Docling Parser

Reserved attachment parsing service for Ask+.

Status: disabled and not part of the default production build. Ask+ attachment
uploads now use the Goose data-analysis path by default. This directory is kept
only as a reserved implementation reference in case the Docling/OCR line is
reopened later.

## Offline Production

Do not build or package `wren-askdata-docling-parser` for the current offline
production bundle. `scripts/package_offline_images.sh` intentionally excludes
this image, and `deploy/docker/docker-compose.yaml` keeps the service behind the
`reserved-docling` profile without a build definition.

If this line is reopened later, restore the build/package flow deliberately and
set `ATTACHMENT_DOCLING_ENABLED=true` together with an explicit
`ATTACHMENT_PARSER_ENDPOINT`.

## Manual Model Cache

Historical note: if this service is revived, prepare the model cache outside
production and put it under `apps/docling-parser/model-cache/`:

```text
apps/docling-parser/model-cache/
  huggingface/
  torch/
  docling/
    models/
```

The files in `model-cache/` are intentionally ignored by git. Keep them in an
offline package or internal artifact repository, not in source control.

## Runtime Contract

`POST /parse`

```json
{
  "artifactId": "art_xxx",
  "filename": "case.pdf",
  "mimeType": "application/pdf",
  "projectId": 23,
  "userId": "u",
  "userEmail": "u@example.com",
  "sessionId": "s",
  "executionId": "unknown",
  "messageId": "m",
  "size": 1024,
  "storageKey": "projects/23/users/u/sessions/s/executions/unknown/upload/art_xxx-case.pdf",
  "parseResultStorageKey": "projects/23/users/u/sessions/s/executions/unknown/artifacts/art_xxx.json"
}
```

Result path:

```text
$ASKDATA_ARTIFACT_DIR/.askone-parse/projects/<projectId>/users/<userId-or-email>/sessions/<sessionId>/executions/<executionId>/artifacts/<artifactId>.json
```

The parser still reads existing legacy flat results at
`.askone-parse/<artifactId>.json` for backward compatibility.

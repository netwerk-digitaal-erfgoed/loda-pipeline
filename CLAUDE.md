# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

LODA Pipeline transforms Dutch cultural heritage datasets into Europeana Data Model (EDM) RDF using the `@lde/pipeline` library and QLever (Docker-based SPARQL engine).

This project is intentionally a thin consumer of `@lde/pipeline`. When something doesn't fit well, prefer making changes (even breaking ones) upstream in `@lde/pipeline` rather than working around limitations here.

## Commands

```bash
# The loda CLI (pipeline/src/cli/index.ts); without arguments it prints the usage of each subcommand
npm run loda -- <command> [options]

# Run a pipeline by the name of its directory under pipelines/; dry-runs the S3 upload without --upload
# A data dump already in imports/ is used as is; --force downloads it again (also on transform)
npm run loda -- run --pipeline <name> [--local] [--upload] [--force]

# Run the tests (vitest); test:e2e runs the Docker-dependent ones
npm test
npm run test:e2e

# Smoke-test the validation tool
npm run validation-tool:test

# Type-check
npx tsc -p pipeline --noEmit

# Lint and check formatting (eslint, prettier)
npm run lint
```

Tests live next to the code as `*.test.ts`. The root workspace scripts end in `--`, so that flags such as `--upload` reach the script instead of npm.

## Architecture

The CLI entry point (`pipeline/src/index.ts`) converts dataset URIs to directory names via `filenamify-url` and delegates to `buildPipeline` (`pipeline/src/build-pipeline.ts`), which wires together:

1. **Dataset selection** (`pipeline/src/dataset-selector.ts`): if the pipeline directory has a `dataset.ttl`, uses `ManualDatasetSelection`; otherwise queries the NDE Dataset Registry via `RegistrySelector`, filtering out EDM distributions.
2. **Distribution resolution**: `ImportResolver` wraps `SparqlDistributionResolver` with `strategy: 'import'` to always import data dumps into a Docker-based QLever instance.
3. **Stages** (`pipeline/src/scan-stages.ts`): auto-discovered from `.rq` files in the pipeline directory. Naming convention: `selector.rq` / `selector-N.rq` for SELECT queries, `executor.rq` / `executor-N.rq` for CONSTRUCT queries. A selector like `selector-1-2-3.rq` is shared across executors 1, 2, and 3.

## Documentation

`README.md` gives the overview and a quickstart; `docs/` holds the implementation guide (`docs/guide.md`, the starting point: how a run works and how to write a pipeline), the pipeline reference (`docs/pipeline.md`: how each part of a run behaves, its configuration and the CLI) and the validation tool (`docs/validation-tool.md`). Keep them up to date when changing commands, options, settings, pipeline behaviour or the repository layout. Keep them short, with examples.

## Conventions

- ESM with `.js` extensions in all imports; `node:` prefix for built-in modules
- TypeScript strict mode; target ES2022
- Pipeline directories live under `pipelines/` named by `filenamify-url(datasetUri)`
- `dataset.ttl` files use `dcat:accessURL` and `dcat:mediaType` (IANA URI) so the importer recognises the format
- Resource cleanup via `try/finally` on `distributionResolver.cleanup()`
- QLever runs per `QLEVER_ENV`: `docker` (default, local), `native`, or `remote` (sidecar via `@lde/task-runner-http`, used by the `Dockerfile` image); downloads go to `imports/`

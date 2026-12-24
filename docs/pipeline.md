# Pipeline reference

How each part of a run behaves, how to change that through configuration, and the commands of the `loda` CLI. New to the pipeline? Start with the [implementation guide](guide.md).

## Running

`scripts/run` runs a pipeline in Docker Compose:

```sh
scripts/run amateurfilm

# --force redownloads the source data even if it is already present on disk.
scripts/run amateurfilm --force
```

Natively, with Node.js 26+ and Docker:

```sh
npm install
docker compose build rdf2edm
npm run loda -- run --pipeline amateurfilm
```

`scripts/run --native amateurfilm` does the same, with QLever binaries from `PATH` instead of Docker.

Output is written to `output/`, with file names derived from the dataset URI.

## How a run works

The [steps of a run](guide.md#how-a-run-works), in more detail.

### Dataset and distribution selection

`check` selects the dataset and the data to load:

1. The dataset comes from the [`dataset.ttl`](guide.md#source-datasets-not-in-the-register) set as `source.file` in the pipeline's `config.yaml` if that lists distributions, otherwise from the dataset register by `source.uri`. Register distributions with `edm` in their URL are ignored, so a pipeline never reads its own published output.
2. Every distribution is probed with an HTTP request; only those that respond are used.
3. SPARQL endpoints are not queried: a data dump is always downloaded and loaded into QLever. Dumps are tried by format, in this order: N-Quads, N-Triples, Turtle, JSON-LD, RDF/XML, TriG.

When no data dump responds, the run fails with the reason for each distribution.

### Provenance

With `PROVENANCE_DIR` set, `check` skips a dataset that has not changed since its last recorded run. `record` writes the run to `<pipeline>.json` in that directory, but only after a run with `--upload`. Without `PROVENANCE_DIR`, the default, every run processes the dataset. The validation tool always runs without it.

A dataset is skipped when both of these match the recorded run:

- **Source fingerprint**: the latest of the register's `dct:modified` and the dump's HTTP `Last-Modified`, plus its size. A dump with no date and no size has no fingerprint, so it is always processed.
- **Pipeline version**: a hash of all files in `pipelines/generic/` and the pipeline directory, its merged configuration, and the name of the rdf2edm image. Changes to the CLI's code do not change it.

### Source data is downloaded once

The source data dump is downloaded to `imports/` on the first run and reused after that, **even when the source has changed**, and even when `check` decides to process it because of that change. This is done to prevent unnecessary load on upstream sources. Pass `--force` to download it again.

### rdf2edm

Europeana ingests EDM as XML, so the pipeline converts its EDM N-Triples with rdf2edm, a Java tool from Europeana in [`europeana-tools/`](../europeana-tools). It runs in its own container: `scripts/run` builds and starts it as a sidecar, while native runs start the `loda-rdf2edm` image with Docker, which `docker compose build rdf2edm` creates.

## Commands

Each command describes its options with `--help`:

```sh
# note the double-dash (--) to separate npm arguments from loda arguments
npm run loda -- --help
npm run loda -- transform --help
```

`run` runs the full pipeline, as the workflow engine does in production. Without `--upload` it only logs what it would upload.

```sh
npm run loda -- run --pipeline amateurfilm --upload
```

The other commands are the steps of `run`, in order:

| Command     | Does                                                                     |
| ----------- | ------------------------------------------------------------------------ |
| `check`     | Checks whether the dataset changed since the last run                    |
| `transform` | Runs one stage group: `nde-schema-ap` (source to SCHEMA-AP-NDE) or `edm` |
| `rdf2edm`   | Converts EDM N-Triples to EDM XML                                        |
| `describe`  | Generates the dataset description                                        |
| `upload`    | Uploads the distributions and description to S3                          |
| `record`    | Records the run, so that `check` can skip unchanged datasets             |

`validate` validates an RDF file against SHACL shapes, outside of a run.

With `--pipeline`, `rdf2edm` and `describe` work on the output of an earlier run in `output/`:

`check` checks all pipelines, or only the one given with `--pipeline`. With `--outputFile` it writes a JSON array with one result per pipeline to that file. Run with `LOG_LEVEL=debug` to print the full results.

```sh
npm run loda -- check --outputFile output/check.json
# output/check.json: [{"pipeline":"amateurfilm","datasetFile":"output/….dataset.json","error":"","status":"ready","groups":"[\"edm\"]","sourceFingerprint":"…","pipelineVersion":"…"}, …]

npm run loda -- check --pipeline amateurfilm

# requires the EDM (N-Triples) output of the pipeline
npm run loda -- rdf2edm --pipeline amateurfilm

# requires both the N-Triples and XML output of the pipeline
npm run loda -- describe --pipeline amateurfilm
```

`transform` and `validate` take explicit files:

```sh
# transforms the source data to nde-schema-ap and writes it to tmp/schema-ap.nt
npm run loda -- transform --pipeline amateurfilm --group nde-schema-ap --outputFile tmp/schema-ap.nt

# validates the tmp/schema-ap.nt data against the nde-schema-ap shape and writes the report to tmp/report.nt
npm run loda -- validate --inputFile tmp/schema-ap.nt \
  --shapesFile pipelines/generic/nde-schema-ap/shapes.ttl --outputFile tmp/report.nt
```

## Configuration

Settings that apply to all pipelines, such as directories, the QLever mode and S3 credentials, go in a `.env` file in the repository root:

```sh
QLEVER_ENV=native
QLEVER_MEMORY_GB=16
```

[`pipeline/src/config/application.ts`](../pipeline/src/config/application.ts) lists all settings.

### Pipeline configuration

Settings of one pipeline go in the `config.yaml` of its directory under `pipelines/`. A directory with a `config.yaml` is a pipeline, named after the directory. The `config.yaml` is merged with [`pipelines/generic/config.yaml`](../pipelines/generic/config.yaml): a value set in the pipeline overrides the generic one, an empty or missing value keeps it.

The generic `config.yaml` shows the available fields; [`pipeline/src/config/pipeline.ts`](../pipeline/src/config/pipeline.ts) defines them.

### QLever

`QLEVER_ENV` sets how the CLI runs QLever, the SPARQL engine the source data is loaded into:

- `docker` (default): the CLI starts QLever in a Docker container.
- `native`: the CLI runs the `qlever-index` and `qlever-server` binaries from `PATH`, without Docker.
- `remote`: QLever runs in another container, next to the CLI, and the CLI sends it commands over HTTP. `scripts/run` and production use this.

### Memory

Raise these for large datasets:

| Setting             | Default | Sets                                                   |
| ------------------- | ------- | ------------------------------------------------------ |
| `QLEVER_MEMORY_GB`  | `8`     | Memory QLever may use for queries, in GB               |
| `QLEVER_MEM_LIMIT`  | `16g`   | Memory limit of the QLever container in `scripts/run`  |
| `RDF2EDM_MEM_LIMIT` | `12g`   | Memory limit of the rdf2edm container in `scripts/run` |

The Java heap of rdf2edm is fixed at 8 GB, by `JVM_ARGS` in `europeana-tools/Dockerfile`.

### Upload

`--upload` uploads the EDM N-Triples, the EDM XML and the dataset description to S3, as `<pipeline>.nt.gz`, `<pipeline>.edmxml.zip` and `<pipeline>.datasetdescription.ttl`:

| Setting                                    | Default                       |
| ------------------------------------------ | ----------------------------- |
| `S3_ENDPOINT`                              | `https://objectstore.surf.nl` |
| `S3_BUCKET`                                | `europeana`                   |
| `S3_REGION`                                | `default`                     |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` |                               |

The dataset description links to the uploaded files under `DISTRIBUTION_BASE` (`https://files.nde.nl/europeana`), and to the query files under `QUERY_FILES_BASE` (the `main` branch on GitHub).

To try an upload without touching the real bucket, start the S3 mock from `compose.yaml` and point a native run at it:

```sh
docker compose --profile s3mock up -d s3mock
```

```sh
# .env
S3_ENDPOINT=http://localhost:9090
S3_ACCESS_KEY_ID=any
S3_SECRET_ACCESS_KEY=any
```

```sh
npm run loda -- run --pipeline amateurfilm --upload
```

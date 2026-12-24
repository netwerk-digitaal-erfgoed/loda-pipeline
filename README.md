# LODA Pipeline

Transforms Dutch cultural heritage datasets into [Europeana Data Model](https://pro.europeana.eu/page/edm-documentation) (EDM) RDF, using [`@lde/pipeline`](https://github.com/ldengine/lde).

A pipeline looks up its dataset in the [NDE Dataset Register](https://datasetregister.netwerkdigitaalerfgoed.nl/), loads the data into a [QLever](https://github.com/ad-freiburg/qlever) SPARQL engine and maps it with SPARQL construct queries in two stage groups: source to SCHEMA-AP-NDE (optional), then SCHEMA-AP-NDE to EDM.

## Quickstart

Requires [Docker](https://www.docker.com/) (Engine 28 or later, with Docker Compose).

```sh
git clone https://github.com/netwerk-digitaal-erfgoed/loda-pipeline.git
cd loda-pipeline
scripts/run amateurfilm
```

The output is written to `output/`.

## Documentation

- [Pipeline implementation guide](docs/guide.md): start here; how a run works and how to write and maintain a pipeline
- [Pipeline reference](docs/pipeline.md): how each part of a run behaves, its configuration and the `loda` CLI
- [Validation tool](docs/validation-tool.md): a web UI to build and validate pipelines

## Repository

```
pipelines/
├── generic/         Configuration, queries and SHACL shapes shared by all pipelines
│   ├── config.yaml
│   ├── nde-schema-ap/
│   └── edm/
└── <pipeline>/      A pipeline: its config.yaml, and queries that override or add to generic/
pipeline/            The loda CLI
validation-tool/     The validation tool
europeana-tools/     Europeana's rdf2edm converter, as a Docker image
scripts/run          Runs a pipeline with Docker Compose
```

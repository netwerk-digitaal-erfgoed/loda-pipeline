# Pipeline implementation guide

## How a run works

A run takes one dataset through these steps:

1. **check** finds the dataset and its data dump, and decides whether it needs processing.
2. **transform `nde-schema-ap`** loads the dump into QLever and maps it to SCHEMA-AP-NDE. This step is optional.
3. **transform `edm`** maps SCHEMA-AP-NDE to EDM.
4. **rdf2edm** converts the EDM N-Triples to EDM XML, the format Europeana ingests.
5. **describe** generates the dataset description.
6. **upload** and **record** publish the files to S3 and record the run. They only run with `--upload`.

The output of each transform is validated against SHACL shapes. The [pipeline reference](pipeline.md#how-a-run-works) describes each step in detail.

## Structure

A pipeline is a directory under `pipelines/` with a `config.yaml`. Every such directory is recognised as a pipeline, named after the directory. `pipelines/generic/` is the exception: its `config.yaml` holds the defaults for all pipelines.

*pipelines/amateurfilm/config.yaml:*
```yaml
source:
  uri: http://data.beeldengeluid.nl/id/dataset/0029

output:
  description:
    values:
      createdDate: 2026-01-23
```

A pipeline's `config.yaml` is merged with `pipelines/generic/config.yaml`. A value set in the pipeline overrides the generic one, an empty or missing value keeps it. See the [pipeline reference](pipeline.md#pipeline-configuration) for more.

The mapping runs in two stage groups, each a directory with SPARQL construct queries:

1. `nde-schema-ap`: source to SCHEMA-AP-NDE (optional)
2. `edm`: SCHEMA-AP-NDE to EDM

`pipelines/generic/` holds the queries shared by all pipelines. The pipeline directory, such as `pipelines/amateurfilm/`, holds the pipeline's own queries, in the same layout. A file there replaces the file with the same name in `generic/`, or adds to it.

In a stage group directory:

- `selector-N.rq` is a SELECT query that returns the `$this` items for stage `N`. `selector-1-2.rq` is shared by stages 1 and 2.
- `executor-N*.rq` are CONSTRUCT queries that run for each item of stage `N`, such as `executor-10-record.rq`. A stage without a selector runs its executors once on the whole dataset.

Stages run in order of their number and will use the output of their previous stage. So in order to run post-processing for a stage 100 EDM mapping you could add a `selector-101.rq` and `executor-101.rq` to the EDM stage directory (`pipelines/<pipeline-name>/edm/...`).

Each stage group's output is validated against the `shapes.ttl` in its directory in `generic/`.

## The SCHEMA-AP-NDE stage group is optional

`nde-schema-ap` only runs when the pipeline directory has its own `nde-schema-ap/` queries. Without them, the source is taken to be SCHEMA-AP-NDE already and goes straight to `edm`.

## EDM dataset description

`describe` generates the description of the published EDM dataset from [`pipelines/generic/datasetdescription.ttl.hbs`](../pipelines/generic/datasetdescription.ttl.hbs). It takes the title, creator and language from the source dataset in the register. Set `output.description.values` in the pipeline's `config.yaml` to fill in or replace them:

*pipelines/amateurfilm/config.yaml:*
```yaml
output:
  description:
    values:
      createdDate: 2026-01-23
      title: Amateurfilms
      creator:
        uri: https://example.org/organisation
        name: Example organisation
      language: nl
```

| Field          | Without it                                       |
| -------------- | ------------------------------------------------ |
| `createdDate`  | Required: `describe` fails                       |
| `title`        | The source's Dutch (`nl`) title                  |
| `creator`      | The source's first creator, with its Dutch name  |
| `language`     | The source's first language                      |

`describe` fails when a value is missing from both.

## Source datasets not in the register

A `dataset.ttl` set as `source.file` in the pipeline's `config.yaml` replaces the distributions in the register. `dcat:mediaType` tells the importer the format:

*pipelines/amateurfilm/config.yaml:*
```yaml
source:
  uri: http://data.beeldengeluid.nl/id/dataset/0029
  file: pipelines/amateurfilm/dataset.ttl
```

*pipelines/amateurfilm/dataset.ttl:*
```turtle
@prefix dcat: <http://www.w3.org/ns/dcat#> .

[] dcat:distribution [
  dcat:accessURL <https://files.nde.nl/europeana/denbosch.nt.gz> ;
  dcat:mediaType <https://www.iana.org/assignments/media-types/application/n-triples+gzip> ;
] .
```

## Local source data

To run a pipeline on a file:

1. Put the file in the pipeline directory, for example `pipelines/amateurfilm/data.nt.gz`. Its extension sets the format, such as `.nt`, `.ttl` or `.nt.gz`.
2. Add a `dataset.ttl` next to it that refers to the file, relative to `dataset.ttl`:

   *pipelines/amateurfilm/dataset.ttl:*
   ```turtle
   @prefix dcat: <http://www.w3.org/ns/dcat#> .

   [] dcat:distribution [ dcat:accessURL <data.nt.gz> ] .
   ```

3. Point to it from the pipeline's `config.yaml`:

   *pipelines/amateurfilm/config.yaml:*
   ```yaml
   source:
     uri: http://data.beeldengeluid.nl/id/dataset/0029
     file: pipelines/amateurfilm/dataset.ttl
   ```

4. Allow local files, either in `.env`:

   ```sh
   ALLOW_LOCAL_DISTRIBUTIONS=true
   ```

   or with `--local` on a single run:

   ```sh
   scripts/run amateurfilm --local
   ```

   The validation tool has no `--local`, so it needs the `.env` setting.

Unlike a download, a local file is read again on every run.

## Trying out a pipeline

Run the pipeline with `scripts/run` (see the [pipeline reference](pipeline.md#running)), or from the [validation tool](validation-tool.md):

```sh
scripts/run amateurfilm
```

The output goes to `output/`:

| Path                 | Holds                                                    |
| -------------------- | -------------------------------------------------------- |
| `output/`            | The final EDM files and dataset description              |
| `output/stages/`     | The output of each stage                                 |
| `output/validation/` | Validation reports, one directory per stage group        |

For quick runs, `stages.maxResults` limits the number of items each stage selects:

*pipelines/amateurfilm/config.yaml:*
```yaml
stages:
  maxResults: 100
```

The source data is downloaded only once. Before committing changes to a pipeline, do a full run with `--force` so the output reflects the current source:

```sh
scripts/run amateurfilm --force
```

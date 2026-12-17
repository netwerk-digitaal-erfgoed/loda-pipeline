# Validation tool

A web UI on top of the [`loda` CLI](pipeline.md#commands), to check how well a pipeline performs and to see the result of a mapping while you write it. It runs natively only and needs Node.js 26+ and Docker:

```sh
npm install
docker compose build rdf2edm
npm run validation-tool:start
```

It uses the `.env` in the repository root, like the [pipeline](pipeline.md). See there why [rdf2edm](pipeline.md#rdf2edm) needs building and when [source data](pipeline.md#source-data-is-downloaded-once) is downloaded again.

## Workflow

1. **Check an existing pipeline**: run **All stages**, with **Download again** to get the current source. Then go through the validation reports, the run summary and the record inspector.
2. **Work on a mapping**: change the queries of one stage group and run only that group. Running SCHEMA-AP-NDE → EDM reuses the SCHEMA-AP-NDE output of the last run, so it skips the source download and the first stage group.
3. **Fix violations**: open a violation in its report, inspect a resource that violates it, change the query and run the stage group again.
4. **Look for what is missing**: check the counts in the run summary and the records in the record inspector, as described under [Validation reports](#validation-reports).

## Validation reports

The output of each stage group is validated against the SHACL shapes in `pipelines/generic/{nde-schema-ap,edm}/shapes.ttl`. A run that starts from the source also validates the source against the SCHEMA-AP-NDE shapes, which shows how far it is from SCHEMA-AP-NDE before any mapping.

A report lists the violations and warnings per shape. Open one to see the resources that violate it, and select a resource to inspect it.

The reports do not show everything: a resource that is missing or has fewer properties than it should violates no shape. For additional insight you could look at the counts in  in the **run summary** which shows the classes and properties in each version of the dataset. Also, in the **record inspector** you can see how a record changes as it moves through the pipeline, including records that do not reach EDM.

## How it calls the pipeline

| Run                    | CLI commands                                                               |
| ---------------------- | -------------------------------------------------------------------------- |
| All stages             | `run --pipeline <name>`                                                    |
| Source → SCHEMA-AP-NDE | `check --pipeline <name>`, then `transform --group nde-schema-ap`          |
| SCHEMA-AP-NDE → EDM    | `transform --group edm --inputFile <SCHEMA-AP-NDE output of the last run>` |

- **Download again** adds `--force`. It does nothing for SCHEMA-AP-NDE → EDM.
- It never passes `--upload` or `--local`. Allow local files with `ALLOW_LOCAL_DISTRIBUTIONS=true` in `.env`.
- It clears `PROVENANCE_DIR`, so a run always processes the dataset.
- It sets `LOG_LEVEL=debug` and `LOG_FORMAT=plain`, to follow the run's progress.
- After a run that starts from the source, it validates the downloaded source dump.
- When a single stage group succeeds, it removes the output and reports of the stage groups after it, as they no longer match.

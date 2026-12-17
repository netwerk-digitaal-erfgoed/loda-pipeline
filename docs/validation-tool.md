# Validation tool

A web UI to build and validate pipelines. It runs natively only and needs Node.js 26+ and Docker:

```sh
npm install
docker compose build rdf2edm
npm run validation-tool:start
```

It uses the `.env` in the repository root, like the [pipeline](pipeline.md). See there why [rdf2edm](pipeline.md#rdf2edm) needs building and when [source data](pipeline.md#source-data-is-downloaded-once) is downloaded again.

## Features

- **Run** a pipeline: all stages (`loda run`, without upload), or one stage group. Running only the EDM stage group reuses the SCHEMA-AP-NDE output of the last run.
- **Validation reports** list the SHACL violations and warnings of the source, SCHEMA-AP-NDE and EDM data, with the resources they apply to. The shapes are in `pipelines/generic/{nde-schema-ap,edm}/shapes.ttl`. The source report needs a run from the UI.
- **Run summary** shows counts of classes and properties in each version of the dataset, and duplicates in the result.
- **Record inspector** shows a single resource as it moves through the pipeline.

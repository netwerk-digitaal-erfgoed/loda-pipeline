# Validation Tool

The validation tool in this repository serves to help build and validate EDM pipelines. It provides the following utilities:
- Start a pipeline from the UI: all of it, or one stage group at a time
- Inspect validation reports from both the source -> NDE-SCHEMA-AP mapping as NDE-SCHEMA-AP -> EDM mapping.
- Inspect individual resources as they are transformed by the pipeline.

## Getting started

At the moment the UI can only be run using NPM natively.

```sh
# from the repository root
npm install

npm run validation-tool:start
```

The validation tool uses the same `.env` in the repository root as the pipeline, except for `LOG_LEVEL` and `LOG_FORMAT`, which it always sets itself, and `PROVENANCE_DIR`, which it clears so that a run always processes the dataset. See [`pipeline/src/config.ts`](../pipeline/src/config.ts) for the available settings.

## Validation tool features

### Running

The run panel runs the pipeline through its CLI (`npm run loda`):

- **All stages** runs `loda run`, like the Argo workflow, without uploading.
- **Source → SCHEMA-AP-NDE** runs `loda check` and `loda transform --group nde-schema-ap`.
- **SCHEMA-AP-NDE → EDM** runs `loda transform --group edm` on the SCHEMA-AP-NDE output of an earlier run, so you can work on the EDM mapping without running the first stage group again.

Each stage group validates its output against its shapes. Runs that start from the source also validate the source dump. When a stage group that runs on its own succeeds, the output and validation reports of the stage groups after it are removed, as they no longer match.

A source dump that is already downloaded is used again. Check **Download again** to download it anew.

### Validation inspector

As part of the pipeline the output of each transformation step is validated against a SHACL shape. These shapes can be found in `pipelines/generic/[edm|nde-schema-ap]/shapes.ttl`.

To also supply an initial report on the diff between the source and NDE-SCHEMA-AP the tool also manually run the SHACL shape against the source data. For this to be done the pipeline must be triggered once from within the UI.

The output of the validation is presented as a list of SHACL violations and warnings. These can be further inspected by expanding the violation, which will present a list of resources on which this violation applies. Each resource can then be selected for further inspection.

### Run summary

The summary overview shows a few basic facts about the dataset as it moves through the pipeline. It allows you to check for duplicates in the result, and presents counts for classes and properties in each version of the dataset.

### Record inspector

The record overview allows the user to select a resource and inspect its shape as it moves through the pipeline. Use the drop-down menu to select a resource, or fill in a resource ID you know is present in the dataset.
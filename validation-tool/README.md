# Validation Tool

The validation tool in this repository serves to help build and validate EDM pipelines. It provides the following utilities:
- Start a pipeline from the UI
- Inspect validation reports from both the source -> NDE-SCHEMA-AP mapping as NDE-SCHEMA-AP -> EDM mapping.
- Inspect individual resources as they are transformed by the pipeline.

## Getting started

At the moment the UI can only be run using NPM natively.

```sh
# from the repository root
npm install

npm run validation-tool:start
```

The validation tool uses the same `.env` in the repository root as the pipeline, except for `LOG_LEVEL` and `LOG_FORMAT`, which it always sets itself. See [`pipeline/src/config.ts`](../pipeline/src/config.ts) for the available settings.

## Validation tool features

### Validation inspector

As part of the pipeline the output of each transformation step is validated against a SHACL shape. These shapes can be found in `pipelines/generic/[edm|nde-schema-ap]/shapes.ttl`.

To also supply an initial report on the diff between the source and NDE-SCHEMA-AP the tool also manually run the SHACL shape against the source data. For this to be done the pipeline must be triggered once from within the UI.

The output of the validation is presented as a list of SHACL violations and warnings. These can be further inspected by expanding the violation, which will present a list of resources on which this violation applies. Each resource can then be selected for further inspection.

### Run summary

The summary overview shows a few basic facts about the dataset as it moves through the pipeline. It allows you to check for duplicates in the result, and presents counts for classes and properties in each version of the dataset.

### Record inspector

The record overview allows the user to select a resource and inspect its shape as it moves through the pipeline. Use the drop-down menu to select a resource, or fill in a resource ID you know is present in the dataset.
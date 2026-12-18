# Argo Workflows experiment

This folder contains experiment material to try out the LODA pipeline using [Argo Workflows](https://argoproj.github.io/workflows/).

Note that the term Argo in this context does never refer to Argo CD but only to Argo Workflows specifically.

`example/` shows how these resources could be split between this repository (`loda/`) and the infrastructure repository (`infra/`, a Helm chart and a HelmRelease). It is not used by the setup below.

## Setup

In order to run the Argo Workflows experiment locally you'll need to install a couple of tools first:
- kubectl
- kind (kubernetes-in-docker)

By following these steps you can set up a local kubernetes cluster along with Argo Workflows.

```sh
# Execute these commands from this README's directory.

# Create a small local cluster
kind create cluster --config cluster-config.yaml

# Download the Argo Workflow resource definitions
curl -fLO https://github.com/argoproj/argo-workflows/releases/download/v4.1.7/quick-start-minimal.yaml

# Install Argo Workflows in the nde namespace instead of argo
sed -i 's/namespace: argo$/namespace: nde/' quick-start-minimal.yaml
kubectl apply -n nde -f quick-start-minimal.yaml

# Load the relevant docker images into the local cluster
bash load-images.sh

# Finally apply the workflow resources to the cluster
kubectl apply -n nde -f config.yaml -f rbac.yaml -f loda-pipeline.yaml
```

The environment of the pipeline steps is set in the `loda-pipeline-env` ConfigMap in `config.yaml`.

## Uploading to the S3 mock

`config.yaml` points `S3_ENDPOINT` at `http://s3mock:9090`, the S3 mock in `s3mock.yaml`. Its files are lost when its pod restarts.

```sh
kubectl apply -n nde -f argo-workflows/s3mock.yaml
```

Then submit with `upload=true`:

```sh
argo submit -n nde --from workflowtemplate/loda-pipeline -p pipeline=amateurfilm -p upload=true
```

`record` writes the provenance to the `loda-provenance` volume, which outlives the workflows, so the next `check` skips the pipeline while its source and the pipeline are unchanged. Delete the claim to start over:

```sh
kubectl delete pvc -n nde loda-provenance && kubectl apply -n nde -f argo-workflows/config.yaml
```

## The workflow

`loda-pipeline.yaml` runs each step as its own pod, sharing one volume per workflow:

1. `check` checks the pipelines (all, or the one in the `pipeline` parameter) and writes their results as output parameter.
2. Per pipeline, depending on its check status:
   - `failed`: `check-failed` shows the error and fails, without stopping the other pipelines.
   - `skipped`: nothing runs.
   - `ready`: `transform` (`nde-schema-ap` when the pipeline has it, then `edm`, each with a QLever sidecar), `rdf2edm` (the rdf2edm image itself), `describe`, `upload` (a dry run unless the `upload` parameter is `true`) and `record` (only with `upload`).

Each pipeline writes to `output/<pipeline>/` and imports into `imports/<pipeline>/` on the volume.

## Access the orchestrator UI

In order to access the orchestrator UI you'll need to port-forward to the Argo server:
```sh
kubectl -n nde port-forward service/argo-server 2746:2746
```

Afterwards you can access the UI on localhost via HTTPS only!
```
https://localhost:2746
```

## Highlighted findings

- Runs in Argo can be triggered via the Argo server API. Given the right credentials this means that other services in the NDE cluster can trigger workflows via the Argo Workflows API.
- By default authentication is set to use `server` mode, which will give any UI user the service account permissions. This should be set to ideally SSO, otherwise token-based.
- Argo Workflows allows the user to create resources in the UI. This is not ideal as resources are only managed in Git and will be reset by Flux on apply. RBAC can be used to avoid accidental resource creation, though the UI elements cannot be removed.
- Parallelism can be controlled in Argo per workflow. Actual resource-based scheduling is left to Kubernetes itself however, so Argo will attempt to spin up any pods that should be triggered even before the resources are available.
# Airflow experiment

This folder runs the LODA pipeline with [Apache Airflow](https://airflow.apache.org/), for a side-by-side comparison with the [Argo Workflows experiment](../argo-workflows/README.md). The boundaries are the same: every step is a pod on Kubernetes running the `loda` CLI (with a QLever sidecar for `transform`) or the rdf2edm image, and the steps of a run share one volume. Python is used only for orchestration.

## Setup

You need kubectl, kind, helm and docker. The kind cluster and the pipeline images are those of the Argo experiment; Airflow runs in its own `airflow` namespace next to it.

```sh
# Execute these commands from the repository root.

# Create the cluster, unless the Argo experiment already did
kind create cluster --config argo-workflows/cluster-config.yaml

# Load the pipeline, rdf2edm, QLever, task agent and S3 mock images
bash argo-workflows/load-images.sh

# Build the Airflow image with the DAG and load it
bash airflow/load-images.sh

kubectl create namespace airflow
kubectl apply -n airflow -f airflow/config.yaml -f airflow/rbac.yaml -f argo-workflows/s3mock.yaml

helm install airflow airflow --repo https://airflow.apache.org --version 1.22.0 \
  -n airflow -f airflow/values.yaml
```

The DAG is part of the Airflow image. After changing `dags/`, load the image again and restart:

```sh
bash airflow/load-images.sh
kubectl rollout restart -n airflow statefulset/airflow-scheduler deployment/airflow-dag-processor
```

The environment of the pipeline steps is set in the `loda-pipeline-env` ConfigMap in `config.yaml`.

## Linting and type checking

`pyproject.toml` installs Airflow (the version in the image) with [uv](https://docs.astral.sh/uv/), so the editor and the checkers resolve its imports:

```sh
# From the repository root
uv sync --project airflow
uv run --project airflow ruff check airflow/dags
uv run --project airflow ruff format --check airflow/dags
uv run --project airflow pyright
```

The type checker settings are in `pyrightconfig.json` at the repository root, where Pylance, pyright and basedpyright in the editor find them too. In VSCode, select `airflow/.venv/bin/python` as interpreter; the Ruff extension formats and lints with the settings in `airflow/pyproject.toml`.

## Running

New DAGs are paused. Unpause it once, then trigger a run with the parameters as JSON:

```sh
airflow() { kubectl exec -n airflow airflow-scheduler-0 -c scheduler -- airflow "$@"; }

airflow dags unpause loda_pipeline
airflow dags trigger loda_pipeline -c '{"pipeline": "amateurfilm", "upload": true}'
```

| Parameter | Default | |
|---|---|---|
| `pipeline` | `all` | name in `pipelines.yaml`, or `all` |
| `upload` | `false` | upload to the S3 mock; a dry run otherwise |
| `rdf2edm_image` | `loda-rdf2edm:local` | also part of the pipeline version |
| `qlever_memory_gb` | `8` | QLever memory; its sidecar is limited to twice as much |
| `rdf2edm_memory_limit` | `12Gi` | |

`record` writes the provenance to the `loda-provenance` volume, so the next `check` skips the pipeline while its source and the pipeline are unchanged. Delete the claim to start over:

```sh
kubectl delete pvc -n airflow loda-provenance && kubectl apply -n airflow -f airflow/config.yaml
```

## The DAG

`dags/loda_pipeline.py` runs each step as its own pod:

1. `create_volume` creates the volume of the run (`loda-data-<run id>`); `delete_volume` deletes it when everything else is done.
2. `check` checks the pipelines and returns its results as XCom.
3. The `pipeline` task group runs once per check result:
   - `route` fails for a failed check, skips the rest for a skipped one, and otherwise chooses `transform_schema_ap` (when the pipeline has it) and `transform_edm`.
   - `transform_*` (QLever sidecar), `rdf2edm`, `describe` and `upload` (a dry run unless `upload` is true).
   - `upload_enabled` skips `record` unless `upload` is true.
   - `upload_validation_reports` copies the validation reports to the S3 mock, also when a transform failed, and `register_validation_reports` records where as an asset event.

Each pipeline writes to `output/<pipeline>/` and imports into `imports/<pipeline>/` on the volume. The tasks of the group show the pipeline name as map index once they ran; skipped tasks keep the number. The volumes, mounts and QLever sidecar are in `dags/loda/k8s.py`, which `.airflowignore` keeps from being parsed as a DAG.

## Validation reports

The reports of each run are in the S3 mock under `validation/<pipeline>/<run id>/`, per stage group. In the UI, the Assets page has an asset `validation-reports-<pipeline>` per pipeline; each of its events has the location of one run's reports in `extra`, under `reports` per stage group (`nde-schema-ap`, `edm`).

To list and download them, port-forward the S3 mock and open the listing in a browser:

```sh
kubectl -n airflow port-forward service/s3mock 9090:9090
```

http://localhost:9090/europeana?prefix=validation/ lists the files; append a key to the bucket URL to download one, such as `http://localhost:9090/europeana/validation/<pipeline>/<run id>/edm/<file>.nt`.

## Access the UI

```sh
kubectl -n airflow port-forward service/airflow-api-server 8080:8080
```

Then open http://localhost:8080 and log in as `admin` with password `admin`.

## Findings compared to Argo

- **Fan-out**: a mapped task group over the check results replaces Argo's `withParam`. It needs Airflow 3.4: on 3.2.2 (the chart's default) a pipeline that was skipped or failed also skipped the later steps of all other pipelines, because a task in a mapped group is only expanded after its trigger rule passed against every pipeline's upstream.
- **Parameters per pipeline**: a mapped argument cannot be passed into a pod's env vars (the provider turns them into `V1EnvVar`s before rendering), so the pods render their values from the check XCom by map index (`check_result()` in the DAG).
- **Sidecar**: `KubernetesPodOperator` has no sidecars, and with a regular second container it waits for the pod to end, which a sidecar never does. QLever therefore runs as a native Kubernetes sidecar (an init container with `restartPolicy: Always`), through `pod_template_dict`. Its logs are not in the task log. The task agent ignores the stop signal, so the pod only ends after its grace period; transform pods set it to 5 seconds instead of 30.
- **Volume**: there is no equivalent of `volumeClaimTemplates`. A setup task creates the claim and a teardown task deletes it, which needs the extra RBAC in `rbac.yaml`. Teardown tasks don't count for the state of the run.
- **Same node**: as with Argo, nothing pins the pods explicitly: the local-path volumes are bound to one node, so every pod that mounts them runs there. The `loda-provenance` volume, mounted by `check`, determines that node.
- **Parallelism**: Argo limits the pipelines running at once (`parallelism: 2`). `max_active_tis_per_dagrun` limits instances per task, so two pipelines can be transforming while others run `rdf2edm`.
- **Conditions**: Argo's `when:` expressions become two small Python tasks (`route`, `upload_enabled`) that show up in the graph.
- **Validation report**: Argo keeps it as an output artifact in its artifact repository, which its UI lists for download. Airflow has no artifact store: an asset only names data and carries a small `extra` per event. So a pod copies the reports to S3, and an asset event per pipeline points to them, which needs a Python task.
- **Deployment**: the DAG is Python code that must be in the image (or synced with git-sync), whereas the Argo template is a Kubernetes resource applied with `kubectl`. With the `LocalExecutor`, each running step holds a process in the scheduler pod while it watches its pod.

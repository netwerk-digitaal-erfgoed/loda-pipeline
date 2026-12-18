# Showcase

```sh
# Airflow
kubectl -n airflow port-forward service/airflow-api-server 8080:8080

# Argo Workflows
kubectl -n nde port-forward service/argo-server 2746:2746
```

## Comparison analysis

ft. Claude: https://claude.ai/artifact/YGmawYZ7RL2t8wRfa3SUNe#c307b0ba-b0bd

Summary: Argo is likely the better fit.
- Our current ecosystem does not really require Python
- Argo Workflows fit our current GitOps K8s environment quite nicely
- Argo's UI lends itself better for inspecting artifacts that come out of the pipelines
- Airflow is a bit more awkward when all tasks are run as K8sPods with sidecars

## Where does the data go?

Argo Workflows:
- workflows: live as kubernetes resources `kubectl -n nde get workflows`. For history runs add a DB.
- inter-task-coms: parameters in workflow resource
- artifacts: S3 store (minimal starter provides MinIO)

Airflow:
- workflows: Postgres
- inter-task-coms: XCom (uses Postgres)
- artifacts: n/a

## Deployment setup

See the example folder.

Per workflow:
- Set up a Helm chart for creating workflow-based cronjobs
- Add a workflow template

### Open question: definition split

With the proposed setup the workflow will need to be defined in the infrastructure repository. 
The actual definition of the workflow can contain quite some logic, which then becomes part of the infrastructure.
With the current state this is the easiest, and should maybe just be accepted.

An alternative would be to add a Flux (?) GitRepo and let that look at some repositories for their `WorkflowTemplate` resource.

### Open question: authentication

We should avoid cluster access to the workflow API, as they means every SURF tenant can access our workflow API.
Instead we should either:
- hand out tokens (not ideal)
- use some OIDC solution (if available)

### API-triggered runs

The Argo Server has a REST API, and you can submit a run from the WorkflowTemplate with one call:

```sh
curl -X POST "https://<argo-server>/api/v1/workflows/<namespace>/submit" \
-H "Authorization: $ARGO_TOKEN" \
-H "Content-Type: application/json" \
-d '{
    "resourceKind": "WorkflowTemplate",
    "resourceName": "loda-pipeline",
    "submitOptions": {
    "generateName": "loda-pipeline-",
    "parameters": ["pipeline=<name>", "upload=true"]
    }
}'
```

This is the same thing `argo submit --from workflowtemplate/loda-pipeline` does.

The token comes from a ServiceAccount, as described in Argo's access token guide:

1. Create a `ServiceAccount` for the caller (for example `loda-pipeline-submitter`) and a `Secret` of type `kubernetes.io/service-account-token` for it.
2. Give it a Role that allows get on workflowtemplates and create on workflows. Add get/list/watch on workflows if the caller should also poll the status.
3. Send the header as Authorization: Bearer <token>.
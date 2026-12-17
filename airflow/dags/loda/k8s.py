from kubernetes.client import models as k8s

NAMESPACE = "airflow"
PIPELINE_IMAGE = "loda-pipeline:local"
AWS_CLI_IMAGE = "amazon/aws-cli:2.44.2"

ENV_FROM = [k8s.V1EnvFromSource(config_map_ref=k8s.V1ConfigMapEnvSource(name="loda-pipeline-env"))]
SECURITY_CONTEXT = k8s.V1PodSecurityContext(run_as_user=1000, run_as_group=1000, fs_group=1000)

RUN_SLUG = (
    "{{ run_id | lower | replace('_', '-') | replace(':', '-') | replace('+', '-') | replace('.', '-') }}"
)
DATA_CLAIM = "loda-data-" + RUN_SLUG
DATA_CLAIM_YAML = (
    """
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: """
    + DATA_CLAIM
    + """
spec:
  accessModes: [ReadWriteOnce]
  resources:
    requests:
      storage: 50Gi
"""
)

DATA = k8s.V1Volume(
    name="data",
    persistent_volume_claim=k8s.V1PersistentVolumeClaimVolumeSource(claim_name=DATA_CLAIM),
)
PROVENANCE = k8s.V1Volume(
    name="provenance",
    persistent_volume_claim=k8s.V1PersistentVolumeClaimVolumeSource(claim_name="loda-provenance"),
)
TASK_AGENT = k8s.V1Volume(name="task-agent", empty_dir=k8s.V1EmptyDirVolumeSource())

OUTPUT_MOUNT = k8s.V1VolumeMount(name="data", mount_path="/app/output", sub_path="output")
IMPORTS_MOUNT = k8s.V1VolumeMount(name="data", mount_path="/app/imports", sub_path="imports")
PROVENANCE_MOUNT = k8s.V1VolumeMount(name="provenance", mount_path="/app/provenance")

QLEVER_SIDECAR = {
    "spec": {
        "containers": [{"name": "base"}],
        "initContainers": [
            {
                "name": "copy-task-agent",
                "image": "ghcr.io/ldelements/task-runner-http:0.1.0",
                "imagePullPolicy": "IfNotPresent",
                "command": ["cp", "/task-agent", "/agent/task-agent"],
                "volumeMounts": [{"name": "task-agent", "mountPath": "/agent"}],
            },
            {
                "name": "qlever",
                "image": "adfreiburg/qlever:commit-a14e0a0",
                "imagePullPolicy": "IfNotPresent",
                "restartPolicy": "Always",
                "command": ["/agent/task-agent"],
                "resources": {"limits": {"memory": "{{ params.qlever_memory_gb * 2 }}Gi"}},
                "volumeMounts": [
                    {"name": "task-agent", "mountPath": "/agent"},
                    {"name": "data", "mountPath": "/app/imports", "subPath": "imports"},
                ],
            },
        ],
    },
}

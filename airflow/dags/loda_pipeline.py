import json
from datetime import timedelta

from airflow.providers.cncf.kubernetes.operators.pod import KubernetesPodOperator
from airflow.providers.cncf.kubernetes.operators.resource import (
    KubernetesCreateResourceOperator,
    KubernetesDeleteResourceOperator,
)
from airflow.sdk import DAG, Asset, AssetAlias, Param, TriggerRule, task, task_group
from airflow.sdk.exceptions import AirflowFailException
from kubernetes.client import models as k8s

from loda.k8s import (
    AWS_CLI_IMAGE,
    DATA,
    DATA_CLAIM_YAML,
    ENV_FROM,
    IMPORTS_MOUNT,
    NAMESPACE,
    OUTPUT_MOUNT,
    PIPELINE_IMAGE,
    PROVENANCE,
    PROVENANCE_MOUNT,
    QLEVER_SIDECAR,
    RUN_SLUG,
    SECURITY_CONTEXT,
    TASK_AGENT,
)

CLI = "exec node pipeline/build/cli/index.js"


def check_result(field: str) -> str:
    return "{{ ti.xcom_pull(task_ids='check')[ti.map_index]." + field + " }}"


VALIDATION_BUCKET = "europeana"
VALIDATION_PREFIX = "validation/" + check_result("pipeline") + "/" + RUN_SLUG
VALIDATION_REPORTS = AssetAlias("validation-reports")


def pipeline_pod(task_id: str, script: str, **kwargs) -> KubernetesPodOperator:
    kwargs.setdefault("image", PIPELINE_IMAGE)
    kwargs.setdefault("cmds", ["/sbin/tini", "-s", "--", "sh", "-c"])
    kwargs.setdefault("image_pull_policy", "Never")
    return KubernetesPodOperator(
        task_id=task_id,
        name=task_id.replace("_", "-"),
        namespace=NAMESPACE,
        arguments=[script],
        env_from=ENV_FROM,
        security_context=SECURITY_CONTEXT,
        **kwargs,
    )


def transform(task_id: str, group: str, output_file: str, input_file: str = "", **kwargs):
    return pipeline_pod(
        task_id,
        f"""
        {CLI} transform --pipeline "$PIPELINE" --group {group} \\
          --inputDatasetFile "$DATASET_FILE" --outputFile "output/$PIPELINE/{output_file}" \\
          ${{INPUT_FILE:+--inputFile "$INPUT_FILE"}}
        """,
        env_vars={
            "PIPELINE": check_result("pipeline"),
            "DATASET_FILE": check_result("datasetFile"),
            "INPUT_FILE": input_file,
            "QLEVER_MEMORY_GB": "{{ params.qlever_memory_gb }}",
            "IMPORT_DIR": "imports/$(PIPELINE)",
            "STAGE_OUTPUT_DIR": "output/$(PIPELINE)/stages",
            "VALIDATION_OUTPUT_DIR": "output/$(PIPELINE)/validation",
        },
        volumes=[DATA, TASK_AGENT],
        volume_mounts=[OUTPUT_MOUNT, IMPORTS_MOUNT],
        pod_template_dict=QLEVER_SIDECAR,
        termination_grace_period=5,
        **kwargs,
    )


@task.branch
def route(result: dict):
    if result["status"] == "failed":
        raise AirflowFailException(f"Check of {result['pipeline']} failed: {result['error']}")
    if result["status"] != "ready":
        return None
    if "nde-schema-ap" in json.loads(result["groups"]):
        return ["pipeline.transform_schema_ap", "pipeline.transform_edm"]
    return ["pipeline.transform_edm"]


def upload_validation_reports() -> KubernetesPodOperator:
    return pipeline_pod(
        "upload_validation_reports",
        """
        [ -d "/app/output/$PIPELINE/validation" ] || exit 99
        export AWS_ACCESS_KEY_ID="$S3_ACCESS_KEY_ID" AWS_SECRET_ACCESS_KEY="$S3_SECRET_ACCESS_KEY"
        printf '[default]\\ns3 =\\n  addressing_style = path\\n' > "$AWS_CONFIG_FILE"
        exec aws --endpoint-url "$S3_ENDPOINT" s3 sync "/app/output/$PIPELINE/validation" "s3://$S3_BUCKET/$PREFIX"
        """,
        image=AWS_CLI_IMAGE,
        image_pull_policy="IfNotPresent",
        cmds=["sh", "-c"],
        env_vars={
            "PIPELINE": check_result("pipeline"),
            "PREFIX": VALIDATION_PREFIX,
            "S3_BUCKET": VALIDATION_BUCKET,
            "HOME": "/tmp",
            "AWS_CONFIG_FILE": "/tmp/aws-config",
            "AWS_DEFAULT_REGION": "us-east-1",
        },
        volumes=[DATA],
        volume_mounts=[OUTPUT_MOUNT],
        skip_on_exit_code=99,
        trigger_rule=TriggerRule.NONE_SKIPPED,
    )


@task(outlets=[VALIDATION_REPORTS])
def register_validation_reports(pipeline: str, groups: str, prefix: str, **context) -> None:
    location = f"s3://{VALIDATION_BUCKET}/{prefix}/"
    context["outlet_events"][VALIDATION_REPORTS].add(
        Asset(name=f"validation-reports-{pipeline}", uri=f"s3://{VALIDATION_BUCKET}/validation/{pipeline}/"),
        extra={"uri": location, "reports": {group: f"{location}{group}/" for group in json.loads(groups)}},
    )


@task.short_circuit
def upload_enabled(**context) -> bool:
    return context["params"]["upload"]


@task_group(group_id="pipeline", default_args={"map_index_template": check_result("pipeline")})
def pipeline_group(result):
    transform_schema_ap = transform("transform_schema_ap", "nde-schema-ap", "schema-ap.nt")
    transform_edm = transform(
        "transform_edm",
        "edm",
        "edm.nt",
        input_file=(
            "{% if 'nde-schema-ap' in ti.xcom_pull(task_ids='check')[ti.map_index].groups %}"
            "output/$(PIPELINE)/schema-ap.nt{% endif %}"
        ),
        trigger_rule=TriggerRule.NONE_FAILED_MIN_ONE_SUCCESS,
    )

    rdf2edm = pipeline_pod(
        "rdf2edm",
        'cd "/app/output/$PIPELINE" && exec /app/crawler/rdf2edm.sh -input_file edm.nt -output_file ./edm.xml.zip',
        image="{{ params.rdf2edm_image }}",
        cmds=["sh", "-c"],
        env_vars={"PIPELINE": check_result("pipeline")},
        container_resources=k8s.V1ResourceRequirements(
            limits={"memory": "{{ params.rdf2edm_memory_limit }}"}
        ),
        volumes=[DATA],
        volume_mounts=[OUTPUT_MOUNT],
    )

    describe = pipeline_pod(
        "describe",
        f"""
        {CLI} describe --pipeline "$PIPELINE" --datasetFile "$DATASET_FILE" \\
          --ntFile "output/$PIPELINE/edm.nt" --ntGzFile "output/$PIPELINE/edm.nt.gz" \\
          --edmXmlZipFile "output/$PIPELINE/edm.xml.zip" --descriptionFile "output/$PIPELINE/description.ttl"
        """,
        env_vars={"PIPELINE": check_result("pipeline"), "DATASET_FILE": check_result("datasetFile")},
        volumes=[DATA],
        volume_mounts=[OUTPUT_MOUNT],
    )

    upload = pipeline_pod(
        "upload",
        f"""
        if [ "$UPLOAD" = true ]; then set --; else set -- --dry-run; fi
        {CLI} upload --pipeline "$PIPELINE" \\
          --file-nt "output/$PIPELINE/edm.nt.gz" --file-xml "output/$PIPELINE/edm.xml.zip" \\
          --description "output/$PIPELINE/description.ttl" "$@"
        """,
        env_vars={"PIPELINE": check_result("pipeline"), "UPLOAD": "{{ params.upload | lower }}"},
        volumes=[DATA],
        volume_mounts=[OUTPUT_MOUNT],
    )

    record = pipeline_pod(
        "record",
        f'{CLI} record --pipeline "$PIPELINE" --fingerprint "$FINGERPRINT" --pipelineVersion "$PIPELINE_VERSION"',
        env_vars={
            "PIPELINE": check_result("pipeline"),
            "FINGERPRINT": check_result("sourceFingerprint"),
            "PIPELINE_VERSION": check_result("pipelineVersion"),
        },
        volumes=[PROVENANCE],
        volume_mounts=[PROVENANCE_MOUNT],
    )

    route(result) >> [transform_schema_ap, transform_edm]
    transform_schema_ap >> transform_edm >> rdf2edm >> describe >> upload
    upload >> upload_enabled() >> record
    (
        transform_edm
        >> upload_validation_reports()
        >> register_validation_reports(check_result("pipeline"), check_result("groups"), VALIDATION_PREFIX)
    )


with DAG(
    dag_id="loda_pipeline",
    schedule=None,
    catchup=False,
    default_args={"max_active_tis_per_dagrun": 2},
    params={  # pyright: ignore[reportArgumentType]
        "pipeline": Param("all", type="string", description="Name in pipelines.yaml, or all"),
        "upload": Param(False, type="boolean"),
        "rdf2edm_image": Param("loda-rdf2edm:local", type="string"),
        "qlever_memory_gb": Param(8, type="integer", minimum=1),
        "rdf2edm_memory_limit": Param("12Gi", type="string"),
    },
):
    create_volume = KubernetesCreateResourceOperator(
        task_id="create_volume", namespace=NAMESPACE, yaml_conf=DATA_CLAIM_YAML
    )
    delete_volume = KubernetesDeleteResourceOperator(
        task_id="delete_volume", namespace=NAMESPACE, yaml_conf=DATA_CLAIM_YAML
    )

    check = pipeline_pod(
        "check",
        f"""
        if [ "$PIPELINE" = all ]; then set --; else set -- --pipeline "$PIPELINE"; fi
        {CLI} check --outputFile /airflow/xcom/return.json "$@"
        """,
        env_vars={"PIPELINE": "{{ params.pipeline }}", "RDF2EDM_IMAGE": "{{ params.rdf2edm_image }}"},
        volumes=[DATA, PROVENANCE],
        volume_mounts=[OUTPUT_MOUNT, IMPORTS_MOUNT, PROVENANCE_MOUNT],
        do_xcom_push=True,
        execution_timeout=timedelta(minutes=30),
    )

    pipelines = pipeline_group.expand(result=check.output)
    create_volume >> check >> pipelines >> delete_volume.as_teardown(setups=create_volume)

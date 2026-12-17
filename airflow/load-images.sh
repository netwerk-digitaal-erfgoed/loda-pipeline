#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

cluster="${KIND_CLUSTER:-kind}"
platform="$(docker version --format '{{.Server.Os}}/{{.Server.Arch}}')"
images=(
  loda-airflow:local
  amazon/aws-cli:2.44.2
)

docker build -t loda-airflow:local .
docker pull --platform "$platform" amazon/aws-cli:2.44.2

for node in $(kind get nodes --name "$cluster"); do
  echo "Loading images into $node"
  docker save --platform "$platform" "${images[@]}" |
    docker exec -i "$node" ctr --namespace=k8s.io images import --digests --snapshotter=overlayfs -
done

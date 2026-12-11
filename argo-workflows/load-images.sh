#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

cluster="${KIND_CLUSTER:-kind}"
platform="$(docker version --format '{{.Server.Os}}/{{.Server.Arch}}')"
images=(
  loda-pipeline:local
  loda-rdf2edm:local
  adfreiburg/qlever:commit-a14e0a0
  ghcr.io/ldelements/task-runner-http:0.1.0
)

commit="$(git rev-parse --short HEAD)"
git diff --quiet HEAD || commit="$commit-dirty"

docker build -f pipeline/Dockerfile --build-arg GIT_COMMIT="$commit" -t loda-pipeline:local .
docker build -t loda-rdf2edm:local europeana-tools
docker pull --platform "$platform" adfreiburg/qlever:commit-a14e0a0
docker pull --platform "$platform" ghcr.io/ldelements/task-runner-http:0.1.0

for node in $(kind get nodes --name "$cluster"); do
  echo "Loading images into $node"
  docker save --platform "$platform" "${images[@]}" |
    docker exec -i "$node" ctr --namespace=k8s.io images import --digests --snapshotter=overlayfs -
done

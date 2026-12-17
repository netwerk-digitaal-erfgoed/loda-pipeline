{{- define "nde-workflow.fullname" -}}
{{- .Values.fullnameOverride | default .Release.Name | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "nde-workflow.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
app.kubernetes.io/name: {{ include "nde-workflow.fullname" . }}
app: {{ include "nde-workflow.fullname" . }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{/*
Flux resource name for an image: the release name for app, else <fullname>-<name>.
*/}}
{{- define "nde-workflow.fluxName" -}}
{{- $fullname := include "nde-workflow.fullname" (index . 0) -}}
{{- $name := index . 1 -}}
{{- eq $name "app" | ternary $fullname (printf "%s-%s" $fullname $name) -}}
{{- end }}

{{- define "nde-workflow.imageApiVersion" -}}
{{- if .Capabilities.APIVersions.Has "image.toolkit.fluxcd.io/v1" -}}
image.toolkit.fluxcd.io/v1
{{- else -}}
image.toolkit.fluxcd.io/v1beta2
{{- end -}}
{{- end }}

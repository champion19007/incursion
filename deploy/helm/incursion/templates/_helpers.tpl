{{- define "incursion.name" -}}{{ .Release.Name | trunc 63 | trimSuffix "-" }}{{- end }}
{{- define "incursion.labels" -}}
app.kubernetes.io/name: incursion
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}
{{- define "incursion.image" -}}{{ .Values.image.repository }}:{{ .Values.image.tag | default .Chart.AppVersion }}{{- end }}
{{- define "incursion.env" -}}
envFrom:
  - configMapRef: { name: {{ include "incursion.name" . }} }
  {{- if or .Values.secrets .Values.existingSecret }}
  - secretRef: { name: {{ .Values.existingSecret | default (include "incursion.name" .) }} }
  {{- end }}
{{- end }}

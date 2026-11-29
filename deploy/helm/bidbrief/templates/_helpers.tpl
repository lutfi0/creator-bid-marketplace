{{- define "bidbrief.name" -}}
{{- .Release.Name | trunc 40 | trimSuffix "-" -}}
{{- end -}}

{{- define "bidbrief.labels" -}}
app.kubernetes.io/name: bidbrief
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version }}
{{- end -}}

{{- define "bidbrief.selector" -}}
app.kubernetes.io/name: bidbrief
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}

{{- define "bidbrief.databaseSecret" -}}
{{- if .Values.postgres.externalUrlSecret -}}
{{ .Values.postgres.externalUrlSecret }}
{{- else -}}
{{ include "bidbrief.name" . }}-database
{{- end -}}
{{- end -}}

{{- define "bidbrief.ledgerUrl" -}}
{{- if .Values.ledger.url -}}
{{ .Values.ledger.url }}
{{- else -}}
http://{{ include "bidbrief.name" . }}-ledger:3068
{{- end -}}
{{- end -}}

{{/* Environment shared by the server, the setup step and the worker. */}}
{{- define "bidbrief.appEnv" -}}
- name: DATABASE_URL
  valueFrom:
    secretKeyRef:
      name: {{ include "bidbrief.databaseSecret" . }}
      key: DATABASE_URL
- name: LEDGER_URL
  value: {{ include "bidbrief.ledgerUrl" . | quote }}
- name: LEDGER_NAME
  value: {{ .Values.ledger.name | quote }}
- name: PLATFORM_FEE_BPS
  value: {{ .Values.server.platformFeeBps | quote }}
- name: DEMO_ACCESS
  value: {{ .Values.demoAccess | quote }}
{{- if .Values.payments.bundled }}
- name: PAYSIM_URL
  value: "http://{{ include "bidbrief.name" . }}-paysim:4242"
- name: PAYSIM_API_KEY
  value: {{ .Values.payments.apiKey | quote }}
- name: PAYMENT_WEBHOOK_SECRET
  value: {{ .Values.payments.webhookSecret | quote }}
{{- end }}
{{- if .Values.payments.trustedGeoHeader }}
- name: TRUSTED_GEO_HEADER
  value: {{ .Values.payments.trustedGeoHeader | quote }}
{{- end }}
- name: REVIEW_AUTO_APPROVE_DAYS
  value: {{ .Values.review.autoApproveDays | quote }}
{{- if .Values.assistant.apiKeySecret }}
- name: ASSISTANT_API_KEY
  valueFrom:
    secretKeyRef:
      name: {{ .Values.assistant.apiKeySecret }}
      key: ASSISTANT_API_KEY
{{- end }}
{{- if .Values.assistant.model }}
- name: ASSISTANT_MODEL
  value: {{ .Values.assistant.model | quote }}
{{- end }}
- name: ASSISTANT_MONTHLY_REQUESTS
  value: {{ .Values.assistant.monthlyRequests | quote }}
- name: REPORT_INTERVAL_DAYS
  value: {{ .Values.reports.intervalDays | quote }}
{{- end -}}

{{- define "bidbrief.containerSecurity" -}}
allowPrivilegeEscalation: false
readOnlyRootFilesystem: true
runAsNonRoot: true
# The images run as the "node" user. Kubernetes needs the number to check it is not root.
runAsUser: 1000
runAsGroup: 1000
capabilities:
  drop: ["ALL"]
{{- end -}}

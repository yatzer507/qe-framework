#!/usr/bin/env bash
# Prueba de humo del Jenkins del agente: manda el mismo evento que Jira Automation y espera el resultado.
# Con SIMULACION=true (por defecto) el pipeline usa el simulador de Kiro y no toca GitHub ni Jira.
#   JENKINS_URL=http://localhost:8080 JENKINS_ADMIN_PASSWORD=... JIRA_WEBHOOK_TOKEN=... ./jenkins/smoke.sh [SCRUM-11] [Por hacer]
set -euo pipefail
url="${JENKINS_URL:-http://localhost:8080}"; url="${url%/}"
clave="${1:-SCRUM-11}"; estado="${2:-Por hacer}"
job="${JENKINS_JOB:-qalidai-qa-kiro}"
auth=(-u "admin:${JENKINS_ADMIN_PASSWORD:?define JENKINS_ADMIN_PASSWORD}")
token="${JIRA_WEBHOOK_TOKEN:?define JIRA_WEBHOOK_TOKEN}"

ultima() { curl -fsS "${auth[@]}" "$url/job/$job/api/json?tree=lastBuild[number]" | jq -r '.lastBuild.number // 0'; }
antes="$(ultima)"

echo "→ Webhook como Jira: $clave → $estado"
curl -fsS -X POST "$url/generic-webhook-trigger/invoke" \
  -H "Authorization: Bearer $token" -H 'Content-Type: application/json' \
  -d "{\"issue\":{\"key\":\"$clave\",\"fields\":{\"status\":{\"name\":\"$estado\"}}}}" | jq -c .

echo "→ Esperando la corrida nueva (la simulación se pide con el parámetro SIMULACION del job)"
for _ in $(seq 1 60); do
  n="$(ultima)"; [ "$n" -gt "$antes" ] && break; sleep 2
done
[ "$n" -gt "$antes" ] || { echo "El webhook no creó una corrida"; exit 1; }
for _ in $(seq 1 180); do
  r="$(curl -fsS "${auth[@]}" "$url/job/$job/$n/api/json?tree=result,building,displayName,description")"
  [ "$(jq -r .building <<<"$r")" = false ] && break; sleep 5
done
jq -c . <<<"$r"
curl -fsS "${auth[@]}" "$url/job/$job/$n/consoleText" | tail -n 25
[ "$(jq -r .result <<<"$r")" = SUCCESS ]

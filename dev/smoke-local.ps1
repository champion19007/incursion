$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$taskDevMount = "${PSScriptRoot}:/local-dev"

docker compose -p plane-local -f docker-compose-local.yml -f docker-compose.product.yml up -d --no-deps --no-build --wait --wait-timeout 600 api
if ($LASTEXITCODE -ne 0) { throw 'The local API did not become healthy.' }
docker compose -p plane-local -f docker-compose-local.yml -f docker-compose.product.yml run --rm --no-deps -v $taskDevMount api python /local-dev/smoke_api.py
if ($LASTEXITCODE -ne 0) { throw 'The local API smoke test failed.' }

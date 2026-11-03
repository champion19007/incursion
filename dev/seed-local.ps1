$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $taskRoot
$taskDevMount = "${PSScriptRoot}:/local-dev"
docker compose -p plane-local -f docker-compose-local.yml -f docker-compose.product.yml run --rm --no-deps -v $taskDevMount -e ALLOW_LOCAL_DEMO=1 api python manage.py shell --settings=plane.settings.local -c "exec(open('/local-dev/seed_demo.py').read())"
if ($LASTEXITCODE -ne 0) { throw 'Local demo setup failed. No existing administrator password was changed.' }

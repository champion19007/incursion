param([switch]$SkipInstall, [switch]$Stable)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

function Assert-NativeSuccess([string]$Step) {
    if ($LASTEXITCODE -ne 0) { throw "$Step failed. See the command output above." }
}

docker info --format '{{.ServerVersion}}'
if ($LASTEXITCODE -ne 0) {
    docker desktop start
    Assert-NativeSuccess 'Starting Docker Desktop'
}

python dev/bootstrap_local.py
Assert-NativeSuccess 'Preparing local configuration'

if (-not $SkipInstall) {
    pnpm install --frozen-lockfile
    Assert-NativeSuccess 'Installing dependencies'
}

docker compose -p plane-local -f docker-compose-local.yml -f docker-compose.product.yml build api
Assert-NativeSuccess 'Building the backend'
docker compose -p plane-local -f docker-compose-local.yml -f docker-compose.product.yml up -d --no-build --wait --wait-timeout 600
Assert-NativeSuccess 'Starting the backend'

Write-Host 'Backend services are healthy and database migrations completed.'

Write-Host 'Admin setup: http://localhost:3001/god-mode/'
Write-Host 'Application: http://localhost:3000'
Write-Host 'Keep this terminal open. Press Ctrl+C to stop the frontend.'
if ($Stable) {
    pnpm exec turbo run build --filter=web --concurrency=2
    Assert-NativeSuccess 'Building the application preview'
    pnpm --filter web start
    Assert-NativeSuccess 'Running the application preview'
    exit
}
pnpm exec turbo run dev --filter=web --filter=admin --filter=live --concurrency=4
Assert-NativeSuccess 'Running the frontend'

$ErrorActionPreference = 'Stop'
$projectDirectory = Split-Path -Parent $PSScriptRoot
& node (Join-Path $projectDirectory 'apps/web/publish-preview.mjs')
if ($LASTEXITCODE -ne 0) { throw 'Publishing the local preview failed.' }

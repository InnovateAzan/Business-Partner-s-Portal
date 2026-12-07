# Builds and runs the GL Date Oracle adapter locally. Reads backend\GlDateAdapter\.env into the process environment.
Set-Location "$PSScriptRoot\backend\GlDateAdapter"
if (-not (Test-Path ".env")) { Copy-Item ".env.example" ".env"; Write-Host "Created .env from .env.example - fill the values and run again." -ForegroundColor Yellow; exit 1 }
Get-Content ".env" | ForEach-Object {
  if ($_ -match '^\s*([^#=\s][^=]*)=(.*)$') { [Environment]::SetEnvironmentVariable($Matches[1].Trim(), $Matches[2].Trim(), "Process") }
}
dotnet build
if ($LASTEXITCODE -ne 0) { throw "dotnet build failed" }
dotnet run --no-build

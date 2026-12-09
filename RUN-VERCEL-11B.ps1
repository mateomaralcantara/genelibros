$ErrorActionPreference = "Stop"

Set-Location "C:\Users\martin\Desktop\VSC\BestS\geneBestSeller"

Get-Content ".env.local" | ForEach-Object {

    $Line = $_.Trim()

    if (-not $Line -or $Line.StartsWith("#")) {
        return
    }

    if ($Line -match '^([A-Za-z_][A-Za-z0-9_]*)=(.*)$') {

        $Name  = $Matches[1]
        $Value = $Matches[2].Trim()

        if (
            ($Value.StartsWith('"') -and $Value.EndsWith('"')) -or
            ($Value.StartsWith("'") -and $Value.EndsWith("'"))
        ) {
            $Value = $Value.Substring(1, $Value.Length - 2)
        }

        [Environment]::SetEnvironmentVariable(
            $Name,
            $Value,
            "Process"
        )
    }
}

$Required = @(
    "GEMINI_API_KEY",
    "SUPABASE_URL",
    "SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "REFINERY_DEEP_MODEL"
)

Write-Host ""
Write-Host "=== GENELIBROS SERVER-SIDE ===" -ForegroundColor Cyan

foreach ($Name in $Required) {

    $Value = [Environment]::GetEnvironmentVariable($Name, "Process")

    if (-not $Value) {
        throw "FALTA: $Name"
    }

    Write-Host "[OK] $Name" -ForegroundColor Green
}

Write-Host ""
Write-Host "Iniciando Vercel Dev..." -ForegroundColor Cyan

npx.cmd --yes vercel@latest dev --listen 3000

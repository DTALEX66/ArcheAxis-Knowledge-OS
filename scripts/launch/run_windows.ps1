$ErrorActionPreference = "Stop"
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot "..\..")).Path
if ($args.Count -gt 0) {
    if ($args[0] -ceq "--help") {
        Get-Content -LiteralPath (Join-Path $repo "scripts/runtime/launcher_help.txt")
        exit 0
    }
    [Console]::Error.WriteLine("Unknown option. Use --help for usage.")
    exit 2
}
[Console]::Error.WriteLine("Legacy Python HTTP service only. Use --help for desktop instructions.")
$runtime = Join-Path $repo ".project-local\task-runtime"
$cache = Join-Path $repo ".project-local\cache"
$env:TEMP = Join-Path $runtime "tmp"
$env:TMP = $env:TEMP
$env:TMPDIR = $env:TEMP
$env:PIP_CACHE_DIR = Join-Path $cache "pip"
$env:UV_CACHE_DIR = Join-Path $cache "uv"
New-Item -ItemType Directory -Force -Path $env:TEMP, $env:PIP_CACHE_DIR, $env:UV_CACHE_DIR | Out-Null
$uvCommand = Get-Command uv -CommandType Application -ErrorAction SilentlyContinue
if (-not $uvCommand -and $env:LOCALAPPDATA) {
    $uvCandidate = Join-Path $env:LOCALAPPDATA "hermes\bin\uv.exe"
    if (Test-Path -LiteralPath $uvCandidate -PathType Leaf) { $uvCommand = Get-Item -LiteralPath $uvCandidate }
}
if (-not $uvCommand) { throw "uv executable is required; add uv to PATH or install the approved project toolchain" }
$uv = if ($uvCommand -is [string]) { $uvCommand }
      elseif ($uvCommand.Source) { $uvCommand.Source }
      else { $uvCommand.FullName }
$python = Join-Path $repo ".venv\Scripts\python.exe"
Push-Location -LiteralPath $repo
try {
    if (-not (Test-Path -LiteralPath $python -PathType Leaf)) {
        & $uv venv (Join-Path $repo ".venv")
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
    & $uv pip install --python $python -r (Join-Path $repo "requirements.txt")
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    & $python (Join-Path $repo "scripts\runtime\dev.py") -- $python -m app.runtime_entrypoint core
    exit $LASTEXITCODE
} finally {
    Pop-Location
}

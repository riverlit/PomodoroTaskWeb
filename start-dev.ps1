param(
  [int]$Port = 8080
)

$WebRoot = Join-Path $PSScriptRoot "web"
Write-Host "Starting PomodoroTaskWeb dev server at http://localhost:$Port" -ForegroundColor Cyan
Write-Host "Serving directory: $WebRoot" -ForegroundColor DarkGray
Write-Host "Press Ctrl+C to stop." -ForegroundColor Yellow

if (Get-Command python -ErrorAction SilentlyContinue) {
  python -m http.server $Port --directory $WebRoot
} elseif (Get-Command py -ErrorAction SilentlyContinue) {
  py -m http.server $Port --directory $WebRoot
} elseif (Get-Command npx -ErrorAction SilentlyContinue) {
  npx --yes serve -l $Port $WebRoot
} else {
  Write-Error "Neither Python nor Node (npx) was found in PATH. Please install Python 3 or Node.js."
}

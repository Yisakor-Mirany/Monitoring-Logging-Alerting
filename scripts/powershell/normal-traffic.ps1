<#
.SYNOPSIS
    Normal (healthy) background traffic for the observability demo.
.DESCRIPTION
    Sends roughly 5 requests/second: ~92% GET /api/fast, ~3% GET /api/slow and ~5% GET /api/error
    (intermittent). This mix should NOT trigger HighErrorRate or HighLatency.
.PARAMETER BaseUrl
    Application URL. Default: http://localhost:3000
.PARAMETER DurationSeconds
    How long to run. 0 (default) = until Ctrl+C.
.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\scripts\powershell\normal-traffic.ps1
.NOTES
    Stop safely with Ctrl+C. The summary is printed and the HTTP client is disposed.
#>
[CmdletBinding()]
param(
    [string]$BaseUrl = 'http://localhost:3000',
    [ValidateRange(0, 86400)][int]$DurationSeconds = 0
)

. (Join-Path $PSScriptRoot 'Common.ps1')

$BaseUrl = $BaseUrl.TrimEnd('/')
$client = New-TrafficClient
Assert-AppReachable -Client $client -BaseUrl $BaseUrl

$stats = @{}
$random = New-Object System.Random
$stopwatch = [System.Diagnostics.Stopwatch]::StartNew()
$label = if ($DurationSeconds -eq 0) { 'until Ctrl+C' } else { "${DurationSeconds}s" }
Write-Host "Normal traffic -> $BaseUrl (duration: $label)"

try {
    while (Test-KeepRunning -Stopwatch $stopwatch -DurationSeconds $DurationSeconds) {
        $roll = $random.Next(0, 100)
        if ($roll -lt 92) { $path = '/api/fast' }
        elseif ($roll -lt 95) { $path = '/api/slow' }
        else { $path = '/api/error' }
        Invoke-TrafficBatch -Client $client -Urls @("$BaseUrl$path") -Stats $stats
        Write-TrafficProgress -Stats $stats -Stopwatch $stopwatch
        Start-Sleep -Milliseconds 200
    }
} finally {
    Write-TrafficSummary -Stats $stats -Stopwatch $stopwatch
    $client.Dispose()
}

<#
.SYNOPSIS
    Sustained HTTP 500 traffic to trigger the HighErrorRate alert.
.DESCRIPTION
    Calls the deterministic GET /api/error?force=true endpoint about 8-10 times per second.
    HighErrorRate should become PENDING within ~10-20s and FIRING about 30s later.
.PARAMETER BaseUrl
    Application URL. Default: http://localhost:3000
.PARAMETER DurationSeconds
    How long to run. Default: 180.
.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\scripts\powershell\error-traffic.ps1 -DurationSeconds 180
.NOTES
    Stop safely with Ctrl+C. The summary is printed and the HTTP client is disposed.
#>
[CmdletBinding()]
param(
    [string]$BaseUrl = 'http://localhost:3000',
    [ValidateRange(1, 86400)][int]$DurationSeconds = 180
)

. (Join-Path $PSScriptRoot 'Common.ps1')

$BaseUrl = $BaseUrl.TrimEnd('/')
$client = New-TrafficClient
Assert-AppReachable -Client $client -BaseUrl $BaseUrl

$stats = @{}
$stopwatch = [System.Diagnostics.Stopwatch]::StartNew()
Write-Host "Error traffic -> $BaseUrl/api/error?force=true for ${DurationSeconds}s (watch http://localhost:9090/alerts)"

try {
    while (Test-KeepRunning -Stopwatch $stopwatch -DurationSeconds $DurationSeconds) {
        Invoke-TrafficBatch -Client $client -Urls @("$BaseUrl/api/error?force=true") -Stats $stats
        Write-TrafficProgress -Stats $stats -Stopwatch $stopwatch
        Start-Sleep -Milliseconds 100
    }
} finally {
    Write-TrafficSummary -Stats $stats -Stopwatch $stopwatch
    $client.Dispose()
}

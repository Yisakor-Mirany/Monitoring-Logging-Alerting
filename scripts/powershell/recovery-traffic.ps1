<#
.SYNOPSIS
    Healthy recovery traffic after an error or latency incident.
.DESCRIPTION
    Sends about 5 GET /api/fast requests per second. Run it after stopping the error/latency
    scripts: once the 1-minute windows no longer contain bad traffic (about 60-90s) the alerts
    return to INACTIVE and Alertmanager sends a "resolved" notification.
.PARAMETER BaseUrl
    Application URL. Default: http://localhost:3000
.PARAMETER DurationSeconds
    How long to run. Default: 120.
.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\scripts\powershell\recovery-traffic.ps1
.NOTES
    Stop safely with Ctrl+C. The summary is printed and the HTTP client is disposed.
#>
[CmdletBinding()]
param(
    [string]$BaseUrl = 'http://localhost:3000',
    [ValidateRange(1, 86400)][int]$DurationSeconds = 120
)

. (Join-Path $PSScriptRoot 'Common.ps1')

$BaseUrl = $BaseUrl.TrimEnd('/')
$client = New-TrafficClient
Assert-AppReachable -Client $client -BaseUrl $BaseUrl

$stats = @{}
$stopwatch = [System.Diagnostics.Stopwatch]::StartNew()
Write-Host "Recovery traffic -> $BaseUrl/api/fast for ${DurationSeconds}s"

try {
    while (Test-KeepRunning -Stopwatch $stopwatch -DurationSeconds $DurationSeconds) {
        Invoke-TrafficBatch -Client $client -Urls @("$BaseUrl/api/fast") -Stats $stats
        Write-TrafficProgress -Stats $stats -Stopwatch $stopwatch
        Start-Sleep -Milliseconds 200
    }
} finally {
    Write-TrafficSummary -Stats $stats -Stopwatch $stopwatch
    $client.Dispose()
}

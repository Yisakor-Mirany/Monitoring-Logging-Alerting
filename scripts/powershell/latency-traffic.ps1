<#
.SYNOPSIS
    Sustained high-latency traffic to trigger the HighLatency alert.
.DESCRIPTION
    Sends batches of -Concurrency parallel GET /api/slow requests (~800ms each), giving about
    10 requests/second with the default of 8. p95 latency rises far above 500ms.
    HighLatency should become PENDING within ~10-20s and FIRING about 30s later.
.PARAMETER BaseUrl
    Application URL. Default: http://localhost:3000
.PARAMETER DurationSeconds
    How long to run. Default: 180.
.PARAMETER Concurrency
    Parallel requests per batch. Default: 8.
.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .\scripts\powershell\latency-traffic.ps1 -DurationSeconds 180
.NOTES
    Stop safely with Ctrl+C (it takes effect when the current batch, at most ~1s, completes).
#>
[CmdletBinding()]
param(
    [string]$BaseUrl = 'http://localhost:3000',
    [ValidateRange(1, 86400)][int]$DurationSeconds = 180,
    [ValidateRange(1, 50)][int]$Concurrency = 8
)

. (Join-Path $PSScriptRoot 'Common.ps1')

$BaseUrl = $BaseUrl.TrimEnd('/')
$client = New-TrafficClient
Assert-AppReachable -Client $client -BaseUrl $BaseUrl

$stats = @{}
$urls = @(1..$Concurrency | ForEach-Object { "$BaseUrl/api/slow" })
$stopwatch = [System.Diagnostics.Stopwatch]::StartNew()
Write-Host "Latency traffic -> $BaseUrl/api/slow x $Concurrency concurrent for ${DurationSeconds}s (watch http://localhost:9090/alerts)"

try {
    while (Test-KeepRunning -Stopwatch $stopwatch -DurationSeconds $DurationSeconds) {
        Invoke-TrafficBatch -Client $client -Urls $urls -Stats $stats
        Write-TrafficProgress -Stats $stats -Stopwatch $stopwatch
    }
} finally {
    Write-TrafficSummary -Stats $stats -Stopwatch $stopwatch
    $client.Dispose()
}

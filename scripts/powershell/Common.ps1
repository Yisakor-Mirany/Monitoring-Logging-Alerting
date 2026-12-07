# Shared helpers for the PowerShell traffic scripts. Dot-sourced by each script; do not run directly.
# Compatible with Windows PowerShell 5.1 and PowerShell 7+.

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Net.Http

function New-TrafficClient {
    # HttpClient is used instead of Invoke-WebRequest because it does not throw on HTTP 500,
    # supports concurrent requests, and behaves the same on PowerShell 5.1 and 7.
    $handler = New-Object System.Net.Http.HttpClientHandler
    $handler.UseProxy = $false          # always talk to localhost directly
    $client = New-Object System.Net.Http.HttpClient -ArgumentList $handler
    $client.Timeout = [TimeSpan]::FromSeconds(15)
    return $client
}

function Test-AppReachable {
    param([System.Net.Http.HttpClient]$Client, [string]$BaseUrl)
    try {
        $response = $Client.GetAsync("$BaseUrl/health").GetAwaiter().GetResult()
        $ok = $response.IsSuccessStatusCode
        $response.Dispose()
        return $ok
    } catch {
        return $false
    }
}

function Assert-AppReachable {
    param([System.Net.Http.HttpClient]$Client, [string]$BaseUrl)
    if (-not (Test-AppReachable -Client $Client -BaseUrl $BaseUrl)) {
        Write-Host "ERROR: $BaseUrl/health is not reachable. Start the stack first: docker compose up -d --build" -ForegroundColor Red
        $Client.Dispose()
        exit 1
    }
}

# Sends all URLs concurrently, waits for every response and tallies status codes in $Stats.
function Invoke-TrafficBatch {
    param(
        [System.Net.Http.HttpClient]$Client,
        [string[]]$Urls,
        [hashtable]$Stats
    )
    $tasks = @()
    foreach ($url in $Urls) {
        $tasks += $Client.GetAsync($url)
    }
    foreach ($task in $tasks) {
        $code = 'ERR'
        try {
            $response = $task.GetAwaiter().GetResult()
            $code = [string][int]$response.StatusCode
            $response.Dispose()
        } catch {
            $code = 'ERR'
        }
        if ($Stats.ContainsKey($code)) { $Stats[$code]++ } else { $Stats[$code] = 1 }
    }
}

function Get-RequestCount {
    param([hashtable]$Stats)
    $total = 0
    foreach ($value in $Stats.Values) { $total += $value }
    return $total
}

function Write-TrafficProgress {
    param([hashtable]$Stats, [System.Diagnostics.Stopwatch]$Stopwatch)
    $elapsed = [int]$Stopwatch.Elapsed.TotalSeconds
    Write-Host -NoNewline ("`r[{0,4}s] requests sent: {1}" -f $elapsed, (Get-RequestCount -Stats $Stats))
}

function Write-TrafficSummary {
    param([hashtable]$Stats, [System.Diagnostics.Stopwatch]$Stopwatch)
    $elapsed = [int]$Stopwatch.Elapsed.TotalSeconds
    Write-Host ''
    Write-Host ("---- Summary: {0} requests in {1}s ----" -f (Get-RequestCount -Stats $Stats), $elapsed)
    foreach ($key in ($Stats.Keys | Sort-Object)) {
        Write-Host ("  HTTP {0}: {1}" -f $key, $Stats[$key])
    }
}

# True while the script should keep sending traffic (0 = run until Ctrl+C).
function Test-KeepRunning {
    param([System.Diagnostics.Stopwatch]$Stopwatch, [int]$DurationSeconds)
    return ($DurationSeconds -eq 0) -or ($Stopwatch.Elapsed.TotalSeconds -lt $DurationSeconds)
}

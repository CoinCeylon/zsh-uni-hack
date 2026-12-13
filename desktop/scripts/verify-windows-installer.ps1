$ErrorActionPreference = 'Stop'

function Wait-ForLocalResponse($Process, $Request) {
    $deadline = [DateTime]::UtcNow.AddSeconds(30)
    do {
        if ($Process.HasExited) { throw "Process $($Process.Id) exited with code $($Process.ExitCode) before responding." }
        try {
            $response = Invoke-RestMethod @Request -TimeoutSec 2
            return $response
        } catch {
            $lastError = $_
            Start-Sleep -Milliseconds 300
        }
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "No response from $($Request.Uri). $lastError"
}

$desktop = (Resolve-Path "$PSScriptRoot/..").Path
$frontend = (Resolve-Path "$desktop/../frontend").Path
$package = Get-Content "$desktop/package.json" -Raw | ConvertFrom-Json
$installer = Get-Item "$desktop/release/$($package.productName) Setup $($package.version).exe"
if ($env:EXPECT_SIGNED_INSTALLER -eq 'true' -and (Get-AuthenticodeSignature -LiteralPath $installer.FullName).Status -ne 'Valid') {
    throw 'Windows could not validate the installer Authenticode signature.'
}

$smokeDir = Join-Path $env:RUNNER_TEMP "cybershield-windows-$PID"
$installDir = Join-Path $smokeDir 'install'
$profile = New-Item -Path (Join-Path $smokeDir 'profile') -ItemType Directory -Force
$env:CYBERSHIELD_COMPANION_PROFILE = $profile.FullName
$env:CYBERSHIELD_ORIGIN = 'http://127.0.0.1:3000'
$installation = Start-Process -FilePath $installer.FullName -ArgumentList '/S', "/D=$installDir" -PassThru -WindowStyle Hidden
if (!$installation.WaitForExit(180000)) { $installation.Kill(); throw 'The Windows installer timed out.' }
if ($installation.ExitCode) { throw "The Windows installer exited with code $($installation.ExitCode)." }

$companion = $null
$web = $null
try {
    $app = Get-Item "$installDir/$($package.productName).exe"
    $companion = Start-Process -FilePath $app.FullName -PassThru -WindowStyle Hidden
    $statusRequest = @{
        Uri = 'http://127.0.0.1:6301/status'
        Method = 'Post'
        Headers = @{ Origin = $env:CYBERSHIELD_ORIGIN }
        ContentType = 'application/json'
        Body = '{}'
    }
    $initial = Wait-ForLocalResponse $companion $statusRequest
    if (!$initial.ready -or $null -ne $initial.commitment) { throw 'The bundled member prover did not start with a fresh device credential.' }

    $command = Get-Item 'HKCU:\Software\Classes\cybershield-companion\shell\open\command'
    if (!$command.GetValue('').Contains($app.FullName, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'The Windows setup link did not register the installed companion.'
    }

    $enrollmentRequest = $statusRequest.Clone()
    $enrollmentRequest.Uri = 'http://127.0.0.1:6301/enrollment'
    $enrollment = Invoke-RestMethod @enrollmentRequest -TimeoutSec 5
    $stored = Invoke-RestMethod @statusRequest -TimeoutSec 5
    if ($enrollment.commitment -cnotmatch '^[0-9a-f]{64}$' -or $stored.commitment -cne $enrollment.commitment) {
        throw 'The installed companion could not create and reload its Windows device credential.'
    }

    $env:COMPANION_RELEASE_DIR = $installer.DirectoryName
    $env:TEST_WINDOWS_INSTALLER_FILE = $installer.FullName
    $env:TEST_BASE_URL = $env:CYBERSHIELD_ORIGIN
    $web = Start-Process -FilePath (Get-Command node).Source -WorkingDirectory $frontend `
        -ArgumentList 'node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', '3000' `
        -WindowStyle Hidden -PassThru
    Wait-ForLocalResponse $web @{ Uri = "$env:TEST_BASE_URL/api/companion" } | Out-Null
    node --test --test-name-pattern 'advertises and serves the built Windows installer' "$frontend/tests/workspace.test.mjs"
    if ($LASTEXITCODE) { throw 'The web app did not serve the Windows installer as built.' }
} finally {
    foreach ($process in @($web, $companion)) {
        if ($null -ne $process -and !$process.HasExited) { Stop-Process -Id $process.Id }
    }
}

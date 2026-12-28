# setup_network.ps1
# Configures environment-specific Android networking in gitignored focus_shield/local.properties
# without hardcoding local IPs or expired tunnel URLs in tracked source files.

$ErrorActionPreference = "Stop"

$gradleDir = Join-Path $PSScriptRoot "focus_shield"
$localPropsPath = Join-Path $gradleDir "local.properties"

if (-not (Test-Path $gradleDir)) {
    Write-Host "Could not find Android project at $gradleDir." -ForegroundColor Red
    Exit 1
}

Write-Host "=============================================" -ForegroundColor Cyan
Write-Host "     Focus Shield Network Configurator       " -ForegroundColor Cyan
Write-Host "=============================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "1) Local Wi-Fi / Physical Phone + Emulator (recommended: writes focus.shield.lan.host in local.properties)"
Write-Host "2) USB ADB Reverse Only (maps device tcp:5000 -> laptop 127.0.0.1:5000)"
Write-Host ""

$choice = Read-Host "Select option (1 or 2)"

function Upsert-Property($file, $key, $value) {
    $lines = if (Test-Path $file) { Get-Content $file } else { @() }
    $updated = $false
    $out = foreach ($line in $lines) {
        if ($line -match "^$([regex]::Escape($key))=") {
            $updated = $true
            "$key=$value"
        } else {
            $line
        }
    }
    if (-not $updated) {
        $out += "$key=$value"
    }
    Set-Content -Path $file -Value $out -Encoding UTF8
}

if ($choice -eq "1") {
    $wifiIp = (Get-NetIPAddress -AddressFamily IPv4 |
        Where-Object { $_.InterfaceAlias -notmatch 'Loopback|vEthernet' -and $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
        Select-Object -First 1).IPAddress

    if (-not $wifiIp) {
        $wifiIp = Read-Host "Enter your laptop Wi-Fi IPv4 address (e.g. 192.168.1.50)"
    } else {
        Write-Host "Detected laptop LAN IPv4: $wifiIp" -ForegroundColor Green
    }

    Upsert-Property $localPropsPath "focus.shield.lan.host" $wifiIp
    Upsert-Property $localPropsPath "focus.shield.lan.port" "5000"
    Upsert-Property $localPropsPath "focus.shield.api.url" ""

    Write-Host "Updated gitignored $localPropsPath -> emulator uses http://10.0.2.2:5000/api/ and physical phone uses http://${wifiIp}:5000/api/" -ForegroundColor Cyan

    Push-Location $gradleDir
    try {
        .\gradlew.bat assembleDebug
        Write-Host "Built focus_shield\app\build\outputs\apk\debug\app-debug.apk" -ForegroundColor Green
    } finally {
        Pop-Location
    }
}
elseif ($choice -eq "2") {
    $adb = Get-Command adb -ErrorAction SilentlyContinue
    if (-not $adb) {
        $adbPath = Join-Path $env:LOCALAPPDATA "Android\Sdk\platform-tools\adb.exe"
    } else {
        $adbPath = $adb.Source
    }
    & $adbPath devices
    & $adbPath reverse tcp:5000 tcp:5000
    Upsert-Property $localPropsPath "focus.shield.api.url" "http://127.0.0.1:5000/api/"
    Write-Host "Configured ADB reverse tcp:5000 -> 127.0.0.1:5000." -ForegroundColor Green
}
else {
    Write-Host "Invalid option selected." -ForegroundColor Red
}

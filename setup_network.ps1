# setup_network.ps1
# Automates the configuration of the Android app network settings

$ErrorActionPreference = "Stop"

$filePath = Join-Path $PSScriptRoot "focus_shield\app\src\main\java\com\simats\focus_shield\di\NetworkModule.kt"
if (-not (Test-Path $filePath)) {
    Write-Host "Could not find NetworkModule.kt at $filePath." -ForegroundColor Red
    Write-Host "Please run this script from the project root directory (d:\focus_shield_project)." -ForegroundColor Red
    Exit
}

Write-Host "=============================================" -ForegroundColor Cyan
Write-Host "     Focus Shield Network Configurator       " -ForegroundColor Cyan
Write-Host "=============================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "Choose your connection mode:"
Write-Host "1) Local Hotspot / Same Wi-Fi (Devices on same hotspot/router)"
Write-Host "2) Public SSH Tunnel (Works ANYWHERE - e.g. laptop on hotspot, mobile on mobile data)"
Write-Host ""

$choice = Read-Host "Select option (1 or 2)"

if ($choice -eq "1") {
    # Get active IPv4 address
    $ip = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" } | Select-Object -First 1).IPAddress
    if (-not $ip) {
        Write-Host "Could not automatically detect your IPv4 address." -ForegroundColor Red
        $ip = Read-Host "Please enter your laptop's IP address manually"
    } else {
        Write-Host "Detected laptop IP address: $ip" -ForegroundColor Green
    }
    
    $newUrl = "http://${ip}:5000/api/"
    Write-Host "Updating NetworkModule.kt base URL to: $newUrl" -ForegroundColor Yellow
    
    $content = Get-Content $filePath -Raw
    $newContent = $content -replace 'private const val BASE_URL = ".*"', "private const val BASE_URL = `"$newUrl`""
    Set-Content $filePath $newContent -NoNewline
    
    Write-Host "Successfully configured Local Connection!" -ForegroundColor Green
    Write-Host "Make sure your mobile phone is connected to the same Wi-Fi or Hotspot." -ForegroundColor Cyan

    # Auto-rebuild and install
    Write-Host ""
    Write-Host "Auto-rebuilding and installing app on connected device..." -ForegroundColor Yellow
    $gradleDir = Join-Path $PSScriptRoot "focus_shield"
    Push-Location $gradleDir
    try {
        .\gradlew installDebug
        Write-Host "App installed successfully!" -ForegroundColor Green
    } catch {
        Write-Host "Build failed. Please rebuild manually: cd focus_shield && .\gradlew installDebug" -ForegroundColor Red
    } finally {
        Pop-Location
    }
}
elseif ($choice -eq "2") {
    Write-Host "Starting SSH tunnel to localhost.run..." -ForegroundColor Yellow
    $logPath  = Join-Path $PSScriptRoot "tunnel.log"
    $errPath  = Join-Path $PSScriptRoot "tunnel_err.log"
    if (Test-Path $logPath) { Remove-Item $logPath -ErrorAction SilentlyContinue }
    if (Test-Path $errPath) { Remove-Item $errPath -ErrorAction SilentlyContinue }
    
    # Kill any existing SSH tunnel processes first
    Get-Process -Name "ssh" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like "*localhost.run*" } | Stop-Process -Force -ErrorAction SilentlyContinue

    # Start SSH reverse tunnel process in the background redirecting logs
    $proc = Start-Process ssh `
        -ArgumentList "-o StrictHostKeyChecking=no", "-o ServerAliveInterval=30", "-R 80:127.0.0.1:5000", "nokey@localhost.run" `
        -RedirectStandardOutput $logPath `
        -RedirectStandardError $errPath `
        -NoNewWindow -PassThru
    
    # Wait for the tunnel URL - check BOTH stdout and stderr, wait up to 45 seconds
    $tunnelUrl = $null
    $spinner = @('|','/','-','\')
    $spinIdx  = 0
    Write-Host "Waiting for tunnel URL (up to 45 seconds)..." -ForegroundColor Yellow

    for ($i = 0; $i -lt 45; $i++) {
        Start-Sleep -Seconds 1
        Write-Host -NoNewline "`r  [$($spinner[$spinIdx % 4])] Elapsed: ${i}s..." -ForegroundColor DarkCyan
        $spinIdx++

        # Check stdout log (tunnel.log)
        if (Test-Path $logPath) {
            $logContent = Get-Content $logPath -Raw -ErrorAction SilentlyContinue
            if ($logContent -match "https://([a-zA-Z0-9.-]+\.lhr\.life)") {
                $tunnelUrl = "https://$($Matches[1])"
                break
            }
        }

        # Check stderr log (tunnel_err.log) as fallback
        if (Test-Path $errPath) {
            $errContent = Get-Content $errPath -Raw -ErrorAction SilentlyContinue
            if ($errContent -match "https://([a-zA-Z0-9.-]+\.lhr\.life)") {
                $tunnelUrl = "https://$($Matches[1])"
                break
            }
        }

        if ($proc.HasExited) {
            Write-Host ""
            Write-Host "SSH tunnel process terminated unexpectedly." -ForegroundColor Red
            if (Test-Path $logPath) { Write-Host "--- tunnel.log ---"; Get-Content $logPath }
            if (Test-Path $errPath) { Write-Host "--- tunnel_err.log ---"; Get-Content $errPath }
            break
        }
    }

    Write-Host ""  # newline after spinner

    if (-not $tunnelUrl) {
        if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
        if (Test-Path $logPath) { Write-Host "--- tunnel.log ---"; Get-Content $logPath }
        if (Test-Path $errPath) { Write-Host "--- tunnel_err.log ---"; Get-Content $errPath }
        Write-Error "Failed to obtain a tunnel URL after 45 seconds. Check internet access and that SSH is allowed."
    }

    Write-Host "Generated Tunnel URL: $tunnelUrl" -ForegroundColor Green
    $newUrl = "$tunnelUrl/api/"
    Write-Host "Updating NetworkModule.kt base URL to: $newUrl" -ForegroundColor Yellow
    
    $content = Get-Content $filePath -Raw
    $newContent = $content -replace 'private const val BASE_URL = ".*"', "private const val BASE_URL = `"$newUrl`""
    Set-Content $filePath $newContent -NoNewline
    
    Write-Host "NetworkModule.kt updated successfully!" -ForegroundColor Green

    # Auto-rebuild and install
    Write-Host ""
    Write-Host "Auto-rebuilding and installing app on connected device..." -ForegroundColor Yellow
    $gradleDir = Join-Path $PSScriptRoot "focus_shield"
    Push-Location $gradleDir
    try {
        .\gradlew installDebug
        Write-Host ""
        Write-Host "=============================================" -ForegroundColor Green
        Write-Host "  App installed! Tunnel is live at:"         -ForegroundColor Green
        Write-Host "  $tunnelUrl"                                -ForegroundColor Cyan
        Write-Host "  Keep this window open to maintain tunnel." -ForegroundColor Green
        Write-Host "  Press Ctrl+C to stop the tunnel."         -ForegroundColor Yellow
        Write-Host "=============================================" -ForegroundColor Green
    } catch {
        Write-Host "Build failed. Rebuild manually: cd focus_shield && .\gradlew installDebug" -ForegroundColor Red
    } finally {
        Pop-Location
    }

    Write-Host "-------------------- Tunnel Logs --------------------" -ForegroundColor Gray
    try {
        # Stream the logs to the console
        Get-Content $logPath -Wait
    }
    finally {
        # Cleanup when user cancels or script terminates
        if ($proc -and -not $proc.HasExited) {
            Write-Host "`nStopping SSH tunnel..." -ForegroundColor Yellow
            Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
        }
        if (Test-Path $logPath) { Remove-Item $logPath -ErrorAction SilentlyContinue }
        if (Test-Path $errPath) { Remove-Item $errPath -ErrorAction SilentlyContinue }
    }
}
else {
    Write-Host "Invalid option selected." -ForegroundColor Red
}

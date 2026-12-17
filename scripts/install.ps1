# Kando self-hosted installer for Windows (PowerShell 5.1 or newer).
#
# Downloads the prebuilt Kando server for Windows, checks its SHA-256 checksum,
# installs it and starts the server.
#
# One-line use in PowerShell:
#   irm https://raw.githubusercontent.com/Nom-nom-hub/kando/main/scripts/install.ps1 | iex
#
# Options:
#   -Version v1.1.0      Release tag to install (default: newest release)
#   -InstallDir <path>   Folder for kando.exe (default: %LOCALAPPDATA%\Kando)
#   -DataDir <path>      Data folder (default: <InstallDir>\data)
#   -Port 8080           Port to listen on
#   -NoStart             Install only; do not start the server
#   -Repo Nom-nom-hub/kando
# Environment variables: KANDO_VERSION, KANDO_INSTALL_DIR, KANDO_DATA_DIR,
# KANDO_NO_START, KANDO_GITHUB_TOKEN (for a private GitHub repository).
param(
  [string]$Version = $env:KANDO_VERSION,
  [string]$InstallDir = $env:KANDO_INSTALL_DIR,
  [string]$DataDir = $env:KANDO_DATA_DIR,
  [int]$Port = $(if ($env:PORT) { [int]$env:PORT } else { 8080 }),
  [switch]$NoStart,
  [string]$Repo = "Nom-nom-hub/kando",
  [string]$DownloadBase = ""
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

if (-not $InstallDir) { $InstallDir = Join-Path $env:LOCALAPPDATA "Kando" }
if (-not $DataDir) { $DataDir = Join-Path $InstallDir "data" }
$assetName = "windows-amd64"
$arch = $env:PROCESSOR_ARCHITECTURE
if ($arch -eq "ARM64") {
  Write-Host "Note: Kando uses the 64-bit Intel build. Windows 11 runs it with built-in emulation."
} elseif ($arch -and $arch -ne "AMD64") {
  throw "Kando needs 64-bit Windows (AMD64). This computer reports $arch."
}

$token = $env:KANDO_GITHUB_TOKEN
if (-not $token) { $token = $env:GH_TOKEN }
$headers = @{ "User-Agent" = "kando-install"; "Accept" = "application/vnd.github+json" }
if ($token) { $headers["Authorization"] = "Bearer $token" }
$apiUrl = "https://api.github.com/repos/$Repo"

# Find the newest release tag when no version was chosen.
if (-not $Version) {
  try {
    $latest = Invoke-RestMethod -Uri "$apiUrl/releases/latest" -Headers $headers -UseBasicParsing
    $Version = [string]$latest.tag_name
  } catch {
    throw "Could not find the latest Kando release. Pass -Version v1.1.0 (or set KANDO_VERSION) and try again."
  }
}
if (-not $Version) { throw "Could not find the latest Kando release. Pass -Version v1.1.0 and try again." }
$tag = if ($Version.StartsWith("v")) { $Version } else { "v$Version" }
$num = if ($Version.StartsWith("v")) { $Version.Substring(1) } else { $Version }
$assetFile = "kando-$num-$assetName.zip"

# Download one file from the release. With a token this uses the API asset
# endpoint, so a private repository works too.
function Save-ReleaseFile {
  param(
    [string]$Name,
    [string]$Destination,
    [string]$Base,
    [string]$Tag,
    [string]$RepoUrl,
    [string]$Token,
    [hashtable]$Headers
  )
  if ($Base -or -not $Token) {
    $url = "$Base/$Tag/$Name"
    Invoke-WebRequest -Uri $url -Headers @{ "User-Agent" = "kando-install" } -OutFile $Destination -UseBasicParsing
    return
  }
  $release = Invoke-RestMethod -Uri "$RepoUrl/releases/tags/$Tag" -Headers $Headers -UseBasicParsing
  $asset = $release.assets | Where-Object { $_.name -eq $Name } | Select-Object -First 1
  if (-not $asset) { throw "Release $Tag has no file named $Name." }
  $assetHeaders = @{
    "User-Agent" = "kando-install"
    "Accept" = "application/octet-stream"
    "Authorization" = "Bearer $Token"
  }
  Invoke-WebRequest -Uri $asset.url -Headers $assetHeaders -OutFile $Destination -UseBasicParsing
}

$exePath = Join-Path $InstallDir "kando.exe"
$alreadyInstalled = $false
if (Test-Path $exePath) {
  try {
    $current = & $exePath version 2>$null
    if ($current -eq "Kando team server $num") { $alreadyInstalled = $true }
  } catch {
    # The old file could not run; install a fresh copy.
  }
}

if ($alreadyInstalled) {
  Write-Host "Kando $num is already installed in $InstallDir."
} else {
  $tmp = Join-Path ([System.IO.Path]::GetTempPath()) ("kando-install-" + [Guid]::NewGuid().ToString("N"))
  New-Item -ItemType Directory -Path $tmp -Force | Out-Null
  try {
    Write-Host "Downloading Kando $num for Windows (64-bit)..."
    $zipPath = Join-Path $tmp $assetFile
    try {
      Save-ReleaseFile -Name $assetFile -Destination $zipPath -Base $DownloadBase -Tag $tag -RepoUrl $apiUrl -Token $token -Headers $headers
    } catch {
      throw "Could not download $assetFile from release $tag. Check your connection and that the release exists."
    }

    $checksumPath = Join-Path $tmp "SHA256SUMS.txt"
    $checksumOk = $false
    try {
      Save-ReleaseFile -Name "SHA256SUMS.txt" -Destination $checksumPath -Base $DownloadBase -Tag $tag -RepoUrl $apiUrl -Token $token -Headers $headers
      $checksumOk = $true
    } catch {
      Write-Host "Note: SHA256SUMS.txt was not available, so the checksum was not checked."
    }
    if ($checksumOk) {
      $line = Get-Content $checksumPath | Where-Object { $_ -match ("\s" + [regex]::Escape($assetFile) + "$") } | Select-Object -First 1
      if (-not $line) { throw "SHA256SUMS.txt does not list $assetFile." }
      $expected = ($line -split "\s+")[0].ToLowerInvariant()
      $actual = (Get-FileHash -Algorithm SHA256 -Path $zipPath).Hash.ToLowerInvariant()
      if ($expected -ne $actual) { throw "Checksum check failed for $assetFile. The download may be damaged. Try again." }
      Write-Host "Checksum OK."
    }

    $unpack = Join-Path $tmp "unpack"
    Expand-Archive -Path $zipPath -DestinationPath $unpack -Force
    $downloadedExe = Join-Path $unpack "kando.exe"
    if (-not (Test-Path $downloadedExe)) { throw "The release file did not contain kando.exe." }
    New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
    Copy-Item -Path $downloadedExe -Destination (Join-Path $InstallDir "kando.new.exe") -Force
    Move-Item -Path (Join-Path $InstallDir "kando.new.exe") -Destination $exePath -Force
    Write-Host "Installed Kando $num to $exePath"
  } finally {
    Remove-Item -Path $tmp -Recurse -Force -ErrorAction SilentlyContinue
  }
}

New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
Write-Host "Data folder: $DataDir"

$noStartFlag = $NoStart -or ($env:KANDO_NO_START -eq "1")
if ($noStartFlag) {
  Write-Host "Start it later with: & `"$exePath`" serve --port $Port --data-dir `"$DataDir`""
  return
}

Write-Host ""
Write-Host "Starting Kando on port $Port. Open http://localhost:$Port in your browser."
Write-Host "The first-run wizard creates the admin account and shows the address to share."
Write-Host "Keep this window open while your team works. Press Ctrl+C to stop the server."
Write-Host "Your data stays in: $DataDir"
Write-Host ""
& $exePath serve --port "$Port" --data-dir "$DataDir"

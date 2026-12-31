param(
  [string]$DatabaseUrl = $env:DATABASE_URL,
  [string]$BackupDir = $(if ($env:BACKUP_DIR) { $env:BACKUP_DIR } else { "./backups" }),
  [string]$DockerContainer = ""
)

$ErrorActionPreference = "Stop"

if (-not $DockerContainer -and -not $DatabaseUrl) {
  throw "Provide -DatabaseUrl (or set DATABASE_URL) or specify -DockerContainer."
}

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMddTHHmmssZ")
$dumpFile = Join-Path $BackupDir "restora_$timestamp.dump"

if ($DockerContainer) {
  $pgUser = if ($env:POSTGRES_USER) { $env:POSTGRES_USER } else { "restora_owner" }
  $pgDb = if ($env:POSTGRES_DB) { $env:POSTGRES_DB } else { "restora_dev" }
  $containerTmp = "/tmp/restora_$timestamp.dump"
  docker exec $DockerContainer pg_dump --format=custom --blobs --no-owner --no-privileges -U $pgUser -d $pgDb --file=$containerTmp
  if ($LASTEXITCODE -ne 0) { throw "docker exec pg_dump failed with code $LASTEXITCODE" }
  docker cp "${DockerContainer}:${containerTmp}" $dumpFile
  $copyExit = $LASTEXITCODE
  docker exec $DockerContainer rm -f $containerTmp | Out-Null
  if ($copyExit -ne 0) { throw "docker cp failed with code $copyExit" }
} else {
  $cleanUrl = $DatabaseUrl -replace "\?.*$", ""
  & pg_dump --format=custom --blobs --no-owner --no-privileges --dbname="$cleanUrl" --file="$dumpFile"
  if ($LASTEXITCODE -ne 0) { throw "pg_dump failed with code $LASTEXITCODE" }
}

$hash = (Get-FileHash -Algorithm SHA256 -Path $dumpFile).Hash.ToLowerInvariant()
$checksumFile = "$dumpFile.sha256"
"$hash  $(Split-Path -Leaf $dumpFile)" | Set-Content -Path $checksumFile -Encoding UTF8

Write-Output "Backup created: $dumpFile"
Write-Output "Checksum saved: $checksumFile"

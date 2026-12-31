param(
  [Parameter(Mandatory = $true)][string]$BackupFile,
  [string]$TargetDatabaseUrl = $env:TARGET_DATABASE_URL,
  [string]$DockerContainer = "",
  [switch]$Confirm
)

$ErrorActionPreference = "Stop"

if (-not $Confirm) {
  throw "Destructive restore requires -Confirm switch."
}

$checksumFile = "$BackupFile.sha256"
if (-not (Test-Path $BackupFile) -or -not (Test-Path $checksumFile)) {
  throw "Backup file or .sha256 checksum file not found."
}

$expected = ((Get-Content -Path $checksumFile -Raw).Trim() -split "\s+")[0].ToLowerInvariant()
$actual = (Get-FileHash -Algorithm SHA256 -Path $BackupFile).Hash.ToLowerInvariant()
if ($expected -ne $actual) {
  throw "Checksum verification failed! Expected $expected, got $actual."
}

if ($DockerContainer) {
  $pgUser = if ($env:POSTGRES_USER) { $env:POSTGRES_USER } else { "restora_owner" }
  $pgDb = if ($env:POSTGRES_DB) { $env:POSTGRES_DB } else { "restora_dev" }
  $containerTmp = "/tmp/restora_restore.dump"
  docker cp $BackupFile "${DockerContainer}:${containerTmp}"
  if ($LASTEXITCODE -ne 0) { throw "docker cp failed with code $LASTEXITCODE" }
  docker exec $DockerContainer pg_restore --clean --if-exists --no-owner --no-privileges -U $pgUser -d $pgDb $containerTmp
  $restoreExit = $LASTEXITCODE
  docker exec $DockerContainer rm -f $containerTmp | Out-Null
  if ($restoreExit -ne 0) { throw "docker exec pg_restore failed with code $restoreExit" }
} else {
  if (-not $TargetDatabaseUrl) {
    throw "Provide -TargetDatabaseUrl (or set TARGET_DATABASE_URL) or -DockerContainer."
  }
  $cleanUrl = $TargetDatabaseUrl -replace "\?.*$", ""
  & pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$cleanUrl" "$BackupFile"
  if ($LASTEXITCODE -ne 0) { throw "pg_restore failed with code $LASTEXITCODE" }
}

Write-Output "Restore completed and checksum verified from $BackupFile"

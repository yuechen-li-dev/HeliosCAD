param(
    # 26.0.0 for AutoCAD 2027; 25.1.1 for AutoCAD 2026 with the update that moved it to .NET 10.
    [string]$AutoCadVersion = '26.0.0',
    [string]$AetherisRoot,
    [string]$OutputDirectory,
    [switch]$Install
)
$ErrorActionPreference = 'Stop'
$repository = Split-Path $PSScriptRoot -Parent
if (!$AetherisRoot) { $AetherisRoot = Join-Path (Split-Path $repository -Parent) 'Aetheris' }
$AetherisRoot = (Resolve-Path -LiteralPath $AetherisRoot).Path
$bundle = if ($OutputDirectory) { [IO.Path]::GetFullPath($OutputDirectory) } else { Join-Path $repository 'artifacts/local/autocad/Helios.bundle' }
$contents = Join-Path $bundle 'Contents'
& dotnet build (Join-Path $repository 'src/autocad/Helios.AutoCAD') -c Release -nologo "-p:AutoCadVersion=$AutoCadVersion" "-p:AetherisRoot=$AetherisRoot" -o $contents
if ($LASTEXITCODE -ne 0) { throw 'AutoCAD add-in build failed.' }
$series = 'R' + ($AutoCadVersion -split '\.')[0] + '.' + ($AutoCadVersion -split '\.')[1]
$package = (Get-Content -Raw (Join-Path $contents 'PackageContents.xml')) -replace 'R26\.0', $series
Set-Content (Join-Path $bundle 'PackageContents.xml') $package -Encoding utf8
Write-Output "Built $bundle for AutoCAD $series"
if ($Install) {
    $target = Join-Path $env:APPDATA 'Autodesk/ApplicationPlugins/Helios.bundle'
    New-Item -ItemType Directory -Force $target | Out-Null
    Copy-Item (Join-Path $bundle '*') $target -Recurse -Force
    Write-Output "Installed in $target. Restart AutoCAD and type AETHERIS."
}

param(
    # The Revit release year. The add-in needs .NET 10, which Revit has used since 2027.
    [int]$RevitVersion = 2027,
    [string]$AetherisRoot,
    [string]$OutputDirectory,
    [switch]$Install
)
$ErrorActionPreference = 'Stop'
$repository = Split-Path $PSScriptRoot -Parent
if (!$AetherisRoot) { $AetherisRoot = Join-Path (Split-Path $repository -Parent) 'Aetheris' }
$AetherisRoot = (Resolve-Path -LiteralPath $AetherisRoot).Path
$addins = if ($OutputDirectory) { [IO.Path]::GetFullPath($OutputDirectory) } else { Join-Path $repository 'artifacts/local/revit' }
$contents = Join-Path $addins 'Aetheris'
& dotnet build (Join-Path $repository 'src/revit/Helios.Revit') -c Release -nologo "-p:RevitVersion=$RevitVersion" "-p:AetherisRoot=$AetherisRoot" -o $contents
if ($LASTEXITCODE -ne 0) { throw 'Revit add-in build failed.' }
# Revit looks for the manifest beside the folder that it names.
Move-Item (Join-Path $contents 'Aetheris.addin') (Join-Path $addins 'Aetheris.addin') -Force
Write-Output "Built $addins for Revit $RevitVersion"
if ($Install) {
    $target = Join-Path $env:APPDATA "Autodesk/Revit/Addins/$RevitVersion"
    New-Item -ItemType Directory -Force $target | Out-Null
    Copy-Item (Join-Path $addins '*') $target -Recurse -Force
    Write-Output "Installed in $target. Restart Revit and look under Add-Ins, External Tools."
}

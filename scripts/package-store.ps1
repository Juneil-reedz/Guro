param(
    [string]$OutputDirectory,
    [switch]$RequireStoreIdentity
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (!$OutputDirectory) { $OutputDirectory = Join-Path $root 'dist-store' }
$version = (Get-Content -Raw (Join-Path $root 'src-tauri/tauri.conf.json') | ConvertFrom-Json).version
$name = $env:EPANDU_STORE_PACKAGE_NAME
$publisher = $env:EPANDU_STORE_PUBLISHER
$displayPublisher = $env:EPANDU_STORE_PUBLISHER_DISPLAY_NAME
$preview = !$name -and !$publisher -and !$displayPublisher
if ($preview -and !$RequireStoreIdentity) {
    $name = 'EPandu.Preview'
    $publisher = 'CN=E-Pandu Preview'
    $displayPublisher = 'E-Pandu Preview'
} elseif (!$name -or !$publisher -or !$displayPublisher) {
    throw 'Provide all three package identity fields from Microsoft Partner Center.'
}

$sdk = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits/10/bin'
$makeAppx = Get-ChildItem -LiteralPath $sdk -Directory |
    Where-Object { $_.Name -match '^10\.0\.\d+\.\d+$' } |
    Sort-Object { [version]$_.Name } -Descending |
    ForEach-Object { Join-Path $_.FullName 'x64/MakeAppx.exe' } |
    Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } |
    Select-Object -First 1
if (!$makeAppx) { throw 'MakeAppx.exe was not found in the Windows SDK.' }

$stage = Join-Path ([IO.Path]::GetTempPath()) ('epandu-msix-' + [guid]::NewGuid())
$assets = Join-Path $stage 'Assets'
New-Item -ItemType Directory -Path $assets, $OutputDirectory -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $root 'src-tauri/target/release/guro.exe') -Destination $stage
Add-Type -AssemblyName System.Drawing
$image = [Drawing.Image]::FromFile((Join-Path $root 'src-tauri/icons/128x128@2x.png'))
try {
    foreach ($size in 44, 50, 150) {
        $bitmap = [Drawing.Bitmap]::new($image, $size, $size)
        try { $bitmap.Save((Join-Path $assets "Logo$size.png"), [Drawing.Imaging.ImageFormat]::Png) }
        finally { $bitmap.Dispose() }
    }
} finally { $image.Dispose() }

$name = [Security.SecurityElement]::Escape($name)
$publisher = [Security.SecurityElement]::Escape($publisher)
$displayPublisher = [Security.SecurityElement]::Escape($displayPublisher)
@"
<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
         xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
         xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
         IgnorableNamespaces="uap rescap">
  <Identity Name="$name" Publisher="$publisher" Version="$version.0" ProcessorArchitecture="x64" />
  <Properties>
    <DisplayName>E-Pandu</DisplayName>
    <PublisherDisplayName>$displayPublisher</PublisherDisplayName>
    <Logo>Assets\Logo50.png</Logo>
  </Properties>
  <Dependencies>
    <TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.19041.0" MaxVersionTested="10.0.26100.0" />
  </Dependencies>
  <Resources><Resource Language="en-us" /></Resources>
  <Applications>
    <Application Id="EPandu" Executable="guro.exe" EntryPoint="Windows.FullTrustApplication">
      <uap:VisualElements DisplayName="E-Pandu" Description="Classroom records and student sharing for teachers"
          Square44x44Logo="Assets\Logo44.png" Square150x150Logo="Assets\Logo150.png" BackgroundColor="#1e3d36" />
    </Application>
  </Applications>
  <Capabilities>
    <Capability Name="internetClient" />
    <rescap:Capability Name="runFullTrust" />
  </Capabilities>
</Package>
"@ | Set-Content -LiteralPath (Join-Path $stage 'AppxManifest.xml') -Encoding utf8

$suffix = if ($preview) { '-preview' } else { '' }
$package = Join-Path $OutputDirectory "E-Pandu-$version-x64$suffix.msix"
& $makeAppx pack /d $stage /p $package /o
if ($LASTEXITCODE -ne 0) { throw "MakeAppx failed with exit code $LASTEXITCODE." }
Get-Item -LiteralPath $package

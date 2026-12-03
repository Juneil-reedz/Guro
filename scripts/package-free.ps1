$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$version = (Get-Content (Join-Path $root 'src-tauri/tauri.conf.json') -Raw | ConvertFrom-Json).version
$name = $env:PANDU_PACKAGE_NAME
$publisher = $env:PANDU_PACKAGE_PUBLISHER
$displayPublisher = $env:PANDU_PUBLISHER_DISPLAY_NAME
$preview = !$name -and !$publisher -and !$displayPublisher
if ($preview) {
    $name = 'Pandu.Free.Preview'
    $publisher = 'CN=Pandu Free Preview'
    $displayPublisher = 'Pandu Free Preview'
} elseif (!$name -or !$publisher -or !$displayPublisher) {
    throw 'Provide all three Partner Center identity fields, or leave all three empty for a preview.'
}

$sdk = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits/10/bin'
$makeAppx = Get-ChildItem $sdk -Directory |
    Where-Object { $_.Name -match '^10\.0\.\d+\.\d+$' } |
    Sort-Object { [version]$_.Name } -Descending |
    ForEach-Object { Join-Path $_.FullName 'x64/MakeAppx.exe' } |
    Where-Object { Test-Path $_ -PathType Leaf } |
    Select-Object -First 1
if (!$makeAppx) { throw 'MakeAppx.exe was not found in the Windows SDK.' }

$stage = Join-Path ([IO.Path]::GetTempPath()) ('pandu-free-msix-' + [guid]::NewGuid())
$assets = Join-Path $stage 'Assets'
New-Item -ItemType Directory $assets | Out-Null
Copy-Item (Join-Path $root 'src-tauri/target/release/pandu-free.exe') $stage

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
    <DisplayName>Pandu Free</DisplayName>
    <PublisherDisplayName>$displayPublisher</PublisherDisplayName>
    <Logo>Assets\Logo50.png</Logo>
  </Properties>
  <Dependencies>
    <TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.19041.0" MaxVersionTested="10.0.26100.0" />
  </Dependencies>
  <Resources><Resource Language="en-us" /></Resources>
  <Applications>
    <Application Id="PanduFree" Executable="pandu-free.exe" EntryPoint="Windows.FullTrustApplication">
      <uap:VisualElements DisplayName="Pandu Free" Description="Private classroom records for teachers"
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
$output = Join-Path $root "dist-free/Pandu-Free-${version}-x64${suffix}.msix"
& $makeAppx pack /d $stage /p $output /o
if ($LASTEXITCODE -ne 0) { throw "MakeAppx failed with exit code $LASTEXITCODE." }

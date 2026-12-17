Add-Type -AssemblyName System.Drawing

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$source = [System.Drawing.Image]::FromFile((Join-Path $root 'assets\icon.png'))
$iconDir = Join-Path $root 'linux\icons'
[System.IO.Directory]::CreateDirectory($iconDir) | Out-Null

try {
  foreach ($size in @(16, 24, 32, 48, 64, 128, 256, 512)) {
    $bitmap = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $graphics.DrawImage($source, 0, 0, $size, $size)
    $bitmap.Save((Join-Path $iconDir ($size.ToString() + 'x' + $size.ToString() + '.png')),
      [System.Drawing.Imaging.ImageFormat]::Png)
    $graphics.Dispose()
    $bitmap.Dispose()
  }
  Write-Host "Linux icon set written: $iconDir"
} finally {
  $source.Dispose()
}

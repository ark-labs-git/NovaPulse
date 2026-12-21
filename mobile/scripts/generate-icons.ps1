$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$mobile = Split-Path -Parent $PSScriptRoot
$root = Split-Path -Parent $mobile
$source = [System.Drawing.Image]::FromFile((Join-Path $root 'assets/icon.png'))
$assets = Join-Path $mobile 'assets'
try {
  $icon = [System.Drawing.Bitmap]::new(1024, 1024, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $graphics = [System.Drawing.Graphics]::FromImage($icon)
  try {
    $graphics.Clear([System.Drawing.Color]::FromArgb(8, 9, 11))
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.DrawImage($source, 0, 0, 1024, 1024)
  } finally { $graphics.Dispose() }
  $icon.Save((Join-Path $assets 'icon.png'), [System.Drawing.Imaging.ImageFormat]::Png)
  $icon.Dispose()

  $small = [System.Drawing.Bitmap]::new(700, 700)
  $graphics = [System.Drawing.Graphics]::FromImage($small)
  try {
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.DrawImage($source, 0, 0, 700, 700)
  } finally { $graphics.Dispose() }
  $foreground = [System.Drawing.Bitmap]::new(1024, 1024)
  try {
    for ($y = 0; $y -lt 700; $y++) {
      for ($x = 0; $x -lt 700; $x++) {
        $pixel = $small.GetPixel($x, $y)
        $alpha = [int][Math]::Clamp((($pixel.R + $pixel.G + $pixel.B) / 3.0 - 12) * 255 / 225, 0, 255)
        if ($alpha -gt 0) {
          $foreground.SetPixel($x + 162, $y + 162, [System.Drawing.Color]::FromArgb($alpha, 255, 255, 255))
        }
      }
    }
    $foreground.Save((Join-Path $assets 'android-icon-foreground.png'), [System.Drawing.Imaging.ImageFormat]::Png)
    $foreground.Save((Join-Path $assets 'android-icon-monochrome.png'), [System.Drawing.Imaging.ImageFormat]::Png)
  } finally { $foreground.Dispose(); $small.Dispose() }
} finally { $source.Dispose() }

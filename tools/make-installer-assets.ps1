Add-Type -AssemblyName System.Drawing

$ErrorActionPreference = 'Stop'
$assets = Join-Path $PSScriptRoot '..\assets'
$assets = (Resolve-Path $assets).Path
$scale = 4

function New-Canvas([int]$width, [int]$height, [string]$top, [string]$bottom) {
  $bitmap = New-Object System.Drawing.Bitmap(
    ($width * $scale), ($height * $scale),
    [System.Drawing.Imaging.PixelFormat]::Format32bppArgb
  )
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $graphics.ScaleTransform($scale, $scale)

  $rect = New-Object System.Drawing.Rectangle(0, 0, $width, $height)
  $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    $rect,
    [System.Drawing.ColorTranslator]::FromHtml($top),
    [System.Drawing.ColorTranslator]::FromHtml($bottom),
    [System.Drawing.Drawing2D.LinearGradientMode]::Vertical
  )
  $graphics.FillRectangle($brush, $rect)
  $brush.Dispose()

  return @{ Bitmap = $bitmap; Graphics = $graphics; Width = $width; Height = $height }
}

function New-SolidBrush([int]$alpha, [int]$red, [int]$green, [int]$blue) {
  return New-Object System.Drawing.SolidBrush(
    [System.Drawing.Color]::FromArgb($alpha, $red, $green, $blue)
  )
}

function New-Pen([int]$alpha, [int]$red, [int]$green, [int]$blue, [single]$width) {
  return New-Object System.Drawing.Pen(
    [System.Drawing.Color]::FromArgb($alpha, $red, $green, $blue), $width
  )
}

function Draw-CenteredText($graphics, [string]$text, $font, $brush, [int]$width, [single]$y, [single]$height) {
  $format = New-Object System.Drawing.StringFormat
  $format.Alignment = [System.Drawing.StringAlignment]::Center
  $format.LineAlignment = [System.Drawing.StringAlignment]::Near
  $rect = New-Object System.Drawing.RectangleF(0, $y, $width, $height)
  $graphics.DrawString($text, $font, $brush, $rect, $format)
  $format.Dispose()
}

function Save-Bmp($canvas, [string]$fileName) {
  $graphics = $canvas.Graphics
  $graphics.Dispose()

  $final = New-Object System.Drawing.Bitmap(
    $canvas.Width, $canvas.Height,
    [System.Drawing.Imaging.PixelFormat]::Format24bppRgb
  )
  $downsample = [System.Drawing.Graphics]::FromImage($final)
  $downsample.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $downsample.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $downsample.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $destination = [System.Drawing.Rectangle]::new(0, 0, $canvas.Width, $canvas.Height)
  $source = [System.Drawing.Rectangle]::new(0, 0, ($canvas.Width * $scale), ($canvas.Height * $scale))
  $downsample.DrawImage(
    $canvas.Bitmap,
    $destination,
    $source,
    [System.Drawing.GraphicsUnit]::Pixel
  )
  $downsample.Dispose()
  $final.Save((Join-Path $assets $fileName), [System.Drawing.Imaging.ImageFormat]::Bmp)
  $final.Dispose()
  $canvas.Bitmap.Dispose()
}

# Sidebar: preserve the NSIS 164x314 canvas, with a 4x supersampled master so
# the logo and pulse artwork stay smooth after scaling into the wizard.
$sidebar = New-Canvas 164 314 '#050507' '#101015'
$g = $sidebar.Graphics

# Quiet dotted texture and orbital rings give the dark panel some depth without
# competing with the localized installer copy beside it.
$dots = New-SolidBrush 22 220 220 220
for ($x = 12; $x -lt 164; $x += 18) {
  for ($y = 12; $y -lt 314; $y += 18) {
    $g.FillEllipse($dots, $x, $y, 1.1, 1.1)
  }
}
$dots.Dispose()

$ring = New-Pen 32 235 235 235 0.9
$g.DrawEllipse($ring, 30, 25, 104, 104)
$g.DrawEllipse($ring, 42, 37, 80, 80)
$ring.Dispose()

$orbit = New-Pen 70 245 245 245 1.5
$g.DrawArc($orbit, 30, 25, 104, 104, 215, 88)
$orbit.Dispose()

# Pulse mark centered in the ring.
$markBg = New-SolidBrush 14 255 255 255
$g.FillEllipse($markBg, 52, 47, 60, 60)
$markBg.Dispose()
$mark = New-Pen 245 255 255 255 1.7
$points = [System.Drawing.PointF[]]@(
  (New-Object System.Drawing.PointF(59, 77)),
  (New-Object System.Drawing.PointF(71, 77)),
  (New-Object System.Drawing.PointF(77, 67)),
  (New-Object System.Drawing.PointF(84, 89)),
  (New-Object System.Drawing.PointF(91, 61)),
  (New-Object System.Drawing.PointF(98, 77)),
  (New-Object System.Drawing.PointF(106, 77))
)
$g.DrawLines($mark, $points)
$mark.Dispose()

$white = New-SolidBrush 255 255 255 255
$muted = New-SolidBrush 166 170 170 170
$brandFont = New-Object System.Drawing.Font('Segoe UI', 19, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$tagFont = New-Object System.Drawing.Font('Segoe UI', 7.5, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
Draw-CenteredText $g 'NovaPulse' $brandFont $white 164 146 27
Draw-CenteredText $g 'PC OPTIMIZER' $tagFont $muted 164 173 14
$brandFont.Dispose()
$tagFont.Dispose()

# Compact monitor card to anchor the lower half of the sidebar.
$cardFill = New-SolidBrush 12 255 255 255
$cardEdge = New-Pen 95 120 120 120 0.8
$g.FillRectangle($cardFill, 30, 218, 104, 57)
$g.DrawRectangle($cardEdge, 30, 218, 104, 57)
$cardFill.Dispose()
$cardEdge.Dispose()

$screenLine = New-Pen 105 170 170 170 0.7
$g.DrawLine($screenLine, 40, 260, 124, 260)
$screenLine.Dispose()

$chart = New-Pen 230 255 255 255 1.4
$chartPoints = [System.Drawing.PointF[]]@(
  (New-Object System.Drawing.PointF(40, 249)),
  (New-Object System.Drawing.PointF(52, 249)),
  (New-Object System.Drawing.PointF(59, 239)),
  (New-Object System.Drawing.PointF(66, 254)),
  (New-Object System.Drawing.PointF(74, 232)),
  (New-Object System.Drawing.PointF(82, 249)),
  (New-Object System.Drawing.PointF(92, 249)),
  (New-Object System.Drawing.PointF(99, 242)),
  (New-Object System.Drawing.PointF(106, 249)),
  (New-Object System.Drawing.PointF(124, 249))
)
$g.DrawLines($chart, $chartPoints)
$chart.Dispose()

$footerPen = New-Pen 42 175 175 175 0.7
$g.DrawLine($footerPen, 24, 294, 140, 294)
$footerPen.Dispose()
$white.Dispose()
$muted.Dispose()
Save-Bmp $sidebar 'installerSidebar.bmp'

# Header: a clean wordmark and small pulse emblem, matching the sidebar's
# palette. Keep the standard 150x57 MUI header dimensions to avoid any crop.
$header = New-Canvas 150 57 '#08080A' '#14141A'
$g = $header.Graphics

$glow = New-SolidBrush 16 255 255 255
$g.FillEllipse($glow, 8, 8, 43, 43)
$glow.Dispose()

$logoRing = New-Pen 210 255 255 255 1.1
$g.DrawEllipse($logoRing, 14, 13, 30, 30)
$logoRing.Dispose()

$miniPulse = New-Pen 255 255 255 255 1.25
$miniPoints = [System.Drawing.PointF[]]@(
  (New-Object System.Drawing.PointF(19, 28)),
  (New-Object System.Drawing.PointF(23, 28)),
  (New-Object System.Drawing.PointF(26, 23)),
  (New-Object System.Drawing.PointF(30, 33)),
  (New-Object System.Drawing.PointF(34, 25)),
  (New-Object System.Drawing.PointF(37, 28)),
  (New-Object System.Drawing.PointF(40, 28))
)
$g.DrawLines($miniPulse, $miniPoints)
$miniPulse.Dispose()

$white = New-SolidBrush 255 255 255 255
$muted = New-SolidBrush 170 165 165 165
$nameFont = New-Object System.Drawing.Font('Segoe UI', 14.5, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$subFont = New-Object System.Drawing.Font('Segoe UI', 7, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$g.DrawString('NovaPulse', $nameFont, $white, 52, 11)
$g.DrawString('PC OPTIMIZER', $subFont, $muted, 53, 32)
$nameFont.Dispose()
$subFont.Dispose()

$lineBase = New-Pen 52 145 145 145 0.7
$lineAccent = New-Pen 235 255 255 255 1.2
$g.DrawLine($lineBase, 12, 49, 138, 49)
$g.DrawLine($lineAccent, 12, 49, 44, 49)
$lineBase.Dispose()
$lineAccent.Dispose()
$white.Dispose()
$muted.Dispose()
Save-Bmp $header 'installerHeader.bmp'

Write-Host 'Installer artwork written at native NSIS dimensions with 4x supersampling.'

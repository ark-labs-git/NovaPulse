Add-Type -AssemblyName System.Drawing

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$sourcePath = Join-Path $root 'assets\icon.png'
$outputPath = Join-Path $root 'macos\icon.icns'
$source = [System.Drawing.Image]::FromFile($sourcePath)
$chunkMap = @(
  @{ Code = 'icp4'; Size = 16 },
  @{ Code = 'icp5'; Size = 32 },
  @{ Code = 'icp6'; Size = 64 },
  @{ Code = 'ic07'; Size = 128 },
  @{ Code = 'ic08'; Size = 256 },
  @{ Code = 'ic09'; Size = 512 },
  @{ Code = 'ic10'; Size = 1024 }
)
$chunks = New-Object System.Collections.Generic.List[byte]

try {
  foreach ($chunk in $chunkMap) {
    $size = [int]$chunk.Size
    $bitmap = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $graphics.DrawImage($source, 0, 0, $size, $size)

    $pngStream = New-Object System.IO.MemoryStream
    $bitmap.Save($pngStream, [System.Drawing.Imaging.ImageFormat]::Png)
    $pngBytes = $pngStream.ToArray()
    $chunkBytes = [System.Text.Encoding]::ASCII.GetBytes([string]$chunk.Code)
    $chunkLength = [BitConverter]::GetBytes([uint32]($pngBytes.Length + 8))
    [Array]::Reverse($chunkLength)

    $chunks.AddRange($chunkBytes)
    $chunks.AddRange($chunkLength)
    $chunks.AddRange($pngBytes)

    $pngStream.Dispose()
    $graphics.Dispose()
    $bitmap.Dispose()
  }

  $fileLength = [BitConverter]::GetBytes([uint32]($chunks.Count + 8))
  [Array]::Reverse($fileLength)
  $fileBytes = New-Object System.Collections.Generic.List[byte]
  $fileBytes.AddRange([System.Text.Encoding]::ASCII.GetBytes('icns'))
  $fileBytes.AddRange($fileLength)
  $fileBytes.AddRange($chunks.ToArray())
  [System.IO.File]::WriteAllBytes($outputPath, $fileBytes.ToArray())
  Write-Host "macOS icon written: $outputPath"
} finally {
  $source.Dispose()
}

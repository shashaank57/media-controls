Add-Type -AssemblyName System.Drawing

$sizes = @(16, 32, 48, 64, 128)
$outputDir = "C:\Users\Shashaank\Documents\browser-media-controller\src\icons"

foreach ($size in $sizes) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.Clear([System.Drawing.Color]::Transparent)

    # 1. Dark Obsidian Body Squircle Background
    $r = [int]($size * 0.22)
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $path.AddArc(0, 0, $r * 2, $r * 2, 180, 90)
    $path.AddArc($size - $r * 2, 0, $r * 2, $r * 2, 270, 90)
    $path.AddArc($size - $r * 2, $size - $r * 2, $r * 2, $r * 2, 0, 90)
    $path.AddArc(0, $size - $r * 2, $r * 2, $r * 2, 90, 90)
    $path.CloseFigure()

    $bgBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 22, 27, 34))
    $borderPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 48, 54, 61), [Math]::Max(1.0, $size * 0.05))

    $g.FillPath($bgBrush, $path)
    $g.DrawPath($borderPen, $path)

    # 2. Outer Silver Ring
    $ringPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 48, 54, 61), [Math]::Max(1.0, $size * 0.04))
    $ringPad = [Math]::Max(2.0, $size * 0.15)
    $g.DrawEllipse($ringPen, $ringPad, $ringPad, $size - $ringPad * 2, $size - $ringPad * 2)

    # 3. Large High-Clarity Play Circle (▶)
    $circlePad = [Math]::Max(3.0, $size * 0.22)
    $circleBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 240, 246, 252))
    $g.FillEllipse($circleBrush, $circlePad, $circlePad, $size - $circlePad * 2, $size - $circlePad * 2)

    # 4. Inner Play Triangle (Dark obsidian play arrow inside white circle)
    $p1 = New-Object System.Drawing.PointF(($size * 0.44), ($size * 0.35))
    $p2 = New-Object System.Drawing.PointF(($size * 0.65), ($size * 0.50))
    $p3 = New-Object System.Drawing.PointF(($size * 0.44), ($size * 0.65))
    $trianglePoints = [System.Drawing.PointF[]]@($p1, $p2, $p3)

    $triBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 13, 17, 23))
    $g.FillPolygon($triBrush, $trianglePoints)

    # Save Native PNG File
    $filePath = Join-Path $outputDir "icon$size.png"
    $bmp.Save($filePath, [System.Drawing.Imaging.ImageFormat]::Png)

    $g.Dispose()
    $bmp.Dispose()
    Write-Host "[PS-PNG] Generated native HD icon$size.png"
}

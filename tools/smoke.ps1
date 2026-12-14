# Başsız Chrome ile tools/smoke.html senaryosunu çalıştırır ve raporu yazdırır.
# Kullanım:  powershell -ExecutionPolicy Bypass -File tools\smoke.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$chrome = @(
  "C:\Program Files\Google\Chrome\Application\chrome.exe",
  "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $chrome) { Write-Output "Chrome/Edge bulunamadı"; exit 1 }

$tmp = Join-Path $env:TEMP ("lv-smoke-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force $tmp | Out-Null
$outFile = Join-Path $tmp 'out.html'
$errFile = Join-Path $tmp 'err.txt'
# Türkçe/boşluklu yollar için yüzde-kodlanmış file:// URL (örn. "açık dünya" -> "a%C3%A7%C4%B1k%20d%C3%BCnya")
$url = ([System.Uri]::new((Join-Path $root 'tools\smoke.html'))).AbsoluteUri

$cargs = @('--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--mute-audio',
  "--user-data-dir=$tmp\prof", '--window-size=1600,900', '--virtual-time-budget=60000', '--dump-dom', $url)
$p = Start-Process -FilePath $chrome -ArgumentList $cargs -NoNewWindow -Wait -PassThru `
  -RedirectStandardOutput $outFile -RedirectStandardError $errFile

$html = ''
if (Test-Path $outFile) { $html = [string](Get-Content -Raw -Encoding UTF8 $outFile) }
$m = [regex]::Match($html, 'REPORT_BEGIN([\s\S]*?)REPORT_END')
if ($m.Success) {
  $txt = $m.Groups[1].Value -replace '&quot;', '"' -replace '&lt;', '<' -replace '&gt;', '>' -replace '&amp;', '&'
  Write-Output $txt
} else {
  Write-Output "RAPOR YOK (sayfa senaryoya ulaşmadı). DOM'un son kısmı:"
  if ($html) { Write-Output $html.Substring([Math]::Max(0, $html.Length - 3000)) }
  elseif (Test-Path $errFile) { Get-Content $errFile -Tail 20 }
  Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
  exit 1
}
Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue

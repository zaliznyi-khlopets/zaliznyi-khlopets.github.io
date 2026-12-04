# Lighthouse mobile для /game/ через установленный Chrome, N прогонов: .\scripts\lh-game.ps1 <url> <tag> [N]
param([string]$Url = 'http://localhost:4173/game/', [string]$Tag = 'game', [int]$N = 3, [string]$Flags = '--headless=new --use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist')
$env:CHROME_PATH = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
$dir = Join-Path $PSScriptRoot '..\docs\review\s4\3\perf'
New-Item -ItemType Directory -Force $dir | Out-Null
for ($i = 1; $i -le $N; $i++) {
  $out = Join-Path $dir "$Tag-$i"
  npx -y lighthouse@13 $Url --form-factor=mobile --only-categories=performance,accessibility,best-practices --chrome-flags=$Flags --output=json --output=html --output-path=$out --quiet 2>$null | Out-Null
  $r = Get-Content "$out.report.json" -Raw | ConvertFrom-Json
  '{0} #{1}: perf {2} a11y {3} bp {4} | FCP {5} LCP {6} TBT {7} CLS {8} SI {9}' -f $Tag, $i,
    [math]::Round($r.categories.performance.score * 100), [math]::Round($r.categories.accessibility.score * 100),
    [math]::Round($r.categories.'best-practices'.score * 100),
    $r.audits.'first-contentful-paint'.displayValue, $r.audits.'largest-contentful-paint'.displayValue,
    $r.audits.'total-blocking-time'.displayValue, $r.audits.'cumulative-layout-shift'.displayValue, $r.audits.'speed-index'.displayValue
}

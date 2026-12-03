# Lighthouse mobile через установленный Chrome, N прогонов: .\scripts\lh.ps1 <url> <tag> [N]
param([string]$Url = 'http://localhost:4173/', [string]$Tag = 'local', [int]$N = 3)
$env:CHROME_PATH = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
$dir = Join-Path $PSScriptRoot '..\docs\review\s1\perf'
for ($i = 1; $i -le $N; $i++) {
  $out = Join-Path $dir "$Tag-$i.report.json"
  npx -y lighthouse@13 $Url --form-factor=mobile --only-categories=performance,accessibility,best-practices,seo --chrome-flags='--headless=new' --output=json --output-path=$out --quiet 2>$null | Out-Null
  $r = Get-Content $out -Raw | ConvertFrom-Json
  '{0} #{1}: perf {2} a11y {3} bp {4} seo {5} | FCP {6} LCP {7} TBT {8} CLS {9}' -f $Tag, $i,
    [math]::Round($r.categories.performance.score * 100), [math]::Round($r.categories.accessibility.score * 100),
    [math]::Round($r.categories.'best-practices'.score * 100), [math]::Round($r.categories.seo.score * 100),
    $r.audits.'first-contentful-paint'.displayValue, $r.audits.'largest-contentful-paint'.displayValue,
    $r.audits.'total-blocking-time'.displayValue, $r.audits.'cumulative-layout-shift'.displayValue
}

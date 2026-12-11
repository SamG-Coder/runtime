# Win32Web: publishes the WinForms demo (src/mono/sample/wasm/winforms-probe) to GitHub Pages,
# https://samg-coder.github.io/runtime/.
#
# Builds locally (incremental, a few minutes; the browser-wasm runtime pack must already be built:
# build.cmd -subset clr+libs+packs -os browser -c Release), then force-pushes the published wwwroot as a
# single commit to the win32web-demo-site branch. GitHub Pages serves that branch; each push shows in the
# repository's Actions tab as a "pages build and deployment" run. The branch holds only the latest site,
# so it does not grow with every publish.
#
#   .\win32web\publish-demo-site.ps1              publish, then push the site
#   .\win32web\publish-demo-site.ps1 -NoPush      publish and stage the site without pushing
param(
    [string]$Remote = "origin",
    [string]$Branch = "win32web-demo-site",
    [switch]$NoPush
)
$ErrorActionPreference = "Stop"
$repo = (Resolve-Path "$PSScriptRoot\..").Path
$work = Join-Path ([IO.Path]::GetTempPath()) "win32web-demo-site"
$publish = Join-Path $work "publish"
$site = Join-Path $work "site"

$source = (git -C $repo rev-parse HEAD).Trim()
$dirty = (git -C $repo status --porcelain --untracked-files=no) -ne $null

# A clean output folder, so files the app no longer publishes do not linger on the site.
if (Test-Path $publish) { Remove-Item -Recurse -Force $publish }
& "$repo\dotnet.cmd" publish -c Release -nodeReuse:false "$repo\src\mono\sample\wasm\winforms-probe\WinForms.Probe.csproj" -o $publish
if ($LASTEXITCODE -ne 0) { throw "dotnet publish failed ($LASTEXITCODE)" }

# The site's own repository: one commit holding exactly the published wwwroot.
if (Test-Path $site) { Remove-Item -Recurse -Force $site }
New-Item -ItemType Directory -Force $site | Out-Null
Copy-Item -Recurse "$publish\wwwroot\*" $site
# No Jekyll: it would drop _framework (a folder starting with an underscore).
New-Item -ItemType File (Join-Path $site ".nojekyll") | Out-Null
$stamp = if ($dirty) { "$source (with uncommitted changes)" } else { $source }
Set-Content -Encoding utf8 (Join-Path $site "version.txt") $stamp

$url = (git -C $repo remote get-url $Remote).Trim()
git -C $site init -q -b $Branch
git -C $site config core.autocrlf false
git -C $site add -A
git -C $site -c user.name="$(git -C $repo config user.name)" -c user.email="$(git -C $repo config user.email)" commit -q -m "Win32Web WinForms demo, built from $stamp"
if ($NoPush) { Write-Host "Site staged in $site (not pushed)."; return }
git -C $site push -f $url "HEAD:refs/heads/$Branch"
if ($LASTEXITCODE -ne 0) { throw "push failed ($LASTEXITCODE)" }
Write-Host "Pushed the site ($stamp) to $Branch; GitHub Pages deploys it to https://samg-coder.github.io/runtime/"

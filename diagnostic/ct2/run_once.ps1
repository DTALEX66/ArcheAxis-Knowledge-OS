# One public standard-runner diagnostic; sparse checkout of diagnostic only; no model, publication or secrets.
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
function Run([string]$Exe,[string[]]$Argv) {
  & $Exe @Argv
  if($LASTEXITCODE -ne 0){throw ("Native command failed: "+$Exe+" ("+$LASTEXITCODE+")")}
}
function AssertHash([string]$Path,[string]$Expected) {
  if(-not (Test-Path -LiteralPath $Path -PathType Leaf)){throw "Required file absent"}
  if((Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash.ToLowerInvariant() -ne $Expected){throw "Hash mismatch: $([IO.Path]::GetFileName($Path))"}
}
$recipe=$PSScriptRoot
$pins=@{
 'requirements-build-win-cp312.txt'='5dd527e4fd3e311158edd2a708c7e070127f2a67bd358a55fc6ab428f65a2c21';
 'private-version.patch'='b823c5320c953cfbbbeb2657d00dabd44c82708887082b093cd343db5f5d7430';
 'build_cpu_wheel.ps1'='da9a8d12588528a0f953f609e425b8b617cf99991297c793bb0d4bd88d6d9b31';
 'verify_cpu_wheel.py'='15eefc7b8773491bbaf5377aa7bbe0b50c88b16abc115067c756c3269b43ee3c';
 'stage_notices.py'='898041713146d261c49f3be38befbe9039db8bcc8894b5b6e722579ecea77f2a'
}
if($env:GITHUB_REPOSITORY -ne 'DTALEX66/ArcheAxis-Knowledge-OS' -or
   $env:GITHUB_REF -ne 'refs/heads/diagnostic/aaos-ct2-cpu-win-notices-once-20270102' -or
   $env:GITHUB_RUN_ATTEMPT -ne '1' -or $env:GITHUB_RUN_ID -notmatch '^[0-9]+$'){throw "Unexpected diagnostic execution context"}
$publicBase='0400843781aff23f083e97c226d6a2d5427620b5'
$checkoutGit=(Get-Command git.exe -ErrorAction Stop).Source
$actualHead=(& $checkoutGit rev-parse HEAD).Trim()
if($LASTEXITCODE -ne 0 -or $actualHead -ne $env:GITHUB_SHA){throw 'Checkout SHA mismatch'}
$parentLine=(& $checkoutGit rev-list --parents -n 1 HEAD).Trim() -split ' '
if($LASTEXITCODE -ne 0 -or $parentLine.Count -ne 2 -or $parentLine[1] -ne $publicBase){throw 'Exactly one approved public parent required'}
$expectedPaths=@(
  '.github/workflows/ct2-cpu-windows-diagnostic.yml'
  'diagnostic/ct2/.gitattributes'
  'diagnostic/ct2/CMakeLists.txt'
  'diagnostic/ct2/README.md'
  'diagnostic/ct2/build_cpu_wheel.ps1'
  'diagnostic/ct2/private-version.patch'
  'diagnostic/ct2/requirements-build-win-cp312.txt'
  'diagnostic/ct2/requirements-probe-win-cp312.txt'
  'diagnostic/ct2/run_once.ps1'
  'diagnostic/ct2/smoke.cpp'
  'diagnostic/ct2/stage_notices.py'
  'diagnostic/ct2/verify_cpu_wheel.py'
)
$delta=@(& $checkoutGit diff-tree --no-commit-id --name-status --no-renames -r $publicBase HEAD)
if($LASTEXITCODE -ne 0 -or $delta.Count -ne $expectedPaths.Count){throw 'Diagnostic changed-path count mismatch'}
$actualPaths=@(foreach($line in $delta){if($line -notmatch '^A	(.+)$'){throw 'All diagnostic paths must be additions'};$Matches[1]})
if(Compare-Object ($expectedPaths | Sort-Object) ($actualPaths | Sort-Object)){throw 'Diagnostic exact path whitelist mismatch'}
Write-Host ("Approved public parent="+$publicBase+" exact added paths="+$actualPaths.Count)
# Verify raw immutable Git object and actual checkout bytes independently.
function GetRawGitBlob([string]$GitExe,[string]$BlobSha) {
 if($BlobSha -notmatch '^[0-9a-f]{40}$'){throw 'Invalid immutable blob identifier'}
 $si=New-Object Diagnostics.ProcessStartInfo
 $si.FileName=$GitExe; $si.Arguments='cat-file blob '+$BlobSha
 $si.UseShellExecute=$false; $si.RedirectStandardOutput=$true
 $proc=[Diagnostics.Process]::Start($si); $mem=New-Object IO.MemoryStream
 try {
   $proc.StandardOutput.BaseStream.CopyTo($mem)
   $proc.WaitForExit()
   if($proc.ExitCode -ne 0){throw 'Raw Git blob read failed'}
   return ,$mem.ToArray()
 } finally {$mem.Dispose();$proc.Dispose()}
}
function ByteFacts([byte[]]$Bytes) {
 $sha=[Security.Cryptography.SHA256]::Create()
 try { $hex=([BitConverter]::ToString($sha.ComputeHash($Bytes))).Replace('-','').ToLowerInvariant() } finally {$sha.Dispose()}
 $lf=0; $crlf=0
 for($i=0;$i -lt $Bytes.Length;$i++){if($Bytes[$i] -eq 10){$lf++;if($i -gt 0 -and $Bytes[$i-1] -eq 13){$crlf++}}}
 return @{sha=$hex;bytes=$Bytes.Length;lf=$lf;crlf=$crlf}
}
foreach($pin in ($pins.GetEnumerator() | Sort-Object Key)){
 $rel='diagnostic/ct2/'+$pin.Key
 $path=Join-Path $recipe $pin.Key
 $rawId=(& $checkoutGit rev-parse ('HEAD:'+$rel)).Trim()
 if($LASTEXITCODE -ne 0){throw 'Immutable recipe blob absent'}
 $attr=(& $checkoutGit check-attr text -- $rel).Trim()
 if($LASTEXITCODE -ne 0 -or $attr -ne ($rel+': text: unset')){throw ('Exact byte path attribute not set: '+$rel)}
 $raw=ByteFacts (GetRawGitBlob $checkoutGit $rawId)
 $work=ByteFacts ([IO.File]::ReadAllBytes($path))
 Write-Host ("Recipe "+$pin.Key+" blob="+$rawId+" rawSha256="+$raw.sha+" rawBytes="+$raw.bytes+" rawLF="+$raw.lf+" rawCRLF="+$raw.crlf+" checkoutSha256="+$work.sha+" checkoutBytes="+$work.bytes+" checkoutLF="+$work.lf+" checkoutCRLF="+$work.crlf)
 if($raw.sha -ne $pin.Value -or $work.sha -ne $pin.Value){throw ('Immutable source bytes mismatch: '+$pin.Key)}
 AssertHash $path $pin.Value
}

$drive=Get-PSDrive D -ErrorAction Stop
Write-Host ("D free bytes before: "+$drive.Free)
if($drive.Free -lt 11GB){throw "BLOCKED: less than 11 GiB usable space on D; not using paid runner, C drive, deletion or another volume"}
$root="D:\aaos-ct2-$($env:GITHUB_RUN_ID)"
if(Test-Path -LiteralPath $root){throw "Diagnostic workspace not fresh"}
New-Item -ItemType Directory -Path $root | Out-Null
Push-Location -LiteralPath $root
try {
 $vswhere=Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Microsoft Visual Studio\Installer\vswhere.exe'
 if(-not(Test-Path -LiteralPath $vswhere -PathType Leaf)){throw "VS2022 locator absent"}
 $vs=(& $vswhere '-products' '*' '-version' '[17.0,18.0)' '-requires' 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64' '-latest' '-property' 'installationPath' | Select-Object -First 1)
 if($LASTEXITCODE -ne 0 -or -not $vs){throw "VS17 x64 toolchain not installed"}
 $launch=Join-Path $vs 'Common7\Tools\Launch-VsDevShell.ps1'
 if(-not(Test-Path -LiteralPath $launch)){throw "Developer Shell launcher not found"}
 & $launch -Arch amd64 -HostArch amd64 -SkipAutomaticLocation
 if($env:VSCMD_ARG_TGT_ARCH -ne 'x64' -and $env:VSCMD_ARG_TGT_ARCH -ne 'amd64'){throw "VS target not x64"}
 $cl=(Get-Command cl.exe -ErrorAction Stop).Source
 $dumpbin=(Get-Command dumpbin.exe -ErrorAction Stop).Source
 $libTool=(Get-Command lib.exe -ErrorAction Stop).Source
 Write-Host ("MSVC compiler file="+(Get-Item -LiteralPath $cl).VersionInfo.FileVersion+" SHA="+(Get-FileHash -LiteralPath $cl).Hash)
 Write-Host ("Windows SDK version="+$env:WindowsSDKVersion+" VCToolsVersion="+$env:VCToolsVersion)
 $candidate=Join-Path $vs 'Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\cmake.exe'
 $cmake=$null
 if(Test-Path -LiteralPath $candidate -PathType Leaf){
   $line=(& $candidate --version | Select-Object -First 1)
   if($LASTEXITCODE -eq 0 -and $line -match 'cmake version (3\.\d+\.\d+)' -and [version]$Matches[1] -ge [version]'3.21.0'){$cmake=$candidate}
 }
 if(-not $cmake){
   $installed=Get-Command cmake.exe -ErrorAction SilentlyContinue
   if($installed){
     $line=(& $installed.Source --version | Select-Object -First 1)
     if($LASTEXITCODE -eq 0 -and $line -match 'cmake version (3\.\d+\.\d+)' -and [version]$Matches[1] -ge [version]'3.21.0'){$cmake=$installed.Source}
   }
 }
 if(-not $cmake){
   $cmZip=Join-Path $root 'cmake-3.31.12-windows-x86_64.zip'
   Invoke-WebRequest -UseBasicParsing 'https://github.com/Kitware/CMake/releases/download/v3.31.12/cmake-3.31.12-windows-x86_64.zip' -OutFile $cmZip
   AssertHash $cmZip '0c4baa40f28b3f8225eb3fdf6946c987b4fe901403b4eaf2fbbd9378100aaa0c'
   Expand-Archive -LiteralPath $cmZip -DestinationPath (Join-Path $root 'cmake')
   $cmake=Join-Path $root 'cmake\cmake-3.31.12-windows-x86_64\bin\cmake.exe'
 }
 $env:PATH=(Split-Path -Parent $cmake)+';'+$env:PATH
 Run $cmake @('--version')
 Write-Host ("CMake SHA="+(Get-FileHash -LiteralPath $cmake).Hash)
 $python=$null
 $toolcache=Join-Path $env:RUNNER_TOOL_CACHE 'Python'
 if(Test-Path -LiteralPath $toolcache -PathType Container){
   $versionFolder=Get-ChildItem -LiteralPath $toolcache -Directory | Where-Object {$_.Name -match '^3\.12\.\d+$' -and (Test-Path -LiteralPath (Join-Path $_.FullName 'x64\python.exe') -PathType Leaf)} | Sort-Object {[version]$_.Name} -Descending | Select-Object -First 1
   if($versionFolder){$python=Join-Path $versionFolder.FullName 'x64\python.exe'}
 }
 if(-not $python){
   $pyLauncher=Get-Command py.exe -ErrorAction SilentlyContinue
   if($pyLauncher){$python=(& $pyLauncher.Source -3.12 -c "import sys; print(sys.executable)" | Select-Object -First 1);if($LASTEXITCODE -ne 0){$python=$null}}
 }
 if(-not $python){throw 'Full official CPython 3.12 x64 unavailable'}
 Run $python @('-c',"import sys,platform,sysconfig,pathlib; assert sys.version_info[:2]==(3,12) and platform.machine().lower() in ('amd64','x86_64'); assert pathlib.Path(sysconfig.get_path('include'),'Python.h').is_file(); assert pathlib.Path(sys.base_prefix,'libs','python312.lib').is_file(); print(sys.version)")
 Write-Host ("Python executable SHA="+(Get-FileHash -LiteralPath $python).Hash)
 $git=(Get-Command git.exe -ErrorAction Stop).Source
 $ct2=Join-Path $root 'ct2-src';$dnnl=Join-Path $root 'onednn-src';$tools=Join-Path $root 'build-wheelhouse'
 New-Item -ItemType Directory -Path $tools | Out-Null
 Run $git @('-c','protocol.file.allow=never','clone','-c','core.autocrlf=false','-c','core.longpaths=true','--depth','1','--branch','v4.8.1','--no-recurse-submodules','https://github.com/OpenNMT/CTranslate2.git',$ct2)
 if((& $git -C $ct2 rev-parse HEAD).Trim() -ne '0d8bcd362ac75ef860ef161d6f0efad0ae439ff0'){throw 'CT2 tag moved'}
 Run $git @('-C',$ct2,'checkout','--detach','0d8bcd362ac75ef860ef161d6f0efad0ae439ff0')
 Run $git @('-c','protocol.file.allow=never','-c','core.autocrlf=false','-c','core.longpaths=true','-C',$ct2,'submodule','update','--init','--depth','1','--','third_party/spdlog','third_party/cpu_features')
 Run $git @('-C',$ct2,'submodule','status')
 Run $git @('-c','protocol.file.allow=never','clone','-c','core.autocrlf=false','-c','core.longpaths=true','--depth','1','--branch','v3.1.1','--no-recurse-submodules','https://github.com/uxlfoundation/oneDNN.git',$dnnl)
 if((& $git -C $dnnl rev-parse HEAD).Trim() -ne '64f6bcbcbab628e96f33a62c3e975f8535a7bde4'){throw 'oneDNN tag moved'}
 Run $git @('-C',$dnnl,'checkout','--detach','64f6bcbcbab628e96f33a62c3e975f8535a7bde4')
 $ctBlobs=@{'CMakeLists.txt'='027d09420542a9087f48854f1b4c6cc79cfcb016';'python/setup.py'='d161d59daa8ed5cec5d87a9d530c2c6bbeaabef3';'python/pyproject.toml'='d62e25b9b5a6f16b90cff7537d573c236646ea61';'src/cpu/backend.cc'='02e818f8a34c3678bb0177720299115500500a11';'src/ops/conv1d_cpu.cc'='a33abb602d186dc5a7f97e650055ab8eec219e6c';'src/cpu/primitives.cc'='3f910c659e28b05497df614bb00c5b14a07adae8';'python/ctranslate2/version.py'='45539407b2bb31df7ce820ac84525669aee494b1'}
 foreach($item in $ctBlobs.GetEnumerator()){if((& $git -C $ct2 hash-object $item.Key).Trim() -ne $item.Value){throw "CT2 source blob mismatch"}}
 if((& $git -C $dnnl hash-object 'cmake/options.cmake').Trim() -ne 'b73d9c17636a0a389e9dc56ffb7aa26cd2a0d783'){throw 'oneDNN flags source mismatch'}
 $env:PYTHONNOUSERSITE='1'
 $env:PYTHONPATH=$null
 Run $python @('-m','pip','--isolated','download','--only-binary=:all:','--no-deps','--require-hashes','--index-url','https://pypi.org/simple','-r',(Join-Path $recipe 'requirements-build-win-cp312.txt'),'-d',$tools)
 Run $python @('-m','pip','--isolated','download','--only-binary=:all:','--no-deps','--require-hashes','--index-url','https://pypi.org/simple','-r',(Join-Path $recipe 'requirements-probe-win-cp312.txt'),'-d',$tools)
 Run $python @('-B',(Join-Path $recipe 'stage_notices.py'),'--ct2-source',$ct2,'--dnnl-source',$dnnl,'--pybind-wheel',(Join-Path $tools 'pybind11-2.11.1-py3-none-any.whl'),'--preflight-only')
 Write-Host ("D free bytes before builds: "+(Get-PSDrive D).Free)
 & (Join-Path $recipe 'build_cpu_wheel.ps1') -Root $root -BuildPython $python
 $wheel=Join-Path $root 'final-wheel\ctranslate2-4.8.1+aaoscpu1-cp312-cp312-win_amd64.whl'
 $donor=Join-Path $root 'ct2-prefix\bin\ctranslate2.dll'
 $dnnlPrefix=Join-Path $root 'onednn-prefix'
 $dnnlLib=Join-Path $dnnlPrefix 'lib\dnnl.lib'
 foreach($p in @($wheel,$donor,$dnnlLib)){if(-not(Test-Path -LiteralPath $p -PathType Leaf)){throw "Build artifact missing"}; Write-Host ("Artifact "+(Split-Path -Leaf $p)+" bytes="+(Get-Item -LiteralPath $p).Length+" SHA256="+(Get-FileHash -Algorithm SHA256 -LiteralPath $p).Hash)}
 # Retain command provenance in this run's logs only. Do not upload wheel or binaries.
 $commands=@(Get-ChildItem -LiteralPath (Join-Path $root 'ct2-build') -Recurse -File -Filter 'link.command.*.tlog')
 if(-not $commands.Count){throw "Missing MSVC actual link command evidence"}
 foreach($cmd in $commands){Write-Host ("Link command SHA="+(Get-FileHash -LiteralPath $cmd.FullName).Hash+" path="+$cmd.FullName);Get-Content -LiteralPath $cmd.FullName}
 Run $dumpbin @('/DEPENDENTS',$donor)
 $listing=@(& $libTool /nologo /LIST $dnnlLib)
 if($LASTEXITCODE -ne 0 -or $listing.Count -eq 0){throw "Could not list reviewed static donor objects"}
 Write-Host ("oneDNN lib listed member lines="+$listing.Count)
 $probe=Join-Path $root 'probe-venv'
 Run $python @('-m','venv',$probe)
 $pcheck=Join-Path $probe 'Scripts\python.exe'
 Run $pcheck @('-m','pip','--isolated','install','--no-deps','--no-index','--require-hashes','--find-links',$tools,'-r',(Join-Path $recipe 'requirements-probe-win-cp312.txt'))
 Run $pcheck @('-m','pip','--isolated','install','--no-deps','--no-index',$wheel)
 Run $pcheck @('-m','pip','check')
 $site=Join-Path $probe 'Lib\site-packages'
 Run $pcheck @((Join-Path $recipe 'verify_cpu_wheel.py'),'--wheel',$wheel,'--donor-dll',$donor,'--ct2-cache',(Join-Path $root 'ct2-build\CMakeCache.txt'),'--dnnl-cache',(Join-Path $root 'onednn-build\CMakeCache.txt'),'--dnnl-prefix',$dnnlPrefix,'--probe-installed',$site)
 # Explicitly probe the same installed static oneDNN donor, with small synthetic arithmetic.
 $smokeBuild=Join-Path $root 'donor-smoke-build'
 Run $cmake @('-S',$recipe,'-B',$smokeBuild,'-G','Visual Studio 17 2022','-A','x64',"-DDNNL_REVIEWED_PREFIX=$dnnlPrefix",'-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreadedDLL')
 Run $cmake @('--build',$smokeBuild,'--config','Release','--parallel','2','--verbose')
 $smoke=Join-Path $smokeBuild 'Release\dnnl_smoke.exe'
 Run $dumpbin @('/DEPENDENTS',$smoke)
 Run $smoke @()
 Write-Host ("D free bytes after: "+(Get-PSDrive D).Free)
 Write-Host 'SELECTED Windows CPU-only source-build/ABI/donor smoke PASS. Real ASR/media/native AAOS package NOT_RUN. Commercial distribution HOLD. No uploaded wheel or release.'
} finally {Pop-Location}

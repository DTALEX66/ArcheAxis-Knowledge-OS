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
 'build_cpu_wheel.ps1'='d4755dc6fa5c20e12faa414c5876df0a09f199a65c940448c7726dd362764d4d';
 'verify_cpu_wheel.py'='15eefc7b8773491bbaf5377aa7bbe0b50c88b16abc115067c756c3269b43ee3c';
 'stage_notices.py'='898041713146d261c49f3be38befbe9039db8bcc8894b5b6e722579ecea77f2a'
}
if($env:GITHUB_REPOSITORY -ne 'DTALEX66/ArcheAxis-Knowledge-OS' -or
   $env:GITHUB_REF -ne 'refs/heads/diagnostic/aaos-ct2-cpu-win2025-v143-ninja-exit-once-20270102' -or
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
function ReadNativeVersion([string]$Exe,[string]$Arguments='--version') {
  $si=New-Object Diagnostics.ProcessStartInfo
  $si.FileName=$Exe; $si.Arguments=$Arguments
  $si.UseShellExecute=$false; $si.CreateNoWindow=$true
  $si.RedirectStandardOutput=$true; $si.RedirectStandardError=$true
  $proc=[Diagnostics.Process]::Start($si)
  try {
    $out=$proc.StandardOutput.ReadToEndAsync()
    $err=$proc.StandardError.ReadToEndAsync()
    if(-not $proc.WaitForExit(30000)){$proc.Kill();$proc.WaitForExit();throw 'Native version probe timed out'}
    $stdout=$out.GetAwaiter().GetResult()
    $stderr=$err.GetAwaiter().GetResult()
    return [pscustomobject]@{ExitCode=$proc.ExitCode;Line=($stdout -split '\r?\n',2)[0].Trim();StandardError=$stderr}
  } finally {$proc.Dispose()}
}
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
 # The workflow activated the exact Microsoft v143 environment in a fresh process.
 $vs=$env:AAOS_V143_VS
 if($vs -notin @('C:\Program Files\Microsoft Visual Studio\18\Enterprise','C:\Program Files\Microsoft Visual Studio\2022\Enterprise')){throw 'Unapproved developer activation source'}
 if($env:VCToolsVersion -ne '14.44.35207' -or $env:VSCMD_ARG_TGT_ARCH -notin @('x64','amd64') -or $env:VSCMD_ARG_HOST_ARCH -notin @('x64','amd64')){throw 'Exact v143 x64 toolchain not activated'}
 $bin=Join-Path $vs 'VC\Tools\MSVC\14.44.35207\bin\Hostx64\x64'
 $cl=(Get-Command cl.exe -ErrorAction Stop).Source
 $dumpbin=(Get-Command dumpbin.exe -ErrorAction Stop).Source
 $libTool=(Get-Command lib.exe -ErrorAction Stop).Source
 $link=(Get-Command link.exe -ErrorAction Stop).Source
 foreach($p in @($cl,$dumpbin,$libTool,$link)){if((Split-Path -Parent $p) -ne $bin){throw 'MSVC command path escaped exact v143 environment'}; Write-Host ("Tool "+(Split-Path -Leaf $p)+" version="+(Get-Item -LiteralPath $p).VersionInfo.FileVersion+" SHA256="+(Get-FileHash -LiteralPath $p).Hash)}
 if((Get-Item -LiteralPath $cl).VersionInfo.FileVersion -notmatch '^19\.44\.' -or (Get-Item -LiteralPath $link).VersionInfo.FileVersion -notmatch '^14\.44\.'){throw 'Wrong compiler/linker family'}
 if($env:WindowsSDKVersion.TrimEnd('\') -ne '10.0.26100.0'){throw 'Required preinstalled SDK 10.0.26100 unavailable'}
 Write-Host ("Windows SDK version="+$env:WindowsSDKVersion+" VCToolsVersion="+$env:VCToolsVersion)
 # No tool installation. The official Server 2025 image contains Android CMake 3.31.5.
 $cmake=Join-Path $env:ANDROID_HOME 'cmake\3.31.5\bin\cmake.exe'
 if(-not (Test-Path -LiteralPath $cmake -PathType Leaf)){throw 'BLOCKED: preinstalled CMake 3.31.5 unavailable'}
 $cmakeLine=(& $cmake --version | Select-Object -First 1)
 if($LASTEXITCODE -ne 0 -or $cmakeLine -notmatch '^cmake version 3\.31\.5$'){throw 'Wrong CMake version'}
 # The CMake 3.31.5 generator supports Ninja 1.11 features for C++/Windows.
 # Ninja is a build-only tool, not a wheel dependency or source/license pin.
 # Inspect actual image-provided direct paths; do not install or trust arbitrary PATH.
 $chocoRoot='C:\ProgramData\Chocolatey'
 $chocoDirect=Join-Path $chocoRoot 'lib\ninja\tools'
 $chocoShim=Join-Path $chocoRoot 'bin\ninja.exe'
 $sdkNinja=Split-Path -Parent $cmake
 $vsNinja=Join-Path $vs 'Common7\IDE\CommonExtensions\Microsoft\CMake\Ninja'
 $trustedDirs=@($chocoDirect,$sdkNinja,$vsNinja)
 $candidates=@((Join-Path $chocoDirect 'ninja.exe'),(Join-Path $sdkNinja 'ninja.exe'),(Join-Path $vsNinja 'ninja.exe'),$chocoShim)
 $candidates+=@(Get-Command ninja.exe -All -CommandType Application -ErrorAction SilentlyContinue | ForEach-Object {$_.Source})
 $found=@()
 foreach($path in ($candidates | Sort-Object -Unique)){
   if(-not(Test-Path -LiteralPath $path -PathType Leaf)){Write-Host ("Ninja path absent: "+$path);continue}
   $item=Get-Item -LiteralPath $path
   $dir=Split-Path -Parent $item.FullName
   $isShim=$item.FullName -eq $chocoShim
   if($dir -notin $trustedDirs -and -not $isShim){Write-Host 'Ignoring Ninja PATH candidate outside trusted image tool directories';continue}
   if(($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0){Write-Host ("Ignoring redirected Ninja path: "+$item.FullName);continue}
   $probe=ReadNativeVersion $item.FullName
   $line=$probe.Line
   $code=$probe.ExitCode
   $hash=(Get-FileHash -Algorithm SHA256 -LiteralPath $item.FullName).Hash
   Write-Host ("Observed Ninja path="+$item.FullName+" exit="+$code+" version="+$line+" stderrChars="+$probe.StandardError.Length+" SHA256="+$hash)
   # Chocolatey bin may be a shim; only direct physical, reviewed binary paths
   # may be selected (the direct package path is independently inspected).
   if($isShim -or $code -ne 0 -or $line -notmatch '^\d+\.\d+\.\d+$'){continue}
   $ver=[version]$line
   if($ver -lt [version]'1.11.0' -or $ver -ge [version]'2.0.0'){continue}
   $found+=[pscustomobject]@{Path=$item.FullName;Version=$ver;SHA256=$hash}
 }
 if(-not $found.Count){throw 'BLOCKED: no trusted preinstalled stable Ninja >=1.11,<2.0'}
 $picked=$found | Sort-Object @{Expression={$_.Version};Descending=$true},Path | Select-Object -First 1
 $ninja=$picked.Path
 Write-Host ("Selected Ninja path="+$ninja+" version="+$picked.Version+" SHA256="+$picked.SHA256)
 Write-Host ("CMake="+$cmakeLine+" SHA="+(Get-FileHash -LiteralPath $cmake).Hash)
 # Qualify this exact generator, compiler and linker before any source download.
 # A tiny isolated synthetic C/static-lib + C++ executable proves x64 Release
 # static linking with actual MSVC 19.44, not a version string or dry run.
 $gs=Join-Path $root 'generator-smoke-src';$gb=Join-Path $root 'generator-smoke-build'
 New-Item -ItemType Directory -Path $gs | Out-Null
 [IO.File]::WriteAllText((Join-Path $gs 'CMakeLists.txt'),@'
cmake_minimum_required(VERSION 3.17)
project(v143_ninja_preflight LANGUAGES C CXX)
if(NOT MSVC OR NOT MSVC_VERSION EQUAL 1944 OR NOT CMAKE_SIZEOF_VOID_P EQUAL 8)
  message(FATAL_ERROR "Expected MSVC 19.44 x64")
endif()
add_library(probe STATIC probe.c)
add_executable(generator_smoke main.cpp)
target_link_libraries(generator_smoke PRIVATE probe)
'@,[Text.Encoding]::ASCII)
 [IO.File]::WriteAllText((Join-Path $gs 'probe.c'),@'
#if !defined(_M_X64) || _MSC_VER != 1944
#error Wrong C compiler or architecture
#endif
int probe(void) { return 42; }
'@,[Text.Encoding]::ASCII)
 [IO.File]::WriteAllText((Join-Path $gs 'main.cpp'),@'
#if !defined(_M_X64) || _MSC_VER != 1944
#error Wrong C++ compiler or architecture
#endif
extern "C" int probe(void);
static_assert(sizeof(void*) == 8, "Expected x64");
int main() { return probe() == 42 ? 0 : 1; }
'@,[Text.Encoding]::ASCII)
 Run $cmake @('-S',$gs,'-B',$gb,'-G','Ninja Multi-Config',"-DCMAKE_MAKE_PROGRAM=$ninja","-DCMAKE_C_COMPILER=$cl","-DCMAKE_CXX_COMPILER=$cl",'-DCMAKE_CONFIGURATION_TYPES=Release','-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreadedDLL')
 Run $cmake @('--build',$gb,'--config','Release','--parallel','2','--verbose')
 $smokeExe=Join-Path $gb 'Release\generator_smoke.exe'
 if(-not (Test-Path -LiteralPath $smokeExe -PathType Leaf)){throw 'Generator smoke executable absent'}
 Run $smokeExe @()
 Write-Host ("Generator/actual v143 C+C++ static link preflight PASS SHA256="+(Get-FileHash -LiteralPath $smokeExe).Hash)
 $env:AAOS_V143_CMAKE=$cmake
 $env:AAOS_V143_NINJA=$ninja
 $env:PATH=(Split-Path -Parent $cmake)+';'+$env:PATH
 # Setuptools must use the same activated v143 environment and not rediscover a newer VS.
 $env:DISTUTILS_USE_SDK='1'
 $env:MSSdk='1'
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
 # The build itself uses --verbose; this independently extracts the exact
 # generated Release link command for the same physical donor.
 $commands=@(& $ninja -C (Join-Path $root 'ct2-build') -f build-Release.ninja -t commands)
 if($LASTEXITCODE -ne 0){throw 'Release command extraction failed'}
 $links=@($commands | Where-Object {$_ -match 'ctranslate2\.dll' -and $_ -match 'link\.exe' -and $_ -match '/out:'})
 if($links.Count -ne 1){throw 'Missing unique MSVC Release link command'}
 Write-Host ("Ninja Release link command: "+$links[0])
 $donorPattern='onednn-prefix[\\/]lib[\\/]dnnl\.lib'
 if($links[0] -notmatch $donorPattern){
   # MSVC long link lines may use response files. Build ran with -d keeprsp.
   # Only a retained response file referenced by this exact link command counts.
   $matchesRsp=@(Get-ChildItem -LiteralPath (Join-Path $root 'ct2-build') -Recurse -File -Filter '*.rsp' | Where-Object {
     $links[0].IndexOf($_.Name,[StringComparison]::OrdinalIgnoreCase) -ge 0 -and
     (Get-Content -LiteralPath $_.FullName -Raw) -match $donorPattern
   })
   if($matchesRsp.Count -ne 1){throw 'Reviewed static donor not established in direct link or unique referenced response file'}
   Write-Host ("Referenced Release link response SHA256="+(Get-FileHash -LiteralPath $matchesRsp[0].FullName).Hash)
   Get-Content -LiteralPath $matchesRsp[0].FullName
 }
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
 Run $cmake @('-S',$recipe,'-B',$smokeBuild,'-G','Ninja Multi-Config',"-DCMAKE_MAKE_PROGRAM=$ninja","-DCMAKE_C_COMPILER=$cl","-DCMAKE_CXX_COMPILER=$cl",'-DCMAKE_CONFIGURATION_TYPES=Release',"-DDNNL_REVIEWED_PREFIX=$dnnlPrefix",'-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreadedDLL')
 Run $cmake @('--build',$smokeBuild,'--config','Release','--parallel','2','--verbose')
 $smoke=Join-Path $smokeBuild 'Release\dnnl_smoke.exe'
 Run $dumpbin @('/DEPENDENTS',$smoke)
 Run $smoke @()
 Write-Host ("D free bytes after: "+(Get-PSDrive D).Free)
 Write-Host 'SELECTED Windows CPU-only source-build/ABI/donor smoke PASS. Real ASR/media/native AAOS package NOT_RUN. Commercial distribution HOLD. No uploaded wheel or release.'
} finally {Pop-Location}

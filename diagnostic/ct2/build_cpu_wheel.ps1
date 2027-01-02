# SOURCE-ONLY future native recipe. Never run against the live AAOS project.
# The owner must approve the target Windows toolchain and the isolated build.
[CmdletBinding()]
param(
 [Parameter(Mandatory=$true)][string]$Root,
 [Parameter(Mandatory=$true)][string]$BuildPython
)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
function Run([string]$Exe,[string[]]$Argv) {
 & $Exe @Argv
 if ($LASTEXITCODE -ne 0) { throw ("Native command failed: "+$Exe+" ("+$LASTEXITCODE+")") }
}
function Full([string]$P) { (Resolve-Path -LiteralPath $P).ProviderPath }
function Owned([string]$P) {
 $p2=[IO.Path]::GetFullPath($P)
 if(-not $p2.StartsWith($RootFull+'\',[StringComparison]::OrdinalIgnoreCase)){throw "Path escaped isolated root"}
 return $p2
}
$RootFull=Full $Root
if($RootFull -notmatch '^D:\\.+'){throw 'Use a dedicated non-C-drive isolated workspace'}
if((Get-Item -LiteralPath $RootFull).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Root is redirected'}
$CT2=Full (Owned (Join-Path $RootFull 'ct2-src'))
$DNNL=Full (Owned (Join-Path $RootFull 'onednn-src'))
$Tools=Full (Owned (Join-Path $RootFull 'build-wheelhouse'))
foreach($p in @($CT2,$DNNL,$Tools)){ if((Get-Item -LiteralPath $p).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Redirected input root'};[void](Owned $p)}
$Python=Full $BuildPython
$git=(Get-Command git.exe -ErrorAction Stop).Source
$cmake=$env:AAOS_V143_CMAKE
if(-not (Test-Path -LiteralPath $cmake -PathType Leaf)){throw 'Exact CMake executable absent'}
$cl=(Get-Command cl.exe -ErrorAction Stop).Source
$ninja=$env:AAOS_V143_NINJA
if(-not (Test-Path -LiteralPath $ninja -PathType Leaf)){throw 'Exact Ninja executable absent'}
if($env:VCToolsVersion -ne '14.44.35207' -or $env:VSCMD_ARG_TGT_ARCH -notin @('x64','amd64')){throw 'Exact v143 x64 build environment required'}
if((Get-Item -LiteralPath $cl).VersionInfo.FileVersion -notmatch '^19\.44\.'){throw 'Unexpected MSVC compiler family'}
& $Python -c "import sys,platform; assert sys.version_info[:2]==(3,12) and platform.machine().lower() in ('amd64','x86_64')"
if($LASTEXITCODE -ne 0){throw 'Wrong build Python (requires full CPython3.12 x64)'}
foreach($item in @((Join-Path $RootFull 'ct2-src'),(Join-Path $RootFull 'onednn-src'))) {
 $wanted=if($item -eq (Join-Path $RootFull 'ct2-src')){'0d8bcd362ac75ef860ef161d6f0efad0ae439ff0'}else{'64f6bcbcbab628e96f33a62c3e975f8535a7bde4'}
 $h=& $git -C $item rev-parse HEAD
 if($LASTEXITCODE -ne 0 -or ([string]$h).Trim() -ne $wanted){throw 'Source mismatch'}
 $st=@(& $git -C $item status --porcelain --untracked-files=all)
 if($LASTEXITCODE -ne 0 -or $st.Count -ne 0){throw 'Source worktree is not clean'}
}
$activePins=@{'third_party/spdlog'='76fb40d95455f249bd70824ecfcae7a8f0930fa3';'third_party/cpu_features'='8a494eb1e158ec2050e5f699a504fbc9b896a43b'}
foreach($sub in $activePins.GetEnumerator()) {
 $child=Join-Path $CT2 $sub.Key
 $h=& $git -C $child rev-parse HEAD
 if($LASTEXITCODE -ne 0 -or ([string]$h).Trim() -ne $sub.Value){throw 'Active CPU submodule source mismatch'}
 $st=@(& $git -C $child status --porcelain --untracked-files=all)
 if($LASTEXITCODE -ne 0 -or $st.Count -ne 0){throw 'Active submodule is dirty'}
}
$Venv=Owned (Join-Path $RootFull 'build-venv')
$DBuild=Owned (Join-Path $RootFull 'onednn-build');$DPrefix=Owned (Join-Path $RootFull 'onednn-prefix')
$CBuild=Owned (Join-Path $RootFull 'ct2-build');$CPrefix=Owned (Join-Path $RootFull 'ct2-prefix')
$Raw=Owned (Join-Path $RootFull 'raw-wheel');$Unpack=Owned (Join-Path $RootFull 'unpacked-wheel');$Final=Owned (Join-Path $RootFull 'final-wheel')
foreach($p in @($Venv,$DBuild,$DPrefix,$CBuild,$CPrefix,$Raw,$Unpack,$Final)){if(Test-Path -LiteralPath $p){throw "Expected fresh output path: $p"}}
Write-Output ("MSVC:"+$cl);Run $cmake @('--version')
Run $Python @('-m','venv',$Venv)
$P=Join-Path $Venv 'Scripts\python.exe'
Run $P @('-m','pip','install','--no-index','--no-deps','--require-hashes','--find-links',$Tools,'-r',(Join-Path $PSScriptRoot 'requirements-build-win-cp312.txt'))
Run $P @('-m','pip','check')
$pybind=Join-Path $Tools 'pybind11-2.11.1-py3-none-any.whl'
if((Get-FileHash -Algorithm SHA256 -LiteralPath $pybind).Hash.ToLower() -ne '33cdd02a6453380dd71cc70357ce388ad1ee8d32bd0e38fc22b273d050aa29b3'){throw 'Build-only pybind11 wheel mismatch'}
Run $cmake @('-S',$DNNL,'-B',$DBuild,'-G','Ninja Multi-Config',"-DCMAKE_MAKE_PROGRAM=$ninja","-DCMAKE_C_COMPILER=$cl","-DCMAKE_CXX_COMPILER=$cl",'-DCMAKE_CONFIGURATION_TYPES=Release',"-DCMAKE_INSTALL_PREFIX=$DPrefix",'-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreadedDLL','-DDNNL_LIBRARY_TYPE=STATIC','-DDNNL_CPU_RUNTIME=SEQ','-DDNNL_GPU_RUNTIME=NONE','-DDNNL_ENABLE_PRIMITIVE=ALL','-DDNNL_ENABLE_WORKLOAD=INFERENCE','-DONEDNN_BUILD_GRAPH=OFF','-DDNNL_BUILD_EXAMPLES=OFF','-DDNNL_BUILD_TESTS=OFF')
Run $cmake @('--build',$DBuild,'--config','Release','--parallel','4','--verbose','--target','install')
$Dlib=Join-Path $DPrefix 'lib\dnnl.lib';$Dinclude=Join-Path $DPrefix 'include'
if(-not(Test-Path -LiteralPath $Dlib -PathType Leaf) -or -not(Test-Path -LiteralPath $Dinclude -PathType Container)){throw 'No exact reviewed static oneDNN donor'}
Run $cmake @('-S',$CT2,'-B',$CBuild,'-G','Ninja Multi-Config',"-DCMAKE_MAKE_PROGRAM=$ninja","-DCMAKE_C_COMPILER=$cl","-DCMAKE_CXX_COMPILER=$cl",'-DCMAKE_CONFIGURATION_TYPES=Release',"-DCMAKE_INSTALL_PREFIX=$CPrefix",'-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreadedDLL',"-DDNNL_INCLUDE_DIR=$Dinclude","-DDNNL_LIBRARY=$Dlib",'-DWITH_MKL=OFF','-DWITH_DNNL=ON','-DWITH_ACCELERATE=OFF','-DWITH_OPENBLAS=OFF','-DWITH_RUY=OFF','-DWITH_CUDA=OFF','-DWITH_CUDNN=OFF','-DWITH_HIP=OFF','-DCUDA_DYNAMIC_LOADING=OFF','-DWITH_TENSOR_PARALLEL=OFF','-DWITH_FLASH_ATTN=OFF','-DOPENMP_RUNTIME=NONE','-DBUILD_SHARED_LIBS=ON','-DBUILD_CLI=OFF','-DBUILD_TESTS=OFF','-DENABLE_CPU_DISPATCH=ON')
Run $cmake @('--build',$CBuild,'--config','Release','--parallel','4','--verbose','--target','install','--','-d','keeprsp')
$donor=Join-Path $CPrefix 'bin\ctranslate2.dll'
if(-not(Test-Path -LiteralPath $donor -PathType Leaf)){throw 'No exact CT2 shared build output'}
if(-not(Test-Path -LiteralPath (Join-Path $CPrefix 'lib\ctranslate2.lib') -PathType Leaf)){throw 'No CT2 import library'}
Run $git @('-C',$CT2,'apply','--check',(Join-Path $PSScriptRoot 'private-version.patch'))
Run $git @('-C',$CT2,'apply',(Join-Path $PSScriptRoot 'private-version.patch'))
if((& $git -C $CT2 hash-object 'python/ctranslate2/version.py').Trim() -ne '5642f138e1edfc37c571a8f7bcbb5a14083ff1c2'){throw 'Private version postimage mismatch'}
$package=Join-Path $CT2 'python\ctranslate2'
if(@(Get-ChildItem -LiteralPath $package -Filter '*.dll' -File).Count -ne 0){throw 'Unexpected existing vendor DLL in source package'}
Copy-Item -LiteralPath $donor -Destination (Join-Path $package 'ctranslate2.dll')
$prev=$env:CTRANSLATE2_ROOT;$par=$env:CMAKE_BUILD_PARALLEL_LEVEL
Push-Location -LiteralPath (Join-Path $CT2 'python')
try {
 $env:CTRANSLATE2_ROOT=$CPrefix;$env:CMAKE_BUILD_PARALLEL_LEVEL='4'
 Run $P @('setup.py','bdist_wheel','-d',$Raw)
} finally {Pop-Location;$env:CTRANSLATE2_ROOT=$prev;$env:CMAKE_BUILD_PARALLEL_LEVEL=$par}
$wheel='ctranslate2-4.8.1+aaoscpu1-cp312-cp312-win_amd64.whl'
$rawWheel=Join-Path $Raw $wheel
if(-not(Test-Path -LiteralPath $rawWheel -PathType Leaf)){throw 'Unexpected wheel tag/identity'}
Run $P @('-m','wheel','unpack',$rawWheel,'-d',$Unpack)
$unpacked=Join-Path $Unpack 'ctranslate2-4.8.1+aaoscpu1'
if(-not(Test-Path -LiteralPath $unpacked -PathType Container)){throw 'Unexpected wheel unpack root'}
Run $P @((Join-Path $PSScriptRoot 'stage_notices.py'),'--ct2-source',$CT2,'--dnnl-source',$DNNL,'--pybind-wheel',$pybind,'--unpacked-wheel',$unpacked)
New-Item -ItemType Directory -Path $Final | Out-Null
Run $P @('-m','wheel','pack',$unpacked,'-d',$Final)
Run $P @((Join-Path $PSScriptRoot 'verify_cpu_wheel.py'),'--wheel',(Join-Path $Final $wheel),'--donor-dll',$donor,'--ct2-cache',(Join-Path $CBuild 'CMakeCache.txt'),'--dnnl-cache',(Join-Path $DBuild 'CMakeCache.txt'),'--dnnl-prefix',$DPrefix)
Write-Output 'STATIC CHECK ONLY. Native installed CPU/ASR, linking source evidence, redistribution rights, final package still HOLD.'

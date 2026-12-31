@echo off
setlocal
if "%~1"=="--help" (
    type "%~dp0..\runtime\launcher_help.txt" || exit /b 1
    exit /b 0
)
if not "%~1"=="" (
    echo Unknown option. Use --help for usage.>&2
    exit /b 2
)
echo Legacy Python HTTP service only. Use --help for desktop instructions.>&2
pushd "%~dp0..\.." || exit /b 1
call :launch
set "STATUS=%ERRORLEVEL%"
popd
endlocal & exit /b %STATUS%

:launch
set "REPO=%CD%"
set "RUNTIME=%REPO%\.project-local\task-runtime"
set "CACHE=%REPO%\.project-local\cache"
if not exist "%RUNTIME%\tmp" mkdir "%RUNTIME%\tmp"
if not exist "%CACHE%\pip" mkdir "%CACHE%\pip"
if not exist "%CACHE%\uv" mkdir "%CACHE%\uv"
set "TEMP=%RUNTIME%\tmp"
set "TMP=%TEMP%"
set "TMPDIR=%TEMP%"
set "PIP_CACHE_DIR=%CACHE%\pip"
set "UV_CACHE_DIR=%CACHE%\uv"
where uv >nul 2>&1
if not errorlevel 1 set "UV=uv"
if not defined UV if exist "%LOCALAPPDATA%\hermes\bin\uv.exe" set "UV=%LOCALAPPDATA%\hermes\bin\uv.exe"
if not defined UV (
    echo uv executable is required; add uv to PATH or install the approved project toolchain>&2
    exit /b 1
)
if exist ".venv\Scripts\python.exe" goto install
call "%UV%" venv ".venv"
if errorlevel 1 exit /b %ERRORLEVEL%
:install
set "PYTHON=%REPO%\.venv\Scripts\python.exe"
call "%UV%" pip install --python "%PYTHON%" -r "%REPO%\requirements.txt"
if errorlevel 1 exit /b %ERRORLEVEL%
"%PYTHON%" "%REPO%\scripts\runtime\dev.py" -- "%PYTHON%" -m app.runtime_entrypoint core
exit /b %ERRORLEVEL%

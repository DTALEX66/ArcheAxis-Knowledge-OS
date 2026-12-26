@echo off
setlocal
if "%~1"=="--help" (
    type "%~dp0scripts\runtime\launcher_help.txt" || exit /b 1
    exit /b 0
)
if not "%~1"=="" (
    echo Unknown option. Use --help for usage.>&2
    exit /b 2
)
echo Legacy Python HTTP service only. Use --help for desktop instructions.>&2
pushd "%~dp0" || exit /b 1
call :launch
set "STATUS=%ERRORLEVEL%"
popd
endlocal & exit /b %STATUS%

:launch
call .venv\Scripts\activate
if errorlevel 1 exit /b %ERRORLEVEL%

echo Running one-shot schema migration...
python scripts\runtime\dev.py -- python -m app.runtime_entrypoint migrate
if errorlevel 1 exit /b %ERRORLEVEL%

echo Starting compatibility service on port 8000
echo   Core docs:      http://127.0.0.1:8000/docs
echo   Knowledge docs: http://127.0.0.1:8000/kb/docs
python scripts\runtime\dev.py -- python -m app.runtime_entrypoint core
exit /b %ERRORLEVEL%

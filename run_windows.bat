@echo off
call scripts\project_env.bat
if errorlevel 1 exit /b 1
python -m venv .venv
call .venv\Scripts\activate.bat
if errorlevel 1 exit /b 1
pip install -r requirements.txt
python -m app.runtime_entrypoint core

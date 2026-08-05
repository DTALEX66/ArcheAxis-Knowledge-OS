. $PSScriptRoot\scripts\project_env.ps1
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m app.runtime_entrypoint core

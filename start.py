import subprocess
import time
import webbrowser
import sys
import os
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
BACKEND_DIR = ROOT_DIR / "backend"
FRONTEND_DIR = ROOT_DIR / "vocalclone-ai"

def get_python_exe():
    venv_py = BACKEND_DIR / ".venv" / "Scripts" / "python.exe"
    if venv_py.exists():
        return str(venv_py)
    local_py = Path(os.path.expandvars(r"%LOCALAPPDATA%\Programs\Python\Python311\python.exe"))
    if local_py.exists():
        return str(local_py)
    return sys.executable

def main():
    print("=" * 65)
    print("      VOCALCLONE AI - STARTING BACKEND & FRONTEND TOGETHER      ")
    print("=" * 65)

    py_exe = get_python_exe()

    # 1. Start Backend in separate window
    print("\n[1/3] Starting FastAPI Backend on http://localhost:8000 ...")
    backend_cmd = f'start "VocalClone AI - Backend" cmd /k "cd /d "{BACKEND_DIR}" && "{py_exe}" run.py"'
    os.system(backend_cmd)

    # Wait 3 seconds for backend to initialize
    time.sleep(3)

    # 2. Start Frontend in separate window
    print("[2/3] Starting React Vite Frontend on http://localhost:5173 ...")
    frontend_cmd = f'start "VocalClone AI - Frontend" cmd /k "cd /d "{FRONTEND_DIR}" && npm.cmd run dev"'
    os.system(frontend_cmd)

    # Wait 2 seconds for Vite
    time.sleep(2)

    # 3. Open browser automatically
    print("[3/3] Opening browser at http://localhost:5173 ...")
    webbrowser.open("http://localhost:5173")

    print("\n" + "=" * 65)
    print(" [OK] Both Backend and Frontend are now running!")
    print("      - Frontend UI:  http://localhost:5173")
    print("      - Backend API: http://localhost:8000")
    print("      - Swagger Docs: http://localhost:8000/docs")
    print("=" * 65)

if __name__ == "__main__":
    main()

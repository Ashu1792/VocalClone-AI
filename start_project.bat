@echo off
title VocalClone AI Launcher
echo =====================================================================
echo         VocalClone AI: Starting Full Stack Engine
echo         GLA University - B.Tech CSE (AIML) Mini-Project
echo =====================================================================

REM Locate Python Executable (prioritize backend .venv, then local Python 3.11, then py/python)
set "PY_EXE="
if exist "%~dp0backend\.venv\Scripts\python.exe" (
    set "PY_EXE=%~dp0backend\.venv\Scripts\python.exe"
) else if exist "%LOCALAPPDATA%\Programs\Python\Python311\python.exe" (
    set "PY_EXE=%LOCALAPPDATA%\Programs\Python\Python311\python.exe"
) else (
    set "PY_EXE=python"
)

echo [1/2] Launching Backend Server on port 8000...
start "VocalClone AI - Backend" cmd /k "cd /d \"%~dp0backend\" && \"%PY_EXE%\" run.py"

timeout /t 3 /nobreak >nul

echo [2/2] Launching Frontend Studio on port 5173...
start "VocalClone AI - Frontend" cmd /k "cd /d \"%~dp0vocalclone-ai\" && npm.cmd run dev"

timeout /t 2 /nobreak >nul

echo Opening browser at http://localhost:5173 ...
start http://localhost:5173

echo.
echo =====================================================================
echo [SUCCESS] Backend and Frontend are running in separate windows!
echo   - Web Studio:   http://localhost:5173
echo   - Backend Docs: http://localhost:8000/docs
echo (You can close this window now, but keep the other two open)
echo =====================================================================
pause

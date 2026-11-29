@echo off
setlocal enableextensions
chcp 65001 >nul
title Sauvegarde des navigateurs - Favoris et mots de passe

rem ============================================================
rem  Lanceur pour recup_navigateurs.py
rem  Double-cliquez sur ce fichier. Il verifie Python, installe
rem  la dependance necessaire, puis ouvre la fenetre du script.
rem ============================================================

cd /d "%~dp0"

set "SCRIPT=%~dp0recup_navigateurs.py"

if not exist "%SCRIPT%" (
    echo.
    echo [ERREUR] Fichier introuvable : recup_navigateurs.py
    echo Placez ce .bat dans le meme dossier que recup_navigateurs.py
    echo.
    pause
    exit /b 1
)

rem --- Recherche d'un interpreteur Python ---
set "PY="
where py >nul 2>&1 && set "PY=py"
if not defined PY where python >nul 2>&1 && set "PY=python"

if not defined PY (
    echo.
    echo [ERREUR] Python n'est pas installe (ou absent du PATH).
    echo Installez-le depuis https://www.python.org/downloads/
    echo en cochant "Add Python to PATH", puis relancez ce fichier.
    echo.
    pause
    start "" "https://www.python.org/downloads/"
    exit /b 1
)

echo Verification de la dependance "cryptography"...
%PY% -m pip install --quiet --disable-pip-version-check cryptography

echo Lancement...
echo.
%PY% "%SCRIPT%"

if errorlevel 1 (
    echo.
    echo Une erreur s'est produite.
    pause
)

endlocal

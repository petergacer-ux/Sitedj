@echo off
setlocal enableextensions
chcp 65001 >nul
title Sauvegarde des navigateurs - Favoris et mots de passe

rem ============================================================
rem  Lanceur pour recup_navigateurs.py
rem  La fenetre reste TOUJOURS ouverte a la fin (pause).
rem  Un journal est ecrit a cote : journal_sauvegarde.txt
rem ============================================================

cd /d "%~dp0"
set "LOG=%~dp0journal_sauvegarde.txt"
echo ============ %date% %time% ============> "%LOG%"

set "SCRIPT=%~dp0recup_navigateurs.py"
if not exist "%SCRIPT%" (
    echo [ERREUR] Fichier introuvable : recup_navigateurs.py
    echo Placez ce .bat dans le MEME dossier que recup_navigateurs.py
    echo [ERREUR] recup_navigateurs.py introuvable>> "%LOG%"
    goto :fin
)

rem --- Recherche d'un interpreteur Python REEL ---
rem  On teste que l'interpreteur s'execute vraiment : cela ecarte le
rem  faux "python.exe" de Windows qui ne fait qu'ouvrir le Microsoft Store.
set "PY="
for %%C in (py python python3) do (
    if not defined PY (
        %%C -c "import sys" >nul 2>&1 && set "PY=%%C"
    )
)

if not defined PY (
    echo.
    echo [ERREUR] Python n'est pas installe, ou absent du PATH.
    echo.
    echo   1. Telechargez Python sur https://www.python.org/downloads/
    echo   2. IMPORTANT : cochez "Add Python to PATH" pendant l'installation
    echo   3. Relancez ce fichier .bat
    echo.
    echo [ERREUR] Python introuvable>> "%LOG%"
    start "" "https://www.python.org/downloads/"
    goto :fin
)

echo Python detecte : %PY%
%PY% --version
%PY% --version >> "%LOG%" 2>&1

echo.
echo Installation de la dependance "cryptography" (une seule fois)...
%PY% -m pip install --disable-pip-version-check cryptography >> "%LOG%" 2>&1

echo.
echo Lancement de la fenetre du script...
echo.
%PY% "%SCRIPT%"
set "CODE=%errorlevel%"
echo Code de sortie du script : %CODE%
echo Code de sortie du script : %CODE%>> "%LOG%"

:fin
echo.
echo ---------------------------------------------------------
echo  Fin. Lisez le message ci-dessus.
echo  Un journal detaille a ete ecrit dans :
echo  %LOG%
echo ---------------------------------------------------------
echo.
pause
endlocal

@echo off
rem Double-click to open the film, the explorer and the studio. Needs Python 3, nothing else.
cd /d "%~dp0"
where py >nul 2>nul && (py -3 tools\soma.py serve --open) || (python tools\soma.py serve --open)
pause

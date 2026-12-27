@echo off
if not exist "%~dp0setup.ps1" (
  echo Unzip the whole download first: right-click the zip, choose Extract All, then run setup.cmd from the new folder.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1" %*
pause

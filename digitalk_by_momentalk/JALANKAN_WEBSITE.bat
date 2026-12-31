@echo off
setlocal
cd /d "%~dp0"
title digitalk by momentalk
if not exist "index.html" (
  echo File index.html tidak ditemukan.
  echo Pastikan file BAT berada di dalam folder digitalk_by_momentalk.
  pause
  exit /b 1
)
start "" "%~dp0index.html"
exit /b 0

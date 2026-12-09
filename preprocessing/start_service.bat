@echo off
echo Starting SmartMed Preprocessing Service on port 5001...
python "%~dp0preprocess_service.py" 5001
pause

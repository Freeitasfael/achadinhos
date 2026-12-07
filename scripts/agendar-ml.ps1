# Agenda a coleta do Mercado Livre neste PC a cada 30 min (só roda com o PC ligado e você logado).
# Uso:      powershell -ExecutionPolicy Bypass -File scripts\agendar-ml.ps1
# Remover:  Unregister-ScheduledTask -TaskName "Achadinhos - coleta ML" -Confirm:$false
$ErrorActionPreference = "Stop"
$pasta = Split-Path -Parent $PSScriptRoot
New-Item -ItemType Directory -Force (Join-Path $pasta "logs") | Out-Null

# roda escondido (sem piscar janela) e grava o resultado em logs\ml-coleta.log
$cmd = "cd /d `"$pasta`" && npm run -s ml:coleta >> logs\ml-coleta.log 2>&1"
$vbs = Join-Path $pasta "scripts\ml-coleta-oculto.vbs"
$cmdVbs = $cmd -replace '"', '""'   # no VBScript, aspas dentro de texto são dobradas
Set-Content -Encoding ASCII $vbs ('CreateObject("WScript.Shell").Run "cmd /c ' + $cmdVbs + '", 0, True')

$acao = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "`"$vbs`""
$inicio = (Get-Date).Date.AddHours((Get-Date).Hour).AddMinutes(([math]::Floor((Get-Date).Minute / 30) + 1) * 30)
$gatilho = New-ScheduledTaskTrigger -Once -At $inicio -RepetitionInterval (New-TimeSpan -Minutes 30)
$opcoes = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 20)
Register-ScheduledTask -TaskName "Achadinhos - coleta ML" -Action $acao -Trigger $gatilho -Settings $opcoes `
  -Description "Coleta ofertas do Mercado Livre (IP do Brasil) e põe na fila do Supabase. O envio é feito pelo Render." -Force | Out-Null
Write-Host "Agendado: a cada 30 min a partir de $($inicio.ToString('HH:mm')). Log: $pasta\logs\ml-coleta.log"

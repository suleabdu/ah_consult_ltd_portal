# Runs the backup of the live database (scripts/live-backup.mjs) every day on this computer.
#   Turn on:   powershell -ExecutionPolicy Bypass -File scripts\schedule-backup.ps1
#   Turn off:  powershell -ExecutionPolicy Bypass -File scripts\schedule-backup.ps1 -Off
# If the computer is off at the chosen time, the backup runs soon after it is next switched on and signed in.
param([string]$At = '13:00', [switch]$Off)
$ErrorActionPreference = 'Stop'
$name = 'AH Consult daily backup'
if ($Off) { Unregister-ScheduledTask -TaskName $name -Confirm:$false; Write-Output "Turned off: $name. Existing backups were kept."; return }
$script = Join-Path $PSScriptRoot 'live-backup.mjs'
$node = (Get-Command node.exe).Source
# conhost --headless keeps a black window from appearing on the screen.
$action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument "--headless `"$node`" `"$script`"" -WorkingDirectory (Split-Path $PSScriptRoot)
$trigger = New-ScheduledTaskTrigger -Daily -At $At
# Windows gives scheduled tasks its lowest priority (7), which can starve the backup on a busy computer; 5 is normal.
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RunOnlyIfNetworkAvailable -MultipleInstances IgnoreNew -Priority 5 -ExecutionTimeLimit (New-TimeSpan -Hours 1)
$who = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings -Principal $who -Description 'Encrypted copy of the live AH Consult database and uploaded files. See docs/RUNBOOK.md.' -Force | Out-Null
$next = (Get-ScheduledTaskInfo -TaskName $name).NextRunTime
Write-Output "Turned on: $name, every day at $At. Next run: $next"

# بيسجّل عامل المنصة يشتغل تلقائياً مع دخول الويندوز، ويعيد تشغيل نفسه إذا وقع.
$ErrorActionPreference = 'Stop'
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$vbs = Join-Path $dir 'start-hidden.vbs'
$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "`"$vbs`"" -WorkingDirectory $dir
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'Manassa-Worker' -Description 'عامل المنصة: الطاقم الرقمي والإشعارات' -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Write-Host 'تم: العامل بيشتغل مع كل دخول للويندوز.'

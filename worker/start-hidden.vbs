' بيشغّل عامل المنصة بالخلفية بدون نافذة (Task Scheduler بيستدعيه عند الدخول للويندوز)
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = dir
sh.Run """C:\Users\USER\tools\node\node.exe"" ""worker.js""", 0, False

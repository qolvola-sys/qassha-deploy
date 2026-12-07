' يشغّل watchdog.cmd مخفيًا (بلا نافذة سوداء) — يستخدمه التشغيل التلقائي.
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
sh.Run "cmd /c """ & fso.GetParentFolderName(WScript.ScriptFullName) & "\watchdog.cmd""", 0, False

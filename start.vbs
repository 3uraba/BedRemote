' Starts BedRemote with no window. The token comes from the user's environment variables.
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
sh.Environment("PROCESS")("BEDREMOTE_TOKEN") = sh.Environment("USER")("BEDREMOTE_TOKEN")
sh.Run "node server.js", 0, False

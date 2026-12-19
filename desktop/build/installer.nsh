; Ask before deleting user data and keep it by default.
!macro customUnInstall
  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Remove your Kando data as well?$\r$\n$\r$\nChoose No to keep your boards, settings and backups in $APPDATA\Kando." IDNO kandoKeepData
  RMDir /r "$APPDATA\Kando"
  kandoKeepData:
!macroend

# -*- coding: utf-8 -*-
; The retired engine was shipped by an earlier 0.1.0 build. NSIS copies
; over equal versions without removing obsolete resources. Never mix them.
!macro NSIS_HOOK_PREINSTALL
  IfFileExists "$INSTDIR\runtime\Lib\site-packages\fitz\*.*" aaos_pdf_conflict
  IfFileExists "$INSTDIR\runtime\Lib\site-packages\pymupdf\*.*" aaos_pdf_conflict
  IfFileExists "$INSTDIR\runtime\Lib\site-packages\pymupdf-*.dist-info" aaos_pdf_conflict
  IfFileExists "$INSTDIR\runtime\Scripts\pymupdf.exe" aaos_pdf_conflict aaos_pdf_clean
  aaos_pdf_conflict:
    IfSilent aaos_pdf_stop
    MessageBox MB_OK|MB_ICONSTOP "检测到旧版 PDF 组件，已停止覆盖。请先正常卸载旧版星环知识系统并保留个人资料，然后重新运行安装程序。"
  aaos_pdf_stop:
    SetErrorLevel 2
    Abort
  aaos_pdf_clean:
!macroend

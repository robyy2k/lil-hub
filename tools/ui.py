#!/usr/bin/env python3
"""Inspeciona/toca na UI de um aparelho Android via script ADB local.

Sem endereço nem caminho pessoal embutido: informe por variável de
ambiente ou argumento.

  LILHUB_UI_ADB_SCRIPT  caminho do script adb.py (obrigatório)
  LILHUB_UI_DEVICE      IP/host do aparelho (obrigatório)

Uso:
  LILHUB_UI_ADB_SCRIPT=/caminho/adb.py LILHUB_UI_DEVICE=192.168.1.50 \
      python3 tools/ui.py show
  ... python3 tools/ui.py tap "texto"
  ... python3 tools/ui.py shot /tmp/shot.png
  python3 tools/ui.py --adb-script /caminho/adb.py --device 192.168.1.50 show
"""
import argparse
import os
import re
import subprocess
import sys


def adb_cmd(args, *cmds):
    return subprocess.run(
        ["python3", args.adb_script, args.device, *cmds],
        capture_output=True, text=True, timeout=180)


def sh(args, *cmds):
    return adb_cmd(args, "shell", *cmds).stdout


def dump(args):
    out = sh(args, "uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; "
                   "cat /sdcard/ui.xml")
    nodes = []
    for m in re.finditer(
            r'text="([^"]*)"[^>]*focused="(\w+)"[^>]*'
            r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', out):
        t, f, x1, y1, x2, y2 = m.groups()
        if t:
            nodes.append((t, f == "true", int(x1), int(y1),
                          int(x2), int(y2)))
    return nodes


def show(args):
    for t, f, x1, y1, x2, y2 in dump(args):
        print(("FOC " if f else "    ") + f"{t!r} [{x1},{y1}][{x2},{y2}]")


def tap_text(args, sub):
    for t, f, x1, y1, x2, y2 in dump(args):
        if sub.lower() in t.lower():
            sh(args, f"input tap {(x1 + x2) // 2} {(y1 + y2) // 2}")
            print("tapped", t)
            return True
    print("NOT FOUND", sub)
    return False


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--adb-script",
                    default=os.environ.get("LILHUB_UI_ADB_SCRIPT", ""),
                    help="caminho do script adb.py "
                         "(ou env LILHUB_UI_ADB_SCRIPT)")
    ap.add_argument("--device",
                    default=os.environ.get("LILHUB_UI_DEVICE", ""),
                    help="IP/host do aparelho (ou env LILHUB_UI_DEVICE)")
    ap.add_argument("cmd", choices=["show", "tap", "shot"])
    ap.add_argument("arg", nargs="?", default="")
    args = ap.parse_args(argv)
    if not args.adb_script or not args.device:
        ap.error("informe --adb-script/--device ou as variáveis "
                 "LILHUB_UI_ADB_SCRIPT e LILHUB_UI_DEVICE")
    if args.cmd == "show":
        show(args)
    elif args.cmd == "tap":
        if not args.arg:
            ap.error("tap precisa do texto")
        return 0 if tap_text(args, args.arg) else 1
    elif args.cmd == "shot":
        if not args.arg:
            ap.error("shot precisa do caminho de saída")
        sh(args, "screencap -p /sdcard/shot.png")
        adb_cmd(args, "pull", "/sdcard/shot.png", args.arg)
        print("shot", args.arg)
    return 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""
CAD 측정 뷰어 원클릭 실행 — x_t 변환 서버 + 웹 서버를 한 터미널에서 관리
"""
import os
import signal
import subprocess
import sys
import time
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WEB_PORT = int(os.environ.get("CAD_WEB_PORT", "8080"))
XT_PORT = int(os.environ.get("XT_CONVERT_PORT", "8766"))


def main():
    procs = []

    def shutdown(*_):
        print("\n서버 종료 중...")
        for p in procs:
            if p.poll() is None:
                p.terminate()
        for p in procs:
            try:
                p.wait(timeout=5)
            except subprocess.TimeoutExpired:
                p.kill()
        sys.exit(0)

    signal.signal(signal.SIGINT, shutdown)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, shutdown)

    print("=" * 50)
    print("  CAD 측정 뷰어 — 원클릭 실행")
    print(f"  x_t 변환 서버 : {XT_PORT}")
    print(f"  웹 뷰어 서버  : {WEB_PORT}")
    print("=" * 50)

    env = os.environ.copy()
    env.setdefault("XT_CONVERT_PORT", str(XT_PORT))

    print("[1/2] x_t 변환 서버 시작...")
    procs.append(
        subprocess.Popen(
            [sys.executable, str(ROOT / "server" / "convert_server.py")],
            cwd=ROOT,
            env=env,
        )
    )
    time.sleep(1.5)

    print("[2/2] 웹 서버 시작...")
    procs.append(
        subprocess.Popen(
            [sys.executable, "-m", "http.server", str(WEB_PORT)],
            cwd=ROOT,
        )
    )
    time.sleep(0.8)

    url = f"http://localhost:{WEB_PORT}"
    print(f"\n준비 완료: {url}")
    print(f"x_t 변환 상태: http://127.0.0.1:{XT_PORT}/health")
    print("종료: Ctrl+C\n")
    webbrowser.open(url)

    while True:
        for p in procs:
            if p.poll() is not None:
                print(f"서버가 종료되었습니다 (코드 {p.returncode}).")
                shutdown()
        time.sleep(0.5)


if __name__ == "__main__":
    main()
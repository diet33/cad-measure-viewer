"""
x_t 변환 모듈 — Siemens NX (UF_PS_import + VRML/STL)
"""
import os
import subprocess
import tempfile
from pathlib import Path

NX_CANDIDATES = [
    r"C:\Program Files\Siemens\NX 10.0",
    r"C:\Program Files\Siemens\NX 12.0",
    r"C:\Program Files\Siemens\NX 11.0",
    r"C:\Program Files\UGS\NX 6.0",
]


def find_nx_root():
    for root in NX_CANDIDATES:
        if os.path.isdir(root) and os.path.isfile(os.path.join(root, "UGII", "run_journal.exe")):
            return root
    return None


def convert_xt_file(input_xt: str, output_dir: str = None, timeout=300) -> str:
    """x_t → VRML(.wrl, 색상 포함) 또는 STL 변환. 변환된 파일 경로 반환."""
    input_xt = os.path.abspath(input_xt)
    if not os.path.isfile(input_xt):
        raise FileNotFoundError(f"파일 없음: {input_xt}")

    nx_root = find_nx_root()
    if not nx_root:
        raise RuntimeError(
            "Siemens NX가 설치되어 있지 않습니다.\n"
            "x_t 변환에는 NX 10 이상이 필요합니다."
        )

    if output_dir is None:
        output_dir = tempfile.mkdtemp(prefix="xt_conv_")
    os.makedirs(output_dir, exist_ok=True)

    base = Path(input_xt).stem
    output_base = os.path.join(output_dir, base + "_converted")

    run_journal = os.path.join(nx_root, "UGII", "run_journal.exe")
    journal = Path(__file__).parent / "nx_export_step.py"

    env = os.environ.copy()
    ugii = os.path.join(nx_root, "UGII")
    env["UGII_BASE_DIR"] = nx_root
    env["UGII_ROOT_DIR"] = nx_root
    env["PATH"] = ugii + os.pathsep + env.get("PATH", "")
    env["XT_INPUT"] = input_xt
    env["XT_OUTPUT"] = output_base + ".out"

    proc = subprocess.run(
        [run_journal, str(journal)],
        cwd=ugii,
        env=env,
        capture_output=True,
        text=True,
        timeout=timeout,
    )

    stdout = proc.stdout or ""
    stderr = proc.stderr or ""

    if proc.returncode != 0 and "OK:" not in stdout:
        err = (stderr + stdout).strip()[-600:]
        raise RuntimeError(f"NX x_t 변환 실패:\n{err}")

    # NX journal: XT_OUTPUT이 *.out 이면 실제 출력은 동일 stem의 .wrl/.stl
    stem = output_base
    if stem.endswith(".out"):
        stem = stem[:-4]

    if "OK:" in stdout:
        ok_path = stdout.split("OK:")[-1].strip().split("\n")[0].strip()
        if os.path.isfile(ok_path) and os.path.getsize(ok_path) > 100:
            return ok_path

    for ext in (".wrl", ".stl", ".stp", ".igs"):
        for base in (stem, output_base):
            candidate = base + ext
            if os.path.isfile(candidate) and os.path.getsize(candidate) > 100:
                return candidate

    # 출력 디렉터리 전체 스캔 (NX가 다른 이름으로 저장한 경우)
    out_dir = Path(output_dir)
    for ext in (".wrl", ".stl"):
        matches = sorted(
            out_dir.glob(f"*{ext}"),
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )
        for p in matches:
            if p.stat().st_size > 100:
                return str(p)

    raise RuntimeError("x_t 변환 후 출력 파일을 찾을 수 없습니다.\n" + (stdout + stderr)[-400:])
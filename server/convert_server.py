#!/usr/bin/env python3
"""
x_t 로컬 변환 서버
브라우저 CAD 뷰어에서 x_t 업로드 시 NX로 VRML/STL 변환 후 반환

실행: python server/convert_server.py
포트: 8766 (기본)
"""
import cgi
import json
import mimetypes
import os
import sys
import tempfile
import traceback
from http.server import HTTPServer, BaseHTTPRequestHandler
from pathlib import Path

# server 모듈 경로
sys.path.insert(0, str(Path(__file__).parent))
from xt_converter import convert_xt_file, find_nx_root

PORT = int(os.environ.get("XT_CONVERT_PORT", "8766"))
HOST = os.environ.get("XT_CONVERT_HOST", "127.0.0.1")


class ConvertHandler(BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        if self.path in ("/", "/health", "/status"):
            nx = find_nx_root()
            info = {
                "status": "ok",
                "nx_installed": nx is not None,
                "nx_path": nx,
                "message": "x_t 변환 서버 실행 중" if nx else "NX 미설치 — x_t 변환 불가",
            }
            body = json.dumps(info, ensure_ascii=False).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self._cors()
            self.end_headers()
            self.wfile.write(body)
            return

        self.send_response(404)
        self._cors()
        self.end_headers()

    def do_POST(self):
        if self.path not in ("/convert/xt", "/convert"):
            self.send_response(404)
            self._cors()
            self.end_headers()
            return

        try:
            content_type = self.headers.get("Content-Type", "")
            if "multipart/form-data" not in content_type:
                raise ValueError("multipart/form-data 로 파일을 전송해주세요.")

            form = cgi.FieldStorage(
                fp=self.rfile,
                headers=self.headers,
                environ={
                    "REQUEST_METHOD": "POST",
                    "CONTENT_TYPE": content_type,
                    "CONTENT_LENGTH": self.headers.get("Content-Length", "0"),
                },
            )

            if "file" not in form:
                raise ValueError("file 필드가 없습니다.")

            file_item = form["file"]
            if not file_item.filename:
                raise ValueError("파일명이 비어 있습니다.")

            filename = os.path.basename(file_item.filename)
            ext = Path(filename).suffix.lower()
            if ext not in (".x_t", ".xt"):
                raise ValueError(f"x_t 파일만 지원합니다: {ext}")

            tmp_dir = tempfile.mkdtemp(prefix="xt_upload_")
            input_path = os.path.join(tmp_dir, filename)

            with open(input_path, "wb") as f:
                if hasattr(file_item, "file"):
                    f.write(file_item.file.read())
                else:
                    f.write(file_item.value)

            print(f"[변환 시작] {filename}")
            result_path = convert_xt_file(input_path, tmp_dir)
            print(f"[변환 완료] {result_path}")

            mime, _ = mimetypes.guess_type(result_path)
            if result_path.endswith(".wrl"):
                mime = "model/vrml"
            elif result_path.endswith(".stl"):
                mime = "model/stl"
            elif not mime:
                mime = "application/octet-stream"

            with open(result_path, "rb") as f:
                data = f.read()

            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Disposition", f'inline; filename="{os.path.basename(result_path)}"')
            self.send_header("X-Converted-From", filename)
            self.send_header("X-Converted-Format", Path(result_path).suffix)
            self._cors()
            self.end_headers()
            self.wfile.write(data)

        except Exception as e:
            err_body = json.dumps(
                {"success": False, "message": str(e)},
                ensure_ascii=False,
            ).encode("utf-8")
            self.send_response(500)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self._cors()
            self.end_headers()
            self.wfile.write(err_body)
            traceback.print_exc()

    def log_message(self, fmt, *args):
        print(f"[{self.log_date_time_string()}] {fmt % args}")


def main():
    nx = find_nx_root()
    print("=" * 50)
    print("  CAD x_t 변환 서버")
    print(f"  http://{HOST}:{PORT}")
    print(f"  NX 설치: {'예 — ' + nx if nx else '아니오'}")
    print("=" * 50)
    server = HTTPServer((HOST, PORT), ConvertHandler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n서버 종료")
        server.server_close()


if __name__ == "__main__":
    main()
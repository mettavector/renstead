#!/usr/bin/env python3
"""Local HTTP server for Renstead (http://127.0.0.1:8765)."""
import json
import mimetypes
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import sync

ROOT = Path(__file__).resolve().parent
WEB_DIR = ROOT / "web"
HOST = "127.0.0.1"
PORT = int(os.environ.get("RENSTEAD_PORT", "8766"))
LOCK = threading.Lock()


class RensteadHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def _valid_host(self) -> bool:
        return self.headers.get("Host") in (f"{HOST}:{PORT}", f"localhost:{PORT}")

    def _send(self, payload, status: int = 200, mime: str = "application/json") -> None:
        raw = payload if isinstance(payload, bytes) else json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", f"{mime}; charset=utf-8" if mime.startswith(("text/", "application/json", "application/javascript")) else mime)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if not self._valid_host():
            return self.send_error(403)
        path = self.path.split("?", 1)[0]
        if path == "/api/catalog":
            if not sync.CATALOG_FILE.exists():
                with LOCK:
                    sync.sync_live()
            data = sync.load_json(sync.CATALOG_FILE, {})
            data["localMode"] = True
            return self._send(data)
        if path == "/health":
            return self._send({"status": "ok", "app": "Renstead"})
        rel = "index.html" if path == "/" else path.lstrip("/")
        target = (WEB_DIR / rel).resolve()
        if not str(target).startswith(str(WEB_DIR.resolve())) or not target.is_file():
            return self.send_error(404)
        mime, _ = mimetypes.guess_type(str(target))
        return self._send(target.read_bytes(), 200, mime or "application/octet-stream")

    def do_POST(self):
        if not self._valid_host():
            return self.send_error(403)
        origin = self.headers.get("Origin", "")
        if origin not in (f"http://{HOST}:{PORT}", f"http://localhost:{PORT}"):
            return self.send_error(403)
        path = self.path.split("?", 1)[0]
        try:
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length)) if length > 0 else {}
        except Exception:
            return self._send({"error": "Invalid JSON body"}, 400)

        try:
            with LOCK:
                if path == "/api/refresh":
                    data = sync.sync_live()
                    data["localMode"] = True
                    return self._send(data)
                if path == "/api/feature":
                    url = body.get("url", "")
                    on = bool(body.get("featured", True))
                    data = sync.set_featured(url, on)
                    data["localMode"] = True
                    return self._send(data)
                return self.send_error(404)
        except Exception as exc:
            return self._send({"error": str(exc)}, 400)


def main() -> None:
    os.umask(0o077)
    server = ThreadingHTTPServer((HOST, PORT), RensteadHandler)
    print(f"Renstead running at http://{HOST}:{PORT}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()

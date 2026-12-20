#!/usr/bin/env python3
"""Small local preview server with the clean URLs used by Vercel."""
from __future__ import annotations
import argparse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent
FRONTEND = ROOT / "frontend"
ROUTES = {
    "/": "index.html",
    "/index": "index.html",
    "/apply": "apply.html",
    "/student-login": "student-login.html",
    "/staff-login": "staff-login.html",
    "/admin-register": "admin-register.html",
    "/tutor": "tutor.html",
    "/admin-dashboard": "admin-dashboard.html",
    "/portal": "portal.html",
    "/payment-success": "payment-success.html",
    "/forgot-password": "forgot-password.html",
}
# /services/<name> addresses (frontend/vercel.json rewrites) and their page files.
SERVICES = {"architecture": "architecture", "construction": "construction",
            "interior-design": "interior", "consultancy": "consultancy"}

class CleanURLHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(FRONTEND), **kwargs)

    def _clean(self, request_path: str):
        """Return the page file for a clean address such as /how-to-apply, or None."""
        normalized = request_path.rstrip("/") or "/"
        if normalized in ROUTES:
            return ROUTES[normalized]
        if normalized.startswith("/services/"):
            name = SERVICES.get(normalized[len("/services/"):])
            return f"services-{name}.html" if name else None
        name = normalized.lstrip("/")
        if name and "/" not in name and "." not in name and (FRONTEND / f"{name}.html").is_file():
            return f"{name}.html"
        return None

    def do_GET(self) -> None:
        # Like Vercel's cleanUrls: /page.html moves to /page, so the address never shows ".html".
        parts = urlsplit(self.path)
        if parts.path.endswith(".html") and (FRONTEND / parts.path.lstrip("/")).is_file():
            clean = parts.path[:-5]
            clean = "/" if clean in ("/index", "") else clean
            self.send_response(308)
            self.send_header("Location", clean + (f"?{parts.query}" if parts.query else ""))
            self.end_headers()
            return
        super().do_GET()

    def translate_path(self, path: str) -> str:
        # Match Vercel's extensionless routes while preserving normal asset paths.
        page = self._clean(urlsplit(path).path)
        if page:
            path = "/" + page
        return super().translate_path(path)

    def log_message(self, fmt: str, *args) -> None:
        print("[local] " + (fmt % args))

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Serve AH Student Hub with Vercel-style clean routes.")
    parser.add_argument("--port", type=int, default=8888)
    args = parser.parse_args()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), CleanURLHandler)
    print(f"AH Student Hub local frontend: http://localhost:{args.port}")
    print("Clean URLs enabled; Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping local server…")
    finally:
        server.server_close()

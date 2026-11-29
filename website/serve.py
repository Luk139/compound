#!/usr/bin/env python3
"""
serve.py
------------------------------------------------------------------
A local dev server for testing the website, identical to
`python3 -m http.server` except it adds one header:
Cross-Origin-Opener-Policy: same-origin-allow-popups

That header is what a popup-based Google sign-in (signInWithPopup)
needs in order to hand its result back to the page that opened it —
without it, modern Chrome silently blocks that handoff, so Google's
sign-in succeeds but the site never finds out. Plain http.server
doesn't send this header at all, which was the actual root cause of
sign-in "doing nothing" after picking an account.

Usage: python3 serve.py [port]  (defaults to 8000)
------------------------------------------------------------------
"""

import http.server
import socketserver
import sys

port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cross-Origin-Opener-Policy', 'same-origin-allow-popups')
        super().end_headers()


with socketserver.TCPServer(('', port), Handler) as httpd:
    print(f'Serving at http://localhost:{port} (with the COOP header Firebase sign-in needs)')
    httpd.serve_forever()

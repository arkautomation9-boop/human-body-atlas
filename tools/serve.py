"""Serves ../web on this computer only and opens it in the browser. Used by start.bat."""
import functools
import http.server
import os
import sys
import threading
import webbrowser

WEB = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web")


class Handler(http.server.SimpleHTTPRequestHandler):
    # Fixed types: Windows can have .js registered as text/plain, and browsers refuse that.
    extensions_map = {
        "": "application/octet-stream",
        ".html": "text/html; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".json": "application/json",
        ".txt": "text/plain; charset=utf-8",
    }

    def log_message(self, *args):
        pass


class Server(http.server.ThreadingHTTPServer):
    # On Windows, address reuse would let two programs share one port.
    allow_reuse_address = os.name != "nt"


def main():
    handler = functools.partial(Handler, directory=WEB)
    for port in range(8123, 8223):
        try:
            server = Server(("127.0.0.1", port), handler)
            break
        except OSError:  # port in use or reserved
            continue
    else:
        sys.exit("No free port found between 8123 and 8222.")
    url = "http://127.0.0.1:%d/" % port
    print("Human body atlas: %s  (close this window to stop)" % url, flush=True)
    if "--no-browser" not in sys.argv:
        threading.Timer(0.5, webbrowser.open, [url]).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


main()

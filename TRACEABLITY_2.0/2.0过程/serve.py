"""Serve the draft on loopback, optionally with the original museum catalogue."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
import sys
from urllib.parse import parse_qs, unquote, urlsplit

HERE = Path(__file__).resolve().parent
WEB = HERE / "web"
ART_PATH = "/dive-api/artwork"
FILES = {f"/dive/{file.name}": file for file in WEB.iterdir() if file.is_file()}


class Standalone(SimpleHTTPRequestHandler):
    def do_GET(self):
        if urlsplit(self.path).path.startswith("/dive-api/"):
            self.send_error(404)
            return
        super().do_GET()


def catalogue_handler():
    original = HERE.parents[1] / "local_interface"
    sys.path.insert(0, str(original))
    from server import E, Handler
    from PIL import Image, ImageOps

    class DiveHandler(Handler):
        def artwork(self, query):
            ident = parse_qs(query).get("id", [""])[0]
            item = E.by_id.get(ident)
            if not item or item["kind"] != "image":
                return self.answer({"error": "Artwork is outside the image catalogue."}, 404)
            try:
                with Image.open(E.image_path(item)) as source:
                    image = ImageOps.exif_transpose(source)
                    image.thumbnail((560, 560))
                    output = BytesIO()
                    image.convert("RGB").save(output, "JPEG", quality=88)
            except (OSError, RuntimeError, ValueError):
                return self.answer({"error": "This catalogue image is unavailable."}, 404)
            data = output.getvalue()
            self.send_response(200)
            self.send_header("Content-Type", "image/jpeg")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            url = urlsplit(self.path)
            path = unquote(url.path)
            if path == ART_PATH:
                try:
                    return self.artwork(url.query)
                except (BrokenPipeError, ConnectionResetError):
                    return
            if path == "/dive":
                self.send_response(308)
                self.send_header("Location", "/dive/")
                self.end_headers()
                return
            if path == "/dive/":
                return self.file(WEB / "index.html")
            if path in FILES:
                return self.file(FILES[path])
            return super().do_GET()

    return DiveHandler


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalogue", action="store_true", help="use the restored original museum archive")
    parser.add_argument("--port", type=int, default=8901)
    args = parser.parse_args()
    handler = catalogue_handler() if args.catalogue else partial(Standalone, directory=str(WEB))
    with ThreadingHTTPServer(("127.0.0.1", args.port), handler) as server:
        suffix = "/dive/" if args.catalogue else "/"
        print(f"Spatial Memory: http://127.0.0.1:{server.server_port}{suffix}", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()

"""Run the original TRACEABILITY site with the 2.0 print and Spatial Memory steps."""
import argparse
from http.server import ThreadingHTTPServer
from io import BytesIO
from pathlib import Path
import sys
from urllib.parse import parse_qs, urlsplit

HERE = Path(__file__).resolve().parent
WEB = HERE / "web"
ORIGINAL = HERE.parents[1] / "local_interface"
REVISION_ASSETS = {
    f"/revision/{name}": WEB / name
    for name in ("app.js", "camera.js", "contours.js", "dive.js", "style.css", "tunnel.js")
}
PAGES = {"/": WEB / "index.html", "/projection/left": WEB / "wall.html",
         "/projection/right": WEB / "wall.html"}


def revision_handler(original):
    sys.path.insert(0, str(original.resolve()))
    from server import E, Handler
    from PIL import Image, ImageOps

    class RevisionHandler(Handler):
        def artwork(self, query):
            ident = parse_qs(query).get("id", [""])[0]
            item = E.by_id.get(ident)
            if not item or item["kind"] != "image":
                return self.answer({"error": "Choose an artwork from the catalogue."}, 404)
            try:
                with Image.open(E.image_path(item)) as source:
                    image = ImageOps.exif_transpose(source)
                    image.thumbnail((560, 560))
                    output = BytesIO()
                    image.convert("RGB").save(output, "JPEG", quality=89)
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
            path = url.path
            try:
                if path == "/api/dive-artwork":
                    return self.artwork(url.query)
                if path in PAGES:
                    return self.file(PAGES[path])
                if path in REVISION_ASSETS:
                    return self.file(REVISION_ASSETS[path])
                return super().do_GET()
            except (BrokenPipeError, ConnectionResetError):
                return

    return RevisionHandler


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--original-interface", type=Path, default=ORIGINAL,
                        help="local_interface directory with the original data and models")
    parser.add_argument("--port", type=int, default=8901)
    args = parser.parse_args()
    original = args.original_interface.resolve()
    if not (original / "server.py").is_file():
        parser.error("Point --original-interface to the original local_interface directory.")
    if not (original / "data" / "manifest.json").is_file():
        parser.error("Restore the original coursework dataset to local_interface/data first.")
    with ThreadingHTTPServer(("127.0.0.1", args.port), revision_handler(original)) as server:
        print(f"TRACEABILITY: http://127.0.0.1:{server.server_port}/", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()

"""Install the pinned local PDF and OCR assets for Document Engine."""
import argparse
import base64
import hashlib
from io import BytesIO
import json
from pathlib import Path
import tarfile
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
from urllib.request import urlopen

def install(cache):
    vendor = Path(__file__).resolve().parent
    manifest = json.loads((vendor / "pdf-assets.json").read_text(encoding="utf-8"))
    with TemporaryDirectory(dir=vendor) as temp:
        staged = Path(temp)
        for package in manifest:
            url = package["url"]
            name = urlsplit(url).path.rsplit("/", 1)[-1]
            if cache is None:
                with urlopen(url, timeout=30) as response:
                    archive = response.read()
            else:
                local_name = 'tesseract.js-data-' + name if '/@tesseract.js-data/' in url else name
                archive = (cache / local_name).read_bytes()
            algorithm, expected = package["integrity"].split("-", 1)
            actual = base64.b64encode(hashlib.new(algorithm, archive).digest()).decode("ascii")
            if actual != expected:
                raise ValueError(f"Checksum mismatch for {name}")
            with tarfile.open(fileobj=BytesIO(archive), mode="r:gz") as bundle:
                for source, destination in package["files"].items():
                    out = staged / destination
                    out.parent.mkdir(parents=True, exist_ok=True)
                    out.write_bytes(bundle.extractfile(source).read())
        for path in staged.rglob("*"):
            if path.is_file():
                destination = vendor / path.relative_to(staged)
                destination.parent.mkdir(parents=True, exist_ok=True)
                path.replace(destination)

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, help="Directory containing predownloaded npm tarballs")
    install(parser.parse_args().cache)
    print("Local PDF and OCR assets installed.")

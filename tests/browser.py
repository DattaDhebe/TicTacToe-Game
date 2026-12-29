"""Run the HTML smoke test in a temporary profile with a real browser clock."""
import errno
import json
import os
from contextlib import contextmanager
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from subprocess import Popen, TimeoutExpired
from tempfile import TemporaryDirectory
from threading import Event, Thread
from time import sleep

done = Event()


class Checks(SimpleHTTPRequestHandler):
    def do_POST(self):
        if self.path != "/report":
            self.send_error(404)
            return
        report = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        print(report["log"])
        self.server.passed = report["outcome"] == "pass"
        self.send_response(204)
        self.end_headers()
        done.set()


@contextmanager
def chrome_profile():
    profile = TemporaryDirectory()
    try:
        yield profile.name
    finally:
        # Chrome helpers can flush profile data just after the main process exits.
        for attempt in range(6):
            try:
                profile.cleanup()
                break
            except OSError as error:
                if error.errno != errno.ENOTEMPTY or attempt == 5:
                    raise
                sleep(0.1 * (attempt + 1))


def main():
    os.chdir(Path(__file__).resolve().parents[1])
    chrome = os.environ.get("CHROME_BIN", "google-chrome")
    with ThreadingHTTPServer(("127.0.0.1", 0), Checks) as server, chrome_profile() as profile:
        url = f"http://127.0.0.1:{server.server_port}/tests/browser.html?report"
        Thread(target=server.serve_forever, daemon=True).start()
        browser = Popen([chrome, "--headless", "--disable-gpu", "--no-first-run",
                         f"--user-data-dir={profile}", url])
        try:
            if not done.wait(30):
                raise SystemExit("Timed out waiting for the browser checks")
            if not server.passed:
                raise SystemExit("Browser checks failed")
        finally:
            server.shutdown()
            browser.terminate()
            try:
                browser.wait(timeout=5)
            except TimeoutExpired:
                browser.kill()
                browser.wait()


if __name__ == "__main__":
    main()

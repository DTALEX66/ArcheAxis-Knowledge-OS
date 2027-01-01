"""Bounded retries for opening a pinned CI GET, before any body or file I/O."""
import time
import urllib.error
import urllib.request


def open_pinned(url, user_agent):
    # One connection budget, including backoff. Never replay a partial body.
    deadline = time.monotonic() + 60
    for attempt in range(3):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise TimeoutError("Public asset connection budget exhausted")
        request = urllib.request.Request(url, headers={"User-Agent": user_agent})
        try:
            return urllib.request.urlopen(request, timeout=remaining)
        except urllib.error.HTTPError as error:
            error.close()
            if attempt == 2 or error.code not in (429, 502, 503, 504):
                raise
            delay = 2 ** attempt
            value = (error.headers or {}).get("Retry-After")
            if value is not None:
                # Only honor short delta-seconds. Never shorten a longer or
                # unrecognized server delay (including an absolute HTTP date).
                value = value.strip()
                if not value.isascii() or not value.isdecimal() or len(value) > 2:
                    raise
                delay = max(delay, int(value))
            if delay > 8 or time.monotonic() + delay >= deadline:
                raise
            time.sleep(delay)

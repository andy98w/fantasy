"""Shared public NBA feed cooldown. Never wraps authenticated fantasy access."""
import time
from threading import Lock
from urllib.parse import urlsplit
from email.utils import parsedate_to_datetime
import httpx


class PublicFeed:
    def __init__(self, request=None, clock=time.time):
        self.request = request or httpx.get
        self.clock = clock
        self.states = {}
        self.lock = Lock()

    def get(self, url, **kwargs):
        with self.lock:
            return self._get(url, **kwargs)

    def _get(self, url, **kwargs):
        origin = urlsplit(url).netloc
        state = self.states.setdefault(origin, {"retry_at": 0, "failures": 0})
        if self.clock() < state["retry_at"]:
            raise RuntimeError('NBA feed cooling down')
        try:
            request = kwargs.pop("_request", None) or self.request
            response = request(url, **kwargs)
        except Exception:
            state["retry_at"] = self.clock() + 900
            raise
        if response.status_code in (403, 429):
            state["failures"] += 1
            delay = min(3600, 900 * 2 ** min(state["failures"] - 1, 2))
            retry = response.headers.get('retry-after', '')
            try:
                delay = max(delay, float(retry) if retry.isdigit() else parsedate_to_datetime(retry).timestamp() - self.clock())
            except (ValueError, TypeError, OverflowError):
                pass
            state["retry_at"] = self.clock() + delay
        elif response.is_success:
            state["failures"] = 0
        else:
            state["retry_at"] = self.clock() + 900
        response.raise_for_status()
        return response


public_feed = PublicFeed()

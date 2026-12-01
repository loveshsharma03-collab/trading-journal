"""Serve the journal and a read-only MT5 snapshot on this Windows computer."""
import argparse
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from functools import partial
from hashlib import sha256
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from threading import Lock
from time import monotonic
from urllib.parse import urlsplit
import webbrowser

SCHEMA = 'mt5-journal-v1'
PUBLIC_DIR = Path(__file__).resolve().parent / 'docs'
TRADE_TYPES = {0, 1}
TRADING_CHARGE_TYPES = {7, 8, 9, 17}
CLOSE_ENTRIES = {1, 2, 3}


def amount(value):
    number = Decimal(str(value))
    if not number.is_finite():
        raise ValueError('MT5 returned an invalid numeric value.')
    return format(number, 'f')


def snapshot(mt5):
    start = datetime(1970, 1, 1, tzinfo=timezone.utc)
    now = datetime.now(timezone.utc)
    if not mt5.initialize(timeout=5000):
        raise RuntimeError('Open MT5 and sign in to your broker account.')
    try:
        terminal = mt5.terminal_info()
        if terminal is None or not terminal.connected:
            raise RuntimeError('MT5 is offline. Check the terminal connection.')
        before = mt5.account_info()
        if before is None:
            raise RuntimeError('No active MT5 account.')
        history = mt5.history_deals_get(start, now)
        account = mt5.account_info()
        if history is None or account is None:
            raise RuntimeError('MT5 history unavailable. Check the terminal connection.')
        if (before.login, before.server) != (account.login, account.server):
            raise RuntimeError('MT5 account changed during sync. Retrying on the next refresh.')
        account_key = sha256(f'{account.server}/{account.login}'.encode()).hexdigest()[:24]
        rows = []
        for deal in history:
            kind = 'adjustment'
            if deal.type in TRADE_TYPES:
                kind = 'exit' if deal.entry in CLOSE_ENTRIES else 'entry'
            elif deal.type in TRADING_CHARGE_TYPES:
                kind = 'trading charge'
            elif deal.type == 2:
                kind = 'balance operation'
            money = {key: amount(getattr(deal, key)) for key in ('profit', 'commission', 'swap', 'fee')}
            rows.append({
                'ticket': str(deal.ticket), 'position': str(deal.position_id),
                'time': (start + timedelta(milliseconds=deal.time_msc)).isoformat(),
                'type': deal.type, 'kind': kind, 'symbol': deal.symbol,
                'side': {0: 'Buy', 1: 'Sell'}.get(deal.type, ''),
                'volume': amount(deal.volume), 'price': amount(deal.price),
                'comment': deal.comment, **money,
            })
        return {
            'schema': SCHEMA, 'fetchedAt': now.isoformat(), 'account': {
                'id': account_key, 'currency': account.currency, 'digits': account.currency_digits,
                'balance': amount(account.balance), 'equity': amount(account.equity),
            }, 'deals': rows,
        }
    finally:
        mt5.shutdown()


class Sync:
    def __init__(self, mt5):
        self.mt5 = mt5
        self.lock = Lock()
        self.updated = -10.0
        self.payload = None

    def read(self):
        with self.lock:
            if self.payload is None or monotonic() - self.updated >= 10:
                self.payload = snapshot(self.mt5)
                self.updated = monotonic()
            return self.payload


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Content-Security-Policy',
                         "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
        super().end_headers()

    def do_GET(self):
        expected = f'127.0.0.1:{self.server.server_port}'
        if self.headers.get('Host') != expected or self.headers.get('Sec-Fetch-Site') == 'cross-site':
            self.send_error(403)
            return
        if urlsplit(self.path).path != '/api/mt5':
            super().do_GET()
            return
        try:
            result = self.server.sync.read()
            status = 200
        except (RuntimeError, ValueError) as error:
            result, status = {'error': str(error)}, 503
        payload = json.dumps(result, allow_nan=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=UTF-8')
        self.send_header('Content-Length', str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8765)
    parser.add_argument('--open-browser', action='store_true', help='Open the local journal in your browser.')
    args = parser.parse_args()
    try:
        import MetaTrader5 as mt5
    except ImportError:
        parser.exit(1, 'Install the official MetaTrader5 Python package on 64-bit Windows first.\n')
    with ThreadingHTTPServer(('127.0.0.1', args.port), partial(Handler, directory=PUBLIC_DIR)) as server:
        server.sync = Sync(mt5)
        url = f'http://127.0.0.1:{server.server_port}/'
        print(f'Open {url} in your browser. Press Ctrl+C to stop.', flush=True)
        if args.open_browser:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()

# MT5 desk

A read-only journal for MetaTrader 5 account history. It loads the active desktop MT5 account, shows weekly and monthly P&L in IST and keeps deal reviews in the browser. The MT5 connector and the static GitHub Pages build use the same interface.

## Run live sync on Windows

1. Extract the ZIP to a folder you can write to. Install [64-bit Python 3.12](https://www.python.org/downloads/) with the Windows Python launcher.
2. Open the MT5 desktop terminal and sign in to your XM account. [MT5 investor access](https://www.metatrader5.com/en/terminal/help/startworking/authorization) is read-only and is sufficient for viewing account data.
3. Double-click `Start-Journal.cmd` in the extracted folder. The first run installs the connector into a virtual environment. The launcher opens [the local journal](http://127.0.0.1:8765/). Keep MT5 and the launcher window open. While the journal tab is visible, it checks for changes every 30 seconds. **Refresh MT5** requests an update. The connector reuses results for up to ten seconds.
4. Use **Download snapshot** to save a point-in-time copy of the history. The GitHub Pages edition can open that file using **Import snapshot**. The file contains financial records and reviews for the loaded account. Keep it private.

The connector uses the active MT5 terminal session and reads account information and historical deals. It accepts no broker credentials and has no order-placement code. The local service listens on this computer only. If multiple MT5 terminals are installed, close unused ones before launching. The hosted edition reads an imported file in the browser and makes no broker connection. Browser reviews are specific to that browser profile and origin.

## GitHub Pages

Push the repository to GitHub, then configure **Settings → Pages → Deploy from a branch → main → /docs**. The published app contains just the static frontend. GitHub Pages on the GitHub Free plan uses a public repository. Keep `mt5-snapshot-*.json`, trading statements and private data out of the repository.

[GitHub Pages setup](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) · [MT5 history API](https://www.mql5.com/en/docs/python_metatrader5/mt5historydealsget_py)

## How figures are calculated

- A row is a broker deal. Partial closes remain visible as separate executions. Reviews are indexed by account and deal ticket.
- Net trading P&L sums broker-reported profit, swap, commission and fee with their original signs for trade executions and separately posted trading charges. The app applies no extra spread deduction.
- MT5 balance operation rows are shown separately because brokers can use the same type for funding and other adjustments. Balance operations, credits and generic adjustments are excluded from trading P&L. For canceled or corrected deals, reconcile against the official broker statement.
- A period chart uses the broker posting time converted to IST. Weeks start on Monday. Opening commissions appear in the period they are posted. Balance and equity are direct account readings.
- Amounts are summed as fixed-point integers. Display rounds to the currency precision published by MT5.

## Verification

```sh
node --test tests/finance.test.mjs
python -m unittest discover -s tests
```

The tests exercise synthetic MT5 payloads. Live XM account access requires a Windows MT5 terminal and has not been tested with the user's account.

import unittest
from types import SimpleNamespace
from unittest.mock import Mock
from mt5_sync import Sync, snapshot


class SnapshotTest(unittest.TestCase):
    def setUp(self):
        self.mt5 = Mock()
        self.mt5.terminal_info.return_value = SimpleNamespace(connected=True)
        self.account = SimpleNamespace(login=10023, server='Test', currency='USD',
                                       currency_digits=2, balance=100, equity=103)
        self.mt5.account_info.return_value = self.account
        common = dict(position_id=28, time_msc=1700000000234, symbol='XAUUSD',
                      volume=.01, price=2700, commission=-.1, swap=0, fee=0, comment='')
        self.mt5.history_deals_get.return_value = [
            SimpleNamespace(**common, ticket=1, entry=0, type=0, profit=0),
            SimpleNamespace(**common, ticket=2, entry=1, type=1, profit=3),
            SimpleNamespace(**common, ticket=3, entry=0, type=2, profit=100),
        ]

    def test_snapshot_and_cache(self):
        sync = Sync(self.mt5)
        data = sync.read()
        self.assertEqual([row['kind'] for row in data['deals']], ['entry', 'exit', 'balance operation'])
        self.assertEqual(data['deals'][1]['commission'], '-0.1')
        self.assertEqual(data['deals'][1]['time'], '2023-11-14T22:13:20.234000+00:00')
        self.assertNotIn('login', data['account'])
        self.assertIs(sync.read(), data)
        self.mt5.history_deals_get.assert_called_once()
        self.mt5.shutdown.assert_called_once()

    def test_account_switch_or_disconnection_cannot_mix_history(self):
        different = SimpleNamespace(login=10024, server='Test')
        self.mt5.account_info.side_effect = [self.account, different]
        with self.assertRaisesRegex(RuntimeError, 'account changed'):
            snapshot(self.mt5)
        self.mt5.shutdown.assert_called_once()
        self.mt5.terminal_info.return_value = SimpleNamespace(connected=False)
        with self.assertRaisesRegex(RuntimeError, 'offline'):
            snapshot(self.mt5)


if __name__ == '__main__':
    unittest.main()

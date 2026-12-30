"""Verify the offline checks are collected once on each supported Python version."""
import inspect
import unittest

import test_vllm_backend_config as config


def _cases(suite):
    for item in suite:
        if isinstance(item, unittest.TestSuite):
            yield from _cases(item)
        else:
            yield item


class DiscoveryTests(unittest.TestCase):
    def test_endpoint_checks_are_discovered_once_in_script_order(self):
        expected = sorted(
            name for name, fn in vars(config).items()
            if name.startswith("test_") and inspect.isfunction(fn)
            and fn.__module__ == config.__name__
        )
        suite = unittest.TestLoader().loadTestsFromModule(config)
        ids = [test.id() for test in _cases(suite)]
        self.assertGreaterEqual(len(expected), 10)
        self.assertEqual(ids, expected)

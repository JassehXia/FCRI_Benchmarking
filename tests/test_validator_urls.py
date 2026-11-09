import socket
import unittest
from unittest.mock import patch

from services.validation.validator import public_url, resolves_public


def resolving_to(ip):
    return lambda host, port: [(socket.AF_INET, socket.SOCK_STREAM, 6, '', (ip, 0))]


class ResolvesPublicTests(unittest.TestCase):
    def test_a_name_pointing_inside_is_rejected(self):
        url = 'https://127.0.0.1.nip.io/admin'
        self.assertTrue(public_url(url))  # the address alone looks public
        with patch('services.validation.validator.socket.getaddrinfo', resolving_to('127.0.0.1')):
            self.assertFalse(resolves_public(url))
        with patch('services.validation.validator.socket.getaddrinfo', resolving_to('169.254.169.254')):
            self.assertFalse(resolves_public('https://metadata.example.com/'))

    def test_public_and_unresolvable_hosts(self):
        with patch('services.validation.validator.socket.getaddrinfo', resolving_to('23.45.67.89')):
            self.assertTrue(resolves_public('https://www.ford.com/suvs/explorer/'))
        with patch('services.validation.validator.socket.getaddrinfo', side_effect=socket.gaierror):
            self.assertFalse(resolves_public('https://no-such-host.example/'))
        self.assertFalse(resolves_public('http://localhost:8000/'))


if __name__ == '__main__':
    unittest.main()

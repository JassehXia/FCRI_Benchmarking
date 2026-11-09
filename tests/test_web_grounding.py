import os
import unittest
from unittest.mock import AsyncMock, patch

from botocore.exceptions import ClientError

from services.agent import web_search
from tests.test_seat_pipeline import collector


def cited(*urls):
    return {'output': {'message': {'content': [
        {'text': 'The Odyssey has heated seats on EX and above.'},
        {'citationsContent': {'citations': [{'location': {'web': {'url': u}}} for u in urls]}}]}}}


class GroundedPagesTests(unittest.TestCase):
    @patch('services.llm.client.converse')
    def test_cited_pages_are_returned_once_and_checked(self, converse):
        converse.return_value = cited('https://www.caranddriver.com/honda/odyssey-2026/trims',
                                      'https://www.caranddriver.com/honda/odyssey-2026/trims',
                                      'http://localhost/private', 'https://www.cars.com/research/honda-odyssey-2026/')
        urls = web_search.grounded_pages('2026 Honda ODYSSEY')
        self.assertEqual(urls, ['https://www.caranddriver.com/honda/odyssey-2026/trims',
                                'https://www.cars.com/research/honda-odyssey-2026/'])
        tools = converse.call_args.kwargs['toolConfig']['tools']
        self.assertEqual(tools, [{'systemTool': {'name': 'nova_grounding'}}])

    def test_off_unless_switched_on(self):
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop('WEB_GROUNDING', None)
            self.assertFalse(web_search.grounding_enabled())
        with patch.dict(os.environ, {'WEB_GROUNDING': '1'}):
            self.assertTrue(web_search.grounding_enabled())


class GroundingInRunTests(unittest.IsolatedAsyncioTestCase):
    async def test_access_denied_is_a_limitation_not_a_failure(self):
        c = collector()
        c.add_config('LE', 'FWD', 'ICE')
        denied = ClientError({'Error': {'Code': 'AccessDeniedException', 'Message': 'not authorized: bedrock:InvokeTool'}},
                             'Converse')
        with patch.dict(os.environ, {'WEB_GROUNDING': '1'}), \
                patch('services.agent.seat_pipeline.web_search.find_pages', AsyncMock(return_value=[])), \
                patch('services.agent.seat_pipeline.web_search.grounded_pages', side_effect=denied):
            note = await c.web_search()
        self.assertEqual(note, 'Web search found no review-site pages for this model.')
        self.assertTrue(any('grounding' in l for l in c.run.data['limitations']))


if __name__ == '__main__':
    unittest.main()

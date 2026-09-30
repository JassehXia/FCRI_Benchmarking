import unittest
from unittest.mock import patch, MagicMock
from types import SimpleNamespace
import httpx
from openai import BadRequestError
from pydantic import ValidationError
from schemas.evidence import Facts
from services.llm.client import extract, browser_llm


def error(message):
    return BadRequestError(message, response=httpx.Response(400, request=httpx.Request('POST', 'https://gateway.example/chat/completions')), body=None)


def response(content, reason='stop'):
    return SimpleNamespace(choices=[SimpleNamespace(message=SimpleNamespace(content=content), finish_reason=reason)])


class GatewayTests(unittest.TestCase):
    def run_extract(self, outputs):
        client = MagicMock()
        client.chat.completions.create.side_effect = outputs
        return client

    @patch('services.llm.client.settings', return_value={'api_key':'test', 'base_url':'https://gateway.example'})
    def test_tool_choice_fallback(self, _):
        client = self.run_extract([error('tool_choice: type tool and any are not supported for this model'), response('{"facts": []}')])
        with patch('services.llm.client.OpenAI', return_value=client), patch.dict('os.environ', {'LLM_EXTRACTION_MODEL':'schema-model'}):
            result = extract('test', Facts)
        self.assertEqual(result.facts, [])
        calls = client.chat.completions.create.call_args_list
        self.assertIn('response_format', calls[0].kwargs)
        self.assertNotIn('response_format', calls[1].kwargs)
        self.assertEqual(calls[0].kwargs['model'], calls[1].kwargs['model'])

    @patch('services.llm.client.settings', return_value={'api_key':'test'})
    def test_unrelated_error_not_retried(self, _):
        client = self.run_extract([error('invalid model')])
        with patch('services.llm.client.OpenAI', return_value=client), self.assertRaises(BadRequestError):
            extract('test', Facts)
        self.assertEqual(client.chat.completions.create.call_count, 1)

    @patch('services.llm.client.settings', return_value={'api_key':'test'})
    def test_invalid_json_rejected(self, _):
        client = self.run_extract([error('tool_choice not supported'), response('Not JSON')])
        with patch('services.llm.client.OpenAI', return_value=client), self.assertRaises(ValidationError):
            extract('test', Facts)

    @patch('services.llm.client.settings', return_value={'api_key':'test'})
    def test_truncated_output_rejected(self, _):
        client = self.run_extract([response('{}', 'length')])
        with patch('services.llm.client.OpenAI', return_value=client), self.assertRaises(ValueError):
            extract('test', Facts)

    @patch('services.llm.client.settings', return_value={'api_key':'test'})
    def test_browser_claude_uses_prompt_schema(self, _):
        with patch.dict('os.environ', {'LLM_BROWSER_MODEL':'claude-opus-5.5', 'LLM_BROWSER_OUTPUT_MODE':'prompt'}):
            client = browser_llm()
        self.assertTrue(client.dont_force_structured_output)
        self.assertTrue(client.add_schema_to_system_prompt)

class JsonEnvelopeTests(unittest.TestCase):
    def test_single_fence_is_validated(self):
        from services.interpretation.json_output import parse_output
        self.assertFalse(parse_output('```json\n{"facts": []}\n```', Facts).facts)

    def test_prose_is_not_silently_accepted(self):
        from services.interpretation.json_output import parse_output
        with self.assertRaises(ValidationError):
            parse_output('Here is my guess: {"facts": []}', Facts)


class TokenUsageTrackerTests(unittest.TestCase):
    def test_token_tracking_and_cost_estimation(self):
        from services.llm.tracker import TokenUsageTracker, set_tracker, get_tracker
        tracker = TokenUsageTracker()
        set_tracker(tracker)
        self.assertIs(get_tracker(), tracker)

        tracker.record_call('claude-sonnet-5', prompt_tokens=1000, completion_tokens=200)
        tracker.record_call('gemini-3-flash-preview', prompt_tokens=5000, completion_tokens=500)

        summary = tracker.summary()
        self.assertEqual(summary['prompt_tokens'], 6000)
        self.assertEqual(summary['completion_tokens'], 700)
        self.assertEqual(summary['total_tokens'], 6700)
        self.assertGreater(summary['estimated_cost_usd'], 0.0)
        self.assertIn('claude-sonnet-5', summary['by_model'])
        self.assertIn('gemini-3-flash-preview', summary['by_model'])
        set_tracker(None)


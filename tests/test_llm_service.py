import unittest
from unittest.mock import patch, MagicMock
from pydantic import ValidationError
from schemas.evidence import Facts
from services.llm.client import extract, browser_llm


def reply(text, stop='end_turn'):
    return {'output': {'message': {'content': [{'text': text}]}}, 'stopReason': stop,
            'usage': {'inputTokens': 10, 'outputTokens': 5}}


class ExtractTests(unittest.TestCase):
    def run_extract(self, response, **env):
        client = MagicMock()
        client.converse.return_value = response
        with patch('services.llm.client.llm_client', return_value=client), patch.dict('os.environ', env):
            return extract('test', Facts), client

    def test_schema_goes_in_the_prompt_and_json_is_validated(self):
        result, client = self.run_extract(reply('{"facts": []}'), LLM_EXTRACTION_MODEL='m')
        self.assertEqual(result.facts, [])
        request = client.converse.call_args.kwargs
        self.assertEqual(request['modelId'], 'm')
        self.assertIn('JSON schema', request['messages'][0]['content'][-1]['text'])

    def test_invalid_json_rejected(self):
        with self.assertRaises(ValidationError):
            self.run_extract(reply('Not JSON'))

    def test_truncated_output_rejected(self):
        with self.assertRaises(ValueError):
            self.run_extract(reply('{}', 'max_tokens'))

    def test_every_call_counts_against_the_ceiling(self):
        with patch('services.llm.tracker.reserve_call') as reserve:
            self.run_extract(reply('{"facts": []}'))
        reserve.assert_called_once()

    def test_browser_model_comes_from_the_env(self):
        with patch.dict('os.environ', {'LLM_BROWSER_MODEL': 'gemini-3-flash-preview'}):
            llm = browser_llm()
        self.assertEqual(llm.model, 'gemini-3-flash-preview')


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



class BrowserAdapterTests(unittest.TestCase):
    def test_nested_schema_is_sent_whole_and_text_json_becomes_the_tool_call(self):
        from typing import List
        from pydantic import BaseModel
        from services.browser.browser_llm import BrowserLLM, inline_refs

        class Click(BaseModel):
            index: int

        class Out(BaseModel):
            action: List[Click]

        llm = BrowserLLM(model='m')
        schema = llm._format_tools_for_request(Out)[0]['toolSpec']['inputSchema']['json']
        self.assertEqual(schema['properties']['action']['items']['properties']['index']['type'], 'integer')
        self.assertNotIn('$defs', schema)
        self.assertEqual(inline_refs({'a': {'$ref': '#/$defs/X'}, '$defs': {'X': {'type': 'string'}}}), {'a': {'type': 'string'}})

        inner = MagicMock()
        raw = inner.converse
        raw.return_value = {'output': {'message': {'content': [{'text': 'Sure:\n```json\n{"action": []}\n```'}]}}}
        with patch('services.llm.gateway.GatewayClient', return_value=inner):
            client = llm._get_client()
        response = client.converse(modelId='m', messages=[], toolConfig={'tools': llm._format_tools_for_request(Out)})
        self.assertNotIn('toolChoice', raw.call_args.kwargs['toolConfig'])
        self.assertEqual(response['output']['message']['content'][-1]['toolUse']['input'], {'action': []})


class BedrockProviderTests(unittest.TestCase):
    def test_bedrock_builds_a_bedrock_runtime_client(self):
        from services.llm.client import new_client
        with patch.dict('os.environ', {'LLM_PROVIDER': 'bedrock', 'AWS_REGION': 'us-east-1'}),                 patch('boto3.client') as make:
            new_client(30)
        self.assertEqual(make.call_args.args[0], 'bedrock-runtime')
        self.assertEqual(make.call_args.kwargs['region_name'], 'us-east-1')

    def test_bedrock_needs_aws_credentials_not_a_gateway_key(self):
        from services.llm.client import credentials_available
        with patch.dict('os.environ', {'LLM_PROVIDER': 'bedrock'}), patch('boto3.Session') as session:
            session.return_value.get_credentials.return_value = None
            self.assertFalse(credentials_available())
            session.return_value.get_credentials.return_value = object()
            self.assertTrue(credentials_available())

    def test_browser_forces_its_tool_on_bedrock(self):
        from pydantic import BaseModel
        from services.browser.browser_llm import BrowserLLM

        class Out(BaseModel):
            done: bool

        llm = BrowserLLM(model='m')
        inner = MagicMock()
        raw = inner.converse
        raw.return_value = {'output': {'message': {'content': [
            {'toolUse': {'toolUseId': 't', 'name': 'extract_out', 'input': {'done': True}}}]}}}
        with patch.dict('os.environ', {'LLM_PROVIDER': 'bedrock'}),                 patch('services.llm.client.new_client', return_value=inner):
            client = llm._get_client()
        client.converse(modelId='m', messages=[], toolConfig={'tools': llm._format_tools_for_request(Out)})
        self.assertEqual(raw.call_args.kwargs['toolConfig']['toolChoice'], {'tool': {'name': 'extract_out'}})


class GatewayTranslationTests(unittest.TestCase):
    def test_converse_request_and_response_round_trip(self):
        from services.llm.gateway import converse_response, openai_request
        body = openai_request(
            modelId='claude-sonnet-5-5', system=[{'text': 'sys'}],
            messages=[{'role': 'user', 'content': [{'image': {'format': 'png', 'source': {'bytes': b'\x89'}}}, {'text': 'hi'}]},
                      {'role': 'assistant', 'content': [{'toolUse': {'toolUseId': 't', 'name': 'x', 'input': {'a': 1}}}]}],
            inferenceConfig={'maxTokens': 50, 'temperature': 0.2},
            toolConfig={'tools': [{'toolSpec': {'name': 'x', 'inputSchema': {'json': {'type': 'object'}}}}]})
        self.assertEqual(body['messages'][0], {'role': 'system', 'content': 'sys'})
        self.assertEqual(body['messages'][1]['content'][0]['image_url']['url'], 'data:image/png;base64,iQ==')
        self.assertEqual(body['messages'][2]['content'], '{"a": 1}')
        self.assertEqual(body['max_tokens'], 50)
        self.assertNotIn('temperature', body)
        self.assertNotIn('tool_choice', body)
        self.assertEqual(body['tools'][0]['function']['name'], 'x')

        out = converse_response({'choices': [{'finish_reason': 'tool_calls', 'message': {'content': None, 'tool_calls': [
            {'id': 'c1', 'function': {'name': 'x', 'arguments': '{"a": 2}'}}]}}],
            'usage': {'prompt_tokens': 3, 'completion_tokens': 4, 'total_tokens': 7}})
        self.assertEqual(out['stopReason'], 'tool_use')
        self.assertEqual(out['output']['message']['content'], [{'toolUse': {'toolUseId': 'c1', 'name': 'x', 'input': {'a': 2}}}])
        self.assertEqual(out['usage']['inputTokens'], 3)

    def test_additional_fields_are_forwarded(self):
        from services.llm.gateway import openai_request
        body = openai_request(modelId='gemini-3-flash-preview', messages=[{'role': 'user', 'content': [{'text': 'hi'}]}],
                              additionalModelRequestFields={'reasoning_effort': 'low'})
        self.assertEqual(body['reasoning_effort'], 'low')

"""OSU LiteLLM gateway (OpenAI-compatible) behind the Bedrock Converse interface the rest of the code uses.

shortcut: translates only what our callers send (text, images, one structured-output tool, maxTokens). Drop this
file and set LLM_PROVIDER=bedrock once the AWS account's Bedrock block is lifted.
"""
import base64
import json
import os

import httpx

STOP = {'stop': 'end_turn', 'length': 'max_tokens', 'tool_calls': 'tool_use', 'content_filter': 'content_filtered'}


def base_url():
    url = os.getenv('LITELLM_BASE_URL', 'https://litellm.cloud.osu.edu/v1').rstrip('/')
    return url if url.endswith('/v1') else url + '/v1'


def api_key():
    return os.getenv('LITELLM_API_KEY') or os.getenv('LITE_LLM_API_KEY')


def _part(block):
    if 'text' in block:
        return {'type': 'text', 'text': block['text']}
    if 'image' in block:
        image = block['image']
        data = base64.b64encode(image['source']['bytes']).decode()
        return {'type': 'image_url', 'image_url': {'url': f'data:image/{image.get("format", "jpeg")};base64,{data}'}}
    if 'toolUse' in block:  # an earlier structured answer in browser-use's history: replayed as its JSON
        return {'type': 'text', 'text': json.dumps(block['toolUse']['input'])}
    if 'toolResult' in block:
        return {'type': 'text', 'text': json.dumps(block['toolResult'].get('content', ''), default=str)}
    raise ValueError(f'Unsupported Converse block for the LiteLLM gateway: {list(block)}')


def openai_request(modelId, messages, system=None, inferenceConfig=None, toolConfig=None, **_):
    out = []
    if system:
        out.append({'role': 'system', 'content': '\n\n'.join(b['text'] for b in system)})
    for m in messages:
        parts = [_part(b) for b in m['content']]
        if m['role'] == 'assistant' or all(p['type'] == 'text' for p in parts):
            parts = '\n'.join(p['text'] for p in parts if p['type'] == 'text')
        out.append({'role': m['role'], 'content': parts})
    body = {'model': modelId, 'messages': out}
    if inferenceConfig and inferenceConfig.get('maxTokens'):
        body['max_tokens'] = inferenceConfig['maxTokens']
    # temperature is not forwarded: Claude 5.5 models reject non-default sampling values.
    tools = (toolConfig or {}).get('tools') or []
    if tools:
        body['tools'] = [{'type': 'function', 'function': {
            'name': t['toolSpec']['name'], 'description': t['toolSpec'].get('description', ''),
            'parameters': t['toolSpec']['inputSchema']['json']}} for t in tools]
        # No forced tool_choice: Claude 5.5 rejects it; browser_llm accepts JSON written as text instead.
    return body


def converse_response(data):
    choice = data['choices'][0]
    message = choice['message']
    content = [{'text': message['content']}] if message.get('content') else []
    for call in message.get('tool_calls') or []:
        content.append({'toolUse': {'toolUseId': call['id'], 'name': call['function']['name'],
                                    'input': json.loads(call['function']['arguments'] or '{}')}})
    usage = data.get('usage') or {}
    return {'output': {'message': {'role': 'assistant', 'content': content}},
            'stopReason': STOP.get(choice.get('finish_reason'), choice.get('finish_reason') or 'end_turn'),
            'usage': {'inputTokens': usage.get('prompt_tokens', 0), 'outputTokens': usage.get('completion_tokens', 0),
                      'totalTokens': usage.get('total_tokens', 0)}}


class GatewayClient:
    """Duck-types the two boto3 bedrock-runtime methods we call: converse and converse_stream."""

    def __init__(self, timeout=120):
        self.timeout = timeout

    def _post(self, body, stream=False):
        if not api_key():
            raise ValueError('Set LITELLM_API_KEY in the backend environment')
        headers = {'Authorization': f'Bearer {api_key()}'}
        if stream:
            client = httpx.Client(timeout=self.timeout)
            return client, client.stream('POST', base_url() + '/chat/completions', json=body, headers=headers)
        r = httpx.post(base_url() + '/chat/completions', json=body, headers=headers, timeout=self.timeout)
        if r.status_code >= 400:
            raise RuntimeError(f'LiteLLM gateway {r.status_code}: {r.text[:500]}')
        return r.json()

    def converse(self, **request):
        return converse_response(self._post(openai_request(**request)))

    def converse_stream(self, **request):
        client, ctx = self._post({**openai_request(**request), 'stream': True}, stream=True)

        def events():
            with client, ctx as r:
                if r.status_code >= 400:
                    raise RuntimeError(f'LiteLLM gateway {r.status_code}: {r.read().decode()[:500]}')
                for line in r.iter_lines():
                    if not line.startswith('data:') or line.strip() == 'data: [DONE]':
                        continue
                    for choice in json.loads(line[5:]).get('choices') or []:
                        text = (choice.get('delta') or {}).get('content')
                        if text:
                            yield {'contentBlockDelta': {'delta': {'text': text}}}
        return {'stream': events()}

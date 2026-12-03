"""An OpenAI-compatible model API behind the Converse-shaped interface the rest of the code uses. LLM_PROVIDER picks it:
'litellm' (default: the OSU LiteLLM gateway, reachable only on OSU's network or VPN) or 'gemini' (Google's
OpenAI-compatible Gemini API with GEMINI_API_KEY, reachable from anywhere). Model names are the same Gemini IDs.

shortcut: translates only what our callers send (text, images, one structured-output tool, maxTokens).
"""
import base64
import json
import os

import httpx

STOP = {'stop': 'end_turn', 'length': 'max_tokens', 'tool_calls': 'tool_use', 'content_filter': 'content_filtered'}


GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai'


def provider():
    return (os.getenv('LLM_PROVIDER') or 'litellm').strip().lower()


def base_url():
    if provider() == 'gemini':
        return GEMINI_URL
    url = os.getenv('LITELLM_BASE_URL', 'https://litellm.cloud.osu.edu/v1').rstrip('/')
    return url if url.endswith('/v1') else url + '/v1'


def api_key():
    if provider() == 'gemini':
        return os.getenv('GEMINI_API_KEY')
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


def openai_request(modelId, messages, system=None, inferenceConfig=None, toolConfig=None, additionalModelRequestFields=None, **_):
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
    # Gemini 3 thinks before answering, and by default thinks a lot: slow (runs timed out) and the thinking counts
    # against max_tokens (extractions were cut off). Low is enough for reading pages; callers may still override it.
    if 'gemini' in modelId.lower():
        body['reasoning_effort'] = os.getenv('LLM_REASONING_EFFORT', 'low')
    body.update(additionalModelRequestFields or {})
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
    """The two Converse-shaped methods we call: converse and converse_stream."""

    def __init__(self, timeout=120):
        self.timeout = timeout

    def _post(self, body, stream=False):
        if not api_key():
            raise ValueError('Set GEMINI_API_KEY in the backend environment' if provider() == 'gemini'
                             else 'Set LITELLM_API_KEY in the backend environment')
        headers = {'Authorization': f'Bearer {api_key()}'}
        if stream:
            client = httpx.Client(timeout=self.timeout)
            return client, client.stream('POST', base_url() + '/chat/completions', json=body, headers=headers)
        r = httpx.post(base_url() + '/chat/completions', json=body, headers=headers, timeout=self.timeout)
        if r.status_code >= 400:
            raise RuntimeError(f'Model API ({provider()}) {r.status_code}: {r.text[:500]}')
        return r.json()

    def converse(self, **request):
        return converse_response(self._post(openai_request(**request)))

    def converse_stream(self, **request):
        client, ctx = self._post({**openai_request(**request), 'stream': True}, stream=True)

        def events():
            with client, ctx as r:
                if r.status_code >= 400:
                    raise RuntimeError(f'Model API ({provider()}) {r.status_code}: {r.read().decode()[:500]}')
                for line in r.iter_lines():
                    if not line.startswith('data:') or line.strip() == 'data: [DONE]':
                        continue
                    for choice in json.loads(line[5:]).get('choices') or []:
                        text = (choice.get('delta') or {}).get('content')
                        if text:
                            yield {'contentBlockDelta': {'delta': {'text': text}}}
        return {'stream': events()}


def grounded_search(prompt, model, timeout=90):
    """Google Search through Gemini: (cited page addresses, input tokens, output tokens). The answer text is dropped.
    Addresses are often vertexaisearch.cloud.google.com redirects; the page actually opened is what counts."""
    if not api_key():
        raise ValueError('No model API key for web search')
    if provider() == 'gemini':
        r = httpx.post(f'{GEMINI_URL.rsplit("/openai", 1)[0]}/models/{model}:generateContent',
                       headers={'x-goog-api-key': api_key()}, timeout=timeout,
                       json={'contents': [{'role': 'user', 'parts': [{'text': prompt}]}], 'tools': [{'google_search': {}}]})
        if r.status_code >= 400:
            raise RuntimeError(f'Gemini search {r.status_code}: {r.text[:500]}')
        data = r.json()
        meta = ((data.get('candidates') or [{}])[0].get('groundingMetadata')) or {}
        urls = [c['web']['uri'] for c in meta.get('groundingChunks') or [] if (c.get('web') or {}).get('uri')]
        usage = data.get('usageMetadata') or {}
        return urls, usage.get('promptTokenCount', 0), usage.get('candidatesTokenCount', 0) + usage.get('thoughtsTokenCount', 0)
    # LiteLLM passes Gemini's googleSearch tool through and returns the citations in two places.
    data = GatewayClient(timeout)._post({'model': model, 'messages': [{'role': 'user', 'content': prompt}],
                                         'tools': [{'googleSearch': {}}]})
    message = data['choices'][0]['message']
    urls = [a['url_citation']['url'] for a in message.get('annotations') or []
            if a.get('type') == 'url_citation' and (a.get('url_citation') or {}).get('url')]
    chunks = data.get('vertex_ai_grounding_metadata') or [{}]
    for metadata in chunks if isinstance(chunks, list) else [chunks]:
        urls += [c['web']['uri'] for c in (metadata or {}).get('groundingChunks', []) if (c.get('web') or {}).get('uri')]
    usage = data.get('usage') or {}
    return urls, usage.get('prompt_tokens', 0), usage.get('completion_tokens', 0)

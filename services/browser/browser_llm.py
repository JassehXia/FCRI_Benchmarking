import json

from botocore.exceptions import ClientError
from browser_use.llm.aws.chat_bedrock import ChatAWSBedrock


def inline_refs(schema):
    """The JSON schema with every $ref replaced by its definition (Converse tool schemas may not resolve $defs)."""
    defs = schema.get('$defs', {})

    def walk(node):
        if isinstance(node, dict):
            if '$ref' in node:
                return walk(defs[node['$ref'].rsplit('/', 1)[-1]])
            return {k: walk(v) for k, v in node.items() if k != '$defs'}
        return [walk(v) for v in node] if isinstance(node, list) else node
    return walk(schema)


def text_json(text):
    """The one JSON object in a reply (bare or in a code fence), else None. browser-use validates it afterwards."""
    start, end = text.find('{'), text.rfind('}')
    if start < 0 or end < start:
        return None
    try:
        value = json.loads(text[start:end + 1])
    except json.JSONDecodeError:
        return None
    return value if isinstance(value, dict) else None


class BedrockBrowserLLM(ChatAWSBedrock):
    """browser-use's Bedrock Converse model (any Converse model ID), with every step counted against the run's
    call ceiling. browser-use's own adapter sends only the top-level field types and lets the model skip the tool,
    so no model sees the nested action format; this sends the full schema and forces the tool."""

    def _format_tools_for_request(self, output_format):
        return [{'toolSpec': {'name': f'extract_{output_format.__name__.lower()}',
                              'description': f'Return the answer in the format of {output_format.__name__}',
                              'inputSchema': {'json': inline_refs(output_format.model_json_schema())}}}]

    def _get_client(self):
        from services.llm.client import provider
        from services.llm.gateway import GatewayClient
        # A fresh client each time: converse is patched below, so a shared one would be wrapped again every step.
        client = GatewayClient(120) if provider() != 'bedrock' else super()._get_client()
        converse = client.converse

        def forced(**request):
            tools = (request.get('toolConfig') or {}).get('tools') or []
            if len(tools) != 1:
                return converse(**request)
            name = tools[0]['toolSpec']['name']
            try:
                response = converse(**{**request, 'toolConfig': {**request['toolConfig'], 'toolChoice': {'tool': {'name': name}}}})
            except ClientError as exc:
                if 'toolchoice' not in str(exc).lower():
                    raise
                response = converse(**request)  # this model rejects a forced tool (e.g. Llama 4); ask without forcing
            content = response['output']['message']['content']
            if not any('toolUse' in block for block in content):
                # Some models (DeepSeek) ignore toolChoice and write the same JSON as text: hand it over as the tool call.
                answer = text_json(''.join(block.get('text', '') for block in content))
                if answer is not None:
                    content.append({'toolUse': {'toolUseId': 'text', 'name': name, 'input': answer}})
            return response
        client.converse = forced
        return client

    async def ainvoke(self, messages, output_format=None, **kwargs):
        from services.llm.tracker import get_tracker, reserve_call
        reserve_call()
        result = await super().ainvoke(messages, output_format, **kwargs)
        # Recorded per call: an agent stopped by its time limit still shows what it spent.
        tracker = get_tracker()
        if tracker and result.usage:
            tracker.record_call(self.model, result.usage.prompt_tokens, result.usage.completion_tokens)
        return result

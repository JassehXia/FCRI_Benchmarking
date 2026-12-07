import json

# browser-use's Converse adapter; requests go through services.llm.client (Bedrock or the LiteLLM gateway).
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


class BrowserLLM(ChatAWSBedrock):
    """browser-use's Converse-format model, sent through services.llm.client, with every step counted against the
    run's call ceiling. browser-use's own adapter sends only the top-level field types, so no model sees the nested
    action format; this sends the full schema, forces the tool on Bedrock, and takes JSON written as text as the
    tool call."""

    def _format_tools_for_request(self, output_format):
        return [{'toolSpec': {'name': f'extract_{output_format.__name__.lower()}',
                              'description': f'Return the answer in the format of {output_format.__name__}',
                              'inputSchema': {'json': inline_refs(output_format.model_json_schema())}}}]

    def _get_client(self):
        from services.llm.client import new_client, provider
        # Ours, not browser-use's: its Bedrock client wants access keys in env vars, which a task role doesn't set.
        # A fresh client each time: converse is patched below, so a shared one would be wrapped again every step.
        client = new_client(120)
        converse = client.converse
        force = provider() == 'bedrock'  # the gateway's Claude models rejected a forced tool_choice

        def with_text_json(**request):
            tools = (request.get('toolConfig') or {}).get('tools') or []
            if len(tools) != 1:
                return converse(**request)
            if force:
                request = {**request, 'toolConfig': {**request['toolConfig'],
                                                     'toolChoice': {'tool': {'name': tools[0]['toolSpec']['name']}}}}
            response = converse(**request)
            content = response['output']['message']['content']
            if not any('toolUse' in block for block in content):
                # Models may write the tool's JSON as text instead of calling it: hand it over as the tool call.
                answer = text_json(''.join(block.get('text', '') for block in content))
                if answer is not None:
                    content.append({'toolUse': {'toolUseId': 'text', 'name': tools[0]['toolSpec']['name'], 'input': answer}})
            return response
        client.converse = with_text_json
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

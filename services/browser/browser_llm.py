import json
from browser_use.llm.openai.chat import ChatOpenAI
from browser_use.llm.messages import UserMessage
from browser_use.llm.views import ChatInvokeCompletion
from services.interpretation.json_output import parse_output


class GatewayBrowserLLM(ChatOpenAI):
    async def ainvoke(self, messages, output_format=None, **kwargs):
        from services.llm.tracker import reserve_call
        reserve_call()
        if output_format is None or not self.dont_force_structured_output:
            return await super().ainvoke(messages, output_format, **kwargs)
        instructions = UserMessage(content='Return ONLY one JSON object, no reasoning outside JSON and no markdown. Required schema: ' + json.dumps(output_format.model_json_schema()))
        response = await super().ainvoke([*messages, instructions], None, **kwargs)
        if response.stop_reason not in (None, 'stop', 'end_turn'):
            raise ValueError('Browser response was incomplete or filtered; stopping this action.')
        return ChatInvokeCompletion(completion=parse_output(response.completion, output_format),
                                    usage=response.usage, stop_reason=response.stop_reason)

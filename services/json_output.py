"""Accept a JSON document or one fenced JSON document, never arbitrary prose."""
import json
import re


def parse_output(content, schema):
    text = (content or '').strip()
    fenced = re.fullmatch(r'```(?:json)?\s*([\s\S]*?)\s*```', text, re.IGNORECASE)
    if fenced:
        text = fenced.group(1)
    # Validate the whole response: never fish a possibly unrelated object out of prose.
    return schema.model_validate_json(text)

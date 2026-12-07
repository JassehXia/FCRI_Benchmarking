"""Token usage and cost tracking across agent runs."""
import contextvars
import threading
from typing import Any, Dict, Optional

# Public commercial API rates per 1,000,000 tokens (input_usd, output_usd)
MODEL_PRICING = {
    'gemini-3-flash': (0.075, 0.30),
    'gemini-2.5-flash': (0.075, 0.30),
    'gemini-1.5-flash': (0.075, 0.30),
    'nova-2-lite': (0.30, 2.50),  # AWS's published on-demand rate, 2026
    'nova-pro': (0.80, 3.20),
    'nova-lite': (0.06, 0.24),
    'claude-haiku-5-5': (0.10, 0.50),
    'claude-sonnet-5-5': (2.00, 10.00),   # before 'claude-sonnet-5': first matching prefix wins
    'claude-haiku-4-5': (1.00, 5.00),
    'claude-sonnet-4-5': (3.00, 15.00),
    'claude-sonnet-5': (3.00, 15.00),
    'claude-3-5-sonnet': (3.00, 15.00),
    'claude-3-7-sonnet': (3.00, 15.00),
    'gpt-4.1-mini': (0.15, 0.60),
    'gpt-4o-mini': (0.15, 0.60),
    'gpt-4.1': (2.50, 10.00),
    'gpt-4o': (2.50, 10.00),
}


def estimate_cost(model: str, prompt_tokens: int, completion_tokens: int) -> float:
    m = (model or '').lower()
    rate = (1.00, 3.00)
    for prefix, (inp, out) in MODEL_PRICING.items():
        if prefix in m:
            rate = (inp, out)
            break
    input_cost = (prompt_tokens / 1_000_000.0) * rate[0]
    output_cost = (completion_tokens / 1_000_000.0) * rate[1]
    return round(input_cost + output_cost, 6)


class TokenUsageTracker:
    def __init__(self, max_calls=None):
        self._lock = threading.Lock()
        self.max_calls = max_calls
        self.model_calls = 0
        self.prompt_tokens = 0
        self.completion_tokens = 0
        self.total_tokens = 0
        self.total_cost_usd = 0.0
        self.by_model: Dict[str, Dict[str, Any]] = {}

    def reserve_call(self):
        with self._lock:
            if self.max_calls is not None and self.model_calls >= self.max_calls:
                raise RuntimeError('Model-call budget exhausted; saved progress can be resumed.')
            self.model_calls += 1

    def record_call(self, model: str, prompt_tokens: int, completion_tokens: int, cost: Optional[float] = None):
        self.prompt_tokens += prompt_tokens
        self.completion_tokens += completion_tokens
        self.total_tokens += (prompt_tokens + completion_tokens)
        call_cost = cost if (cost is not None and cost > 0) else estimate_cost(model, prompt_tokens, completion_tokens)
        self.total_cost_usd = round(self.total_cost_usd + call_cost, 4)

        if model not in self.by_model:
            self.by_model[model] = {
                'calls': 0,
                'prompt_tokens': 0,
                'completion_tokens': 0,
                'total_tokens': 0,
                'cost_usd': 0.0,
            }
        entry = self.by_model[model]
        entry['calls'] += 1
        entry['prompt_tokens'] += prompt_tokens
        entry['completion_tokens'] += completion_tokens
        entry['total_tokens'] += (prompt_tokens + completion_tokens)
        entry['cost_usd'] = round(entry['cost_usd'] + call_cost, 4)

    def summary(self) -> Dict[str, Any]:
        return {
            'model_calls': self.model_calls,
            'max_model_calls': self.max_calls,
            'prompt_tokens': self.prompt_tokens,
            'completion_tokens': self.completion_tokens,
            'total_tokens': self.total_tokens,
            'estimated_cost_usd': round(self.total_cost_usd, 4),
            'by_model': self.by_model,
        }


_current_tracker: contextvars.ContextVar[Optional[TokenUsageTracker]] = contextvars.ContextVar('current_tracker', default=None)


def get_tracker() -> Optional[TokenUsageTracker]:
    return _current_tracker.get()


def set_tracker(tracker: Optional[TokenUsageTracker]):
    return _current_tracker.set(tracker)



def reserve_call():
    tracker = get_tracker()
    if tracker:
        tracker.reserve_call()

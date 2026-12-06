"""Helper acotado sobre FreeLLMRouter (coste 0,00 €) para enriquecimiento opcional."""

from __future__ import annotations

from typing import Any, Optional, Type, TypeVar

from pydantic import BaseModel

from agents.llm_router import FreeLLMRouter


T = TypeVar("T", bound=BaseModel)


def summarize_with_free_llm(
    conn: Any,
    agent_key: str,
    profile: str,
    prompt: str,
    schema_model: Type[T],
    system_instruction: str,
    budget_counter: list[int],
    max_calls: int = 8,
) -> Optional[T]:
    """Invoca FreeLLMRouter respetando un tope de llamadas por ejecución; nunca lanza excepciones."""
    if max_calls <= 0 or budget_counter[0] >= max_calls:
        return None
    budget_counter[0] += 1
    try:
        router = FreeLLMRouter(conn=conn, agent_key=agent_key)
        parsed, _meta = router.generate_structured(
            profile=profile,
            prompt=prompt,
            schema_model=schema_model,
            system_instruction=system_instruction,
        )
        return parsed
    except Exception:
        return None

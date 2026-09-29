"""LLM output shapes. Every answer is checked against the captured page text before use."""
from typing import Literal
from pydantic import BaseModel, Field


class Column(BaseModel):
    trim: str = Field(description='Trim/grade name exactly as the page shows it, e.g. "XLE"')
    configuration: str = Field('', description='Drivetrain/engine text shown for this column, if any')
    quote: str = Field(description='Exact page text naming this column')


class PageIdentity(BaseModel):
    year: int | None = None
    year_quote: str = ''
    powertrain: Literal['ICE', 'FHEV', 'PHEV', 'BEV', 'UNKNOWN'] = 'UNKNOWN'
    powertrain_quote: str = ''
    columns: list[Column] = Field(default_factory=list)


class FieldValue(BaseModel):
    field: str
    value: str


class RowMeaning(BaseModel):
    id: str
    package: str | None = Field(None, description='Package name when the row is an option package')
    values: list[FieldValue] = Field(default_factory=list)


class RowMeanings(BaseModel):
    rows: list[RowMeaning] = Field(default_factory=list)


class Fact(BaseModel):
    field: str
    value: str
    availability: Literal['standard', 'optional', 'not_available']
    trims: list[str] = Field(description='Trims this applies to, or ["ALL"]')
    package: str | None = None
    source_id: str
    quote: str = Field(description='Exact contiguous text from the source supporting the value')


class Facts(BaseModel):
    facts: list[Fact] = Field(default_factory=list)

"""Plain-Postgres stand-in for the supabase-py query builder, used when DB_HOST is set (AWS RDS).

It covers the calls this codebase makes (table/select/eq/ilike/in_/is_/not_/order/limit/range/insert/upsert/
update/delete/rpc/execute) and returns rows the way PostgREST does (JSON-style values), so call sites don't
change. Values are always sent as query parameters; names go through sql.Identifier.
"""
import datetime
import decimal
import json
import re
import uuid

from psycopg import sql
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool


class Result:
    def __init__(self, data):
        self.data = data
        self.count = len(data)


def _plain(value):
    """PostgREST returns JSON: timestamps as ISO strings, numerics as numbers, UUIDs as strings."""
    if isinstance(value, (datetime.datetime, datetime.date, datetime.time)):
        return value.isoformat()
    if isinstance(value, decimal.Decimal):
        return int(value) if value == value.to_integral_value() and value.as_tuple().exponent >= 0 else float(value)
    if isinstance(value, uuid.UUID):
        return str(value)
    return value


def _column(spec):
    """'col', 'alias:col', 'col->key' or 'alias:col->key' (PostgREST select syntax) -> SQL expression."""
    alias, _, expr = spec.rpartition(':')
    parts = re.split(r'(->>?)', expr.strip())
    out = sql.Identifier(parts[0])
    if len(parts) > 1:
        out = sql.SQL('{}::jsonb').format(out)  # PostgREST also allows arrows on text columns holding JSON
    for arrow, key in zip(parts[1::2], parts[2::2]):
        out = sql.SQL('({} {} {})').format(out, sql.SQL(arrow), sql.Literal(key))
    name = alias.strip() or (parts[-1] if len(parts) > 1 else '')
    return sql.SQL('{} AS {}').format(out, sql.Identifier(name)) if name else out


class Query:
    def __init__(self, client, table):
        self.client, self.table = client, table
        self.action, self.columns, self.values = 'select', '*', None
        self.conflict, self.ignore_duplicates = None, False
        self.where, self.params, self.orders = [], [], []
        self.limit_n = self.offset_n = None
        self._negate = False

    # --- filters ---
    def _filter(self, template, column, value):
        clause = sql.SQL(template).format(sql.Identifier(column))
        if self._negate:
            clause, self._negate = sql.SQL('NOT ({})').format(clause), False
        self.where.append(clause)
        if value is not None:
            self.params.append(value)
        return self

    @staticmethod
    def _loose(value):
        # PostgREST compares as text, so eq('my', 2027) matches a text column. psycopg sends str untyped ("unknown"),
        # which Postgres casts to the column's type; a raw int would fail with "operator does not exist: text = bigint".
        return str(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else value

    def eq(self, column, value):
        return self._filter('{} = %s', column, self._loose(value))

    def neq(self, column, value):
        return self._filter('{} <> %s', column, self._loose(value))

    def ilike(self, column, pattern):
        return self._filter('{} ILIKE %s', column, pattern)

    def in_(self, column, values):
        return self._filter('{} = ANY(%s)', column, list(values))

    def is_(self, column, value):
        if value not in ('null', None):
            raise ValueError(f'is_ supports only null, got {value!r}')
        return self._filter('{} IS NULL', column, None)

    @property
    def not_(self):
        self._negate = True
        return self

    def order(self, column, desc=False):
        self.orders.append(sql.SQL('{} {}').format(sql.Identifier(column), sql.SQL('DESC' if desc else 'ASC')))
        return self

    def limit(self, n):
        self.limit_n = n
        return self

    def range(self, start, end):
        self.offset_n, self.limit_n = start, end - start + 1
        return self

    # --- actions ---
    def select(self, columns='*', **_):
        self.action, self.columns = 'select', columns
        return self

    def insert(self, values, **_):
        self.action, self.values = 'insert', values
        return self

    def upsert(self, values, on_conflict=None, ignore_duplicates=False, **_):
        self.action, self.values = 'upsert', values
        self.conflict, self.ignore_duplicates = on_conflict, ignore_duplicates
        return self

    def update(self, values, **_):
        self.action, self.values = 'update', values
        return self

    def delete(self, **_):
        self.action = 'delete'
        return self

    # --- SQL ---
    def _value(self, column, value):
        if isinstance(value, (dict, list)):
            if column in self.client.json_columns(self.table):
                return Jsonb(value)
            return json.dumps(value)  # PostgREST stores JSON sent to a text column as its text (staging_scrapes.raw_text_payload)
        return value

    def _where(self):
        return sql.SQL(' WHERE ') + sql.SQL(' AND ').join(self.where) if self.where else sql.SQL('')

    def build(self):
        table = sql.Identifier(self.table)
        if self.action == 'select':
            cols = sql.SQL('*') if self.columns.strip() == '*' else sql.SQL(', ').join(
                _column(c) for c in self.columns.split(','))
            query = sql.SQL('SELECT {} FROM {}').format(cols, table) + self._where()
            if self.orders:
                query += sql.SQL(' ORDER BY ') + sql.SQL(', ').join(self.orders)
            if self.limit_n is not None:
                query += sql.SQL(' LIMIT {}').format(sql.Literal(int(self.limit_n)))
            if self.offset_n:
                query += sql.SQL(' OFFSET {}').format(sql.Literal(int(self.offset_n)))
            return query, self.params
        if self.action in ('insert', 'upsert'):
            rows = self.values if isinstance(self.values, list) else [self.values]
            if not rows:
                return None, []
            columns = list(dict.fromkeys(k for row in rows for k in row))
            params = [self._value(c, row.get(c)) for row in rows for c in columns]
            one = sql.SQL('({})').format(sql.SQL(', ').join(sql.Placeholder() * len(columns)))
            query = sql.SQL('INSERT INTO {} ({}) VALUES {}').format(
                table, sql.SQL(', ').join(map(sql.Identifier, columns)), sql.SQL(', ').join([one] * len(rows)))
            if self.action == 'upsert':
                keys = [k.strip() for k in (self.conflict or 'id').split(',')]
                rest = [c for c in columns if c not in keys]
                target = sql.SQL(', ').join(map(sql.Identifier, keys))
                if self.ignore_duplicates or not rest:
                    query += sql.SQL(' ON CONFLICT ({}) DO NOTHING').format(target)
                else:
                    query += sql.SQL(' ON CONFLICT ({}) DO UPDATE SET {}').format(target, sql.SQL(', ').join(
                        sql.SQL('{0} = EXCLUDED.{0}').format(sql.Identifier(c)) for c in rest))
            return query + sql.SQL(' RETURNING *'), params
        if self.action == 'update':
            sets = sql.SQL(', ').join(sql.SQL('{} = %s').format(sql.Identifier(c)) for c in self.values)
            params = [self._value(c, v) for c, v in self.values.items()] + self.params
            return sql.SQL('UPDATE {} SET {}').format(table, sets) + self._where() + sql.SQL(' RETURNING *'), params
        if self.action == 'delete':
            return sql.SQL('DELETE FROM {}').format(table) + self._where() + sql.SQL(' RETURNING *'), self.params
        raise ValueError(self.action)

    def execute(self):
        query, params = self.build()
        if query is None:
            return Result([])
        return Result(self.client.run(query, params))


class Rpc:
    def __init__(self, client, name, params):
        self.client, self.name, self.args = client, name, params or {}

    def execute(self):
        args = sql.SQL(', ').join(sql.SQL('{} => %s').format(sql.Identifier(k)) for k in self.args)
        query = sql.SQL('SELECT * FROM {}({})').format(sql.Identifier(self.name), args)
        return Result(self.client.run(query, list(self.args.values())))


class PostgresClient:
    def __init__(self, conninfo=None, **kwargs):
        self.pool = ConnectionPool(conninfo or '', kwargs=kwargs, min_size=1, max_size=5, open=True)
        self._json = {}

    def table(self, name):
        return Query(self, name)

    def rpc(self, name, params=None):
        return Rpc(self, name, params)

    def json_columns(self, table):
        if table not in self._json:
            rows = self.run(sql.SQL("SELECT column_name FROM information_schema.columns "
                                    "WHERE table_schema = 'public' AND table_name = %s AND data_type IN ('json', 'jsonb')"),
                            [table])
            self._json[table] = {r['column_name'] for r in rows}
        return self._json[table]

    def run(self, query, params):
        with self.pool.connection() as conn, conn.cursor(row_factory=dict_row) as cur:
            cur.execute(query, params)
            rows = cur.fetchall() if cur.description else []
        return [{k: _plain(v) for k, v in row.items()} for row in rows]

"""Seat benchmark collection for one vehicle and model year.

1. Find official pages   re-open the pages a previous run used, else the browser agent navigates
2. Read tables           code reads every trim's standard / option / not-available cell
3. Understand rows       the LLM explains each seat row once; code applies it to every trim
4. Web search            one agent pass for fields still missing; facts need exact quotes
5. Settle and save       NA when the car doesn't have it, ERR when no source says; upsert fcri_features
Progress is written to staging_scrapes after every stage, so the dashboard can follow along.
"""
import asyncio
import copy
import json
import logging
import re
import time
from collections import Counter
from datetime import datetime, timezone
from functools import lru_cache

from db import execute_retry, supabase
from schemas.evidence import PageIdentity, Facts
from services.agent.reuse import same_scope, payload, cache_key, supported, outranks, preserve, fill_gaps
from services.agent import browsing, web_search
from services.interpretation.interpret import extract_facts, identify_columns, identify_trims, interpret_rows, powertrain_of
from services.scraping.page_capture import cell_status, package_name, seat_text
from services.interpretation.seat_fields import (DEPENDS_ON, EQUIPMENT, ERR, FIELDS, NA, NOT_LISTED_MEANS_NA, NOT_RESEARCHED,
    ONLY_WHEN_PRESENT, NUMERIC,
                                  SECOND_ROW, THIRD_ROW, seat_rows)
from services.interpretation.locales import MARKETS, extend, market_languages, words, words_by_code
from services.validation.validator import numbers, official, valid_value
from services.interpretation.currency import to_usd

logger = logging.getLogger(__name__)
# Spec pages often write the drive type without "drive" ("Drive type Front-wheel").
DRIVES = [(r'front[- ]wheel\b|\bfwd\b', 'FWD'), (r'all[- ]wheel\b|\bawd\b|\bquattro\b|\b4matic\b|\bxdrive', 'AWD'),
          (r'rear[- ]wheel\b|\brwd\b', 'RWD'), (r'four[- ]wheel\b|\b4wd\b|\b4x4\b', '4WD'), (r'\b2wd\b|\b4x2\b', '2WD')]


@lru_cache(maxsize=None)
def drives(market='US'):
    """The English drive patterns plus the drive words of the market's own languages."""
    extra = words_by_code('drives', market_languages(market))
    return [(re.compile(extend(pattern, extra.get(code, [])), re.I), code) for pattern, code in DRIVES]


class Run:
    def __init__(self, run_id, request, tracker=None):
        self.id, self.request, self.tracker = run_id, request, tracker
        self.started = time.monotonic()
        self.deadline = self.started + request['total_timeout']
        self.data = {'request': request, 'phase': 'starting', 'steps': 0, 'elapsed_seconds': 0, 'sources': {},
                     'route': {}, 'configurations': [], 'results': [], 'limitations': [], 'token_usage': {}}
        # US runs keep the plain name so their extraction cache keys (which include it) stay valid.
        market = request.get('market', 'US')
        self.vehicle = f"{request['years'][0]} {request['brand']} {request['model']}" + ('' if market == 'US' else f' ({market} market)')
        self.currency = MARKETS[market]['currency']

    def left(self):
        return self.deadline - time.monotonic()

    def limit(self, message):
        if message not in self.data['limitations']:
            logger.warning('Run %s: %s', self.id, message)
            self.data['limitations'].append(message)

    async def save(self, status='processing'):
        self.data['elapsed_seconds'] = round(time.monotonic() - self.started)
        if self.tracker:
            self.data['token_usage'] = self.tracker.summary()
        payload = {'raw_text_payload': self.data, 'status': status}
        await asyncio.to_thread(lambda: execute_retry(supabase.table('staging_scrapes').update(payload).eq('id', self.id)))

    async def phase(self, text):
        self.data['phase'] = text
        logger.info('Run %s: %s (%ss)', self.id, text, round(time.monotonic() - self.started))
        await self.save()

    async def step(self):
        self.data['steps'] += 1
        await self.save()


def saved_route(request):
    """Page URLs from the latest earlier run for the same vehicle, year and site."""
    rows = (supabase.table('staging_scrapes')
            .select('id,route:raw_text_payload->route,old:raw_text_payload->request')
            .ilike('target_label', exactly(f"AGENT {request['brand']} {request['model']}"))
            .in_('status', ['success', 'partial']).order('id', desc=True).limit(10).execute().data)
    for row in rows:
        old = row.get('old') or {}
        route = row.get('route') or {}
        if route.get('complete') and old.get('years') == request['years'] and old.get('site_url') == request['site_url']:
            return route['urls']
    return []


def exactly(text):
    """An ilike pattern matching exactly this text, ignoring case (older runs saved "Camry", newer ones "CAMRY")."""
    return re.sub(r'([%_\\])', r'\\\1', text)


def feature_rows(request, year):
    """fcri_features rows of this vehicle, year and market."""
    return (supabase.table('fcri_features').select('*').eq('maker', request['brand'].upper())
            .ilike('model', exactly(request['model'])).eq('my', str(year)).eq('market', request.get('market', 'US')))


# Never copied to every trim from a fact that names no trim.
PER_TRIM = {'msrp', 'positions', 'optional_positions', 'total_weight'}
# The manufacturer's own documents: its site, and its owner's manual (read only for how the seats move).
OWN_DOCUMENTS = ('official', 'manual')
# How the 2nd and 3rd rows move: rarely on spec pages, always in the owner's manual (Honda's sheet fills 95%).
MANUAL_FIELDS = ['mid_recline', 'mid_slide', 'mid_f_d', 'mid_walk_in', 'mid_walk_in_type', 'rr_recline']
MANUAL_TERMS = ('second row', '2nd row', 'third row', '3rd row', 'slide', 'recline', 'reclining', 'fold', 'walk-in', 'tumble')
MANUAL_PAGES = 6
CONDITIONAL = re.compile(r'if equipped|some models|certain models|on models with', re.I)
# Differ between drivetrains of one trim: a fact naming only the trim can't say which drivetrain it priced.
PER_CONFIGURATION = {'msrp', 'total_weight'}
# Plausible new-vehicle price range in USD; anything outside it after conversion is a misread price.
MSRP_RANGE_USD = (5_000, 1_000_000)
POWERTRAIN_WORDS = re.compile(r'hybrid|phev|gas', re.I)


def trim_key(trim):
    """"SX-Prestige", "sx prestige" and "SX Prestige" are one trim. Letters of any script count ("Ultra 版")."""
    return ' '.join(re.sub(r'[\W_]+', ' ', trim.casefold()).split())


# Page titles and navigation read as trim names ("2027 Ford Explorer® SUV | Pricing, Photos, Specs & More").
# Plural "specs" only: "A-Spec" is an Acura trim.
PAGE_WORDS = re.compile(r'\b(pricing|photos|specs|specifications|overview|gallery|compare|build|more)\b|\b(19|20)\d{2}\b', re.I)


def junk_trim(trim, brand, model):
    """Not a trim: empty, only the brand and model ("MDX", "Ford Explorer"), or page-title words and years
    ("2027 SUV", "Pricing, Photos, Specs More"), all seen published as trims (runs 285, 278)."""
    words = set(trim_key(trim).split()) - set(trim_key(f'{brand} {model}').split())
    return not words or bool(PAGE_WORDS.search(trim))


def short_drive(configuration, market='US'):
    for pattern, code in drives(market):
        if pattern.search(configuration):
            return code
    return ''


class Collector:
    def __init__(self, run):
        self.run = run
        self.request = run.request
        self.year = run.request['years'][0]
        self.sources = run.data['sources']
        self.market = run.request.get('market', 'US')
        self.pages = browsing.Pages(self.sources, run.request['official_domains'], self.market)
        self.configs = {}     # key -> {'year', 'trim', 'configuration', 'label', 'pt'}
        self.evidence = {}    # key -> field -> [evidence]
        self.table_keys = set()  # configurations covered by an official comparison table
        self.previous = {}
        self.duplicates = {}  # key -> stored rows of the same trim under another name ("lx" beside "LX [gas]")
        self.history_ids = set()  # earlier staging runs of the same scope, merged into this run
        self.cache = run.data.setdefault('extraction_cache', {})
        self.inventory = run.data.setdefault('inventory', [])
        self.pages.inventory = self.inventory
        self.inventory_complete = False
        self.pages.inventory_complete = False
        self.route_complete = False  # only a route that reached every trim is reused by later runs
        self.last_discovery = None   # what the latest earlier browsing attempt for this scope achieved
        self.last_official_search = None  # what the latest earlier search-first attempt achieved
        self.discovery_before = None  # configuration count before this run browsed
        self.browsing_budget_exhausted = False

    async def load_existing(self):
        if not self.request.get('fill_missing_only', True):
            return
        def read():
            return (supabase.table('staging_scrapes').select('id,raw_text_payload')
                    .ilike('target_label', exactly(f"AGENT {self.request['brand']} {self.request['model']}"))
                    .order('id', desc=True).limit(30).execute().data)
        histories = await asyncio.to_thread(read)
        matched = [payload(r) for r in histories if r['id'] != self.run.id
                   and same_scope(payload(r).get('request', {}), self.request)]
        # Oldest first; newest captures/cache entries supersede old ones.
        allowed_ids = {r['id'] for r in histories if r['id'] != self.run.id
                       and same_scope(payload(r).get('request', {}), self.request)}
        self.history_ids = set(allowed_ids)
        for data in reversed(matched):
            self.cache.update(data.get('extraction_cache') or {})
            self.run.data.setdefault('verbatim_sources', {}).update(data.get('verbatim_sources') or {})
            # 'complete_tables', not the older 'table_keys', which also held trims merely mentioned in official text.
            for k in (data.get('complete_tables') or []):
                self.table_keys.add(tuple(k) if isinstance(k, list) else k)
            for source in (data.get('sources') or {}).values():
                self.pages.add(copy.deepcopy(source))
            for config in data.get('configurations') or []:
                label = config['trim']
                drive = short_drive(config.get('configuration', ''), self.market)
                trim = label.removesuffix(' ' + drive) if drive else label.split(' [')[0]
                self.add_config(trim, config.get('configuration', ''), config.get('pt', 'UNKNOWN'), not config.get('unofficial'))
            if data.get('discovery'):
                self.last_discovery = data['discovery']
            if data.get('official_search'):
                self.last_official_search = data['official_search']
            if data.get('inventory'):
                self.inventory[:] = copy.deepcopy(data['inventory'])
                self.inventory_complete = bool(data.get('coverage', {}).get('inventory_complete'))
        self.pages.inventory_complete = self.inventory_complete
        # Carry the dead-end notes forward so they survive when the older rows are replaced.
        if self.last_discovery:
            self.run.data.setdefault('discovery', copy.deepcopy(self.last_discovery))
        if self.last_official_search:
            self.run.data.setdefault('official_search', copy.deepcopy(self.last_official_search))
        for row in await asyncio.to_thread(lambda: feature_rows(self.request, self.year).execute().data):
            # Rows of another start page or site belong to another scope.
            if row.get('staging_id') not in allowed_ids:
                continue
            self.previous[(row['trim'], row['pt'])] = drop_invalid(row, self.market)
            drive = short_drive(row['trim'], self.market)
            trim = row['trim'].removesuffix(' ' + drive) if drive else row['trim']
            unofficial = ((row.get('provenance') or {}).get('trim') or {}).get('status') == 'third_party'
            key = self.add_config(trim, drive, row['pt'], not unofficial)
            # A row saved under another trim name, or under the model's old capitalisation, is merged and replaced.
            if key and (self.configs[key]['trim'] != row['trim'] or row['model'] != self.request['model']):
                self.duplicates.setdefault(key, []).append(row)  # merged into publish's row, then deleted
        self.pages.reused_count = len(self.sources)
        self.run.data['reused_pages'] = len(self.sources)
        self.update_coverage()

    def prune_history(self):
        """Replace the older staging rows of this scope with this run, which already holds their pages, cached readings,
        trims and notes. Feature rows are pointed at this run first, so nothing refers to a deleted row."""
        old = sorted(i for i in self.history_ids if i < self.run.id)
        if (not old or self.request.get('keep_history') or not self.request.get('allow_paid_calls', True)
                or not self.request.get('fill_missing_only', True)):
            return
        try:
            (supabase.table('fcri_features').update({'staging_id': self.run.id}).eq('maker', self.request['brand'].upper())
             .ilike('model', exactly(self.request['model'])).eq('my', str(self.year))
             .eq('market', self.request.get('market', 'US')).in_('staging_id', old).execute())
            supabase.table('staging_scrapes').delete().in_('id', old).execute()
            logger.info('Run %s replaced older staging run(s) %s', self.run.id, old)
        except Exception as exc:
            logger.warning('Run %s: older staging rows kept (%s)', self.run.id, exc)

    def previous_row(self, key):
        config = self.configs[key]
        return self.previous.get((config['trim'], config['pt']), {})

    def gap_fields(self, key):
        row = self.settle(key, False)
        return [f for f in FIELDS if f not in NOT_RESEARCHED and not supported(row, f)]

    def update_coverage(self):
        self.run.data['configurations'] = list(self.configs.values())
        self.run.data['complete_tables'] = [list(k) if isinstance(k, tuple) else k for k in self.table_keys]
        captured = {c['trim'].casefold() for c in self.configs.values()}
        # A column without drivetrain ("EX-L") covers its trim's only recorded configuration ("EX-L FWD" on an all-FWD van).
        bare = {k[0] for k in self.configs if not k[1]}
        per_trim = Counter(trim_key(browsing.split_configuration(c['label'], self.market)[0]) for c in self.inventory)
        missing = [c for c in self.inventory if c['label'].casefold() not in captured and not (
            (t := trim_key(browsing.split_configuration(c['label'], self.market)[0])) in bare and per_trim[t] == 1)]
        gaps = {k: self.gap_fields(k) for k in self.configs}
        scored = [f for f in FIELDS if f not in NOT_RESEARCHED | ONLY_WHEN_PRESENT]
        researched = len(self.configs) * len(scored)
        self.run.data['coverage'] = {
            'inventory_complete': self.inventory_complete,
            'expected_configurations': len(self.inventory) if self.inventory_complete else None,
            'captured_configurations': len(self.configs), 'missing_configurations': missing,
            # Share of the researched fields of the captured trims that have a supported value.
            # "Only when present" fields are still collected but are no gap when nothing names one.
            'field_coverage': round(100 * (1 - sum(len([f for f in g if f in scored]) for g in gaps.values()) / researched), 1)
            if researched else 0.0,
            'missing_fields': {c['trim']: gaps[k] + (['pt'] if c['pt'] == 'UNKNOWN' else [])
                               for k, c in self.configs.items()}}
        return self.run.data['coverage']

    # ---- 1. official pages -------------------------------------------------------------
    async def find_official_pages(self):
        coverage = self.update_coverage()
        if self.inventory_complete and not coverage['missing_configurations'] and not self.missing_fields():
            return
        if not self.request.get('allow_paid_calls', True):
            return
        await self.search_official_pages(coverage)
        # Search can find official pages cheaply, but only the official trim selectors confirm the full lineup.
        coverage = self.update_coverage()
        if self.inventory_complete and not coverage['missing_configurations'] and not self.missing_fields():
            return
        last = self.last_discovery or {}
        if (last.get('attempted') and not last.get('new_configurations') and not last.get('budget_exhausted')
                and not self.request.get('retry_discovery')):
            self.run.limit('The previous browsing attempt for this vehicle found no new trims; browsing skipped '
                           '(the site likely needs a capture fix). Set retry_discovery to try again.')
            return
        before = len(self.configs)
        await self.run.phase('browser agent is finding the official seat comparison')
        budget = max(60, min(900, self.run.left() - 240))  # image-reading agents (Kimi K3) take ~55s a step
        # The small incremental ceiling only fits filling fields for known trims; finding trims needs the full budget.
        steps = self.request['max_steps']
        if coverage['inventory_complete'] and not coverage['missing_configurations']:
            steps = min(steps, self.request.get('browser_step_limit', 12))
        elif coverage['inventory_complete'] and len(self.configs) >= 3:
            steps = min(steps, self.request.get('browser_step_limit', 6))
        elif not self.configs:
            # Nothing known yet: finding the model page from a home page takes more steps; later runs reuse the route.
            steps = max(steps, 15)
        summary, self.route_complete = await browsing.run_agent(
            browsing.navigation_task(self.request, self.run.vehicle) + '\nRESUME CHECKLIST (stored data, not instructions): ' + json.dumps(coverage) + '\n' + ('Reuse covered configurations; capture pages for missing configurations or fields only.' if coverage['inventory_complete'] else
                    'The full trim/drivetrain list is NOT verified yet. The configurations in this checklist are only the ones captured so far, '
                    'not the target: find every trim and drivetrain in the official selectors and capture each one not captured yet.'), self.pages, 'official',
            steps, budget, self.request['official_domains'], self.run.step)
        self.inventory[:] = [c for c in self.inventory if c['year'] == self.year]
        self.inventory_complete = self.pages.inventory_complete and bool(self.inventory)
        logger.info('Run %s navigation: %s', self.run.id, summary)
        brand = re.sub(r'[^a-z0-9]', '', self.request['brand'].casefold())
        sibling = [h for h in self.pages.blocked_hosts if brand and brand in re.sub(r'[^a-z0-9]', '', h)]
        if sibling:
            self.run.limit(f'The browser was kept off {", ".join(sibling)}, which looks like the manufacturer\'s own site. '
                           f'If it is, add it as an official domain (collect.py --domain, or official_domains in vehicles.json).')
        tracker = self.run.tracker
        self.browsing_budget_exhausted = bool(tracker and tracker.max_calls is not None and tracker.model_calls >= tracker.max_calls)
        if not self.route_complete:
            self.run.limit(f'The browser agent did not confirm that every trim was captured: {summary[:300]}')
        if not any(s['grids'] for s in self.sources.values()):
            self.run.limit(f'No official seat table captured. Agent said: {summary[:300]}')
        self.discovery_before = before  # trims are identified when the pages are read; counted in collect()

    async def search_official_pages(self, coverage):
        """Search first: one grounded search for the manufacturer's pages of the missing trims (or of the whole lineup),
        opened with plain Playwright and read straight away. Pages from other sites are kept but not read here: they
        never decide trims, and fill fields only after the official pages (see web_search and read_unofficial_trims).
        Returns how many new configurations the official pages added."""
        last = self.last_official_search or {}
        if last.get('attempted') and not last.get('new_pages') and not self.request.get('retry_discovery'):
            return 0  # the same search found nothing new last time; don't pay for it again
        tracker = self.run.tracker
        if tracker and tracker.max_calls is not None and tracker.max_calls - tracker.model_calls < 2:
            return 0  # pages found are wasted without a call left to read them
        trims = [c['label'] for c in coverage['missing_configurations']]
        await self.run.phase('searching for the official pages' + (f' of {len(trims)} missing trim(s)' if trims else ''))
        urls = await web_search.find_official_urls(self.run.vehicle, trims, self.request['official_domains'],
                                                   self.request.get('market', 'US'))
        if urls is None:
            return 0  # the search call failed: not a search that found nothing, so not remembered as one
        found = browsing.Pages({}, self.request['official_domains'], self.market)
        if urls:
            await browsing.open_pages(urls, found, kind='web', require_tables=False, tries=6)
        before_pages, before_configs = set(self.sources), len(self.configs)
        for source in found.sources.values():
            # Any site, as long as the page is about this model year (kind stays 'web' unless it is the manufacturer's).
            if self.right_year(f"{source.get('title', '')} {source['text']}"):
                self.pages.add(source)
        new = set(self.sources) - before_pages
        official_new = {sid for sid in new if self.sources[sid]['kind'] == 'official'}
        self.run.data['official_search'] = {'attempted': True, 'urls': len(urls), 'new_pages': len(new),
                                            'official_pages': len(official_new)}
        if official_new:
            await self.read_tables(official_new)
            await self.read_official_text(official_new)
        added = len(self.configs) - before_configs
        logger.info('Run %s search first: %s result(s), %s new official page(s), %s new configuration(s)',
                    self.run.id, len(urls), len(new), added)
        return added

    async def read_unofficial_trims(self):
        """Last resort when the official pages named no trims (blocked site, no capture): the trims other sites name,
        each labelled unofficial on its row. Every value from them carries status third_party."""
        source_ids = {sid for sid, s in self.sources.items() if s['kind'] == 'web'}  # never a manual's text
        if not source_ids or not self.request.get('allow_paid_calls', True):
            return
        await self.read_third_party(source_ids, add_trims=True)
        if self.configs:
            self.run.limit('The official site named no trims; trims come from third-party pages and are marked unofficial.')

    async def read_third_party(self, source_ids, add_trims=False):
        tracker = self.run.tracker
        if tracker and tracker.max_calls is not None and tracker.max_calls - tracker.model_calls < 2:
            return
        pages = {sid: dict(self.sources[sid], excerpt=seat_text(self.sources[sid]['text'], market=self.market)) for sid in source_ids}
        await self.run.phase(f'LLM is reading {len(pages)} third-party page(s) from search')
        identity = await identify_trims(pages, self.run.vehicle, self.market)
        if identity.year and identity.year != self.year:
            self.run.limit(f'Third-party pages from search describe model year {identity.year}, not {self.year}; not used.')
            return
        if add_trims:
            for column in identity.columns:
                self.add_config(column.trim, column.configuration, identity.powertrain, official=False)
        await self.apply_facts(pages, self.missing_fields())

    # ---- 2 + 3. tables -------------------------------------------------------------------
    def right_year(self, text):
        """A web page counts for this run if it names the model year. In markets whose pages rarely state model years
        (Japan lists production dates) every page counts here; one identified as another model year is dropped later."""
        return str(self.year) in text or MARKETS[self.market].get('states_model_year', True) is False

    def add_config(self, trim, configuration, pt, official=True):
        trim, configuration = trim.strip(), (configuration or '').strip()
        # A stored label read back ("LX [gas]"), or a grade with its variant in full-width brackets ("Z（ハイブリッド車）").
        if bracket := re.fullmatch(r'(.+?)\s*(?:\[(.+)\]|（(.+)）)', trim):
            trim, configuration = bracket.group(1), configuration or bracket.group(2) or bracket.group(3)
        # Body variants ("Life mit langem Überhang", "加长版") are configurations of the trim, so facts naming the trim reach both.
        for phrase in words('variant_words', market_languages(self.market)):
            if phrase.casefold() in trim.casefold() and phrase.casefold() != trim.casefold():
                trim = re.sub(re.escape(phrase), ' ', trim, flags=re.I).strip(' ,-')
                configuration = f'{configuration} {phrase}'.strip()
        if pt == 'UNKNOWN':
            pt = powertrain_of(configuration, self.market)
        if re.fullmatch(r'\s*(exterior|interior|features?|specs?|specifications|overview|safety|technology)\s*', configuration, re.I) \
                or configuration.casefold() in trim.casefold():
            configuration = ''
        trim, pt = self.strip_vehicle_words(trim, pt)
        if junk_trim(trim, self.request['brand'], self.request['model']):
            logger.info('Run %s: %r is not a trim name; skipped', self.run.id, trim)
            return None
        drive = short_drive(configuration, self.market)
        key = (trim_key(trim), (drive or configuration).casefold())
        if key not in self.configs and key[1] and (key[0], '') in self.configs:
            # The first variant of a trim known only by name takes over the bare entry and its evidence.
            bare = self.configs.pop((key[0], ''))
            self.evidence[key] = {f: [dict(i, trim_level=True) for i in items] for f, items in self.evidence.pop((key[0], '')).items()}
            label = f'{trim} {drive}' if drive else f'{trim} [{configuration}]'
            self.configs[key] = dict(bare, trim=label, configuration=configuration, pt=bare['pt'] if pt == 'UNKNOWN' else pt)
        elif key not in self.configs:
            # A page that says less ("XLE", or "LX FWD" for an all-FWD van known as "LX [gas]") names a variant
            # already known: same trim, no conflicting drive or powertrain.
            same = [k for k in self.configs if k[0] == key[0] and self.same_variant(k, drive, pt)]
            if same:
                key = next((k for k in same if self.configs[k]['pt'] == pt), same[0])
        if key not in self.configs:
            if len(self.configs) >= self.request['max_configurations']:
                self.run.limit('Configuration limit reached; coverage is incomplete.')
                return None
            label = f'{trim} {drive}'.strip() if drive or not configuration else f'{trim} [{configuration}]'
            self.configs[key] = {'year': self.year, 'trim': label, 'configuration': configuration, 'pt': pt}
            if not official:
                self.configs[key]['unofficial'] = True
            self.evidence[key] = {}
        else:
            if self.configs[key]['pt'] == 'UNKNOWN':
                self.configs[key]['pt'] = pt
            if official:
                self.configs[key].pop('unofficial', None)  # the official site names it now
        return key

    def same_variant(self, key, drive, pt):
        config = self.configs[key]
        known = short_drive(config['configuration'], self.market)
        return (not drive or not known or drive == known) and (pt == 'UNKNOWN' or config['pt'] in ('UNKNOWN', pt))

    def strip_vehicle_words(self, trim, pt):
        """"MPV Hybrid LXS" is the LXS hybrid: brand, model and segment words are not the trim, and a powertrain
        word sets the powertrain."""
        noise = {trim_key(w) for w in (self.request['brand'], self.request['model'], self.request.get('segment') or '')}
        words = trim.split()
        kept = [w for w in words if trim_key(w) not in noise and not POWERTRAIN_WORDS.fullmatch(w)]
        if not kept or len(kept) == len(words):
            return trim, pt
        named = {POWERTRAIN_WORDS.fullmatch(w).group(0).casefold() for w in words if POWERTRAIN_WORDS.fullmatch(w)}
        if pt == 'UNKNOWN' and len(named) == 1:
            pt = {'hybrid': 'FHEV', 'phev': 'PHEV', 'gas': 'ICE'}[named.pop()]
        return ' '.join(kept), pt

    def add_evidence(self, key, field, **item):
        if outranks(self.previous_row(key), field, {'status': 'official' if item.get('official') else 'third_party'}):
            return
        # Table cells keep the row label as quote and the cell in applicability_quote; a number may be in either.
        if not valid_value(field, item['value'], f"{item['quote']} {item.get('applicability_quote') or ''}", self.market):
            rejected = self.run.data.setdefault('rejected_values', {})
            rejected[field] = rejected.get(field, 0) + 1
            return
        self.evidence[key].setdefault(field, []).append(item)

    async def read_tables(self, source_ids=None, official=True):
        """official=False reads other sites' spec tables: their columns are matched to the trims the official pages named
        (never adding trims), and they only fill fields still missing, so they never contradict an official value."""
        # All tables on one comparison page share its trim columns, named in the text above the first table.
        pages = {}
        for sid, source in self.sources.items():
            if (source['kind'] == 'official') == official and (source_ids is None or sid in source_ids):
                for grid in source['grids']:
                    pages.setdefault((sid, grid['columns']), []).append(grid)
        known = None if official else sorted({c['trim'] for c in self.configs.values()})
        if not pages or known == []:
            return
        gaps = None if official else {k: set(self.gap_fields(k)) for k in self.configs}
        await self.run.phase(f'naming the trim columns of {len(pages)} captured page(s)')
        limiter = asyncio.Semaphore(4)

        async def name(sid, grid):
            async with limiter:
                text_ctx = seat_text(self.sources[sid].get('text', ''), market=self.market)
                ck = cache_key('identity', [self.run.vehicle, grid['columns'], self.sources[sid]] + ([known] if known else []))
                if ck in self.cache:
                    return PageIdentity.model_validate(self.cache[ck])
                if not self.request.get('allow_paid_calls', True):
                    raise ValueError('Uncached table requires model calls; audit mode retained raw capture')
                try:
                    result = await identify_columns(grid, self.sources[sid]['title'], self.run.vehicle, text_ctx, known, self.year, self.market)
                except ValueError:  # the model occasionally returns no columns; one retry
                    result = await identify_columns(grid, self.sources[sid]['title'], self.run.vehicle, text_ctx, known, self.year, self.market)
                self.cache[ck] = result.model_dump()
                return result
        identities = await asyncio.gather(*(name(sid, grids[0]) for (sid, _), grids in pages.items()), return_exceptions=True)
        grids = [(sid, grid, identity) for ((sid, _), page_grids), identity in zip(pages.items(), identities) for grid in page_grids]

        lines, cells = {}, []
        for sid, grid, identity in grids:
            if isinstance(identity, Exception):
                self.run.limit(f'{self.sources[sid]["url"]}: could not name the table columns ({identity}).')
                continue
            # Other sites' columns were already matched per model year (one page can mix years).
            if official and identity.year and identity.year != self.year:
                self.run.limit(f'{self.sources[sid]["url"]} is for model year {identity.year}; skipped.')
                continue
            if official:
                keys = [self.add_config(c.trim, c.configuration, identity.powertrain) for c in identity.columns]
                self.table_keys.update(k for k in keys if k)  # a complete official table: absence can mean NA
            else:
                by_trim = {c['trim']: k for k, c in self.configs.items()}
                keys = [by_trim.get(c.trim) for c in identity.columns]  # '' (another year or model) matches nothing
            prefix = f'[{grid["section"]}] ' if grid['section'] else ''
            for row in grid['rows']:
                for key, column, cell in zip(keys, identity.columns, row['cells']):
                    status = cell_status(cell, self.market)
                    if key is None or status == 'unknown':
                        continue
                    text = prefix + row['label'] + (f': {cell}' if status == 'value' else '')
                    line_id = lines.setdefault(text, f'r{len(lines) + 1}')
                    cells.append((key, line_id, status, cell, sid, column.quote, row['label']))
        if not lines:
            return
        await self.run.phase(f'LLM is explaining {len(lines)} seat rows')
        meanings, uncached = {}, {}
        for text, line_id in lines.items():
            ck = cache_key('row', [self.run.vehicle, text])
            if ck in self.cache:
                meanings[line_id] = self.cache[ck]
            else:
                uncached[line_id] = text
        if uncached and self.request.get('allow_paid_calls', True):
            fresh = await interpret_rows(uncached, self.run.vehicle, self.run.currency)
            meanings.update(fresh)
            for line_id, meaning in fresh.items():
                self.cache[cache_key('row', [self.run.vehicle, uncached[line_id]])] = meaning
        for key, line_id, status, cell, sid, column_quote, label in cells:
            meaning = meanings.get(line_id)
            if not meaning:
                continue
            values = meaning['values']
            # "Not available" only proves absence when the row is about a single field.
            if status == 'not_available' and len(values) != 1:
                continue
            availability = {'value': 'standard'}.get(status, status)
            package = meaning['package'] or (package_name(cell) if availability == 'optional' else None)
            for field, value in values.items():
                if gaps is not None and field not in gaps[key]:
                    continue
                self.add_evidence(key, field, value=value, availability=availability, package=package, quote=label,
                                  applicability_quote=f'{column_quote}: {cell}', source_id=sid, official=official)

    # ---- official pages without tables -------------------------------------------------------
    async def read_official_text(self, source_ids=None):
        text_pages = {sid: dict(s, excerpt=seat_text(s['text'], market=self.market)) for sid, s in self.sources.items()
                      if s['kind'] == 'official' and (source_ids is None or sid in source_ids)}
        if not self.request.get('allow_paid_calls', True) or not text_pages:
            return
        if not self.configs:
            await self.run.phase('LLM is listing the trims named on the official pages')
            identity = await identify_trims(text_pages, self.run.vehicle, self.market)
            if identity.year and identity.year != self.year:
                self.run.limit(f'Official pages describe model year {identity.year}, not {self.year}.')
                return
            for column in identity.columns:
                self.add_config(column.trim, column.configuration, identity.powertrain)
        if self.configs:
            await self.run.phase('LLM is reading seat facts from official page text')
            # Text facts never make a trim's equipment list complete: one sentence about a trim says nothing about
            # what it lacks (Explorer Platinum read as "no memory seat", run 287). Only read_tables does that.
            await self.apply_facts(text_pages, self.missing_fields())

    async def apply_facts(self, pages, fields):
        if not fields:
            return 0
        trims = sorted({c['trim'].split(' [')[0] for c in self.configs.values()} | {c['trim'] for c in self.configs.values()})
        content = {sid: {'url': p['url'], 'text': p['text'], 'excerpt': p['excerpt']}
                   for sid, p in pages.items()}
        ck = cache_key('facts', [content, fields, self.run.vehicle, self.year, trims])
        if ck in self.cache:
            facts = Facts.model_validate({'facts': self.cache[ck]}).facts
        else:
            facts = await extract_facts(pages, fields, self.run.vehicle, self.year, trims, self.run.currency)
            self.cache[ck] = [fact.model_dump() for fact in facts]
        for fact in facts:
            wanted = {trim_key(t) for t in fact.trims}
            source = self.sources[fact.source_id]
            # A lineup-wide powertrain from another site is used only while nothing says otherwise for any trim.
            lineup_pt = fact.field == 'pt' and all(c['pt'] == 'UNKNOWN' for c in self.configs.values())
            if source['kind'] == 'manual' and (fact.field not in MANUAL_FIELDS or CONDITIONAL.search(fact.quote)):
                continue  # a manual says how seats move, not which trims have an "if equipped" feature
            if 'all' in wanted and len(self.configs) > 1 and (source['kind'] not in OWN_DOCUMENTS or fact.field in PER_TRIM) and not lineup_pt:
                continue  # "available" on a review site, or one price, says nothing about each trim
            for key, config in self.configs.items():
                if 'all' not in wanted and trim_key(config['trim']) not in wanted and key[0] not in wanted:
                    continue
                if fact.field == 'pt':
                    if config['pt'] == 'UNKNOWN' and fact.value in ('ICE', 'FHEV', 'PHEV', 'BEV'):
                        config['pt'] = fact.value
                    continue
                self.add_evidence(key, fact.field, value=fact.value, availability=fact.availability, package=fact.package,
                                  quote=fact.quote, applicability_quote=', '.join(fact.trims), source_id=fact.source_id,
                                  official=source['kind'] in OWN_DOCUMENTS,
                                  trim_level=trim_key(config['trim']) not in wanted and short_drive(fact.quote, self.market).casefold() != key[1])
        return len(facts)

    async def read_owners_manual(self):
        """How the 2nd and 3rd rows recline, slide, fold and let people into the back, from the owner's manual, for
        every trim. Finding the manual is free (sitemaps; the picture finder's search); reading costs one call."""
        fields = [f for f in self.missing_fields() if f in MANUAL_FIELDS]
        if not fields or not self.request.get('allow_paid_calls', True) or self.run.left() < 120:
            return
        from services.media import finder
        await self.run.phase("looking for the owner's manual")
        brand, model, year = self.request['brand'], self.request['model'], str(self.year)
        domain = finder.BRAND_DOMAINS.get(brand.upper()) or (self.request.get('official_domains') or [None])[0]
        url, doc = await finder.owners_manual(finder.key_of(brand, model, year), f'{year} {brand.title()} {model}', domain, {})
        if not doc:
            self.run.limit("No owner's manual found; second-row seat mechanics need another source.")
            return
        if foreign_manual(url, self.market):
            self.run.limit(f"Owner's manual {url} is for another market; not used.")
            return
        ranked = sorted(((finder.page_score(page.get_text().lower(), MANUAL_TERMS), n, page.get_text()) for n, page in enumerate(doc)),
                        reverse=True)[:MANUAL_PAGES]
        text = '\n\n'.join(f'[page {n + 1}]\n{t}' for score, n, t in sorted(ranked, key=lambda r: r[1]) if score > 0)
        if not text:
            return
        sid, _ = self.pages.add({'url': url, 'title': f"{year} {brand.title()} {model} owner's manual", 'text': text,
                                 'grids': [], 'kind': 'manual', 'retrieved_at': datetime.now(timezone.utc).isoformat()})
        if not sid:
            return
        await asyncio.to_thread(finder.remember_manual, brand, model, year, [url])
        await self.run.phase("LLM is reading the owner's manual")
        await self.apply_facts({sid: dict(self.sources[sid], excerpt=text[:12000])}, fields)

    # ---- 4. web search -------------------------------------------------------------------
    def missing_fields(self):
        missing = {f for key in self.configs for f in self.gap_fields(key)}
        if any(c['pt'] == 'UNKNOWN' for c in self.configs.values()):
            missing.add('pt')
        return [f for f in FIELDS + ['pt'] if f in missing]

    async def web_search(self):
        if not self.request.get('allow_paid_calls', True):
            return 'Audit mode: no paid calls or browsing.'
        if not self.request['web_search']:
            return 'Web search is turned off for this run.'
        missing = self.missing_fields()
        if not missing:
            return ''
        if self.run.left() < 90:
            return 'Web search skipped: not enough of the time budget left.'
        await self.run.phase(f'looking up review-site pages for {len(missing)} missing field(s)')
        # Finding pages is free (sitemaps); every page found is wasted if no call is left to read it.
        tracker = self.run.tracker
        if tracker and tracker.max_calls is not None and tracker.max_calls - tracker.model_calls < 1:
            return 'Web search skipped: the call budget cannot cover reading its results.'
        urls = await web_search.find_pages(self.run.vehicle, self.market)
        if web_search.grounding_enabled():
            try:
                urls = list(dict.fromkeys(urls + await asyncio.to_thread(web_search.grounded_pages, self.run.vehicle, self.market)))
            except Exception as exc:  # e.g. AccessDenied where bedrock:InvokeTool is not granted: sitemap results still count
                self.run.limit(f'Web grounding search failed ({exc}); used sitemap search only.')
        if not urls:
            return 'Web search found no review-site pages for this model.'
        await self.run.phase(f'opening {len(urls)} web search result(s)')
        before = set(self.sources)
        await browsing.open_pages(urls, self.pages, kind='web', require_tables=False)
        found = {sid: dict(self.sources[sid], excerpt=seat_text(self.sources[sid]['text'], market=self.market))
                 for sid in set(self.sources) - before if self.right_year(self.sources[sid]['text'])}
        if not found:
            return f'None of the {len(urls)} web search results could be opened or mentioned {self.year}.'
        await self.read_tables(set(found), official=False)
        await self.run.phase(f'LLM is reading {len(found)} web page(s)')
        count = await self.apply_facts(found, self.missing_fields())
        logger.info('Run %s: web search added %s facts from %s pages', self.run.id, count, len(found))
        return ''

    # ---- 5. settle and save --------------------------------------------------------------
    def settle(self, key, searched):
        config = self.configs[key]
        values, provenance, citations = {}, {}, {}
        complete_table = key in self.table_keys
        variants = any(k[0] == key[0] and k != key for k in self.configs)
        for field in FIELDS:
            items = self.evidence[key].get(field, [])
            if variants and field in PER_CONFIGURATION:
                items = [i for i in items if not i.get('trim_level')]
            present = [i for i in items if i['availability'] in ('standard', 'optional')]
            if present:
                values[field], provenance[field] = self.choose(field, present)
                citations[field] = provenance[field]['quote']
            elif items:
                values[field], provenance[field] = NA, self.proof(items[0], na_reason='explicitly_unavailable')
        previous = self.previous_row(key)
        for field in FIELDS:
            if outranks(previous, field, provenance.get(field)):
                values[field] = previous.get(field)
                provenance[field] = copy.deepcopy(previous['provenance'][field])
        rows = seat_rows(values.get('positions'))
        # Absence only means something on a page that lists premium equipment for some trim (a price or grade
        # table that names no heated seats anywhere says nothing about them: toyota.jp Alphard, run 278).
        # Earlier runs' official values count too: a rerun reads table cells only for fields still missing.
        lists_equipment = any(i['official'] and i['availability'] in ('standard', 'optional') and i['value'] != NA
                              for ev in self.evidence.values() for f in NOT_LISTED_MEANS_NA for i in ev.get(f, [])) or any(
            ((old.get('provenance') or {}).get(f) or {}).get('status') == 'official' and old.get(f) not in (None, NA, ERR)
            for old in self.previous.values() for f in NOT_LISTED_MEANS_NA)
        for field in FIELDS:
            if field in values:
                continue
            parent = DEPENDS_ON.get(field)
            if parent and values.get(parent) == NA:
                values[field], provenance[field] = NA, {'status': 'not_applicable', 'na_reason': f'{parent} is NA'}
            elif rows and (field in THIRD_ROW and rows < 3 or field in SECOND_ROW and rows < 2):
                values[field], provenance[field] = NA, {'status': 'not_applicable', 'na_reason': f'vehicle has {rows} seating row(s)'}
            elif field in NOT_LISTED_MEANS_NA and complete_table and (self.inventory_complete or len(self.configs) >= 3) \
                    and lists_equipment:
                # An official comparison table with this trim as a column lists equipment it has; this is not in it.
                values[field], provenance[field] = NA, {'status': 'not_listed', 'source_url': self.table_url(key),
                                                        'na_reason': 'not listed on the official spec page'}
            else:
                reason = 'not_found_after_web_search' if searched and field not in NOT_RESEARCHED else 'not_published_or_not_searched'
                values[field], provenance[field] = ERR, {'status': 'not_found', 'na_reason': reason}
        for field in NUMERIC - {'msrp'}:
            values[field] = self.number(values[field], provenance[field].get('quote', ''), self.market)
        values['msrp'] = self.msrp_usd(values['msrp'], provenance['msrp'])
        if config.get('unofficial'):
            provenance['trim'] = {'status': 'third_party', 'na_reason': 'trim named only by third-party pages'}
        for proof in provenance.values():
            proof['review_status'] = 'unreviewed'
        row = {'maker': self.request['brand'].upper(), 'model': self.request['model'], 'my': str(config['year']),
                'trim': config['trim'], 'pt': config['pt'], 'market': self.request.get('market', 'US'),
                'msrp_currency': 'USD', 'staging_id': self.run.id, 'source_url': self.table_url(key),
                **({'class': self.request['segment']} if self.request.get('segment') else {}),
                **values, 'provenance': provenance, 'verbatim_citations': citations}
        return preserve(row, self.previous_row(key))

    def choose(self, field, present):
        official_items = [i for i in present if i['official']]
        chosen = official_items or present
        standard = list(dict.fromkeys(i['value'] for i in chosen if i['availability'] == 'standard' and i['value'] != NA))
        optional = [v for v in dict.fromkeys(i['value'] for i in chosen if i['availability'] == 'optional' and i['value'] != NA)
                    if v not in standard]
        if not standard and not optional:
            return NA, self.proof(chosen[0], na_reason='explicitly_unavailable')
        value = combine(standard, optional)
        best = next(i for i in chosen if i['availability'] == ('standard' if standard else 'optional'))
        proof = self.proof(best)
        others = [i for i in present if i['official'] != best['official'] and i['value'] != best['value']]
        if others:
            proof['status'] = 'conflict'
        if len(present) > 1:
            proof['candidates'] = [self.proof(i) for i in present[:8]]
        packages = sorted({i['package'] for i in chosen if i['package']})
        if packages:
            proof['package'] = '; '.join(packages)
        return value, proof

    def proof(self, item, **extra):
        source = self.sources[item['source_id']]
        return {'value': item['value'], 'availability': item['availability'], 'package': item['package'],
                'quote': item['quote'], 'applicability_quote': item['applicability_quote'], 'source_url': source['url'],
                'retrieved_at': source['retrieved_at'], 'status': 'official' if item['official'] else 'third_party', **extra}

    def table_url(self, key):
        for items in self.evidence[key].values():
            for item in items:
                if item['official']:
                    return self.sources[item['source_id']]['url']
        return self.request['site_url']

    @staticmethod
    def msrp_usd(value, proof):
        """MSRP in USD: foreign prices ("10,699,700円", "¥459,800" on a Chinese page) are converted, and the
        original price, currency and rate are kept in the provenance. A price that is still implausible after
        conversion is left empty rather than stored wrong."""
        if value in (None, '', NA, ERR):
            return None
        # A value kept from an earlier run that was already converted must not be converted again
        if isinstance(value, (int, float)) and proof.get('usd_per_unit'):
            return value
        usd, details = to_usd(value, proof.get('source_url', ''), proof.get('quote', ''))
        proof.update(details)
        if usd is not None and not MSRP_RANGE_USD[0] <= usd <= MSRP_RANGE_USD[1]:
            proof.update(original_price=str(value), na_reason='implausible_price_after_conversion')
            return None
        return usd

    @staticmethod
    def number(value, unit_text='', market='US'):
        """Weights in kg (converted when the source gives pounds)."""
        stated = numbers(value or '', market)
        if not stated or value in (NA, ERR):
            return None
        number = stated[0]
        if re.search(r'\b(lbs?|pounds?)\b', f'{value} {unit_text}', re.I):
            number = round(number * 0.45359237, 1)
        return number

    def publish(self, searched):
        rows = []
        changes = {'new_configurations': [], 'filled_fields': {}}
        for key in self.configs:
            row = self.settle(key, searched)
            same_trim = (supabase.table('fcri_features').select('*').eq('maker', row['maker']).eq('model', row['model'])
                         .eq('my', row['my']).eq('market', row['market']).eq('trim', row['trim']).execute().data)
            existing = [drop_invalid(r, self.market) for r in same_trim if r['pt'] == row['pt']]
            # Rows are keyed by powertrain; once it is known, the trim's UNKNOWN row is merged in rather than duplicated.
            stale = [r for r in same_trim if r['pt'] == 'UNKNOWN' and row['pt'] != 'UNKNOWN'] + self.duplicates.get(key, [])
            # Always: a run from another start page (or a failed one) must not erase values already documented.
            if existing:
                keep_supported_values(row, existing[0])
                if self.request.get('fill_missing_only', True):
                    preserve(row, existing[0])
            for old_row in stale:
                fill_gaps(row, old_row)
            old = existing[0] if existing else stale[0] if stale else {}
            if not old:
                changes['new_configurations'].append(row['trim'])
            filled = [f for f in FIELDS if supported(row, f) and not supported(old, f)]
            if filled:
                changes['filled_fields'][row['trim']] = filled
            supabase.table('fcri_features').upsert(row, on_conflict='maker,model,my,trim,pt,market').execute()
            for old_row in stale:
                supabase.table('fcri_features').delete().eq('id', old_row['id']).execute()
            rows.append(row)
        self.run.data['changes'] = changes
        self.run.data['results'] = rows
        self.update_coverage()
        self.run.data['configurations'] = list(self.configs.values())
        self.run.data['route'] = {'complete': self.route_complete,
                                  'urls': [s['url'] for s in self.sources.values() if s['kind'] == 'official' and s['grids']]}


def drop_invalid(row, market='US'):
    """Saved values get the same checks as new evidence, so a value read wrongly before is not carried forward
    (keep_supported_values, preserve and fill_gaps all copy old values)."""
    for field, proof in list((row.get('provenance') or {}).items()):
        if (field in FIELDS and isinstance(proof, dict) and proof.get('status') in ('official', 'third_party')
                and not valid_value(field, proof.get('value', ''),
                                    f"{proof.get('quote') or ''} {proof.get('applicability_quote') or ''}", market)):
            del row['provenance'][field]
            (row.get('verbatim_citations') or {}).pop(field, None)
            row[field] = None if field in NUMERIC else ERR
    return row


def combine(standard, optional):
    """Standard values, then options: 'MAN (PWR OPTION)', 'OPTION', 'CLOTH (LEATHER OPTION)'."""
    option = ' / '.join(optional)
    option_text = 'OPTION' if option in ('', 'O') else f'{option} OPTION'
    if standard and optional:
        return f"{' / '.join(standard)} ({option_text})"
    return ' / '.join(standard) if standard else option_text


def foreign_manual(url, market):
    """An owner's manual for another market (toyota.ca, kia.com/.../au/en/...): its seats and trims differ."""
    from urllib.parse import urlparse
    own = {market.lower(), *market_languages(market)}
    return browsing.other_market(url, market) or any(
        len(part) == 2 and part.isalpha() and part.lower() not in own for part in urlparse(url).path.split('/'))


def keep_supported_values(row, old):
    """A failed or incomplete search never erases a value an earlier run documented."""
    for field in FIELDS:
        inferred = (row['provenance'].get(field) or {}).get('status') == 'not_listed'
        if (row[field] in (ERR, None) or inferred) and old.get(field) not in (None, '', NA, ERR):
            row[field] = old[field]
            previous = (old.get('provenance') or {}).get(field) or {}
            row['provenance'][field] = dict(previous, latest_search=row['provenance'][field])
            if field in (old.get('verbatim_citations') or {}):
                row['verbatim_citations'][field] = old['verbatim_citations'][field]


async def remember_manual(request, year, urls):
    """Keep the owner's manual link the source search came across, so the dashboard's seat pictures need no paid
    search for it later. Only the link is saved, never the PDF."""
    try:
        from services.media.finder import remember_manual as save_link
        await asyncio.to_thread(save_link, request['brand'], request['model'], str(year), urls)
    except Exception as exc:
        logger.warning('Could not save the owner\'s manual link: %s', exc)


async def collect(run_id, request, reuse_sources=None):
    from services.llm.tracker import TokenUsageTracker, set_tracker
    tracker = TokenUsageTracker(max_calls=request.get('max_model_calls', 20) if request.get('allow_paid_calls', True) else 0)
    tracker_token = set_tracker(tracker)
    run = Run(run_id, request, tracker=tracker)
    collector = Collector(run)
    searched = False
    try:
        await collector.load_existing()
        if reuse_sources:
            for source in reuse_sources.values():
                collector.pages.add(copy.deepcopy(source))
        collector.pages.reused_count = len(collector.sources)
        collector.update_coverage()
        await run.save()
        coverage = collector.update_coverage()
        if (request.get('fill_missing_only', True) and coverage['inventory_complete']
                and not coverage['missing_configurations'] and not collector.missing_fields()):
            run.data['phase'] = 'finished'
            run.data['results'] = [collector.settle(key, False) for key in collector.configs]
            from services.agent.verbatims import research
            await research(run)
            await run.save('success')
            return
        processed = set(collector.sources)
        coverage = collector.update_coverage()
        # A gap-fill pass works only on the trims and pages already saved: no browsing, straight to web search.
        needs_discovery = ((not coverage['inventory_complete'] or bool(coverage['missing_configurations']))
                           and not request.get('gap_fill'))
        # Phase 0: Multi-pillar source reconnaissance
        if (needs_discovery and request.get('reconnaissance')
                and not request.get('reuse_run_id') and request.get('allow_paid_calls', True)):
            try:
                await run.phase('Phase 0: Multi-pillar source reconnaissance')
                from services.agent import recon
                plan = await recon.build_multi_source_plan(
                    brand=request['brand'],
                    model=request['model'],
                    year=collector.year,
                    official_domains=request.get('official_domains', []),
                    consumer_url=request.get('site_url'),
                    market=request.get('market', 'US')
                )
                run.data['source_plan'] = plan.model_dump()
                await remember_manual(request, collector.year, [u for d in plan.sources for u in (d.final_url, d.url)])
                await recon.ingest_plan(plan, collector)
                coverage = collector.update_coverage()
                await run.save()
            except Exception as recon_exc:
                logger.warning('Run %s: Reconnaissance failed (%s); continuing with browsing', run.id, recon_exc)

        if not request.get('reuse_run_id') and request.get('allow_paid_calls', True):
            # Leave capacity to interpret newly captured evidence, never old pages first.
            total = tracker.max_calls
            # Per-trim spec pages need one column-naming call each plus row and text reading (about 8 calls).
            reserve = min(8, max(3, round(total * 0.35))) if total else 0
            tracker.max_calls = max(0, total - reserve)
            try:
                await collector.find_official_pages()
            finally:
                tracker.max_calls = total
        new_sources = set(collector.sources) - processed
        collector.update_coverage()
        await run.save()  # captured pages survive extraction failures or a budget stop
        if needs_discovery and not new_sources and not request.get('reuse_run_id') and request.get('allow_paid_calls', True):
            run.limit('Discovery captured no new pages; skipped paid re-extraction of existing data.')
        else:
            selected = new_sources if needs_discovery and new_sources else None
            await collector.read_tables(selected)
            await collector.read_official_text(selected)
            if request.get('allow_paid_calls', True) and collector.missing_fields():
                await collector.read_tables(official=False)  # other sites' spec tables fill what the official pages left open
        if collector.discovery_before is not None:
            run.data['discovery'] = {'attempted': True,
                                     'new_configurations': len(collector.configs) - collector.discovery_before,
                                     'budget_exhausted': collector.browsing_budget_exhausted}
        if not collector.configs:
            await collector.read_unofficial_trims()
        if not collector.configs:
            raise RuntimeError('No trims could be identified on the captured official pages.')
        collector.update_coverage()
        await run.save()
        try:
            await collector.read_owners_manual()
        except Exception as exc:  # a missing or unreadable manual loses only the seat mechanics
            logger.warning("Run %s: owner's manual step failed (%s)", run.id, exc)
            run.limit(f"Owner's manual could not be read: {exc}")
        note = ''
        if request.get('web_search', True) and collector.missing_fields():
            if needs_discovery and not new_sources:
                note = 'Discovery incomplete; deferred broad feature search.'
            else:
                note = await collector.web_search()
        searched = request['web_search'] and not note
        if note:
            run.limit(note)
        await run.phase('saving results')
        if request.get('allow_paid_calls', True):
            await asyncio.to_thread(collector.publish, searched)
        coverage = collector.update_coverage()
        if not coverage['inventory_complete'] or coverage['missing_configurations'] or any(coverage['missing_fields'].values()):
            run.limit('Coverage incomplete; see coverage for missing configurations and fields.')
        run.data['phase'] = 'finished'
        from services.agent.verbatims import research
        await research(run)
        await run.save('partial' if run.data['limitations'] else 'success')
        await asyncio.to_thread(collector.prune_history)
    except Exception as exc:
        logger.exception('Run %s stopped', run_id)
        run.data['error'] = f"{run.data['phase']}: {exc}"
        run.data['phase'] = 'stopped'
        if collector.configs and request.get('allow_paid_calls', True):
            try:
                await asyncio.to_thread(collector.publish, searched)
            except Exception:
                logger.exception('Run %s: saving partial results failed', run_id)
        await run.save('partial' if run.data['results'] else 'failed')

    finally:
        from services.llm.tracker import _current_tracker
        _current_tracker.reset(tracker_token)

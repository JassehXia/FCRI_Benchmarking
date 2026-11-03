"""On-demand feature pictures. The LLM gateway, browser, Supabase and storage are faked; nothing leaves the machine."""
import asyncio
import unittest
from unittest.mock import patch

import pymupdf
from fastapi.testclient import TestClient
from PIL import Image

import main
from services.media import finder

FRONT = finder.GROUP_OF['dr_recline']
VEHICLE = ('HONDA', 'CR-V', '2025')


def picture(w=800, h=600):
    return Image.new('RGB', (w, h), 'gray')


def candidate(source_type='official', page_number=None, source='https://www.honda.com/img/seat.jpg'):
    return {'image': picture(), 'text': 'Power seat controls', 'source_url': 'https://www.honda.com/cr-v',
            'image_source': source, 'source_type': source_type, 'page_number': page_number}


def pdf(*pages):
    doc = pymupdf.open()
    for text in pages:
        doc.new_page().insert_text((72, 72), text)
    return pymupdf.open(stream=doc.tobytes(), filetype='pdf')


def run_search(group=FRONT, variant='power', pick_answer=None, cited=None, excluded=(), manual=(None, None), deep=False):
    """search() with pages, downloads, searches, the manual and the picker faked."""
    offered = []
    def fake_pick(candidates, group, variant, vehicle):
        offered.append([c['source_type'] for c in candidates])
        return pick_answer(candidates) if pick_answer else None
    async def fake_manual(*args):
        return manual
    with patch.object(finder, 'page_images', side_effect=lambda urls, terms: ([{'url': 'u', 'page': urls[0]}], urls)), \
         patch.object(finder, 'load_candidates', side_effect=lambda items, kind: [dict(candidate(kind), source_url=i['page']) for i in items[:1]]), \
         patch.object(finder, 'cited_urls', side_effect=lambda q, limit: (cited or (lambda q: []))(q)), \
         patch.object(finder, 'resolve', side_effect=lambda urls: urls), \
         patch.object(finder, 'owners_manual', side_effect=fake_manual), \
         patch.object(finder, 'pick', side_effect=fake_pick), \
         patch.object(finder, 'upload_image', return_value='https://cdn.example/feature.jpg') as upload:
        record = asyncio.run(finder.search(*VEHICLE, 'dr_recline', group, variant, 'EX-L',
                                           ['https://www.honda.com/cr-v/specs'], list(excluded), deep))
    return record, offered, upload


class GroupTests(unittest.TestCase):
    def test_similar_features_share_one_picture_group(self):
        for field in ('dr_recline', 'dr_slide', 'dr_height', 'dr_lumbar', 'as_tilt'):
            self.assertIs(finder.GROUP_OF[field], FRONT, field)
        self.assertIs(finder.GROUP_OF['fr_heat'], finder.GROUP_OF['fr_avs'])
        self.assertIs(finder.GROUP_OF['mid_remote_fold'], finder.GROUP_OF['rr_remote_raise'])

    def test_features_a_photo_cannot_show_have_no_group(self):
        for field in ('msrp', 'dr_wt', 'total_weight', 'positions', 'dr_other', 'fr_haptics', 'mid_walk_in_type'):
            self.assertFalse(finder.has_picture(field), field)

    def test_power_and_manual_seats_get_their_own_picture(self):
        self.assertEqual(finder.variant_of(FRONT, 'dr_recline', 'PWR'), 'power')
        self.assertEqual(finder.variant_of(FRONT, 'dr_recline', 'MAN OPTION'), 'manual')
        self.assertEqual(finder.variant_of(finder.GROUP_OF['fr_heat'], 'fr_heat', 'PWR'), '')  # buttons look the same either way

    def test_material_and_layout_get_one_picture_per_value(self):
        material, layout = finder.GROUP_OF['trim_matl'], finder.GROUP_OF['mid_arrangement']
        self.assertEqual(finder.variant_of(material, 'trim_matl', 'LEATHER OPTION'), 'leather')
        self.assertEqual(finder.variant_of(material, 'trim_matl', 'LEATHER'), 'leather')
        self.assertEqual(finder.variant_of(material, 'trim_matl', 'CLOTH'), 'cloth')
        self.assertEqual(finder.variant_of(material, 'trim_matl', 'SOFTEX/SYNTHETIC SUEDE'), 'softex-synthetic-suede')
        self.assertEqual(finder.variant_of(layout, 'mid_arrangement', 'CAPTAIN OPTION'), 'captain')
        self.assertEqual(finder.variant_of(layout, 'mid_row_removable', 'STD'), '')  # its value is not the look
        self.assertEqual(finder.variant_of(layout, 'mid_row_removable', 'STOW N GO', {'mid_arrangement': 'BENCH'}), 'bench')

    def test_a_cell_that_does_not_say_power_or_manual_takes_it_from_the_trim(self):
        row = {'dr_recline': 'PWR', 'as_recline': 'MAN', 'rr_recline': 'PWR'}
        self.assertEqual(finder.variant_of(FRONT, 'dr_recline', 'MAN (PWR OPTION)'), 'manual')  # the standard seat
        self.assertEqual(finder.variant_of(FRONT, 'dr_lumbar', '4WAY', row), 'power')
        self.assertEqual(finder.variant_of(FRONT, 'as_lumbar', '4WAY', row), 'manual')  # the passenger's own seat first
        self.assertEqual(finder.variant_of(finder.GROUP_OF['rr_recline'], 'rr_recline', 'PWR'), 'power')
        self.assertEqual(finder.variant_of(finder.GROUP_OF['rr_remote_fold'], 'rr_remote_fold', 'MAN'), 'manual')


class HelperTests(unittest.TestCase):
    def test_manual_page_with_many_keywords_beats_rear_seat_page_repeating_one(self):
        front = 'front seat adjustment for power seat. adjust the seat cushion, recline and lumbar. ' * 2
        rear = 'rear seat (3rd row seat): fold the seatback. the seatback ' * 6
        index = 'seat warmer 436 seatback pocket 295 seat belt 327 sun visor 440 usb charger 441 lumbar 290'
        terms, avoid = FRONT.keywords, FRONT.avoid
        self.assertGreater(finder.page_score(front, terms, avoid), finder.page_score(rear, terms, avoid))
        self.assertEqual(finder.page_score(index, terms, avoid), 0)
        self.assertEqual(finder.page_score('fuse name fuse rating 20a 2nd seat warmer front seat', terms), 0)

    def test_manual_seat_trim_gets_the_lever_page_not_the_switch_page(self):
        power = 'front seat adjustment for power seat: switch for recline, slide, lumbar and cushion tilt.'
        manual = 'front seat adjustment for manual seat: lever for recline, slide and cushion height.'
        terms = FRONT.keywords
        def best(variant):
            prefer = finder.SEAT_KIND_WORDS.get(variant, ())
            against = tuple(w for k, ws in finder.SEAT_KIND_WORDS.items() if prefer and k != variant for w in ws)
            return max((power, manual), key=lambda t: finder.page_score(t, terms, (), prefer, against))
        self.assertIs(best('manual'), manual)
        self.assertIs(best('power'), power)

    def test_manual_page_crop_keeps_a_small_diagram_but_a_photo_does_not(self):
        page = picture(1000, 1400)
        self.assertEqual(finder.crop(page, [100, 100, 300, 600], pad=0.06, smallest=0.15).size[1] < 400, True)
        self.assertEqual(finder.crop(page, [100, 100, 300, 600]).size, page.size)

    def test_model_page_keeps_country_and_language_parts(self):
        self.assertEqual(finder.model_page('https://www.kia.com/us/en/carnival-mpv/specs-compare'), 'https://www.kia.com/us/en/carnival-mpv')
        self.assertEqual(finder.model_page('https://www.toyota.com/camry/features/mpg_other_price/1/2'), 'https://www.toyota.com/camry')
        self.assertIsNone(finder.model_page('https://www.toyota.com/camry'))

    def test_site_that_timed_out_is_skipped_without_opening_a_browser(self):
        finder._blocked['www.toyota.com'] = finder.time.monotonic() + 60
        try:
            self.assertTrue(finder.blocked('https://www.toyota.com/sienna/features/'))
            self.assertFalse(finder.blocked('https://www.honda.com/cr-v'))
            self.assertEqual(asyncio.run(finder.page_images(['https://www.toyota.com/sienna'], ())), ([], []))
        finally:
            finder._blocked.clear()

    def test_choose_images_drops_icons_and_small_pictures_and_ranks_by_group(self):
        found = [
            {'url': 'https://www.honda.com/logo.png', 'width': 900, 'height': 900, 'text': ''},
            {'url': 'https://www.honda.com/tiny.jpg', 'width': 100, 'height': 80, 'text': 'lumbar'},
            {'url': 'https://www.honda.com/exterior.jpg', 'width': 1600, 'height': 900, 'text': 'Exterior'},
            {'url': 'https://www.honda.com/seat.jpg', 'width': 800, 'height': 600, 'text': '12-way power seat with lumbar'},
            {'url': 'http://localhost/secret.jpg', 'width': 800, 'height': 600, 'text': 'lumbar'},
        ]
        urls = [i['url'] for i in finder.choose_images(found, FRONT.keywords)]
        self.assertEqual(urls, ['https://www.honda.com/seat.jpg', 'https://www.honda.com/exterior.jpg'])

    def test_crop_uses_box_with_margin_and_ignores_unusable_boxes(self):
        image = picture(1000, 1000)
        self.assertEqual(finder.crop(image, [200, 300, 600, 700]).size, (520, 520))
        self.assertEqual(finder.crop(image, [100, 100, 200, 900]).size, (1000, 1000))  # sliver: keep the whole picture
        self.assertEqual(finder.crop(image, []).size, (1000, 1000))

    def test_model_page_and_manual_pdf_links(self):
        self.assertEqual(finder.model_page('https://www.toyota.com/camry/features/mpg/2555'), 'https://www.toyota.com/camry')
        self.assertIsNone(finder.model_page('https://www.toyota.com/camry'))
        html = ('<a href="/om/OM06152U/omnav/OM06152U.pdf">Navigation</a> <a href="/t3Portal/document/om/OM33C13U/pdf/OM33C13U.pdf">'
                'Manual</a>')
        self.assertEqual(finder.pdf_links(html, 'https://www.toyota.com/owners/'),
                         ['https://www.toyota.com/t3Portal/document/om/OM33C13U/pdf/OM33C13U.pdf',
                          'https://www.toyota.com/om/OM06152U/omnav/OM06152U.pdf'])

    def test_navigation_and_multimedia_manuals_go_last(self):
        urls = ['https://assets.sia.toyota.com/publications/en/omnav-s/OM06152U/pdf/OM06152U.pdf',
                'https://www.toyota.com/owners/manuals', 'https://assets.sia.toyota.com/publications/en/om-s/OM0R193U/pdf/OM0R193U.pdf']
        self.assertEqual(finder.manual_order(urls)[0], urls[2])
        self.assertEqual(finder.manual_order(urls)[-1], urls[0])

    def test_owners_manual_is_told_apart_from_the_navigation_manual(self):
        self.assertTrue(finder.is_owners_manual(pdf(*['\n'.join(['Front seats: adjust the seat and seatback.'] * 10)] * 10)))
        self.assertFalse(finder.is_owners_manual(pdf(*['Navigation system, multimedia and Bluetooth. Seat. '] * 30)))

    def test_redirect_links_are_followed_to_the_real_page(self):
        class Res:
            url = 'https://pressroom.toyota.com/2026-camry'
            async def __aenter__(self): return self
            async def __aexit__(self, *a): return False
        with patch('httpx.AsyncClient.stream', return_value=Res()):
            urls = asyncio.run(finder.resolve(['https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc',
                                               'https://www.toyota.com/camry']))
        self.assertEqual(urls, ['https://pressroom.toyota.com/2026-camry', 'https://www.toyota.com/camry'])

    def test_manual_pages_keeps_pages_about_the_group(self):
        doc = pdf('Fuel and refueling', 'Front seats: adjust the seatback recline with the lever on the seat side.')
        pages = finder.manual_pages(doc, FRONT.keywords, 'https://owners.honda.com/m.pdf')
        self.assertEqual([p['page_number'] for p in pages], [2])
        self.assertEqual(pages[0]['image_source'], 'https://owners.honda.com/m.pdf#page=2')


class PickTests(unittest.TestCase):
    def fake_gateway(self, content, finish='stop'):
        from unittest.mock import MagicMock
        response = MagicMock()
        response.choices = [MagicMock(finish_reason=finish, message=MagicMock(content=content))]
        response.usage = MagicMock(prompt_tokens=100, completion_tokens=50)
        client = MagicMock()
        client.chat.completions.create.return_value = response
        return client

    def test_cut_off_answer_counts_as_no_pick_instead_of_failing(self):
        client = self.fake_gateway('{"image": 1, "box": [486, 10, 900, 600], "shows": ["dr_recline", "dr', finish='length')
        with patch.object(finder, 'OpenAI', return_value=client), patch.object(finder, 'settings', return_value={}):
            self.assertIsNone(finder.pick([candidate()], FRONT, 'power', '2025 Honda CR-V'))

    def test_gemini_is_asked_for_low_effort_and_room_to_answer(self):
        client = self.fake_gateway('{"image": 1, "box": [], "shows": ["dr_recline", "msrp"], "caption": "Seat switch"}')
        with patch.object(finder, 'OpenAI', return_value=client), patch.object(finder, 'settings', return_value={}):
            chosen, answer = finder.pick([candidate()], FRONT, 'power', '2025 Honda CR-V')
        kwargs = client.chat.completions.create.call_args.kwargs
        self.assertEqual(kwargs['reasoning_effort'], 'low')
        self.assertGreaterEqual(kwargs['max_completion_tokens'], 2000)
        shows = kwargs['response_format']['json_schema']['schema']['properties']['shows']
        self.assertEqual(shows['items']['enum'], list(FRONT.members))  # no free-form lists to loop on
        self.assertEqual(answer.shows, ['dr_recline'])  # keys outside the group are dropped


class ManualCacheTests(unittest.TestCase):
    def run_manual(self, known, deep=False, cited=()):
        searches = []
        def fake_cited(q, limit):
            searches.append(q)
            return list(cited)
        log = {}
        with patch.object(finder, 'known_manual', return_value=known), \
             patch.object(finder, 'cited_urls', side_effect=fake_cited), \
             patch.object(finder, 'resolve', side_effect=lambda u: u), \
             patch.object(finder, 'download', side_effect=Exception('no network in tests')):
            finder._manuals.clear()
            result = asyncio.run(finder.owners_manual(('TOYOTA', 'GRAND HIGHLANDER', '2026'), '2026 Toyota Grand Highlander',
                                                      'toyota.com', log, deep))
        return result, searches, log

    def test_a_car_whose_manual_was_not_found_is_not_searched_again(self):
        result, searches, log = self.run_manual((None, True))
        self.assertEqual(result, (None, None))
        self.assertEqual(searches, [])
        self.assertIn('skipped', log)

    def test_a_deeper_search_tries_the_manual_again(self):
        _, searches, _ = self.run_manual((None, True), deep=True)
        self.assertEqual(len(searches), 1)

    def test_marketplace_listings_are_not_treated_as_manuals(self):
        cited = ['https://poshmark.com/listing/2026-TOYOTA-GRAND-HIGHLANDER-Owners-Manual', 'https://www.ebay.ca/b/Repair-Manuals',
                 'https://www.toyota.com/owners/manuals/om0e154u.pdf']
        _, _, log = self.run_manual((None, False), cited=cited)
        self.assertEqual(log['search_results'], cited[2:])

    def test_a_manual_link_saved_by_the_scraper_is_used_without_a_web_search(self):
        async def fake_first(queue, log):
            return (queue[0], 'doc') if queue == ['https://www.toyota.com/owners/om0e154u.pdf'] else (None, None)
        with patch.object(finder, 'first_owners_manual', side_effect=fake_first):
            result, searches, _ = self.run_manual(('https://www.toyota.com/owners/om0e154u.pdf', False))
        self.assertEqual(result, ('https://www.toyota.com/owners/om0e154u.pdf', 'doc'))
        self.assertEqual(searches, [])

    def test_a_saved_link_that_is_not_an_owners_manual_falls_back_to_the_search(self):
        result, searches, log = self.run_manual(('https://www.toyota.com/owners/om0e154u.pdf', False))
        self.assertEqual(len(searches), 1)
        self.assertEqual(log['manual_rejected'], ['https://www.toyota.com/owners/om0e154u.pdf'])

    def test_scraper_keeps_only_owners_manual_pdfs(self):
        urls = ['https://www.toyota.com/camry/features', 'https://assets.sia.toyota.com/publications/en/om-s/OM0R063U/pdf/OM0R063U.pdf',
                'https://assets.sia.toyota.com/publications/en/omnav-s/OM0E285U/pdf/OM0E285U.pdf',
                'https://www.toyota.com/content/dam/2026-camry-order-guide.pdf', 'https://www.ebay.com/itm/owners-manual.pdf']
        self.assertEqual(finder.manual_links(urls), [urls[1]])
        with patch.object(finder, 'known_manual', return_value=(None, False)), patch.object(finder, 'save', side_effect=lambda r: r) as save:
            finder.remember_manual('toyota', 'camry', 2026, urls)
        row = save.call_args.args[0]
        self.assertEqual((row['maker'], row['field'], row['my'], row['searched']['manual_url']), ('TOYOTA', 'owners_manual', '2026', urls[1]))
        self.assertNotIn('picture_group', row)  # never shown as a picture


class SearchTests(unittest.TestCase):
    def test_found_picture_is_cropped_uploaded_and_says_what_it_shows(self):
        answer = lambda cands: (cands[0], finder.Pick(image=1, box=[100, 100, 900, 900], shows=['dr_recline', 'dr_slide'],
                                                     caption='Power seat switch'))
        record, _, upload = run_search(pick_answer=answer)
        self.assertEqual(record['status'], 'found')
        self.assertEqual(record['picture_group'], 'front_controls')
        self.assertEqual(record['variant'], 'power')
        self.assertEqual(record['shows'], ['dr_recline', 'dr_slide'])
        self.assertEqual(record['source_url'], 'https://www.honda.com/cr-v')  # the model page is opened first
        self.assertTrue(upload.call_args.args[1].startswith('feature-media/honda-cr-v-2025/front_controls-power-'))

    def test_deeper_search_puts_newsroom_and_other_sites_in_one_pick(self):
        cited = ['https://hondanews.com/en-US/releases/cr-v', 'https://www.caranddriver.com/honda/cr-v/interior',
                 'https://www.reddit.com/r/crv/x']
        answer = lambda cands: (cands[-1], finder.Pick(image=len(cands), caption='Seat switch close-up')) if len(cands) > 1 else None
        record, offered, _ = run_search(pick_answer=answer, cited=lambda q: cited if 'close-up' in q else [], deep=True)
        self.assertEqual(offered[-1], ['press', 'web'])
        self.assertEqual(record['source_type'], 'web')
        step = record['searched'][-1]
        self.assertEqual(step['press_pages'], cited[:1])
        self.assertEqual(step['web_pages'], cited[1:2])  # reddit is skipped

    def test_first_click_never_searches_the_web_except_for_the_manual(self):
        def steps(group, deep):
            seen = []
            async def fake_manual(*args):
                seen.append('manual')
                return None, None
            def fake_cited(q, limit):
                seen.append('web')
                return []
            with patch.object(finder, 'owners_manual', side_effect=fake_manual), \
                 patch.object(finder, 'cited_urls', side_effect=fake_cited), \
                 patch.object(finder, 'resolve', side_effect=lambda u: u), \
                 patch.object(finder, 'page_images', side_effect=lambda urls, terms: ([], urls)):
                asyncio.run(finder.search(*VEHICLE, group.members[0], group, '', '', ['https://www.honda.com/cr-v/specs'], [], deep))
            return seen
        material = finder.GROUP_OF['trim_matl']
        self.assertEqual(steps(FRONT, deep=False), ['manual'])
        self.assertEqual(steps(FRONT, deep=True), ['manual', 'web'])
        self.assertEqual(steps(material, deep=False), [])
        self.assertEqual(steps(material, deep=True), ['web', 'manual'])

    def test_manual_pages_are_offered_when_the_web_has_nothing(self):
        doc = pdf('Front seats: power seat switch. Slide, recline, height and lumbar.')
        answer = lambda cands: (cands[0], finder.Pick(image=1, caption='Power seat diagram')) if cands[0]['page_number'] else None
        record, offered, _ = run_search(pick_answer=answer, manual=('https://owners.honda.com/om.pdf', doc))
        self.assertEqual(offered[-1], ['manual'])
        self.assertEqual(record['source_type'], 'manual')
        self.assertEqual(record['page_number'], 1)
        self.assertEqual(record['manual_url'], 'https://owners.honda.com/om.pdf')

    def test_nothing_found_is_remembered_as_not_found(self):
        record, _, upload = run_search()
        self.assertEqual(record['status'], 'not_found')
        self.assertEqual([s['source'] for s in record['searched']], ['official', 'manual'])
        upload.assert_not_called()

    def test_excluded_pictures_are_not_shown_to_the_picker(self):
        _, offered, _ = run_search(excluded=['https://www.honda.com/img/seat.jpg'])
        self.assertEqual(offered, [])

class FindTests(unittest.TestCase):
    def test_saved_group_picture_is_returned_without_searching(self):
        saved = {'status': 'found', 'image_url': 'https://cdn.example/x.jpg'}
        with patch.object(finder, 'cached', return_value=saved) as cached, patch.object(finder, 'search') as search:
            self.assertEqual(asyncio.run(finder.find('Honda', 'CR-V', 2025, 'dr_slide', 'PWR')), saved)
        cached.assert_called_once_with('Honda', 'CR-V', 2025, 'front_controls', 'power')
        search.assert_not_called()

    def test_wrong_picture_search_never_offers_it_again(self):
        previous = {'status': 'found', 'searched': {'chosen': 'https://www.honda.com/img/door.jpg', 'excluded': ['https://x/old.jpg']}}
        seen = {}
        async def fake_search(*args):
            seen['excluded'], seen['deep'] = args[-2], args[-1]
            return {'status': 'found', 'chosen': 'https://www.honda.com/img/seat.jpg', 'manual_url': 'https://m.pdf', 'searched': []}
        with patch.object(finder, 'cached', return_value=previous), patch.object(finder, 'search', side_effect=fake_search), \
             patch.object(finder, 'save', side_effect=lambda r: r):
            record = asyncio.run(finder.find('Honda', 'CR-V', '2025', 'dr_recline', 'PWR', retry=True))
        self.assertEqual(seen['excluded'], ['https://x/old.jpg', 'https://www.honda.com/img/door.jpg'])
        self.assertTrue(seen['deep'])  # asking again searches other sites too
        self.assertEqual(record['searched']['chosen'], 'https://www.honda.com/img/seat.jpg')
        self.assertEqual(record['searched']['manual_url'], 'https://m.pdf')
        self.assertIn('cost', record['searched'])
        self.assertNotIn('chosen', record)


class RouterTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(main.app)

    def test_features_without_pictures_say_so_without_a_lookup(self):
        with patch.object(finder, 'cached') as cached:
            res = self.client.get('/api/media', params={'maker': 'Honda', 'model': 'CR-V', 'my': '2025', 'field': 'dr_wt'})
        self.assertEqual(res.json(), {'media': None, 'group': None})
        cached.assert_not_called()
        res = self.client.post('/api/media/find', json={'maker': 'Honda', 'model': 'CR-V', 'my': '2025', 'field': 'msrp'})
        self.assertEqual(res.status_code, 400)

    def test_lookup_returns_the_group(self):
        with patch.object(finder, 'cached', return_value=None):
            res = self.client.get('/api/media', params={'maker': 'Honda', 'model': 'CR-V', 'my': '2025', 'field': 'dr_slide'})
        self.assertEqual(res.json()['group']['key'], 'front_controls')
        self.assertIn('dr_recline', res.json()['group']['members'])

    def test_find_passes_the_cell_value(self):
        async def fake_find(*args):
            return {'status': 'found', 'image_url': 'https://cdn.example/x.jpg'}
        with patch('routers.media.finder.find', side_effect=fake_find) as find:
            res = self.client.post('/api/media/find', json={'maker': 'Honda', 'model': 'CR-V', 'my': '2025', 'field': 'dr_lumbar',
                                                            'value': 'PWR', 'source_urls': ['https://www.honda.com/cr-v']})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(find.call_args.args[4], 'PWR')
        self.assertEqual(find.call_args.args[6], ['https://www.honda.com/cr-v'])

    def test_missing_table_or_columns_say_how_to_fix_it(self):
        with patch.object(finder, 'cached', side_effect=Exception('column feature_media.picture_group does not exist')):
            res = self.client.get('/api/media', params={'maker': 'Honda', 'model': 'CR-V', 'my': '2025', 'field': 'dr_lumbar'})
        self.assertEqual(res.status_code, 503)
        self.assertIn('feature_media.sql', res.json()['detail'])


if __name__ == '__main__':
    unittest.main()

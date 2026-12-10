# Feature pictures

Pictures of seat features, shown in the citation popup of the Raw Data Explorer. Nothing is searched until someone
clicks **📷 Find image**. A found picture is saved and shows instantly next time.

- Backend: `services/media/finder.py` (search), `routers/media.py` (API)
- Frontend: `Frontend/Search_Dashboard/src/FeatureImage.tsx`
- Storage: table `feature_media` (run `migrations/feature_media.sql` once); pictures in S3 on AWS
  (`MEDIA_BUCKET`, served under `/media/`), else the Supabase bucket `vehicle-media`
- Tests: `python -m unittest tests.test_feature_media` (offline, no LLM calls)

## When the button shows

- Only for features the trim **has** (Standard or Option), never for NA, ERR or not found.
- Only for features a photo can show. Prices, weights, seat counts, free-text notes, walk-in type and haptics are in
  no group, so they get no button.

## Picture groups

Similar features share one picture. For example, one photo of the seat switches shows recline, slide, height and
lumbar together. A picture found for one feature covers the **whole group** and **every trim** of that car.

| Group | Features in it | Kind |
|---|---|---|
| Front seat controls | driver / passenger recline, slide, height, tilt, lumbar, cushion extension, bolster | control, power vs manual |
| Seat memory buttons | driver / passenger memory, memory position count | control |
| Front heated / ventilated seat buttons | `fr_heat`, `fr_avs` | control |
| Front seat massage | driver / passenger massage | control |
| 2nd row seat controls | `mid_recline`, `mid_slide`, `mid_f_d`, `mid_walk_in` | control, power vs manual |
| 3rd row seat controls | `rr_recline` | control |
| Remote fold / raise buttons | 2nd / 3rd row remote fold and raise | control |
| Rear heated / ventilated seat buttons | `mid_heat`, `mid_avs`, `rr_heat`, `rr_avs` | control |
| Seat layout | 2nd / 3rd row arrangement, removable seats | look |
| Premium rear seats | ottoman, zero-gravity, rear massage | look |
| Seat material | `trim_matl` | look |
| Rear entertainment | `fr_res` | look |
| Headrest speakers | `fr_hr_speaker` | look |

- **Control** groups show a button, lever or switch, so they are best seen in an owner's manual diagram.
- **Look** groups show the seats themselves (material, layout), so they are best seen in a photo.
- **Power vs manual:** power and manual controls look different, so each has its own picture. This applies to front,
  2nd row and 3rd row seat controls, and to remote fold. The standard value decides: "MAN (PWR OPTION)" is manual.
  A cell that doesn't say, like lumbar "4WAY", takes it from the trim's row, its own seat first.
- **One picture per value:** seat material and 2nd row layout differ by trim, so each value gets its own picture:
  cloth, leather and Softex; captain's chairs and bench. "LEATHER" and "LEATHER OPTION" share one picture.

To add or change a group, edit `GROUPS` in `services/media/finder.py`.

## How the search works

**First click.** These steps are tried in order, stopping at the first picture found:

| Kind | Step 1 | Step 2 |
|---|---|---|
| Control groups | Official site | Owner's manual |
| Look groups | Official site | (none) |

**Search again / ✕ Wrong picture** (deeper search). A rejected picture is never offered again.

| Kind | Step 1 | Step 2 | Step 3 |
|---|---|---|---|
| Control groups | Official site | Owner's manual | Other websites + newsroom |
| Look groups | Official site | Other websites + newsroom | Owner's manual |

### Each step

1. **Official site.** This step opens the page the trim's data came from, plus the model's main page. A headless
   browser scrolls the page and clicks the Interior tab, then collects the pictures.
2. **Owner's manual.** This step uses the manual link saved while the car was scraped, if there is one. The scraper's
   source search (Phase 0) also asks for the owner's manual PDF and saves only its link, at no extra cost. Without a
   saved link, it finds the PDF with one web search **per car**, then reuses it for every group.
   - A saved link that turns out not to be a full owner's manual is dropped, and a search runs instead.
   - Navigation, multimedia, quick-start, warranty and brochure PDFs are rejected. A real owner's manual has many
     "seat" mentions.
   - Marketplace listings (eBay, Poshmark, Amazon and similar) are skipped.
   - A failed manual search is remembered and only retried on a deeper search.
   - Pages with the group's keywords are turned into pictures. The source link opens the PDF at that page
     (`#page=N`).
3. **Other websites + newsroom.** This step runs one web search (on AWS; elsewhere the sites' sitemaps) for close-up photos: the automaker's newsroom,
   reviews and photo galleries. Reddit, YouTube and social media are skipped.

### Choosing the picture

Up to 12 candidate pictures go to the vision model (`LLM_VISION_MODEL`: Amazon Nova 2 Lite on AWS,
`gemini-3-flash-preview` on the gateway). It:

- picks the best one, or none if nothing clearly shows the feature;
- gives a crop box, which is used only if it isn't too small;
- writes a short caption;
- lists which group features are visible ("Shows: …").

The cropped picture is saved to S3 (AWS) or the `vehicle-media` bucket. Its source, page number and caption are saved to
`feature_media`.

## Cost

| Call | Cost |
|---|---|
| Web search on AWS (AgentCore Web Search: model page, manual, other websites) | $0.007 each |
| Picture pick (one vision call) | about $0.001–0.005 |

- A car's first picture costs about a cent, including the manual search.
- Every other group for that car costs about $0.003.
- A saved picture costs nothing.
- Long searches can outlast CloudFront's 60-second limit on AWS. The picture is still found and saved, and
  shows on the next click.

## Save to slides

**+ Save to slides** adds the picture to the Slides panel. The caption names the car, trim and group, for example
"2025 Toyota RAV4 XLE · Front seat controls — …", and the slide notes keep the source link.

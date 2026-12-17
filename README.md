# BC Mapping

A local Colorado and Oregon mountain planning app with Google Satellite 3D and regional forecasts,
public trails and ski runs, land ownership, snow and weather layers, and a
natural-language route builder. Python 3.9+ is the only runtime dependency.

## Vercel deployment

The private GitHub repository deploys to the `bc-avalanche-map` Vercel project.
Vercel serves `static/` directly and routes the existing `/api/*` endpoints to
Python functions. County layers run in a separate function to fit the dataset
within Vercel's function and scratch-space limits.

Set the same nonempty variables from `secrets.env` in Vercel for Production and
Preview. Google Maps, Gemini, and OpenAI credentials are configured in the project;
the Google browser key is intentionally returned by `/api/config`, while AI keys
remain server-only. Allow the deployed hostname in Google Cloud website
restrictions and enable the APIs listed below. NOAA and Sentinel Hub require
their optional credentials before those endpoints can work.

`deployment-data/` and `static/datasets/` contain compressed, checksummed
snapshots of the imported Colorado trails, county layers, and saved place reports.
The public source datasets and public place-report snapshot are served by the
CDN and streamed into their function when first needed. Up to three archive parts
are restored in parallel and verified before use; large datasets are excluded
from function bundles.
Each part fits GitHub's
file limit. After refreshing those local datasets, run
`python3 scripts/deployment_assets.py pack`, commit the updated parts and
manifests, and push. Every Vercel build verifies their integrity. Real secrets,
the local forecast archive, and disposable source caches stay out of Git and
deployments.

At cold start, each function restores only its datasets into `/tmp`. Forecast
history, new report writes, and fetch caches are per-instance temporary state;
they reset when the instance is replaced and are not shared across instances.
The committed report snapshot remains available after every restart. This
deployment does not run the local background refresh or bulk research worker;
forecasts and individual place research are fetched on demand. A shared durable
database is required to retain new writes across deployments.

Production API functions unpack datasets only when their endpoints need them.
Config, forecasts, and AI intent calls do not unpack map databases. The county
status endpoint reads bundled metadata without downloading the county archive.
Successful imported-geometry GETs can be cached by Vercel for one day; forecasts
have a 30-second edge TTL with no stale-serving window. AI POSTs, configuration,
report state, and errors remain uncached. The map requests lightweight display
geometry and retrieves the exact original record before selecting or planning a
trail; route-network geometry remains unchanged.

To verify both AI providers with Vercel's actual production secrets, deploy once
with `vercel deploy --prod --build-env CHECK_AI_CONNECTIONS=1`. Build logs contain
redacted `AI_CONNECTION_CHECK` results, including actionable billing/access
failures. Normal builds make no provider requests. `/api/config` lists which
providers and models are configured without exposing their server keys.

## Run locally

```sh
cp secrets.env.example secrets.env  # only on first setup; keep existing keys
python3 server.py
```

Open http://localhost:8000. The server binds to localhost. Do not commit
`secrets.env`, `history.db`, or the generated `data/` cache.

Set these fields in the local, gitignored `secrets.env`:

```dotenv
GOOGLE_MAPS_API_KEY=your-restricted-browser-key
GEMINI_API_KEY=your-private-ai-studio-key
GEMINI_MODEL=gemini-4-hydrogen
```

Enable Maps JavaScript API, Weather API, Geocoding API, Places API (New), and billing for the Google browser key. Restrict that
key by API and allowed websites, including your localhost address. Browser map
keys are public by design. Create a separate Gemini server key at
https://aistudio.google.com/apikey. The Gemini key never goes to the browser.
Recognized map commands run locally. Complex planning requests send the prompt,
planning region, activity and relevant place/stop names to the configured provider.
The map does not attach GPS coordinates, the viewport, link tokens or a saved library.
Anything you type into the prompt is part of the request.

Secrets are read for each request. Saving a new key takes effect without a
restart. `/api/config` reports the selected AI provider and whether its key is
configured; this is not an account quota check. Gemini takes precedence when
configured. `OPENAI_API_KEY` and `OPENAI_MODEL` remain optional alternatives when
no Gemini key is present. Provider errors are specific; no automatic provider
retry or duplicate billing occurs. Manual waypoints work without an AI key.

Optional `NOAA_TOKEN` enables historical wind/cloud data. Optional Sentinel Hub
settings remain supported by the backend satellite endpoint, but Google satellite
is the sole visible basemap. NASA, USGS Topo and the alternate map renderer have
been removed from the UI. All forecast, peak, recreation and station data remain.

## Explore and navigate

- Layers is the first sidebar section. Danger colors toggles both regional
  forecast tint and derived avalanche slope colors. Slope-angle shading has its
  own switch. BLM public and private-or-unknown boundaries, snow, weather, runs,
  lifts, trails, parking, trailheads and area pins have separate controls.
- Google display modes are satellite with labels and satellite without labels.
  Maximum detail is the default. Faster/lower-memory mode also generalizes terrain
  display to 2×2 source-pixel blocks using the highest category in each block.
- Drag to move; wheel or pinch to zoom. Shift-drag or middle-drag rotates and
  tilts; Shift-wheel tilts. The Look around controls and Shift-arrows provide
  precise camera adjustment. The compass follows heading live and resets north.
  Zoom extends to the globe. Camera state stays in this browser.
- Matching icon rails frame floating glass widgets. Details, Weather, Controls
  and widget settings share one inspector. Selecting another feature replaces the
  current inspector content. The right rail keeps compass, 2D/3D, avalanche color
  toggle and zoom directly accessible; secondary tools stay in Controls.
- Blank map clicks select weather coordinates without opening a forecast card.
  Open Weather explicitly in the inspector. Dragging the map retains selection.
  Hide the inspector to keep the highlighted trail; click blank map space or press
  Escape to clear it. Escape dismisses an open dropdown before the inspector.
- Floating widgets use the same spacing and type scale. Drag the grip to reposition
  a widget; positions snap to an 8 px grid and stay inside the viewport. Widget
  settings resets positions. F toggles a clean map; Escape restores the controls.
  Close buttons stay separate from drag handles. On narrow screens, the workspace
  becomes a bottom sheet. The inspector sits above its collapsed state; the right
  rail returns when the inspector is hidden, keeping close buttons unobstructed.
- Search includes quick actions to create a route, add a waypoint and save a pin.
  Saved places stay in this browser. Cmd/Ctrl-K opens search.
- Select weather history in the map toolbar, then choose a position on Google.
- Discover lists Colorado and Oregon areas with attributed photo previews for nine locations. Breckenridge starter data includes 1,381
  community-mapped features. Load details fetches the current area. Official
  Breckenridge and Copper trail-map pages are linked from their area details.

## Place mini reports

Selecting a named area, peak, trail, parking point, Google POI or public-agency
route starts an on-demand mini report inside the existing dark Details widget.
A short source-linked overview appears first; expand activities, access notes,
photos and sources for more information. Header/close and place actions remain
fixed while the middle scrolls. No separate report modal opens. Unnamed points
keep their existing map details. Research does not change marker coordinates or
source geometry.

On Vercel production, the planning and source-summary services use Google Gemini
2.5 Flash-Lite via [AI Gateway](https://vercel.com/docs/ai-gateway/authentication-and-byok).
The app uses the Vercel project OIDC token for the current request. Gateway
credits and limits are separate from AI Studio billing. Other environments
retain direct provider selection. Do not log request tokens or expose them in
client configuration. The model receives place information and source excerpts.
The app checks returned evidence against the supplied documents and builds
citations from the source URLs. Review the original agency or operator page
for current access details.

Reports show when research ran, and successful results stay in a bounded,
one-hour server memory cache. Concurrent requests for the same place share one
search; at most two distinct searches run together, with six new searches per
minute. Switching inspector tabs reuses the existing report. This is general place
research, not a live operational-status, road-closure or avalanche feed.

Photos come from Google Places in the browser, with photographer attribution.
Both name tokens and location must match (within 800 m for points/trails or
3 km for areas/resorts); an ambiguous result is omitted. Places API (New) and
permitted field access must be enabled on your Google browser key. The report
shows the matched Google place name and links to its website and Maps record
when available. Photos are never generated or stored in the research cache.

If Google photos are unavailable, the server looks for nearby Wikipedia articles
with matching name tokens and coordinates, then requests their Commons image
metadata. It displays only supported image formats with an explicit CC BY,
CC BY-SA, CC0 or public-domain license, author/source attribution and a license
link. The report labels Wikimedia images separately and notes the display crop.
Unmatched places and images without usable license metadata are omitted.
Wikimedia photo metadata is cached in server memory for 24 hours (128 places).

## Ownership performance

Public boundaries, private-or-unknown boundaries, and BLM land fill are independent
switches. BLM fill has its own color and opacity. The map key explains these colors.
Mountain peak badges can also be hidden in Map display.

Ownership requests use the same-origin `/api/ownership` gateway, with an allowlisted
BLM service, validated regional envelope, and a bounded cache. The client reuses
unchanged views, limits active-plan requests to two, and processes polygons in a
worker. Only clipped local geometry reaches native Google objects; original boundary
linework is clipped separately so the viewport edge never appears as a land boundary.
Holes remain holes. The renderer reuses unchanged objects and yields between batches.
Offscreen recreation routes are culled. Detailed ownership has a disclosed display
budget; zoom closer if the map reports limited coverage.

In one tested BLM view near Little Glass Butte, Oregon, source geometry contained
98,720 vertices; local fill geometry contained 41 vertices in two polygons. The first
local gateway response took 1.36 seconds, cached responses about 68 milliseconds.
These are scoped source/geometry measurements, not a device FPS or zero-latency claim.
Network and Google terrain downloads still take time. Ownership is generalized and
does not establish legal parcel boundaries, road access, or travel permission.

## Public contour detail and loading

Public routes and USGS contours share a viewport-dependent display budget. A worker
clips and simplifies display paths while source route geometry stays available for
inspection and planning. Index contours are stronger than minor lines; elevation
labels show the actual source value and ft/m units, with up to 12 labels on narrow
views and 24 on larger views. Coarser views request index contours only. Detail caps
are disclosed and zooming closer requests a finer source level.

The loading indicator reports actual source fetch, preparation and draw jobs. Source
failures remain available in Layer status. In one real cached USGS view, 509 features
contained 772 path parts and 67,185 vertices; the new display plan used 99 paths and
2,569 vertices. A live Hoodoo draw yielded between native batches with a measured
maximum of 2.4 ms for that view. These are scoped measurements, not a global FPS claim.

Public-data caches use unique atomic temporary files and tolerate deleted/corrupt
entries. A cache-write failure does not discard valid live source data. API errors
never return local cache paths. Public agencies can still return incomplete or
unavailable coverage; the app does not interpret missing data as safe or accessible.

## Activities, destinations and shared maps

In Layers, open the activity selector and choose Explore, Backcountry, OHV,
Hike & Camp, Mountain Bike, Climb, Water or History. Quick shows the relevant
switches. The full catalog and Quick control the same inputs. Each activity
remembers its own settings in this browser. The legend prioritizes that activity's
symbols, while On map follows rendered objects. The routing activity remains
independent once a draft has stops.

Search remembers the six most recent queries used to select a result and up to
20 recently viewed places. Focus an empty field to reopen them. Clear history
preserves saved destinations and routes. Discover photos load on demand from
Wikimedia Commons. Source, author and license are in `static/data/area-previews.json`.

Open Saved → Shared maps to name a board or return to one of the last 12 boards
on this browser. Add a destination from your saved points or the current map center
and optionally leave a note. Copy invite link gives anyone with the link edit access
to the board, including removal of other people's pins. Display names are unverified.
Leaving stops synchronization. A recent board link remains on this browser.
The board supports 100 pins and polls every seven seconds while visible.
Personal libraries, routes, search history and camera movement stay separate.

The server stores a hash of the random edit key. The key travels in the link
fragment and same-origin POST body. Use HTTPS on a shared host. A local server
persists boards in `data/shared-maps.sqlite3`. A localhost invite works only on
that machine. Production uses a private Vercel Blob store connected through
`BLOB_READ_WRITE_TOKEN`. Reads bypass the delivery cache and edits require the
current ETag. A conflicting edit reloads the board before merging the pin change.
Keep this store private and separate from preview deployments. The optional
`UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` pair takes precedence
when configured. Switching stores does not migrate boards. Missing storage disables
sharing. For a public deployment, rate-limit board creation at the hosting edge.
Boards have no user accounts, link revocation or automatic expiration.

### Reference layers

- Refresh the Colorado and Oregon directory with `python3 scripts/import_dispersed.py`.
  The [Forest Service activities layer](https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_RecreationAreaActivities_01/MapServer/0)
  lists dispersed camping by recreation area. The 122 points indicate records to
  research. They don't establish exact campsites, permitted boundaries or current access.
- History → Browse historical records searches by year, name or topic.
  `python3 scripts/import_history.py` requires PyMuPDF for the offline import.
  It extracts 1,110 georeferenced rows from the alphabetical table in the
  [DOE historical archive](https://www.govinfo.gov/content/pkg/GOVPUB-E11-PURL-gpo82304/pdf/GOVPUB-E11-PURL-gpo82304.pdf).
  Missing coordinates and rows marked zero yield are omitted. Dates use GMT.
  Rounded coordinates may coincide and record counts differ from unique locations.
  The same file includes two manually sourced regional flight-history references
  from [NPS](https://www.nps.gov/articles/white-sands-v2-launching-site.htm)
  and [NASA](https://www.nasa.gov/history/75-years-ago-first-launch-of-a-two-stage-rocket/)
  and a county-level [New Mexico DOJ announcement](https://nmdoj.gov/press-release/statement-from-the-new-mexico-department-of-justice-regarding-zorro-ranch/).
  These are historical references only. The archive loads on first use.

## Route builder and limits

Ask for a hike near a town, describe a start and destination, or select waypoints
manually. Gemini interprets place names; Google geocoding, with a public named-town
fallback, locates the area. Public trails load before local graph routing. The
progress display follows these real stages. Hike discovery offers mapped out-and-back
options and identifies whether a parking/access point is mapped. Explicit routes
resolve grounded public endpoints. AI never supplies trail geometry or a safety
assessment. The planner checks connections before replacing the draft. Choose
among up to three named out-and-back previews with mapped distances and access
offsets. The browser worker checks each explicit leg using one shared graph.
Try “Find a hike under 3 miles near Breckenridge”, “Reverse my route”, “Make it
an out and back” or “Find dispersed camping near Bend”. Undo and redo restore
stop edits. Rebuild to refresh the route after an edit.

Selecting a trail isolates its source geometry in cyan. Plan this trail uses that
mapped section directly. Building a route dims other trails and animates the route
line. The elevation graph supports pointer and keyboard inspection linked to the map.
Google, Apple Maps and Waze links open driving directions. Matched Google Places
photos/reviews are optional, attributed and never generated; access errors are
shown without blocking route creation.

The local graph follows mapped source geometry and shared OSM node IDs. It rejects
private access, activity-ineligible paths, disconnected paths and endpoints more than 100 m
from the eligible network. It does not join crossing lines without a shared node.
Use the sourced ski-line selector to add a descent. Unconnected leg gaps are
reported and omitted from the geometry. Export GPX preserves separate legs.

Apple/Google Maps links provide driving directions to the mapped start. They do
not provide verified backcountry turn-by-turn directions or current parking access.

Regional hazard intersections use exact polygon boundaries and holes. Outside
coverage stays unknown. CAIC ratings describe regions, not individual slopes or
route safety. Source polygons may overlap. Derived slope colors retain the
original app's aspect/elevation heuristic; they are not a CAIC slope-level product.
Unshaded terrain is not evidence of safety. Public paths are not proof of winter
passability, legal access, or open resort runs.

Elevation estimates use Mapzen/AWS Terrarium tiles, sampled about every 80 m with
bilinear interpolation and a bounded sample count. Slope displays adapt their grid
to view extent, up to tile zoom 14. The displayed grid size is shown in Layers.
These are terrain estimates, not LiDAR-resolution surveys. Satellite appearance
is not a live snow-condition feed.

## Live weather

A map click, searched location, source feature or toolbar lookup selects coordinates
and places a native 3D weather marker. Five Google Weather REST requests run in
parallel: current conditions, 24 future hourly periods, up to 10 daily periods, public
alerts, and the previous 24 hourly records. Fresh weather batches are deduplicated and cached for five minutes across at most
24 selected locations/unit combinations; Refresh bypasses this cache. The initial
outlook shows three days, with the remaining periods available under Next days.
The HUD includes cloud cover, feels-like temperature, wind, humidity,
precipitation probability/type, liquid QPF, snow accumulation and ice thickness
where reported. Missing values remain unknown. Imperial/Metric units are independent of the app’s charcoal widget theme. Superseded requests cancel and partial failures
remain visible. Weather API must be enabled and permitted by the configured key.

## Sources and provenance

| Layer | Source | Coverage and refresh |
| --- | --- | --- |
| Satellite 3D | Google Maps JavaScript Maps3D | Google coverage/terms; streamed by Google |
| Forecast zones/problems | CAIC via api.avalanche.org | Colorado; server refresh every 30 minutes; dated SQLite history |
| Peaks | Bundled OpenStreetMap data | Original Colorado data and 3,834 named Oregon peaks/volcanoes; unknown elevations stay unknown |
| Parking/trails/tours/runs/lifts | OpenStreetMap Overpass, ODbL | Geometry, source IDs/node IDs and source links retained; incomplete community coverage; 7-day cache |
| Area directory | OpenStreetMap/public place locators | 60 Colorado and 21 Oregon locators, including the 12 ski areas listed by Travel Oregon; operating status is not implied |
| Ownership boundaries | BLM Surface Management Agency | Viewport queries; private class is **Private or Unknown**; general classifications, not a parcel survey |
| Snow depth | USDA/NRCS AWDB SNOTEL | Selected Colorado/Oregon stations; latest reported reading/date, not an interpolated snow surface |
| Weather stations/forecasts | NWS weather.gov | Airport/ASOS stations, not complete mountain microclimate coverage |
| Historical weather | NOAA NCEI and station observations | Optional NOAA token; missing values remain missing |
| Terrain calculations | Mapzen/AWS elevation tiles | Variable original DEM resolution; separate from Google's visual mesh |

BLM catalog: https://gis.blm.gov/arcgis/rest/services

Ownership source: https://gis.blm.gov/arcgis/rest/services/lands/BLM_Natl_SMA_LimitedScale/MapServer

No onX guidebook content or proprietary route geometry is copied. Official resort
maps are links to operator pages; the Google overlays use public mapped vectors,
not georeferenced copies of resort artwork. Every public ski line is not yet
mapped, and official run/lift operating status is not integrated.

## Rendering and performance

Google is the only map renderer. `map-data.js` stores data/camera state without a
second WebGL canvas. Native Google shapes and markers render all visible overlays.
Terrain category polygons come from the original slope math in a web worker;
contour tracing preserves category boundaries and holes. Overlay creation yields
between batches, old jobs cancel, and caches are bounded. Tile detail follows view
extent; large regional views require zooming in for analysis. Full slope-angle
shading can contain many polygons; use the faster display setting or turn it off
while travelling.

Self-hosted Nunito Sans 400/500 (OFL), using 14 px body text and 20 px titles/key values, and scripts avoid third-party font requests. HTTP
compression/ETags reduce transfers. Google imagery is streamed under Google's
terms; the app does not download or cache Google imagery for offline use.

For higher-quality terrain analysis, the next data upgrade is USGS 3DEP LiDAR-derived
DEM where available, preprocessed into tiled slope/aspect products. Preserve a
separate visual mesh and analysis terrain dataset; photorealistic quality does not
guarantee analytical resolution. Authoritative/local trail updates, licensed
resort vectors and verified seasonal-access records would fill current public-data
gaps. This upgrade is not implemented yet.

## Checks

```sh
python3 -m unittest discover -s tests -p 'test_*.py'
node tests/route-engine.test.cjs
node tests/terrain-contours.test.cjs
node tests/weather.test.cjs
node tests/weather-requests.test.cjs
node tests/map-ui.test.cjs
node tests/place-reports.test.cjs
```

Tests cover source connectivity/access, graph routing and gaps, exact regional
intersections, bilinear samples, Gemini/OpenAI selection and safe errors,
terrain math, contour holes and randomized pixel coverage. Live Google and Gemini
checks require your configured keys.

## Branding

The supplied BC Mapping logo, SVG/ICO favicons and original app icon are retained
in `static/brand/`. The compact rail uses the app icon. The manifest uses BC Mapping
and includes appropriately sized install icons, a maskable icon and an Apple touch
icon. The full wordmark is available without adding a top banner.


## Oregon and regional navigation

Colorado and Oregon share one continuous map and one saved camera. Both area and
peak directories, bundled trails, surf spots and regional forecast feeds load
without switching states or reloading. Public agency, Colorado indexed trails and
county layers follow the visible geography. Planning and place research infer
regional context from coordinates. Legacy `/?region=oregon` links still choose
an initial destination; they do not exclude Colorado data. Snow and weather
station layers include both states when enabled.

Oregon bundles 2,980 OSM recreation features: 1,410 ski-way segments, 108 lifts,
39 touring features, 1,224 trails, 103 parking features, 33 trailheads, 50 climbing
features and 13 winter-sports footprints. These are community feature counts, not
signed-run totals. The directory has 12 ski resorts, three additional snow/Nordic
areas and six summit locators. Resort inventory was checked against
[Travel Oregon](https://traveloregon.com/things-to-do/outdoor-recreation/snow-sports/ski-areas-sno-parks/).
OSM ski-area facility nodes supply Cooper Spur and Summit Pass where a footprint
is unavailable. Locators are not verified parking entrances. Oregon's Census 2020
state geometry filters adjacent-state results from broad OSM source envelopes.

`python3 scripts/fetch_oregon.py` refreshes core ski, area and peak data; `--expand`
also attempts the regional hiking/access envelopes. `--from-cache` rebuilds using
existing responses only. Raw responses live in gitignored `data/oregon-source`;
distributable ODbL GeoJSON is in `static/data/oregon`. Source IDs, node connectivity,
licenses, timestamps and source links are retained. Failed live trail refreshes
can return a dated, explicitly marked Oregon bundle subset for that viewport.

Oregon forecasts use avalanche.org center IDs NWAC, COAA, WAC and SOAIX, filtering
to the feeds’ Oregon polygons. Missing or expired ratings remain unknown. Published
elevation-band ratings and problems are retained when available. SOAIX is an
information exchange and may not publish danger ratings. Oregon snapshots are
stored separately in `data/oregon-forecasts`. The Colorado slope-danger heuristic
is disabled in Oregon because its fixed Colorado treeline is not locally calibrated;
source regional polygons and independent slope-angle shading remain available.

## Widgets, saved planning and loading

Open **Layers** and choose **Trails**, **Places** or **Settings**. Scroll within each list.
The default shows core trails, ski lines and regional forecast colors at 15% opacity.
Extra agency networks, peak markers and slope shading start off. **Reset** restores
that view and clears the trail shortcut. **All** enables every trail line source.
The Hiking, MTB and OHV shortcuts isolate trail lines.
Hiking and MTB include shared paths where the source records the selected use. Colorado
COTREX lines need an explicit positive use tag in those views. OHV shows Forest Service
motor vehicle designations. Verify access, vehicle classes and seasonal restrictions
with the agency. The shortcuts leave forecast, weather, land and point switches alone.

In **Places**, select the number by a water layer to browse by distance from the map center.
The bundled [water snapshot](static/data/water.geojson) contains selected locations from
[OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under ODbL and
[Guffey Gorge](https://en.wikipedia.org/wiki/Guffey_Gorge_(Colorado)). Each record links
to its source. Coverage is partial. Area pins can represent polygon centers.
These records do not verify access, current conditions or suitability for swimming.

Open **Legend** or press **?** to see all icons and ski grades. **On map** lists mounted
overlays in the current view. Trail selections keep their line color and gain a white
border. Mapped facts appear first. Weather, photos and researched reports load on request.
On phones, the trail card sits at the bottom and Google 3D defaults to performance mode.
The quality preference under Settings persists locally.
Original SVG category badges live in `static/icons/categories`. Category colors remain
separate from difficulty and hazard scales.

Saved in the left navigation holds existing saved places and a route library.
Built routes save waypoints, source features, separate geometry legs and an available
elevation profile in this browser. Reopening recalculates regional intersections
from the loaded forecast; it does not treat saved hazard colors as a current forecast.
Routes can be renamed, reopened for editing and exported as GPX. Opening a saved route in either state moves the existing camera without a page
reload. Storage errors are shown and malformed saved
records are preserved. Browser-local saves do not sync between devices or profiles.

Layer work reports fetching, preparation and native drawing phases. Network work
is indeterminate; drawing bars use completed/total counts. Superseded jobs cancel,
unchanged ownership views reuse data. Only active work shows a small dismissible HUD;
source failures appear on demand in Layers → Settings → Layer status, without raw provider errors.
Ownership uses a bounded same-origin BLM gateway and a worker that clips polygons
and true source boundaries while preserving holes. BLM-only fill has independent
color and opacity controls. In a measured Little Glass Butte view, 98,720 source
vertices became 41 fill vertices/two visible polygons; unchanged warm views made
zero source requests. This is a scoped geometry measurement, not an FPS or
zero-latency guarantee. General ownership does not establish a legal right of access.

Weather separates historical snow from the next-24-hour forecast. Historical totals
require 24 complete, nonduplicate one-hour periods with valid units; partial or
unavailable observations are not displayed as zero. Values can be switched between
inches and millimeters. Forecast/source details remain available in explicit Hourly, Days, Alerts and About views.

Additional checks: `node tests/map-key.test.cjs`, `node tests/saved-library.test.cjs`,
`node tests/layer-progress.test.cjs`, `node tests/ownership.test.cjs`,
`node tests/native-overlays.test.cjs`, and `node tests/map-navigation.test.cjs`.


Discover includes local Recent places and separate Areas, Nearby, public-route and
West Coast Surf views. Opening a native place is immediate; optional research and real,
attributed photos fill in independently. The visitor card keeps one short overview,
practical facts, checked operator links and a photo in separate views. References
remain available without numbered citations in the main card. Quick links are not
guessed. Browser caches and in-flight deduplication reduce repeat requests.

Water → West Coast swell loads up to 74 offshore forecast cells in one
request. Arrows point along the direction of travel. The report lists the
source bearing of each wave system and the flow direction of the current.
The hourly view uses Pacific time and matches wind by timestamp. Sea level
uses mean sea level, not chart datum. Do not use it for navigation.
[Open-Meteo Marine](https://open-meteo.com/en/docs/marine-weather-api) supplies
modeled conditions. Unavailable components display a dash.

The directory has 52 Oregon, 29 Washington and 402 California approximate
locators from Surf-Forecast. These are reference points. Verify access locally. Marine values
come from Open-Meteo model cells and are cached for 15 minutes, with four concurrent
marine calls at most. Significant wave height is not breaking-surf height or a
surf-quality rating. Sources and location precision remain attached to each spot.

USGS contours now use adaptive source detail, viewport clipping and simplified
display paths while retaining source geometry for route calculations. All enabled
public layers share a bounded draw budget. Contour elevation labels use source
values and units, capped at 12 on mobile and 24 on desktop, with spacing/collision
handling. At the tested Hoodoo view, 99 contour paths and six elevation labels
rendered; the largest measured native contour batch was 2.4 ms. This is a scoped
measurement, not a universal latency guarantee. Source caching uses atomic writes,
in-flight deduplication and race-tolerant reads/cleanup.

Additional compact interaction checks: `node tests/compact-pages.test.cjs` and
`node tests/recent-places.test.cjs`.


## Indexed state and county sources

The user-selected CPWAdminData service is imported with source-ID completeness
checks, resumable staging and atomic publication. The current complete snapshot
contains 83,008 COTREX trails, 2,585 COTREX trailheads, 1,211 CPW trail segments and
1,581 public state-park road records: 88,385 total. Seven source records have no
geometry and remain stored, without invented locations. Exact attributes include
winter uses, access, seasonal fields, manager and source IDs/links. COTREX's own
metadata includes an older 2019 description as well as newer record edit dates;
the source dates are retained rather than described as current trail conditions.

`python3 scripts/import_colorado_trails.py` creates the local R-tree database in
`data/colorado-trails.sqlite3`. Only requested bounds are sent to the map. Display
paths are simplified and budgeted in a worker; exact source coordinates are kept
for route planning. Graph nodes join only identical source endpoints within the
same source layer, including available Z, with no proximity snapping or interior
crossing joins. OSM topology stays independent. Native search can find named
COTREX records without model calls. A Winter uses only option filters published
ski/snowshoe/snowmobile attributes, without inventing backcountry suitability.

The supplied Washington County files are streamed into a separate R-tree:
174,172 land-use district pieces and 200,986 tax lots. Both retain all source
properties and polygon holes. They appear under Layers → State & county data
in Oregon, with independent switches, district opacity, a View county data action
and a contextual code/color key. Parcels and zoning are excluded from AI research.
The full exports are never downloaded by the browser; the viewer fetches bounded
nearby results and discloses when zooming closer will reveal omitted detail.
Rebuild using `scripts/import_county_layers.py --zoning PATH --taxlots PATH`.

Local query measurements after forcing the spatial index first: 277 Colorado
records in 24 ms, 500 district pieces in 78 ms, and 310 tax lots in 11 ms in the
tested views. These exclude network serialization and native drawing. Databases
are local per-install state under gitignored `data/`; copy or rebuild them for a
separate deployment.

Mobile surfaces are exclusive: search, workspace, inspector and key replace one
another. Tapping the active left navigation item returns to the map. Browsing all
areas and filters stays inside Discover; neither opens the legacy blurred modal.
A persistent Icons control hides all app badges while retaining geographic lines
and fills. Original category badges now render at 24 px on the map.


Destination-first planning opens Start and Destination fields, with optional extra
stops and a secondary Describe affordance. The assistant interprets names and
allowlisted map actions; source-based geometry and a shared route graph determine
the path. Up to 64 intermediate stops can be retained in a saved itinerary. A
forecast refresh reassesses hazards in place rather than deleting a built draft.

Durable visitor cards are stored in a local SQLite registry. The current seed is
over 37,500 logical source places, including named COTREX records grouped by source
place ID/name/manager. Basic source cards and indexed search are available before
optional richer research finishes. A resumable worker enriches queued places from
public source records and openly licensed Wikipedia/Wikidata material; Gemini
summarizes supplied evidence. Google Search-grounded output is not bulk collected
into the durable index. The configured OpenAI web-search key currently lacks quota,
so it is not the background provider. This is an active background queue, not a
claim that all places have completed detailed research. Geometric fragments,
unnamed trail pieces, ownership, county districts and tax lots are excluded.
Malformed optional research records never prevent valid map geometry loading.


### Destination-first route planning

The Route widget starts with Start and Destination. Add a stop on the map or use
the secondary Describe action for natural-language requests. For example,
`Find ski resorts near Bend` navigates sourced resort results; it does not force
a walking route. Named places, current endpoints and follow-up commands can
resolve locally without sending map coordinates to the language model.

Itineraries support 64 intermediate stops. A worker builds one source graph per
network version and streams verified legs; native Google paths animate in travel
order. Disconnected legs fail explicitly and never gain a fabricated connector.
Backpacking supports explicitly named overnight stops and requested trip days;
these do not establish campsite permission. Off-road routing requires explicit
motor-vehicle permission in the source.

Stops, individual legs, elevation, regional forecasts, access offsets, provider
directions and GPX exports use compact secondary views. Saved routes preserve
separate geometry legs and waypoint metadata. Forecast refreshes reassess the
existing geometry without deleting the draft.

Verified mobile scenario: White River West Sno-Park → Salmon River Parking →
Main Parking Lot, two mapped backpacking legs totaling approximately 8.2 miles.
This demonstrates sourced connectivity, not current access, passability or safety.


Map category artwork has a dedicated intrinsic 24×24 vector version in
`static/icons/categories/native24` and a generated `static/map-symbols.js` registry.
The original `<img>` template path used intrinsic image dimensions in Google 3D,
so setting an image width did not reliably produce the requested display size.
The current path uses the SDK's native vector-capable marker elements where
available, with a bounded GPU-vector fallback. It avoids enlarging raster textures
on Retina screens. `scripts/build_native_map_symbols.py` rebuilds all 21 symbols and the color registry. The
optional `scripts/export_map_icons.cjs` creates comparison PNGs with resvg as a
build-only tool. No rasterizer dependency is required to run the application.

Secondary line-feature badges use native collision spacing in dense views. Primary
point pins retain required visibility; all source records and trail lines remain
available. A place or route selected before Google finishes loading takes
precedence over restoring an older saved camera.


### Zoom grouping and retained layer views

Hiking, bike trails, roads and tracks, campsites, and climbing have independent switches. Rounded square badges identify trail and activity layers. Round badges identify places and conditions. Each trail layer uses its own color, with ski runs retaining the source difficulty palette. Avalanche colors are independent. The layer picker, map key and markers share the same artwork. The map draws full trail lines even where badges are grouped or hidden.

The original vector paths and category colors are in `scripts/build_native_map_symbols.py`. Run `python3 scripts/build_native_map_symbols.py` after editing the artwork. The generator writes both SVG sizes, the manifest and the browser registry. The SVG roots block inherited toolbar strokes. Once placed, vector badges align to device pixels without moving their geographic coordinates.

Map icons group by projected screen distance, including camera tilt and heading. The badge shows the most common category. Counts include the source points and trail badges represented by that group. Tap a count to zoom in; groups split into the existing sharp 24 px symbols. Peak groups now represent all source peaks in the view instead of silently thinning them. The icon master switch and grouping do not remove trail geometry. Overlay point markers are created only when needed as individual symbols, so a regional view does not allocate thousands of hidden peak markers.

Public routes and coarse contours now remain available at regional zoom, with detailed contours selected closer in. Colorado trails and county layers also support wider overview requests; county overview records are spatially distributed rather than concentrated in the center. Imported source geometry and route topology remain unchanged. Finite source and display budgets still apply at broad scales, with reduced detail reported inline. Source outages cannot be made instantaneous.

Successful source views use padded coverage and a shared IndexedDB cache (up to 64 entries / 32 MiB, seven-day expiry; ownership uses a one-day maximum age). Revisited covered areas and reloads can reuse that data; detailed and overview caches are kept separate. Storage failure falls back to memory. Public geometry remains visible while wider coverage loads. Bounded detached native line pools also avoid reconstructing unchanged trails on source toggles and revisits. Terrain shading retains old tiles until replacements finish, and its memory cache is larger. Raw slope-angle tiles also use persistent storage; forecast-derived danger tiles remain tied to the current forecast revision. Routing data is no longer requested for the display-only COTREX overlay.

Validation includes deterministic clustering, tilt/heading projection, group expansion, unchanged native trail identities through icon/source toggles, 5,000 grouped points without allocating 5,000 native markers, regional layer loading, warm source/native reuse, cache expiry and county overview distribution. Live 390 px mobile verification retained the same 699 trail lines through icon off/on, with no horizontal page overflow or JavaScript errors. These are scoped checks, not a universal frame-rate or zero-latency guarantee.


### Continuous coverage and smoother drawing

Both states' bundled sources arrive independently, so a slow source cannot hold up
the other state. Forecast zones retain their source region, date and freshness;
Colorado's derived slope model never applies to Oregon. Recent detailed recreation
views supplement both bundled networks and use bounded memory/persistent caches.

Native layer writers share a 3 ms main-thread allowance between animation frames,
including recreation creation and cleanup. Covered public and Colorado trail views
reuse prepared, padded geometry through small pans; county opacity changes reuse
shapes. Public workers retain up to eight source collections, avoiding repeated
whole-dataset transfers. Fetch slots are released before native drawing finishes.
Peak specifications persist across camera movement; offscreen points allocate no
native markers. Existing visible public lines stay mounted until replacements are
ready. Camera navigation waits at most 80 ms for optional elevation lookup.

Regression checks cover independent regional arrival/failure, source-date isolation,
a shared draw allowance across concurrent writers, cancelled rendering, automatic
Colorado/county loading, native path identity through small pans, and 5,000
offscreen points without native allocation. These are scoped deterministic checks;
network delivery, Google imagery, GPU work and individual native calls still take
time. This is not a universal frame-rate or zero-latency guarantee.

Additional checks: `node tests/continuous-regions.test.cjs`,
`node tests/layer-render-budget.test.cjs`, and `node tests/local-map-loading.test.cjs`.


The Buoy tab uses [NOAA NDBC observations](https://www.ndbc.noaa.gov/obsdes.shtml).
It shows the closest wave report found within 100 km and three hours. A nearby
station's recent series can fill a missing wave row in the latest feed. Distances
are straight-line, even across land. Pulse motion indicates travel direction only.
The overlay pauses during camera movement and honors reduced motion.

Named trail discovery tries the loaded graph before a bounded live request.
The west Portland metro index is a dated subset of OpenStreetMap (ODbL 1.0).
Regenerate with `python3 scripts/build_metro_trails.py`. It preserves original
way and node IDs. Trail endpoints do not imply public parking or current access.

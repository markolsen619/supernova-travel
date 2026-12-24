import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Animated, AccessibilityInfo, ScrollView, Image, Platform, StatusBar, Share, AppState, Pressable, Dimensions, findNodeHandle } from 'react-native';
import * as Sharing from 'expo-sharing';
import {
  MapView,
  Camera,
  StyleImport,
  ShapeSource,
  CircleLayer,
  LineLayer,
  MarkerView,
  RasterDemSource,
  RasterSource,
  RasterLayer,
  Terrain,
  Atmosphere,
  Images,
  Image as MapImage,
  SymbolLayer,
  type LineLayerStyle,
  setAccessToken,
} from '@rnmapbox/maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { ArrowLeft, ArrowClockwise, MapPinLine, ListBullets, Notebook, X, CaretLeft, CaretRight, Palette, Play, Pause, Airplane, Train, Boat, Bus, GlobeHemisphereWest, MapTrifold, VideoCamera } from 'phosphor-react-native';
import { ScreenRecorder } from '@/modules/screen-recorder';
import { TripVideoSheet } from '@/components/trip/TripVideoSheet';
import { FilmOverlay } from '@/components/trip/FilmOverlay';
import { dayCaption, openingEyebrow, pickFilmPhotos } from '@/utils/tripVideo';
import { basemapConfig, SATELLITE_TILES } from '@/utils/mapLook';
import { MAP_STALL_MS, parseMapLoadError, shouldReportMapError, shouldShowMapRetry } from '@/utils/mapLoadHealth';
import { reportMapError } from '@/services/mapDiagnostics';
import type * as GeoJSON from 'geojson';
import { DarkColors } from '@/constants/colors';
import { useFlyTo } from '@/hooks/useFlyTo';
import { usePoiTapResolver } from '@/hooks/usePoiTapResolver';
import { useCreateTrip } from '@/hooks/useCreateTrip';
import { useLayout } from '@/hooks/useLayout';
import { useDimensionChange } from '@/hooks/useDimensionChange';
import { tapBbox, findStopMatchingPlace } from '@/utils/mapInteraction';
import { placeToTripActivity } from '@/services/places/googlePlaces';
import type { EnrichedPlace } from '@/stores/usePlacesStore';
import { activityIcon } from '@/constants/icons';
import { StopStateBubble } from '@/components/trip/StopStateBubble';
import { PlaceDetailSheet } from '@/components/search/PlaceDetailSheet';
import { DayPickerSheet } from '@/components/trip/DayPickerSheet';
import { SPRING } from '@/constants/motion';
import { TripDay, TripActivity, TripStatus } from '@/types';
import { buildPath, markerStops, overviewDots, pointAlongPath, actualStopOrder, actualViewAvailable, legAtProgress, flightAltitudeMeters, MARKER_MIN_ZOOM, type RouteStop } from '@/utils/tripRoutes';
import { routeFeatures } from '@/utils/routeFeatures';
import { arrivalHints, playbackPlan, travelLabel } from '@/utils/playback';
import { isLongTrip } from '@/utils/highlights';
import { cameraAt, directFlyover, needsResync, resumePhases, segmentAt, type DirectorDay } from '@/utils/flyoverDirector';
import type { TripBooking } from '@/utils/bookingDays';
import { useStopPhotos } from '@/hooks/useStopPhotos';
import { useLegModes } from '@/hooks/useLegModes';
import { CityPlaybackCard, LEG_ICONS } from '@/components/trip/CityPlaybackCard';
import { arriveCard, circleCard, cityAt, cityPlan, legCard, legLine as cityLegLine, legsShown, openingEyebrow as cityEyebrow, phaseAt, photoLimit, pointAlong, usesCityPlayback } from '@/utils/cityPlayback';
import { Image as ExpoImage } from 'expo-image';
import { CLOCK_IDLE, cityCamera, cityClock } from '@/utils/cityClock';
import { photosPerCity, playbackCities } from '@/utils/cityPlaybackInput';
import { COUNTRY_INFO } from '@/constants/countryInfo';
import { Avatar } from '@/components/ui/Avatar';
import { flyoverReducer, dayDurationMs, initialFlyover, isFlyoverActive, stopEyebrow, FILM_OPENING_MS, FILM_END_MS, DEFAULT_TIMING, type FlyoverTiming } from '@/utils/flyover';
import { TypeIconBubble } from '@/components/ui/TypeIconBubble';
import { useTripRoutes } from '@/hooks/useTripRoutes';
import { ROUTE_PALETTES, routePalette, dayRouteColor, type RoutePalette, type RoutePaletteId } from '@/constants/routePalettes';
import { useMapStyleStore } from '@/stores/useMapStyleStore';
import { FontSize, FontWeight } from '@/constants/typography';
import { Spacing, BorderRadius } from '@/constants/spacing';

// The trip map sets the token itself rather than relying on the globe's module having loaded first.
setAccessToken(process.env.EXPO_PUBLIC_MAPBOX_TOKEN ?? '');

const INITIAL_ZOOM = 1.5;
const INITIAL_COORDS: [number, number] = [0, 20];

// ScreenPointPayload is not re-exported from the @rnmapbox/maps public index
type ScreenPointPayload = { screenPointX: number; screenPointY: number };


interface GroundedStop {
  activity: TripActivity;
  dayId: string;
  dayNumber: number;
  dayColor: string;
  /** 1-based position within its own day — what the pin's number shows. */
  stopNumber: number;
  visited: boolean;
  lat: number;
  lng: number;
}

interface UngroundedStop {
  activity: TripActivity;
  dayId: string;
  dayNumber: number;
}

// Each day's colour comes from the traveler's chosen palette (constants/routePalettes)
// — separate from ACTIVITY_ICONS, which colours marker icons by activity TYPE.
function collectStops(days: TripDay[], palette: RoutePalette): { grounded: GroundedStop[]; ungrounded: UngroundedStop[] } {
  const grounded: GroundedStop[] = [];
  const ungrounded: UngroundedStop[] = [];
  days.forEach((day, dayIndex) => {
    const dayColor = dayRouteColor(palette, dayIndex);
    let stopNumber = 0;
    [...day.activities]
      .sort((a, b) => a.order - b.order)
      .forEach((activity) => {
        // Grounded means "has coordinates", not "has a Google placeId". Mapbox-grounded
        // stops carry coordinates and no Google identity; they are pinnable now and
        // upgrade to a full Google place via enrichPoiByNameAndCoords only if the user
        // opens one. Gating on placeId here would hide every Mapbox-grounded pin.
        if (activity.lat != null && activity.lng != null) {
          stopNumber += 1;
          grounded.push({
            activity,
            dayId: day.id,
            dayNumber: day.dayNumber,
            dayColor,
            stopNumber,
            visited: activity.visited,
            lat: activity.lat,
            lng: activity.lng,
          });
        } else if (activity.searchQuery) {
          ungrounded.push({ activity, dayId: day.id, dayNumber: day.dayNumber });
        }
      });
  });
  return { grounded, ungrounded };
}

/** Pops its child in with the house spring when it mounts — a stop the flyover just reached. */
function SpringIn({ children }: { children: React.ReactNode }) {
  const scale = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    Animated.spring(scale, { toValue: 1, ...SPRING }).start();
  }, [scale]);
  return <Animated.View style={{ transform: [{ scale }] }}>{children}</Animated.View>;
}

function toRouteStop(s: GroundedStop, arriveBy?: RouteStop['arriveBy']): RouteStop {
  return { id: s.activity.id, type: s.activity.type, title: s.activity.title, notes: s.activity.notes ?? '', lat: s.lat, lng: s.lng, ...(arriveBy ? { arriveBy } : {}) };
}

interface TripMapViewProps {
  tripId: string;
  tripTitle: string;
  days: TripDay[];
  /** Owner or an accepted invitee: may add, locate and change stops. */
  canEdit: boolean;
  /** Activity id currently being lazily resolved (from a "Locate" tap here or a timeline tap). */
  resolvingActivityId: string | null;
  /** Grounds one stop — same underlying logic as the timeline's tap-to-locate. */
  onLocateStop: (activity: TripActivity, dayId: string) => Promise<void>;
  /** Activities whose grounding search already came back empty this session
   * — "Locate all" skips these rather than re-billing a search it already
   * knows will fail. */
  unresolvedActivityIds?: Set<string>;
  /** An activity to fly straight to on open — set when arriving here via "show on map" from the timeline. */
  focusActivityId?: string | null;
  /** Switches back to the timeline, scrolled to and highlighting this activity. */
  onViewInTimeline?: (activityId: string) => void;
  /** Manual visited toggle (TM-2b) — omit for viewers. */
  onToggleVisited?: (activity: TripActivity, dayId: string) => void;
  /** Opens the journal ("your visit") for a visited stop (TM-3c). */
  onOpenJournal?: (activity: TripActivity, dayId: string) => void;
  /** The trip's next not-yet-visited stop, in day/order sequence — "you are here". */
  currentActivityId?: string | null;
  onBack: () => void;
  /** Owner or collaborator — only they fetch and cache missing routes. */
  canEditRoutes: boolean;
  tripStatus: TripStatus;
  tripEndDate: Date | null;
  /** Opens the trip recap (from the Actual view's totals). */
  onOpenRecap?: () => void;
  /** The trip's bookings: how each day was reached (train, flight, ferry, cruise) for the playback. */
  bookings?: TripBooking[];
  /** Organizer + accepted collaborators: whose photos the playback shows at each stop. */
  memberUids?: string[];
  organizerUid?: string | null;
  /** For the trip video's opening caption (utils/tripVideo). */
  tripStartDate?: Date | null;
  /** Day id → its city, for the trip video's day captions. */
  dayCities?: Record<string, string | null>;
  /** Open straight on the trip video sheet (the past-trip finish screen's "Make the video"). */
  startWithVideo?: boolean;
  /** The trip's cities in route order (destination + additionalDestinations): two or more play city by city. */
  cities?: { name: string; countryCode?: string | null; nights?: number | null; lat?: number | null; lng?: number | null }[];
}

const NO_CITIES: NonNullable<TripMapViewProps['cities']> = [];
/** Longer than this, a day-route leg is a move between cities — drawn as a city leg on multi-city trips. */
const CITY_HOP_METERS = 25_000;
const countryName = (code: string | null) => (code ? COUNTRY_INFO[code.toUpperCase()]?.name ?? code : '');

export function TripMapView({
  tripId,
  tripTitle,
  days,
  canEdit,
  resolvingActivityId,
  onLocateStop,
  unresolvedActivityIds,
  focusActivityId,
  onViewInTimeline,
  onToggleVisited,
  onOpenJournal,
  currentActivityId,
  onBack,
  canEditRoutes,
  tripStatus,
  tripEndDate,
  onOpenRecap,
  bookings,
  memberUids,
  organizerUid,
  tripStartDate = null,
  dayCities = {},
  startWithVideo = false,
  cities: cityDests = NO_CITIES,
}: TripMapViewProps) {
  // Always-dark immersive screen (Architecture Rule 3) — the trip map is
  // atmosphere, not app chrome, so this hardcodes DarkColors rather than
  // following the (now light-by-default) theme.
  const colors = DarkColors;
  const insets = useSafeAreaInsets();
  const { height } = useLayout();
  const { cameraRef, flyTo, flyToBounds } = useFlyTo();
  const mapRef = useRef<InstanceType<typeof MapView>>(null);
  const [selected, setSelected] = useState<GroundedStop | null>(null);
  const [locatingAll, setLocatingAll] = useState(false);

  // ── Add-from-map (TM-1a) ────────────────────────────────────────────────
  const { addDay, addActivity } = useCreateTrip();
  const { enriching: resolvingPoi, resolvePoiTap } = usePoiTapResolver();
  const [tappedPlace, setTappedPlace] = useState<EnrichedPlace | null>(null);
  const [adding, setAdding] = useState(false);
  const [dayPickerVisible, setDayPickerVisible] = useState(false);
  const [pendingPlace, setPendingPlace] = useState<EnrichedPlace | null>(null);
  const poiSlideAnim = useRef(new Animated.Value(height)).current;

  const showPoiSheet = useCallback(() => {
    Animated.spring(poiSlideAnim, { toValue: 0, ...SPRING }).start();
  }, [poiSlideAnim]);

  const hidePoiSheet = useCallback(() => {
    Animated.spring(poiSlideAnim, { toValue: height, ...SPRING }).start(() => setTappedPlace(null));
  }, [poiSlideAnim, height]);

  // One resize handler for the whole screen: re-seed the closed POI sheet's
  // offscreen position (only while closed — re-seeding an open sheet would
  // yank it out of view under the user) AND refit the camera to the trip's
  // stops, since a changed viewport means the old camera framing (set by the
  // effect below, or by a PREVIOUS resize) no longer frames the itinerary.
  // fitAllStops no-ops when there's nothing grounded yet, so this is safe
  // even before any stop has been located.
  useDimensionChange((next) => {
    if (!tappedPlace) poiSlideAnim.setValue(next.height);
    fitAllStops();
  });

  const paletteId = useMapStyleStore((st) => st.paletteId);
  const setPaletteId = useMapStyleStore((st) => st.setPaletteId);
  const basemap = useMapStyleStore((st) => st.basemap);
  const setBasemap = useMapStyleStore((st) => st.setBasemap);
  const toggleBasemap = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setBasemap(basemap === 'map' ? 'satellite' : 'map');
  }, [basemap, setBasemap]);
  const palette = routePalette(paletteId);
  const { grounded, ungrounded } = useMemo(() => collectStops(days, palette), [days, palette]);

  // Route-colour picker: a row of swatches under the header.
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerAnim = useRef(new Animated.Value(0)).current;
  const togglePicker = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const next = !pickerOpen;
    setPickerOpen(next);
    // Springs in on open; closing unmounts the row, so no exit animation.
    if (next) {
      pickerAnim.setValue(0);
      Animated.spring(pickerAnim, { toValue: 1, ...SPRING }).start();
    }
  }, [pickerOpen, pickerAnim]);
  const choosePalette = useCallback((id: RoutePaletteId) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setPaletteId(id);
  }, [setPaletteId]);
  // Split what "Locate all" can still usefully try from what already came
  // back empty this session — the banner acts on the former and quietly
  // informs on the latter, instead of one count that looks stuck forever.
  const pendingUngrounded = useMemo(
    () => ungrounded.filter((u) => !unresolvedActivityIds?.has(u.activity.id)),
    [ungrounded, unresolvedActivityIds],
  );
  const failedUngrounded = ungrounded.length - pendingUngrounded.length;

  const pointsCollection: GeoJSON.FeatureCollection = useMemo(
    () => ({
      type: 'FeatureCollection',
      features: grounded.map((stop) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [stop.lng, stop.lat] },
        properties: {
          activityId: stop.activity.id,
          color: stop.dayColor,
          stopNumber: stop.stopNumber,
          visited: stop.visited,
          isCurrent: stop.activity.id === currentActivityId,
        },
      })),
    }),
    [grounded, currentActivityId],
  );

  // Each day's stops as one routed path. Legs follow real roads/footpaths
  // once cached (hooks/useTripRoutes → Mapbox Directions, fetched once per
  // leg, ever); until then, and for flights/ferries, they're smooth arcs.
  const stopsByDay = useMemo(() => {
    const byDay = new Map<string, GroundedStop[]>();
    grounded.forEach((s) => byDay.set(s.dayId, [...(byDay.get(s.dayId) ?? []), s]));
    return [...byDay.entries()];
  }, [grounded]);

  // Playback for every trip (2026-10-17): day by day when a day has two located stops, else the whole
  // trip city to city. Each day's first stop carries how that day was reached, from its bookings.
  const plan = useMemo(() => playbackPlan(stopsByDay.map(([dayId, stops]) => [dayId, stops.map((st) => ({ id: st.activity.id }))])), [stopsByDay]);
  const hints = useMemo(
    () => arrivalHints(days.map((d) => ({ id: d.id, date: d.date ? d.date.toDate() : null })), bookings ?? []),
    [days, bookings],
  );
  const tripStops = useMemo(() => stopsByDay.flatMap(([, stops]) => stops), [stopsByDay]);
  const tripRouteStops = useMemo(
    () => tripStops.map((st, i) => toRouteStop(st, i > 0 && st.stopNumber === 1 ? hints[st.dayId] : undefined)),
    [tripStops, hints],
  );

  // The trip as actually taken: visited stops in the order they were
  // checked off (no GPS — see actualStopOrder).
  const actualStops = useMemo(
    () => actualStopOrder(stopsByDay.map(([, stops]) => ({
      dayNumber: stops[0].dayNumber,
      stops: stops.map((g) => ({ g, visited: g.visited, visitedAt: g.activity.visitedAt, order: g.activity.order })),
    }))).map((x) => x.g),
    [stopsByDay],
  );

  // The flyover and the trip video's state (declared here: highlights depend on whether either runs).
  const [flyover, dispatch] = useReducer(flyoverReducer, initialFlyover);
  // City-by-city playback's clock (spec 2026-12-09-city-by-city-playback-design.md; utils/cityClock).
  const [clock, clockDispatch] = useReducer(cityClock, CLOCK_IDLE);
  const cityActive = clock.status === 'playing' || clock.status === 'paused';
  const flyoverRef = useRef(flyover);
  flyoverRef.current = flyover;
  // Playing or paused only — a finished flyover hands the map back.
  const flying = isFlyoverActive(flyover.status);
  // Trip video (spec 2026-10-24-trip-video-design.md): the same flyover on film timing while recording.
  type FilmState = 'idle' | 'confirm' | 'starting' | 'opening' | 'flying' | 'end' | 'saving';
  const [film, setFilm] = useState<FilmState>('idle');
  const [filmError, setFilmError] = useState<string | null>(null);
  const filming = film === 'opening' || film === 'flying' || film === 'end' || film === 'saving';

  // Plan | As travelled — offered once at least two stops are marked visited.
  const [mapMode, setMapMode] = useState<'planned' | 'actual'>('planned');
  const showModeSwitch = actualViewAvailable({ visitedCount: grounded.filter((g) => g.visited).length });
  const actualMode = showModeSwitch && mapMode === 'actual';

  // City-by-city playback: a trip with two or more cities plays city by city instead of stop by stop.
  const playCities = useMemo(
    () => playbackCities(cityDests, days, tripStops.map((st) => ({ dayId: st.dayId, lat: st.lat, lng: st.lng })), countryName),
    [cityDests, days, tripStops],
  );
  const cityMode = usesCityPlayback(playCities.length) && !actualMode;
  const legModesDoc = useLegModes(tripId, cityMode);

  // One film for every trip length (flyover director, 2026-11-11): `isLongTrip` only caps features at 3 a day
  // (utils/flyoverDirector); the separate city-by-city highlights player is gone.
  const longTrip = isLongTrip(days.length, tripStops.length);

  // Built once against an empty cache only to learn which legs are missing
  // — planned days and the actual route share legs, so they share the cache.
  const allMissing = useMemo(
    () => [
      ...stopsByDay.flatMap(([, stops]) => buildPath(stops.map((st) => toRouteStop(st)), {}).missing),
      ...buildPath(actualStops.map((st) => toRouteStop(st)), {}).missing,
      ...(plan === 'wholeTrip' ? buildPath(tripRouteStops, {}).missing : []),
    ],
    [stopsByDay, actualStops, plan, tripRouteStops],
  );
  const { cache } = useTripRoutes(tripId, allMissing, canEditRoutes);

  const dayPaths = useMemo(
    () => stopsByDay.map(([dayId, stops]) => ({
      dayId,
      color: stops[0].dayColor,
      stops,
      path: buildPath(stops.map((st) => toRouteStop(st)), cache),
    })),
    [stopsByDay, cache],
  );

  const actualPath = useMemo(() => buildPath(actualStops.map((st) => toRouteStop(st)), cache), [actualStops, cache]);
  const wholePath = useMemo(() => (plan === 'wholeTrip' ? buildPath(tripRouteStops, cache) : null), [plan, tripRouteStops, cache]);


  // What the flyover flies: each planned day, or the actual route as one leg of the story.
  const flightPaths = useMemo(
    () => (actualMode
      ? (actualPath.coordinates.length > 1 ? [{ dayId: 'actual', color: palette.actual, stops: actualStops, path: actualPath }] : [])
      : wholePath && wholePath.coordinates.length > 1
        ? [{ dayId: 'trip', color: tripStops[0]?.dayColor ?? palette.days[0], stops: tripStops, path: wholePath }]
        : dayPaths),
    [actualMode, actualPath, actualStops, dayPaths, palette.actual, palette.days, wholePath, tripStops],
  );

  // One line per leg (road, rail, ferry or flight). flightIndex ties a line
  // to the flyover's sequence; -1 = never flown. In Actual mode the planned
  // days stay underneath, faded.
  const routesCollection: GeoJSON.FeatureCollection = useMemo(() => routeFeatures([
    // A whole-trip playback draws its city-to-city route; day paths of one stop draw nothing.
    ...(!actualMode && wholePath ? flightPaths : dayPaths).map((d, i) => ({ path: d.path, color: d.color, flightIndex: actualMode ? -1 : i, faded: actualMode })),
    ...(actualMode ? [{ path: actualPath, color: palette.actual, flightIndex: 0, faded: false }] : []),
  // A multi-city trip draws its city-to-city legs itself, by how they travelled (city-legs below): its day routes keep
  // only the hops within a city, so a move day doesn't draw a second, straight line between two cities.
  ], cityMode ? { skipLegsOverMeters: CITY_HOP_METERS } : {}), [dayPaths, actualMode, actualPath, palette.actual, wholePath, flightPaths, cityMode]);

  // Markers are native views — only worth their cost close in. Tracked as a
  // boolean flipped at the threshold, not the live zoom, so a pinch doesn't
  // re-render the map every frame.
  const [closeIn, setCloseIn] = useState(false);
  const handleCameraChanged = useCallback((state: { properties: { zoom: number } }) => {
    const next = state.properties.zoom >= MARKER_MIN_ZOOM;
    setCloseIn((prev) => (prev === next ? prev : next));
  }, []);
  // Actual mode shows only the stops that were visited.
  const shownStops = actualMode ? actualStops : grounded;
  const visibleMarkers = markerStops(closeIn ? MARKER_MIN_ZOOM : 0, shownStops, selected?.dayId ?? null);
  const visibleDots = overviewDots(closeIn, shownStops);

  // ── Flyover (AllTrails-style) ────────────────────────────────────────────
  // Day by day, each route draws itself while the camera follows the
  // drawing head. Pacing and day changes live in utils/flyover (tested);
  // this only runs the clock and moves the camera.
  // Sent only when it changes — a new object every flyover tick re-applied the whole config each second.
  // Daylight always on the trip map: switching to day only for a flyover flashed night→day→night.
  const basemapConfig_ = useMemo(() => basemapConfig('day', flying || cityActive), [flying, cityActive]);
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
  }, []);

  // A day with fewer than two stops has no path: duration 0, skipped.
  const durations = useMemo(
    () => flightPaths.map((d) => (d.path.coordinates.length > 1 ? dayDurationMs(d.path.meters) : 0)),
    [flightPaths],
  );
  const canFly = durations.some((d) => d > 0);
  // Where each stop sits on its day's line — the reducer rests the head on each.
  const stopFractions = useMemo(() => flightPaths.map((d) => d.path.stopFractions), [flightPaths]);


  // Members' photos at each stop, loaded once a playback starts — or the trip video's sheet opens, so the film
  // can be timed around them (utils/playback stopPhotos).
  const photosByStop = useStopPhotos({
    tripId,
    stops: tripStops.map((st) => ({ id: st.activity.id, dayId: st.dayId, placeId: st.activity.placeId || null })),
    memberUids: memberUids ?? [],
    organizerUid: organizerUid ?? null,
    enabled: flying || cityMode || film !== 'idle',
  });
  // The director plans each flown day as a few seamless camera shots (utils/flyoverDirector, tested).
  const directorDays = useMemo<DirectorDay[]>(() => flightPaths.map((d) => {
    const meta = days.find((x) => x.id === d.dayId);
    return {
      dayId: d.dayId, dayNumber: meta?.dayNumber ?? 1, label: meta?.title ?? null, city: dayCities[d.dayId] ?? null,
      stops: d.stops.map((st) => {
        // Each stop carries its own day: whole-trip and actual paths span many days (final review I3).
        const sd = days.find((x) => x.id === st.dayId);
        return { id: st.activity.id, name: st.activity.placeName || st.activity.title, type: st.activity.type, lat: st.lat, lng: st.lng,
          photoCount: (photosByStop[st.activity.id] ?? []).length, dayNumber: sd?.dayNumber, dayLabel: sd?.title ?? null, dayCity: dayCities[st.dayId] ?? null };
      }),
      path: { coordinates: d.path.coordinates, stopFractions: d.path.stopFractions, meters: d.path.meters, legs: d.path.legs.map((l) => ({ travel: l.travel, startFraction: l.startFraction, endFraction: l.endFraction, meters: l.meters })) },
    };
  }), [flightPaths, days, dayCities, photosByStop]);
  const directorPlan = useMemo(() => directFlyover(directorDays, { long: longTrip, film: filming }), [directorDays, longTrip, filming]);

  // City-by-city plan: each city's best photos (video: only on trips you're on, like filmPhotos), then timed phases.
  const cityPhotosPlanned = useMemo(() => photosPerCity(
    playCities, days,
    tripStops.map((st) => ({ id: st.activity.id, dayId: st.dayId, placeId: st.activity.placeId || null, name: st.activity.placeName || st.activity.title, order: st.activity.order ?? 0 })),
    filming && !canEdit ? {} : photosByStop,
    photoLimit(filming, playCities.length),
  ), [playCities, days, tripStops, photosByStop, filming, canEdit]);
  const freshCityPlan = useMemo(() => cityPlan(playCities, legModesDoc, cityPhotosPlanned, filming), [playCities, legModesDoc, cityPhotosPlanned, filming]);
  // Frozen while it plays: photos or leg modes arriving mid-playback would shift every phase under the running clock
  // (the camera and cards would jump). A new play takes the latest plan.
  const [lockedCityPlan, setLockedCityPlan] = useState<typeof freshCityPlan | null>(null);
  useEffect(() => {
    if (!cityActive) setLockedCityPlan(null);
    else setLockedCityPlan((cur) => cur ?? freshCityPlan);
  }, [cityActive, freshCityPlan]);
  const cityPlanned = (cityActive && lockedCityPlan) || freshCityPlan;
  const cityLegLines = useMemo(
    () => playCities.slice(1).map((to, i) => {
      const leg = cityPlanned.phases.find((p) => p.kind === 'leg' && p.from === i);
      return cityLegLine(playCities[i], to, leg && leg.kind === 'leg' ? leg.mode : 'car');
    }),
    [playCities, cityPlanned],
  );
  const cityNow = cityMode ? phaseAt(cityPlanned, clock.ms) : null;
  // Which legs are drawn — the whole route in the opening and the end, else those travelled. The GeoJSON is rebuilt
  // only when that changes, not on every clock tick.
  const shownKey = !cityMode ? '' : cityActive ? legsShown(cityPlanned, clock.ms, cityLegLines.length).join('') : '1'.repeat(cityLegLines.length);
  const cityLegsShape = useMemo<GeoJSON.FeatureCollection>(() => ({
    type: 'FeatureCollection',
    features: cityLegLines.map((coords, i) => ({
      type: 'Feature',
      properties: { shown: shownKey[i] === '1' ? 1 : 0, color: palette.days[i % palette.days.length] },
      geometry: { type: 'LineString', coordinates: coords },
    })),
  }), [cityLegLines, shownKey, palette.days]);
  const playing = flying || cityActive;
  const cityCardText = !cityNow ? '' : (() => {
    const ph = cityNow.phase;
    if (ph.kind === 'opening') return cityEyebrow(playCities, days.length);
    if (ph.kind === 'arrive' || ph.kind === 'photo') return arriveCard(playCities[ph.city], ph.city === playCities.length - 1);
    if (ph.kind === 'circle') return circleCard(playCities[ph.city]);
    if (ph.kind === 'leg') return legCard(ph.mode, playCities[ph.to], ph.km);
    return '';
  })();

  // The city clock: ~30 ticks a second, capped like the flyover's so a busy frame can't skip a city.
  useEffect(() => {
    if (clock.status !== 'playing') return;
    let frame = 0;
    let last = Date.now();
    const loop = () => {
      const now = Date.now();
      if (now - last >= 33) {
        clockDispatch({ type: 'tick', dt: Math.min(100, now - last), totalMs: cityPlanned.totalMs });
        last = now;
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [clock.status, cityPlanned.totalMs]);

  // The camera follows the plan: a short linear move every 250 ms to where cityCamera (a pure function of time) says
  // it should be a beat from now — so a pause or a pill tap never makes it jump.
  const lastCitySend = useRef(0);
  useEffect(() => {
    if (!cityMode || clock.status !== 'playing') return;
    const now = Date.now();
    if (now - lastCitySend.current < 250) return;
    lastCitySend.current = now;
    const cam = cityCamera(cityPlanned, playCities, cityLegLines, clock.ms + 250);
    cameraRef.current?.setCamera({ centerCoordinate: cam.center, zoomLevel: cam.zoom, pitch: cam.pitch, heading: cam.bearing, animationDuration: 250, animationMode: 'linearTo' });
  }, [cityMode, clock.status, clock.ms, cityPlanned, playCities, cityLegLines, cameraRef]);

  // Each city's prints (and the next city's) load as it arrives, so none pops in half-drawn.
  const arrivingCity = cityActive && cityNow?.phase.kind === 'arrive' ? cityNow.phase.city : -1;
  useEffect(() => {
    if (arrivingCity < 0) return;
    const urls = [...(cityPhotosPlanned[arrivingCity] ?? []), ...(cityPhotosPlanned[arrivingCity + 1] ?? [])].map((ph) => ph.url);
    // expo-image's own cache — the print draws with expo-image, so react-native's prefetch wouldn't warm it.
    if (urls.length) ExpoImage.prefetch(urls, 'disk').catch(() => false);
  }, [arrivingCity, cityPhotosPlanned]);

  // Photos in the video only on trips you're on (owner, 2026-10-25): a video leaves Supernova, and someone
  // else's photos shouldn't go with it.
  const filmPhotos = useMemo(
    () => (canEdit ? pickFilmPhotos(flightPaths.map((d) => ({ dayId: d.dayId, stopIds: d.stops.map((st) => st.activity.id) })), photosByStop) : new Set<string>()),
    [canEdit, flightPaths, photosByStop],
  );
  // The director drives the clock: per-day intros, dwells only at features, and per-stretch speeds (profiles) that the
  // camera's glide segments share, so the drawing head and the camera stay on one timeline.
  const tickDurations = useMemo(() => directorPlan.days.map((p, i) => ((flightPaths[i]?.path.coordinates.length ?? 0) > 1 ? Math.max(1, p.glideMs) : 0)), [directorPlan, flightPaths]);
  const tickTiming = useMemo<FlyoverTiming>(() => ({
    introMs: DEFAULT_TIMING.introMs, dwellMs: 0, legMinMs: 0,
    intros: directorPlan.days.map((p) => p.introMs),
    dwells: directorPlan.days.map((p) => p.dwells),
    profiles: directorPlan.days.map((p) => p.profile),
  }), [directorPlan]);
  // Play, the day pills and the video start the clock with the director's timing (per-day intros). Read through a ref:
  // the video starts from a timer set before filming mode — and its plan — switched on.
  const tickTimingRef = useRef(tickTiming);
  tickTimingRef.current = tickTiming;


  useEffect(() => {
    if (flyover.status !== 'playing') return;
    let frame = 0;
    let last = Date.now();
    // ~30 ticks a second: smooth enough for a line growing over seconds,
    // and half the re-renders of running on every frame.
    const loop = () => {
      const now = Date.now();
      if (now - last >= 33) {
        // Capped: a busy frame (3D tiles loading) handed the reducer a second at once and it skipped past
        // stops and whole days. Falling behind now slows the flyover a little instead.
        dispatch({ type: 'tick', dt: Math.min(100, now - last), durations: tickDurations, stopFractions, timing: tickTiming });
        last = now;
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [flyover.status, tickDurations, stopFractions, tickTiming]);

  // Camera (flyover director): a glide is a few long linearTo segments, each sent once as the drawing head enters it,
  // timed to the head's own pace (the reducer reads the same speed profile). Resuming mid-glide resends the segment under
  // the head with its remaining time, so a pause never makes the camera jump.
  const sentSegment = useRef<{ key: string; at: number; left: number }>({ key: '', at: 0, left: 0 });
  useEffect(() => {
    if (flyover.status !== 'playing' || flyover.hold > 0) return;
    const plan = directorPlan.days[flyover.dayIndex];
    if (!plan || !plan.segments.length) return;
    const k = segmentAt(plan.segments, flyover.progress);
    const key = `${flyover.dayIndex}:${k}`;
    const seg = plan.segments[k];
    const expected = Math.min(seg.ms, Math.max(300, seg.ms * Math.max(0, (seg.to - flyover.progress) / (seg.to - seg.from || 1))));
    const sent = sentSegment.current;
    // Resend on entering a segment, or when the camera's schedule and the head have drifted > 300 ms apart (a janky
    // frame slows the head; the camera's animation runs on wall-clock time — final review I4).
    if (sent.key === key && !needsResync(sent.left - (Date.now() - sent.at), expected)) return;
    sentSegment.current = { key, at: Date.now(), left: expected };
    cameraRef.current?.setCamera({
      centerCoordinate: seg.camera.center, zoomLevel: seg.camera.zoom, pitch: seg.camera.pitch, heading: seg.camera.bearing,
      animationDuration: expected, animationMode: seg.move,
    });
  }, [flyover.status, flyover.dayIndex, flyover.progress, flyover.hold, directorPlan, cameraRef]);
  useEffect(() => {
    if (flyover.status !== 'playing' || flyover.hold > 0) sentSegment.current = { key: '', at: 0, left: 0 };
    // Paused mid-glide: hold the camera where the line is, instead of letting a 4 s move fly on (final review I2).
    if (flyover.status === 'paused' && flyover.hold <= 0) {
      const plan = directorPlan.days[flyover.dayIndex];
      if (plan?.segments.length) {
        const c = cameraAt(plan.segments, flyover.progress, plan.establish.camera);
        cameraRef.current?.setCamera({ centerCoordinate: c.center, zoomLevel: c.zoom, pitch: c.pitch, heading: c.bearing, animationDuration: 250, animationMode: 'easeTo' });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on pause and hold changes, not every tick
  }, [flyover.status, flyover.hold > 0]);

  // The leg being drawn, and how far along it the head is.
  const flyPath = flightPaths[flyover.dayIndex]?.path;
  const curLeg = flying && flyPath ? legAtProgress(flyPath, flyover.progress) : -1;
  const activeLeg = flyPath && curLeg >= 0 ? flyPath.legs[curLeg] : undefined;
  const legT = activeLeg
    ? Math.min(1, Math.max(0, (flyover.progress - activeLeg.startFraction) / (activeLeg.endFraction - activeLeg.startFraction || 1)))
    : 0;

  // Route styles change only at day and leg boundaries — memoised so the
  // flyover's per-tick re-render doesn't re-send them to the map. While
  // flying, earlier days and earlier legs of today are drawn; the rest wait.
  const routeStyles = useMemo(() => {
    const shown = flying
      ? ['any',
          ['<', ['get', 'flightIndex'], flyover.dayIndex],
          ['all', ['==', ['get', 'flightIndex'], flyover.dayIndex], ['<', ['get', 'legIdx'], curLeg]]]
      : true;
    // City-by-city playback draws its own city-to-city legs; the day routes stay mounted (the satellite layer is placed
    // under them) but invisible.
    const opacity = (full: number, faded: number) =>
      (cityActive ? 0 : ['case', ['get', 'faded'], faded, flying ? ['case', shown, full, 0] : full]);
    const base = { lineColor: ['get', 'color'], lineEmissiveStrength: 1, lineOcclusionOpacity: 0.6 };
    return {
      casing: { ...base, lineWidth: 9, lineOpacity: opacity(0.22, 0.06), lineBlur: 4, lineCap: 'round', lineJoin: 'round' },
      road: { ...base, lineWidth: ['interpolate', ['linear'], ['zoom'], 8, 3, 16, 6], lineOpacity: opacity(0.95, 0.25), lineCap: 'round', lineJoin: 'round' },
      // Rail: long dashes. Ferry: a dotted wake across the water.
      rail: { ...base, lineWidth: 3.5, lineOpacity: opacity(0.95, 0.25), lineDasharray: [2, 1.2] },
      ferry: { ...base, lineWidth: 4, lineOpacity: opacity(0.95, 0.25), lineDasharray: [0.2, 1.8], lineCap: 'round' },
      // A flight's ground track, faint, under the lifted arc.
      flightShadow: { ...base, lineWidth: 1.5, lineOpacity: opacity(0.35, 0.1), lineDasharray: [1, 2.5] },
      // The arc itself rises off the ground: lineZOffset peaks at `alt` mid-leg.
      flight: {
        ...base,
        lineWidth: 3,
        lineOpacity: opacity(0.95, 0.25),
        lineCap: 'round',
        lineElevationReference: 'sea',
        lineZOffset: ['*', ['get', 'alt'], 4, ['line-progress'], ['-', 1, ['line-progress']]],
      },
    // Built from composed expressions the Mapbox types can't follow; each
    // is a valid style-spec expression (checked on device).
    } as unknown as Record<'casing' | 'road' | 'rail' | 'ferry' | 'flightShadow' | 'flight', LineLayerStyle>;
  }, [flying, flyover.dayIndex, curLeg, cityActive]);

  // Only the leg under the drawing head is trimmed, so each one draws itself
  // in turn (lineTrimOffset hides [t, 1]; needs lineMetrics on the source).
  const activeFilter = useMemo(
    () => ['all', ['==', ['get', 'flightIndex'], flying ? flyover.dayIndex : -2], ['==', ['get', 'legIdx'], curLeg]],
    [flying, flyover.dayIndex, curLeg],
  );

  // The vehicle riding the current leg — a plane, train or boat — rising and
  // landing with the arc on a flight.
  const vehicleCollection: GeoJSON.FeatureCollection = useMemo(() => {
    // Flights only: a plane has to ride the lifted arc, which needs symbolZOffset.
    if (!flying || !flyPath || !activeLeg || activeLeg.travel !== 'flight') {
      return { type: 'FeatureCollection', features: [] };
    }
    const legCoords = flyPath.coordinates.slice(activeLeg.from, activeLeg.to + 1);
    const { point, bearing } = pointAlongPath(legCoords, legT);
    const z = activeLeg.travel === 'flight' ? flightAltitudeMeters(activeLeg.meters) * 4 * legT * (1 - legT) : 0;
    return {
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        geometry: { type: 'Point', coordinates: point },
        properties: { icon: `vehicle-${activeLeg.travel}`, bearing: activeLeg.travel === 'flight' ? bearing : 0, z },
      }],
    };
  }, [flying, flyPath, activeLeg, legT]);

  // Trains and ferries stay on the ground, so a native marker carries them —
  // the same choice as the stop dots, which render reliably where point
  // layers didn't in testing.
  const groundVehicle = useMemo(() => {
    if (!flying || !flyPath || !activeLeg || !['train', 'ferry', 'cruise', 'bus'].includes(activeLeg.travel)) return null;
    const legCoords = flyPath.coordinates.slice(activeLeg.from, activeLeg.to + 1);
    return { travel: activeLeg.travel, point: pointAlongPath(legCoords, legT).point };
  }, [flying, flyPath, activeLeg, legT]);

  // Where each stop sits on its day's path, so it can appear as the line reaches it.
  const stopProgress = useMemo(() => {
    const m = new Map<string, { dayIndex: number; fraction: number }>();
    flightPaths.forEach((d, dayIndex) => d.stops.forEach((st, i) => {
      // First appearance wins: in highlights a city's last moment also opens the next chapter.
      if (!m.has(st.activity.id)) m.set(st.activity.id, { dayIndex, fraction: d.path.stopFractions[i] ?? 0 });
    }));
    return m;
  }, [flightPaths]);
  const reached = useCallback((stop: GroundedStop) => {
    if (!flying) return true;
    const at = stopProgress.get(stop.activity.id);
    if (!at) return false;
    return at.dayIndex < flyover.dayIndex || (at.dayIndex === flyover.dayIndex && at.fraction <= flyover.progress + 1e-6);
  }, [flying, stopProgress, flyover.dayIndex, flyover.progress]);

  const flyDay = flightPaths[flyover.dayIndex];
  const flyDayMeta = flyDay ? days.find((d) => d.id === flyDay.dayId) : undefined;
  // The stop the head last reached — shown in the card, framed by the camera.
  const flyStop = flying ? flyDay?.stops[flyover.stopIndex] : undefined;
  // The trip video's caption: the day of the stop the flyover is at — right for per-day and whole-trip flyovers alike.
  const filmStopDayId = flyDay?.stops[Math.max(0, flyover.stopIndex)]?.dayId;
  const filmDay = filmStopDayId ? days.find((d) => d.id === filmStopDayId) : undefined;
  const filmCaption = filmDay ? dayCaption(filmDay.dayNumber, dayCities[filmDay.id] ?? null) : null;
  // Resting on a stop picked for the video: its first photo, framed over the map.
  const filmPhotoStop = filming && flyStop && flyover.hold > 0 && filmPhotos.has(flyStop.activity.id) ? flyStop : undefined;
  const filmPhoto = filmPhotoStop && photosByStop[filmPhotoStop.activity.id]?.[0]
    ? { uri: photosByStop[filmPhotoStop.activity.id][0].url, place: filmPhotoStop.activity.placeName || filmPhotoStop.activity.title }
    : null;
  // The shown stop's own day: in Actual mode one path spans every day, so the
  // flight path's day would label every stop "DAY 1".
  const flyStopDay = flyStop ? days.find((d) => d.id === flyStop.dayId) ?? flyDayMeta : flyDayMeta;
  const flyPhoto = flyStop ? photosByStop[flyStop.activity.id]?.[0] ?? null : null;
  const flyPhotoCount = flyStop ? photosByStop[flyStop.activity.id]?.length ?? 0 : 0;
  // While moving between stops: how, and to where ("By train to Budapest").
  const legTo = flying && activeLeg && curLeg >= 0 ? flyDay?.stops[curLeg + 1] : undefined;
  const legLine = legTo && activeLeg && legT > 0 && legT < 1 ? travelLabel(activeLeg.travel, legTo.activity.placeName || legTo.activity.title) : null;
  const playingNow = flyover.status === 'playing';
  // Holds (flyover director): a day's opening — transfer arc, the day framed from above, down to the glide's start, a
  // stop-0 feature — and each feature: in close, an orbit ending at the next glide's zoom so the pull-back is seamless.
  // Each hold remembers how long it was when it began, so a resume continues mid-shot (resumePhases) instead of
  // replaying the opening over the glide (final review I1).
  const holdStartRef = useRef<{ key: string; total: number }>({ key: '', total: 0 });
  const holdKey = `${flyover.dayIndex}:${flyover.stopIndex}:${flyover.progress === 0 ? 'open' : 'stop'}`;
  if (flyover.hold > 0 && holdStartRef.current.key !== holdKey) holdStartRef.current = { key: holdKey, total: flyover.hold };
  const holdElapsed = flyover.hold > 0 ? Math.max(0, holdStartRef.current.total - flyover.hold) : 0;
  useEffect(() => {
    if (!playingNow || flyoverRef.current.hold <= 0) return;
    const plan = directorPlan.days[flyover.dayIndex];
    const day = flightPaths[flyover.dayIndex];
    if (!plan || !day) return;
    const elapsed = Math.max(0, holdStartRef.current.total - flyoverRef.current.hold);
    const cam = (c: { center: [number, number]; zoom: number; pitch: number; bearing: number }, ms: number, mode: 'easeTo' | 'flyTo' | 'linearTo') =>
      cameraRef.current?.setCamera({ centerCoordinate: c.center, zoomLevel: c.zoom, pitch: c.pitch, heading: c.bearing, animationDuration: Math.max(200, ms), animationMode: mode });
    type Phase = { id: string; at: number; ms: number; run: (ms: number) => void };
    const phases: Phase[] = [];
    const featurePhases = (i: number, at0: number) => {
      const st = day.stops[i];
      if (!st) return;
      const hold = plan.featureMs[i] ?? 0;
      const f = day.path.stopFractions[i] ?? 0;
      const next = plan.segments.find((g) => g.from >= f - 1e-9);
      const base = next?.camera.bearing ?? plan.establish.camera.bearing;
      const inMs = Math.min(1200, hold * 0.3);
      phases.push({ id: `in${i}`, at: at0, ms: inMs, run: (ms) => cam({ center: [st.lng, st.lat], zoom: 15.5, pitch: 60, bearing: base - 20 }, ms, 'easeTo') });
      phases.push({ id: `orbit${i}`, at: at0 + inMs, ms: Math.max(300, hold - inMs), run: (ms) => cam({ center: [st.lng, st.lat], zoom: next?.camera.zoom ?? 15, pitch: next?.camera.pitch ?? 55, bearing: base + 20 }, ms, 'easeTo') });
    };
    if (flyover.stopIndex === 0 && flyover.progress === 0) {
      let t = 0;
      if (plan.transfer) { const tr = plan.transfer; phases.push({ id: 'transfer', at: 0, ms: tr.ms, run: (ms) => cam(tr.camera, ms, 'flyTo') }); t += tr.ms; }
      const e = plan.establish;
      if (e.overviewMs > 0) {
        phases.push({ id: 'overview', at: t, ms: e.overviewMs, run: (ms) => {
          if (e.bounds && (e.bounds.ne[0] !== e.bounds.sw[0] || e.bounds.ne[1] !== e.bounds.sw[1])) {
            cameraRef.current?.setCamera({ bounds: e.bounds, padding: { paddingTop: 140, paddingBottom: 260, paddingLeft: 40, paddingRight: 40 }, pitch: 40, heading: e.camera.bearing, animationDuration: Math.max(200, ms), animationMode: 'flyTo' });
          } else cam({ ...e.camera, zoom: 14, pitch: 40 }, ms, 'flyTo');
        } });
        phases.push({ id: 'descend', at: t + e.overviewMs, ms: e.descendMs, run: (ms) => cam(e.camera, ms, 'easeTo') });
      }
      if (plan.features.includes(0)) featurePhases(0, t + e.overviewMs + e.descendMs);
    } else if (plan.features.includes(flyover.stopIndex)) {
      featurePhases(flyover.stopIndex, 0);
    }
    const byId = new Map(phases.map((p) => [p.id, p]));
    const timers = resumePhases(phases.map(({ id, at, ms }) => ({ id, at, ms })), elapsed)
      .map((p) => setTimeout(() => byId.get(p.id)?.run(p.ms), p.delay));
    return () => timers.forEach(clearTimeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per hold start or resume, not per tick
  }, [playingNow, flyover.dayIndex, flyover.stopIndex, filming]);

  // Fits the camera to whatever's grounded — a single stop gets the same
  // deliberate zoom-14 framing used everywhere else for one place (a bounds
  // box collapses to ne === sw for one point, which Mapbox resolves to a
  // near-max zoom, not this); two or more get a bounding-box fit. Shared by
  // the on-open effect below and the resize handler above (a changed
  // viewport means the old camera no longer frames the trip). No-ops with
  // nothing grounded, so callers don't need their own length check.
  const fitAllStops = useCallback(() => {
    if (grounded.length === 0) return;
    if (grounded.length === 1) {
      flyTo(grounded[0].lng, grounded[0].lat, 14);
      return;
    }
    const lats = grounded.map((s) => s.lat);
    const lngs = grounded.map((s) => s.lng);
    flyToBounds([Math.max(...lngs), Math.max(...lats)], [Math.min(...lngs), Math.min(...lats)]);
  }, [grounded, flyTo, flyToBounds]);

  // ── Load health (utils/mapLoadHealth) ────────────────────────────────────
  // A map whose downloads fail sits on coarse tiles until Mapbox's retry back-off
  // runs out (minutes on build 32). Record why, and offer a Retry that rebuilds it.
  const [mapKey, setMapKey] = useState(0);
  const [showRetry, setShowRetry] = useState(false);
  const health = useRef({ openedAtMs: Date.now(), loadedAtMs: null as number | null, errorCount: 0, sent: new Set<string>() });
  useEffect(() => {
    health.current = { openedAtMs: Date.now(), loadedAtMs: null, errorCount: 0, sent: new Set() };
    setShowRetry(false);
    const t = setTimeout(() => setShowRetry(shouldShowMapRetry({ ...health.current, nowMs: Date.now() })), MAP_STALL_MS);
    return () => clearTimeout(t);
  }, [mapKey]);
  const handleMapLoaded = useCallback(() => {
    if (health.current.loadedAtMs == null) health.current.loadedAtMs = Date.now();
    setShowRetry(shouldShowMapRetry({ ...health.current, nowMs: Date.now() }));
  }, []);
  const handleMapLoadingError = useCallback((event: unknown) => {
    const e = parseMapLoadError(event);
    if (!e) return;
    const h = health.current;
    h.errorCount += 1;
    if (shouldReportMapError(h.sent, e)) {
      reportMapError(e, { tripId, basemap, flying: flyoverRef.current.status === 'playing', msSinceOpen: Date.now() - h.openedAtMs });
    }
    setShowRetry(shouldShowMapRetry({ ...h, nowMs: Date.now() }));
  }, [tripId, basemap]);
  const handleRetryMap = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    dispatch({ type: 'stop' });
    clockDispatch({ type: 'stop' });
    setMapKey((k) => k + 1);
    // The rebuilt map starts at the default camera; frame the trip again once it's there.
    setTimeout(fitAllStops, 400);
  }, [fitAllStops]);

  const handlePlay = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    // Reduce Motion: routes are already fully drawn — just frame the trip.
    if (reduceMotion) {
      fitAllStops();
      return;
    }
    setSelected(null);
    setPickerOpen(false);
    if (cityMode) {
      clockDispatch(clock.status === 'playing' ? { type: 'pause' } : { type: 'play' });
      return;
    }
    dispatch(flyover.status === 'playing' ? { type: 'pause' } : { type: 'play', timing: tickTimingRef.current });
  }, [reduceMotion, fitAllStops, flyover.status, cityMode, clock.status]);

  const handleStopFlyover = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    dispatch({ type: 'stop' });
    clockDispatch({ type: 'stop' });
    fitAllStops();
  }, [fitAllStops]);

  // ── Trip video ────────────────────────────────────────────────────────────
  const placedStopCount = grounded.length;
  // Asked once, not per render (the flyover re-renders ~30 times a second).
  const recorderAvailable = useMemo(() => {
    if ((Platform.OS !== 'ios' && Platform.OS !== 'android') || !ScreenRecorder) return false;
    try { return ScreenRecorder.isAvailable(); } catch { return false; }
  }, []);
  const canRecord = recorderAvailable && (canFly || cityMode) && placedStopCount >= 2;
  const rootRef = useRef<View>(null);
  // Android draws this view over every captured map frame (spec 2026-10-25-android-trip-video-design.md).
  const overlayRef = useRef<View>(null);
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);
  const filmTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const filmRef = useRef<FilmState>('idle');
  filmRef.current = film;
  const clearFilmTimers = () => { filmTimers.current.forEach(clearTimeout); filmTimers.current = []; };

  // Everything back as it was — on success, cancel, error or leaving the screen.
  const finishFilm = useCallback(() => {
    clearFilmTimers();
    StatusBar.setHidden(false, 'fade');
    dispatch({ type: 'stop' });
    clockDispatch({ type: 'stop' });
    setFilm('idle');
    fitAllStops();
  }, [fitAllStops]);

  const cancelFilm = useCallback(() => {
    // 'saving': the video is being finished — let it finish (a cancel would race stop()).
    if (filmRef.current === 'idle' || filmRef.current === 'confirm' || filmRef.current === 'saving') return;
    ScreenRecorder?.cancel().catch(() => {});
    finishFilm();
  }, [finishFilm]);

  const openVideo = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setFilmError(null);
    setFilm('confirm');
  }, []);

  const closeVideo = useCallback(() => setFilm('idle'), []);

  // Once, as soon as the trip can be filmed (its stops load after mount).
  const startedWithVideo = useRef(false);
  useEffect(() => {
    if (!startWithVideo || startedWithVideo.current || !canRecord) return;
    startedWithVideo.current = true;
    setFilm('confirm');
  }, [startWithVideo, canRecord]);

  // The video starts whichever playback this trip uses (read through a ref: it fires from a timer).
  const startPlaybackRef = useRef(() => {});
  startPlaybackRef.current = () => (cityMode ? clockDispatch({ type: 'play' }) : dispatch({ type: 'play', timing: tickTimingRef.current }));

  const recordVideo = useCallback(async () => {
    if (!ScreenRecorder) return;
    // Close the sheet first, so its slide-out isn't in the video.
    setFilm('starting');
    setFilmError(null);
    await new Promise((r) => setTimeout(r, 400));
    if (!mountedRef.current || filmRef.current !== 'starting') return;
    // The video's photos load into expo-image's disk cache (what FilmOverlay draws from) before recording, so prints
    // appear on cue. A city video shows each city's first photos at the film's limit. Up to 8 s; one that's still
    // loading just skips its print (FilmOverlay shows a print only once it has drawn).
    const urls = cityMode
      ? cityPhotosPlanned.flatMap((ps) => ps.slice(0, photoLimit(true, playCities.length))).map((ph) => ph.url)
      : [...filmPhotos].map((id) => photosByStop[id]?.[0]?.url).filter((u): u is string => !!u);
    if (urls.length) {
      await Promise.race([ExpoImage.prefetch(urls, 'disk').catch(() => false), new Promise((r) => setTimeout(r, 8000))]);
      if (!mountedRef.current || filmRef.current !== 'starting') return;
    }
    if (Platform.OS === 'android') {
      // Android copies the map's frames and draws the film overlay on top, so the overlay must exist first:
      // enter film mode (chrome hidden, overlay mounted), wait for it to be laid out, then start.
      setSelected(null);
      setPickerOpen(false);
      StatusBar.setHidden(true, 'fade');
      dispatch({ type: 'stop' });
      clockDispatch({ type: 'stop' });
      fitAllStops();
      setFilm('opening');
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));
      // Read fresh: the state changes while we wait (TypeScript narrowed it to 'starting' above).
      if (!mountedRef.current || (filmRef.current as FilmState) !== 'opening') return;
      const mapTag = rootRef.current ? findNodeHandle(rootRef.current) : null;
      const overlayTag = overlayRef.current ? findNodeHandle(overlayRef.current) : null;
      try {
        if (!mapTag || !overlayTag) throw new Error('views not ready');
        await ScreenRecorder.startViews(mapTag, overlayTag);
      } catch {
        if (!mountedRef.current) return;
        finishFilm();
        setFilmError("Couldn't start the video. Try again.");
        setFilm('confirm');
        return;
      }
      if (!mountedRef.current || (filmRef.current as FilmState) !== 'opening') {
        ScreenRecorder.cancel().catch(() => {});
        return;
      }
      filmTimers.current.push(setTimeout(() => {
        startPlaybackRef.current();
        setFilm('flying');
      }, FILM_OPENING_MS));
      return;
    }
    // Frames are cropped to the map: the trip page is a sheet, and ReplayKit records the whole window.
    const rect = await new Promise<{ x: number; y: number; w: number; h: number }>((resolve) => {
      if (!rootRef.current) return resolve({ x: 0, y: 0, w: 0, h: 0 });
      rootRef.current.measureInWindow((x, y, w, h) => resolve({ x, y, w, h }));
    });
    try {
      await ScreenRecorder.start(rect.x, rect.y, rect.w, rect.h, Dimensions.get('window').width);
    } catch {
      if (!mountedRef.current) return;
      setFilmError("Recording wasn't allowed. Try again when you're ready.");
      setFilm('confirm');
      return;
    }
    // Cancelled or left while iOS was asking for permission: stop the capture that just began, change nothing else.
    if (!mountedRef.current || filmRef.current !== 'starting') {
      ScreenRecorder.cancel().catch(() => {});
      return;
    }
    setSelected(null);
    setPickerOpen(false);
    StatusBar.setHidden(true, 'fade');
    dispatch({ type: 'stop' });
    clockDispatch({ type: 'stop' });
    fitAllStops();
    setFilm('opening');
    filmTimers.current.push(setTimeout(() => {
      startPlaybackRef.current();
      setFilm('flying');
    }, FILM_OPENING_MS));
  }, [fitAllStops, filmPhotos, photosByStop, finishFilm, cityMode, cityPhotosPlanned, playCities.length]);

  // The flyover finished: end card, then the file, then the share sheet.
  useEffect(() => {
    if (film !== 'flying' || (cityMode ? clock.status !== 'done' : flyover.status !== 'done')) return;
    setFilm('end');
    filmTimers.current.push(setTimeout(async () => {
      setFilm('saving');
      let uri: string | null = null;
      try {
        uri = await ScreenRecorder!.stop();
      } catch {
        uri = null;
      }
      finishFilm();
      if (!uri) return;
      if (!mountedRef.current) { ScreenRecorder?.discard(uri); return; }
      try {
        if (Platform.OS === 'android') await Sharing.shareAsync(uri, { mimeType: 'video/mp4', dialogTitle: 'Share your trip video', UTI: 'public.mpeg-4' });
        else await Share.share({ url: uri });
      } catch {
        // Dismissed or failed: nothing to do but tidy up.
      } finally {
        ScreenRecorder?.discard(uri);
      }
    }, FILM_END_MS));
  }, [film, flyover.status, finishFilm, cityMode, clock.status]);

  // Leaving the screen or the app mid-recording stops it (a leaked capture keeps iOS's red recording indicator on).
  // A ref, so this subscribes once: re-subscribing on every handler change would run the cleanup (and cancel the
  // recording) mid-film.
  const cancelFilmRef = useRef(cancelFilm);
  cancelFilmRef.current = cancelFilm;
  useEffect(() => {
    // 'background' only: iOS's "Allow screen recording?" alert makes the app 'inactive', and cancelling on that
    // stopped the recording the person was agreeing to.
    const sub = AppState.addEventListener('change', (s) => { if (s === 'background') cancelFilmRef.current(); });
    return () => { sub.remove(); cancelFilmRef.current(); };
  }, []);

  const chipLabel = (dayId: string, i: number, dayNumber?: number) => {
    if (dayId === 'trip') return 'Whole trip';
    return `Day ${dayNumber ?? i + 1}`;
  };

  const handleJumpCity = useCallback((i: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    clockDispatch({ type: 'seek', ms: cityPlanned.cityStarts[i] ?? 0 });
  }, [cityPlanned]);

  const handleJumpDay = useCallback((dayIndex: number) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    dispatch({ type: 'jump', dayIndex, timing: tickTimingRef.current });
  }, []);

  const handleMode = useCallback((mode: 'planned' | 'actual') => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    dispatch({ type: 'stop' });
    clockDispatch({ type: 'stop' });
    setSelected(null);
    setMapMode(mode);
    fitAllStops();
  }, [fitAllStops]);

  // Actual-trip totals: distance from the routed legs, stops, and days with a visit.
  const actualTotals = useMemo(() => {
    const km = actualPath.meters / 1000;
    return {
      distance: km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`,
      stops: actualStops.length,
      days: new Set(actualStops.map((st) => st.dayNumber)).size,
    };
  }, [actualPath.meters, actualStops]);

  // City playback finished (outside a video, which takes its own end): stop and pull back to the whole trip.
  useEffect(() => {
    if (clock.status === 'done' && !filming) {
      clockDispatch({ type: 'stop' });
      fitAllStops();
    }
  }, [clock.status, filming, fitAllStops]);

  // Finished: pull back to the whole trip.
  useEffect(() => {
    if (flyover.status === 'done') {
      fitAllStops();
      dispatch({ type: 'stop' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on reaching 'done'
  }, [flyover.status]);

  // Fit the camera to all grounded stops on open — or fly straight to a
  // specific one if we arrived here via "show on map" from the timeline.
  useEffect(() => {
    if (grounded.length === 0) return;
    const timer = setTimeout(() => {
      if (focusActivityId) {
        const focused = grounded.find((s) => s.activity.id === focusActivityId);
        if (focused) {
          flyTo(focused.lng, focused.lat, 15.5);
          setSelected(focused);
          return;
        }
      }
      fitAllStops();
      // Only re-fit when the stop SET changes, not on every focus/fly helper identity change
    }, 300);
    return () => clearTimeout(timer);
  }, [grounded, focusActivityId]);

  // Day-cycling (arriving at a stop via "show on map" or a pin tap should
  // let you step through the REST of that day without leaving the map) —
  // derived fresh from the selected stop's own dayId + grounded's existing
  // stopNumber order, not separately tracked state.
  const dayStops = useMemo(() => {
    if (!selected) return [];
    return grounded
      .filter((s) => s.dayId === selected.dayId)
      .sort((a, b) => a.stopNumber - b.stopNumber);
  }, [grounded, selected]);
  const dayStopIndex = selected ? dayStops.findIndex((s) => s.activity.id === selected.activity.id) : -1;

  const goToDayStop = useCallback(
    (index: number) => {
      const stop = dayStops[index];
      if (!stop) return;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      flyTo(stop.lng, stop.lat, 15.5);
      setSelected(stop);
    },
    [dayStops, flyTo],
  );

  // A trip stop and an ambient Standard POI can occupy the same spot on
  // screen — Standard's own POI label for a place we've already added
  // doesn't disappear just because we drew our own pin on top of it. Near a
  // known stop, the trip's stop must win: the same real place should never
  // render as two different cards. "Near" is decided two ways, cheapest
  // first:
  const OWN_PIN_PROXIMITY_PX = 28; // pin circleRadius(11) * 2 + finger/label slop

  const findOwnStopNearTap = useCallback(
    async (
      screenPointX: number,
      screenPointY: number,
      collection: GeoJSON.FeatureCollection | undefined,
    ): Promise<GroundedStop | undefined> => {
      // 1. Exact hit — the tap landed directly on our own circle/number
      //    feature (only our features carry `activityId`).
      const ownFeature = collection?.features?.find((f) => f.properties?.activityId);
      if (ownFeature) {
        return grounded.find((s) => s.activity.id === (ownFeature.properties?.activityId as string));
      }
      if (grounded.length === 0 || !mapRef.current) return undefined;

      // 2. Near miss — project every stop to its current screen position
      //    (no network call, just the map's own coordinate transform) and
      //    check Euclidean pixel distance. Catches a slightly-off tap, or
      //    Standard rendering its own POI label a few px from where we
      //    placed the pin.
      const projected = await Promise.all(
        grounded.map(async (stop) => ({
          stop,
          point: await mapRef.current!.getPointInView([stop.lng, stop.lat]),
        })),
      );
      let closest: { stop: GroundedStop; distance: number } | null = null;
      for (const { stop, point } of projected) {
        const dx = point[0] - screenPointX;
        const dy = point[1] - screenPointY;
        const distance = Math.sqrt(dx * dx + dy * dy);
        if (!closest || distance < closest.distance) closest = { stop, distance };
      }
      return closest && closest.distance <= OWN_PIN_PROXIMITY_PX ? closest.stop : undefined;
    },
    [grounded],
  );

  const selectOwnStop = useCallback(
    (stop: GroundedStop) => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      // Tapping a stop takes the map back from a playing or paused flyover.
      dispatch({ type: 'stop' });
      setSelected(stop);
      setTappedPlace(null);
      flyTo(stop.lng, stop.lat, 15.5);
    },
    [flyTo],
  );

  // Single unified tap handler for the whole map: query whatever's rendered
  // at the tap point and decide what it is. Deliberately ONE handler (not a
  // ShapeSource-level onPress for our pins PLUS a separate MapView-level
  // onPress for ambient POIs) — with two competing handlers, the same tap
  // could fire both, double-handling it.
  const handleMapPress = useCallback(
    async (feature: GeoJSON.Feature<GeoJSON.Point, ScreenPointPayload>) => {
      const { screenPointX, screenPointY } = feature.properties;
      // Same 44pt rect usePoiTapResolver queries (tapBbox) — not a bare
      // point. A near-miss 28-44pt from a trip stop used to fail this exact
      // -hit check on the tighter point query, fall through to the ambient
      // POI path below, and spend a billed Text Search whose result the
      // matchingStop check further down would just discard anyway.
      const collection = await mapRef.current?.queryRenderedFeaturesInRect(
        tapBbox(screenPointX, screenPointY),
      );

      const nearbyOwnStop = await findOwnStopNearTap(screenPointX, screenPointY, collection);
      if (nearbyOwnStop) {
        selectOwnStop(nearbyOwnStop);
        return;
      }

      // Ambient Standard POI → resolve via Google, offer to add. Editors only:
      // anyone else can't write an activity anyway, so there's no reason to
      // spend a Places call resolving one for them.
      if (!canEdit) return;
      // resolvePoiTap can reject: Google Text Search throws on a network
      // failure and (deliberately) on any non-2xx, so a rate limit or a
      // provider outage arrives here as an exception. Swallow it into the
      // same dead-end a miss produces rather than letting it escape as an
      // unhandled rejection out of MapView's onPress.
      let resolved: EnrichedPlace | null = null;
      try {
        resolved = await resolvePoiTap(mapRef, feature);
      } catch (err) {
        console.error('[TripMapView] POI resolution failed:', err);
        return;
      }
      if (!resolved) return;

      // Neither the exact-feature nor pixel-proximity check caught it, but
      // the place Google resolved to might STILL be one of the trip's
      // existing stops (its rendered label can sit further from our pin
      // than the threshold covers). This costs nothing extra — resolvePoiTap
      // already ran once, cache-first, same as any other tap — it's purely
      // a local check against stops already in memory. Not a bare placeId
      // comparison: most stops are Mapbox-grounded and carry no placeId, so
      // identity alone would miss the majority case and offer "Add to trip"
      // for a stop the trip already has. See findStopMatchingPlace.
      const matched = findStopMatchingPlace(
        grounded.map((s) => ({ placeId: s.activity.placeId, lat: s.lat, lng: s.lng, stop: s })),
        resolved,
      );
      if (matched) {
        selectOwnStop(matched.stop);
        return;
      }

      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      setSelected(null);
      setTappedPlace(resolved);
      showPoiSheet();
    },
    [grounded, findOwnStopNearTap, selectOwnStop, canEdit, resolvePoiTap, showPoiSheet],
  );

  const writeActivity = useCallback(
    async (place: EnrichedPlace, dayId: string) => {
      setAdding(true);
      try {
        await addActivity(tripId, dayId, placeToTripActivity(place));
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      } catch (err) {
        console.error('[TripMapView] add from map failed:', err);
      } finally {
        setAdding(false);
      }
    },
    [tripId, addActivity],
  );

  const handleAddToTripFromMap = useCallback(
    async (place: EnrichedPlace) => {
      if (adding) return;
      if (days.length === 0) {
        // First day of the trip always starts at the first (primary) destination.
        const dayId = await addDay(tripId, { dayNumber: 1, destinationIndex: 0, date: null, title: '', notes: '' });
        await writeActivity(place, dayId);
        hidePoiSheet();
        return;
      }
      if (days.length === 1) {
        await writeActivity(place, days[0].id);
        hidePoiSheet();
        return;
      }
      // Multiple days — the map shows the whole trip at once, so unlike
      // AddStopSheet (scoped to one day already) we need to ask.
      setPendingPlace(place);
      setDayPickerVisible(true);
    },
    [adding, days, tripId, addDay, writeActivity, hidePoiSheet],
  );

  const handleDayPicked = useCallback(
    async (dayId: string) => {
      if (!pendingPlace) return;
      await writeActivity(pendingPlace, dayId);
      setDayPickerVisible(false);
      setPendingPlace(null);
      hidePoiSheet();
    },
    [pendingPlace, writeActivity, hidePoiSheet],
  );

  const handleCloseDayPicker = useCallback(() => {
    setDayPickerVisible(false);
    setPendingPlace(null);
  }, []);

  const handleLocateAll = useCallback(async () => {
    if (locatingAll) return;
    setLocatingAll(true);
    try {
      // Sequential, not parallel — this is an explicit bulk action the user
      // opted into, but there's no reason to burst N Text Searches at once.
      for (const stop of pendingUngrounded) {
        await onLocateStop(stop.activity, stop.dayId);
      }
    } finally {
      setLocatingAll(false);
    }
  }, [pendingUngrounded, onLocateStop, locatingAll]);

  const handleViewInTimeline = useCallback(() => {
    if (!selected || !onViewInTimeline) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onViewInTimeline(selected.activity.id);
  }, [selected, onViewInTimeline]);

  const handleOpenJournal = useCallback(() => {
    if (!selected || !onOpenJournal) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onOpenJournal(selected.activity, selected.dayId);
  }, [selected, onOpenJournal]);

  const handleToggleSelectedVisited = onToggleVisited && selected
    ? () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        onToggleVisited(selected.activity, selected.dayId);
      }
    : undefined;

  return (
    <View ref={rootRef} collapsable={false} style={styles.container}>
      <MapView
        key={mapKey}
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        styleURL="mapbox://styles/mapbox/standard"
        projection="mercator"
        onPress={handleMapPress}
        onCameraChanged={handleCameraChanged}
        onDidFinishLoadingMap={handleMapLoaded}
        onMapIdle={handleMapLoaded}
        onMapLoadingError={handleMapLoadingError as never}
        // Mapbox ToS requires the wordmark + attribution on-map
        logoEnabled
        logoPosition={{ bottom: 24, left: 8 }}
        attributionEnabled
        attributionPosition={{ bottom: 24, right: 8 }}
        compassEnabled={false}
        scaleBarEnabled={false}
      >
        <StyleImport
          id="basemap"
          existing
          // Every 3D detail on the map basemap (landmarks, facades, trees); satellite gets the options it has.
          // Real time-of-day light while browsing; a flyover always plays in daylight (utils/mapLook).
          config={basemapConfig_}
        />
        {/* 3D terrain and sky — part of the map load already paid for, so the
            immersion costs nothing extra. */}
        <RasterDemSource id="terrain-dem" url="mapbox://mapbox.mapbox-terrain-dem-v1" tileSize={514} maxZoomLevel={14}>
          <Terrain style={{ exaggeration: 1.4 }} />
        </RasterDemSource>
        <Atmosphere style={{ range: [0.8, 8], horizonBlend: 0.12, starIntensity: 0.12 }} />
        <Camera
          ref={cameraRef}
          defaultSettings={{ centerCoordinate: INITIAL_COORDS, zoomLevel: INITIAL_ZOOM }}
          animationMode="none"
        />

        {/* Custom layers ON TOP of the Standard basemap — these are our own
            curated, already-resolved trip stops, never a filter/style change
            to Standard's own POI layers and never raw unresolved Google data. */}
        {routesCollection.features.length > 0 && (
          <ShapeSource id="trip-routes" shape={routesCollection} lineMetrics>
            {/* A soft wide casing under a crisp line reads as a glowing route
                on both the day and night presets and over terrain. Emissive
                strength 1 keeps Standard's dusk/night lighting from shading
                our own layers near-black. */}
            <LineLayer
              id="trip-routes-casing"
              filter={['in', ['get', 'travel'], ['literal', ['walk', 'drive']]]}
              style={routeStyles.casing}
            />
            <LineLayer
              id="trip-routes-line"
              aboveLayerID="trip-routes-casing"
              filter={['in', ['get', 'travel'], ['literal', ['walk', 'drive']]]}
              style={routeStyles.road}
            />
            <LineLayer id="trip-routes-rail" aboveLayerID="trip-routes-line" filter={['==', ['get', 'travel'], 'train']} style={routeStyles.rail} />
            <LineLayer id="trip-routes-ferry" aboveLayerID="trip-routes-rail" filter={['==', ['get', 'travel'], 'ferry']} style={routeStyles.ferry} />
            <LineLayer id="trip-routes-flight-shadow" aboveLayerID="trip-routes-ferry" filter={['==', ['get', 'travel'], 'flight']} style={routeStyles.flightShadow} />
            <LineLayer id="trip-routes-flight" aboveLayerID="trip-routes-flight-shadow" filter={['==', ['get', 'travel'], 'flight']} style={routeStyles.flight} />
            {/* The leg being drawn. Always mounted, invisible when idle, so the
                flyover never adds or removes layers mid-animation. A flight
                draws its lifted arc; anything else draws along the ground. */}
            <LineLayer
              id="trip-routes-active"
              aboveLayerID="trip-routes-flight"
              filter={['all', activeFilter, ['!=', ['get', 'travel'], 'flight']]}
              style={{
                lineColor: ['get', 'color'],
                lineWidth: ['interpolate', ['linear'], ['zoom'], 8, 4, 16, 7],
                lineCap: 'round',
                lineJoin: 'round',
                lineEmissiveStrength: 1,
                lineOcclusionOpacity: 0.6,
                lineOpacity: flying ? 1 : 0,
                lineTrimOffset: [legT, 1],
              }}
            />
            <LineLayer
              id="trip-routes-active-flight"
              aboveLayerID="trip-routes-active"
              filter={['all', activeFilter, ['==', ['get', 'travel'], 'flight']]}
              style={{
                lineColor: ['get', 'color'],
                lineWidth: 3.5,
                lineCap: 'round',
                lineEmissiveStrength: 1,
                lineOpacity: flying ? 1 : 0,
                lineElevationReference: 'sea',
                lineZOffset: ['*', ['get', 'alt'], 4, ['line-progress'], ['-', 1, ['line-progress']]],
                lineTrimOffset: [legT, 1],
              }}
            />
          </ShapeSource>
        )}
        {cityMode ? (
          <ShapeSource id="city-legs" shape={cityLegsShape}>
            <LineLayer id="city-legs-line" style={{ lineColor: ['get', 'color'], lineWidth: 4, lineOpacity: ['get', 'shown'], lineEmissiveStrength: 1, lineCap: 'round', lineJoin: 'round' } as unknown as LineLayerStyle} />
          </ShapeSource>
        ) : null}
        {cityMode && cityActive && cityNow?.phase.kind === 'leg' ? (() => {
          const ph = cityNow.phase;
          const LegIcon = LEG_ICONS[ph.mode];
          return (
            <MarkerView coordinate={pointAlong(cityLegLines[ph.from] ?? [], cityNow.t)} allowOverlap>
              <View style={[styles.legIcon, { backgroundColor: palette.days[ph.from % palette.days.length] }]}>
                <LegIcon size={18} color="#0B0A12" weight="fill" />
              </View>
            </MarkerView>
          );
        })() : null}
        {/* Satellite: imagery placed just below our route lines — so after them in this tree: on a fresh map a
            layer placed against one that doesn't exist yet reloaded the style in a loop (blank map). With no
            routes there's nothing to sit under, so it goes in plainly. */}
        {basemap === 'satellite' && (
          <RasterSource id="satellite" url={SATELLITE_TILES} tileSize={512}>
            <RasterLayer
              id="satellite-imagery"
              {...(routesCollection.features.length > 0 ? { belowLayerID: 'trip-routes-casing' } : {})}
              style={{ rasterOpacity: 1, rasterEmissiveStrength: 1 }}
            />
          </RasterSource>
        )}

        {/* Vehicle icons, rendered from the app's own Phosphor icons. */}
        <Images>
          <MapImage name="vehicle-flight">
            <View collapsable={false} style={[styles.vehicle, { backgroundColor: palette.actual }]}>
              <Airplane size={20} color="#ffffff" weight="fill" />
            </View>
          </MapImage>
        </Images>
        {groundVehicle ? (
          <MarkerView coordinate={groundVehicle.point} allowOverlap>
            <View style={[styles.vehicle, { backgroundColor: flyDay?.color ?? palette.days[0] }]}>
              {groundVehicle.travel === 'train'
                ? <Train size={20} color="#ffffff" weight="fill" />
                : groundVehicle.travel === 'bus'
                  ? <Bus size={20} color="#ffffff" weight="fill" />
                  : <Boat size={20} color="#ffffff" weight="fill" />}
            </View>
          </MarkerView>
        ) : null}
        <ShapeSource id="trip-vehicle" shape={vehicleCollection}>
          <SymbolLayer
            id="trip-vehicle-icon"
            style={{
              iconImage: ['get', 'icon'],
              iconRotate: ['get', 'bearing'],
              iconRotationAlignment: 'map',
              iconAllowOverlap: true,
              iconIgnorePlacement: true,
              iconEmissiveStrength: 1,
              symbolZOffset: ['get', 'z'],
            }}
          />
        </ShapeSource>

        {pointsCollection.features.length > 0 && (
          <ShapeSource id="trip-stops" shape={pointsCollection}>
            {/* Fallback dots for trips past MARKER_MAX_COUNT stops, and the
                features tap handling finds by activityId. Smaller trips draw
                their overview dots as native views below (overviewDots). */}
            <CircleLayer
              id="trip-stops-circle"
              maxZoomLevel={MARKER_MIN_ZOOM}
              style={{
                circleRadius: 6,
                circleColor: ['get', 'color'],
                circleStrokeWidth: 2,
                circleStrokeColor: '#ffffff',
                circleEmissiveStrength: 1,
              }}
            />
          </ShapeSource>
        )}

        {visibleDots.filter(reached).map((stop) => (
          <MarkerView key={`dot-${stop.activity.id}`} coordinate={[stop.lng, stop.lat]} allowOverlap>
            <TouchableOpacity
              onPress={() => selectOwnStop(stop)}
              hitSlop={14}
              accessibilityLabel={`Stop ${stop.stopNumber}: ${stop.activity.title}`}
              style={[styles.dot, { backgroundColor: stop.dayColor }, stop.visited && styles.dotVisited]}
            />
          </MarkerView>
        ))}

        {(cityActive ? [] : flying ? markerStops(MARKER_MIN_ZOOM, shownStops, flyDay?.stops[0]?.dayId ?? null) : visibleMarkers).filter(reached).map((stop) => {
          const { Icon, color } = activityIcon(stop.activity.type);
          const Wrap = flying ? SpringIn : View;
          // The stop being shown grows and pops in again each time it's reached.
          const showcased = flying && stop.activity.id === flyStop?.activity.id;
          return (
            <MarkerView key={stop.activity.id} coordinate={[stop.lng, stop.lat]} allowOverlap>
              <Wrap key={showcased ? 'on' : 'off'}>
              <TouchableOpacity
                onPress={() => selectOwnStop(stop)}
                accessibilityLabel={`Stop ${stop.stopNumber}: ${stop.activity.title}`}
                style={[styles.marker, { borderColor: stop.dayColor, backgroundColor: colors.background.elevated }]}
              >
                <StopStateBubble
                  Icon={Icon}
                  color={color}
                  visited={stop.visited}
                  isCurrent={showcased || stop.activity.id === currentActivityId}
                  bubbleSize={showcased ? 44 : 32}
                  iconSize={showcased ? 24 : 18}
                  surfaceColor={colors.background.elevated}
                />
                <View style={[styles.markerBadge, { backgroundColor: stop.dayColor }]}>
                  <Text style={styles.markerBadgeText}>{stop.stopNumber}</Text>
                </View>
              </TouchableOpacity>
              </Wrap>
            </MarkerView>
          );
        })}
      </MapView>

      {/* While the trip video records, only the map and the film overlay show. */}
      {!filming && (<>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + Spacing['2'] }]}>
        <TouchableOpacity onPress={onBack} style={styles.headerBtnCircle} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back">
          <ArrowLeft size={18} color="#ffffff" weight="bold" />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>{tripTitle}</Text>
        <View style={styles.headerRight}>
          {canFly ? (
            <TouchableOpacity
              onPress={handlePlay}
              style={styles.headerBtnCircle}
              hitSlop={8}
              accessibilityLabel={flyover.status === 'playing' ? 'Pause flyover' : 'Fly through your trip'}
            >
              {flyover.status === 'playing'
                ? <Pause size={16} color="#ffffff" weight="fill" />
                : <Play size={16} color="#ffffff" weight="fill" />}
            </TouchableOpacity>
          ) : null}
          {canRecord ? (
            <TouchableOpacity onPress={openVideo} style={styles.headerBtnCircle} hitSlop={8} accessibilityLabel="Share a video of this trip">
              <VideoCamera size={18} color="#ffffff" weight="bold" />
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            onPress={toggleBasemap}
            style={styles.headerBtnCircle}
            hitSlop={8}
            accessibilityRole="switch"
            accessibilityState={{ checked: basemap === 'satellite' }}
            accessibilityLabel={basemap === 'satellite' ? 'Satellite view on. Switch to the 3D map' : 'Switch to satellite view'}
          >
            {basemap === 'satellite'
              ? <MapTrifold size={18} color="#ffffff" weight="bold" />
              : <GlobeHemisphereWest size={18} color="#ffffff" weight="bold" />}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={togglePicker}
            style={styles.headerBtnCircle}
            hitSlop={8}
            accessibilityLabel="Route colours"
            accessibilityState={{ expanded: pickerOpen }}
          >
            <Palette size={18} color="#ffffff" weight={pickerOpen ? 'fill' : 'bold'} />
          </TouchableOpacity>
        </View>
      </View>

      {showRetry ? (
        <View style={[styles.retryBanner, { top: insets.top + (showModeSwitch ? 108 : 56) }]} accessibilityLiveRegion="polite">
          <Text style={styles.retryText}>{"The map didn't fully load"}</Text>
          <TouchableOpacity onPress={handleRetryMap} style={styles.retryButton} accessibilityRole="button" accessibilityLabel="Reload the map">
            <ArrowClockwise size={14} color={DarkColors.text.primary} weight="bold" />
            <Text style={styles.retryButtonText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {showModeSwitch ? (
        <View style={[styles.modeSwitch, { top: insets.top + 56, backgroundColor: colors.background.elevated }]}>
          {(['planned', 'actual'] as const).map((mode) => {
            const active = mapMode === mode;
            return (
              <TouchableOpacity
                key={mode}
                onPress={() => handleMode(mode)}
                hitSlop={{ top: 4, bottom: 4 }}
              style={[styles.modeOption, active && { backgroundColor: colors.brand.purple }]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.modeText, { color: active ? colors.text.inverse : colors.text.secondary }]}>
                  {mode === 'planned' ? 'Plan' : 'As travelled'}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}

      {actualMode && !playing && !selected ? (
        <View style={[styles.flyCard, { backgroundColor: colors.background.elevated, bottom: insets.bottom + Spacing['4'] }]}>
          <Text style={[styles.flyEyebrow, { color: colors.text.secondary }]}>YOUR TRIP</Text>
          {actualTotals.stops > 0 ? (
            <View style={styles.totalsRow}>
              {[
                { value: actualTotals.distance, label: 'traveled' },
                { value: String(actualTotals.stops), label: actualTotals.stops === 1 ? 'stop' : 'stops' },
                { value: String(actualTotals.days), label: actualTotals.days === 1 ? 'day' : 'days' },
              ].map((t) => (
                <View key={t.label} style={styles.totalItem}>
                  <Text style={[styles.totalValue, { color: colors.text.primary }]}>{t.value}</Text>
                  <Text style={[styles.totalLabel, { color: colors.text.secondary }]}>{t.label}</Text>
                </View>
              ))}
            </View>
          ) : (
            <Text style={[styles.flyTitle, { color: colors.text.primary }]}>Mark stops visited to draw the trip you took</Text>
          )}
          {onOpenRecap && actualTotals.stops > 0 ? (
            <TouchableOpacity onPress={onOpenRecap} style={styles.recapLink} accessibilityRole="link">
              <Text style={[styles.recapLinkText, { color: colors.brand.purple }]}>See your recap</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {pickerOpen ? (
        <Animated.View
          style={[
            styles.palettePicker,
            { top: insets.top + (showModeSwitch ? 108 : 56), backgroundColor: colors.background.elevated },
            { opacity: pickerAnim, transform: [{ translateY: pickerAnim.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] }) }] },
          ]}
        >
          {ROUTE_PALETTES.map((p) => {
            const chosen = p.id === palette.id;
            return (
              <TouchableOpacity
                key={p.id}
                onPress={() => choosePalette(p.id)}
                style={styles.paletteOption}
                accessibilityRole="button"
                accessibilityLabel={`${p.label} route colours`}
                accessibilityState={{ selected: chosen }}
              >
                <View style={[styles.swatch, chosen && styles.swatchChosen]}>
                  {p.days.slice(0, 3).map((c) => (
                    <View key={c} style={[styles.swatchSegment, { backgroundColor: c }]} />
                  ))}
                </View>
                <Text style={[styles.paletteLabel, { color: chosen ? colors.text.primary : colors.text.secondary }]}>{p.label}</Text>
              </TouchableOpacity>
            );
          })}
        </Animated.View>
      ) : null}

      {/* Nothing located yet */}
      {grounded.length === 0 && (
        <View style={[styles.emptyOverlay, { top: insets.top + 80 }]}>
          <Text style={[styles.emptyText, { color: colors.text.secondary }]}>
            {ungrounded.length > 0
              ? 'No stops located yet — locate them below to see them here.'
              : canEdit
                ? 'Tap a place on the map to add your first stop.'
                : 'This trip has no stops yet.'}
          </Text>
        </View>
      )}

      {/* Resolving an ambient POI tap */}
      {resolvingPoi && (
        <View style={[styles.enrichingBadge, { backgroundColor: 'rgba(11,10,18,0.85)' }]}>
          <ActivityIndicator size="small" color="#ffffff" />
        </View>
      )}

      {/* Selected stop card — one of OUR OWN pins */}
      {selected && !playing && (
        <View
          style={[
            styles.selectedCard,
            { backgroundColor: colors.background.elevated, bottom: insets.bottom + (ungrounded.length > 0 && canEdit ? 96 : Spacing['4']) },
          ]}
        >
          {/* Day-cycling — only surfaces once there's something to cycle
              through, so a single-stop day looks exactly as it did before. */}
          {dayStops.length > 1 && (
            <View style={[styles.dayNavRow, { borderBottomColor: colors.background.cardBorder }]}>
              <TouchableOpacity
                onPress={() => goToDayStop(dayStopIndex - 1)}
                disabled={dayStopIndex <= 0}
                hitSlop={8}
                accessibilityLabel="Previous stop today"
              >
                <CaretLeft size={16} color={dayStopIndex <= 0 ? colors.text.disabled : colors.text.secondary} weight="bold" />
              </TouchableOpacity>
              <Text style={[styles.dayNavText, { color: colors.text.tertiary }]}>
                Stop {dayStopIndex + 1} of {dayStops.length} today
              </Text>
              <TouchableOpacity
                onPress={() => goToDayStop(dayStopIndex + 1)}
                disabled={dayStopIndex >= dayStops.length - 1}
                hitSlop={8}
                accessibilityLabel="Next stop today"
              >
                <CaretRight
                  size={16}
                  color={dayStopIndex >= dayStops.length - 1 ? colors.text.disabled : colors.text.secondary}
                  weight="bold"
                />
              </TouchableOpacity>
            </View>
          )}
          <View style={styles.selectedCardRow}>
            <StopStateBubble
              Icon={activityIcon(selected.activity.type).Icon}
              color={activityIcon(selected.activity.type).color}
              visited={selected.activity.visited}
              isCurrent={selected.activity.id === currentActivityId}
              onToggle={handleToggleSelectedVisited}
              surfaceColor={colors.background.elevated}
            />
            <View style={styles.selectedTextBlock}>
              <Text style={[styles.selectedTitle, { color: colors.text.primary }]} numberOfLines={1}>
                {selected.activity.title}
              </Text>
              <Text style={[styles.selectedSubtitle, { color: colors.text.tertiary }]} numberOfLines={1}>
                Day {selected.dayNumber} · Stop {selected.stopNumber}
                {selected.activity.visited ? ' · Visited' : ''}
                {selected.activity.address ? ` · ${selected.activity.address}` : ''}
              </Text>
            </View>
            {/* Journal only applies to a VISITED stop — per TM-3b, a planned
                stop has nothing to journal yet. */}
            {onOpenJournal && selected.activity.visited ? (
              <TouchableOpacity onPress={handleOpenJournal} hitSlop={8} style={styles.viewInTimelineBtn} accessibilityLabel="View journal">
                <Notebook size={18} color={colors.brand.purple} weight="bold" />
              </TouchableOpacity>
            ) : null}
            {onViewInTimeline ? (
              <TouchableOpacity onPress={handleViewInTimeline} hitSlop={8} style={styles.viewInTimelineBtn} accessibilityLabel="View in timeline">
                <ListBullets size={18} color={colors.brand.purple} weight="bold" />
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity onPress={() => setSelected(null)} hitSlop={14} accessibilityRole="button" accessibilityLabel="Close">
              <X size={16} color={colors.text.tertiary} weight="bold" />
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Newly-tapped ambient POI — Google detail card, "Add to trip" */}
      {tappedPlace && (
        <PlaceDetailSheet
          place={tappedPlace}
          slideAnim={poiSlideAnim}
          bottomInset={insets.bottom}
          onDismiss={hidePoiSheet}
          onAddToTrip={handleAddToTripFromMap}
          addToTripLabel={adding ? 'Adding…' : 'Add to trip'}
          colors={colors}
        />
      )}

      <DayPickerSheet
        visible={dayPickerVisible}
        days={days}
        onSelect={handleDayPicked}
        onClose={handleCloseDayPicker}
        colors={colors}
      />

      {/* Ungrounded stops — on-demand locate only, never automatic. Two
          states: stops we haven't tried yet (actionable) vs. stops that
          already came back with no match this session (informational only —
          re-pressing "Locate all" would just silently fail again, which is
          what previously made this banner feel stuck). */}
      {cityMode && cityActive && !filming ? (
        <>
          {cityNow ? <CityPlaybackCard phase={cityNow.phase} card={cityCardText} bottom={insets.bottom + Spacing['4'] + 76} /> : null}
          <View style={[styles.flyCard, { backgroundColor: colors.background.elevated, bottom: insets.bottom + Spacing['4'] }]}>
            <View style={styles.flyControls}>
              <TouchableOpacity
                onPress={handlePlay}
                style={[styles.flyBtn, { backgroundColor: colors.brand.purple }]}
                accessibilityLabel={clock.status === 'playing' ? 'Pause playback' : 'Play playback'}
              >
                {clock.status === 'playing'
                  ? <Pause size={18} color="#ffffff" weight="fill" />
                  : <Play size={18} color="#ffffff" weight="fill" />}
              </TouchableOpacity>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dayChips}>
                {playCities.map((c, i) => {
                  const active = i === cityAt(cityPlanned, clock.ms);
                  const color = palette.days[i % palette.days.length];
                  return (
                    <TouchableOpacity
                      key={`${c.name}-${i}`}
                      onPress={() => handleJumpCity(i)}
                      style={[styles.dayChip, { borderColor: color }, active && { backgroundColor: color }]}
                      accessibilityLabel={`Jump to ${c.name}`}
                      accessibilityState={{ selected: active }}
                    >
                      <Text style={[styles.dayChipText, { color: active ? '#0B0A12' : colors.text.primary }]}>{c.name}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              <TouchableOpacity onPress={handleStopFlyover} style={styles.flyClose} accessibilityLabel="End playback">
                <X size={18} color={colors.text.secondary} weight="bold" />
              </TouchableOpacity>
            </View>
          </View>
        </>
      ) : null}
      {flying && flyDay ? (
        <View style={[styles.flyCard, { backgroundColor: colors.background.elevated, bottom: insets.bottom + Spacing['4'] }]}>
          <SpringIn key={flyStop?.activity.id ?? 'none'}>
            <View style={styles.flyStopRow}>
              {flyPhoto ? (
                <View key={flyPhoto.url} accessible accessibilityLabel={`Photo by ${flyPhoto.name}`}>
                  <Image source={{ uri: flyPhoto.url }} style={styles.flyPhoto} />
                  <View style={[styles.flyPhotoBy, { borderColor: colors.background.card }]}>
                    <Avatar uri={flyPhoto.avatarUrl} name={flyPhoto.name} size="xs" />
                  </View>
                </View>
              ) : flyStop?.activity.mediaUrls?.[0] ? (
                <Image source={{ uri: flyStop.activity.mediaUrls[0] }} style={styles.flyThumb} />
              ) : flyStop ? (
                <TypeIconBubble Icon={activityIcon(flyStop.activity.type).Icon} color={activityIcon(flyStop.activity.type).color} bubbleSize={44} iconSize={22} />
              ) : null}
              <View style={styles.flyStopText}>
                <Text style={[styles.flyEyebrow, { color: colors.text.secondary }]} numberOfLines={1}>
                  {/* The director's heading (DAY 3 · ANCIENT PYRAMIDS…); during a transfer arc, where it's heading. */}
                  {directorPlan.days[flyover.dayIndex]?.transfer && flyover.stopIndex === 0 && flyover.progress === 0 && flyover.hold > 0 && holdElapsed < directorPlan.days[flyover.dayIndex]!.transfer!.ms
                    ? directorPlan.days[flyover.dayIndex]!.transfer!.label.toUpperCase()
                    : directorPlan.days[flyover.dayIndex]?.cards.eyebrows[Math.max(0, flyover.stopIndex)] ?? directorPlan.days[flyover.dayIndex]?.cards.eyebrow ?? stopEyebrow(flyStopDay?.dayNumber ?? flyover.dayIndex + 1, null, Math.max(0, flyover.stopIndex), flyDay.stops.length)}
                </Text>
                <Text style={[styles.flyTitle, { color: colors.text.primary }]} numberOfLines={1}>
                  {directorPlan.days[flyover.dayIndex]?.cards.titles[Math.max(0, flyover.stopIndex)] ?? (flyStop ? (flyStop.activity.placeName || flyStop.activity.title) : ' ')}
                </Text>
                {legLine ? (
                  <Text style={[styles.flyMeta, { color: colors.text.secondary }]} numberOfLines={1}>{legLine}</Text>
                ) : flyPhoto ? (
                  <Text style={[styles.flyMeta, { color: colors.text.secondary }]} numberOfLines={1}>
                    {`Photo by ${flyPhoto.name}${flyPhotoCount > 1 ? ` · ${flyPhotoCount} photos` : ''}`}
                  </Text>
                ) : null}
                {(flyStop?.activity.startTime || flyStop?.activity.notes) ? (
                  <Text style={[styles.flyMeta, { color: colors.text.secondary }]} numberOfLines={2}>
                    {[flyStop?.activity.startTime, flyStop?.activity.notes].filter(Boolean).join(' · ')}
                  </Text>
                ) : null}
              </View>
            </View>
          </SpringIn>
          <View style={styles.flyControls}>
            <TouchableOpacity
              onPress={handlePlay}
              style={[styles.flyBtn, { backgroundColor: colors.brand.purple }]}
              accessibilityLabel={flyover.status === 'playing' ? 'Pause flyover' : 'Play flyover'}
            >
              {flyover.status === 'playing'
                ? <Pause size={18} color="#ffffff" weight="fill" />
                : <Play size={18} color="#ffffff" weight="fill" />}
            </TouchableOpacity>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dayChips}>
              {flightPaths.map((d, i) => {
                const active = i === flyover.dayIndex;
                const meta = days.find((dd) => dd.id === d.dayId);
                return (
                  <TouchableOpacity
                    key={d.dayId}
                    onPress={() => handleJumpDay(i)}
                    disabled={durations[i] === 0 && d.stops.length === 0}
                    style={[styles.dayChip, { borderColor: d.color }, active && { backgroundColor: d.color }]}
                    accessibilityLabel={chipLabel(d.dayId, i, meta?.dayNumber)}
                    accessibilityState={{ selected: active, disabled: durations[i] === 0 && d.stops.length === 0 }}
                  >
                    <Text style={[styles.dayChipText, { color: active ? '#0B0A12' : colors.text.primary }]}>
                      {chipLabel(d.dayId, i, meta?.dayNumber)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <TouchableOpacity onPress={handleStopFlyover} style={styles.flyClose} accessibilityLabel="End flyover">
              <X size={18} color={colors.text.secondary} weight="bold" />
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      {pendingUngrounded.length > 0 && canEdit && !playing && !actualMode && (
        <View
          style={[styles.ungroundedPanel, { backgroundColor: colors.background.elevated, bottom: insets.bottom + Spacing['4'] }]}
        >
          <MapPinLine size={16} color={colors.text.tertiary} weight="bold" />
          <Text style={[styles.ungroundedText, { color: colors.text.secondary }]}>
            {pendingUngrounded.length} stop{pendingUngrounded.length === 1 ? " isn't" : "s aren't"} on the map yet
          </Text>
          <TouchableOpacity
            onPress={handleLocateAll}
            disabled={locatingAll || !!resolvingActivityId}
            style={[styles.locateAllBtn, { backgroundColor: colors.brand.purple }]}
          >
            {locatingAll ? (
              <ActivityIndicator size="small" color="#ffffff" />
            ) : (
              <Text style={styles.locateAllBtnText}>Locate all</Text>
            )}
          </TouchableOpacity>
        </View>
      )}
      {pendingUngrounded.length === 0 && failedUngrounded > 0 && canEdit && !playing && !actualMode && (
        <View
          style={[styles.ungroundedPanel, { backgroundColor: colors.background.elevated, bottom: insets.bottom + Spacing['4'] }]}
        >
          <MapPinLine size={16} color={colors.text.disabled} weight="bold" />
          <Text style={[styles.ungroundedText, { color: colors.text.tertiary }]}>
            {failedUngrounded} stop{failedUngrounded === 1 ? '' : 's'} couldn&apos;t be matched to a place — edit
            {failedUngrounded === 1 ? ' it' : ' them'} from the day&apos;s list to fix the name
          </Text>
        </View>
      )}
      </>)}

      {filming ? (
        <>
          <FilmOverlay
            ref={overlayRef}
            phase={film === 'opening' ? 'opening' : film === 'flying' ? 'flying' : 'end'}
            eyebrow={cityMode ? cityEyebrow(playCities, days.length) : openingEyebrow(tripStartDate, tripEndDate, days.length)}
            title={tripTitle}
            caption={cityMode ? cityCardText || null : filmCaption}
            photo={cityMode ? (cityNow?.phase.kind === 'photo' ? { uri: cityNow.phase.photo.url, place: cityNow.phase.photo.place } : null) : filmPhoto}
          />
          {/* A tap anywhere stops the recording; nothing is saved. */}
          <Pressable style={StyleSheet.absoluteFill} onPress={cancelFilm} accessibilityLabel="Stop recording" />
        </>
      ) : null}
      <TripVideoSheet
        visible={film === 'confirm'}
        tripTitle={tripTitle}
        error={filmError}
        busy={film === 'starting'}
        onRecord={recordVideo}
        onClose={closeVideo}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // A solid disc with a day-coloured ring — a bare bubble disappeared
  // against dark 3D buildings.
  marker: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 3,
    borderRadius: 24,
    borderWidth: 2,
    shadowColor: '#000000',
    shadowOpacity: 0.45,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
  dot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: '#ffffff',
    shadowColor: '#000000',
    shadowOpacity: 0.4,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
  },
  dotVisited: { width: 16, height: 16, borderRadius: 8 },
  markerBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: '#ffffff',
  },
  markerBadgeText: { color: '#ffffff', fontSize: 10, fontWeight: FontWeight.bold },
  container: { flex: 1, backgroundColor: DarkColors.background.primary },

  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing['4'],
    paddingBottom: Spacing['2'],
  },
  headerRight: { flexDirection: 'row', gap: Spacing['2'] },
  retryBanner: {
    position: 'absolute',
    left: Spacing['5'],
    right: Spacing['5'],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: Spacing['4'],
    paddingRight: Spacing['1'],
    minHeight: 48,
    borderRadius: BorderRadius.lg,
    backgroundColor: 'rgba(23,20,34,0.94)',
  },
  retryText: { color: '#F5F3F9', fontSize: 14, fontWeight: FontWeight.medium, flex: 1 },
  retryButton: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: Spacing['3'] },
  retryButtonText: { color: '#F5F3F9', fontSize: 14, fontWeight: FontWeight.semiBold },
  vehicle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#ffffff',
  },
  modeSwitch: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    borderRadius: 22,
    padding: 3,
  },
  modeOption: { minHeight: 38, minWidth: 96, borderRadius: 19, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing['4'] },
  modeText: { fontSize: FontSize.sm, fontWeight: FontWeight.semiBold },
  totalsRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: Spacing['3'] },
  totalItem: { alignItems: 'flex-start' },
  totalValue: { fontSize: FontSize.xl, fontWeight: FontWeight.semiBold },
  totalLabel: { fontSize: FontSize.xs, marginTop: 2 },
  recapLink: { minHeight: 44, justifyContent: 'center', marginTop: Spacing['1'] },
  recapLinkText: { fontSize: FontSize.base, fontWeight: FontWeight.semiBold },
  flyCard: {
    position: 'absolute',
    left: Spacing['4'],
    right: Spacing['4'],
    borderRadius: BorderRadius.xl,
    padding: Spacing['4'],
  },
  flyStopRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing['3'] },
  flyStopText: { flex: 1 },
  flyThumb: { width: 56, height: 56, borderRadius: 12 },
  flyPhoto: { width: 64, height: 64, borderRadius: 12 },
  flyPhotoBy: { position: 'absolute', right: -6, bottom: -6, borderRadius: 999, borderWidth: 2 },
  flyMeta: { fontSize: 13, marginTop: 2 },
  flyEyebrow: { fontSize: FontSize.xs, fontWeight: FontWeight.medium, letterSpacing: 0.08 * FontSize.xs },
  flyTitle: { fontSize: FontSize.md, fontWeight: FontWeight.semiBold, marginTop: 2 },
  flyControls: { flexDirection: 'row', alignItems: 'center', gap: Spacing['3'], marginTop: Spacing['3'] },
  flyBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  flyClose: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  dayChips: { gap: Spacing['2'], alignItems: 'center' },
  legIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#F5F3F9' },
  dayChip: { minHeight: 32, paddingHorizontal: Spacing['3'], borderRadius: 16, borderWidth: 1.5, justifyContent: 'center' },
  dayChipText: { fontSize: FontSize.sm, fontWeight: FontWeight.semiBold },
  palettePicker: {
    position: 'absolute',
    left: Spacing['4'],
    right: Spacing['4'],
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderRadius: BorderRadius.xl,
    paddingVertical: Spacing['3'],
    paddingHorizontal: Spacing['3'],
  },
  paletteOption: { alignItems: 'center', minWidth: 52, minHeight: 44, gap: 6 },
  swatch: {
    width: 36,
    height: 36,
    borderRadius: 18,
    overflow: 'hidden',
    flexDirection: 'row',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  swatchChosen: { borderColor: '#ffffff' },
  swatchSegment: { flex: 1 },
  paletteLabel: { fontSize: FontSize.xs, fontWeight: FontWeight.medium },
  headerBtnCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    textAlign: 'center',
    marginHorizontal: Spacing['3'],
    fontSize: FontSize.base,
    fontWeight: FontWeight.bold,
    color: '#ffffff',
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },

  emptyOverlay: {
    position: 'absolute',
    left: Spacing['8'],
    right: Spacing['8'],
    alignItems: 'center',
  },
  emptyText: {
    fontSize: FontSize.sm,
    textAlign: 'center',
  },

  enrichingBadge: {
    position: 'absolute',
    top: '50%',
    alignSelf: 'center',
    borderRadius: 20,
    padding: Spacing['3'],
    zIndex: 20,
  },

  selectedCard: {
    position: 'absolute',
    left: Spacing['4'],
    right: Spacing['4'],
    borderRadius: BorderRadius.lg,
    padding: Spacing['3'],
  },
  dayNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing['3'],
    paddingBottom: Spacing['2'],
    marginBottom: Spacing['2'],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  dayNavText: { fontSize: FontSize.xs, fontWeight: FontWeight.medium },
  selectedCardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing['3'],
  },
  selectedTextBlock: { flex: 1 },
  selectedTitle: { fontSize: FontSize.base, fontWeight: FontWeight.semiBold },
  selectedSubtitle: { fontSize: FontSize.xs, marginTop: 2 },
  viewInTimelineBtn: { padding: Spacing['1'] },

  ungroundedPanel: {
    position: 'absolute',
    left: Spacing['4'],
    right: Spacing['4'],
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing['2'],
    borderRadius: BorderRadius.lg,
    padding: Spacing['3'],
  },
  ungroundedText: {
    flex: 1,
    fontSize: FontSize.sm,
    fontWeight: FontWeight.medium,
  },
  locateAllBtn: {
    borderRadius: BorderRadius.full,
    paddingHorizontal: Spacing['3'],
    paddingVertical: Spacing['2'],
  },
  locateAllBtnText: {
    color: '#ffffff',
    fontSize: FontSize.xs,
    fontWeight: FontWeight.bold,
  },
});

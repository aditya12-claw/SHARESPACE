import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  APIProvider,
  APILoadingStatus,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useApiLoadingStatus,
} from '@vis.gl/react-google-maps';
import { Compass, ExternalLink, Loader2, MapPin, Navigation, Sparkles } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { ResourceListing } from '../shared/types';

const INTERNAL_ATTRIBUTION_ID = 'gmp_mcp_codeassist_v1_aistudio';
const DEFAULT_CENTER = { lat: 47.6588, lng: -122.3095 };

/**
 * Maps SHARESPACE privacy-preserving general areas (no exact home street addresses)
 * onto deterministic approximate campus/neighborhood center coordinates for map pins.
 */
export function resolveApproximateZoneCoords(
  generalLocation: string,
  indexOffset = 0
): { lat: number; lng: number } {
  const loc = generalLocation.toLowerCase();
  let base = DEFAULT_CENTER;

  if (loc.includes('north campus') || loc.includes('university')) {
    base = { lat: 47.6615, lng: -122.3132 };
  } else if (loc.includes('downtown') || loc.includes('arts')) {
    base = { lat: 47.6105, lng: -122.3372 };
  } else if (loc.includes('engineering') || loc.includes('east')) {
    base = { lat: 47.6538, lng: -122.3042 };
  } else if (loc.includes('westside') || loc.includes('tech')) {
    base = { lat: 47.6485, lng: -122.3468 };
  } else if (loc.includes('riverside') || loc.includes('trail')) {
    base = { lat: 47.6382, lng: -122.2935 };
  } else if (loc.includes('south')) {
    base = { lat: 47.6245, lng: -122.3185 };
  }

  // Deterministic small offset so multiple listings in the same general area don't overlap identically
  let hash = indexOffset * 17;
  for (let i = 0; i < generalLocation.length; i += 1) {
    hash = (hash * 31 + generalLocation.charCodeAt(i)) % 997;
  }
  const latJitter = ((hash % 13) - 6) * 0.0012;
  const lngJitter = (((hash >> 3) % 13) - 6) * 0.0014;
  return {
    lat: Number((base.lat + latJitter).toFixed(5)),
    lng: Number((base.lng + lngJitter).toFixed(5)),
  };
}

function useSafeAdvancedMarkerRef() {
  const [marker, setMarker] =
    useState<React.ComponentProps<typeof InfoWindow>['anchor']>(null);
  const refCallback = useCallback(
    (m: React.ComponentProps<typeof InfoWindow>['anchor']) => {
      setMarker(m);
    },
    []
  );
  return [refCallback, marker] as const;
}

const MapsStatusMonitor: React.FC<{ onErrorState: (err: string | null) => void }> = ({
  onErrorState,
}) => {
  const status = useApiLoadingStatus();

  useEffect(() => {
    if (status === APILoadingStatus.AUTH_FAILURE) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      onErrorState('Google Maps authentication or quota limit triggered.');
    } else if (status === APILoadingStatus.FAILED) {
      onErrorState('Unable to load interactive map tiles right now.');
    } else if (status === APILoadingStatus.LOADED) {
      onErrorState(null);
    }
  }, [status, onErrorState]);

  return null;
};

interface ResourcePinProps {
  resource: ResourceListing;
  position: { lat: number; lng: number };
  isSelected: boolean;
  onSelect: () => void;
  onClose: () => void;
  onOpenDetail: (id: string) => void;
}

const ResourceAdvancedPin: React.FC<ResourcePinProps> = ({
  resource,
  position,
  isSelected,
  onSelect,
  onClose,
  onOpenDetail,
}) => {
  const [markerRef, marker] = useSafeAdvancedMarkerRef();

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={position}
        onClick={onSelect}
        title={`${resource.title} (${resource.generalLocation})`}
      >
        <Pin
          background={resource.isFree ? '#06b6d4' : '#7c3aed'}
          borderColor={resource.isFree ? '#0891b2' : '#5b21b6'}
          glyphColor="#ffffff"
          scale={isSelected ? 1.25 : 1}
        />
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow anchor={marker} maxWidth={250} onCloseClick={onClose}>
          <div className="p-1 text-slate-900 space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-violet-700">
              {resource.category}
            </p>
            <p className="text-sm font-bold leading-snug">{resource.title}</p>
            <p className="text-xs text-slate-600">
              Zone: {resource.generalLocation} ·{' '}
              {resource.isFree ? 'Free' : `$${resource.pricePerDay}/day`}
            </p>
            <button
              type="button"
              onClick={() => onOpenDetail(resource.id)}
              className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 rounded bg-violet-600 text-white text-xs font-semibold hover:bg-violet-500"
            >
              View Resource
            </button>
          </div>
        </InfoWindow>
      )}
    </>
  );
};

export const CommunityExploreMap: React.FC<{
  resources: ResourceListing[];
  onOpenDetail: (id: string) => void;
}> = ({ resources, onOpenDetail }) => {
  const apiKey = String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);

  const pinnedResources = useMemo(
    () =>
      resources.map((r, idx) => ({
        resource: r,
        position: resolveApproximateZoneCoords(r.generalLocation, idx + 1),
      })),
    [resources]
  );

  const center = pinnedResources[0]?.position || DEFAULT_CENTER;

  if (!apiKey || mapError) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-cyan-500" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Community General Zone Map ({resources.length} listings)
            </h2>
          </div>
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            {mapError || 'Interactive Google Map initializes with VITE_GOOGLE_MAPS_API_KEY'}
          </span>
        </div>

        <p className="text-xs text-slate-600 dark:text-slate-400">
          SHARESPACE hides exact private street addresses. Select any neighborhood zone below to open its area on Google Maps or inspect matching listings.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {pinnedResources.map(({ resource, position }) => (
            <div
              key={resource.id}
              className="p-3.5 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/5 flex flex-col justify-between gap-2"
            >
              <div>
                <p className="text-[11px] font-semibold text-cyan-600 dark:text-cyan-400">
                  {resource.generalLocation} ({position.lat.toFixed(2)}, {position.lng.toFixed(2)})
                </p>
                <p className="text-sm font-semibold text-slate-900 dark:text-white truncate mt-0.5">
                  {resource.title}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {resource.category} · {resource.isFree ? 'Free' : `$${resource.pricePerDay}/day`}
                </p>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-white/10 text-xs">
                <button
                  type="button"
                  onClick={() => onOpenDetail(resource.id)}
                  className="font-semibold text-violet-600 dark:text-cyan-400 hover:underline"
                >
                  Open Listing
                </button>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(resource.generalLocation)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                >
                  Google Maps
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] overflow-hidden">
      <div className="px-4 py-2.5 border-b border-slate-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
          <MapPin className="w-3.5 h-3.5 text-cyan-500" aria-hidden="true" />
          Approximate neighborhood zones shown (exact addresses stay private)
        </span>
        <span className="text-slate-500 dark:text-slate-400">
          Cyan = Free · Violet = Daily Rate
        </span>
      </div>
      <div className="h-[440px] w-full relative">
        <APIProvider apiKey={apiKey} language="en" region="US" libraries={['marker']}>
          <MapsStatusMonitor onErrorState={setMapError} />
          <GoogleMap
            mapId="DEMO_MAP_ID"
            defaultCenter={center}
            defaultZoom={12}
            gestureHandling="greedy"
            internalUsageAttributionIds={[INTERNAL_ATTRIBUTION_ID]}
            style={{ width: '100%', height: '100%' }}
          >
            {pinnedResources.map(({ resource, position }) => (
              <ResourceAdvancedPin
                key={resource.id}
                resource={resource}
                position={position}
                isSelected={selectedId === resource.id}
                onSelect={() => setSelectedId(resource.id)}
                onClose={() => setSelectedId(null)}
                onOpenDetail={onOpenDetail}
              />
            ))}
          </GoogleMap>
        </APIProvider>
      </div>
    </div>
  );
};

interface GroundedPlace {
  title: string;
  uri: string;
  reviewSnippets?: string[];
}

export const PickupAreaMapSection: React.FC<{
  generalLocation: string;
  resourceCategory: string;
}> = ({ generalLocation, resourceCategory }) => {
  const apiKey = String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  const zoneCoords = useMemo(
    () => resolveApproximateZoneCoords(generalLocation, 1),
    [generalLocation]
  );

  const [mapError, setMapError] = useState<string | null>(null);
  const [useBrowserLocation, setUseBrowserLocation] = useState(false);
  const [loadingSpots, setLoadingSpots] = useState(false);
  const [spotsError, setSpotsError] = useState<string | null>(null);
  const [spotsSummary, setSpotsSummary] = useState<string | null>(null);
  const [groundedPlaces, setGroundedPlaces] = useState<GroundedPlace[]>([]);

  const handleFindMeetupSpots = async () => {
    setLoadingSpots(true);
    setSpotsError(null);

    let lat = zoneCoords.lat;
    let lng = zoneCoords.lng;

    if (useBrowserLocation && typeof navigator !== 'undefined' && navigator.geolocation) {
      try {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: false,
            timeout: 5000,
          });
        });
        lat = pos.coords.latitude;
        lng = pos.coords.longitude;
      } catch {
        // Fallback to general zone coordinates if geolocation permission declined
      }
    }

    try {
      const res = await apiFetch<{
        summary: string;
        places: GroundedPlace[];
        model: string;
      }>('/api/maps/meetup-spots', {
        method: 'POST',
        body: JSON.stringify({
          generalLocation,
          resourceCategory,
          latitude: lat,
          longitude: lng,
        }),
      });
      setSpotsSummary(res.summary);
      setGroundedPlaces(res.places || []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch Maps Grounding results.';
      setSpotsError(msg);
      if (msg.toLowerCase().includes('quota')) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
    } finally {
      setLoadingSpots(false);
    }
  };

  return (
    <div className="p-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#0D1424] space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Compass className="w-4 h-4 text-cyan-500" aria-hidden="true" />
            General Pickup Zone &amp; Public Meetup Finder
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Zone: {generalLocation} · Google Maps location grounding for safe daytime public meetups
          </p>
        </div>
        <a
          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(generalLocation)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-xs font-semibold text-violet-600 dark:text-cyan-400 hover:underline shrink-0"
        >
          Open Area in Google Maps
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
        </a>
      </div>

      {apiKey && !mapError && (
        <div className="h-[240px] w-full rounded-lg overflow-hidden border border-slate-200 dark:border-white/10">
          <APIProvider apiKey={apiKey} language="en" region="US" libraries={['marker']}>
            <MapsStatusMonitor onErrorState={setMapError} />
            <GoogleMap
              mapId="DEMO_MAP_ID"
              defaultCenter={zoneCoords}
              defaultZoom={14}
              gestureHandling="cooperative"
              internalUsageAttributionIds={[INTERNAL_ATTRIBUTION_ID]}
              style={{ width: '100%', height: '100%' }}
            >
              <AdvancedMarker position={zoneCoords} title={`Approximate zone: ${generalLocation}`}>
                <Pin background="#06b6d4" borderColor="#0891b2" glyphColor="#ffffff" />
              </AdvancedMarker>
            </GoogleMap>
          </APIProvider>
        </div>
      )}

      {/* Gemini Maps Grounding Action Bar */}
      <div className="pt-2 border-t border-slate-100 dark:border-white/10 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={useBrowserLocation}
              onChange={(e) => setUseBrowserLocation(e.target.checked)}
              className="rounded border-slate-300 text-violet-600"
            />
            <Navigation className="w-3.5 h-3.5 text-cyan-500" aria-hidden="true" />
            Bias suggestions toward my current browser location
          </label>

          <button
            type="button"
            disabled={loadingSpots}
            onClick={handleFindMeetupSpots}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-violet-600 text-white text-xs font-semibold hover:bg-violet-500 disabled:opacity-50"
          >
            {loadingSpots ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {loadingSpots ? 'Querying Google Maps...' : 'Suggest Public Meetup Spots'}
          </button>
        </div>

        {spotsError && (
          <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200">
            {spotsError}
          </div>
        )}

        {spotsSummary && (
          <div className="p-4 rounded-lg bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 space-y-3">
            <div className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-line leading-relaxed">
              {spotsSummary}
            </div>

            {groundedPlaces.length > 0 && (
              <div className="pt-2.5 border-t border-slate-200 dark:border-white/10 space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Google Maps Sources
                </p>
                <ul className="space-y-2">
                  {groundedPlaces.map((p, idx) => (
                    <li key={`${p.uri}-${idx}`} className="text-xs space-y-1">
                      <a
                        href={p.uri || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.title)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 font-semibold text-violet-600 dark:text-cyan-400 hover:underline"
                      >
                        <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        {p.title}
                        <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                      </a>
                      {p.reviewSnippets && p.reviewSnippets.length > 0 && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 pl-5 italic">
                          &ldquo;{p.reviewSnippets[0]}&rdquo;
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

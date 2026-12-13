"use client";

import { useEffect, useState } from "react";

export const AVENOR_HQ_COORDS = {
  lat: 5.5718,
  lng: -0.2179,
  label: "ECG Accra West Regional Office (Avenor HQ)",
  shortLabel: "Avenor HQ, Accra West",
  geofenceRadiusMeters: 500,
} as const;

export interface OsmGeocodePlace {
  lat: number;
  lng: number;
  label: string;
  shortLabel: string;
  displayName: string;
  road?: string;
  suburb?: string;
  city?: string;
  country?: string;
  cached?: boolean;
  fallback?: boolean;
}

const clientCache = new Map<string, OsmGeocodePlace>();
const inFlightRequests = new Map<string, Promise<OsmGeocodePlace | null>>();

function getCoordKey(lat: number, lng: number): string {
  return `${lat.toFixed(4)},${lng.toFixed(4)}`;
}

export function isValidCoords(
  lat?: number | null,
  lng?: number | null
): lat is number {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Generates a direct OpenStreetMap pin URL (100% free, no API key required).
 */
export function getOsmExternalUrl(
  lat: number,
  lng: number,
  zoom = 17
): string {
  const safeLat = lat.toFixed(6);
  const safeLng = lng.toFixed(6);
  return `https://www.openstreetmap.org/?mlat=${safeLat}&mlon=${safeLng}#map=${zoom}/${safeLat}/${safeLng}`;
}

/**
 * Reverse-geocodes GPS coordinates into a human-readable Accra street/area name
 * via our server-side OpenStreetMap Nominatim proxy with client caching.
 */
export async function reverseGeocodeCoords(
  lat: number,
  lng: number
): Promise<OsmGeocodePlace | null> {
  if (!isValidCoords(lat, lng)) return null;

  const key = getCoordKey(lat, lng);
  const existing = clientCache.get(key);
  if (existing) {
    return existing;
  }

  const pending = inFlightRequests.get(key);
  if (pending) {
    return pending;
  }

  const promise = (async (): Promise<OsmGeocodePlace | null> => {
    try {
      const response = await fetch(
        `/api/geocode/reverse?lat=${encodeURIComponent(lat.toFixed(6))}&lng=${encodeURIComponent(lng.toFixed(6))}`,
        { method: "GET" }
      );
      if (!response.ok) return null;
      const data = (await response.json()) as OsmGeocodePlace;
      if (data && typeof data.label === "string") {
        if (!data.fallback) {
          clientCache.set(key, data);
        }
        return data;
      }
      return null;
    } catch {
      return null;
    } finally {
      inFlightRequests.delete(key);
    }
  })();

  inFlightRequests.set(key, promise);
  return promise;
}

/**
 * React hook that automatically resolves a coordinate pair to an OpenStreetMap street/area label.
 */
export function useReverseGeocode(
  lat?: number | null,
  lng?: number | null,
  enabled = true
): { place: OsmGeocodePlace | null; loading: boolean } {
  const valid = enabled && isValidCoords(lat, lng);
  const coordKey = valid ? getCoordKey(lat as number, lng as number) : "";
  const [place, setPlace] = useState<OsmGeocodePlace | null>(() =>
    coordKey ? clientCache.get(coordKey) ?? null : null
  );
  const [loading, setLoading] = useState<boolean>(false);

  useEffect(() => {
    if (!valid || !coordKey) {
      setPlace(null);
      setLoading(false);
      return;
    }

    const cached = clientCache.get(coordKey);
    if (cached) {
      setPlace(cached);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    reverseGeocodeCoords(lat as number, lng as number).then((result) => {
      if (cancelled) return;
      setPlace(result);
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [valid, coordKey, lat, lng]);

  return { place, loading };
}

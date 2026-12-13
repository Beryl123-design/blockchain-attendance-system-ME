import { NextRequest, NextResponse } from "next/server";

export interface ReverseGeocodeResult {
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

interface CacheEntry {
  data: ReverseGeocodeResult;
  expiresAt: number;
}

// In-memory LRU-style cache keyed by 4-decimal coordinates (~11m resolution)
const CACHE_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const MAX_CACHE_ENTRIES = 1000;
const geocodeCache = new Map<string, CacheEntry>();

function formatConciseAddress(
  lat: number,
  lng: number,
  payload: {
    display_name?: string;
    name?: string;
    address?: Record<string, string | undefined>;
  }
): ReverseGeocodeResult {
  const addr = payload.address || {};
  const landmark =
    payload.name ||
    addr.amenity ||
    addr.building ||
    addr.office ||
    addr.shop ||
    addr.industrial ||
    addr.public_building;
  const road =
    addr.road ||
    addr.pedestrian ||
    addr.residential ||
    addr.highway ||
    addr.footway;
  const neighbourhood =
    addr.neighbourhood ||
    addr.quarter ||
    addr.suburb ||
    addr.city_district ||
    addr.village ||
    addr.hamlet;
  const suburb =
    addr.suburb && addr.suburb !== neighbourhood
      ? addr.suburb
      : addr.city_district && addr.city_district !== neighbourhood
        ? addr.city_district
        : undefined;
  const city =
    addr.city ||
    addr.town ||
    addr.municipality ||
    addr.county ||
    addr.state;

  const primaryParts: string[] = [];
  if (landmark && landmark !== road && landmark !== neighbourhood) {
    primaryParts.push(landmark);
  }
  if (road) {
    primaryParts.push(road);
  }
  if (neighbourhood && !primaryParts.includes(neighbourhood)) {
    primaryParts.push(neighbourhood);
  }
  if (suburb && !primaryParts.includes(suburb) && primaryParts.length < 3) {
    primaryParts.push(suburb);
  }
  if (city && !primaryParts.includes(city) && primaryParts.length < 3) {
    primaryParts.push(city);
  }

  const displayName =
    typeof payload.display_name === "string" && payload.display_name.trim()
      ? payload.display_name.trim()
      : `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

  const label =
    primaryParts.length > 0
      ? primaryParts.slice(0, 3).join(", ")
      : displayName.split(",").slice(0, 3).map((s) => s.trim()).join(", ");

  const shortLabel =
    primaryParts.length > 0
      ? primaryParts.slice(0, 2).join(", ")
      : label;

  return {
    lat,
    lng,
    label,
    shortLabel,
    displayName,
    road,
    suburb: neighbourhood || suburb,
    city,
    country: addr.country,
  };
}

function makeFallback(lat: number, lng: number): ReverseGeocodeResult {
  const coords = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  return {
    lat,
    lng,
    label: coords,
    shortLabel: coords,
    displayName: coords,
    fallback: true,
  };
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const rawLat = searchParams.get("lat");
  const rawLng = searchParams.get("lng");

  if (!rawLat || !rawLng) {
    return NextResponse.json(
      { error: "Missing required lat and lng query parameters." },
      { status: 400 }
    );
  }

  const lat = Number(rawLat);
  const lng = Number(rawLng);

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return NextResponse.json(
      { error: "Invalid latitude or longitude range." },
      { status: 400 }
    );
  }

  const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  const now = Date.now();
  const cached = geocodeCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return NextResponse.json(
      { ...cached.data, lat, lng, cached: true },
      {
        status: 200,
        headers: {
          "Cache-Control": "public, max-age=3600",
        },
      }
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const url = new URL("https://nominatim.openstreetmap.org/reverse");
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("lat", lat.toFixed(6));
    url.searchParams.set("lon", lng.toFixed(6));
    url.searchParams.set("zoom", "18");
    url.searchParams.set("addressdetails", "1");

    const response = await fetch(url.toString(), {
      method: "GET",
      headers: {
        "User-Agent": "ECG-AccraWest-Attendance/1.0 (attendance-ops@ecg.com.gh)",
        "Accept-Language": "en",
        Accept: "application/json",
      },
      signal: controller.signal,
      cache: "no-store",
    });

    if (!response.ok) {
      return NextResponse.json(makeFallback(lat, lng), { status: 200 });
    }

    const payload = (await response.json()) as {
      display_name?: string;
      name?: string;
      address?: Record<string, string | undefined>;
      error?: string;
    };

    if (payload.error) {
      return NextResponse.json(makeFallback(lat, lng), { status: 200 });
    }

    const formatted = formatConciseAddress(lat, lng, payload);

    if (geocodeCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = geocodeCache.keys().next().value;
      if (oldestKey) geocodeCache.delete(oldestKey);
    }
    geocodeCache.set(cacheKey, {
      data: formatted,
      expiresAt: now + CACHE_TTL_MS,
    });

    return NextResponse.json(formatted, {
      status: 200,
      headers: {
        "Cache-Control": "public, max-age=3600",
      },
    });
  } catch {
    return NextResponse.json(makeFallback(lat, lng), { status: 200 });
  } finally {
    clearTimeout(timeout);
  }
}

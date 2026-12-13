"use client";

import React, { useEffect, useMemo, useRef } from "react";
import "leaflet/dist/leaflet.css";
import { MapPin, ExternalLink } from "lucide-react";
import { AVENOR_HQ_COORDS, getOsmExternalUrl } from "@/lib/osm-geocoder";

export type OsmPinVariant =
  | "hq"
  | "start"
  | "waypoint"
  | "end"
  | "workorder"
  | "active"
  | "emergency";

export interface OsmMapPin {
  id: string;
  lat: number;
  lng: number;
  title: string;
  subtitle?: string;
  detail?: string;
  timestamp?: string;
  badgeText?: string;
  variant?: OsmPinVariant;
  stepNumber?: number;
  onSelect?: () => void;
}

export interface OsmMapViewProps {
  pins: OsmMapPin[];
  /** Optional ordered [lat, lng] polyline showing field movement route */
  routeCoordinates?: Array<[number, number]>;
  /** Draw ECG Accra West Avenor HQ marker + 500m geofence circle */
  showHqGeofence?: boolean;
  /** CSS height class or pixel height (default 260px) */
  height?: number | string;
  /** Optional click handler for picking coordinates directly on the map */
  onPickLocation?: (lat: number, lng: number) => void;
  /** Default zoom when only a single marker is shown */
  singlePinZoom?: number;
  /** Optional compact legend bar below the map */
  showLegend?: boolean;
  className?: string;
  emptyMessage?: string;
}

const PIN_STYLES: Record<
  OsmPinVariant,
  { fill: string; ring: string; text: string; short: string; label: string }
> = {
  hq: {
    fill: "#1E3A8A",
    ring: "#DBEAFE",
    text: "#FFFFFF",
    short: "HQ",
    label: "Avenor HQ (500m)",
  },
  start: {
    fill: "#059669",
    ring: "#D1FAE5",
    text: "#FFFFFF",
    short: "IN",
    label: "Check-In",
  },
  waypoint: {
    fill: "#2563EB",
    ring: "#DBEAFE",
    text: "#FFFFFF",
    short: "•",
    label: "Mid-Shift Stop",
  },
  end: {
    fill: "#DC2626",
    ring: "#FEE2E2",
    text: "#FFFFFF",
    short: "OUT",
    label: "Clock-Out",
  },
  workorder: {
    fill: "#4682B4",
    ring: "#E0F2FE",
    text: "#FFFFFF",
    short: "WO",
    label: "Work Order",
  },
  active: {
    fill: "#0D9488",
    ring: "#CCFBF1",
    text: "#FFFFFF",
    short: "ON",
    label: "Active Field",
  },
  emergency: {
    fill: "#D97706",
    ring: "#FEF3C7",
    text: "#FFFFFF",
    short: "!",
    label: "Pending / Alert",
  },
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildMarkerSvg(variant: OsmPinVariant, stepNumber?: number): string {
  const style = PIN_STYLES[variant] || PIN_STYLES.active;
  const label =
    typeof stepNumber === "number"
      ? String(stepNumber)
      : style.short;
  const fontSize = label.length >= 3 ? 8.5 : label.length === 2 ? 9.5 : 11;

  return `
    <div style="position:relative;width:32px;height:40px;display:flex;align-items:center;justify-content:center;">
      <svg xmlns="http://www.w3.org/2000/svg" width="32" height="40" viewBox="0 0 32 40" style="filter:drop-shadow(0 2px 4px rgba(15,23,42,0.35));">
        <path d="M16 1C8.268 1 2 7.268 2 15c0 9.6 12.1 22.3 13.3 23.6a1 1 0 0 0 1.4 0C17.9 37.3 30 24.6 30 15 30 7.268 23.732 1 16 1z" fill="${style.fill}" stroke="#FFFFFF" stroke-width="2"/>
        <circle cx="16" cy="14.5" r="9.5" fill="${style.fill}" stroke="${style.ring}" stroke-width="1.5"/>
        <text x="16" y="18" text-anchor="middle" fill="${style.text}" font-family="system-ui,-apple-system,sans-serif" font-size="${fontSize}" font-weight="700">${escapeHtml(label)}</text>
      </svg>
    </div>
  `;
}

function buildPopupHtml(pin: OsmMapPin): string {
  const variant = pin.variant || "active";
  const style = PIN_STYLES[variant];
  const osmUrl = getOsmExternalUrl(pin.lat, pin.lng, 17);

  const badge = pin.badgeText
    ? `<span style="display:inline-block;margin-bottom:4px;padding:1px 6px;border-radius:9999px;font-size:10px;font-weight:700;background:${style.ring};color:${style.fill};">${escapeHtml(pin.badgeText)}</span>`
    : "";
  const subtitle = pin.subtitle
    ? `<div style="font-size:12px;color:#334155;margin-top:2px;line-height:1.35;">${escapeHtml(pin.subtitle)}</div>`
    : "";
  const detail = pin.detail
    ? `<div style="font-size:11px;color:#475569;margin-top:3px;line-height:1.35;">${escapeHtml(pin.detail)}</div>`
    : "";
  const timestamp = pin.timestamp
    ? `<div style="font-size:11px;color:#64748B;margin-top:3px;">${escapeHtml(pin.timestamp)}</div>`
    : "";

  return `
    <div style="min-width:190px;max-width:260px;font-family:system-ui,-apple-system,sans-serif;">
      ${badge}
      <div style="font-size:13px;font-weight:700;color:#0F172A;line-height:1.3;">${escapeHtml(pin.title)}</div>
      ${subtitle}
      ${detail}
      ${timestamp}
      <div style="margin-top:6px;padding-top:5px;border-top:1px solid #E2E8F0;display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:10.5px;">
        <span style="font-family:ui-monospace,monospace;color:#64748B;">${pin.lat.toFixed(5)}, ${pin.lng.toFixed(5)}</span>
        <a href="${osmUrl}" target="_blank" rel="noopener noreferrer" style="color:#1D4ED8;font-weight:600;text-decoration:none;white-space:nowrap;">OpenStreetMap ↗</a>
      </div>
    </div>
  `;
}

export function OsmMapView({
  pins,
  routeCoordinates,
  showHqGeofence = true,
  height = 260,
  onPickLocation,
  singlePinZoom = 16,
  showLegend = true,
  className = "",
  emptyMessage = "No GPS coordinates recorded yet.",
}: OsmMapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<import("leaflet").Map | null>(null);
  const layerGroupRef = useRef<import("leaflet").LayerGroup | null>(null);
  const onPickRef = useRef(onPickLocation);
  onPickRef.current = onPickLocation;

  const validPins = useMemo(
    () =>
      pins.filter(
        (p) =>
          typeof p.lat === "number" &&
          typeof p.lng === "number" &&
          Number.isFinite(p.lat) &&
          Number.isFinite(p.lng)
      ),
    [pins]
  );

  const activeVariants = useMemo(() => {
    const set = new Set<OsmPinVariant>();
    if (showHqGeofence) set.add("hq");
    for (const pin of validPins) {
      set.add(pin.variant || "active");
    }
    return Array.from(set);
  }, [validPins, showHqGeofence]);

  const primaryPin = validPins[0];

  useEffect(() => {
    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;
    let invalidateTimer: ReturnType<typeof setTimeout> | null = null;

    const initOrUpdate = async () => {
      if (!containerRef.current) return;
      const L = await import("leaflet");
      if (cancelled || !containerRef.current) return;

      // Create map once
      if (!mapRef.current) {
        const map = L.map(containerRef.current, {
          center: [AVENOR_HQ_COORDS.lat, AVENOR_HQ_COORDS.lng],
          zoom: 14,
          zoomControl: true,
          scrollWheelZoom: false,
        });

        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
          maxZoom: 19,
        }).addTo(map);

        map.on("click", (e: import("leaflet").LeafletMouseEvent) => {
          if (onPickRef.current) {
            onPickRef.current(
              Number(e.latlng.lat.toFixed(6)),
              Number(e.latlng.lng.toFixed(6))
            );
          }
        });

        mapRef.current = map;
        layerGroupRef.current = L.layerGroup().addTo(map);
      }

      const map = mapRef.current;
      const group = layerGroupRef.current;
      if (!map || !group) return;

      group.clearLayers();

      const boundsPoints: Array<[number, number]> = [];

      // HQ marker + 500m geofence circle
      if (showHqGeofence) {
        const hqLatLng: [number, number] = [
          AVENOR_HQ_COORDS.lat,
          AVENOR_HQ_COORDS.lng,
        ];
        L.circle(hqLatLng, {
          radius: AVENOR_HQ_COORDS.geofenceRadiusMeters,
          color: "#1E3A8A",
          weight: 1.5,
          dashArray: "5 5",
          fillColor: "#3B82F6",
          fillOpacity: 0.09,
        }).addTo(group);

        const hqIcon = L.divIcon({
          className: "ecg-osm-marker",
          html: buildMarkerSvg("hq"),
          iconSize: [32, 40],
          iconAnchor: [16, 39],
          popupAnchor: [0, -34],
        });

        L.marker(hqLatLng, { icon: hqIcon })
          .bindPopup(
            buildPopupHtml({
              id: "avenor-hq",
              lat: AVENOR_HQ_COORDS.lat,
              lng: AVENOR_HQ_COORDS.lng,
              title: AVENOR_HQ_COORDS.label,
              subtitle: "500m HQ Geofence Perimeter · Accra West Region",
              badgeText: "Regional HQ",
              variant: "hq",
            })
          )
          .addTo(group);

        if (validPins.length === 0) {
          boundsPoints.push(hqLatLng);
        }
      }

      // Optional dashed movement polyline
      if (routeCoordinates && routeCoordinates.length >= 2) {
        const cleanRoute = routeCoordinates.filter(
          ([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng)
        );
        if (cleanRoute.length >= 2) {
          L.polyline(cleanRoute, {
            color: "#1D4ED8",
            weight: 3.5,
            opacity: 0.85,
            dashArray: "8 6",
          }).addTo(group);
          cleanRoute.forEach((pt) => boundsPoints.push(pt));
        }
      }

      // Render all data pins
      for (const pin of validPins) {
        const variant = pin.variant || "active";
        const icon = L.divIcon({
          className: "ecg-osm-marker",
          html: buildMarkerSvg(variant, pin.stepNumber),
          iconSize: [32, 40],
          iconAnchor: [16, 39],
          popupAnchor: [0, -34],
        });

        const marker = L.marker([pin.lat, pin.lng], { icon }).bindPopup(
          buildPopupHtml(pin)
        );

        if (pin.onSelect) {
          marker.on("click", () => pin.onSelect?.());
        }

        marker.addTo(group);
        boundsPoints.push([pin.lat, pin.lng]);
      }

      // Fit viewport cleanly
      if (boundsPoints.length === 1) {
        map.setView(boundsPoints[0], singlePinZoom, { animate: false });
      } else if (boundsPoints.length > 1) {
        // Include HQ softly only when close (< 8km) or when explicitly showing HQ with 1 nearby pin
        const bounds = L.latLngBounds(boundsPoints);
        if (showHqGeofence && validPins.length === 1) {
          const distMeters = map.distance(
            [AVENOR_HQ_COORDS.lat, AVENOR_HQ_COORDS.lng],
            [validPins[0].lat, validPins[0].lng]
          );
          if (distMeters < 6000) {
            bounds.extend([AVENOR_HQ_COORDS.lat, AVENOR_HQ_COORDS.lng]);
          }
        }
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 16, animate: false });
      } else {
        map.setView([AVENOR_HQ_COORDS.lat, AVENOR_HQ_COORDS.lng], 14, {
          animate: false,
        });
      }

      // Force Leaflet to recalculate container dimensions (critical inside Radix Dialogs/Tabs)
      invalidateTimer = setTimeout(() => {
        if (!cancelled && mapRef.current) {
          mapRef.current.invalidateSize();
        }
      }, 120);

      if (typeof ResizeObserver !== "undefined" && containerRef.current) {
        resizeObserver = new ResizeObserver(() => {
          mapRef.current?.invalidateSize();
        });
        resizeObserver.observe(containerRef.current);
      }
    };

    initOrUpdate();

    return () => {
      cancelled = true;
      if (invalidateTimer) clearTimeout(invalidateTimer);
      if (resizeObserver) resizeObserver.disconnect();
    };
  }, [validPins, routeCoordinates, showHqGeofence, singlePinZoom]);

  // Clean up map instance strictly on unmount
  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        layerGroupRef.current = null;
      }
    };
  }, []);

  if (validPins.length === 0 && !showHqGeofence) {
    return (
      <div
        className={`flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center text-xs text-slate-500 ${className}`}
      >
        <MapPin className="mb-1.5 h-5 w-5 text-slate-400" />
        <span>{emptyMessage}</span>
      </div>
    );
  }

  const resolvedHeight =
    typeof height === "number" ? `${height}px` : height;

  return (
    <div
      className={`overflow-hidden rounded-lg border border-[#4682B4]/30 bg-white shadow-xs ${className}`}
    >
      <div
        ref={containerRef}
        style={{ height: resolvedHeight }}
        className={`relative z-0 isolate w-full bg-slate-100 ${
          onPickLocation ? "cursor-crosshair" : ""
        }`}
      />
      {showLegend && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/90 px-3 py-1.5 text-[11px] text-slate-600">
          <div className="flex flex-wrap items-center gap-3">
            {activeVariants.map((variant) => {
              const style = PIN_STYLES[variant];
              return (
                <span key={variant} className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-full ring-2 ring-white"
                    style={{ backgroundColor: style.fill }}
                  />
                  <span>{style.label}</span>
                </span>
              );
            })}
            {routeCoordinates && routeCoordinates.length >= 2 && (
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-4 border-t-2 border-dashed border-blue-700" />
                <span>Shift Route</span>
              </span>
            )}
          </div>
          {primaryPin && (
            <a
              href={getOsmExternalUrl(primaryPin.lat, primaryPin.lng, 16)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-[#1E3A8A] hover:underline"
            >
              Open Full Map
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      )}
    </div>
  );
}

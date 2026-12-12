import type { MetadataRoute } from "next"

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "ECG Blockchain Attendance",
    short_name: "ECG Attend",
    description:
      "Blockchain-verified workforce attendance, field GPS dispatch, and compliance monitoring for ECG Accra West.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#000080",
    theme_color: "#4682b4",
    categories: ["business", "productivity", "utilities"],
    icons: [
      {
        src: "/pwa-192x192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/pwa-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/pwa-maskable-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  }
}

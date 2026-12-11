import { ImageResponse } from "next/og";

export const alt = "Abugida — Learn to read Amharic, free";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Placeholder social-share image until the final design is ready.
// Satori (next/og) cannot read CSS custom properties from globals.css, so these
// are sRGB equivalents of the netela palette (matching src/lib/email/templates.ts).
const PALETTE = {
  background: "#fbf9f5",
  foreground: "#2b2420",
  mutedForeground: "#6b625b",
  primary: "#2f5d46",
  highlight: "#c48f36",
  border: "#e4dfd6",
} as const;

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          width: "100%",
          height: "100%",
          backgroundColor: PALETTE.background,
          color: PALETTE.foreground,
          padding: "72px 84px",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "28px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <div
              style={{
                width: "64px",
                height: "8px",
                borderRadius: "9999px",
                backgroundColor: PALETTE.primary,
              }}
            />
            <div
              style={{
                width: "24px",
                height: "8px",
                borderRadius: "9999px",
                backgroundColor: PALETTE.highlight,
              }}
            />
          </div>

          <div
            style={{
              fontSize: "34px",
              fontWeight: 600,
              color: PALETTE.primary,
              letterSpacing: "-0.01em",
            }}
          >
            Abugida
          </div>

          <div
            style={{
              fontSize: "76px",
              fontWeight: 700,
              lineHeight: 1.08,
              letterSpacing: "-0.03em",
              color: PALETTE.foreground,
            }}
          >
            Learn to read Amharic.
          </div>

          <div
            style={{
              fontSize: "34px",
              lineHeight: 1.4,
              color: PALETTE.mutedForeground,
              maxWidth: "920px",
            }}
          >
            Start with the fidel, the script Amharic is written in.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderTop: `2px solid ${PALETTE.border}`,
            paddingTop: "28px",
            fontSize: "26px",
          }}
        >
          <div style={{ color: PALETTE.mutedForeground }}>Free, with no ads</div>
          <div style={{ color: PALETTE.primary, fontWeight: 600 }}>theabugida.org</div>
        </div>
      </div>
    ),
    { ...size },
  );
}

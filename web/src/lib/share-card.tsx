import { ImageResponse } from "next/og";
import { CARD_SIZE, type ShareDetails } from "@/lib/share";

const BACKGROUND = "#111a24";
const TEXT = "#faf6f1";
const ACCENT = "#c4956a";

const SCORE_SIZE = 144;
const OUT_OF_SIZE = 48;
// The image tool lines up the bottoms of text boxes, not their baselines. In
// the built-in font a baseline is 0.145em above the bottom of a 1em line.
const BASELINE_LIFT = Math.round((SCORE_SIZE - OUT_OF_SIZE) * 0.145);

/**
 * The score card as a PNG. It is drawn with the built-in font only: `name` must
 * be tidied, or the image tool may fetch a font or emoji from another website.
 */
export function drawShareCard({ d, v, f, name }: ShareDetails): ImageResponse {
  const columns = [
    ["DESIRABILITY", d],
    ["VIABILITY", v],
    ["FEASIBILITY", f],
  ] as const;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          padding: "48px 64px",
          backgroundColor: BACKGROUND,
          color: TEXT,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div style={{ fontSize: 44 }}>ProveIt</div>
          <div style={{ fontSize: 24, letterSpacing: 4, color: ACCENT }}>
            FULL VALIDATION
          </div>
        </div>

        <div style={{ display: "flex", flexGrow: 1, alignItems: "center" }}>
          <div
            style={{
              width: "100%",
              // Smaller for a long name, so that even the widest characters
              // stay between the header and the line.
              fontSize: name.length > 30 ? 44 : 56,
              lineHeight: 1.2,
              wordBreak: "break-word",
            }}
          >
            {name || "How my idea scored"}
          </div>
        </div>

        <div style={{ height: 2, backgroundColor: ACCENT }} />

        <div style={{ display: "flex", marginTop: 28, marginBottom: 20 }}>
          {columns.map(([heading, score]) => (
            <div
              key={heading}
              style={{ display: "flex", flexDirection: "column", width: "33.33%" }}
            >
              <div style={{ fontSize: 24, letterSpacing: 3, color: ACCENT }}>
                {heading}
              </div>
              <div style={{ display: "flex", alignItems: "flex-end" }}>
                <div style={{ fontSize: SCORE_SIZE, lineHeight: 1 }}>
                  {String(score)}
                </div>
                <div
                  style={{
                    fontSize: OUT_OF_SIZE,
                    lineHeight: 1,
                    marginLeft: 8,
                    marginBottom: BASELINE_LIFT,
                  }}
                >
                  /10
                </div>
              </div>
            </div>
          ))}
        </div>

        <div style={{ fontSize: 28, color: ACCENT }}>proveit.tools</div>
      </div>
    ),
    {
      ...CARD_SIZE,
      // One day, for browsers and shared caches.
      headers: { "cache-control": "public, max-age=86400" },
    }
  );
}
